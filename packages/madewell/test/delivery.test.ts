import { spawnSync } from "node:child_process"
import { writeFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import assert from "node:assert/strict"
import { localRecorder, type Input, type Ref } from "../src/index.ts"
import { confirm, draft, example, project, ref } from "./helpers.ts"
import { sha } from "../src/store.ts"

const owner = "Avery",
  verifier = "Ruth",
  by = "Sam"
const criteria = "Observe a real traversal and a negative case. Leave identities out."
const conditions = "Indoor east entrance. No photos."
const destination = "Welcome desk"
async function selection(t: TestContext) {
  const { root, invoke } = project(t)
  const recorder = localRecorder(root, by)
  await recorder.begin({ phase: "explore" }, Date.now() + 60000)
  const seed = (await recorder.append({
    action: "turn",
    by: "operator",
    text: "Observe two visitors. PRIVATE SOURCE."
  }))!
  const intake = await invoke("discovery", { requestId: "intake", sources: [{ exchange: seed }] })
  const archive = await invoke("archive", ref(intake, "discovery"))
  assert.equal(archive.kind, "discovery")
  const raw = archive.artifacts[0]!.id
  const review = draft(ref(intake, "discovery"), [example(raw, "Entrance"), example(raw, "Follow-up")])
  review.edges = [
    { from: "R1", to: "R2", needed: true, artifact: "Which entrance?", because: "Interpret the second observation." }
  ]
  const draftReceipt = await invoke("review", review)
  const approved = await invoke("rule", confirm(draftReceipt, "R1", "R2"))
  const selected = await invoke("select", {
    requestId: "go",
    by,
    action: "promote",
    units: [ref(approved, "unit"), ref(approved, "unit", 1)],
    reason: "Both needed."
  })
  const unit = ref(selected, "unit"),
    consumer = ref(selected, "unit", 1)
  const open = async (selected: Ref = unit, id = "open") => {
    const prepared = await invoke("prepare", selected)
    assert.equal(JSON.stringify(prepared).includes("PRIVATE SOURCE"), false)
    const start: Input<"deliver"> = {
      requestId: id,
      by,
      event: { action: "open", unit: selected, prepared: prepared.digest, conditions, criteria, verifier }
    }
    return { prepared, start }
  }
  const { prepared, start } = await open()
  const check = async (key: Ref) => {
    const row = await invoke("get", key)
    assert.equal(row.kind, "delivery")
    return row.data
  }
  const step = async (key: Ref, skill: string) =>
    ref(
      await invoke("submit", {
        requestId: "step-" + key.revision,
        ...key,
        by: owner,
        text: "Returned " + skill,
        event: { action: "step", skill }
      }),
      "delivery"
    )
  return { invoke, unit, consumer, open, prepared, start, check, step, recorder, approved, root }
}
const opened = async (t: TestContext) => {
  const ctx = await selection(t)
  const first = ref(await ctx.invoke("deliver", ctx.start), "delivery")
  assert.equal(first.id, ctx.prepared.stream)
  const idea = await ctx.step(first, "ideation")
  const plan = await ctx.step(idea, "planning")
  const brief = ref(
    await ctx.invoke("deliver", {
      requestId: "fix",
      by,
      event: { action: "fix", ...plan, text: "One observation log, no names or photos." }
    }),
    "delivery"
  )
  const { basis } = await ctx.check(brief)
  assert.ok(basis)
  assert.equal(basis.conditions, sha(conditions))
  const proposal = (key: Ref, text = "East entrance"): Input<"submit"> => ({
    requestId: "make-" + key.revision,
    ...key,
    by: owner,
    text,
    evidence: [{ name: "log", text: "One visitor entered by the east door." }],
    event: { action: "candidate", brief: basis.brief, conditions: basis.conditions }
  })
  const inspect = async (key: Ref, verdict: "pass" | "repair" = "pass"): Promise<Input<"submit">> => {
    const result = (await ctx.check(key)).candidate!.digest
    return {
      requestId: "check-" + key.revision,
      ...key,
      by: verifier,
      text: "Checked in person.",
      evidence: [{ name: "Independent record", text: "Entry observed, no name kept." }],
      event: { action: "review", verdict, brief: basis.brief, conditions: basis.conditions, result }
    }
  }
  return { ...ctx, first, idea, plan, brief, proposal, inspect }
}
const matched = async (t: TestContext) => {
  const ctx = await opened(t)
  const made = ref(await ctx.invoke("submit", ctx.proposal(ctx.brief)), "delivery")
  const checked = ref(await ctx.invoke("submit", await ctx.inspect(made)), "delivery")
  const result = (await ctx.check(checked)).candidate!.digest
  const accept: Input<"deliver"> = {
    requestId: "accept",
    by,
    event: { action: "accept", ...checked, conditions: sha(conditions), text: "Meets the fixed brief.", result }
  }
  return { ...ctx, made, checked, result, accept }
}
const authorizedFixture = async (t: TestContext) => {
  const ctx = await matched(t)
  const { result, accept, invoke } = ctx
  const accepted = ref(await invoke("deliver", accept), "delivery")
  const allow: Input<"land"> = {
    requestId: "authorize",
    ...accepted,
    result,
    destination,
    by,
    text: "Permission recorded by the desk lead.",
    event: { action: "authorize", recovery: "Remove the distributed note." }
  }
  const authorized = ref(await invoke("land", allow), "delivery")
  const observe = (key: Ref, outcome: "uncertain" | "failed" | "verified" | "reverted"): Input<"submit"> => ({
    requestId: "look-" + key.revision,
    ...key,
    by: verifier,
    event: { action: "observation", result, destination, outcome, observedAt: "2026-12-17T20:00:00Z" },
    text: "External observation only.",
    evidence: [{ name: "Desk report", text: "State " + outcome }]
  })
  const complete = (key: Ref): Input<"land"> => ({
    requestId: "confirm-arrival",
    ...key,
    by,
    text: "Desk lead confirmed receipt.",
    result,
    destination,
    event: { action: "complete" }
  })
  return { ...ctx, accepted, allow, authorized, observe, complete }
}

test("preparation pins the promoted revision, dependencies and both methods without disclosing raw input", async t => {
  const { invoke, prepared, start, open, unit, consumer, approved } = await selection(t)
  assert.equal(start.event.action, "open")
  assert.deepEqual(
    prepared.steps.map(s => s.skill),
    ["ideation", "planning", "implementation", "verification"]
  )
  const waiting = await open(consumer, "blocked")
  assert.equal(waiting.prepared.needs[0]!.state, "awaiting_landing")
  await assert.rejects(invoke("deliver", waiting.start), /gaps/)
  await assert.rejects(invoke("deliver", { ...start, event: { ...start.event, verifier: "avery" } }), /independent/)
  await assert.rejects(invoke("deliver", { ...start, event: { ...start.event, prepared: "0".repeat(64) } }), {
    code: "stale_revision"
  })
  const r = await invoke("deliver", start)
  assert.deepEqual(await invoke("deliver", start), r)
  await assert.rejects(invoke("deliver", { ...start, requestId: "duplicate" }), /already opened/)
  const unitArchive = await invoke("archive", unit)
  assert.equal(unitArchive.kind, "unit")
  assert.deepEqual(unitArchive.origin, ref(approved, "discovery"))
  assert.equal(unitArchive.versions.length, 2)
  const stream = ref(r, "delivery")
  const archive = await invoke("archive", stream)
  assert.equal(archive.kind, "delivery")
  assert.equal(archive.versions[0]!.data.opening!.method.length, 4)
  assert.equal(JSON.stringify(archive).includes("PRIVATE SOURCE"), false)
  const wrong = {
    requestId: "skip",
    ...stream,
    by: owner,
    text: "Do it",
    event: { action: "step" as const, skill: "implementation" }
  }
  await assert.rejects(invoke("submit", wrong), /active step/)
  await invoke("decide", {
    requestId: "change",
    by,
    why: "conditions",
    units: [unit],
    title: "Entry",
    decision: "Another entrance."
  })
  await assert.rejects(invoke("submit", { ...wrong, event: { action: "step", skill: "ideation" } }), {
    code: "stale_revision"
  })
  assert.deepEqual(await invoke("archive", stream), archive)
})

test("repairs require new evidence and the accepted basis survives stale or self-reviewed returns", async t => {
  const { invoke, brief, proposal, inspect, check } = await opened(t)
  const input = proposal(brief)
  assert.equal(input.event.action, "candidate")
  await assert.rejects(invoke("submit", { ...input, event: { ...input.event, conditions: "a".repeat(64) } }), {
    code: "stale_revision"
  })
  const made = ref(await invoke("submit", input), "delivery")
  const review = await inspect(made)
  const repair = await inspect(made, "repair")
  await assert.rejects(invoke("submit", { ...review, by: owner }), /Reviewer/)
  await assert.rejects(invoke("submit", { ...review, evidence: [] }), /evidence/)
  const fixed = ref(await invoke("submit", repair), "delivery")
  assert.equal((await check(fixed)).state, "making")
  const second = ref(await invoke("submit", proposal(fixed, "New log, second traversal.")), "delivery")
  await assert.rejects(invoke("submit", { ...review, ...second, requestId: "stale-proof" }), /different candidate/)
  const remade = ref(await invoke("submit", await inspect(second)), "delivery")
  assert.equal((await check(remade)).state, "reviewed")
  const archive = await invoke("archive", remade)
  assert.equal(archive.kind, "delivery")
  assert.equal(archive.artifacts.length, 4)
  assert.deepEqual(
    archive.versions.map(v => v.data.event.action),
    ["open", "step", "step", "fix", "candidate", "review", "candidate", "review"]
  )
})

test("observations are distinct from permission, confirmed completion releases only the exact assessed output", async t => {
  const { invoke, unit, authorized, observe, complete, check, allow, consumer, result, open } =
    await authorizedFixture(t)
  const frozen = await invoke("archive", authorized)
  await assert.rejects(invoke("land", complete(authorized)), /verified observation/)
  const unknown = ref(await invoke("submit", observe(authorized, "uncertain")), "delivery")
  await assert.rejects(invoke("land", { ...allow, ...unknown, requestId: "repeat-effect" }), /accepted result/)
  await assert.rejects(
    invoke("deliver", {
      requestId: "retry",
      by,
      event: { ...unknown, action: "return", text: "Try again", conditions }
    }),
    /Reconcile/
  )
  const seen = ref(await invoke("submit", observe(unknown, "verified")), "delivery")
  assert.equal((await check(seen)).state, "observed")
  assert.equal((await invoke("get", { id: unit.id })).revision, unit.revision)
  await assert.rejects(invoke("land", { ...complete(seen), destination: "Elsewhere" }), /destination/)
  const done = await invoke("land", complete(seen))
  assert.deepEqual(await invoke("land", complete(seen)), done)
  const landed = ref(done, "delivery")
  assert.equal((await check(landed)).state, "landed")
  const latest = await invoke("get", ref(done, "unit"))
  assert.equal(latest.kind, "unit")
  assert.deepEqual(latest.data.landed?.delivery, landed)
  const units = (await invoke("list", {kind:"unit"})).items
  assert.equal(units.find(u=>u.id===unit.id)?.delivery, landed.id)
  const streams = (await invoke("list",{kind:"delivery"})).items
  assert.equal(streams[0]?.unit,unit.id)
  assert.equal(streams[0]?.state,"landed")
  assert.deepEqual(await invoke("archive", authorized), frozen)
  const { prepared } = await open(consumer)
  assert.equal(prepared.needs[0]!.state, "missing")
  const assessment = {
    need: prepared.needs[0]!.need,
    output: result,
    assessment: "I can identify the entrance.",
    answer: "usable" as const
  }
  await assert.rejects(
    invoke("prepare", { ...consumer, assessments: [{ ...assessment, output: "0".repeat(64) }] }),
    /different result/
  )
  const usable = await invoke("prepare", { ...consumer, assessments: [assessment] })
  assert.deepEqual(usable.gaps, [])
  const after = await invoke("select", {
    requestId: "reopen",
    action: "reopen",
    by,
    reason: "Reconsider.",
    units: [ref(done, "unit")]
  })
  const reopened = await invoke("get", ref(after, "unit"))
  assert.equal(reopened.kind, "unit")
  assert.equal(reopened.data.landed, undefined)
  assert.deepEqual(await invoke("get", ref(done, "unit")), latest)
})

test("lost, failed, and returned attempts keep previous evidence and require a fresh basis", async t => {
  const { invoke, authorized, observe, check, step } = await authorizedFixture(t)
  const failed = ref(await invoke("submit", observe(authorized, "failed")), "delivery")
  const retry = ref(
    await invoke("deliver", {
      requestId: "back",
      by,
      event: { ...failed, action: "return", text: "Different conditions", conditions: "A new entrance" }
    }),
    "delivery"
  )
  assert.equal((await check(retry)).next, "ideation")
  assert.equal((await check(retry)).accepted, undefined)
  const blocker = ref(
    await invoke("submit", {
      requestId: "blocked",
      ...retry,
      by: owner,
      text: "Need permission",
      event: { action: "blocked" }
    }),
    "delivery"
  )
  await assert.rejects(step(blocker, "ideation"), /blocker/)
  const archived = await invoke("archive", blocker)
  assert.equal(archived.kind, "delivery")
  assert.equal(archived.versions.find(v => v.revision === failed.revision)!.data.state, "failed")
  assert.equal(archived.artifacts.length, 3)
})

test("held-out evidence, later stages and the original transcript stay out of work replay inputs", async t => {
  const { invoke, root, made, checked, authorized, observe } = await authorizedFixture(t)
  const seen = ref(await invoke("submit", observe(authorized, "verified")), "delivery")
  for (const [tag, r] of [
    ["implementation", made],
    ["verification", checked],
    ["arrival", seen]
  ] as const) {
    const saved = await invoke("archive", r)
    assert.equal(saved.kind, "delivery")
    const path = join(root, tag + ".json"),
      out = join(root, tag)
    writeFileSync(path, JSON.stringify(saved))
    const child = spawnSync(
      process.execPath,
      ["examples/replay/replay.mjs", "prepare", "--archive", path, "--out", out, "--archived-method"],
      { encoding: "utf8" }
    )
    assert.equal(child.status, 0, child.stderr)
    const inputs = readFileSync(join(out, "inputs.jsonl"), "utf8")
    assert.doesNotMatch(inputs, /PRIVATE SOURCE|State verified|External observation only|Desk lead confirmed/)
    if (tag === "implementation") assert.doesNotMatch(inputs, /East entrance|Independent record|Meets the fixed brief/)
    if (tag === "verification") {
      assert.match(inputs, /East entrance/)
      assert.doesNotMatch(inputs, /Independent record|Meets the fixed brief/)
    }
    if (tag === "arrival") assert.match(inputs, /Meets the fixed brief/)
    const planned = JSON.parse(readFileSync(join(out, "case.json"), "utf8"))
    assert.equal(planned.guide.phase, tag === "arrival" ? "landing" : "delivery")
    assert.equal(planned.source.turns[1].role, "assistant")
    assert.equal(JSON.parse(planned.source.turns[1].text).text, saved.record.data.event.text)
  }
})
