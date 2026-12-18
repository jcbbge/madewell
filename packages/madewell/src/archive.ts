import type { Entry, Parsed } from "./contract.ts"
import { checkPacket } from "./delivery/prepare.ts"
import { readExchange } from "./exchange.ts"
import { verifySpan, type ExploreGrant } from "./explore.ts"
import { fingerprint, invalid, MadeWellError, sha, type Reader } from "./store.ts"
import type { Draft } from "./v3.ts"

export const archiveFormat = "madewell.archive.v1" as const

// Project exports have the same audience as the saved material. A narrower
// collection grant must use its own scoped recall, never a project export.
export function checkArchiveAccess(grant: ExploreGrant, now: number) {
  if (
    grant.revoked ||
    (grant.expiresAt !== undefined && now >= grant.expiresAt) ||
    !grant.projectWideReader ||
    grant.audience !== "project" ||
    grant.inquiryId !== undefined ||
    grant.branch !== undefined ||
    grant.recallBudgetBytes !== undefined
  ) {
    throw new MadeWellError(
      "forbidden",
      "Archive requires the selected project's read access.",
      "Use scoped recall for a restricted inquiry."
    )
  }
}

// Load only the immutable material and earlier drafts reachable from this
// revision. An earlier archive cannot grow when a new correction arrives.
export function discoveryLinks(entry: Entry<"discovery">) {
  const { sources, v3 } = entry.data
  const outputs = v3?.outputs ?? []
  const rulings = v3?.rulings ?? []
  const revisions = new Set(outputs.slice(0, -1).map(o => o.revision))
  // Older readings have no output index. A correction links its original
  // version explicitly. Keep it, without fabricating a transcript or date.
  for (const rule of rulings) {
    if (rule.action === "correct" && (!outputs.length || rule.revision < outputs[0]!.revision)) {
      revisions.add(rule.revision - 1)
    }
  }
  return {
    artifacts: [
      ...new Set([
        ...sources,
        ...outputs.flatMap(o => (o.reply ? [o.reply] : [])),
        ...rulings.flatMap(r => (r.source ? [r.source.source] : []))
      ])
    ],
    revisions: [...revisions].sort((a, b) => a - b)
  }
}

function artifact(db: Reader, id: string, revision?: number) {
  const entry = db.get(id, revision)
  if (entry.kind !== "artifact" || sha(entry.data.text) !== entry.data.sha256) {
    return invalid("An archived source does not match its saved digest.")
  }
  return entry
}

function passage(db: Reader, trace: Entry<"trace">) {
  const t = trace.data
  if (t.audience !== "project") return invalid("This passage belongs to another audience.")
  const source = artifact(db, t.artifact.id, t.artifact.revision)
  return { trace, text: verifySpan(source.data.text, t.span, t.sha256) }
}

