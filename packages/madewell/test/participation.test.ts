import { strict as assert } from "node:assert"
import { test, type TestContext } from "node:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { Effect } from "effect"
import { methods, run, sqlite, type Input, type Participation } from "../src/index.ts"
import { project, draft, example, confirm, ref } from "./helpers.ts"

const bad = { code: "invalid_input" }
const names: Participation["people"] = [
  { name: "Kim", roles: ["participant", "witness"], scope: "What happened in the room" },
  { name: "Lee", roles: ["author", "expert", "authority"], scope: "Which request is current" }
]
const text = "I think it's too small. Ask Lee about the size."
const question = {
  key: "Q1",
  rows: ["R1"],
  purpose: "context",
  question: "What was being shown at the time?",
  role: "witness",
  owner: "Kim",
  unblocks: "Which object to inspect.",
  observation: "Look for the displayed example.",
  cost: "One recollection",
  blocking: true
} as const
async function intake(t: TestContext, as: Participation["as"], mode: "live" | "blind" = "live") {
  const { invoke } = project(t)
  const result = await invoke("discovery", {
    requestId: "begin",
    mode,
    operator: "Lee",
    participation: { as, people: names },
    sources: [{ name: "Exchange", kind: "chat", text, medium: "live text" }]
  })
  const source = ref(result, "artifact").id
  const d = ref(result, "discovery")
  const a = draft(d, [example(source, "Check the display")])
  a.lenses.product[0]!.evidence = [{ source, quote: "too small", by: "Lee" }]
  a.questions = [{ ...question, rows: ["R1"] }]
  if (mode === "blind") a.delta = [{ key: "R1", findings: ["F1"], verdict: "question", why: "Object unknown." }]
  return { invoke, source, d, a }
}

test("one medium permits several participation relationships, independently of blind access", async t => {
  for (const [as, mode, prompt] of [
    ["analyst", "live", "ask"],
    ["participant", "live", "ask"],
    ["scribe", "live", "hold"],
    ["participant", "blind", "compare"]
  ] as const) {
    const { invoke, d, a } = await intake(t, as, mode)
    const r = await invoke("review", a)
    const result = await invoke("read", { id: d.id })
    const brief = await invoke("brief", { id: d.id, full: true })
    assert.deepEqual(result.participation, { as, people: names })
    assert.equal(result.sources[0]?.medium, "live text")
    assert.equal(result.followUp?.kind, prompt)
    assert.deepEqual(brief.followUp, result.followUp)
    assert.equal(brief.markdown.split(question.question).length, 2)
    assert.match(brief.markdown, /attributed to Lee/)
    assert.match(brief.markdown, /Kim · participant, witness/)
    if (as === "scribe") assert.match(brief.markdown, /Hold for an invitation/)
    if (mode === "live") assert.equal((await invoke("inbox", {})).items[0]?.cue, prompt)
    if (mode === "blind") {
      await assert.rejects(invoke("rule", { ...confirm(r, "Q1"), action: "answer" }), bad)
      assert.deepEqual((await invoke("inbox", {})).items, [])
    }
    assert.deepEqual((await invoke("list", {})).items, [])
  }
})

