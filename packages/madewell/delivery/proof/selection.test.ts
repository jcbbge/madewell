import { strict as assert } from "node:assert"
import { test } from "node:test"
import { ref } from "../../test/helpers.ts"
import { readSelection } from "../selection.ts"
import { gallery } from "./gallery.ts"

test("only the current promoted revision can carry the corrected scope forward", async t => {
  const { invoke, read, choose, observation } = await gallery(t)
  await assert.rejects(read(db => readSelection(db, observation)), { code: "invalid_state" })
  const revised = ref(await invoke("revise", { requestId: "narrow", ...observation, by: "Lee", note: "Private correction",
    changes: { making: "One afternoon only.", excluding: ["Images", "Repeat visits"] } }), "unit")
  const selected = await choose(revised)
  await assert.rejects(read(db => readSelection(db, revised)), { code: "stale_revision" })
  const view = await read(db => readSelection(db, selected))
  assert.deepEqual(view.unit, selected)
  assert.deepEqual(view.terms.excluding, ["Images", "Repeat visits"])
  assert.equal(view.terms.making, "One afternoon only.")
  assert.equal(view.terms.owner, "Mara")
  assert.doesNotMatch(JSON.stringify(view), /Private|operator|Photographs|stays here|rulings/)
  await assert.rejects(read(db => readSelection(db, view.reading)), { code: "invalid_input" })
  const reopened = await choose(selected, "reopen")
  await assert.rejects(read(db => readSelection(db, reopened)), { code: "invalid_state" })
})

test("a supersession must travel through the unit, even if its own revision did not change", async t => {
  const { invoke, read, choose, observation } = await gallery(t)
  const selected = await choose(observation)
  const ruling = { by: "Lee", title: "Hours", decision: "One interval", why: "Private reason" }
  const first = await invoke("decide", { ...ruling, requestId: "one", units: [selected] })
  const next = ref(first, "unit")
  await assert.rejects(read(db => readSelection(db, selected)), { code: "stale_revision" })
  const second = await invoke("decide", { ...ruling, requestId: "two", units: [next], supersedes: ref(first, "decision").id })
  const current = ref(second, "unit")
  const view = await read(db => readSelection(db, current))
  assert.deepEqual(view.decisions, [ref(second, "decision")])
  assert.doesNotMatch(JSON.stringify(view), /Private reason/)
  await invoke("decide", { ...ruling, requestId: "three", supersedes: ref(second, "decision").id })
  await assert.rejects(read(db => readSelection(db, current)), /linked successor/)
})

test("a confirmed edge retains both the producer and the consumer's need", async t => {
  const { read, choose, observation, trial } = await gallery(t)
  const selected = await choose(trial)
  const view = await read(db => readSelection(db, selected))
  assert.deepEqual(view.requirements, [{ producer: observation, state: "staged",
    artifact: "Door and question log", because: "Need a known door." }])
  await read(db => {
    const substitute = { ...db, get(id: string) {
      const entry = db.get(id)
      if (entry.kind === "unit" && id === selected.id) entry.data.waitsOn = []
      return entry
    } }
    assert.throws(() => readSelection(substitute, selected), /prerequisites/)
  })
})
