import { strict as assert } from "node:assert"
import { test, type TestContext } from "node:test"
import { Effect } from "effect"
import { ExploreGrantService, MadeWellError, methods, run, sqlite, type CaptureTransport } from "../src/index.ts"
import { createExploreSession, type ExploreCursor, type VisibleEvent } from "../src/explore-session.ts"
import { project } from "./helpers.ts"

const first = "Let’s explore why a quiet room feels crowded."
const ask = (id: string, text: string): VisibleEvent => ({ id, source: "interactive", by: "operator", text })
const answer = (id: string, replyTo: string, text: string): VisibleEvent => ({ id, replyTo, by: "guide", final: true, text })

function setup(t: TestContext, wrap: (capture: CaptureTransport) => CaptureTransport = send => send) {
  const { root, invoke } = project(t)
  const catalog = methods()
  let connections = 0
  const capture = wrap((data, grant) => Effect.runPromise(run("capture", data, catalog).pipe(
    Effect.provideService(ExploreGrantService, { ...grant, operator: "confirmed" }),
    Effect.provide(sqlite(root))
  )))
  const connect = async () => {
    connections++
    return { capture, head: async (id: string) => {
      const entry = await invoke("get", { id })
      assert.equal(entry.kind, "exchange")
      return entry
    }, method: async () => ({
      text: catalog.files["explore/SKILL.md"]!, hash: catalog.phases.find(p => p.id === "explore")!.steps[0]!.sha256
    }) }
  }
  const session = (cursor?: ExploreCursor, origin = "client / conversation A") =>
    createExploreSession({ origin, connect, cursor })
  return { invoke, session, get connections() { return connections } }
}

test("the authenticated launch line and every completed visible response survive duplicate client events", async t => {
  const fixture = setup(t)
  const host = fixture.session()
  for (const [i, line] of ["hi", "Do you have access to Made Well Explore?", "try again", "‘Let's explore X’",
    "Use Made Well Explore for analysis only", "Let's explore X but keep this private"].entries())
    await host.accept(ask("negative-" + i, line))
  await host.accept({ ...ask("autonomous", first), source: "extension" } as unknown as VisibleEvent)
  await host.accept(answer("unmatched", "outside", "discarded"))
  assert.equal(fixture.connections, 0)
  assert.equal(Boolean(host.status), false)
  const start = ask("one", first)
  const reply = answer("two", "one", "  A quiet room can hold obligations. 💭\r\n")
  await Promise.all([host.accept(start), host.accept(start), host.accept(reply), host.accept(reply)])
  assert.equal(host.status?.state, "active")
  assert.match(host.guide, /explore/i)
  const saved = host.status!
  assert.ok(saved.inquiry)
  assert.ok(saved.exchange)
  assert.ok(!JSON.stringify(saved).includes(first))
  assert.throws(() => fixture.session(saved, "different client"))
  const restored = fixture.session(saved)
  await restored.accept(start)
  await restored.accept(answer("late", "one", "duplicate reply"))
  const correction = ask("three", "No, I meant waiting for news.\n\n  Même seule.")
  await restored.accept(correction)
  await restored.accept({ ...answer("four", "three", "partial"), final: false } as unknown as VisibleEvent)
  await restored.accept(answer("complete", "three", "The waiting is what fills it."))
  const archive = await fixture.invoke("archive", restored.status!.exchange!)
  assert.equal(archive.kind, "exchange")
  assert.deepEqual(archive.turns.map(t => t.artifact.data.text),
    [first, reply.text, correction.text, "The waiting is what fills it."])
  assert.deepEqual(archive.turns.map(t => t.by), ["operator", "guide", "operator", "guide"])
  assert.equal((await fixture.invoke("list", { kind: "artifact" })).items.length, 4)
  assert.equal((await fixture.invoke("list", { kind: "inquiry" })).items.length, 1)
  assert.equal((await fixture.invoke("list", { kind: "exchange" })).items.length, 1)
})

test("lost receipt redrives exactly the original signed request, once", async t => {
  const requests: string[] = []
  const fixture = setup(t, send => async (data, grant) => {
    const receipt = await send(data, grant)
    if (data.event.action === "turn" && data.event.by === "guide") {
      requests.push(JSON.stringify(data))
      if (requests.length === 1) throw new MadeWellError("storage", "lost ack", "simulated")
    }
    return receipt
  })
  const host = fixture.session()
  await host.accept(ask("one", first))
  await host.accept(answer("two", "one", "A single reply."))
  assert.equal(requests.length, 2)
  assert.equal(requests[1], requests[0])
  const saved = await fixture.invoke("archive", host.status!.exchange!)
  assert.equal(saved.kind, "exchange")
  assert.equal(saved.turns.length, 2)
})

