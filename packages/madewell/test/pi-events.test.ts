import assert from "node:assert/strict"
import { test } from "node:test"
import { Effect } from "effect"
import { ExploreGrantService, methods, run, sqlite, type Capture } from "../src/index.ts"
import { registerExploreEvents } from "../src/pi-events.ts"
import type { SessionGateway } from "../src/explore-session.ts"
import { project } from "./helpers.ts"

function context(id: string, mode = "tui") {
  const statuses: (string | undefined)[] = []
  const notices: { message: string, severity?: string }[] = []
  return {
    mode,
    hasUI: true,
    sessionManager: { getSessionId: () => id },
    ui: {
      notify(message: string, severity?: string) { notices.push({ message, severity }) },
      setStatus(_key: string, value?: string) { statuses.push(value) }
    },
    statuses, notices
  }
}
type Context = ReturnType<typeof context>
type Handler = (event: unknown, ctx: Context) => unknown

test("Pi records only trusted visible Explore events and leaves stale sessions and RPC outside recording", async t => {
  const { root, invoke } = project(t)
  const catalog = methods()
  const hash = catalog.phases.find(phase => phase.id === "explore")!.steps[0]!.sha256
  const guideMarker = "EXACT EXPLORE GUIDE FOR THIS SESSION"
  const captured: Capture[] = []
  let connections = 0
  const gateway: SessionGateway = {
    async method() { return { text: guideMarker, hash } },
    async capture(request, grant) {
      captured.push(structuredClone(request))
      assert.equal(grant.sourceVerification, "trusted_event")
      return Effect.runPromise(run("capture", request, catalog).pipe(
        Effect.provideService(ExploreGrantService, { ...grant, operator: "fixture operator" }),
        Effect.provide(sqlite(root))
      ))
    }
  }

  const handlers = new Map<string, Handler>()
  const pi = {
    on(name: string, fn: Handler) {
      assert.ok(!handlers.has(name), "unexpected duplicate event handler for " + name)
      handlers.set(name, fn)
    },
    registerCommand() { assert.fail("Natural Explore must not register commands") },
    registerTool() { assert.fail("Natural Explore must not register model tools") }
  }
  registerExploreEvents(pi as unknown as Parameters<typeof registerExploreEvents>[0], {
    project: root, connect: async () => { connections++; return gateway }
  })
  assert.ok(handlers.size > 0)

  const emit = async (name: string, event: unknown, ctx: Context) => {
    const handler = handlers.get(name)
    assert.ok(handler, "missing Pi event handler for " + name)
    return handler(event, ctx)
  }
  async function startup(ctx: Context, reason = "startup") {
    await emit("session_start", { reason }, ctx)
  }
  async function submit(ctx: Context, text: string, source = "interactive") {
    await emit("input", { source, text }, ctx)
    await emit("message_end", { message: { role: "user", content: text } }, ctx)
    const modelContext = {
      systemPrompt: "Existing system prompt.",
      messages: [{ role: "user", content: text }]
    }
    const changed = await emit("context_with_system", modelContext, ctx)
    return JSON.stringify({ modelContext, changed })
  }
  const finish = (ctx: Context, text: string, stopReason = "stop") => emit("message_end", {
    message: {
      role: "assistant", stopReason,
      content: [{ type: "thinking", text: "HIDDEN REASONING" }, { type: "text", text }]
    }
  }, ctx)
  const exchanges = async () => (await invoke("list", { kind: "exchange" })).items
  const stored = async () => {
    const [head] = await exchanges()
    assert.ok(head)
    const saved = await invoke("archive", { id: head.id })
    assert.equal(saved.kind, "exchange")
    return saved
  }

  const first = context("first-session")
  await startup(first)
  await submit(first, "Can you use Made Well?")
  await submit(first, "“Let’s explore the room”")
  await submit(first, "Try again")
  const start = "  Let’s explore why a quiet room can feel crowded.\r\n"
  await submit(first, start, "extension")
  assert.deepEqual(captured, [])
  assert.equal(connections, 0)

  const injected = await submit(first, start)
  assert.ok(injected.includes(guideMarker))
  assert.ok(injected.includes("Existing system prompt."))
  assert.equal((await exchanges()).length, 1)
  assert.ok(first.statuses.some(Boolean))
  const response = "  Is it the expectation of noise?\r\n🪶  "
  await finish(first, "Incomplete visible answer", "aborted")
  await finish(first, response)
  await finish(first, response)
  await emit("message_end", { message: { role: "toolResult", content: "RAW TOOL PAYLOAD" } }, first)
  await emit("message_end", { message: { role: "system", content: "INJECTED STARTUP TEXT" } }, first)
  const correction = "No, I meant crowded by obligations.\r\nMême seule 🪶."
  assert.ok((await submit(first, correction)).includes(guideMarker))
  const reply = "Quiet can leave more room for obligations to be felt."
  await finish(first, reply)

  await submit(first, "Pause exploring")
  await submit(first, "OFF RECORD DURING PAUSE")
  await finish(first, "ANSWER DURING PAUSE")
  assert.equal((await stored()).record.data.state, "paused")
  await submit(first, "Resume exploring")
  assert.equal((await stored()).record.data.state, "active")
  await submit(first, "Stop exploring")
  await submit(first, "AFTER STOP")
  await finish(first, "ANSWER AFTER STOP")
  const stopped = await stored()
  assert.equal(stopped.record.data.state, "closed")
  assert.deepEqual(stopped.turns.map(turn => ({ by: turn.by, text: turn.artifact.data.text })), [
    { by: "operator", text: start }, { by: "guide", text: response },
    { by: "operator", text: correction }, { by: "guide", text: reply }
  ])
  assert.doesNotMatch(JSON.stringify(captured),
    /HIDDEN REASONING|RAW TOOL PAYLOAD|INJECTED STARTUP TEXT|Incomplete visible answer|DURING PAUSE|AFTER STOP/)

  // Switch an active branch with an unfinished reply. Old callbacks can never
  // create a new inquiry or append that reply after the new branch starts.
  await submit(first, "Let’s explore how the room changes at midnight.")
  await emit("session_before_switch", {}, first)
  const second = context("second-session")
  await startup(second, "switch")
  const before = captured.length
  await finish(first, "OLD CONTEXT ANSWER")
  assert.ok(!(await submit(first, start)).includes(guideMarker))
  assert.equal(captured.length, before)
  assert.ok((await submit(second, start)).includes(guideMarker))
  await finish(second, "Fresh branch reply")
  const afterSwitch = captured.length
  await emit("session_shutdown", { reason: "shutdown" }, second)
  const afterShutdown = captured.length
  assert.ok(afterShutdown >= afterSwitch)
  await submit(second, start)
  await finish(second, "AFTER SHUTDOWN")
  assert.equal(captured.length, afterShutdown)

  const rpc = context("rpc-session", "rpc")
  await startup(rpc)
  assert.ok(!(await submit(rpc, start)).includes(guideMarker))
  await finish(rpc, "RPC ANSWER")
  assert.equal(captured.length, afterShutdown)
  assert.equal((await exchanges()).length, 3)
})
