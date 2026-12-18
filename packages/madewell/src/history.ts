import { randomUUID } from "node:crypto"
import { z } from "zod"
import type { Kind, Parsed, RecordData, Ref } from "./contract.ts"
import { fingerprint, invalid, MadeWellError, type Batch, type Page, type Poll, type Summary } from "./store.ts"

type Row = Record<string, unknown>
export const prefixes = { artifact: "art", discovery: "dis", unit: "wu", decision: "adr", plan: "plan", inquiry: "inq", trace: "tr", exchange: "ex", delivery: "dl" } as const

// One Delivery stream per promoted revision, even under concurrent opens.
export const deliveryId = ({ id, revision }: Ref) => "dl_" + fingerprint(["delivery", id, revision]).slice(0, 32)
export function allocateId<K extends Kind>(kind: K, data: RecordData[K]) {
  return kind === "delivery" ? deliveryId((data as RecordData["delivery"]).unit)
    : prefixes[kind] + "_" + randomUUID().replaceAll("-", "")
}

const pageToken = z.strictObject({ scope: z.string(), through: z.int().nonnegative(), offset: z.int().nonnegative(), filter: z.string() })
const position = z.strictObject({ scope: z.string(), seq: z.int().nonnegative() })
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
function decode<T>(raw: string, schema: z.ZodType<T>): T {
  try {
    return schema.parse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")))
  } catch {
    throw new MadeWellError("invalid_cursor", "This cursor is not valid.", "Start a new list or poll.")
  }
}

export function pageQuery(scope: string, latest: number, args: Parsed<"list">) {
  const { cursor, limit, ...options } = args
  const filter = fingerprint(options)
  const token = cursor ? decode(cursor, pageToken) : { scope, through: latest, offset: 0, filter }
  if (token.scope !== scope || token.through > latest || token.filter !== filter) {
    throw new MadeWellError("invalid_cursor", "This cursor belongs to another query or project.", "Start a fresh list.")
  }
  const { kind, sort, groupBy, state, priority, owner, area, discovery, blocked } = options
  if (kind !== "unit" && (sort !== "recent" || [groupBy, state, priority, owner, area, discovery, blocked].some(v => v !== undefined))) {
    invalid("Unit filters apply only to units.")
  }

  const filters: string[] = []
  const values: (string | number)[] = [kind, token.through]
  for (const [field, value] of Object.entries({ state, priority, owner, area, discovery })) {
    if (value !== undefined) {
      filters.push("json_extract(body, '$." + field + "') = ?")
      values.push(value)
    }
  }
  if (blocked !== undefined) filters.push("json_extract(body,'$.blocker') IS " + (blocked ? "NOT NULL" : "NULL"))
  const order = sort === "priority" ? "CASE json_extract(body,'$.priority') WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, "
    : sort === "scheduled" ? "julianday(json_extract(body,'$.scheduledFor')) ASC NULLS LAST, " : ""
  // Snapshot pagination. Filter after taking the latest revision per ID, never before.
  const sql = `
    SELECT id, revision, kind, at,
      coalesce(json_extract(body,'$.title'),json_extract(body,'$.name'),
        json_extract(body,'$.review.oneThing'),'Awaiting review') AS title,
      json_extract(body,'$.state') AS state, json_extract(body,'$.discovery') AS discovery,
      json_extract(body,'$.phase') AS phase, json_extract(body,'$.unit.id') AS unit,
      json_extract(body,'$.landed.at') AS landedAt, json_extract(body,'$.landed.delivery.id') AS delivery,
      json_extract(body,'$.area') AS area, json_extract(body,'$.owner') AS owner,
      json_extract(body,'$.priority') AS priority, json_extract(body,'$.scheduledFor') AS scheduledFor,
      json_extract(body,'$.due') AS due, json_extract(body,'$.next') AS next,
      json_extract(body,'$.blocker') AS blocker
    FROM history WHERE seq IN (SELECT max(seq) FROM history WHERE kind=? AND seq<=? GROUP BY id)
    ${filters.length ? "AND " + filters.join(" AND ") : ""}
    ORDER BY ${order}seq DESC LIMIT ? OFFSET ?`
  values.push(Math.min(limit + 1, Number.MAX_SAFE_INTEGER), token.offset)
  function resultPage(rows: Row[]): Page {
    const items = rows.slice(0, limit).map(row => {
      const data = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null))
      if (typeof data.blocker === "string") data.blocker = JSON.parse(data.blocker)
      return data as unknown as Summary
    })
    const result: Page = { items }
    if (rows.length > limit) result.cursor = encode({ ...token, offset: token.offset + items.length })
    if (groupBy) {
      const groups = new Map<string | null, string[]>()
      for (const item of items) {
        const name = item[groupBy] ?? null
        if (!groups.has(name)) groups.set(name, [])
        groups.get(name)!.push(item.id)
      }
      result.groups = Array.from(groups, ([name, ids]) => ({ name, ids }))
    }
    return result
  }
  return { sql, values, result: resultPage }
}

export function pollQuery(scope: string, latest: number, args: Poll, now: number):
  { head: Batch } | { head: Batch, sql: string, values: (string | number)[], result: (rows: Row[]) =>
    { batch: Batch, gap?: { sql: string, values: (string | number)[] } } } {
  const head: Batch = { events: [], cursor: encode({ scope, seq: latest }), hasMore: false, truncated: false }
  if (args.cursor == null) return { head }
  const last = decode(args.cursor, position)
  // A subscription may precede the very first write, before a database identity exists.
  const firstWrite = last.seq === 0 && last.scope === scope.split(".")[0]
  if ((last.scope !== scope && !firstWrite) || last.seq > latest) return { head: { ...head, truncated: true } }
  const count = args.maxEvents ?? 50
  const floor = args.maxAgeMs === undefined ? "" : new Date(Math.max(0, now - args.maxAgeMs)).toISOString()
  const sql = `SELECT seq, id, kind, revision, at, action FROM history
    WHERE seq > ? AND seq <= ? AND at >= ? ORDER BY seq LIMIT ?`
  const values = [last.seq, latest, floor, Math.min(count + 1, Number.MAX_SAFE_INTEGER)]
  function result(rows: Row[]) {
    const hasMore = rows.length > count
    const seq = hasMore ? Number(rows[count - 1]!.seq) : latest
    const gap = floor ? {
      sql: "SELECT 1 FROM history WHERE seq > ? AND seq <= ? AND at < ? LIMIT 1",
      values: [last.seq, seq, floor]
    } : undefined
    const events = rows.slice(0, count).map(row => ({
      eventId: scope + "." + row.seq, id: String(row.id), kind: row.kind as Kind,
      revision: Number(row.revision), at: String(row.at), action: String(row.action)
    }))
    return { batch: { events, cursor: encode({ scope, seq }), truncated: false, hasMore }, gap }
  }
  return { head, sql, values, result }
}
