import { strict as assert } from "node:assert"
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
import { test, type TestContext } from "node:test"
import { Effect } from "effect"
import {
  commands, compositeMethodHash, createExploreHost, defaultGrant, ExploreGrantService,
  formatRexPaneView, getRecallProvenance, MadeWellError, methods, run, sqlite,
  type AppendReply, type CapabilitiesReply, type Command, type ControlReply,
  type ExploreGrant,
  type ExploreTransport, type ExploreViewInput, type IndexReply, type Input,
  type PiExtensionApi, type RecallReply, type Methods
} from "../src/index.ts"
import { project, ref } from "./helpers.ts"

const fixtureDir = resolve(import.meta.dirname, "fixtures/explore")
const roundTripFixture = JSON.parse(readFileSync(resolve(fixtureDir, "round-trip.json"), "utf8")) as {
  steps: Array<{
    case: string
    purpose: string
    actor: string
    tool: "mw_explore_view" | "mw_explore_control" | "mw_explore_append"
    input: Record<string, unknown>
    expect: Record<string, unknown>
  }>
  final: {
    revision: number
    state: string
    newArtifacts: number
    newTraces: number
    successfulUniqueMutations: number
    newDiscoveries: number
    newWorkUnits: number
    newDecisions: number
    newPlans: number
  }
}
const shapeCases = JSON.parse(readFileSync(resolve(fixtureDir, "shape-cases.json"), "utf8")) as Array<{
  id: string
  why: string
  tool: "mw_explore_view" | "mw_explore_control" | "mw_explore_append"
  input: Record<string, unknown>
  validShape: boolean
}>
const pilotText = readFileSync(resolve(fixtureDir, "pilot.md"), "utf8")
const pilotHash = createHash("sha256").update(pilotText).digest("hex")

function pilotCatalog(): Methods {
  return {
    phases: [{ id: "explore", steps: [{ skill: "explore", from: "built-in", sha256: pilotHash }] }],
    files: Object.assign(Object.create(null), { "explore/SKILL.md": pilotText })
  }
}

function mapIds(value: unknown, table: Map<string, string>): unknown {
  if (typeof value === "string") return table.get(value) ?? value
  if (Array.isArray(value)) return value.map(item => mapIds(item, table))
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapIds(v, table)]))
  }
  return value
}

test("all 15 shape probes in shape-cases.json and all 17 gallery request shapes match expectations", () => {
  const toolMap = {
    mw_explore_view: commands.explore_view,
    mw_explore_control: commands.explore_control,
    mw_explore_append: commands.explore_append
  } as const

  let accepted = 0
  let rejected = 0
  for (const probe of shapeCases) {
    const schema = toolMap[probe.tool]
    const parsed = schema.safeParse(probe.input)
    assert.equal(parsed.success, probe.validShape, `Probe ${probe.id} (${probe.why}) failed shape check`)
    if (parsed.success) accepted++
    else rejected++
  }
  assert.equal(accepted, 4)
  assert.equal(rejected, 11)

  for (const step of roundTripFixture.steps) {
    const schema = toolMap[step.tool]
    const parsed = schema.safeParse(step.input)
    assert.equal(parsed.success, true, `Gallery step ${step.case} input should be a valid shape`)
  }
})

