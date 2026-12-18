// Run after npm run build. All records live in a temporary, private project.
import { strict as assert } from "node:assert"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { renderPlan, run, sqlite } from "madewell"

const project = mkdtempSync(join(tmpdir(), "mw-tour-"))
const use = (name, input) => Effect.runPromise(run(name, input).pipe(Effect.provide(sqlite(project))))
const ref = ({ id, revision }) => ({ id, revision })

async function reading(key, source, titles) {
  const start = await use("discovery", {
    requestId: key, sources: [source], operator: "Lee",
    context: [{ kind: "observation", by: "Lee", text: "I only saw the desktop view." }]
  })
  const discovery = start.changes.find(c => c.kind === "discovery")
  const packet = await use("read", { id: discovery.id })
  const original = packet.sources[0]
  assert.equal(packet.method[0].skill, "discovery")
  const evidence = [{ source: original.source, quote: original.text }]
  // The collaborator supplies these findings. The console resolves the quotes,
  // checks local prior work, renders the brief and waits for the operator.
  const review = await use("review", {
    requestId: key + "-review", ...ref(discovery),
    sources: [{ source: original.source, phase: "field", density: "low", date: null,
      participants: ["Lee"], offstage: [], topics: [{ name: "Reservations" }] }],
    oneThing: "Before changing the form, observe which steps a keyboard user can complete.",
    lenses: {
      product: titles.map((name, i) => ({
        key: "F" + (i + 1), name, authority: "request", evidence,
        friction: "Unknown focus order", who: "Keyboard users", cause: "No recorded observation"
      })),
      interaction: [], technical: [], integration: [], process: [], meta: [], subtext: []
    },
    delta: titles.map((title, i) => ({
      key: "R" + (i + 1), findings: ["F" + (i + 1)], verdict: "propose",
      why: "No keyboard walkthrough of this step is on file.",
      ground: { terms: [title], checks: [{ kind: "unavailable", ref: "Customer walkthrough",
        detail: "The example contains questions only." }], gap: "Can the customer complete the step without a mouse?" },
      proposal: { title, kind: "observe", owner: "Lee", role: "Customer", result: "Focus order",
        making: "Try the current flow", excluding: ["Redesign"],
        doneWhen: "Record the keys and resulting focus positions", area: "Reservations" }
    }))
  })
  assert.equal(review.changes.some(c => c.kind === "unit"), false)
  const draft = await use("brief", { id: discovery.id })
  assert.match(draft.markdown, /0 staged here/)
  if (key === "meeting") console.log(draft.markdown)
  // Simulated operator input in this disposable example only.
  const staged = await use("rule", {
    requestId: key + "-operator", ...ref(draft), by: "Lee", action: "confirm",
    keys: titles.map((_, i) => "R" + (i + 1)), words: "Record these as observations. No redesign."
  })
  return staged.changes.filter(c => c.kind === "unit").map(ref)
}

try {
  const meeting = await reading("meeting", {
    name: "Monday demo", kind: "transcript", text: "Can I book with a keyboard? Can I also cancel?"
  }, ["Book a table", "Cancel a booking"])
  const ideas = await use("explore", { requestId: "ideas", artifacts: [
    { name: "Follow-up", text: "Can I move my reservation?" },
    { name: "Later", kind: "idea", text: "Consider group reservations." }
  ] })
  const followUp = await reading("follow-up", ideas.changes[0].id, ["Move a booking"])
  const selected = await use("select", {
    requestId: "choose", action: "promote", by: "Lee", reason: "These are the paths we can observe today.",
    units: [meeting[0], followUp[0]]
  })
  assert.deepEqual(selected.changes.map(c => c.id), [meeting[0].id, followUp[0].id])
  const before = await use("list", {})
  const { changes } = await use("plan", {
    requestId: "agenda", title: "This morning", budgetMinutes: 10,
    phases: [{ title: "Admin", steps: [{ text: "Read the notes" }, { text: "Write down a question" }] }]
  })
  await use("agenda", { requestId: "progress", ...ref(changes[0]),
    change: { op: "check", phase: 1, step: 1, done: true } })
  const plan = await use("get", { id: changes[0].id })
  assert.deepEqual(await use("list", {}), before)
  const remaining = await use("list", { state: "staged" })
  assert.equal(remaining.items[0].id, meeting[1].id)
  console.log(JSON.stringify({
    units: before.items.map(({ title, state }) => ({ title, state })),
    agenda: renderPlan(plan.data.phases).split("\n"), executionStarted: false
  }, null, 2))
} finally {
  rmSync(project, { recursive: true, force: true })
  assert.equal(existsSync(project), false)
}
