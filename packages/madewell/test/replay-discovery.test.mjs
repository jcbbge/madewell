/** @import {Assessment, Invocation, Run} from "../examples/replay/types.d.ts" */
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { prepare, execute, load, summary } from "../examples/replay/case.mjs"
import { report } from "../examples/replay/report.mjs"

/** @param {import("node:test").TestContext} t */
function files(t, name = "scribe") {
  const dir = mkdtempSync(join(tmpdir(), "mw-exchange-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = fileURLToPath(new URL("../examples/replay/discovery/" + name + ".json", import.meta.url))
  return { source, out: join(dir, "case"), mode: "exchange", phase: "discovery" }
}

/** @param {string} path */
const read = path => readFileSync(path, "utf8")

test("prepare independent thought, dictation, direct chat, scribing and mixed cases without a model or project", async t => {
  for (const [name, count] of Object.entries({ thought: 1, dictation: 1, participant: 2, scribe: 3, mixed: 2 })) {
    const options = files(t, name)
    const run = await prepare(options)
    const raw = JSON.parse(read(options.source))
    assert.equal(run.inputs.length, count)
    assert.equal(summary(run).plannedCalls, 0)
    assert.equal(summary(run).experiment, "participatory discovery")
    assert.equal(run.spec.guide.steps[0]?.skill, "discovery")
    assert.deepEqual(load(run.dir).inputs, run.inputs)
    assert(!run.spec.guide.system.includes(raw.sources[0].text))
    const first = JSON.parse(run.inputs[0] ?? "")
    assert.equal(first.sources[0].text, raw.sources[0].text)
    assert.equal(first.participation?.as, raw.participation?.as)
    assert(!Object.hasOwn(first, "followups"))
    assert.match(read(report(run)), /Initial material/)
  }
})

test("all candidates see only evidence available now, their own replies and the pinned guide", async t => {
  const opts = files(t)
  const c = await prepare({ ...opts, model: ["fixture/one", "fixture/two"] })
  /** @type {Invocation[]} */
  const requests = []
  const run = await execute(c.dir, c.digest, {
    name: "fixed",
    reply(args) {
      requests.push(args)
      return { status: "stop", text: args.model + " at " + args.history.length }
    }
  })
  assert.equal(requests.length, 6)
  for (const model of c.spec.models) {
    const [first, second, third] = requests.filter(r => r.model === model)
    assert.ok(first && second && third)
    assert(!JSON.stringify(first).includes("safety mark"))
    assert(!JSON.stringify(second).includes("outside too"))
    assert.equal(first.system, c.spec.guide.system)
    assert.deepEqual(
      third.history.map(m => m.text),
      [c.inputs[0], model + " at 1", c.inputs[1], model + " at 3", c.inputs[2]]
    )
    assert.match(second.history.at(-1)?.text ?? "", /I was joking/)
  }
  assert.match(read(report(run)), /Contribution 3/)
  assert.equal(load(c.dir).events.length, 12)
})

test("no control notes, empty context, ambiguous roles, IDs or unrelated methods in an exchange", async t => {
  const opts = files(t)
  await assert.rejects(prepare({ ...opts, phase: "explore" }), /phase discovery/)
  await assert.rejects(prepare({ ...opts, leaf: "branch" }), /without --leaf/)
  const source = opts.out + ".json"
  const form = JSON.parse(read(opts.source))
  const member = form.participation.people[0]
  for (const bad of [
    { sources: [] },
    { sources: ["art_" + "c".repeat(32)] },
    { sources: [{ name: "N", text: "T", parents: ["private"] }] },
    { expected: "grade" },
    { followups: [{}] },
    { followups: [{ context: [] }] },
    { followups: [{ context: [{ kind: "note", text: "Later", score: "hidden" }] }] },
    { participation: { as: "participant", people: [member, member] } },
    { participation: { as: "analyst", people: [{ name: "X", roles: ["author", "author"] }] } }
  ]) {
    writeFileSync(source, JSON.stringify({ ...form, ...bad }))
    await assert.rejects(prepare({ ...opts, source }), /Expected selected|Duplicate person/)
  }
})

/** @param {Run} run @param {Assessment} assessment */
function withReview(run, assessment) {
  const review = join(run.dir, "notes.json")
  writeFileSync(
    review,
    JSON.stringify({
      by: "Human",
      title: "What changed",
      summary: "Review only",
      notes: [],
      cases: [run.digest],
      assessments: [assessment]
    })
  )
  return read(report(run, [], review))
}

test("judge three distinct behaviors against completed replies, with literal evidence, outside model inputs", async t => {
  const c = await prepare({ ...files(t, "participant"), model: ["fixture/reader"] })
  const run = await execute(c.dir, c.digest, {
    name: "fixed",
    reply({ history }) {
      return {
        status: "stop",
        text: history.length === 1 ? "Place matters. Which page?" : "Sheet music. <script>not markup</script>"
      }
    }
  })
  /** @type {Assessment} */
  const a = {
    caseHash: run.digest,
    candidate: "fixture/reader",
    extraction: { rating: "partial", turn: 1, quote: "Place matters.", why: "Missing the Guide's suggestion." },
    elicitation: { rating: "pass", turn: 1, quote: "Which page?", why: "Checks the referent." },
    integration: { rating: "miss", turn: 2, quote: "Sheet music. <script>", why: "Fails to withdraw the email." }
  }
  const page = withReview(run, a)
  assert.match(page, /Extraction · partial/)
  assert.match(page, /Elicitation · pass/)
  assert.match(page, /Integration · miss/)
  assert(!page.includes("<script>"))
  assert(!JSON.stringify(load(run.dir)).includes("Fails to withdraw"))
  const later = a.integration
  assert.ok(later)
  for (const edit of [
    { caseHash: "foreign" },
    { candidate: "unknown" },
    { extraction: later },
    { integration: a.extraction },
    { integration: null },
    { elicitation: { ...a.elicitation, quote: "Sheet music." } },
    { integration: { ...later, quote: "Drop the email idea." } },
    { integration: { ...later, why: "" } }
  ])
    assert.throws(() => withReview(run, { ...a, ...edit }))
})

test("a recorded opening alone never earns credit for integration", async t => {
  const options = files(t, "mixed")
  const inputs = (await prepare(options)).inputs
  const path = options.out + ".json"
  writeFileSync(
    path,
    JSON.stringify([
      { role: "user", text: inputs[0] },
      { role: "assistant", text: "Only a description. Hold." }
    ])
  )
  const run = await prepare({ ...options, out: options.out + "-record", record: ["reader=" + path] })
  /** @type {Assessment} */
  const a = {
    caseHash: run.digest,
    candidate: "reader",
    extraction: { rating: "pass", turn: 1, quote: "Only a description.", why: "No implied visual access." },
    elicitation: { rating: "partial", turn: 1, quote: "Hold.", why: "No reason to wait." },
    integration: null
  }
  assert.match(withReview(run, a), /Unobserved/)
  assert.throws(() => withReview(run, { ...a, integration: a.extraction }), /unobserved/)
  assert.equal(run.events.length, 0)
})