test("gallery 17-step round-trip fixture passes end-to-end on portable SQLite store", async t => {
  const hostProject = project(t)
  const otherProject = project(t)
  const catalog = pilotCatalog()
  const idMap = new Map<string, string>()

  const callStep = <K extends Command>(
    actor: string,
    op: K,
    input: Input<K>
  ) => {
    const storeRoot = actor === "other" ? otherProject.root : hostProject.root
    const grant: ExploreGrant = defaultGrant(false, {
      audience: "project",
      caller: actor,
      branch: "gallery-branch",
      sourceVerification: "trusted_event"
    })
    return Effect.runPromise(
      run(op, input, catalog).pipe(
        Effect.provideService(ExploreGrantService, grant),
        Effect.provide(sqlite(storeRoot))
      )
    )
  }

  // T01 capabilities on empty project creates no files or directories.
  const t01 = roundTripFixture.steps[0]!
  const r01 = await callStep(t01.actor, "explore_view", t01.input as ExploreViewInput)
  assert.deepEqual(r01, t01.expect)
  assert.deepEqual(readdirSync(hostProject.root), [])

  for (const step of roundTripFixture.steps.slice(1)) {
    const op = step.tool.slice(3) as "explore_view" | "explore_control" | "explore_append"
    const actualInput = mapIds(step.input, idMap) as Input<typeof op>

    if ("error" in step.expect) {
      const expectedError = step.expect.error as { code: string }
      await assert.rejects(
        callStep(step.actor, op, actualInput),
        (err: unknown) => {
          assert.ok(err instanceof MadeWellError, `Step ${step.case} should throw MadeWellError`)
          assert.equal(err.code, expectedError.code, `Step ${step.case} error code mismatch`)
          if (step.expect.assertNoDisclosure) {
            assert.doesNotMatch(JSON.stringify(err.toJSON()), /Room to wander|floor|entrance|café/i)
          }
          return true
        }
      )
      if (typeof step.expect.assertRevisionUnchanged === "number") {
        const realInqId = idMap.get("inq_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")!
        const currentInq = await hostProject.invoke("get", { id: realInqId })
        assert.equal(currentInq.revision, step.expect.assertRevisionUnchanged, `Step ${step.case} mutated revision`)
      }
      if (step.actor === "other") {
        assert.deepEqual(readdirSync(otherProject.root), [], "Cross-project denial must not initialize other project")
      }
      continue
    }

    const reply = await callStep(step.actor, op, actualInput)
    const exp = step.expect

    if (typeof exp.inquiryId === "string" && "inquiryId" in reply && !idMap.has(exp.inquiryId)) {
      idMap.set(exp.inquiryId, reply.inquiryId)
    }
    if (typeof exp.traceId === "string" && "traceId" in reply && !idMap.has(exp.traceId)) {
      idMap.set(exp.traceId, reply.traceId)
    }
    if (exp.artifact && typeof exp.artifact === "object" && "artifact" in reply) {
      const expArtId = (exp.artifact as { id: string }).id
      const actArtId = reply.artifact.id
      if (!idMap.has(expArtId)) idMap.set(expArtId, actArtId)
    }

    const mappedExpected = mapIds(exp, idMap)
    assert.deepEqual(reply, mappedExpected, `Step ${step.case} (${step.purpose}) reply mismatch`)

    if (step.case === "T13") {
      const prov = getRecallProvenance(reply)
      assert.ok(prov, "Recall reply must carry out-of-band provenance")
      const tr2 = idMap.get("tr_00000000000000000000000000000002")!
      const tr3 = idMap.get("tr_00000000000000000000000000000003")!
      assert.equal(prov[tr2]?.annotator, "host-A")
      assert.equal(prov[tr2]?.sourceVerification, "trusted_event")
      assert.equal(prov[tr3]?.relationAuthority[`qualifies:${tr2}`], "operator_signal")
    }
  }

  // Verify final counts match roundTripFixture.final.
  const realInqId = idMap.get("inq_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")!
  const finalInq = await hostProject.invoke("get", { id: realInqId })
  assert.equal(finalInq.kind, "inquiry")
  assert.equal(finalInq.revision, roundTripFixture.final.revision)
  assert.equal(finalInq.data.state, roundTripFixture.final.state)
  assert.equal((await hostProject.invoke("list", { kind: "artifact" })).items.length, roundTripFixture.final.newArtifacts)
  assert.equal((await hostProject.invoke("list", { kind: "trace" })).items.length, roundTripFixture.final.newTraces)
  assert.equal((await hostProject.invoke("list", { kind: "discovery" })).items.length, roundTripFixture.final.newDiscoveries)
  assert.equal((await hostProject.invoke("list", { kind: "unit" })).items.length, roundTripFixture.final.newWorkUnits)
  assert.equal((await hostProject.invoke("list", { kind: "decision" })).items.length, roundTripFixture.final.newDecisions)
  assert.equal((await hostProject.invoke("list", { kind: "plan" })).items.length, roundTripFixture.final.newPlans)

  // Verify V01 (index) and V02 (topic recall) on the completed gallery inquiry.
  const indexPage1 = (await callStep("host-B", "explore_view", {
    v: 1,
    mode: "index",
    inquiryId: realInqId,
    limit: 2
  })) as IndexReply
  assert.equal(indexPage1.through, 8)
  assert.equal(indexPage1.items.length, 2)
  assert.ok(indexPage1.cursor)
  assert.doesNotMatch(JSON.stringify(indexPage1), /wander freely|line on the floor/)

  const indexPage2 = (await callStep("host-B", "explore_view", {
    v: 1,
    mode: "index",
    inquiryId: realInqId,
    limit: 2,
    cursor: indexPage1.cursor
  })) as IndexReply
  assert.equal(indexPage2.items.length, 2)
  assert.equal(indexPage2.cursor, undefined)

  const topicRecall = (await callStep("host-B", "explore_view", {
    v: 1,
    mode: "recall",
    inquiryId: realInqId,
    topic: "arrival"
  })) as RecallReply
  assert.equal(topicRecall.items.length, 4)
  assert.deepEqual(topicRecall.optional, [idMap.get("tr_00000000000000000000000000000004")!])
})

