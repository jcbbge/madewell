import { randomUUID } from "node:crypto"
import type { RawAccess } from "rivetkit/db"
import { Effect } from "effect"
import type { Change, Entry, Receipt, Ref } from "../contract.ts"
import { enforceWriteGrant } from "../explore.ts"
import { allocateId } from "../history.ts"
import { failure, MadeWellError, sha, type Request, type Storage, type Writer } from "../store.ts"
import { snapshot } from "./snapshot.ts"

export type Version = Change & { body: string }
export interface Units {
  append(version: Version): Promise<void>
  fetch(id: string, revision: number): Promise<string>
}

export async function projectSchema(db: RawAccess) {
  await db.execute(`CREATE TABLE IF NOT EXISTS history(
    seq INTEGER PRIMARY KEY, id TEXT NOT NULL, revision INTEGER NOT NULL, kind TEXT NOT NULL,
    at TEXT NOT NULL, action TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(id, revision)) STRICT`)
  await db.execute("CREATE INDEX IF NOT EXISTS by_kind ON history(kind,id,seq)")
  await db.execute("CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, digest TEXT NOT NULL, receipt TEXT NOT NULL) STRICT")
  // At most one fully validated batch can be in flight. A later writer can finish it.
  await db.execute("CREATE TABLE IF NOT EXISTS pending(slot INTEGER PRIMARY KEY CHECK(slot=1), batch TEXT NOT NULL) STRICT")
}

export async function unitSchema(db: RawAccess) {
  await db.execute(`CREATE TABLE IF NOT EXISTS revisions(
    revision INTEGER PRIMARY KEY, at TEXT NOT NULL, action TEXT NOT NULL, body TEXT NOT NULL) STRICT`)
}

export async function appendUnit(db: RawAccess, id: string, v: Version) {
  if (v.id !== id || v.kind !== "unit") throw new Error("Wrong WorkUnit")
  await db.transaction(async tx => {
    const [existing] = await tx.execute("SELECT * FROM revisions WHERE revision=?", v.revision)
    if (existing) {
      if (existing.body !== v.body || existing.at !== v.at || existing.action !== v.action) throw new Error("Conflicting revision")
      return
    }
    const [head] = await tx.execute("SELECT coalesce(max(revision),0) AS n FROM revisions")
    if (Number(head!.n) + 1 !== v.revision) throw new Error("Out of order revision")
    await tx.execute("INSERT INTO revisions VALUES(?,?,?,?)", v.revision, v.at, v.action, v.body)
  }, { name: "mw-append-unit" })
}

export type Project = { db: RawAccess, scope: string, units: Units }
type Batch = { token: string, digest: string, receipt: Receipt, versions: Version[] }

const head = async (db: RawAccess) => Number((await db.execute("SELECT coalesce(max(seq),0) AS n FROM history"))[0]!.n)

async function pending(db: RawAccess): Promise<Batch | undefined> {
  const [row] = await db.execute("SELECT batch FROM pending WHERE slot=1")
  return row ? JSON.parse(String(row.batch)) as Batch : undefined
}

async function prior(db: RawAccess, requestId: string, digest: string) {
  const [row] = await db.execute("SELECT digest, receipt FROM receipts WHERE id=?", requestId)
  if (!row) return
  if (row.digest !== digest) throw new MadeWellError("request_reused", "A different change used this request ID.",
    "Retry with the original input or give the new change a fresh request ID.")
  return JSON.parse(String(row.receipt)) as Receipt
}

// The project contains a searchable projection and a content hash. The sole
// historical body for a published WorkUnit revision lives on its own actor.
function indexed(version: Version) {
  if (version.kind !== "unit") return version.body
  const { title, state, discovery, area, owner, priority, scheduledFor, due, next, blocker, landed } =
    JSON.parse(version.body) as Entry<"unit">["data"]
  return JSON.stringify({ title, state, discovery, area, owner, priority, scheduledFor, due, next, blocker, landed,
    sha256: sha(version.body) })
}

async function publish(tx: RawAccess, batch: Batch) {
  for (const v of batch.versions) {
    await tx.execute("INSERT INTO history(id,revision,kind,at,action,body) VALUES(?,?,?,?,?,?)",
      v.id, v.revision, v.kind, v.at, v.action, indexed(v))
  }
  await tx.execute("INSERT INTO receipts VALUES(?,?,?)", batch.receipt.requestId, batch.digest, JSON.stringify(batch.receipt))
}

async function finish(project: Project, batch: Batch) {
  // Never await a network request inside a Rivet SQLite transaction. Duplicate
  // helpers are safe even after one has advanced to the next batch.
  for (const v of batch.versions) if (v.kind === "unit") await project.units.append(v)
  await project.db.transaction(async tx => {
    if ((await pending(tx))?.token !== batch.token) return
    await publish(tx, batch)
    await tx.execute("DELETE FROM pending WHERE slot=1")
  }, { name: "mw-publish" })
}

function busy(): never {
  throw new MadeWellError("busy", "A shared change is still pending.", "Retry with the same request ID and content.")
}

export function storage(project: Project, request: Request): Storage {
  const { db } = project
  return {
    read: use => Effect.tryPromise({
      try: async () => use(await snapshot(project, request, await head(db))),
      catch: failure
    }),
    change: (action, requestId, digest, at, apply) => Effect.tryPromise({
      async try() {
        const checkConsent = () => {
          if (request.name !== "poll" && request.grant?.operator) enforceWriteGrant(request.grant, Date.now())
        }
        // Check the receipt before re-evaluating stale application input. Capture
        // the watermark and the receipt together so a concurrent retry cannot
        // see an advanced head without its receipt.
        for (let attempt = 0; attempt < 8; attempt++) {
          const before = await db.transaction(async tx => ({
            saved: await prior(tx, requestId, digest), journal: await pending(tx), through: await head(tx)
          }), { name: "mw-begin" })
          checkConsent()
          if (before.saved) return before.saved
          if (before.journal) {
            await finish(project, before.journal)
            continue
          }
          const reader = await snapshot(project, request, before.through)
          const versions: Version[] = []
          const changes: Change[] = []
          const writer: Writer = {
            ...reader,
            put(kind, data, expected?: Ref) {
              if (expected) {
                const current = reader.get(expected.id)
                if (current.kind !== kind || current.revision !== expected.revision) {
                  throw new MadeWellError("stale_revision", "This record changed.", "Read the current revision.")
                }
              }
              const id = expected?.id ?? allocateId(kind, data)
              const revision = (expected?.revision ?? 0) + 1
              const change = { id, revision, kind, at, action }
              versions.push({ ...change, body: JSON.stringify(data) })
              changes.push(change)
              return { id, revision }
            }
          }
          apply(writer)
          const batch = { token: randomUUID(), receipt: { requestId, changes }, digest, versions }
          const multi = versions.some(v => v.kind === "unit")
          const accepted = await db.transaction(async tx => {
            if (await head(tx) !== before.through || await pending(tx)) return false
            checkConsent()
            if (multi) await tx.execute("INSERT INTO pending VALUES(1,?)", JSON.stringify(batch))
            else await publish(tx, batch)
            return true
          }, { name: "mw-accept" })
          if (!accepted) continue
          if (multi) await finish(project, batch)
          return batch.receipt
        }
        return busy()
      },
      catch: failure
    })
  }
}
