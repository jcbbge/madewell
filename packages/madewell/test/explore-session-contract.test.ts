import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test, type TestContext } from "node:test"
import { Effect } from "effect"
import {
  defaultGrant, ExploreGrantService, methods, run, sqlite, type Capture, type ExploreGrant, type Ref
} from "../src/index.ts"
import { project, ref } from "./helpers.ts"

function session(t: TestContext) {
  const { root, invoke } = project(t)
  const catalog = methods()
  const steps = catalog.phases.find(p => p.id === "explore")!.steps
  const guideHash = steps[0]!.sha256
  const grant = defaultGrant(false, {
    operator: "fixture operator", branch: "a".repeat(64), writeModes: ["session"],
    expiresAt: Date.now() + 60_000, sourceVerification: "trusted_event"
  })
  const send = (requestId: string, event: Capture["event"], authority: ExploreGrant = grant) =>
    Effect.runPromise(run("capture", { requestId, event }, catalog).pipe(
      Effect.provideService(ExploreGrantService, authority),
      Effect.provide(sqlite(root))
    ))
  const open = { action: "open", phase: "explore", explore: { guideHash } } as const
  return { invoke, send, open, grant, catalog, steps }
}

test("a rejected Explore open leaves no partial session or consumed request ID", async t => {
  const { invoke, send, open } = session(t)
  const none = async () => {
    for (const kind of ["exchange", "inquiry", "trace", "artifact"] as const) {
      assert.deepEqual((await invoke("list", { kind })).items, [])
    }
  }
  await assert.rejects(send("missing-authority", open, defaultGrant(true)), { code: "forbidden" })
  await none()
  await assert.rejects(send("wrong-phase", { ...open, phase: "discovery" }), { code: "invalid_input" })
  await none()
  await assert.rejects(send("ambiguous-link", { ...open, anchor: { id: "inq_" + "0".repeat(32), revision: 1 } }), {
    code: "invalid_input"
  })
  await none()
  await assert.rejects(send("new-session", { ...open, explore: { guideHash: "0".repeat(64) } }), {
    code: "invalid_input"
  })
  await none()
  const receipt = await send("new-session", open)
  assert.deepEqual(receipt.changes.map(change => change.kind).sort(), ["exchange", "inquiry"])
  assert.deepEqual(await send("new-session", open), receipt)
  assert.equal((await invoke("list", { kind: "exchange" })).items.length, 1)
  assert.equal((await invoke("list", { kind: "inquiry" })).items.length, 1)
})

