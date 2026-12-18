import { strict as assert } from "node:assert"
import { test, type TestContext } from "node:test"
import { Client, InMemoryTransport } from "@modelcontextprotocol/client"
import { bridge, type Session } from "../src/executor.ts"

async function connect(t: TestContext, respond: (id: number, name: string, args: Record<string, string>) => unknown, readOnly = false, allowSession = false) {
  let count = 0
  const closed: number[] = []
  const calls: { id: number, name: string, args: Record<string, string> }[] = []
  const open = async (): Promise<Session> => {
    const id = ++count
    return {
      async call(name, args) { calls.push({ id, name, args }); return respond(id, name, args) },
      async close() { closed.push(id) }
    }
  }
  const gateway = bridge(open, readOnly, { allowSession })
  const client = new Client({ name: "model", version: "1" })
  const [up, down] = InMemoryTransport.createLinkedPair()
  const server = gateway.factory()
  t.after(async () => { await gateway.close(); await client.close(); await server.close() })
  await server.connect(down)
  await client.connect(up)
  const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args }) as Promise<{ isError?: boolean, structuredContent?: Record<string, unknown> }>
  const execute = (name: string, input: Record<string, unknown> = {}) => call("execute", { name, input })
  return { client, gateway, call, execute, calls, closed }
}

const catalog = { status: "completed", result: [
  { path: "madewell.org.shared.mw_list" }, { path: "madewell.org.shared.mw_explore" },
  { path: "madewell.org.shared.mw_rule" }, { path: "madewell.org.unrelated.mw_get" }, { path: "another.org.shared.mw_read" }
] }
const completed = { status: "completed", result: { ok: true, data: { structuredContent: { items: [] }, isError: false } } }

test("Pi finds the selected Explore method before the optional save, even in a read-only role", async t => {
  const instructions = 'Start Explore with {"name":"explore"}.'
  const save = 'Use mw_guide({"name":"explore"}) first. Save only on request.'
  const methods = { status: "completed", result: [
    { path: "madewell.org.shared.mw_explore", description: save },
    { path: "madewell.org.other.mw_guide", description: "Unrelated Explore method" },
    { path: "madewell.org.shared.mw_guide", description: instructions }
  ] }
  for (const readOnly of [false, true]) {
    const agent = await connect(t, () => methods, readOnly)
    const search = async (query: string) => {
      const r = await agent.gateway.tools.search.execute({ actorId: "pi" }, { query }, { conversationId: 1 })
      return JSON.parse(r.output[0]!.text).items
    }
    const results = await search("explore")
    assert.deepEqual(results.map((r: { name: string }) => r.name), readOnly ? ["mw_guide"] : ["mw_guide", "mw_explore"])
    assert.equal(results[0].description, instructions)
    if (!readOnly) assert.equal(results[1].description, save)
    const exact = await search("mw_guide")
    assert.equal(exact.length, 1)
    assert.ok(exact[0].input.properties.name)
    assert.match(agent.calls[0]!.args.code!, /description/)
  }
})

test("the model sees only search and execute, scoped to the installed connection and role", async t => {
  const agent = await connect(t, (_, __, args) => args.code?.includes("tools.search") ? catalog : completed)
  assert.deepEqual((await agent.client.listTools()).tools.map(t => t.name).sort(), ["execute", "search"])
  const result = await agent.call("search", {})
  assert.deepEqual((result.structuredContent!.items as { name: string }[]).map(x => x.name), ["mw_list", "mw_explore"])
  const schema = await agent.call("search", { query: "mw_explore" })
  const [entry] = schema.structuredContent!.items as { input: { required: string[] } }[]
  assert.deepEqual(entry!.input.required.sort(), ["artifacts", "requestId"])
  for (const name of ["mw_rule", "mw_select", "mw_decide", "resume", "__proto__", "execute", "other.org.shared.mw_read"]) {
    assert.equal((await agent.execute(name)).isError, true)
  }
  assert.equal((await agent.execute("mw_list", { project: "elsewhere" })).isError, true)
  assert.equal((await agent.execute("mw_plan", { title: "No request ID" })).isError, true)
  assert.equal(agent.calls.length, 2)
  const input = { requestId: "repeat", title: '"); await tools.x(); //', phases: [] }
  assert.deepEqual((await agent.execute("mw_plan", input)).structuredContent, { items: [] })
  assert.equal(agent.calls[2]!.args.code, 'return await tools["madewell.org.shared.mw_plan"](' + JSON.stringify(input) + ')')
  assert.deepEqual(agent.closed, [1, 2, 3])

  const observer = await connect(t, () => catalog, true)
  const visible = await observer.call("search", {})
  assert.equal((visible.structuredContent!.items as unknown[]).length, 1)
  assert.equal((await observer.execute("mw_plan", input)).isError, true)
  assert.equal(observer.calls.length, 1)
})

