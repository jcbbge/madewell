import { strict as assert } from "node:assert"
import { test, type TestContext } from "node:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import { methods, run, sqlite, type Input } from "../src/index.ts"
import { project, draft, example, confirm, ref } from "./helpers.ts"

async function reading(t: TestContext, count = 1, mode: "blind" | "live" = "live") {
  const { invoke, root } = project(t)
  const text = "Kai: 00:01:00 Can I see this on screen?\r\nLee: 00:02:03 We need the second panel."
  const intake = await invoke("discovery", { requestId: "intake", sources:[{ name: "Conversation", text,
    kind: "transcript" }], context: [{ by: "Kai", kind: "direction", text: "Keep the full conversation." }], mode, operator: "Kai" })
  const source = ref(intake, "artifact").id
  const d = ref(intake, "discovery")
  const data = draft(d, Array.from({ length: count }, (_, i) => example(source, "Observe panel " + (i + 1))))
  data.lenses.product.forEach(item => { item.evidence = [{ source, quote: "second panel" }] })
  return { invoke, d, root, intake, data, source, text }
}

const bad = { code: "invalid_input" }

test("read pins the exact steps, material and human context across restarts and changing method files", async t => {
  const { root, invoke } = project(t)
  const dir = join(root, "skills", "handoff")
  mkdirSync(dir, { recursive: true })
  const path = join(root, "method.json")
  writeFileSync(path, JSON.stringify({ version: 1, phases: [{ id: "field", steps: [
    { skill: "discovery", from: "built-in" }, { skill: "handoff", from: "local" }
  ] }] }))
  const skill = join(dir, "SKILL.md")
  writeFileSync(skill, "---\nname: handoff\ndescription: Read the handoff\n---\nExact method")
  writeFileSync(join(root, "AGENTS.md"), "Unexpected injection")
  const intake = await Effect.runPromise(run("discovery", { requestId: "input", operator: "Kai",
    sources: [{ name: "Source", text: "🌕 00:01:06 Screen here." }], context: [{ kind: "note", text: "Different screen." }]
  }, methods(path)).pipe(Effect.provide(sqlite(root))))
  writeFileSync(skill, "Changed out of band")
  const refId = ref(intake, "discovery")
  assert.equal(intake.next, "mw read " + refId.id)
  const packet = await invoke("read", { id: refId.id })
  assert.match(packet.method[0]!.text, /Operator pass/)
  assert.match(packet.method[1]!.text, /Exact method/)
  assert.doesNotMatch(JSON.stringify(packet), /Unexpected injection|Changed out of band/)
  assert.equal(packet.context[0]!.text, "Different screen.")
  assert.equal(packet.sources[0]!.text, "🌕 00:01:06 Screen here.")
  assert.equal(packet.sources[0]!.timeline[0]!.byte, 5)
  assert.equal(packet.sources[0]!.screenLanguage.possibleDemo, true)
  assert.match((await invoke("brief", { id: refId.id })).markdown, /Awaiting a reading/)
})

test("a free-text delta, missing lens, orphan, repeated route or unreferenced topic fails atomically", async t => {
  const { invoke, d, data, source } = await reading(t)
  const review = (x: unknown) => invoke("review", x as Input<"review">)
  await assert.rejects(review({ ...d, requestId: "review", oneThing: "Done", delta: [] }), bad)
  await assert.rejects(review({ ...data, lenses: { ...data.lenses, subtext: undefined } }), bad)
  await assert.rejects(review({ ...data, delta: [{ ...data.delta[0], ground: "OK" }] }), bad)
  await assert.rejects(review({ ...data, delta: [{ ...data.delta[0], key: "constructor" }] }), bad)
  const product = data.lenses.product[0]!
  for (const quote of ["00:", "nowhere"]) {
    await assert.rejects(review({ ...data, lenses: { ...data.lenses,
      product: [{ ...product, evidence: [{ source, quote }] }] } }), bad)
  }
  await assert.rejects(review({ ...data, lenses: { ...data.lenses, product: [{ ...product, authority: "withdrawal" }] } }), bad)
  await assert.rejects(review({ ...data, delta: [...data.delta, { key: "R2", findings: ["F1"],
    verdict: "withdraw", why: "A different disposition." }] }), bad)
  await assert.rejects(review({ ...data, lenses: { ...data.lenses, product: [product, { ...product, key: "F2" }] } }), bad)
  data.sources[0]!.topics = [{ name: "First", through: 39 }, { name: "Second" }]
  await assert.rejects(review(data), bad)
  assert.equal((await invoke("get", { id: d.id })).revision, 1)
  product.evidence.push({ source, quote: "Can I see this on screen?" })
  const receipt = await review(data)
  assert.deepEqual(await review(data), receipt)
  assert.equal((await invoke("list", {})).items.length, 0)
  const packet = await invoke("read", { id: d.id })
  assert.equal(packet.review!.lenses.product[0]!.evidence[1]!.span![0], 14)
  const brief = await invoke("brief", { id: d.id, full: true })
  assert.match(brief.markdown, /Can I see this on screen/)
  assert.match(brief.markdown, /No ruling recorded/)
})