test("live turns, a dictated note, described sketch, existing Explore artifact and operator context share one pinned reading", async t => {
  const { invoke, root } = project(t)
  const path = join(root, "custom.json")
  mkdirSync(join(root, "skills", "check"), { recursive: true })
  writeFileSync(
    join(root, "skills", "check", "SKILL.md"),
    "---\nname: check\ndescription: Compare hands.\n---\nKeep both views."
  )
  writeFileSync(
    path,
    JSON.stringify({
      version: 1,
      phases: [
        {
          id: "joint",
          steps: [
            { from: "built-in", skill: "discovery" },
            { from: "local", skill: "check" }
          ]
        }
      ]
    })
  )
  const first = await invoke("explore", {
    requestId: "find",
    artifacts: [
      {
        kind: "idea",
        name: "Explore find",
        text: "A second way in.",
        exploration: {
          by: "Lee",
          progress: "Still tentative",
          observation: "The agent wonders about seating."
        }
      }
    ]
  })
  const explore = ref(first, "artifact").id
  const words = "  Wide, maybe… actually keep the narrow entrance.\r\n"
  const opened = await Effect.runPromise(
    run(
      "discovery",
      {
        requestId: "open",
        sources: [{ name: "Self", kind: "notes", medium: "dictation", by: "Lee", text: words }],
        participation: { as: "participant" }
      },
      methods(path)
    ).pipe(Effect.provide(sqlite(root)))
  )
  const d = ref(opened, "discovery")
  const add: Input<"discovery"> = {
    requestId: "add",
    appendTo: d,
    sources: [
      { kind: "chat", name: "Interjection", by: "Analyst", text: "A wider doorway?" },
      { kind: "field", name: "Plan", medium: "sketch description", text: "Both entrances are visible." },
      explore
    ]
  }
  const more = await invoke("discovery", add)
  const note: Input<"discovery"> = {
    requestId: "note",
    appendTo: ref(more, "discovery"),
    sources: [],
    context: [{ kind: "observation", by: "Kim", role: "witness", text: "  The plan was upside down.\n" }]
  }
  const final = await invoke("discovery", note)
  const r = await invoke("read", { id: d.id })
  assert.equal(r.revision, 3)
  assert.equal(r.sources[0]?.text, words)
  assert.equal(r.sources[0]?.by, "Lee")
  assert.deepEqual(
    r.intake?.map(batch => [batch.revision, batch.sources, batch.context]),
    [
      [1, [r.sources[0]!.source], []],
      [2, r.sources.slice(1).map(s => s.source), []],
      [3, [], [1]]
    ]
  )
  assert.equal(r.intake?.[2]?.at, r.context[0]?.at)
  assert.equal(r.sources[3]?.source, explore)
  assert.equal(r.sources[3]?.exploration?.by, "Lee")
  assert.equal(r.context[0]?.text, note.context![0]!.text)
  assert.ok(Date.parse(r.context[0]!.at!))
  assert.equal(r.method[1]?.skill, "check")
  assert.equal(r.participation.as, "participant")
  assert.deepEqual(await invoke("discovery", add), more)
  assert.deepEqual(await invoke("discovery", note), final)
  await assert.rejects(invoke("discovery", { ...add, requestId: "stale" }), { code: "stale_revision" })
  await assert.rejects(
    invoke("discovery", {
      ...note,
      requestId: "switch",
      appendTo: ref(final, "discovery"),
      participation: { as: "scribe" }
    }),
    bad
  )
  const selected = ref(final, "discovery")
  await assert.rejects(
    invoke("discovery", {
      appendTo: selected,
      requestId: "duplicate",
      sources: [{ name: "Rolled back", text: "Extra" }, explore]
    }),
    bad
  )
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 4)
  const review = draft(
    selected,
    r.sources.map((s, i) => example(s.source, "Check entrance " + i))
  )
  review.lenses.product.forEach((f, i) => {
    f.evidence = [{ source: r.sources[i]!.source, quote: r.sources[i]!.text }]
  })
  review.lenses.product[2]!.context = [2]
  await assert.rejects(invoke("review", review), /unknown supplemental context/)
  review.lenses.product[2]!.context = [1, 1]
  await assert.rejects(invoke("review", review), bad)
  review.lenses.product[2]!.context = [1]
  const result = await invoke("review", review)
  const brief = await invoke("brief", { id: d.id, full: true })
  assert.match(brief.markdown, /C1 · Kim · witness/)
  assert.match(brief.markdown, /Supplemental context · C1/)
  assert.match(brief.markdown, /sketch description/)
  assert.match(brief.markdown, /Order received/)
  assert.match(brief.markdown, /Interjection, Plan, Explore find/)
  assert.equal(brief.followUp, undefined)
  assert.deepEqual(await invoke("discovery", note), final)
  await assert.rejects(
    invoke("discovery", { ...note, requestId: "late", appendTo: ref(result, "discovery") }),
    /Append only while collecting/
  )
  assert.equal((await invoke("list", { kind: "discovery" })).items.length, 1)
  assert.equal((await invoke("list", {})).items.length, 0)
})

