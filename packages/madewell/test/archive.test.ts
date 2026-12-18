import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { Effect } from "effect"
import { defaultGrant, ExploreGrantService, methods, run, sqlite, type Archive, type Input } from "../src/index.ts"
import { project, draft, confirm, example, ref } from "./helpers.ts"

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
function cli(root: string, file: string, args: string[], expect = 0) {
  const result = spawnSync(process.execPath, [join(import.meta.dirname, "..", file), ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, NODE_NO_WARNINGS: "1" }
  })
  assert.equal(result.status, expect, result.stderr + result.stdout.slice(0, 200))
  return JSON.parse(result.stdout)
}

function replay(root: string, archive: Archive, name: string, args: string[] = [], fail = false) {
  const file = join(root, name + ".json"),
    out = join(root, name)
  writeFileSync(file, JSON.stringify(archive))
  const info = cli(
    root,
    "examples/replay/replay.mjs",
    ["prepare", "--archive", file, "--out", out, ...args],
    fail ? 1 : 0
  )
  if (fail) return { info, inputs: "", report: "" }
  assert.equal(info.plannedCalls, 0)
  assert.equal(info.callsStarted, 0)
  return { info, inputs: readFileSync(join(out, "inputs.jsonl"), "utf8"), report: readFileSync(info.report, "utf8") }
}

test("archive separates supplied replies, drafts and operator words by revision and rebuilds a blind exchange", async t => {
  const { root, invoke } = project(t)
  const opened = await invoke("discovery", {
    requestId: "open",
    participation: { as: "participant" },
    sources: [{ name: "Letter", kind: "idea", by: "Bo", text: "  Wait for a visitor.\r\n" }]
  })
  const r = ref(opened, "discovery"),
    source = ref(opened, "artifact").id
  const add = await invoke("discovery", {
    requestId: "more",
    appendTo: r,
    sources: [],
    context: [{ by: "Bo", role: "author", kind: "note", text: "SECOND_EVENT" }]
  })
  const input = draft(ref(add, "discovery"), [example(source, "PRIVATE_PROPOSAL")])
  input.lenses.product[0]!.evidence = [{ source, quote: "visitor" }]
  input.reply = { by: "Guide", text: "  INITIAL_VISIBLE_RESPONSE\n" }
  const reviewed = await invoke("review", input)
  const early = await invoke("archive", ref(reviewed, "discovery"))
  assert.equal(early.kind, "discovery")
  assert.equal(early.responseCoverage, "supplied_replies")
  const correction = await invoke("rule", {
    ...confirm(reviewed, "R1"),
    action: "correct",
    by: "Pat",
    role: "witness",
    words: "THIRD_EVENT"
  })
  const patch: Input<"amend"> = {
    requestId: "revise",
    ...ref(correction, "discovery"),
    row: { ...input.delta[0]!, why: "REVISED_INTERPRETATION" },
    reply: { text: "SECOND_VISIBLE_RESPONSE" }
  }
  const final = await invoke("amend", patch)
  assert.deepEqual(await invoke("amend", patch), final)
  await assert.rejects(invoke("amend", { ...patch, reply: { text: "another reply" } }), { code: "request_reused" })
  assert.deepEqual(await invoke("archive", ref(reviewed, "discovery")), early)
  const archived = await invoke("archive", { id: r.id })
  assert.equal(archived.kind, "discovery")
  assert.equal(archived.format, "madewell.archive.v1")
  assert.equal(archived.earlier.length, 1)
  assert.equal(archived.earlier[0]?.review.delta[0]?.why, input.delta[0]?.why)
  assert.equal(archived.responseCoverage, "supplied_replies")
  assert.deepEqual(
    archived.replies.map(x => x.artifact.data.text),
    [input.reply.text, patch.reply!.text]
  )
  assert.equal(archived.artifacts[0]?.data.text, "  Wait for a visitor.\r\n")
  assert.equal(archived.sha256.length, 64)
  assert.deepEqual(cli(root, "dist/cli.js", ["archive", r.id + "@3"]), early)
  const current = replay(root, archived, "current", ["--archived-method"])
  assert.equal(current.info.mode, "exchange")
  assert.equal(current.info.archive.sha256, archived.sha256)
  assert.equal(current.info.inputs, 3)
  const lines = current.inputs.trim().split("\n")
  assert.doesNotMatch(lines[0]!, /SECOND_EVENT|THIRD_EVENT/)
  assert.match(lines[1]!, /SECOND_EVENT/)
  assert.doesNotMatch(lines[1]!, /THIRD_EVENT/)
  assert.match(lines[2]!, /THIRD_EVENT/)
  assert.doesNotMatch(current.inputs, /PRIVATE_PROPOSAL|VISIBLE_RESPONSE|REVISED_INTERPRETATION|art_|dis_/)
  assert.match(current.report, /INITIAL_VISIBLE_RESPONSE/)
  assert.match(current.report, /SECOND_VISIBLE_RESPONSE/)
  assert.match(current.report, /supplied replies/)
  assert.equal(JSON.parse(readFileSync(join(root, "current/case.json"), "utf8")).guide.steps[0].from, "archive")
  const altered = structuredClone(archived)
  altered.artifacts[0]!.data.text = "Changed"
  assert.match(replay(root, altered, "tampered", [], true).info.error, /digest mismatch/)
  assert.deepEqual((await invoke("list", {})).items, [])
})