test("amending one reading keeps original words and the accepted sibling. A correction is never consent", async t => {
  const { invoke, data, d } = await reading(t, 2)
  const draft = await invoke("review", data)
  const approved = await invoke("rule", confirm(draft, "R1"))
  const staged = ref(approved, "unit")
  const words = "  Only the dialog. Don't touch the confirmation page.\n"
  const correction = await invoke("rule", { ...confirm(approved, "R2"), words, action: "correct" })
  await assert.rejects(invoke("rule", confirm(correction, "R2")), bad)
  const row = data.delta[1]!
  const revised = { ...row, why: "Watch the dialog.", proposal: { ...row.proposal!, title: "Watch the dialog" } }
  await assert.rejects(invoke("amend", { ...ref(correction, "discovery"), requestId: "amend",
    row: { ...revised, key: "R1" } }), bad)
  const modified = await invoke("amend", { ...ref(correction, "discovery"), requestId: "amend", row: revised })
  assert.equal((await invoke("list", {})).items.length, 1)
  const now = await invoke("read", { id: d.id })
  assert.equal(now.rulings[1]!.words, words)
  assert.ok(Date.parse(now.rulings[1]!.at))
  assert.equal(now.rulings[1]!.by, "Sam")
  assert.deepEqual(now.stages, { R1: staged.id })
  const brief = await invoke("brief", { id: d.id, full: true })
  assert.match(brief.markdown, /Original @3/)
  assert.match(brief.markdown, /Check Observe panel 2/)
  assert.match(brief.markdown, /Watch the dialog/)
  await assert.rejects(invoke("rule", confirm(correction, "R2")), { code: "stale_revision" })
  const final = await invoke("rule", confirm(modified, "R2"))
  assert.deepEqual(await invoke("rule", confirm(modified, "R2")), final)
  assert.equal((await invoke("list", { state: "staged" })).items.length, 2)
  assert.equal((await invoke("get", { id: staged.id })).revision, 1)
})

test("blind reads skip local work, project searches and publication. A blind ground attempt fails before Git", async t => {
  const { invoke, data, d, root } = await reading(t, 1, "blind")
  await invoke("decide", { title: "Private prior", requestId: "adr", by: "Kai", decision: "Secret choice", why: "No leakage" })
  const scope = { root: "/missing", cards: ["cards"], decisions: ["decisions"], implementation: ["code"] }
  await assert.rejects(Effect.runPromise(run("ground", { id: d.id, terms: ["prior"] }, undefined, scope)
    .pipe(Effect.provide(sqlite(root)))), /blind reading/)
  await assert.rejects(invoke("review", data), bad)
  data.delta = [{ key: "R1", verdict: "context", findings: ["F1"], why: "No comparison." }]
  const r = await invoke("review", data)
  await assert.rejects(invoke("rule", confirm(r, "R1")), bad)
  const brief = await invoke("brief", { id: d.id, full: true })
  assert.match(brief.markdown, /Ground skipped/)
  assert.doesNotMatch(brief.markdown, /Private prior|Secret choice/)
  assert.deepEqual((await invoke("inbox", {})).items, [])
  assert.equal((await invoke("list", {})).items.length, 0)
})

test("a method improvement reaches its own inbox. Closing it never creates a product proposal", async t => {
  const { invoke, data, d, source } = await reading(t)
  data.lenses.product = []
  data.lenses.meta = [{ key: "M1", name: "Screen context", evidence: [{ source, quote: "on screen" }],
    authority: "observation", cost: "Wrong screen", correction: "Record the active view." }]
  data.delta[0]!.findings = ["M1"]
  await assert.rejects(invoke("review", data), bad)
  data.delta = [{ key: "Method", verdict: "meta", findings: ["M1"], why: "Record the active view." }]
  const r = await invoke("review", data)
  assert.equal((await invoke("inbox", {})).items[0]!.key, "Method")
  await assert.rejects(invoke("rule", confirm(r, "Method")), bad)
  await invoke("rule", { ...confirm(r, "Method"), action: "resolve", words: "Added the active view." })
  assert.deepEqual(await invoke("inbox", {}), { items: [] })
  assert.match((await invoke("brief", { id: d.id })).markdown, /No new work to stage/)
  assert.equal((await invoke("list", {})).items.length, 0)
})

