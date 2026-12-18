import { strict as assert } from "node:assert"
import { test } from "node:test"
import { sha } from "../../src/store.ts"
import { ref } from "../../test/helpers.ts"
import { creatorView } from "../creator.ts"
import { deliveryMethods, prepareDelivery, reviewBasis, type Observation } from "../prepare.ts"
import { compareReturn } from "../returns.ts"
import { gallery } from "./gallery.ts"

const fixed = { brief: sha("one interval, no images"), conditions: sha("closed desk"), verifier: "Avery" }
const recipe = deliveryMethods()

test("a valid no-event observation can match its brief while the trial still lacks a door", async t => {
  const { invoke, read, choose, observation, trial } = await gallery(t)
  const selected = await choose(trial)
  const preview = (evidence: Observation[] = []) => read(db => prepareDelivery(db, selected, recipe, evidence))
  const waiting = await preview()
  assert.equal(waiting.needs[0]!.state, "unselected")
  assert.throws(() => reviewBasis(waiting, fixed), /unmet/)
  const observed = await choose(observation)
  const before = await invoke("list", {})
  const packet = await read(db => prepareDelivery(db, observed, recipe))
  assert.deepEqual(packet.gaps, [])
  assert.equal(packet.execution, "closed")
  const basis = reviewBasis(packet, fixed)
  const digest = sha("No arrival during the observed interval")
  assert.equal(compareReturn(basis, { basis, maker: "Mara", digest },
    { basis, candidate: digest, reviewer: "Avery", verdict: "pass", evidence: ["dated record"] }).state, "matched")

  const missing = await preview()
  assert.equal(missing.needs[0]!.state, "missing")
  const assessment: Observation = { need: missing.needs[0]!.need, output: digest,
    assessment: sha("No known door in this result"), answer: "insufficient" }
  const held = await preview([assessment])
  assert.equal(held.needs[0]!.state, "insufficient")
  assert.deepEqual(held.gaps, [assessment.need])
  assert.throws(() => reviewBasis(held, fixed), /unmet/)
  assert.deepEqual(await invoke("list", {}), before)
  for (const kind of ["plan", "decision"] as const) assert.equal((await invoke("list", { kind })).items.length, 0)
})

test("a different history can supply a usable door. Changed evidence cannot inherit a prior review", async t => {
  const { read, choose, observation, trial } = await gallery(t)
  const producer = await choose(observation)
  const selected = await choose(trial)
  const preview = (...evidence: Observation[]) => read(db => prepareDelivery(db, selected, recipe, evidence))
  const edge = (await preview()).needs[0]!
  const answer: Observation = { need: edge.need, output: sha("West entrance"), assessment: sha("West verified"), answer: "usable" }
  const packet = await preview(answer)
  assert.deepEqual(packet.gaps, [])
  assert.deepEqual(await preview(answer), packet)
  assert.equal(packet.execution, "closed")
  const prior = reviewBasis(packet, fixed)
  const changed = reviewBasis(await preview({ ...answer, output: sha("South entrance") }), fixed)
  assert.equal(compareReturn(changed, { basis: prior, maker: "Lee", digest: sha("West note") }).state, "stale")
  await assert.rejects(preview(answer, answer), /one assessment/)
  await assert.rejects(preview({ ...answer, output: "unsupported" }), /one assessment/)
  await choose(producer, "reopen")
  await assert.rejects(preview(answer), /another preparation/)
  assert.equal((await preview()).needs[0]!.state, "unselected")
})

test("blockers and a missing assignment stay visible. The optional creator view contains no private brief", async t => {
  const { invoke, read, choose, observation } = await gallery(t)
  const edited = await invoke("revise", { requestId: "hold", ...observation, by: "Lee", note: "Private",
    changes: { owner: null, blocker: { reason: "Await a floor lead", owner: "Lee" } } })
  const selected = await choose(ref(edited, "unit"))
  const packet = await read(db => prepareDelivery(db, selected, recipe))
  assert.deepEqual(packet.gaps, ["owner", "blocker"])
  assert.throws(() => reviewBasis(packet, fixed), /unmet/)
  assert.equal(creatorView(packet), undefined)
  const binding = { session: "s-" + "1".repeat(32), preparation: packet.digest }
  const view = creatorView(packet, binding)!
  assert.deepEqual(view.unit, selected)
  assert.deepEqual(view.steps.map(s => s.number), [1, 2, 3, 4])
  assert.equal(view.missing, 2)
  const altered = structuredClone(packet)
  altered.gaps.length = 0
  assert.throws(() => reviewBasis(altered, fixed), /preparation changed/)
  assert.throws(() => creatorView(altered, binding), /preparation changed/)
  assert.doesNotMatch(JSON.stringify(view), /Floor|Lee|entrance|Private|done|permit/i)
  assert.throws(() => creatorView(packet, { ...binding, session: "current" }), /binding/)
  assert.throws(() => creatorView(packet, { ...binding, preparation: sha("other") }), /binding/)
})

test("method and project pins travel with the work. A modified method needs an explicit reload", async t => {
  const { read, choose, observation } = await gallery(t)
  const selected = await choose(observation)
  await read(db => {
    const packet = prepareDelivery(db, selected, recipe)
    assert.throws(() => prepareDelivery({ ...db, scope: "" }, selected, recipe), /project-scoped/)
    assert.notEqual(prepareDelivery({ ...db, scope: "other" }, selected, recipe).digest, packet.digest)
    assert.throws(() => reviewBasis(packet, { ...fixed, verifier: "" }), /verifier/)
    assert.throws(() => reviewBasis(packet, { ...fixed, conditions: "latest" }), /conditions/)
    const pinned = structuredClone(recipe)
    const file = "planning/SKILL.md"
    pinned.files[file] += "\nAn explicit extension"
    assert.throws(() => prepareDelivery(db, selected, pinned), /changed method/)
    pinned.steps[1]!.sha256 = sha(pinned.files[file]!)
    assert.notEqual(prepareDelivery(db, selected, pinned).digest, packet.digest)
  })
})