test("existing source reuse, multi-byte UTF-8 spans, coexists/withdraws/parks/reopens, relation authority, budget gaps and Discovery transfer", async t => {
  const { root, invoke } = project(t)
  const cat = methods()
  const guideHash = cat.phases.find(p => p.id === "explore")!.steps[0]!.sha256

  const execWithGrant = <K extends Command>(op: K, input: Input<K>, grant = defaultGrant(), customCatalog = cat) =>
    Effect.runPromise(
      run(op, input, customCatalog).pipe(
        Effect.provideService(ExploreGrantService, grant),
        Effect.provide(sqlite(root))
      )
    )

  // 1. Read-only role cannot open an inquiry or use legacy mw_explore.
  const roGrant = defaultGrant(true)
  const roCaps = (await execWithGrant("explore_view", { v: 1, mode: "capabilities" }, roGrant)) as CapabilitiesReply
  assert.deepEqual(roCaps.writeModes, [])
  await assert.rejects(
    execWithGrant("explore_control", { v: 1, requestId: "ro-open", action: "open", mode: "selected", guideHash }, roGrant),
    { code: "forbidden" }
  )
  await assert.rejects(
    execWithGrant("explore", { requestId: "ro-legacy", artifacts: [{ name: "No", text: "Blocked" }] }, roGrant),
    { code: "forbidden" }
  )
  assert.deepEqual(readdirSync(root), [])

  // 2. Open inquiry and test existing source with multi-byte UTF-8 span.
  const opened = (await execWithGrant("explore_control", {
    v: 1,
    requestId: "open-1",
    action: "open",
    mode: "selected",
    guideHash
  })) as ControlReply
  const inqId = opened.inquiryId

  // Create a parent artifact with multi-byte Unicode ("Café — 🌙 lumière" repeated).
  const fullTranscript = "Intro: Café — 🌙 lumière. Later: Café — 🌙 lumière."
  const subText = "Café — 🌙 lumière."
  const firstStart = Buffer.from(fullTranscript, "utf8").indexOf(Buffer.from(subText, "utf8"))
  const firstEnd = firstStart + Buffer.byteLength(subText, "utf8")
  const subHash = createHash("sha256").update(Buffer.from(subText, "utf8")).digest("hex")

  const savedArtReceipt = await execWithGrant("explore", {
    requestId: "seed-art",
    artifacts: [{ name: "Transcript", kind: "transcript", text: fullTranscript }]
  })
  const parentArt = ref(savedArtReceipt, "artifact")

  // Invalid UTF-8 boundary inside "é" or "🌙" must be rejected with invalid_input.
  await assert.rejects(
    execWithGrant("explore_append", {
      v: 1,
      inquiryId: inqId,
      requestId: "bad-boundary",
      expectedRevision: 1,
      name: "Bad span",
      source: {
        turnRef: "t1",
        by: "operator",
        artifact: parentArt,
        span: [firstStart, firstStart + 4], // splits 'é' (bytes 3..5 in "Café")
        sha256: subHash
      },
      label: "intent",
      topics: ["lighting"],
      links: [],
      progress: "Should fail."
    }),
    { code: "invalid_input" }
  )

  // Digest mismatch must be rejected.
  await assert.rejects(
    execWithGrant("explore_append", {
      v: 1,
      inquiryId: inqId,
      requestId: "bad-digest",
      expectedRevision: 1,
      name: "Bad digest",
      source: {
        turnRef: "t1",
        by: "operator",
        artifact: parentArt,
        span: [firstStart, firstEnd],
        sha256: "0".repeat(64)
      },
      label: "intent",
      topics: ["lighting"],
      links: [],
      progress: "Should fail."
    }),
    { code: "invalid_input" }
  )

  // Valid existing source span appends without creating a second artifact!
  const tr1 = (await execWithGrant("explore_append", {
    v: 1,
    inquiryId: inqId,
    requestId: "tr-1",
    expectedRevision: 1,
    name: "Warm light",
    source: {
      turnRef: "t1",
      by: "operator",
      artifact: parentArt,
      span: [firstStart, firstEnd],
      sha256: subHash
    },
    label: "intent",
    topics: ["lighting"],
    links: [],
    progress: "Operator wants warm café lighting."
  })) as AppendReply
  assert.deepEqual(tr1.artifact, parentArt)
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 1)

  // Retrying existing-source append returns identical receipt.
  const tr1Retry = (await execWithGrant("explore_append", {
    v: 1,
    inquiryId: inqId,
    requestId: "tr-1",
    expectedRevision: 1,
    name: "Warm light",
    source: {
      turnRef: "t1",
      by: "operator",
      artifact: parentArt,
      span: [firstStart, firstEnd],
      sha256: subHash
    },
    label: "intent",
    topics: ["lighting"],
    links: [],
    progress: "Operator wants warm café lighting."
  })) as AppendReply
  assert.deepEqual(tr1Retry, tr1)

  // 3. Two compatible ideas (coexists), then guide tries to withdraw operator's idea (rejected!), then operator withdraws it.
  const tr2 = (await execWithGrant("explore_append", {
    v: 1,
    inquiryId: inqId,
    requestId: "tr-2",
    expectedRevision: 2,
    name: "Skylight option",
    source: {
      turnRef: "t2",
      by: "operator",
      text: "We could also open a narrow skylight above the bench."
    },
    label: "idea",
    topics: ["lighting"],
    links: [{ rel: "coexists", to: tr1.traceId }],
    progress: "Second compatible lighting idea."
  })) as AppendReply

  // Before withdrawal, recalling topic "lighting" returns both compatible ideas!
  const bothIdeas = (await execWithGrant("explore_view", {
    v: 1,
    inquiryId: inqId,
    mode: "recall",
    topic: "lighting"
  })) as RecallReply
  assert.deepEqual(bothIdeas.items.map(i => i.traceId), [tr1.traceId, tr2.traceId])
  assert.equal(bothIdeas.items[0]!.source.text, subText) // Only the permitted span, not the full transcript!

  // Guide cannot withdraw or reopen an operator's position.
  await assert.rejects(
    execWithGrant("explore_append", {
      v: 1,
      inquiryId: inqId,
      requestId: "guide-withdraw",
      expectedRevision: 3,
      name: "Guide tries to withdraw",
      source: { turnRef: "t3", by: "guide", text: "Let us drop the skylight." },
      label: "correction",
      topics: ["lighting"],
      links: [{ rel: "withdraws", to: tr2.traceId }],
      progress: "Guide attempts unauthorized withdrawal."
    }),
    { code: "invalid_input" }
  )

  // Operator withdraws tr2.
  const tr3 = (await execWithGrant("explore_append", {
    v: 1,
    inquiryId: inqId,
    requestId: "tr-3",
    expectedRevision: 3,
    name: "Drop skylight",
    source: { turnRef: "t3", by: "operator", text: "Skip the skylight — keep the ceiling closed." },
    label: "correction",
    topics: ["lighting"],
    links: [{ rel: "withdraws", to: tr2.traceId }],
    progress: "Operator withdrew the skylight option."
  }, defaultGrant(false, { sourceVerification: "trusted_event" }))) as AppendReply

  // Topic recall now suppresses tr2 as current guidance, while directed recall of tr2 retains its original passage alongside tr3!
  const afterWithdrawTopic = (await execWithGrant("explore_view", {
    v: 1,
    inquiryId: inqId,
    mode: "recall",
    topic: "lighting"
  })) as RecallReply
  assert.deepEqual(afterWithdrawTopic.items.map(i => i.traceId), [tr1.traceId])
  assert.deepEqual(afterWithdrawTopic.optional, [])

  const directedReview = (await execWithGrant("explore_view", {
    v: 1,
    inquiryId: inqId,
    mode: "recall",
    anchor: tr2.traceId
  })) as RecallReply
  assert.deepEqual(directedReview.items.map(i => i.traceId), [tr1.traceId, tr2.traceId, tr3.traceId])
  assert.deepEqual(directedReview.optional, [tr1.traceId])

  // 4. Context budget truncation: if budget is too small to fit tr2 + its governing withdrawal tr3, withhold the unsafe claim and emit a context_budget gap!
  const tightGrant = defaultGrant(false, { recallBudgetBytes: 250 })
  const truncatedRecall = (await execWithGrant("explore_view", {
    v: 1,
    inquiryId: inqId,
    mode: "recall",
    anchor: tr2.traceId
  }, tightGrant)) as RecallReply
  assert.deepEqual(truncatedRecall.items, [])
  assert.equal(truncatedRecall.gaps[0]?.reason, "context_budget")
  assert.deepEqual(truncatedRecall.gaps[0]?.omitted, [tr2.traceId, tr3.traceId])

  // 5. Method unavailability gap: reading with a catalog that lacks the inquiry's guideHash preserves history and reports method_unavailable.
  const emptyExploreCat: Methods = {
    phases: [{ id: "discovery", steps: cat.phases.find(p => p.id === "discovery")!.steps }],
    files: cat.files
  }
  const missingMethodRecall = (await execWithGrant("explore_view", {
    v: 1,
    inquiryId: inqId,
    mode: "recall",
    anchor: tr1.traceId
  }, defaultGrant(), emptyExploreCat)) as RecallReply
  assert.equal(missingMethodRecall.items.length, 1)
  assert.equal(missingMethodRecall.gaps[0]?.reason, "method_unavailable")
  assert.equal(missingMethodRecall.gaps[0]?.guideHash, guideHash)

  // 6. Composite multi-step cartridge method hash (gallery cartridge).
  const galleryCat = methods(resolve("examples/gallery/cartridge.json"))
  const galleryCaps = (await execWithGrant("explore_view", {
    v: 1,
    mode: "capabilities"
  }, defaultGrant(), galleryCat)) as CapabilitiesReply
  const expectedComposite = compositeMethodHash("explore", galleryCat.phases[0]!.steps)
  assert.deepEqual(galleryCaps.methodHashes, [expectedComposite])

  // 7. Transfer to Discovery: materialize only the authorized span excerpt without exposing the full parent transcript.
  const excerptReceipt = await execWithGrant("explore", {
    requestId: "materialize-span",
    artifacts: [{
      name: "Warm light excerpt",
      kind: "chat",
      text: subText,
      parents: [parentArt.id],
      exploration: { by: "operator", progress: "Selected span from inquiry." }
    }]
  })
  const excerptArt = ref(excerptReceipt, "artifact")
  const discReceipt = await execWithGrant("discovery", {
    requestId: "handoff-disc",
    sources: [excerptArt.id, tr3.artifact.id],
    context: [{ kind: "direction", text: "Compare the warm light excerpt with the ceiling boundary." }]
  })
  const packet = await invoke("read", { id: ref(discReceipt, "discovery").id })
  assert.deepEqual(packet.sources.map(s => s.source), [excerptArt.id, tr3.artifact.id])
  assert.equal(packet.sources[0]!.text, subText)
  assert.doesNotMatch(JSON.stringify(packet), /Intro:/)
})