test("one trusted Explore session preserves visible turns, corrections and linked lifecycle", async t => {
  const { invoke, send, open, grant, catalog, steps } = session(t)
  const receipt = await send("start", open)
  const opening = ref(receipt, "exchange")
  const inquiry = ref(receipt, "inquiry")
  assert.equal(opening.revision, 1)
  assert.equal(inquiry.revision, 1)

  const openingArchive = await invoke("archive", opening)
  assert.equal(openingArchive.kind, "exchange")
  assert.deepEqual(openingArchive.record.data.anchor, inquiry)
  assert.deepEqual(openingArchive.record.data.inquiry, inquiry)
  const pinned = steps.map(step => ({ ...step, text: catalog.files[step.skill + "/SKILL.md"] }))
  assert.deepEqual(openingArchive.record.data.method, pinned)
  const initialInquiry = await invoke("archive", inquiry)
  assert.equal(initialInquiry.kind, "inquiry")
  assert.equal(initialInquiry.record.data.guideHash, open.explore.guideHash)
  assert.deepEqual(initialInquiry.record.data.method, pinned)

  const first = { by: "operator", text: "Let’s explore why a quiet room can feel crowded." } as const
  const guide = { by: "guide", text: "Does it feel noisy even when nobody else is there?" } as const
  const correction = { by: "operator", text: "No, I meant crowded by obligations.\r\nMême seule 🪶." } as const
  const turn = (previous: Ref, visible: { by: "operator" | "guide", text: string }) =>
    ({ action: "turn", previous, ...visible } as const)
  const firstEvent = turn(opening, first)
  const firstReceipt = await send("opening-turn", firstEvent)
  assert.deepEqual(await send("opening-turn", firstEvent), firstReceipt)
  await assert.rejects(send("opening-turn", { ...firstEvent, text: "Changed retry" }), { code: "request_reused" })
  const firstHead = ref(firstReceipt, "exchange")
  const firstInquiry = await invoke("archive", { id: inquiry.id })
  assert.equal(firstInquiry.kind, "inquiry")
  const [firstPassage] = firstInquiry.passages
  assert.ok(firstPassage)
  assert.equal(firstPassage.text, first.text)

  const guideEvent = turn(firstHead, guide)
  await assert.rejects(send("stale-turn", turn(opening, guide)), { code: "stale_revision" })
  await assert.rejects(send("wrong-operator", guideEvent, { ...grant, operator: "different operator" }), {
    code: "forbidden"
  })
  await assert.rejects(send("wrong-branch", guideEvent, { ...grant, branch: "b".repeat(64) }), {
    code: "forbidden"
  })
  assert.deepEqual(await invoke("archive", { id: inquiry.id }), firstInquiry)
  assert.deepEqual(await invoke("archive", { id: opening.id }), await invoke("archive", firstHead))
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 1)

  const guideHead = ref(await send("guide-turn", guideEvent), "exchange")
  const correctionHead = ref(await send("correction", turn(guideHead, correction)), "exchange")
  const exchangeArchive = await invoke("archive", correctionHead)
  assert.equal(exchangeArchive.kind, "exchange")
  assert.equal(exchangeArchive.record.id, opening.id)
  assert.equal(exchangeArchive.record.data.inquiry?.id, inquiry.id)
  assert.deepEqual(exchangeArchive.turns.map(({ by, artifact }) => ({ by, text: artifact.data.text })),
    [first, guide, correction])
  assert.deepEqual(exchangeArchive.turns.map(row => row.revision),
    [firstHead.revision, guideHead.revision, correctionHead.revision])

  const correctedInquiry = await invoke("archive", { id: inquiry.id })
  assert.equal(correctedInquiry.kind, "inquiry")
  const original = correctedInquiry.passages.find(({ trace }) => trace.id === firstPassage.trace.id)
  const corrected = correctedInquiry.passages.find(({ text, trace }) =>
    text === correction.text && trace.data.source.by === "operator")
  assert.deepEqual(original, firstPassage)
  assert.ok(corrected)
  for (const [passage, recorded] of [[firstPassage, exchangeArchive.turns[0]!], [corrected, exchangeArchive.turns[2]!]] as const) {
    const bytes = Buffer.from(recorded.artifact.data.text, "utf8")
    const digest = createHash("sha256").update(bytes).digest("hex")
    assert.deepEqual(passage.trace.data.artifact, { id: recorded.artifact.id, revision: recorded.artifact.revision })
    assert.deepEqual(passage.trace.data.span, [0, bytes.length])
    assert.equal(passage.trace.data.sha256, digest)
    assert.equal(recorded.artifact.data.sha256, digest)
    assert.equal(passage.trace.data.source.by, "operator")
    assert.equal(passage.trace.data.provenance.sourceVerification, "trusted_event")
  }
  const correctionLink = corrected.trace.data.links.find(link => link.rel === "corrects")
  assert.ok(correctionLink)
  const previous = correctedInquiry.passages.find(({ trace }) => trace.id === correctionLink.to)
  assert.ok(previous)
  assert.equal(previous.trace.data.inquiryId, inquiry.id)
  assert.ok(previous.trace.data.atRevision < corrected.trace.data.atRevision)
  assert.equal(corrected.trace.data.provenance.relationAuthority["corrects:" + correctionLink.to], "proposed")

  const state = async (exchange: Ref, expected: "paused" | "active" | "closed") => {
    const recorded = await invoke("archive", exchange)
    assert.equal(recorded.kind, "exchange")
    assert.equal(recorded.record.data.state, expected)
    const linked = recorded.record.data.inquiry!
    assert.equal(linked.id, inquiry.id)
    const selected = await invoke("archive", linked)
    assert.equal(selected.kind, "inquiry")
    assert.equal(selected.record.data.state, expected)
    assert.deepEqual(await invoke("archive", { id: inquiry.id }), selected)
    return { recorded, selected }
  }
  const paused = ref(await send("pause", { action: "pause", previous: correctionHead }), "exchange")
  const afterPause = await state(paused, "paused")
  await assert.rejects(send("paused-turn", turn(paused, first)), { code: "invalid_state" })
  assert.deepEqual(await state(paused, "paused"), afterPause)
  assert.deepEqual(await invoke("archive", { id: opening.id }), afterPause.recorded)

  const resumed = ref(await send("resume", { action: "resume", previous: paused }, {
    ...grant, branch: "b".repeat(64)
  }), "exchange")
  await state(resumed, "active")
  await assert.rejects(send("old-branch-turn", turn(resumed, first)), { code: "forbidden" })
  const stopped = ref(await send("stop", { action: "stop", previous: resumed }, {
    ...grant, branch: "b".repeat(64)
  }), "exchange")
  const afterStop = await state(stopped, "closed")
  await assert.rejects(send("stopped-turn", turn(stopped, first), { ...grant, branch: "b".repeat(64) }), {
    code: "invalid_state"
  })
  assert.deepEqual(await state(stopped, "closed"), afterStop)
  assert.deepEqual(await invoke("archive", { id: opening.id }), afterStop.recorded)
  assert.deepEqual(afterStop.recorded.turns, exchangeArchive.turns)
  assert.deepEqual(afterStop.selected.passages, correctedInquiry.passages)
  assert.equal((await invoke("list", { kind: "exchange" })).items.length, 1)
  assert.equal((await invoke("list", { kind: "inquiry" })).items.length, 1)
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 3)
})
