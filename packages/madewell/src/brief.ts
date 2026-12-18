import { openReading, originals, records, type Session } from "./reading.ts"
import { findings } from "./reconcile.ts"
import { disposition, followUp, latest, openQuestion, participants } from "./participation.ts"
import type { Reader } from "./store.ts"
import type { Analysis, Citation } from "./v3.ts"

function labels(s: string) {
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, " ")
    .replace(/([\\*_[\]<>`|])/gu, "\\$1")
}
const pretty = (key: string) => key.replace(/^./u, s => s.toUpperCase())
const join = (items: string[]) => items.map(labels).join(", ") || "—"

function trace(db: Reader, run: Session, review: Analysis) {
  const docs = originals(db, run)
  const lines: string[] = ["## Reading", ""]
  const refs = (items: Citation[]) => items.map(({ source, span, by }) => {
    const doc = docs.get(source)!
    const [start, end] = span!
    const excerpt = Buffer.from(doc.text).subarray(start, end).toString("utf8")
    return labels(doc.name) + (by ? " · attributed to " + labels(by) : "") + " [" + start + "," + end + ") “" + labels(excerpt) + "”"
  }).join(" · ")
  const intake = run.data.v3.intake
  if (intake && intake.length > 1) {
    lines.push("### Order received", "")
    for (const batch of intake) {
      const items = [...batch.sources.map(id => docs.get(id)!.name), ...batch.context.map(n => "C" + n)]
      lines.push("- @" + batch.revision + " · " + batch.at + " · " + join(items))
    }
    lines.push("")
  }
  for (const item of review.sources) {
    const file = docs.get(item.source)!
    lines.push("### " + labels(file.name), "", [file.kind, ...(file.medium ? [file.medium] : []), ...(file.by ? ["from " + file.by] : []), item.date ?? "Undated", item.phase, item.density + " density",
      Buffer.byteLength(file.text) + " bytes"].map(labels).join(" · "), "",
      item.source + " · " + file.sha256, "",
      "- Participants — " + join(item.participants), "- Mentioned — " + join(item.offstage), "")
    let a = 0
    for (const topic of item.topics) {
      lines.push("- [" + a + "," + topic.through + ") " + labels(topic.name))
      a = topic.through!
    }
    lines.push("")
  }
  if (run.data.context.length) {
    lines.push("### Supplemental context", "")
    for (const [i, item] of run.data.context.entries()) {
      lines.push("- C" + (i + 1) + " · " + labels(item.by ?? "Unattributed") + (item.role ? " · " + item.role : "") +
        (item.at ? " · " + item.at : "") + " · " + item.kind + " · " + labels(item.text))
    }
    lines.push("")
  }
  lines.push("## Seven lenses", "")
  for (const [lens, items] of Object.entries(review.lenses)) {
    lines.push("### " + pretty(lens), "")
    if (!items.length) lines.push("No finding.", "")
    for (const { key, name, authority, evidence, context, ...details } of items) {
      lines.push("**" + key + " · " + labels(name) + "** · " + authority, "")
      for (const [k, v] of Object.entries(details)) lines.push("- " + pretty(k) + " — " + labels(String(v)))
      if (context) lines.push("- Supplemental context · " + context.map(n => "C" + n).join(", "))
      lines.push("- " + refs(evidence), "")
    }
  }
  if (review.synthesis) {
    const { comparison, compression, evidence } = review.synthesis
    lines.push("## Synthesis", "", labels(comparison), "", refs(evidence), "")
    if (compression) for (const [k, v] of Object.entries(compression)) lines.push("- " + pretty(k) + " — " + join(v))
    lines.push("")
  }
  lines.push("## Ground", "")
  if (run.data.v3.mode === "blind") lines.push("Skipped for this blind reading.", "")
  for (const row of review.delta) {
    const g = row.ground
    if (!g) continue
    lines.push("### " + row.key + " · " + join(row.findings), "")
    const prior = run.data.review!.prior[row.key]!
    lines.push("- Local work and decisions · " + join(g.terms) + " · " +
      (prior.map(m => m.id + "@" + m.revision + " " + labels(m.title) + " (" + m.state + ")").join(", ") || "no matches"))
    for (const c of g.checks) {
      const location = c.kind === "local" ? c.id + "@" + c.revision :
        c.kind === "observed" ? [c.role, c.environment, c.asOf, c.action].join(" · ") :
          c.kind === "unavailable" ? c.ref : c.ref + " · " + c.asOf
      lines.push("- " + pretty(c.kind) + " · " + labels(location) + " — " + labels(c.detail))
    }
    if (g.gap) lines.push("- Gap — " + labels(g.gap))
    lines.push("")
  }
  if (review.edges.length) lines.push("## Dependencies", "")
  for (const e of review.edges) lines.push("- " + e.from + " → " + e.to + " · " +
    (e.needed ? labels(e.artifact!) : "Rejected") + " · " + labels(e.because))
  if (review.edges.length) lines.push("")
  if (review.tradeoff) {
    lines.push("## Consequential choice", "")
    for (const [k, v] of Object.entries(review.tradeoff)) lines.push("- " + pretty(k) + " — " + labels(v))
    lines.push("")
  }
  if (review.actions.length || review.questions.some(q => q.answer)) {
    lines.push("## Sources for commitments and answers", "")
    for (const a of review.actions) lines.push("- " + labels(a.action) + " · " + refs(a.evidence))
    for (const q of review.questions) if (q.answer) lines.push("- " + q.key + " · " + refs(q.answer.evidence))
    lines.push("")
  }
  const current = findings(review)
  lines.push("## Operator rulings", "")
  if (!run.data.v3.rulings.length) lines.push("No ruling recorded.", "")
  for (const r of run.data.v3.rulings) {
    lines.push("- " + r.at + " · " + labels(r.by) + " · " + r.action + " · " + join(r.keys) + " · “" + labels(r.words) + "”")
    if (r.role) lines.push("  - Contributing as " + r.role)
    if (r.answers) lines.push("  - Also answered " + join(r.answers))
    if (r.source?.span) {
      const artifact = db.get(r.source.source)
      if (artifact.kind === "artifact") {
        const [a, b] = r.source.span
        lines.push("  - " + labels(artifact.data.name) + " · " + artifact.id + " [" + a + "," + b + ") · “" +
          labels(Buffer.from(artifact.data.text).subarray(a, b).toString("utf8")) + "”")
      }
    }
    if (r.action === "correct") {
      const then = db.get(run.id, r.revision - 1)
      if (then.kind === "discovery") for (const row of then.data.review!.delta.filter(d => r.keys.includes(d.key))) {
        lines.push("  - Original @" + then.revision + " · " + row.key + " · ~~" + labels(row.why) + "~~")
        const old = findings(then.data.review!)
        for (const key of row.findings) {
          const finding = old.get(key)!.item
          lines.push("    - " + key + " · " + labels(finding.name) + " · " + finding.authority + " · " + refs(finding.evidence))
          const now = current.get(key)!.item
          for (const [field, value] of Object.entries(finding)) {
            if (typeof value !== "string" || ["name", "authority"].includes(field)) continue
            if (value !== Reflect.get(now, field)) lines.push("      - Earlier " + labels(field) + " — " + labels(value))
          }
        }
      }
    }
  }
  lines.push("", "## Method", "", ...run.data.v3.steps.map(s => "- " + labels(s.skill) + " · " + s.sha256))
  return lines
}

export function brief(db: Reader, id: string, full: boolean) {
  const run = openReading(db, id)
  const { review, v3 } = run.data
  const ref = id + "@" + run.revision
  const participation = participants(run)
  const next = followUp(run)
  const lines = ["# Discovery · " + ref, "", (v3.mode === "blind" ? "Blind · Ground skipped · comparison only" :
    "Live · verify with " + labels(v3.operator)) + " · " + Object.keys(v3.stages).length + " staged here", ""]
  if (full || v3.participation) lines.push("Participation · " + participation.as, "")
  if (full) for (const person of participation.people) {
    lines.push("- " + labels(person.name) + " · " + join(person.roles) + (person.scope ? " · " + labels(person.scope) : ""))
  }
  if (!review) {
    lines.push("Awaiting a reading. Use mw read " + id + " to resume with the original material and method.")
  } else {
    const items = findings(review)
    lines.push("## The One Thing", "", labels(review.oneThing), "")
    if (next?.kind === "reconcile") {
      lines.push("**Revisit the correction** · " + join(next.rows), "")
      if (next.inspect.length) lines.push("Check related outcomes · " + join(next.inspect.map(x => x.key + " (" + x.state + ")")), "")
    } else if (next) {
      const cue = next.kind === "compare" ? "Missing context · comparison only" :
        next.kind === "hold" ? "Hold for an invitation" : "Context to clarify"
      lines.push("**" + cue + "** · " + next.key + " · " + labels(next.owner) +
        (next.role ? " · " + next.role : ""), "", labels(next.question), "",
        "Check first · " + labels(next.observation), "What changes · " + labels(next.unblocks), "")
    }
    lines.push("## The Delta", "")
    for (const row of review.delta) {
      const key = row.key
      const state = disposition(run, key)
      const unit = v3.stages[key]
      const ruling = latest(v3.rulings, key)
      const heading = "**" + key + " · " + pretty(row.verdict) + "** · " + row.findings.join(", ") +
        " · " + (unit ? "staged as " + unit : state)
      const summary = labels(row.why)
      const text = state === "correct" || state === "withdraw" ? "~~" + summary + "~~" : summary
      if (full) lines.push(heading, "", text, "")
      else lines.push("- **" + key + "** · " + row.verdict + " · " + text + (unit ? " · " + unit : ""))
      if (ruling) lines.push("**" + labels(ruling.by) + "** · " + ruling.at + " · “" + labels(ruling.words) + "”", "")
      if (full && row.ground?.checks.length) {
        const anchors = row.ground.checks.map(c => c.kind === "observed" ? c.role + " in " + c.environment :
          c.kind === "local" ? c.id : (c.kind === "unavailable" ? "Unavailable · " : "") + c.ref)
        lines.push("Evidence · " + join(anchors), "")
      } else if (full) lines.push(...row.findings.map(k => "- " + labels(items.get(k)!.item.name)), "")
    }
    const hasContext = review.questions.some(q => q.purpose === "context")
    lines.push("", hasContext ? "## Context and decisions" : "## Decision queue", "")
    let open = 0, held = 0
    for (const q of review.questions) {
      const answer = q.answer?.text ?? latest(v3.rulings, q.key, true)?.words
      if (answer) {
        lines.push("- " + q.key + " · Answered · " + labels(q.question) + " — " + labels(answer))
        continue
      }
      if (!openQuestion(run.data, q)) {
        if (full) lines.push("- " + q.key + " · Retired with the associated finding · " + labels(q.question))
        continue
      }
      open++
      if (q.purpose === "context" && next?.kind !== "reconcile" && next?.key === q.key) {
        lines.push("- " + q.key + " · Context shown above · " + (q.blocking ? "blocks " : "") + join(q.rows))
        continue
      }
      if (q.purpose === "context" && !full) {
        held++
        continue
      }
      lines.push("- **" + q.key + " · " + labels(q.owner) + "** · " + labels(q.question) + (q.blocking ? " · blocks " : " · ") + join(q.rows),
        "  - Unlocks " + labels(q.unblocks) + " · Cost " + labels(q.cost), "  - Check first — " + labels(q.observation))
    }
    if (held) lines.push("- Further context held for review · " + held + " (see full brief)")
    if (!open) lines.push(hasContext ? "No open questions." : "No open decisions.")
    lines.push("", "## Commitments", "")
    if (!review.actions.length) lines.push("None recorded.")
    for (const a of review.actions) lines.push("- " + labels(a.owner) + " · " + labels(a.when ?? "No date given") + " · " +
      labels(a.action) + " · " + join(a.rows))
    lines.push("", "## Candidates", "")
    if (!review.delta.some(d => d.proposal && !["withdraw", "correct"].includes(disposition(run, d.key)))) {
      lines.push("No new work to stage.", "")
    }
    for (const row of review.delta) {
      const p = row.proposal
      if (!p || ["withdraw", "correct"].includes(disposition(run, row.key))) continue
      const needs = review.edges.filter(e => e.to === row.key && e.needed).map(e => e.from)
      if (!full) {
        lines.push("- " + row.key + " · " + labels(p.title) + " · " + p.kind + " · " + labels(p.owner))
        continue
      }
      lines.push("**" + row.key + " · " + labels(p.title) + "** · " + p.kind + " · " + labels(p.owner), "",
        "- Making — " + labels(p.making), "- Not making — " + join(p.excluding), "- Done when — " + labels(p.doneWhen),
        "- Result — " + labels(p.result) + (p.role ? " · " + labels(p.role) : ""), "- Waits on — " + join(needs), "")
    }
    if (review.unknowns.length) lines.push("## What I could not ground", "", ...review.unknowns.map(s => "- " + labels(s)), "")
    if (full) lines.push(...trace(db, run, review))
    else lines.push("", "Inspect the evidence and rulings with `mw brief " + id + " --full`.")
  }
  return { id, revision: run.revision, ...(next ? { followUp: next } : {}), markdown: lines.join("\n").trimEnd() + "\n" }
}

export function inbox(db: Reader) {
  const items: {
    id: string, revision: number, key: string, kind: "meta" | "question", text: string, owner: string,
    cue?: "ask" | "hold", role?: Analysis["questions"][number]["role"]
  }[] = []
  for (const entry of records(db, "discovery")) {
    if (entry.kind !== "discovery") continue
    const { v3, review } = entry.data
    if (v3?.mode !== "live" || !review) continue
    const { id, revision } = entry
    for (const r of review.delta) if (r.verdict === "meta") {
      const state = latest(v3.rulings, r.key)?.action
      if (state !== "resolve" && state !== "withdraw") {
        items.push({ id, revision, key: r.key, kind: "meta", text: r.why, owner: v3.operator })
      }
    }
    const session = { ...entry, data: { ...entry.data, v3 } }
    const next = followUp(session)
    for (const q of review.questions) if (openQuestion(session.data, q)) {
      const item = { id, revision, key: q.key, kind: "question" as const, text: q.question, owner: q.owner }
      if (q.purpose !== "context") items.push(item)
      else items.push({ ...item, role: q.role, cue: next?.kind === "ask" && next.key === q.key ? "ask" : "hold" })
    }
  }
  return { items }
}
