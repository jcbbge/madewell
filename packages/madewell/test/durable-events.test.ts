import { test } from "node:test"
import { strict as assert } from "node:assert"
import { Effect } from "effect"
import { bindDurableExplore, ExploreGrantService, methods, run, sqlite, type DurablePort } from "../src/index.ts"
import { project } from "./helpers.ts"

test("a dedicated durable host verifies each reply against exactly the two owned entries", async t => {
  for (const fault of ["none", "request", "root", "submission", "role", "partial", "prompt", "answer", "tool", "incomplete"]) {
    const { root, invoke } = project(t)
    const catalog = methods()
    const user = "Let’s explore a changing sky"
    const reply = "What is different? ☁"
    const projected: boolean[] = []
    const notices: string[] = []
    const reads: number[] = []
    let rootId = 4
    let request = ""
    const actor: DurablePort = {
      harness: { root: async () => ({ id: rootId }) },
      async prompt(text, opts) {
        assert.equal(opts.conversationId, 4)
        assert.equal(opts.whenBusy, "reject")
        assert.equal(text, user)
        request = opts.requestId
        return { status: fault === "incomplete" ? "unanswered" : "done", submissionId: 5, text: reply }
      },
      submission: { status: async id => ({
        type: "input", status: "done", id: fault === "submission" ? 500 : id,
        requestId: fault === "request" ? "elsewhere" : request, conversationId: fault === "root" ? 7 : 4,
        entry: 6, answer: 10
      }) },
      conversation: { async entries(conversationId, query, limit) {
        assert.equal(limit, 1)
        assert.equal(query.minEntryId, query.maxEntryId)
        const id = query.minEntryId
        reads.push(id)
        const role = id === 6 ? "user" : "assistant"
        const text = id === 6 ? (fault === "prompt" ? "UNRELATED-FOREIGN-ENTRY" : user) : (fault === "answer" ? "wrong" : reply)
        const message = { role: fault === "role" ? "system" : role, stopReason: fault === "partial" ? "length" : "stop",
          content: id === 6 ? text : [{ type: "thinking", thinking: "private" },
            { type: fault === "tool" ? "toolCall" : "text", text }] }
        return { items: [{ id, conversationId, kind: "pi." + role, model: [message] }] }
      } }
    }
    const session = bindDurableExplore({
      actor, occurrence: "namespace/test-actor", notify: s => notices.push(s),
      async projectGuide(id, guide) { assert.equal(id, rootId); projected.push(guide.includes("You are the Explorer")) },
      enrollment: { project: "fixture", async connect() {
        return { method: async () => ({ text: catalog.files["explore/SKILL.md"]!, hash: catalog.phases[0]!.steps[0]!.sha256 }),
          capture: (message, grant) => Effect.runPromise(run("capture", message, catalog).pipe(
            Effect.provideService(ExploreGrantService, { ...grant, operator: "test" }), Effect.provide(sqlite(root))
          )) }
      } }
    })
    const input = { id: "first", source: "interactive" as const, text: user }
    await session.prompt(input)
    assert.deepEqual(projected, [true])
    assert.equal(session.status?.state, fault === "none" ? "active" : "gap", fault)
    const history = await invoke("archive", session.status!.exchange!)
    assert.equal(history.kind, "exchange")
    assert.deepEqual(history.turns.map(item => item.artifact.data.text), fault === "none" ? [user, reply] : [user])
    assert.ok(!JSON.stringify(history).includes("UNRELATED-FOREIGN-ENTRY"))
    if (fault === "none") assert.deepEqual(reads, [6, 10])
    else assert.match(notices.at(-1)!, /gap/)
    rootId++
    await assert.rejects(session.prompt(input), /conversation changed/)
    assert.equal(session.status, undefined)
    session.close()
  }
})