function history(db: Reader, entry: Entry) {
  switch (entry.kind) {
    case "plan":
    case "decision":
    case "unit": {
      const versions: Entry<"unit" | "decision" | "plan">[] = []
      for (let revision = 1; revision <= entry.revision; revision++) {
        const row = db.get(entry.id, revision)
        if (row.kind !== entry.kind) return invalid("Inconsistent record history.")
        versions.push(row)
      }
      const origin = entry.kind === "unit" && entry.data.discoveryRevision
        ? { id: entry.data.discovery, revision: entry.data.discoveryRevision } : undefined
      return { kind: entry.kind, record: entry, coverage: "record_history" as const, versions, ...(origin && { origin }) }
    }
    case "delivery": {
      const versions: Entry<"delivery">[] = []
      const artifacts = new Map<string, Entry<"artifact">>()
      for (let revision = 1; revision <= entry.revision; revision++) {
        const row = db.get(entry.id, revision)
        const previous = versions.at(-1)
        if (row.kind !== "delivery" || row.data.previousHash !== (previous ? fingerprint(previous) : undefined) ||
            fingerprint(row.data.unit) !== fingerprint(entry.data.unit)) return invalid("Inconsistent Delivery history.")
        versions.push(row)
        for (const proof of row.data.event.evidence) {
          const item = artifact(db, proof.id, proof.revision)
          if (item.data.sha256 !== proof.sha256) return invalid("Changed evidence.")
          artifacts.set(item.id, item)
        }
      }
      const open = versions[0]?.data.opening
      if (!open || [...open.method, ...open.landing].some(p => p.sha256 !== sha(p.text))) return invalid("Invalid preparation.")
      checkPacket(open.prepared)
      return { kind: entry.kind, record: entry, coverage: "work_evidence" as const, versions, artifacts: [...artifacts.values()] }
    }
    case "exchange":
      return { kind: entry.kind, record: entry, coverage: "authorized_visible_events" as const, ...readExchange(db, entry) }
    case "artifact":
      return { kind: entry.kind, record: artifact(db, entry.id, entry.revision), coverage: "named_artifact" as const }
    case "trace":
      return { kind: entry.kind, record: entry, coverage: "selected_passage" as const, text: passage(db, entry).text }
    case "inquiry": {
      if (entry.data.audience !== "project") return invalid("This inquiry belongs to another audience.")
      if (entry.data.method?.some(m => sha(m.text) !== m.sha256)) return invalid("Changed Explore method.")
      const passages = entry.data.traces.map(id => {
        const trace = db.get(id)
        if (trace.kind !== "trace" || trace.data.inquiryId !== entry.id || trace.data.atRevision > entry.revision) {
          return invalid("A trace does not belong to this inquiry revision.")
        }
        return passage(db, trace)
      })
      return { kind: entry.kind, record: entry, coverage: "selected_passages" as const, passages,
        methodCoverage: entry.data.method ? "pinned_text" as const : "digest_only" as const }
    }
    case "discovery": {
      const { sources, v3 } = entry.data
      const artifacts = sources.map(id => artifact(db, id))
      const exchanges = (v3?.intake ?? []).flatMap(batch => (batch.exchanges ?? []).map(ref => {
        const { events, turns } = readExchange(db, ref)
        if (!turns.every(t => batch.sources.includes(t.artifact.id))) return invalid("Missing exchange source.")
        return { ref, events }
      }))
      const earlier = discoveryLinks(entry).revisions.map(revision => {
        const old = db.get(entry.id, revision)
        if (old.kind !== "discovery" || !old.data.review || revision >= entry.revision)
          return invalid("Missing earlier draft.")
        return { revision, at: old.at, review: old.data.review as Draft }
      })
      const replies = (v3?.outputs ?? []).flatMap(o =>
        o.reply ? [{ revision: o.revision, artifact: artifact(db, o.reply) }] : []
      )
      // A later answer authorizes exactly the cited bytes of that artifact.
      const citations = (v3?.rulings ?? []).flatMap(r => {
        if (!r.source) return []
        if (!r.source.span) return invalid("An answer lacks a byte range.")
        const source = artifact(db, r.source.source)
        const [a, b] = r.source.span
        const text = Buffer.from(source.data.text).subarray(a, b).toString("utf8")
        const sha256 = sha(text)
        verifySpan(source.data.text, [a, b], sha256)
        return [{ revision: r.revision, text, sha256 }]
      })
      return {
        kind: entry.kind,
        record: entry,
        coverage: "selected_material" as const,
        artifacts,
        ...(exchanges.length && { exchanges }),
        earlier,
        replies,
        citations,
        responseCoverage: !entry.data.review
          ? "no_draft"
          : !replies.length
            ? "structured_only"
            : replies.length === earlier.length + 1
              ? "supplied_replies"
              : "partial_replies"
      }
    }
    default:
      return invalid("Archive a reading, inquiry, trace, exchange or artifact.")
  }
}

export function archive(db: Reader, input: Parsed<"archive">) {
  const contents = { format: archiveFormat, ...history(db, db.get(input.id, input.revision)) }
  return { ...contents, sha256: fingerprint(contents) }
}

export type Archive = ReturnType<typeof archive>
