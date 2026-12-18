import { strict as assert } from "node:assert"
import { DatabaseSync, type SQLInputValue } from "node:sqlite"
import { test, type TestContext } from "node:test"
import { Effect, Layer } from "effect"
import type { RawAccess } from "rivetkit/db"
import { commands, run, Store, type Command, type Input } from "../src/index.ts"
import { appendUnit, projectSchema, storage, unitSchema, type Project } from "../src/rivet/ledger.ts"
import { confirm, draft, example, ref } from "./helpers.ts"

// Exercise the journal against separate databases. Inject loss of an
// acknowledgement after the first actor commits its revision.
function database(t: TestContext) {
  const sql = new DatabaseSync(":memory:")
  t.after(() => sql.close())
  const db: RawAccess = {
    async execute<T extends Record<string, unknown>>(query: string, ...args: unknown[]) {
      return sql.prepare(query).all(...args as SQLInputValue[]) as T[]
    },
    async transaction(callback) {
      sql.exec("BEGIN")
      try {
        const result = await callback(db)
        sql.exec("COMMIT")
        return result
      } catch (e) {
        sql.exec("ROLLBACK")
        throw e
      }
    },
    async close() { sql.close() }
  }
  return db
}

test("a partially saved multi-unit change is invisible until the same durable batch is published", async t => {
  const db = database(t)
  const units = new Map<string, RawAccess>()
  await projectSchema(db)
  let interrupt = true
  const project: Project = { db, scope: "sample", units: {
    async append(v) {
      let actor = units.get(v.id)
      if (!actor) {
        actor = database(t)
        await unitSchema(actor)
        units.set(v.id, actor)
      }
      await appendUnit(actor, v.id, v)
      if (interrupt) { interrupt = false; throw new Error("Connection lost") }
    },
    async fetch(id, revision) {
      const [row] = await units.get(id)!.execute("SELECT body FROM revisions WHERE revision=?", revision)
      return String(row!.body)
    }
  } }
  const invoke = <K extends Command>(name: K, value: Input<K>) => {
    const local = storage(project, { name, value: commands[name].parse(value) })
    return Effect.runPromise(run(name, value).pipe(Effect.provide(Layer.succeed(Store, local))))
  }
  const artifact = await invoke("explore", { requestId: "start", artifacts: [{ name: "Meeting", text: "Keyboard" }] })
  const source = ref(artifact, "artifact").id
  const opened = await invoke("discovery", { requestId: "open", sources: [source] })
  const reviewed = await invoke("review", draft(ref(opened, "discovery"), [example(source, "Focus"), example(source, "Navigation")]))
  const ruling = confirm(reviewed, "R1", "R2")
  await assert.rejects(invoke("rule", ruling), { code: "storage" })
  assert.equal(units.size, 1)
  const [first] = units.keys()
  assert.equal((await db.execute("SELECT * FROM pending")).length, 1)
  assert.equal((await db.execute("SELECT * FROM receipts WHERE id=?", ruling.requestId)).length, 0)
  assert.deepEqual(await invoke("list", {}), { items: [] })
  assert.equal((await invoke("get", { id: ruling.id })).revision, ruling.revision)
  await assert.rejects(invoke("get", { id: first! }), { code: "not_found" })

  const saved = await invoke("rule", ruling)
  assert.equal(first, ref(saved, "unit").id)
  assert.deepEqual(saved, await invoke("rule", ruling))
  await assert.rejects(invoke("rule", { ...ruling, words: "Different" }), { code: "request_reused" })
  assert.equal(units.size, 2)
  for (const actor of units.values()) assert.equal((await actor.execute("SELECT * FROM revisions")).length, 1)
  assert.equal((await db.execute("SELECT * FROM pending")).length, 0)
  assert.equal((await db.execute("SELECT * FROM receipts WHERE id=?", ruling.requestId)).length, 1)
  assert.equal((await invoke("list", { state: "staged" })).items.length, 2)
  const rows = await db.execute("SELECT body FROM history WHERE kind='unit'")
  for (const row of rows) {
    assert.match(String(row.body), /"sha256":/)
    assert.doesNotMatch(String(row.body), /Observation log/)
  }
  const original = await invoke("get", { id: first! })
  assert.match(JSON.stringify(original), /Observation log/)
})