test("a structured draft is recoverable without inventing a reply, and only a cited later passage is exported", async t => {
  const { root, invoke } = project(t)
  const intake = await invoke("discovery", {
    requestId: "begin",
    sources: [{ name: "Question", text: "Which room?" }]
  })
  const d = ref(intake, "discovery"),
    source = ref(intake, "artifact").id
  const a = draft(d, [example(source, "Check the room")])
  a.questions = [
    {
      key: "Q1",
      rows: ["R1"],
      owner: "Lou",
      question: "Which room?",
      observation: "Look at the drawing.",
      unblocks: "Find the room",
      cost: "One answer",
      blocking: true,
      purpose: "context"
    }
  ]
  const reviewed = await invoke("review", a)
  const note = await invoke("explore", {
    requestId: "later",
    artifacts: [{ name: "Unrelated title", text: "SECRET_ONE Jean’s study SECRET_TWO" }]
  })
  const citation = ref(note, "artifact").id
  await invoke("rule", {
    ...confirm(reviewed, "Q1"),
    action: "answer",
    words: "See attached.",
    source: { source: citation, quote: "Jean’s study" }
  })
  const saved = await invoke("archive", { id: d.id })
  assert.equal(saved.kind, "discovery")
  assert.equal(saved.responseCoverage, "structured_only")
  assert.equal(saved.replies.length, 0)
  assert.equal(saved.citations[0]?.text, "Jean’s study")
  assert.doesNotMatch(JSON.stringify(saved), /SECRET_|Unrelated title/)
  const { inputs, report } = replay(root, saved, "context")
  assert.match(inputs, /Jean’s study/)
  assert.match(report, /structured only/)
  assert.doesNotMatch(inputs, /SECRET_|Unrelated title/)
  const standalone = await invoke("archive", { id: source })
  assert.equal(standalone.kind, "artifact")
  assert.equal(replay(root, standalone, "one").info.inputs, 1)
})

test("an inquiry archive includes only its selected spans, retains provenance and cannot bypass limited recall", async t => {
  const { root, invoke } = project(t)
  const selected = "  Île · here?"
  const prefix = "BEFORE_SECRET "
  const saved = await invoke("explore", {
    requestId: "document",
    artifacts: [{ name: "A source", text: prefix + selected + " AFTER_SECRET" }]
  })
  const guideHash = methods().phases.find(p => p.id === "explore")!.steps[0]!.sha256
  const { inquiryId } = await invoke("explore_control", {
    v: 1,
    action: "open",
    mode: "selected",
    requestId: "open",
    guideHash
  })
  const base = {
    v: 1 as const,
    inquiryId,
    label: "idea" as const,
    name: "Excerpt",
    links: [],
    topics: [],
    progress: "CONTROL_ANNOTATION"
  }
  const first = await invoke("explore_append", {
    ...base,
    requestId: "one",
    expectedRevision: 1,
    source: {
      by: "operator",
      turnRef: "turn-1",
      artifact: ref(saved, "artifact"),
      sha256: sha(selected),
      span: [Buffer.byteLength(prefix), Buffer.byteLength(prefix + selected)]
    }
  })
  await invoke("explore_append", {
    ...base,
    requestId: "two",
    expectedRevision: first.revision,
    source: {
      by: "guide",
      turnRef: "turn-2",
      text: "GUIDE_ANSWER"
    }
  })
  const trace = await invoke("archive", { id: first.traceId })
  assert.equal(trace.kind, "trace")
  assert.equal(trace.text, selected)
  assert.doesNotMatch(JSON.stringify(trace), /SECRET|GUIDE_ANSWER/)
  const prior = await invoke("archive", { id: inquiryId, revision: first.revision })
  assert.doesNotMatch(JSON.stringify(prior), /GUIDE_ANSWER/)
  const all = await invoke("archive", { id: inquiryId })
  assert.equal(all.kind, "inquiry")
  assert.equal(all.passages.length, 2)
  assert.ok(all.passages[0]?.trace.data.provenance)
  assert.doesNotMatch(JSON.stringify(all), /SECRET/)
  const replayed = replay(root, all, "inquiry")
  assert.equal(replayed.info.mode, "turns")
  assert.equal(replayed.info.inputs, 1)
  assert.doesNotMatch(replayed.inputs, /SECRET|GUIDE_ANSWER|CONTROL_ANNOTATION/)
  assert.match(replayed.report, /GUIDE_ANSWER/)
  assert.match(replayed.report, /selected passages/)
  const asMaterial = replay(root, all, "selected", ["--phase", "discovery"])
  assert.match(asMaterial.inputs, /GUIDE_ANSWER/)
  assert.doesNotMatch(asMaterial.inputs, /CONTROL_ANNOTATION|SECRET/)
  for (const limit of [
    { revoked: true },
    { expiresAt: 0 },
    { inquiryId },
    { projectWideReader: false },
    { recallBudgetBytes: 10 },
    { audience: "another" }
  ]) {
    await assert.rejects(
      Effect.runPromise(
        run("archive", { id: inquiryId }).pipe(
          Effect.provideService(ExploreGrantService, defaultGrant(true, limit)),
          Effect.provide(sqlite(root))
        )
      ),
      { code: "forbidden" }
    )
  }
})
