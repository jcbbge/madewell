import { discoveryLinks } from "../archive.ts"
import type { Entry, Kind, Parsed } from "../contract.ts"
import { capabilitiesReply, defaultGrant } from "../explore.ts"
import { deliveryId, pageQuery, pollQuery } from "../history.ts"
import { methods } from "../methods.ts"
import { MadeWellError, sha, type Batch, type Page, type Reader, type Request } from "../store.ts"
import type { Project } from "./ledger.ts"

type Row = Record<string, unknown>
function missing(id: string, revision?: number): never {
  throw new MadeWellError("not_found", "That record or revision is unavailable.",
    "List records in the selected project.", { id, revision })
}

function unexpected(): never {
  throw new Error("Requested data outside the command snapshot")
}

// Bound every lookup, including indirect references, to the same committed
// sequence. A writer can publish another batch while we fetch an older unit.
export async function snapshot(project: Project, request: Request, through: number): Promise<Reader> {
  const { db, scope, units } = project
  const entries = new Map<string, Entry>()
  const scans = new Map<Kind, Entry[]>()
  let page: Page | undefined
  let events: Batch | undefined
  const key = (id: string, revision?: number) => id + "@" + (revision ?? "latest")
  async function decode(row: Row, latest: boolean) {
    const { id, revision, kind, at, body } = row as { id: string, revision: number, kind: Kind, at: string, body: string }
    let data = JSON.parse(body)
    if (kind === "unit") {
      const original = await units.fetch(id, revision)
      if (sha(original) !== data.sha256) throw new Error("WorkUnit revision did not match the project index")
      data = JSON.parse(original)
    }
    const entry = { id, revision, kind, at, data } as Entry
    entries.set(key(id, revision), entry)
    if (latest) entries.set(key(id), entry)
    return entry
  }

  async function get(id: string, revision?: number) {
    const found = entries.get(key(id, revision))
    if (found) return found
    const [row] = revision === undefined
      ? await db.execute("SELECT * FROM history WHERE id=? AND seq<=? ORDER BY revision DESC LIMIT 1", id, through)
      : await db.execute("SELECT * FROM history WHERE id=? AND revision=? AND seq<=?", id, revision, through)
    if (row) return decode(row, revision === undefined)
  }

  async function exchange(id: string, revision?: number) {
    const last = await get(id, revision)
    if (last?.kind !== "exchange") return
    // One project query per page, not one network round trip per prior turn.
    for (let i = 1; i <= last.revision; i += 64) {
      const rows = await db.execute("SELECT * FROM history WHERE id=? AND revision BETWEEN ? AND ? AND seq<=? ORDER BY revision",
        id, i, Math.min(last.revision, i + 63), through)
      const ids: string[] = []
      for (const row of rows) {
        const item = await decode(row, false)
        if (item.kind === "exchange" && item.data.turn) ids.push(item.data.turn.artifact.id)
      }
      if (ids.length) {
        const sql = "SELECT * FROM history WHERE kind='artifact' AND revision=1 AND seq<=? AND id IN (" + ids.map(() => "?").join(",") + ")"
        for (const row of await db.execute(sql, through, ...ids)) await decode(row, true)
      }
    }
  }

  async function selection(id: string) {
    const unit = await get(id)
    if (unit?.kind !== "unit") return
    await get(unit.data.discovery)
    for (const link of [...unit.data.decisions, ...(unit.data.waitsOn ?? [])]) await get(link)
  }

  async function scan(kind: "discovery" | "unit" | "decision") {
    const rows = await db.execute(`SELECT * FROM history WHERE seq IN
      (SELECT max(seq) FROM history WHERE kind=? AND seq<=? GROUP BY id) ORDER BY seq DESC`, kind, through)
    const results: Entry[] = []
    for (let i = 0; i < rows.length; i += 8) {
      results.push(...await Promise.all(rows.slice(i, i + 8).map(r => decode(r, true))))
    }
    scans.set(kind, results)
  }

  // Prefetch only what the synchronous domain operation needs. A list or poll
  // never loads the originals or wakes individual WorkUnits.
  const op = request.name
  const value = request.value
  if (op === "list") {
    const query = pageQuery(scope, through, value as Parsed<"list">)
    page = query.result(await db.execute(query.sql, ...query.values))
  } else if (op === "poll") {
    const query = pollQuery(scope, through, request.value, Date.now())
    events = query.head
    if ("sql" in query) {
      const { batch, gap } = query.result(await db.execute(query.sql, ...query.values))
      events = { ...batch, truncated: !!gap && (await db.execute(gap.sql, ...gap.values)).length > 0 }
    }
  } else if (op === "archive" || op === "archive_page") {
    const { id, revision } = value as Parsed<"archive">
    const root = await get(id, revision)
    if (root?.kind === "exchange") await exchange(id, revision)
    if (root && ["delivery", "unit", "decision", "plan"].includes(root.kind)) {
      for (let v = 1; v <= root.revision; v++) {
        const item = await get(id, v)
        if (item?.kind === "delivery") for (const x of item.data.event.evidence) await get(x.id, x.revision)
      }
    }
    if (root?.kind === "discovery") {
      for (const batch of root.data.v3?.intake ?? []) for (const ref of batch.exchanges ?? []) await exchange(ref.id, ref.revision)
      const links = discoveryLinks(root)
      for (const source of links.artifacts) await get(source)
      for (const rev of links.revisions) await get(id, rev)
    } else if (root?.kind === "inquiry" || root?.kind === "trace") {
      const ids = root.kind === "inquiry" ? root.data.traces : [root.id]
      for (const tid of ids) {
        const item = root.kind === "trace" ? root : await get(tid)
        if (item?.kind === "trace") await get(item.data.artifact.id, item.data.artifact.revision)
      }
    }
  } else if (op === "get") {
    const ref = value as Parsed<"get">
    await get(ref.id, ref.revision)
  } else if (op === "inbox") {
    await scan("discovery")
  } else if (op === "explore_view") {
    const view = value as Parsed<"explore_view">
    if (view.mode !== "capabilities") {
      const inq = await get(view.inquiryId)
      if (inq?.kind === "inquiry") {
        for (const tid of inq.data.traces) {
          const tr = await get(tid)
          if (view.mode === "recall" && tr?.kind === "trace") {
            await get(tr.data.artifact.id, tr.data.artifact.revision)
          }
        }
      }
    }
  } else if (op === "prepare" || op === "deliver" || op === "submit" || op === "land") {
    const event = op === "deliver" ? (value as Parsed<"deliver">).event : undefined
    if (event?.action === "open") {
      await selection(event.unit.id)
      await get(deliveryId(event.unit))
    } else if (op === "prepare") {
      await selection((value as Parsed<"prepare">).id)
    } else {
      const id = event?.id ?? (value as Parsed<"submit" | "land">).id
      const stream = await get(id)
      if (stream?.kind === "delivery") {
        await get(id, 1)
        await selection(stream.data.unit.id)
      }
      if (op === "submit") for (const x of (value as Parsed<"submit">).evidence) if ("id" in x) await get(x.id, x.revision)
    }
  } else if (op === "capture") {
    const { event } = value as Parsed<"capture">
    if ("previous" in event) {
      const exchangeHead = await get(event.previous.id)
      if (exchangeHead?.kind === "exchange" && exchangeHead.data.inquiry) {
        const inquiry = await get(exchangeHead.data.inquiry.id)
        const last = inquiry?.kind === "inquiry" && inquiry.data.traces.at(-1)
        if (event.action === "turn" && last) await get(last)
      }
    }
    if ("anchor" in event && event.anchor) await get(event.anchor.id, event.anchor.revision)
  } else if (op === "explore_control") {
    const ctrl = value as Parsed<"explore_control">
    if (ctrl.action !== "open") await get(ctrl.inquiryId)
  } else if (op === "explore_append") {
    const app = value as Parsed<"explore_append">
    const inq = await get(app.inquiryId)
    if (inq?.kind === "inquiry") {
      for (const tid of inq.data.traces) await get(tid)
    }
    if ("artifact" in app.source) {
      await get(app.source.artifact.id, app.source.artifact.revision)
    }
  } else if (op === "explore" || op === "discovery") {
    if (op === "discovery") {
      const target = (value as Parsed<"discovery">).appendTo
      if (target) await get(target.id)
    }
    const sources = op === "explore" ? (value as Parsed<"explore">).artifacts : (value as Parsed<"discovery">).sources
    for (const source of sources) {
      if (typeof source === "string") await get(source)
      else if ("exchange" in source) await exchange(source.exchange.id, source.exchange.revision)
      else for (const id of source.parents) await get(id)
    }
  } else if (op === "select" || op === "decide") {
    const input = value as Parsed<"decide" | "select">
    for (const ref of input.units) {
      const entry = await get(ref.id)
      if (entry?.kind === "unit" && "action" in input && input.action === "promote") await get(entry.data.discovery)
    }
    if ("supersedes" in input && input.supersedes) await get(input.supersedes)
  } else if (op !== "plan") {
    const entry = await get((value as { id: string }).id)
    if (entry?.kind === "discovery") {
      const full = op === "brief" && (value as Parsed<"brief">).full
      if (full || op === "read" || op === "review" || op === "amend") {
        for (const source of entry.data.sources) await get(source)
      }
      if (full) for (const ruling of entry.data.v3?.rulings ?? []) {
        if (ruling.source) await get(ruling.source.source)
        if (ruling.action === "correct") await get(entry.id, ruling.revision - 1)
      }
      const rule = op === "rule" ? value as Parsed<"rule"> : undefined
      if (rule?.source) await get(rule.source.source)
      if (entry.data.v3?.mode === "live" && (op === "ground" || op === "review" || op === "amend" || rule?.action === "confirm")) {
        await scan("unit")
        await scan("decision")
      }
    }
  }
  return {
    scope,
    get: (id, revision) => entries.get(key(id, revision)) ?? missing(id, revision),
    list: () => page ?? unexpected(),
    records: kind => scans.get(kind) ?? unexpected(),
    poll: () => events ?? unexpected()
  }
}

export function emptyResult(scope: string, request: Request) {
  switch (request.name) {
    case "poll": return pollQuery(scope, 0, request.value, Date.now()).head
    case "inbox": return { items: [] }
    case "list": return pageQuery(scope, 0, request.value as Parsed<"list">).result([])
    case "explore_view": {
      const view = request.value as Parsed<"explore_view">
      if (view.mode === "capabilities") {
        return capabilitiesReply(request.catalog ?? methods(), request.grant ?? defaultGrant(), Date.now())
      }
      return missing(view.inquiryId)
    }
    case "prepare": case "archive_page": case "archive": case "get": case "ground": case "read": case "brief": {
      const ref = request.value as Parsed<"get">
      return missing(ref.id, ref.revision)
    }
    default: return unexpected()
  }
}