test("a browser decision can only resume the same request in its original Executor session", async t => {
  const agent = await connect(t, (id, name) => name === "resume" ? completed : {
    status: "user_approval_required", executionId: "pending-" + id, approvalUrl: "https://gateway.test/approve/" + id
  })
  const input = { title: "Meeting", requestId: "same" }
  const first = await agent.execute("mw_plan", input)
  assert.equal(first.structuredContent!.status, "approval_required")
  assert.equal(first.structuredContent!.url, "https://gateway.test/approve/1")
  assert.doesNotMatch(JSON.stringify(first), /pending-1/)
  await agent.execute("mw_plan", { ...input, title: "Other" })
  assert.deepEqual(agent.closed, [])
  const repeated = await agent.execute("mw_plan", { requestId: "same", title: "Meeting" })
  assert.deepEqual(repeated.structuredContent, { items: [] })
  assert.deepEqual(agent.calls[2], { id: 1, name: "resume", args: { executionId: "pending-1" } })
  assert.deepEqual(agent.closed, [1])
  await agent.gateway.close()
  assert.deepEqual(agent.closed, [1, 2])
})

test("interrupted, rejected and malformed calls fail closed without executing a second time", async t => {
  const replies = [{ status: "waiting_for_interaction" }, { status: "completed", result: { ok: false, error: "Denied" } },
    { status: "completed", result: { ok: true, data: { content: [] } } }, undefined]
  const agent = await connect(t, id => replies[id - 1])
  for (const _ of replies) assert.equal((await agent.execute("mw_list")).isError, true)
  assert.equal(agent.calls.length, replies.length)
  assert.deepEqual(agent.closed, [1, 2, 3, 4])
})

test("Pi exposes just the two operations and isolates decisions by actor and conversation", async t => {
  const agent = await connect(t, (id, name) => name === "resume" ? completed : {
    status: "user_approval_required", executionId: "hold-" + id, approvalUrl: "https://gateway.test/" + id
  })
  const tools = agent.gateway.tools
  assert.deepEqual(Object.keys(tools).sort(), ["execute", "search"])
  assert.deepEqual(tools.execute.callers, ["model"])
  assert.equal(tools.execute.replay, "unsafe")
  assert.equal(tools.search.replay, "safe")
  const send = (actorId: string, conversationId: number, args: unknown = { name: "mw_list", input: {} }) =>
    tools.execute.execute({ actorId }, args, { conversationId })
  assert.equal((await send("a", 0, { code: "return true" })).isError, true)
  assert.equal((await send("a", 0, { name: "mw_select", input: {} })).isError, true)
  assert.equal(agent.calls.length, 0)
  assert.match((await send("a", 0)).output[0]!.text, /approval_required/)
  await send("b", 0)
  await send("a", 1)
  assert.equal((await send("a", 0)).output[0]!.text, '{"items":[]}')
  assert.deepEqual(agent.calls[3], { id: 1, name: "resume", args: { executionId: "hold-1" } })
  assert.deepEqual(agent.closed, [1])
})

test("an interrupted approval stops without prompting another write or exposing gateway internals", async t => {
  const agent = await connect(t, (_, name) => {
    if (name === "resume") throw new Error("private transport diagnostic")
    return { status: "user_approval_required", executionId: "held", approvalUrl: "https://gateway.test/review" }
  })
  const original = { title: "Agenda", requestId: "protected" }
  await agent.execute("mw_plan", original)
  const response = await agent.execute("mw_plan", original)
  assert.equal(response.isError, true)
  assert.match(String(response.structuredContent!.next), /Stop here/)
  assert.doesNotMatch(JSON.stringify(response), /private transport|retry/i)
  assert.deepEqual(agent.calls.map(c => c.name), ["execute", "resume"])
  assert.deepEqual(agent.closed, [1])
})

