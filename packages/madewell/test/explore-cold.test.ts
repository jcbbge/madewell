import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { prepare } from "../examples/replay/case.mjs"
import { report } from "../examples/replay/report.mjs"
import { localRecorder, methods, type Archive, type Input, type Ref } from "../src/index.ts"
import { project, ref } from "./helpers.ts"

const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex")

test("a cold reader can recover Explore, prepare blind replay and draft Discovery from the chosen exchange", async t => {
  const { root, invoke } = project(t)
  t.after(() => assert.equal(existsSync(root), false))
  const catalog = methods()
  const explore = catalog.phases.find(p => p.id === "explore")!
  const opened = await invoke("explore_control", {
    v: 1, action: "open", mode: "session", requestId: "open-inquiry", guideHash: explore.steps[0]!.sha256
  })
  const inquiry = { id: opened.inquiryId, revision: opened.revision }
  const prefix = "  Café ☕\r\n"
  const correction = "Crowded by obligations — même seule 🪶."
  const visible = [
    { by: "operator", text: "Let’s explore why a quiet room can feel crowded." },
    { by: "guide", text: "A room can feel crowded because of background noise." },
    { by: "operator", text: prefix + correction + "\r\n  " },
    { by: "guide", text: "I hear the pressure of obligations in an otherwise quiet place." }
  ] as const
  const recorder = localRecorder(root, "fixture operator")
  const started = await recorder.begin({ phase: "explore", anchor: inquiry }, Date.now() + 60_000)
  assert.ok(started)
  assert.equal(started.revision, 1)
  const visibleReceipts: Ref[] = []
  for (const turn of visible) {
    const receipt = await recorder.append({ action: "turn", ...turn })
    assert.ok(receipt)
    visibleReceipts.push(receipt)
  }
  const closed = await recorder.append({ action: "stop" })
  assert.ok(closed)

  const [guideReceipt, correctionReceipt] = [visibleReceipts[1]!, visibleReceipts[2]!]
  const written = await invoke("archive", correctionReceipt)
  assert.equal(written.kind, "exchange")
  const guideTurn = written.turns.find(turn => turn.revision === guideReceipt.revision)!
  const correctionTurn = written.turns.find(turn => turn.revision === correctionReceipt.revision)!
  const guideText = visible[1].text
  const span: [number, number] = [Buffer.byteLength(prefix), Buffer.byteLength(prefix + correction)]
  const annotation = { v: 1, inquiryId: inquiry.id, label: "idea" } as const
  const interpretation = await invoke("explore_append", {
    ...annotation, topics: ["quiet rooms"], requestId: "interpretation", expectedRevision: inquiry.revision,
    name: "First interpretation", progress: "A possible explanation.", links: [],
    source: {
      by: "guide", turnRef: String(guideReceipt.revision),
      artifact: { id: guideTurn.artifact.id, revision: guideTurn.artifact.revision },
      span: [0, Buffer.byteLength(guideText)], sha256: sha(guideText)
    }
  })
  const corrected = await invoke("explore_append", {
    ...annotation, topics: ["quiet rooms"], requestId: "correction", expectedRevision: interpretation.revision,
    name: "Operator correction", progress: "The observation changes the explanation.",
    context: "The person is alone in the room.",
    observation: "The operator is describing obligations.",
    source: {
      by: "operator", turnRef: String(correctionReceipt.revision),
      artifact: { id: correctionTurn.artifact.id, revision: correctionTurn.artifact.revision },
      span, sha256: sha(correction)
    },
    links: [{ rel: "corrects", to: interpretation.traceId }]
  })
  await invoke("explore", {
    requestId: "unselected", artifacts: [{ name: "Unselected note", text: "UNRELATED MATERIAL" }]
  })

  // A new process knows only the project path and the requested archive ID.
  function coldArchive(target: string): Archive {
    const cli = new URL("../src/cli.ts", import.meta.url)
    return JSON.parse(execFileSync(process.execPath, [fileURLToPath(cli), "archive", target, "--project", root], {
      cwd: root, encoding: "utf8", env: { HOME: root, NODE_NO_WARNINGS: "1" }
    }))
  }
  const saved = coldArchive(closed.id)
  assert.equal(saved.kind, "exchange")
  assert.equal(saved.coverage, "authorized_visible_events")
  assert.equal(saved.record.revision, 6)
  assert.equal(saved.record.data.state, "closed")
  assert.deepEqual(saved.events.map(e => e.data.action), ["open", "turn", "turn", "turn", "turn", "stop"])
  assert.deepEqual(saved.events.map(e => e.revision), [1, 2, 3, 4, 5, 6])
  assert.ok(saved.events.every(e => e.id === started.id))
  assert.deepEqual(saved.events[0]!.data.anchor, inquiry)
  const pinned = saved.events[0]!.data.method!
  assert.deepEqual(pinned.map(({ skill, sha256, text }) => ({ skill, sha256, text })), explore.steps.map(step => ({
    skill: step.skill, sha256: step.sha256, text: catalog.files[step.skill + "/SKILL.md"]
  })))
  assert.equal(saved.turns.length, visible.length)
  assert.equal(new Set(saved.turns.map(t => t.artifact.id)).size, visible.length)
  for (const [index, turn] of saved.turns.entries()) {
    const expected = visible[index]!
    const receipt = visibleReceipts[index]!
    assert.deepEqual({ id: saved.record.id, revision: turn.revision }, receipt)
    assert.equal(turn.phase, "explore")
    assert.equal(turn.by, expected.by)
    assert.equal(turn.artifact.data.by, expected.by)
    assert.deepEqual(Buffer.from(turn.artifact.data.text), Buffer.from(expected.text))
    assert.equal(turn.artifact.revision, 1)
    assert.equal(turn.artifact.data.sha256, sha(expected.text))
    assert.deepEqual(saved.events[turn.revision - 1]!.data.turn, {
      artifact: { id: turn.artifact.id, revision: turn.artifact.revision }, sha256: sha(expected.text), by: expected.by
    })
    const historical = coldArchive(receipt.id + "@" + receipt.revision)
    assert.equal(historical.kind, "exchange")
    assert.equal(historical.record.data.state, "active")
    assert.deepEqual(historical.events, saved.events.slice(0, receipt.revision))
    assert.deepEqual(historical.turns, saved.turns.slice(0, index + 1))
  }

  const anchor = saved.events[0]!.data.anchor!
  const initial = coldArchive(anchor.id + "@" + anchor.revision)
  assert.equal(initial.kind, "inquiry")
  assert.deepEqual(initial.passages, [])
  const selected = coldArchive(anchor.id + "@" + corrected.revision)
  assert.equal(selected.kind, "inquiry")
  assert.equal(selected.methodCoverage, "pinned_text")
  assert.equal(selected.record.revision, corrected.revision)
  const [original, changed] = selected.passages
  assert.equal(selected.passages.length, 2)
  assert.equal(original!.text, guideText)
  assert.equal(original!.trace.id, interpretation.traceId)
  assert.equal(original!.trace.data.source.by, "guide")
  assert.equal(changed!.text, correction)
  assert.equal(changed!.trace.id, corrected.traceId)
  assert.equal(changed!.trace.data.source.by, "operator")
  assert.deepEqual(changed!.trace.data.links, [{ rel: "corrects", to: original!.trace.id }])
  assert.deepEqual(changed!.trace.data.artifact, saved.events[correctionReceipt.revision - 1]!.data.turn!.artifact)
  assert.deepEqual(changed!.trace.data.span, span)
  assert.equal(changed!.trace.data.sha256, sha(correction))
  assert.equal(changed!.trace.data.context, "The person is alone in the room.")
  assert.equal(changed!.trace.data.observation, "The operator is describing obligations.")

  const file = join(root, "saved-explore.json")
  writeFileSync(file, JSON.stringify(saved), { mode: 0o600 })
  const replay = await prepare({ archive: file, out: join(root, "replay"), "archived-method": true })
  const operator = visible.filter(t => t.by === "operator")
  assert.deepEqual(replay.inputs, operator.map(t => t.text))
  const inputFile = readFileSync(join(replay.dir, "inputs.jsonl"), "utf8")
  assert.deepEqual(inputFile.trimEnd().split("\n").map(line => JSON.parse(line)),
    operator.map(t => ({ role: "user", content: t.text })))
  assert.deepEqual(replay.spec.guide.steps, pinned.map(({ skill, sha256 }) => ({ skill, sha256, from: "archive" })))
  for (const step of pinned) assert.ok(replay.spec.guide.system.includes(step.text))
  assert.equal(replay.spec.budget, 0)
  const control = readFileSync(report(replay), "utf8")
  for (const guide of visible.filter(t => t.by === "guide")) {
    assert.ok(!inputFile.includes(guide.text))
    assert.ok(control.includes(guide.text))
  }

  const exchange = { id: saved.record.id, revision: saved.record.revision }
  const reading = await invoke("discovery", {
    requestId: "read-chosen-exchange", sources: [{ exchange }],
    context: [{ kind: "note", role: "author", by: "Operator", text: "The room was quiet during the conversation." }]
  })
  const correctionId = changed!.trace.data.artifact.id
  const evidence = saved.turns.map(({ artifact }) => ({
    source: artifact.id,
    span: artifact.id === correctionId ? span : [0, Buffer.byteLength(artifact.data.text)] as [number, number]
  }))
  const review: Input<"review"> = {
    ...ref(reading, "discovery"), requestId: "draft-review",
    oneThing: "The person describes a sense of obligation in a quiet room.",
    sources: saved.turns.map(({ artifact, by }) => ({
      source: artifact.id, phase: "field", date: null, density: "low",
      participants: [by], offstage: [], topics: [{ name: "Quiet rooms and obligations" }]
    })),
    lenses: {
      product: [{
        key: "F1", name: "Crowding without noise", authority: "observation", evidence, context: [1],
        friction: "Obligations can feel intrusive", who: "The person in the room", cause: "Undetermined"
      }],
      interaction: [], technical: [], integration: [], process: [], meta: [], subtext: []
    },
    synthesis: { comparison: "The operator corrected the guide’s first interpretation about noise.", evidence },
    delta: [{
      key: "R1", findings: ["F1"], verdict: "propose", why: "Check when the experience occurs.",
      ground: {
        terms: ["Quiet rooms", "Obligations"],
        checks: [{ kind: "unavailable", ref: "Other occurrences", detail: "Only one exchange is available." }],
        gap: "The contexts that bring up the feeling are unknown."
      },
      proposal: {
        kind: "observe", title: "Observe the experience of a quiet room", making: "Look for another instance",
        result: "A description of the circumstances", excluding: [], doneWhen: "One other instance is described",
        owner: "Operator", role: "Person in the room"
      }
    }]
  }
  const reviewed = await invoke("review", review)
  const discovery = coldArchive(ref(reviewed, "discovery").id)
  assert.equal(discovery.kind, "discovery")
  assert.equal(discovery.responseCoverage, "structured_only")
  assert.deepEqual(discovery.exchanges, [{ ref: exchange, events: saved.events }])
  assert.deepEqual(discovery.artifacts, saved.turns.map(t => t.artifact))
  assert.deepEqual(discovery.record.data.context.map(c => c.text), ["The room was quiet during the conversation."])
  assert.deepEqual(discovery.record.data.review?.lenses.product[0]?.evidence, evidence)
  assert.equal(discovery.record.data.review?.delta[0]?.verdict, "propose")
  assert.deepEqual((await invoke("list", { kind: "unit" })).items, [])
  assert.deepEqual((await invoke("list", { kind: "delivery" })).items, [])
})