test("empty intake, duplicate roles, ambiguous people, blind appends and rewriting the operator are rejected", async t => {
  const { invoke, d } = await intake(t, "analyst", "blind")
  const { invoke: live, d: other } = await intake(t, "scribe")
  const properties = { requestId: "wrong", sources: [{ name: "One", text: "One" }] }
  await assert.rejects(invoke("discovery", { ...properties, sources: [] }), bad)
  await assert.rejects(invoke("discovery", { ...properties, appendTo: d }), bad)
  await assert.rejects(live("discovery", { ...properties, appendTo: other, operator: "Someone else" }), bad)
  await assert.rejects(live("discovery", { ...properties, appendTo: other, sources: [] }), bad)
  await assert.rejects(
    live("discovery", { ...properties, participation: { as: "scribe", people: [...names, ...names] } }),
    bad
  )
  await assert.rejects(
    live("discovery", {
      ...properties,
      participation: { as: "analyst", people: [{ name: "A", roles: ["expert", "expert"] }] }
    }),
    bad
  )
  assert.equal((await invoke("read", { id: d.id })).revision, 1)
  assert.equal((await live("read", { id: other.id })).revision, 1)
})

test("one volunteered correction replaces misattribution and dependent scope, preserving the accepted sibling and private evidence", async t => {
  const { invoke, d, source, a } = await intake(t, "participant")
  const data = draft(
    d,
    ["Measure the door", "Fit signage", "Separate inspection"].map(k => example(source, k))
  )
  data.lenses.product[0]!.evidence = [{ source, quote: "too small", by: "Lee" }]
  data.lenses.product[1]!.evidence = [{ source, quote: "Ask Lee" }]
  data.questions = a.questions
  data.edges = [{ from: "R1", to: "R2", because: "Size governs sign.", artifact: "Measurements", needed: true }]
  data.actions = [
    { action: "Order signage", owner: "Lee", rows: ["R2"], when: null, evidence: [{ source, quote: "Ask Lee" }] }
  ]
  const draftReceipt = await invoke("review", data)
  const stage = await invoke("rule", confirm(draftReceipt, "R3"))
  const unit = ref(stage, "unit")
  const words = "  I heard Kim, not Lee. The type sample was small. Nobody agreed to order signage.  "
  const c: Input<"rule"> = {
    ...confirm(stage, "R1", "R2"),
    action: "correct",
    answers: ["Q1"],
    words,
    role: "witness",
    by: "Ari"
  }
  await assert.rejects(invoke("rule", { ...c, keys: ["R2"] }), bad)
  await assert.rejects(invoke("rule", { ...c, action: "confirm" }), bad)
  await assert.rejects(invoke("rule", { ...c, answers: ["Q1", "Q1"] }), bad)
  const corrected = await invoke("rule", c)
  assert.deepEqual((await invoke("inbox", {})).items, [])
  assert.deepEqual((await invoke("read", { id: d.id })).followUp?.rows, ["R1", "R2"])
  await assert.rejects(invoke("rule", confirm(corrected, "R1")), bad)
  const patch: Input<"amend"> = {
    ...ref(corrected, "discovery"),
    requestId: "reconsider",
    row: { ...data.delta[0]!, verdict: "context", proposal: undefined, why: "The specimen was small." },
    related: [{ ...data.delta[1]!, verdict: "withdraw", proposal: undefined, why: "There was no sign order." }],
    lenses: {
      product: [
        {
          ...data.lenses.product[0]!,
          authority: "observation",
          name: "Type sample",
          who: "Kim",
          cause: "Sample scale",
          evidence: [{ source, quote: "too small", by: "Kim" }]
        },
        {
          ...data.lenses.product[1]!,
          authority: "unknown",
          name: "No order",
          cause: "A question was taken as an order."
        }
      ]
    },
    edges: [],
    actions: [],
    oneThing: "The concern was the type specimen."
  }
  await assert.rejects(invoke("amend", { ...patch, related: [data.delta[2]!] }), bad)
  await assert.rejects(invoke("amend", { ...patch, lenses: { product: [data.lenses.product[2]!] } }), bad)
  await assert.rejects(invoke("amend", { ...patch, edges: [{ ...data.edges[0]!, to: "R3" }] }), bad)
  await assert.rejects(invoke("amend", { ...patch, actions: [{ ...data.actions[0]!, rows: ["R3"] }] }), bad)
  await assert.rejects(
    invoke("amend", {
      ...patch,
      lenses: { product: [{ ...data.lenses.product[0]!, evidence: [{ source, quote: "unseen" }] }] }
    }),
    bad
  )
  assert.equal((await invoke("read", { id: d.id })).revision, ref(corrected, "discovery").revision)
  const result = await invoke("amend", patch)
  assert.deepEqual(await invoke("amend", patch), result)
  const packet = await invoke("read", { id: d.id })
  assert.equal(packet.followUp, undefined)
  assert.equal(packet.rulings.at(-1)?.words, words)
  assert.equal(packet.rulings.at(-1)?.role, "witness")
  assert.equal(packet.review?.lenses.product[0]?.evidence[0]?.by, "Kim")
  assert.deepEqual(packet.review?.edges, [])
  assert.deepEqual(packet.review?.actions, [])
  assert.deepEqual(packet.stages, { R3: unit.id })
  const before = await invoke("get", ref(stage, "discovery"))
  assert.equal(before.kind, "discovery")
  assert.equal(before.data.review?.lenses.product[0]?.evidence[0]?.by, "Lee")
  assert.equal(before.data.review?.actions.length, 1)
  const full = (await invoke("brief", { id: d.id, full: true })).markdown
  assert.match(full, /attributed to Lee/)
  assert.match(full, /attributed to Kim/)
  assert.match(full, /Also answered Q1/)
  assert.equal((await invoke("get", unit)).revision, 1)
  await assert.rejects(invoke("rule", { ...confirm(result, "Q1"), action: "answer" }), bad)
  await invoke("rule", confirm(result, "R1", "R2"))
  assert.equal((await invoke("list", {})).items.length, 1)
})

