import { randomUUID } from "node:crypto"
import { closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { Effect, Layer } from "effect"
import { pageQuery, pollQuery, allocateId } from "./history.ts"
import type { Change, Entry, Receipt, Ref } from "./contract.ts"
import { failure, MadeWellError, sha, Store,
  type Reader, type Storage, type Writer } from "./store.ts"

const format = 0x4d570001
const schema = `
  CREATE TABLE identity (id TEXT PRIMARY KEY) STRICT;
  CREATE TABLE history (
    seq INTEGER PRIMARY KEY, id TEXT NOT NULL, revision INTEGER NOT NULL,
    kind TEXT NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL,
    body TEXT NOT NULL, UNIQUE(id, revision)
  ) STRICT;
  CREATE INDEX by_kind ON history(kind, id, seq);
  CREATE TABLE receipts (id TEXT PRIMARY KEY, digest TEXT NOT NULL, receipt TEXT NOT NULL) STRICT;
  PRAGMA application_id = ${format};`

function unsafe(): never {
  throw new MadeWellError("unsafe_path", "The local state directory is not safe to use.",
    "Use a private project folder. Keep .madewell/local free of links and unrelated data.")
}
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false })

function databaseFile(root: string, write: boolean) {
  const parent = join(root, ".madewell")
  const dir = join(parent, "local")
  if (write) mkdirSync(parent, { recursive: true, mode: 0o700 })
  const parentInfo = stat(parent)
  if (!parentInfo) return
  if (!parentInfo.isDirectory()) unsafe()
  if (write && !stat(dir)) {
    // Publish a fully prepared directory. A concurrent open cannot observe a partial ignore file.
    const temp = mkdtempSync(join(parent, ".init-"))
    try {
      writeFileSync(join(temp, ".gitignore"), "*\n", { mode: 0o600, flag: "wx" })
      try {
        renameSync(temp, dir)
      } catch (e) {
        if (!["EEXIST", "ENOTEMPTY"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e
      }
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  }
  const info = stat(dir)
  if (!info) return
  if (!info.isDirectory()) unsafe()
  const db = join(dir, "work.sqlite")
  const ignore = join(dir, ".gitignore")
  for (const file of [db, db + "-journal", db + "-wal", db + "-shm", ignore]) {
    const meta = stat(file)
    if (meta && (!meta.isFile() || meta.nlink > 1)) unsafe()
  }
  if (!write) return stat(db) ? db : undefined
  if (!stat(ignore) || readFileSync(ignore, "utf8").trim() !== "*") unsafe()
  closeSync(openSync(db, "a", 0o600))
  return db
}

function transact<A>(root: string, write: boolean, use: (db: DatabaseSync | undefined, scope: string) => A) {
  return Effect.try({
    try() {
      const real = realpathSync(root)
      const file = databaseFile(real, write)
      const empty = sha(real).slice(0, 24)
      if (!file) return use(undefined, empty)
      const db = new DatabaseSync(file, { readOnly: !write, enableDoubleQuotedStringLiterals: false })
      try {
        db.exec("PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF;")
        db.exec(write ? "BEGIN IMMEDIATE" : "PRAGMA query_only=ON; BEGIN")
        const version = db.prepare("PRAGMA application_id").get()!.application_id
        if (version === 0 && !db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
          if (!write) return use(undefined, empty)
          db.exec(schema)
          db.prepare("INSERT INTO identity VALUES (?)").run(randomUUID())
        } else if (version !== format) {
          throw new MadeWellError("storage", "Unrecognized project database.", "Choose the correct project. Keep the existing file for recovery.")
        }
        const value = use(db, empty + "." + db.prepare("SELECT id FROM identity").get()!.id)
        db.exec("COMMIT")
        return value
      } finally {
        // Closing also rolls back any unfinished transaction, including a rejected batch.
        db.close()
      }
    },
    catch: failure
  })
}

function views(db: DatabaseSync | undefined, scope: string): Reader {
  const latest = () => db ? Number(db.prepare("SELECT coalesce(max(seq),0) AS n FROM history").get()!.n) : 0
  return {
    scope,
    get(id, revision) {
      const row = db && (revision === undefined
        ? db.prepare("SELECT * FROM history WHERE id=? ORDER BY revision DESC LIMIT 1").get(id)
        : db.prepare("SELECT * FROM history WHERE id=? AND revision=?").get(id, revision))
      if (!row) throw new MadeWellError("not_found", "That record or revision is unavailable.",
        "List records in the selected project.", { id, revision })
      return { id, kind: row.kind, revision: row.revision, at: row.at, data: JSON.parse(String(row.body)) } as Entry
    },
    list(args) {
      const q = pageQuery(scope, latest(), args)
      return q.result(db?.prepare(q.sql).all(...q.values) ?? [])
    },
    poll(args, now) {
      const q = pollQuery(scope, latest(), args, now)
      if (!db || !("sql" in q)) return q.head
      const page = q.result(db.prepare(q.sql).all(...q.values))
      const gap = page.gap
      return { ...page.batch, truncated: !!gap && !!db.prepare(gap.sql).get(...gap.values) }
    }
  }
}

export function sqliteStorage(project: string): Storage {
  return {
    read: use => transact(project, false, (db, scope) => use(views(db, scope))),
    change: (action, requestId, digest, at, apply) => transact(project, true, (db, scope) => {
      if (!db) throw new Error("Missing writable project.")
      const prior = db.prepare("SELECT digest, receipt FROM receipts WHERE id=?").get(requestId)
      if (prior) {
        if (prior.digest !== digest) throw new MadeWellError("request_reused", "A different change used this request ID.",
          "Retry with the original input or give the new change a fresh request ID.")
        return JSON.parse(String(prior.receipt)) as Receipt
      }
      const changes: Change[] = []
      const writer: Writer = {
        ...views(db, scope),
        put(kind, data, expected?: Ref) {
          if (expected) {
            const current = writer.get(expected.id)
            if (current.revision !== expected.revision || current.kind !== kind) {
              throw new MadeWellError("stale_revision", "This record changed.", "Read the current revision.")
            }
          }
          const id = expected?.id ?? allocateId(kind, data)
          const revision = (expected?.revision ?? 0) + 1
          db.prepare("INSERT INTO history(id,revision,kind,at,action,body) VALUES(?,?,?,?,?,?)")
            .run(id, revision, kind, at, action, JSON.stringify(data))
          changes.push({ id, revision, kind, at, action })
          return { id, revision }
        }
      }
      apply(writer)
      const receipt = { requestId, changes }
      db.prepare("INSERT INTO receipts VALUES(?,?,?)").run(requestId, digest, JSON.stringify(receipt))
      return receipt
    })
  }
}

export const sqlite = (project: string) => Layer.succeed(Store, sqliteStorage(project))
