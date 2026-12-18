import { strict as assert } from "node:assert"
import { readdirSync } from "node:fs"
import { test } from "node:test"
import { project, draft, example, confirm, ref } from "./helpers.ts"
import { renderPlan } from "../src/index.ts"

test("a meeting can be the whole Explore artifact and leave no work", async t => {
  const { root, invoke } = project(t)
  assert.deepEqual(await invoke("list", {}), { items: [] })
  assert.deepEqual(readdirSync(root), [])
  const text = "  É. the button is here.\r\n"
  const first = await invoke("discovery", { requestId: "reading",
    sources: [{ kind: "transcript", name: "14 Dec", text }],
    context: [{ kind: "observation", text: "The presenter was on a different screen.", by: "Sam" }] })
  const source = ref(first, "artifact")
  const reading = ref(first, "discovery")
  const artifact = await invoke("get", source)
  assert.equal(artifact.kind, "artifact")
  assert.equal(artifact.data.text, text)
  assert.equal((await invoke("list", {})).items.length, 0)
  const review = draft(reading, [example(source.id, "Already covered")])
  review.lenses.product[0]!.evidence = [{ source: source.id, quote: "É." }]
  review.delta[0] = { key: "R1", findings: ["F1"], verdict: "cite", why: "The request already has an owner.",
    ground: { terms: ["button"], checks: [{ kind: "card", asOf: "2026-08-01", ref: "C1", detail: "The button already exists." }] } }
  review.oneThing = "This is covered."
  await invoke("review", review)
  assert.equal((await invoke("list", {})).items.length, 0)
  const result = await invoke("get", { id: reading.id })
  assert.equal(result.kind, "discovery")
  assert.ok(result.data.context[0]?.text.includes("different screen"))
  assert.equal(result.data.review?.oneThing, review.oneThing)
  await assert.rejects(invoke("review", { ...review, requestId: "again", revision: 2 }), { code: "invalid_state" })
})

test("a review joins multiple threads and can revise, strike and promote across readings", async t => {
  const { invoke } = project(t)
  const first = await invoke("explore", { requestId: "conversation", artifacts: [
    { name: "Monday", kind: "transcript", text: "Verify the form." },
    { name: "Aside", kind: "idea", text: "Verify the receipt." }
  ] })
  const a = ref(first, "artifact").id, b = ref(first, "artifact", 1).id
  const c = ref(await invoke("explore", { requestId: "followup", artifacts: [
    { name: "Follow-up", parents: [a, b], text: "Check the handoff." }
  ] }), "artifact").id
  const d1 = ref(await invoke("discovery", { requestId: "d1", sources: [a, b] }), "discovery")
  const d2 = ref(await invoke("discovery", { requestId: "d2", sources: [c] }), "discovery")
  const pending = await invoke("review", draft(d1, [example(a, "Form"), example(b, "Receipt"), example(a, "Button")], "r1"))
  const pending2 = await invoke("review", draft(d2, [example(c, "Handoff")], "r2"))
  assert.equal((await invoke("list", {})).items.length, 0)
  const r1 = await invoke("rule", confirm(pending, "R1", "R2", "R3"))
  const r2 = await invoke("rule", confirm(pending2, "R1"))
  const form = ref(r1, "unit"), receipt = ref(r1, "unit", 1), button = ref(r1, "unit", 2), handoff = ref(r2, "unit")
  const changed = ref(await invoke("revise", { requestId: "clarification", ...form, by: "Sam", note: "Watch first.",
    changes: { owner: "Sam", priority: "urgent", title: "Observe form", scheduledFor: "2026-12-16",
      blocker: { reason: "Test account", owner: "Avery" } } }), "unit")
  const revised = await invoke("get", changed)
  assert.equal(revised.kind, "unit")
  assert.equal(revised.data.kind, "observe")
  assert.deepEqual(revised.data.excluding, ["Redesign"])
  const urgent = await invoke("list", { priority: "urgent", area: "Signup", owner: "Sam", blocked: true })
  assert.deepEqual(urgent.items.map(i => i.id), [form.id])
  assert.equal(urgent.items[0]!.blocker?.owner, "Avery")
  const batch = { requestId: "choose", action: "promote", by: "Sam", reason: "Ready", units: [handoff, form] } as const
  await assert.rejects(invoke("select", { ...batch, units: [...batch.units] }), { code: "stale_revision" })
  assert.equal((await invoke("get", { id: handoff.id })).revision, 1)
  const selected = await invoke("select", { ...batch, units: [handoff, changed] })
  assert.deepEqual(selected.changes.map(u => u.id), [handoff.id, form.id])
  const old = await invoke("get", form)
  assert.equal(old.kind, "unit")
  assert.equal(old.data.title, "Form")
  await invoke("select", { requestId: "drop", action: "dismiss", units: [button], by: "Sam", reason: "Existing coverage" })
  assert.deepEqual((await invoke("list", { state: "staged" })).items.map(u => u.id), [receipt.id])
  await invoke("select", { requestId: "park", action: "defer", units: [receipt], by: "Sam", reason: "Later" })
  const chosen = await invoke("list", { state: "promoted", groupBy: "discovery", sort: "priority" })
  assert.equal(chosen.items[0]?.id, form.id)
  assert.deepEqual(chosen.groups?.map(g => g.name), [d1.id, d2.id])
})