test("a corrected inference keeps its alternative, source, speaker and earlier interpretation without requiring a proposal", async t => {
  const { invoke } = project(t)
  const started = await invoke("discovery", {
    requestId: "thought",
    sources: [{ name: "Thought", kind: "idea", by: "Ali", text: "I paused at the blue one." }]
  })
  const d = ref(started, "discovery")
  const source = ref(started, "artifact").id
  const data = draft(d, [example(source, "Pause")])
  const inference = {
    key: "F1",
    name: "Hesitation",
    evidence: [{ source, quote: "paused", by: "Ali" }],
    authority: "inference" as const,
    signal: "Pause",
    reading: "Unsure what to do",
    alternative: "Waiting for feedback",
    attribution: "Analyst hypothesis"
  }
  data.lenses.product = []
  data.lenses.subtext = [inference]
  data.delta = [{ key: "R1", findings: ["F1"], verdict: "context", why: "The pause merits context." }]
  data.oneThing = "A pause is ambiguous."
  const draftReceipt = await invoke("review", data)
  const read = () => invoke("read", { id: d.id })
  assert.deepEqual((await read()).participation, { as: "analyst", people: [] })
  assert.equal((await read()).followUp, undefined)
  const corrected = await invoke("rule", {
    ...confirm(draftReceipt, "R1"),
    by: "Ali",
    role: "author",
    words: "I was waiting for the preview to appear.",
    action: "correct"
  })
  const revision = ref(corrected, "discovery")
  const change = { ...revision, requestId: "recheck", row: data.delta[0]! }
  await assert.rejects(invoke("amend", { ...change, lenses: { subtext: [inference] } }), /Change the reading/)
  assert.equal((await read()).revision, revision.revision)
  const revised = {
    ...inference,
    reading: "Waiting for the preview",
    alternative: "Other causes remain unknown",
    attribution: "Ali, reflecting on their own pause"
  }
  await invoke("amend", { ...change, lenses: { subtext: [revised] } })
  const saved = await read()
  assert.equal(saved.review?.lenses.subtext[0]?.reading, revised.reading)
  assert.equal(saved.sources[0]?.text, "I paused at the blue one.")
  assert.deepEqual(saved.stages, {})
  const full = await invoke("brief", { id: d.id, full: true })
  assert.match(full.markdown, /Earlier reading — Unsure what to do/)
  assert.match(full.markdown, /Earlier alternative — Waiting for feedback/)
  assert.match(full.markdown, /Reading — Waiting for the preview/)
  assert.equal(full.followUp, undefined)
  assert.deepEqual((await invoke("list", {})).items, [])
})

