import { strict as assert } from "node:assert"
import { execFile } from "node:child_process"
import { readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { promisify } from "node:util"
import { Effect } from "effect"
import { poll, sqlite, sqliteStorage } from "../src/index.ts"
import { project, ref } from "./helpers.ts"

const exec = promisify(execFile)

test("competing command processes agree on one receipt and one revision", async t => {
  const { root, invoke } = project(t)
  const args = [resolve("dist/cli.js"), "--project", root, "plan", "Review", "--request-id", "one"]
  const replies = await Promise.all(Array.from({ length: 5 }, () => exec(process.execPath, args)))
  for (const reply of replies) assert.equal(reply.stdout, replies[0]?.stdout)
  const { items } = await invoke("list", { kind: "plan" })
  assert.equal(items.length, 1)
  const attempts = await Promise.allSettled(["One", "Two"].map(title => exec(process.execPath,
    [args[0]!, "--project", root, "agenda", items[0]!.id + "@1", "phase", title])))
  assert.equal(attempts.filter(a => a.status === "fulfilled").length, 1)
  assert.match(String(attempts.find(a => a.status === "rejected")!.reason), /stale_revision/)
  const retry = await invoke("plan", { title: "Review", requestId: "one", phases: [] })
  assert.deepEqual(retry, JSON.parse(replies[0]!.stdout))
  await assert.rejects(invoke("plan", { title: "Different", requestId: "one" }), { code: "request_reused" })
  const current = await invoke("get", { id: items[0]!.id })
  assert.equal(current.revision, 2)
  const dir = join(root, ".madewell", "local")
  assert.equal(readFileSync(join(dir, ".gitignore"), "utf8"), "*\n")
  assert.equal(statSync(join(dir, "work.sqlite")).mode & 0o077, 0)
  assert.deepEqual(readdirSync(dir).sort(), [".gitignore", "work.sqlite"])
})

test("pages keep a stable view as the items change and do not leak source contents", async t => {
  const { invoke, root } = project(t)
  const read = () => Effect.runPromise(poll({}).pipe(Effect.provide(sqlite(root))))
  const filenames = ["a", "b", "c"]
  await invoke("explore", { requestId: "data", artifacts: filenames.map(name => ({ name, text: "Private" })) })
  const page = await invoke("list", { kind: "artifact", limit: 1 })
  assert.equal(page.items[0]?.title, "c")
  assert.doesNotMatch(JSON.stringify(page), /Private/)
  assert.ok(page.cursor)
  await invoke("explore", { requestId: "more", artifacts: [{ name: "d", text: "Private" }] })
  const rest = await invoke("list", { kind: "artifact", cursor: page.cursor })
  assert.deepEqual(rest.items.map(item => item.title), ["b", "a"])
  await assert.rejects(invoke("list", { kind: "plan", cursor: page.cursor }), { code: "invalid_cursor" })
  await assert.rejects(invoke("list", { kind: "plan", owner: "Avery" }), { code: "invalid_input" })
  const dir = join(root, ".madewell", "local")
  const before = statSync(join(dir, "work.sqlite")).mtimeMs
  const cursor = await read()
  await invoke("get", { id: page.items[0]!.id })
  assert.equal((await read()).cursor, cursor.cursor)
  assert.equal(statSync(join(dir, "work.sqlite")).mtimeMs, before)
  assert.deepEqual(readdirSync(dir).sort(), [".gitignore", "work.sqlite"])
})

test("an expired poll position signals a gap, including on a different project", async t => {
  const one = project(t), two = project(t)
  const store = sqliteStorage(one.root)
  const start = await Effect.runPromise(store.read(view => view.poll({}, 1)))
  await one.invoke("plan", { requestId: "one", title: "admin" })
  const now = Date.now() + 10000
  const changed = await Effect.runPromise(store.read(view => view.poll({ cursor: start.cursor, maxAgeMs: 1 }, now)))
  assert.equal(changed.truncated, true)
  assert.deepEqual(changed.events, [])
  const foreign = await Effect.runPromise(poll({ cursor: start.cursor }).pipe(Effect.provide(sqlite(two.root))))
  assert.equal(foreign.truncated, true)
  assert.deepEqual(readdirSync(two.root), [])
})

test("a link cannot redirect the local database or publish project files as methods", async t => {
  const { root, invoke } = project(t), external = project(t)
  symlinkSync(external.root, join(root, ".madewell"))
  await assert.rejects(invoke("plan", { requestId: "plan", title: "Admin" }), { code: "unsafe_path" })
  await assert.rejects(invoke("list", {}), { code: "unsafe_path" })
  assert.deepEqual(readdirSync(external.root), [])
  const config = join(root, "config.json")
  writeFileSync(config, JSON.stringify({ version: 1, phases: [{ id: "read", steps: [{ skill: "outside", from: "local" }] }] }))
  symlinkSync(external.root, join(root, "skills"))
  const { methods } = await import("../src/index.ts")
  assert.throws(() => methods(config), { code: "invalid_input" })
})

test("a failed batch does not leave artifacts, events or a durable retry record", async t => {
  const { root, invoke } = project(t)
  const draft = { requestId: "r", artifacts: [{ name: "One", text: "Evidence" }] }
  await assert.rejects(invoke("explore", { ...draft, artifacts: [...draft.artifacts, {
    name: "Missing parent", text: "Question", parents: ["art_" + "0".repeat(32)]
  }] }), { code: "not_found" })
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 0)
  const empty = await Effect.runPromise(poll({}).pipe(Effect.provide(sqlite(root))))
  const response = await invoke("explore", draft)
  const feed = await Effect.runPromise(poll({ cursor: empty.cursor }).pipe(Effect.provide(sqlite(root))))
  assert.deepEqual(feed.events.map(e => e.id), [ref(response, "artifact").id])
})