test("agendas, decisions and proposals keep separate histories", async t => {
  const { invoke } = project(t)
  const before = await invoke("discovery", { requestId: "d", sources: [{ name: "Diary", text: "Observe." }] })
  const reading = ref(before, "discovery")
  const reviewed = await invoke("review", draft(reading, [example(ref(before, "artifact").id, "Check keyboard support")]))
  const unit = ref(await invoke("rule", confirm(reviewed, "R1")), "unit")
  const d = await invoke("decide", { requestId: "ruling", title: "Keyboard", decision: "Use native navigation",
    why: "Accessible defaults", by: "Avery", units: [unit] })
  const decision = ref(d, "decision")
  const next = await invoke("decide", { requestId: "follow", title: "Scope", decision: "Test in a second browser",
    why: "Unconfirmed", by: "Avery", units: [ref(d, "unit")], supersedes: decision.id })
  const updated = await invoke("get", { id: decision.id })
  assert.equal(updated.kind, "decision")
  assert.equal(updated.data.supersededBy, ref(next, "decision").id)
  const beforeList = await invoke("list", {})
  const created = ref(await invoke("plan", { requestId: "plan", budgetMinutes: 10, title: "Agenda",
    phases: [{ title: "Admin", steps: [{ text: "Read notes" }] }] }), "plan")
  await invoke("agenda", { ...created, requestId: "end", change: { op: "check", phase: 1, step: 1, done: true } })
  const plan = await invoke("get", { id: created.id })
  assert.equal(plan.kind, "plan")
  assert.equal(renderPlan(plan.data.phases), "[X] 1 Admin\n[X]   1.1 Read notes")
  assert.deepEqual(await invoke("list", {}), beforeList)
  const after = await invoke("get", {id: unit.id})
  assert.equal(after.kind, "unit")
  assert.deepEqual(after.data.decisions, [decision.id, ref(next, "decision").id])
  assert.equal(after.data.state, "staged")
  await assert.rejects(invoke("agenda", { id: unit.id, revision: after.revision, requestId: "wrong-kind",
    change: { op: "phase", title: "Admin" } }), { code: "invalid_input" })
})

test("evidence uses matching sources and complete UTF-8 boundaries, even after a failed retry", async t => {
  const { invoke } = project(t)
  const pre = await invoke("discovery", { requestId: "d", sources: [{ name: "Text", text: "🌙abc" }] })
  const source = ref(pre, "artifact").id
  const review = draft(ref(pre, "discovery"), [example(source, "Inspect")])
  const row = review.lenses.product[0]!
  await assert.rejects(invoke("review", review), { code: "invalid_input" })
  assert.equal((await invoke("list", {})).items.length, 0)
  row.evidence = [{ source: ref(pre, "discovery").id, span: [0, 4] }]
  await assert.rejects(invoke("review", review), { code: "invalid_input" })
  row.evidence = [{ source, span: [0, 4] }]
  const accepted = await invoke("review", review)
  assert.equal(accepted.changes.length, 1)
  assert.equal((await invoke("rule", confirm(accepted, "R1"))).changes.length, 2)
})