test("a witness sees one open context question at a time, independent of decisions and retired work", async t => {
  const { invoke, d, a } = await intake(t, "participant")
  a.questions = [
    { ...question, key: "choice", rows: ["R1"], purpose: "decision", question: "Which option to use?" },
    { ...question, key: "known", rows: ["R1"], answer: { text: "A size.", evidence: a.lenses.product[0]!.evidence } },
    ...a.questions!,
    { ...question, key: "Q2", rows: ["R1"], question: "Who was using it?" }
  ]
  const r = await invoke("review", a)
  const read = () => invoke("read", { id: d.id })
  assert.equal((await read()).followUp?.key, "Q1")
  const short = (await invoke("brief", { id: d.id })).markdown
  assert.doesNotMatch(short, /Who was using it/)
  assert.match(short, /Further context held/)
  assert.deepEqual(
    (await invoke("inbox", {})).items.filter(i => i.cue).map(i => [i.key, i.cue]),
    [
      ["Q1", "ask"],
      ["Q2", "hold"]
    ]
  )
  const answer = {
    ...confirm(r, "Q1"),
    action: "answer" as const,
    words: "I could only see a corner.",
    role: "witness" as const
  }
  const second = await invoke("rule", answer)
  assert.equal((await read()).followUp?.key, "Q2")
  await assert.rejects(invoke("rule", { ...answer, requestId: "again", ...ref(second, "discovery") }), bad)
  const done = await invoke("rule", { ...confirm(second, "R1"), action: "withdraw", words: "This is obsolete." })
  assert.equal((await read()).followUp, undefined)
  assert.deepEqual((await invoke("inbox", {})).items, [])
  await assert.rejects(invoke("rule", { ...confirm(done, "Q2"), action: "answer" }), bad)
  const full = await invoke("brief", { id: d.id, full: true })
  assert.match(full.markdown, /Q2 · Retired/)
  assert.match(full.markdown, /Q1 · Answered/)
  assert.match(full.markdown, /No open questions/)
})