test("a cold restart can reconcile a missing reply acknowledgement without a transcript sweep", async t => {
  let failures = 0
  const fixture = setup(t, send => async (data, grant) => {
    const receipt = await send(data, grant)
    if (data.event.action === "turn" && data.event.by === "guide" && ++failures <= 2)
      throw new MadeWellError("storage", "lost ack", "simulated")
    return receipt
  })
  const host = fixture.session()
  await host.accept(ask("one", first))
  await assert.rejects(host.accept(answer("two", "one", "An uncertain turn.")), { code: "storage" })
  const saved = host.status!
  assert.equal(saved.state, "gap")
  assert.equal(saved.exchange!.revision, 2)
  assert.ok(saved.pending)
  const recovered = fixture.session(saved)
  await recovered.accept(ask("skip", "off record while interrupted"))
  await recovered.accept(ask("resume", "resume Explore"))
  assert.equal(recovered.status!.state, "active")
  await recovered.accept(ask("new", "What was the pattern?"))
  await recovered.accept(ask("stop", "stop recording"))
  const archive = await fixture.invoke("archive", recovered.status!.exchange!)
  assert.equal(archive.kind, "exchange")
  assert.equal(archive.record.data.state, "closed")
  assert.deepEqual(archive.turns.map(t => t.artifact.data.text), [first, "An uncertain turn.", "What was the pattern?"])
})

test("a withdrawal, sensitive message, stop or branch change immediately prevents more visible turns", async t => {
  const fixture = setup(t)
  const host = fixture.session()
  await host.accept(ask("one", first))
  await host.accept(ask("private", "Please do not save this"))
  await host.accept(ask("silent", "No one else should see this"))
  await host.accept(answer("late", "one", "Do not save this either"))
  assert.equal(host.status!.state, "paused")
  await host.accept(ask("back", "Resume recording."))
  await host.accept(ask("new", "Some context."))
  await host.accept(answer("secret", "new", "api_key=fixture-do-not-record"))
  assert.equal(host.status!.state, "paused")
  await host.accept(ask("end", "Stop recording."))
  await host.accept(ask("last", "after stop"))
  const last = host.status!
  assert.equal(last.state, "closed")
  const archive = await fixture.invoke("archive", last.exchange!)
  assert.equal(archive.kind, "exchange")
  assert.deepEqual(archive.turns.map(t => t.artifact.data.text), [first, "Some context."])
  host.revoke()
  await host.accept(ask("other", "Let's explore another topic."))
  assert.equal(host.status, undefined)
  assert.equal((await fixture.invoke("list", { kind: "exchange" })).items.length, 1)
})

test("authorization failures stay visible and never cause a retry with a different writer", async t => {
  let calls = 0
  const fixture = setup(t, () => async () => {
    calls++
    throw new MadeWellError("forbidden", "denied", "no retry")
  })
  const host = fixture.session()
  await assert.rejects(host.accept(ask("one", first)), { code: "forbidden" })
  assert.equal(calls, 1)
  assert.equal(host.status!.state, "gap")
  assert.equal(host.guide, "")
  assert.equal((await fixture.invoke("list", { kind: "exchange" })).items.length, 0)
})

test("invalid opening bytes and a large turn leave no orphaned exchange or inquiry", async t => {
  const fx = setup(t)
  const client = fx.session()
  for (const [index, text] of ["Let’s explore " + "x".repeat(262144), "Let's explore a lonely \ud800"].entries())
    await assert.rejects(client.accept(ask(String(index), text)), { code: "invalid_input" })
  assert.equal(fx.connections, 0)
  assert.deepEqual((await fx.invoke("list", { kind: "exchange" })).items, [])
  assert.deepEqual((await fx.invoke("list", { kind: "inquiry" })).items, [])
})

test("branch revocation during opening blocks the delayed operator turn", async t => {
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  let start!: () => void
  const ready = new Promise<void>(resolve => { start = resolve })
  const actions: string[] = []
  const fx = setup(t, next => async (request, grant) => {
    actions.push(request.event.action)
    start()
    await hold
    return next(request, grant)
  })
  const client = fx.session()
  const pending = client.accept(ask("start", first))
  await ready
  client.revoke()
  release()
  await pending
  assert.deepEqual(actions, ["open"])
  assert.deepEqual((await fx.invoke("list", { kind: "artifact" })).items, [])
})