test("a later answer is linked once. An open blocking question prevents promotion but leaves siblings independent", async t => {
  const { invoke, data, d } = await reading(t, 2)
  data.questions = [{ key: "Q1", rows: ["R1"], question: "Which device?", owner: "Lee",
    unblocks: "Repeat the observation", cost: "One screenshot", observation: "Look at the follow-up.", blocking: true }]
  data.actions = [{ rows: ["R2"], action: "Send a file", owner: "Kai", when: "Friday",
    evidence: data.lenses.product[1]!.evidence }]
  const draft = await invoke("review", data)
  const staged = await invoke("rule", confirm(draft, "R1", "R2"))
  assert.equal((await invoke("inbox", {})).items[0]?.key, "Q1")
  const choose: Input<"select"> = { requestId: "pick", action: "promote", by: "Kai", reason: "Ready.", units: [
    ref(staged, "unit", 1), ref(staged, "unit")
  ] }
  await assert.rejects(invoke("select", choose), /blocking question/)
  assert.equal((await invoke("list", { state: "staged" })).items.length, 2)
  const other = await invoke("explore", { requestId: "later", artifacts: [{ name: "Follow-up", text: "A laptop." }] })
  const answer: Input<"rule"> = { ...confirm(staged, "Q1"), action: "answer", words: "Use a laptop.",
    source: { source: ref(other, "artifact").id, quote: "laptop" } }
  const answered = await invoke("rule", answer)
  assert.deepEqual((await invoke("inbox", {})).items, [])
  assert.match((await invoke("brief", { id: d.id, full: true })).markdown, /Use a laptop/)
  assert.deepEqual((await invoke("read", { id: d.id })).rulings.at(-1)?.source?.span, [2, 8])
  await assert.rejects(invoke("rule", { ...answer, requestId: "twice", ...ref(answered, "discovery") }), bad)
  assert.equal((await invoke("select", choose)).changes.length, 2)
  assert.equal((await invoke("list", {})).items.length, 2)
})

test("a required edge preserves the producer ID, a rejected edge stays visible and a cycle cannot stage", async t => {
  const { invoke, data, d } = await reading(t, 2)
  const edge = { from: "R1", to: "R2", needed: true, artifact: "First observation", because: "Needed for comparison" }
  data.edges = [edge, { ...edge, from: "R2", to: "R1" }]
  await assert.rejects(invoke("review", data), /cycle/)
  data.edges[1] = { from: "R2", to: "R1", needed: false, because: "No reverse constraint" }
  const r = await invoke("review", data)
  await assert.rejects(invoke("rule", confirm(r, "R2")), /producer/)
  const staged = await invoke("rule", confirm(r, "R2", "R1"))
  const second = await invoke("get", ref(staged, "unit", 1))
  assert.ok(second.kind === "unit")
  assert.deepEqual(second.data.waitsOn, [ref(staged, "unit").id])
  assert.match((await invoke("brief", { id: d.id, full: true })).markdown, /Rejected · No reverse constraint/)
})

test("Ground covers the whole local ledger, detects matches after review and never claims absence on a failed Git search", async t => {
  const { invoke, data, d, root } = await reading(t)
  for (let i = 0; i < 101; i++) {
    await invoke("decide", { requestId: "choice-" + i, by: "Lee", title: i === 0 ? "Two_step" : "Other",
      decision: "Keep the current version", why: "Works" })
  }
  const match = await invoke("ground", { id: d.id, terms: ["two step"] })
  assert.deepEqual(match.matches.map(x => x.title), ["Two_step"])
  const scope = { root, cards: ["cards"], decisions: ["decisions"], implementation: ["code"] }
  await assert.rejects(Effect.runPromise(run("ground", { id: d.id, terms: ["test"] }, undefined, scope)
    .pipe(Effect.provide(sqlite(root)))), /Cannot inspect/)
  await assert.rejects(Effect.runPromise(run("ground", { id: d.id, terms: ["test"] }, undefined,
    { ...scope, cards: ["../secrets"] }).pipe(Effect.provide(sqlite(root)))), /valid scope/)
  data.delta[0]!.ground!.terms = ["two step"]
  const r = await invoke("review", data)
  const shown = await invoke("read", { id: d.id })
  assert.deepEqual(shown.review!.prior.R1, match.matches)
  await invoke("decide", { requestId: "new", by: "Lee", title: "New decision", decision: "Replace two step", why: "New evidence" })
  await assert.rejects(invoke("rule", confirm(r, "R1")), /changed after Ground/)
  assert.equal((await invoke("list", {})).items.length, 0)
})

test("a paired specification must account for losses, additions and every participating source", async t => {
  const { invoke } = project(t)
  const intake = await invoke("discovery", { requestId: "intake", sources: [
    { name: "Meeting", text: "Read both." }, { name: "Specification", text: "Read one.", kind: "spec" }
  ] })
  const a = ref(intake, "artifact").id, b = ref(intake, "artifact", 1).id
  const review = draft(ref(intake, "discovery"), [example(a, "Both"), example(b, "One")])
  await assert.rejects(invoke("review", { ...review, synthesis: undefined }), /Compare the sources/)
  await assert.rejects(invoke("review", review), /specification/)
  review.synthesis!.compression = { survived: ["Read"], lost: ["Both"], added: ["One only"] }
  await assert.rejects(invoke("review", { ...review, synthesis: { ...review.synthesis!, evidence: [{source: a, quote: "Read"}] } }), /paired/)
  const r = await invoke("review", review)
  assert.equal(r.changes.length, 1)
})