test("Pi host adapter enforces opt-in events, visible filtering, pause/stop, fork isolation, store recovery and bounded context return", async (t: TestContext) => {
  const { root } = project(t)
  const cat = pilotCatalog()
  let storeOffline = false

  const transport: ExploreTransport = {
    async view(input, grant = defaultGrant()) {
      return (await Effect.runPromise(
        run("explore_view", input, cat).pipe(
          Effect.provideService(ExploreGrantService, grant),
          Effect.provide(sqlite(root))
        )
      )) as CapabilitiesReply | IndexReply | RecallReply
    },
    async control(input, grant = defaultGrant()) {
      return (await Effect.runPromise(
        run("explore_control", input, cat).pipe(
          Effect.provideService(ExploreGrantService, grant),
          Effect.provide(sqlite(root))
        )
      )) as ControlReply
    },
    async append(input, grant = defaultGrant()) {
      if (storeOffline) {
        throw new MadeWellError("storage", "Simulated store outage.", "Retry with the same request ID.")
      }
      return (await Effect.runPromise(
        run("explore_append", input, cat).pipe(
          Effect.provideService(ExploreGrantService, grant),
          Effect.provide(sqlite(root))
        )
      )) as AppendReply
    }
  }

  const savedTraces: string[] = []
  const hostA = createExploreHost({
    transport,
    guideHash: pilotHash,
    branch: "branch-1",
    extractFinds(turn) {
      if (turn.text.includes("wander freely")) {
        return [{
          turnRef: turn.turnRef,
          name: "Room to wander",
          passage: "I want people to wander freely through the gallery.",
          label: "intent",
          topics: ["arrival"],
          links: [],
          progress: "Freedom to wander is the original aim."
        }]
      }
      if (turn.text.includes("line on the floor")) {
        return [{
          turnRef: turn.turnRef,
          name: "A possible route",
          passage: "A line on the floor could lead visitors through the rooms.",
          label: "idea",
          topics: ["arrival"],
          links: [{ rel: "follows", to: savedTraces[0]! }],
          progress: "The guide proposes a continuous route."
        }]
      }
      if (turn.text.includes("cue at the entrance")) {
        return [{
          turnRef: turn.turnRef,
          name: "Where guidance ends",
          passage: "I meant a cue at the entrance — leave the route open.",
          label: "boundary",
          topics: ["arrival"],
          links: [
            { rel: "qualifies", to: savedTraces[1]! },
            { rel: "follows", to: savedTraces[0]! }
          ],
          observation: "An invitation at the threshold might be enough.",
          progress: "Guidance applies at the entrance."
        }]
      }
      if (turn.text.includes("book open at the counter")) {
        return [{
          turnRef: turn.turnRef,
          name: "A different entrance",
          passage: "A café leaves a book open at the counter.",
          label: "analogy",
          topics: ["arrival"],
          links: [{ rel: "relates", to: savedTraces[1]! }],
          progress: "The open book offers another way to enter."
        }]
      }
      return []
    }
  })

  // Wire Pi extension hooks.
  const handlers: Record<string, (event: never) => unknown> = {}
  const mockPi: PiExtensionApi = {
    on(event: string, handler: (event: never) => unknown) {
      handlers[event] = handler
    }
  }
  hostA.attachPi(mockPi)

  // 1. Access questions, "try again", tool results and aborted messages in conversation mode create zero state.
  await hostA.onMessageEnd({ message: { role: "user", content: "Can you use it?" }, turnId: "pre-1" })
  await hostA.onMessageEnd({ message: { role: "user", content: "try again" }, turnId: "pre-2" })
  await hostA.onMessageEnd({ message: { role: "toolResult", content: "I want people to wander freely through the gallery." }, turnId: "pre-3" })
  await hostA.onMessageEnd({ message: { role: "assistant", content: "I want people to wander freely through the gallery.", stopReason: "aborted" }, turnId: "pre-4" })
  assert.deepEqual(readdirSync(root), [])

  // 2. Authorize session grant on Host A and open inquiry.
  hostA.authorize(defaultGrant(false, {
    audience: "project",
    caller: "host-A",
    branch: "branch-1",
    writeModes: ["selected", "session"],
    sourceVerification: "trusted_event"
  }))
  const opened = await hostA.open("session", "op-1")
  assert.equal(opened.revision, 1)

  // 3. Emit visible turns (including non-visible thinking/tool blocks which must be stripped) and verify deduplication on redraw.
  const [c1] = await hostA.onMessageEnd({
    turnId: "visible-1",
    message: {
      role: "user",
      content: [
        { type: "thinking", text: "private reasoning never saved" },
        { type: "text", text: "I want people to wander freely through the gallery." }
      ]
    }
  })
  assert.ok(c1)
  savedTraces.push(c1.traceId)
  // Duplicate redraw of the exact same turn produces no second write.
  const dup = await hostA.onMessageEnd({
    turnId: "visible-1",
    message: { role: "user", content: "I want people to wander freely through the gallery." }
  })
  assert.deepEqual(dup, [])

  const [c2] = await hostA.onMessageEnd({
    turnId: "visible-2",
    message: {
      role: "assistant",
      content: [
        { type: "tool_use", text: "ignored tool call" },
        { type: "text", text: "A line on the floor could lead visitors through the rooms." }
      ]
    }
  })
  assert.ok(c2)
  savedTraces.push(c2.traceId)

  const [c3] = await hostA.onMessageEnd({
    turnId: "visible-3",
    message: { role: "user", content: "I meant a cue at the entrance — leave the route open." }
  })
  assert.ok(c3)
  savedTraces.push(c3.traceId)

  // 4. Simulate store outage on turn 4, then reconcile pending request with the same requestId!
  storeOffline = true
  const failedTurn4 = await hostA.onMessageEnd({
    turnId: "visible-4",
    message: { role: "user", content: "A café leaves a book open at the counter." }
  })
  assert.deepEqual(failedTurn4, [])
  assert.equal(hostA.status.pendingRequestCount, 1)
  assert.equal(hostA.status.localGaps.some(g => g.reason === "store_unavailable"), true)

  storeOffline = false
  hostA.authorize(defaultGrant(false, {
    audience: "project",
    caller: "host-A",
    branch: "branch-1",
    writeModes: ["selected", "session"],
    sourceVerification: "trusted_event"
  }))
  const [c4] = await hostA.reconcilePending()
  assert.ok(c4)
  savedTraces.push(c4.traceId)
  assert.equal(hostA.status.pendingRequestCount, 0)

  // 5. Reject non-substring passage selection.
  await assert.rejects(
    hostA.contribute({
      turnRef: "visible-4",
      name: "Fabricated quote",
      passage: "Words the operator never said.",
      label: "idea",
      topics: ["arrival"],
      progress: "Should fail."
    }),
    { code: "invalid_input" }
  )

  // 6. Pause via explicit user message "pause", verify subsequent turn is ignored, and fork clears grant.
  await hostA.onMessageEnd({ turnId: "visible-pause", message: { role: "user", content: "pause" } })
  assert.equal(hostA.status.state, "paused")
  const duringPause = await hostA.onMessageEnd({
    turnId: "visible-5",
    message: { role: "user", content: "I want people to wander freely through the gallery." }
  })
  assert.deepEqual(duringPause, [])

  // Forking session clears active grant and prevents silent inheritance.
  await (handlers.session_before_fork as () => Promise<void>)()
  assert.equal(hostA.status.grantActive, false)

  // 7. Reattach on fresh Host B with no prior chat history, resume, and test context hook + ignored optional suppression.
  const hostB = createExploreHost({
    transport,
    guideHash: pilotHash,
    branch: "branch-B",
    resolveFocus: () => ({ anchor: savedTraces[1]! })
  })
  hostB.reattach({
    inquiryId: opened.inquiryId,
    revision: hostA.status.revision,
    mode: "session",
    grant: defaultGrant(false, {
      audience: "project",
      caller: "host-B",
      branch: "branch-B",
      writeModes: ["selected", "session"],
      sourceVerification: "trusted_event"
    })
  })
  const resumed = await hostB.resume()
  assert.equal(resumed.state, "active")

  // Reversible local view movements (fold / unfold) do not change inquiry revision.
  hostB.moveView({ kind: "fold", traceIds: [savedTraces[0]!, savedTraces[2]!] })
  assert.equal(hostB.status.readerView.current?.kind, "fold")
  hostB.moveView({ kind: "unfold" })
  assert.equal(hostB.status.readerView.current, null)
  assert.equal(hostB.status.revision, resumed.revision)

  // First context hook call on Host B includes the optional analogy (c4) AND the governing qualification (c3).
  const firstCtx = await hostB.onContext({
    turnId: "b-turn-1",
    messages: [{ id: "m1", role: "user", content: "How should visitors enter the gallery?" }]
  })
  assert.ok(firstCtx && firstCtx.messages.length === 2)
  const firstEvidence = JSON.stringify(firstCtx.messages[0])
  assert.match(firstEvidence, /cue at the entrance/)
  assert.match(firstEvidence, /book open at the counter/)

  // Second context hook call on Host B automatically suppresses the ignored optional analogy (c4) while keeping the governing qualification (c3)!
  const secondCtx = await hostB.onContext({
    turnId: "b-turn-2",
    messages: [{ id: "m2", role: "user", content: "What about the first room?" }]
  })
  assert.ok(secondCtx && secondCtx.messages.length === 2)
  const secondEvidence = JSON.stringify(secondCtx.messages[0])
  assert.match(secondEvidence, /cue at the entrance/)
  assert.doesNotMatch(secondEvidence, /book open at the counter/)

  // Optional Rex read-only pane view formatter requires explicit sessionId and blockId.
  const recallForRex = await hostB.recall({ anchor: savedTraces[1]! }, true)
  assert.ok(recallForRex)
  const rexView = formatRexPaneView({ sessionId: "sess-1", blockId: "block-1" }, recallForRex, recallForRex.items[1])
  assert.equal(rexView.readOnly, true)
  assert.match(rexView.text, /Where guidance ends/)
  assert.throws(() => formatRexPaneView({ sessionId: "", blockId: "block-1" }, recallForRex), { code: "invalid_input" })

  // Explicit "done" stops Host B immediately without writing or recapping.
  await hostB.onMessageEnd({ turnId: "b-done", message: { role: "user", content: "done" } })
  assert.equal(hostB.status.stopped, true)
  assert.equal(await hostB.onContext({
    turnId: "b-turn-3",
    messages: [{ id: "m3", role: "user", content: "Any more?" }]
  }), undefined)
})