test("corrections flag downstream and shared observations without granting any authority to rewrite them", async t => {
  const { invoke, d, source } = await intake(t, "analyst")
  const a = draft(
    d,
    ["Source", "Linked", "Shared", "Independent"].map(k => example(source, k))
  )
  a.edges = [
    { from: "R1", to: "R2", needed: true, artifact: "Sizing facts", because: "Needed to check." },
    { from: "R2", to: "R4", needed: false, because: "No relation." }
  ]
  a.questions = [{ ...question, rows: ["R2", "R3"] }]
  a.actions = [
    { action: "Measure", owner: "Bea", rows: ["R1"], when: null, evidence: [{ source, quote: "too small" }] },
    { action: "Check", owner: "Ari", rows: ["R2", "R1"], when: null, evidence: [{ source, quote: "too small" }] }
  ]
  const draftReceipt = await invoke("review", a)
  const confirmed = await invoke("rule", confirm(draftReceipt, "R3"))
  const c: Input<"rule"> = { ...confirm(confirmed, "R1"), action: "correct", words: "I meant the paper size." }
  await assert.rejects(invoke("rule", { ...c, keys: ["R2"], answers: ["Q1"] }), bad)
  const corrected = await invoke("rule", c)
  const { followUp } = await invoke("read", { id: d.id })
  assert.deepEqual(followUp, {
    kind: "reconcile",
    rows: ["R1"],
    inspect: [
      { key: "R2", state: "pending" },
      { key: "R3", state: "confirm" }
    ]
  })
  const patch = { ...ref(corrected, "discovery"), requestId: "revise", row: { ...a.delta[0]!, why: "Paper size" } }
  await assert.rejects(invoke("amend", { ...patch, related: [{ ...a.delta[1]!, why: "Changed" }] }), bad)
  // Returning the same scoped action after a shared one changes array order only.
  await assert.rejects(invoke("amend", { ...patch, row: a.delta[0]!, actions: [a.actions[0]!] }), /Change the reading/)
  await invoke("amend", { ...patch, edges: [], actions: [] })
  const after = await invoke("read", { id: d.id })
  assert.equal(after.review?.actions.length, 1)
  assert.deepEqual(after.review?.edges, a.edges)
  assert.equal(after.followUp?.key, "Q1")
  assert.equal((await invoke("list", {})).items.length, 1)
})

test("plain text and contextual additions use the same reading across CLI and SDK calls", async t => {
  const { root, invoke } = project(t)
  const cli = (args: string[], input = "", status = 0) => {
    const result = spawnSync(
      process.execPath,
      [join(import.meta.dirname, "../dist/cli.js"), "--project", root, ...args],
      { cwd: root, input, encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }
    )
    assert.equal(result.status, status, result.stderr)
    return JSON.parse(status ? result.stderr : result.stdout)
  }
  const words = "  Send it. Actually, hold it.\r\n"
  const receipt = cli(
    [
      "discovery",
      "-",
      "--as",
      "scribe",
      "--medium",
      "live turn",
      "--by",
      "Tess",
      "--kind",
      "chat",
      "--packet",
      "--request-id",
      "listen"
    ],
    words
  )
  const d = ref(receipt, "discovery")
  const packet = receipt.packet
  assert.equal(packet.participation.as, "scribe")
  assert.equal(packet.sources[0].medium, "live turn")
  assert.equal(packet.sources[0].by, "Tess")
  assert.equal(packet.sources[0].text, words)
  const retry = await invoke("discovery", {
    requestId: "listen",
    sources: [{ name: "stdin", kind: "chat", medium: "live turn", by: "Tess", text: words }],
    participation: { as: "scribe" }
  })
  assert.deepEqual(receipt.changes, retry.changes)
  const revision = d.id + "@1"
  const more = cli(["discovery", "--append-to", revision, "--note", "She pointed to the letter.", "--packet"])
  assert.equal(more.packet.context[0].text, "She pointed to the letter.")
  assert.equal(more.packet.intake[1].revision, 2)
  assert.equal(cli(["discovery", "--append-to", revision, "--note", "Too late."], "", 1).error.code, "stale_revision")
  assert.equal(cli(["discovery", "--by", "Wrong", packet.sources[0].source], "", 1).error.code, "invalid_input")
  assert.equal(cli(["explore", "-", "--as", "scribe"], words, 1).error.code, "invalid_input")
  assert.equal((await invoke("read", { id: d.id })).revision, 2)
})