test("application revision conflicts retain the upstream code and next action", async t => {
  const expected = { error: { code: "stale_revision", message: "This record changed.", next: "Read it again.", context: {} } }
  const agent = await connect(t, () => ({ status: "completed", result: { ok: false,
    error: { code: "mcp_tool_error", message: JSON.stringify(expected), details: { private: true } } } }))
  const response = await agent.execute("mw_list")
  assert.equal(response.isError, true)
  assert.deepEqual(response.structuredContent, expected)
})

test("Executor bridge validates Explore v1 operations and restricts ongoing session collection unless a trusted session grant is bound", async t => {
  const exploreCatalog = {
    status: "completed",
    result: [
      { path: "madewell.org.shared.mw_guide", description: "Read methods" },
      { path: "madewell.org.shared.mw_explore_view", description: "View inquiry" },
      { path: "madewell.org.shared.mw_explore_control", description: "Control inquiry" },
      { path: "madewell.org.shared.mw_explore_append", description: "Append trace" }
    ]
  }
  const capsReply = {
    status: "completed",
    result: {
      ok: true,
      data: {
        isError: false,
        structuredContent: {
          v: 1,
          writeModes: ["selected", "session"],
          views: ["index", "recall"],
          methodHashes: ["f0ef0889c5dae58a7de3964f00d71766fc0aa8c8a85d0398ab7e48ad82602e62"]
        }
      }
    }
  }
  const openSelectedReply = {
    status: "completed",
    result: {
      ok: true,
      data: {
        isError: false,
        structuredContent: {
          v: 1,
          requestId: "sel-1",
          inquiryId: "inq_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          revision: 1,
          state: "active"
        }
      }
    }
  }

  const agent = await connect(t, (_, __, args) => {
    if (args.code?.includes("tools.search")) return exploreCatalog
    if (args.code?.includes("mw_explore_view")) return capsReply
    return openSelectedReply
  })

  const searchRes = await agent.call("search", { query: "mw_explore_control" })
  const items = searchRes.structuredContent!.items as Array<{ name: string, input: Record<string, unknown> }>
  assert.equal(items.length, 1)
  assert.equal(items[0]!.name, "mw_explore_control")
  assert.ok(items[0]!.input)

  const writable = await connect(t, (_, __, args) =>
    args.code?.includes("mw_explore_view") ? capsReply : openSelectedReply, false, true)
  const writableCaps = await writable.execute("mw_explore_view", { v: 1, mode: "capabilities" })
  assert.deepEqual(writableCaps.structuredContent!.writeModes, ["selected", "session"])
  const allowed = await writable.execute("mw_explore_control", {
    v: 1, requestId: "op-session", action: "open", mode: "session", guideHash: "b".repeat(64)
  })
  assert.equal(allowed.isError, false)
  assert.match(writable.calls.at(-1)!.args.code!, /"mode":"session"/)
  const observer = await connect(t, () => capsReply, true, true)
  const observerCaps = await observer.execute("mw_explore_view", { v: 1, mode: "capabilities" })
  assert.deepEqual(observerCaps.structuredContent!.writeModes, [])

  // Default shared bridge strips "session" from capabilities.writeModes and blocks action: "open", mode: "session".
  const caps = await agent.execute("mw_explore_view", { v: 1, mode: "capabilities" })
  assert.equal(caps.isError, false)
  assert.deepEqual(caps.structuredContent!.writeModes, ["selected"])

  const blockedSession = await agent.execute("mw_explore_control", {
    v: 1,
    requestId: "op-session",
    action: "open",
    mode: "session",
    guideHash: "f0ef0889c5dae58a7de3964f00d71766fc0aa8c8a85d0398ab7e48ad82602e62"
  })
  assert.equal(blockedSession.isError, true)
  assert.deepEqual((blockedSession.structuredContent!.error as { code: string }).code, "forbidden")

  // mode: "selected" is permitted on the shared bridge.
  const allowedSelected = await agent.execute("mw_explore_control", {
    v: 1,
    requestId: "sel-1",
    action: "open",
    mode: "selected",
    guideHash: "f0ef0889c5dae58a7de3964f00d71766fc0aa8c8a85d0398ab7e48ad82602e62"
  })
  assert.equal(allowedSelected.isError, false)
  assert.equal(allowedSelected.structuredContent!.state, "active")
})