test("concurrent writers at a shared head, cursor downgrade refusal, and non-destructive rollback compatibility", async t => {
  const { root, invoke } = project(t)
  const cat = pilotCatalog()
  const grant = defaultGrant(false, { audience: "project", caller: "host-A" })
  const call = <K extends Command>(op: K, input: Input<K>, customGrant = grant) =>
    Effect.runPromise(
      run(op, input, cat).pipe(
        Effect.provideService(ExploreGrantService, customGrant),
        Effect.provide(sqlite(root))
      )
    )

  const opened = (await call("explore_control", {
    v: 1,
    requestId: "race-open",
    action: "open",
    mode: "selected",
    guideHash: pilotHash
  })) as ControlReply
  const inqId = opened.inquiryId

  // 1. Two different writers race at the same expectedRevision (1): exactly one wins, no orphaned artifact!
  const race = await Promise.allSettled([
    call("explore_append", {
      v: 1,
      inquiryId: inqId,
      requestId: "race-a",
      expectedRevision: 1,
      name: "Candidate A",
      source: { turnRef: "r1", by: "operator", text: "First concurrent thought." },
      label: "idea",
      topics: ["race"],
      links: [],
      progress: "Writer A."
    }),
    call("explore_append", {
      v: 1,
      inquiryId: inqId,
      requestId: "race-b",
      expectedRevision: 1,
      name: "Candidate B",
      source: { turnRef: "r2", by: "operator", text: "Second concurrent thought." },
      label: "idea",
      topics: ["race"],
      links: [],
      progress: "Writer B."
    })
  ])
  const winners = race.filter(r => r.status === "fulfilled")
  const losers = race.filter(r => r.status === "rejected")
  assert.equal(winners.length, 1)
  assert.equal(losers.length, 1)
  assert.equal((losers[0]!.reason as MadeWellError).code, "stale_revision")
  // Exactly 1 artifact and 1 trace exist (no orphaned artifact from the losing write).
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 1)
  assert.equal((await invoke("list", { kind: "trace" })).items.length, 1)

  // Append a second trace at revision 2 so we can test paginated cursor downgrade.
  const second = (await call("explore_append", {
    v: 1,
    inquiryId: inqId,
    requestId: "race-next",
    expectedRevision: 2,
    name: "Second committed thought",
    source: { turnRef: "r3", by: "operator", text: "Follow-up after race." },
    label: "observation",
    topics: ["race"],
    links: [],
    progress: "Committed at revision 3."
  })) as AppendReply
  assert.equal(second.revision, 3)

  // 2. Cursor bound to one audience or filter is rejected on audience change or filter change.
  const page1 = (await call("explore_view", {
    v: 1,
    inquiryId: inqId,
    mode: "index",
    limit: 1
  })) as IndexReply
  assert.ok(page1.cursor)

  await assert.rejects(
    call("explore_view", {
      v: 1,
      inquiryId: inqId,
      mode: "index",
      limit: 1,
      topic: "different-filter",
      cursor: page1.cursor
    }),
    { code: "invalid_cursor" }
  )

  const downgradedGrant = defaultGrant(true, { audience: "restricted-other", caller: "downgraded" })
  await assert.rejects(
    call("explore_view", {
      v: 1,
      inquiryId: inqId,
      mode: "index",
      limit: 1,
      cursor: page1.cursor
    }, downgradedGrant),
    { code: "not_found" }
  )

  // 3. Rollback & older reader compatibility: legacy mw_list (default kind: "unit" and kind: "artifact") and mw_get read cleanly without erasing newer records.
  const legacyUnits = await invoke("list", {})
  assert.deepEqual(legacyUnits.items, [])
  const legacyArtifacts = await invoke("list", { kind: "artifact" })
  assert.equal(legacyArtifacts.items.length, 2)
  const artEntry = await invoke("get", second.artifact)
  assert.equal(artEntry.kind, "artifact")
  assert.equal(artEntry.data.text, "Follow-up after race.")
  assert.equal(artEntry.data.exploration?.by, "operator")
})
