import assert from "node:assert/strict"
import { test } from "node:test"
import { createExploreHost, defaultGrant, type ExploreTransport, type ExploreGrant, type ControlReply,
  type AppendReply, type RecallReply } from "../src/index.ts"
import { createPiWriter } from "../src/pi-extension.ts"

const inquiryId = "inq_" + "3".repeat(32)
const branch = "branch"
const guideHash = "4".repeat(64)
const selection = { turnRef: "one", name: "excerpt", label: "idea" as const, progress: "test", topics: [] }
const invitation = () => defaultGrant(false, { branch, writeModes: ["session"] })
const turn = (text: string) => ({ turnId: "one", message: { role: "user", content: text } })

function transport(): ExploreTransport {
  return {
    async control(input) {
      return { v: 1, requestId: input.requestId, inquiryId,
        revision: input.action === "open" ? 1 : input.expectedRevision + 1,
        state: input.action === "pause" ? "paused" : input.action === "close" ? "closed" : "active" }
    },
    async append(input) {
      return { v: 1, inquiryId, requestId: input.requestId, revision: input.expectedRevision + 1,
        traceId: "tr_" + "2".repeat(32), artifact: { id: "art_" + "1".repeat(32), revision: 1 } }
    },
    async view() {
      return { v: 1, inquiryId, through: 1, coverage: "selected_passages", items: [], optional: [], gaps: [] }
    }
  }
}

test("late network replies cannot reauthorize, retain excluded text, publish more finds or inject recalled evidence", async () => {
  const opening = Promise.withResolvers<ControlReply>()
  const paused = createExploreHost({ guideHash, branch, transport: { ...transport(), control: () => opening.promise } })
  paused.authorize(invitation())
  const start = paused.open("session")
  paused.onSessionBoundary("reload")
  opening.resolve({ v: 1, requestId: "start", inquiryId, revision: 1, state: "active" })
  await assert.rejects(start, { code: "forbidden" })
  assert.equal(paused.status.grantActive, false)
  assert.equal(paused.status.inquiryId, null)

  const pending = Promise.withResolvers<AppendReply>()
  const waiting = Promise.withResolvers<RecallReply>()
  const sends: ExploreGrant[] = []
  const host = createExploreHost({
    guideHash, branch, extractFinds: () => [selection, selection], resolveFocus: () => ({ topic: "old" }),
    transport: { ...transport(), view: () => waiting.promise,
      append: async (_, grant) => { sends.push(grant!); return pending.promise } }
  })
  host.authorize(invitation())
  await host.open("session")
  const writing = host.onMessageEnd(turn("First thought."))
  const context = host.onContext({ messages: [turn("Focus").message] })
  await host.pause()
  assert.equal(sends[0]!.revoked, true)
  await assert.rejects(host.resume(), { code: "forbidden" })
  assert.deepEqual(await host.reconcilePending(), [])
  assert.equal(host.status.grantActive, false)
  assert.equal(host.status.visibleTurnCount, 0)
  waiting.resolve({ v: 1, inquiryId, through: 1, coverage: "selected_passages",
    items: [], gaps: [{ reason: "never disclose" }], optional: [] })
  pending.resolve({ v: 1, inquiryId, requestId: "earlier", traceId: "x", revision: 2, artifact: { id: "x", revision: 1 } })
  assert.equal(await context, undefined)
  assert.deepEqual(await writing, [])
  assert.equal(sends.length, 1)
  assert.equal(host.status.state, "paused")
  await host.onMessageEnd(turn("Off the record"))
  await host.resume(invitation())
  await assert.rejects(host.contribute(selection), { code: "invalid_input" })
})

test("verified selection never expands to ongoing permission or silently consumes another passage", async () => {
  const host = createExploreHost({ guideHash, branch, transport: transport(), extractFinds: () => [selection] })
  await host.onMessageEnd(turn("Not enrolled."))
  assert.equal(host.status.visibleTurnCount, 0)
  const selected = defaultGrant(false, { branch, writeModes: ["selected"] })
  host.authorize(selected)
  await assert.rejects(host.open("session"), { code: "forbidden" })
  await host.open("selected")
  assert.deepEqual(await host.onMessageEnd(turn("Twice. Twice. New.")), [])
  await assert.rejects(host.contribute({ ...selection, passage: "Twice." }), { code: "invalid_input" })
  const first = await host.contribute({ ...selection, passage: "New." })
  assert.ok(first)
  await assert.rejects(host.contribute({ ...selection, passage: "Twice. New." }), { code: "request_reused" })
  await host.pause()
  await host.resume(defaultGrant(false, { branch }))
  assert.equal(host.status.mode, "selected")
  await host.onMessageEnd(turn("Don’t save the rest of this, please."))
  assert.equal(host.status.grantActive, false)
  await assert.rejects(host.resume(), { code: "forbidden" })
})

test("a conversation-only quick request gets one local length cue, no capture or durable inference", async () => {
  const openings: string[] = []
  const local = transport()
  const writer = createPiWriter({ ...local,
    async control(input, grant) { openings.push(input.action); return local.control(input, grant) },
    async method() { return { text: "Independent method", hash: guideHash } }
  }, "project")
  const ctx = { hasUI: true, isIdle: () => true, sessionManager: { getSessionId: () => "id", getBranch: () => [] },
    ui: { notify() {}, confirm: async () => false, async editor() { return undefined }, async select() { return undefined }, setStatus() {} } }
  await writer.command("", ctx)
  const text = "I have three options. Could I get a quick analysis?"
  await writer.input({ source: "interactive", text }, ctx)
  const messages = [turn(text).message]
  await writer.message(turn(text), ctx)
  const prompt = writer.context({ messages }, ctx)
  assert.match(JSON.stringify(prompt), /one to three sentences/)
  assert.match(JSON.stringify(prompt), /conversation only/)
  assert.doesNotMatch(JSON.stringify(prompt), /madeWellFind/)
  assert.deepEqual(messages, [turn(text).message])
  const deep = "A quick take isn't enough. I want the full report."
  await writer.input({ source: "interactive", text: deep }, ctx)
  assert.doesNotMatch(JSON.stringify(writer.context({ messages: [turn(deep).message] }, ctx)), /one to three sentences/)
  await writer.input({ source: "interactive", text: "That's enough. Let's leave it there." }, ctx)
  assert.equal(writer.context({ messages }, ctx), undefined)
  assert.deepEqual(openings, [])
})

test("a delayed UI confirmation cannot open a fork, and inactive writers do no I/O", async () => {
  const consent = Promise.withResolvers<boolean>()
  let calls = 0
  const writer = createPiWriter({ ...transport(), async method() { calls++; return { text: "method", hash: guideHash } } }, "project")
  const ctx = { hasUI: true, isIdle: () => true, sessionManager: { getSessionId: () => "id", getBranch: () => [] },
    ui: { notify() {}, confirm: () => consent.promise, async editor() { return undefined }, async select() { return undefined }, setStatus() {} } }
  await writer.input({ source: "interactive", text: "Try again" }, ctx)
  await writer.message(turn("Try again"), ctx)
  assert.equal(writer.context({ messages: [] }, ctx), undefined)
  const pending = writer.command("collect", ctx)
  writer.boundary(ctx)
  consent.resolve(true)
  await pending
  assert.equal(calls, 0)
})
