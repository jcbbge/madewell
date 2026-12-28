import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { registerPiWork, type WorkPi, type WorkEvent } from "../src/pi-work.ts"

test("Pi delivers the twelve boundaries and isolates exposure, authority and child identity", async () => {
  const received: WorkEvent[] = []
  const handlers = new Map<string, (e: unknown, ctx: unknown) => Promise<unknown>>()
  const pi = { on(name: string, fn: (e: unknown, c: unknown) => Promise<unknown>) {
    handlers.set(name, fn)
    return () => { handlers.delete(name) }
  } } as WorkPi
  let sid = "local"
  const context = { sessionManager: { getSessionId: () => sid }, hasUI: true, mode: "tui" }
  const send = (event: string, data: object) => handlers.get(event)!(data, context)
  const unit = { project: "test", skill: "implementation" as const, id: "wu_" + "a".repeat(32), revision: 1 }
  const binding = registerPiWork(pi, unit, {
    async observe(event) { received.push(event) },
    async policy(_, call) { return call.toolName === "read" ? "allow" : "ask" },
    async permission() { return false }
  })
  await send("session_start", { reason: "new" })
  const text = "private fixture"
  for (const source of ["extension", "interactive"]) {
    await send("input", { source, text })
    await send("message_end", { message: { role: "user", content: text } })
  }
  const call = { toolName: "write", toolCallId: "call", input: { text } }
  assert.deepEqual(await send("tool_call", { ...call, toolName: "read" }), undefined)
  assert.equal((await send("tool_call", call) as { block: boolean }).block, true)
  await send("tool_execution_end", { ...call, isError: true, result: text })
  assert.equal((received.at(-1) as { executed: boolean }).executed, false)
  await binding.started("child", "research")
  await assert.rejects(binding.stopped("sibling", "returned"))
  await binding.stopped("child", "returned")
  for (const event of ["session_before_compact", "session_compact"]) {
    await send(event, { reason: "manual", willRetry: false, branchEntries: [text] })
  }
  for (const aborted of [true, false]) {
    await send("message_end", { message: { role: "assistant", content: text, stopReason: "stop" } })
    await send("agent_settled", { aborted })
  }
  sid = "another"
  assert.equal((await send("tool_call", { ...call, toolName: "read" }) as { block: boolean }).block, true)
  sid = "local"
  await send("session_shutdown", { reason: "quit" })
  await binding.dispose()
  const matrix = JSON.parse(readFileSync(new URL("../../../docs/hooks.json", import.meta.url), "utf8"))
  assert.deepEqual(new Set(received.map(e => e.event)), new Set(Object.keys(matrix.shared)))
  assert.equal(received.filter(e => e.event === "UserPromptSubmit").length, 1)
  assert.equal(received.filter(e => e.event === "Stop").length, 1)
  assert.ok(received.every(e => e.unit.id === unit.id && e.role === "maker"))
  assert.ok(!JSON.stringify(received).includes(text))
  assert.equal(handlers.size, 0)
})
