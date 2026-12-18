import { strict as assert } from "node:assert"
import { once } from "node:events"
import { execFile, spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { resolve } from "node:path"
import { test } from "node:test"
import { promisify } from "node:util"
import { project, ref } from "./helpers.ts"

test("a terminal viewer follows only its plan, renders checkbox-first and never mutates", { timeout: 15000 }, async t => {
  const { root, invoke } = project(t)
  const { id } = ref(await invoke("plan", { title: "Today", requestId: "new", budgetMinutes: 10 }), "plan")
  const node = process.execPath
  const args = [resolve("dist/cli.js"), "--project", root]
  const edit = (n: number, ...change: string[]) => promisify(execFile)(node, [...args, "agenda", id + "@" + n, ...change])
  await edit(1, "phase", "Notes")
  await edit(2, "step", "1", "Keep the original")
  const viewer = spawn(node, [...args, "view", id, "--watch"], { stdio: ["ignore", "pipe", "pipe"] })
  const closed = once(viewer, "close")
  const lines = createInterface({ input: viewer.stdout })[Symbol.asyncIterator]()
  try {
    assert.equal((await lines.next()).value, "[ ] 1 Notes")
    assert.equal((await lines.next()).value, "[ ]   1.1 Keep the original")
    await edit(3, "check", "1.1")
    assert.equal((await lines.next()).value, "[X] 1 Notes")
    assert.equal((await lines.next()).value, "[X]   1.1 Keep the original")
  } finally {
    viewer.kill("SIGTERM")
    await closed
  }
  assert.equal((await invoke("get", { id })).revision, 4)
  assert.deepEqual(await invoke("list", {}), { items: [] })
  await edit(4, "uncheck", "1.1")
  const text = (await promisify(execFile)(node, [...args, "view", id])).stdout
  assert.equal(text, "[ ] 1 Notes\n[ ]   1.1 Keep the original\n")
})
