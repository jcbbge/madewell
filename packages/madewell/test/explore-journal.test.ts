import assert from "node:assert/strict"
import { createHash, generateKeyPairSync } from "node:crypto"
import { DatabaseSync, type SQLInputValue } from "node:sqlite"
import { test } from "node:test"
import { Effect, Layer } from "effect"
import type { RawAccess } from "rivetkit/db"
import { sealEdit, trustedHosts } from "../src/consent.ts"
import {
  commands, defaultGrant, ExploreGrantService, methods, run, Store,
  type Capture, type Command, type Input, type Ref
} from "../src/index.ts"
import { projectSchema, storage, type Project } from "../src/rivet/ledger.ts"
import { ref } from "./helpers.ts"

test("Rivet recovers a committed Explore correction and passes the chosen revision to Discovery", async t => {
  const sql = new DatabaseSync(":memory:")
  t.after(() => sql.close())
  let loseAcknowledgement = false
  const db: RawAccess = {
    async execute<T extends Record<string, unknown>>(query: string, ...args: unknown[]) {
      return sql.prepare(query).all(...args as SQLInputValue[]) as T[]
    },
    async transaction(callback, options) {
      sql.exec("BEGIN")
      let result: Awaited<ReturnType<typeof callback>>
      try {
        result = await callback(db)
        sql.exec("COMMIT")
      } catch (error) {
        sql.exec("ROLLBACK")
        throw error
      }
      if (loseAcknowledgement && options?.name === "mw-accept") {
        loseAcknowledgement = false
        throw new Error("Lost acknowledgement after commit")
      }
      return result
    },
    async close() { sql.close() }
  }
  await projectSchema(db)
  const scope = "explore-journal"
  const project: Project = {
    db, scope, units: {
      async append() { assert.fail("Explore and draft Discovery must never write a WorkUnit") },
      async fetch() { assert.fail("This project has no WorkUnits") }
    }
  }
  const catalog = methods()
  const explore = catalog.phases.find(phase => phase.id === "explore")!
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  const policy = trustedHosts(scope, [{ operator: "Owner", publicKey: publicKey.export({ format: "pem", type: "spki" }) }])
  const grant = defaultGrant(false, {
    branch: "a".repeat(64), writeModes: ["session"], expiresAt: Date.now() + 60_000,
    sourceVerification: "trusted_event", suggestedLinks: true
  })
  const otherBranch = { ...grant, branch: "b".repeat(64) }
  const invoke = <K extends Command>(name: K, value: Input<K>, authority = defaultGrant(true)) => {
    const local = storage(project, { name, value: commands[name].parse(value), grant: authority, catalog })
    return Effect.runPromise(run(name, value, catalog).pipe(
      Effect.provideService(ExploreGrantService, authority),
      Effect.provide(Layer.succeed(Store, local))
    ))
  }

  function capture(requestId: string, event: Capture["event"], authority = grant) {
    const { hostProof, ...value } = sealEdit(scope, privateKey, "capture", { requestId, event }, authority)
    const verified = policy.verify("capture", value, hostProof)
    return invoke("capture", value as Capture, verified)
  }
  const startup = {
    action: "open", phase: "explore", explore: { guideHash: explore.steps[0]!.sha256 }
  } as const
  await assert.rejects(invoke("capture", { requestId: "unsigned", event: startup }), { code: "forbidden" })
  const opened = await capture("start", startup)
  const firstExchange = ref(opened, "exchange")
  const inquiry = ref(opened, "inquiry")
  assert.equal(firstExchange.revision, 1)
  assert.equal(inquiry.revision, 1)

  const operator = "Let’s explore why a quiet room can feel crowded."
  const guide = "Does the room sound busy when nobody else is present?"
  const correction = "No, I meant crowded by obligations.\r\nMême seule 🪶."
  const firstTurn = ref(await capture("operator", {
    action: "turn", previous: firstExchange, by: "operator", text: operator
  }), "exchange")
  const secondTurn = ref(await capture("guide", {
    action: "turn", previous: firstTurn, by: "guide", text: guide
  }), "exchange")
  const old = await invoke("archive", secondTurn)
  assert.equal(old.kind, "exchange")
  assert.deepEqual(old.events[0]!.data.anchor, inquiry)

  const correctionEvent = { action: "turn", previous: secondTurn, by: "operator", text: correction } as const
  // Private receipts are keyed by owner, branch and request, never by the raw request id.
  const before = await db.execute("SELECT id FROM receipts")
  loseAcknowledgement = true
  await assert.rejects(capture("correction", correctionEvent), { code: "storage" })
  assert.equal(loseAcknowledgement, false)
  const observed = await invoke("archive", { id: firstExchange.id })
  assert.equal(observed.kind, "exchange")
  assert.equal(observed.record.revision, secondTurn.revision + 1)
  assert.deepEqual(observed.turns.map(turn => ({ by: turn.by, text: turn.artifact.data.text })), [
    { by: "operator", text: operator }, { by: "guide", text: guide }, { by: "operator", text: correction }
  ])
  const acknowledged = await capture("correction", correctionEvent)
  assert.deepEqual(await capture("correction", correctionEvent), acknowledged)
  await assert.rejects(capture("correction", { ...correctionEvent, text: "Changed retry" }), { code: "request_reused" })
  const selected = ref(acknowledged, "exchange")
  assert.equal(selected.revision, observed.record.revision)
  assert.deepEqual(await invoke("archive", selected), observed)
  assert.deepEqual(await invoke("archive", secondTurn), old)
  const after = await db.execute("SELECT id FROM receipts")
  assert.equal(after.length, before.length + 1)
  assert.equal(after.filter(a => !before.some(b => b.id === a.id)).length, 1)
  assert.equal((await db.execute("SELECT slot FROM pending")).length, 0)

  const archivedInquiry = await invoke("archive", ref(acknowledged, "inquiry"))
  assert.equal(archivedInquiry.kind, "inquiry")
  const opening = archivedInquiry.passages.find(passage => passage.text === operator)
  const corrected = archivedInquiry.passages.find(passage => passage.text === correction)
  assert.ok(opening)
  assert.ok(corrected)
  assert.equal(corrected.trace.data.inquiryId, inquiry.id)
  assert.equal(corrected.trace.data.source.by, "operator")
  assert.equal(corrected.trace.data.provenance.sourceVerification, "trusted_event")
  assert.deepEqual(corrected.trace.data.artifact, ref(acknowledged, "artifact"))
  const bytes = Buffer.from(correction, "utf8")
  assert.deepEqual(corrected.trace.data.span, [0, bytes.length])
  assert.equal(corrected.trace.data.sha256, createHash("sha256").update(bytes).digest("hex"))
  const interpretation = corrected.trace.data.links.find(link => link.rel === "corrects")
  assert.ok(interpretation)
  const earlier = archivedInquiry.passages.find(({ trace }) => trace.id === interpretation.to)
  assert.ok(earlier)
  assert.ok(earlier.trace.data.atRevision < corrected.trace.data.atRevision)
  assert.equal(corrected.trace.data.provenance.relationAuthority["corrects:" + interpretation.to], "proposed")

  async function assertState(exchange: Ref, expected: "paused" | "active" | "closed") {
    const saved = await invoke("archive", exchange)
    assert.equal(saved.kind, "exchange")
    assert.equal(saved.record.data.state, expected)
    const linked = saved.record.data.inquiry!
    assert.equal(linked.id, inquiry.id)
    const captured = await invoke("archive", linked)
    assert.equal(captured.kind, "inquiry")
    assert.equal(captured.record.data.state, expected)
  }
  const paused = ref(await capture("pause", { action: "pause", previous: selected }), "exchange")
  await assertState(paused, "paused")
  const excluded = "This turn should never be captured."
  await assert.rejects(capture("paused-turn", { action: "turn", previous: paused, by: "operator", text: excluded }),
    { code: "invalid_state" })
  const resumed = ref(await capture("resume", { action: "resume", previous: paused }, otherBranch), "exchange")
  await assertState(resumed, "active")
  await assert.rejects(capture("old-branch-turn", { action: "turn", previous: resumed, by: "operator", text: excluded }),
    { code: "forbidden" })
  const later = "There is one more detail that we’ll keep for another reading."
  const added = ref(await capture("later-turn", {
    action: "turn", previous: resumed, by: "operator", text: later
  }, otherBranch), "exchange")
  const closed = ref(await capture("stop", { action: "stop", previous: added }, otherBranch), "exchange")
  await assertState(closed, "closed")
  await assert.rejects(capture("closed-turn", {
    action: "turn", previous: closed, by: "operator", text: excluded
  }, otherBranch), { code: "invalid_state" })
  const final = await invoke("archive", { id: firstExchange.id })
  assert.equal(final.kind, "exchange")
  assert.deepEqual(final.turns.map(turn => turn.artifact.data.text), [operator, guide, correction, later])
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 4)

  const selectedContext = "The room was empty and quiet."
  const reading = await invoke("discovery", {
    requestId: "read-selected", sources: [{ exchange: selected }],
    context: [{ kind: "note", by: "Owner", role: "author", text: selectedContext }]
  }, defaultGrant())
  const discovery = await invoke("archive", ref(reading, "discovery"))
  assert.equal(discovery.kind, "discovery")
  assert.deepEqual(discovery.exchanges, [{ ref: selected, events: observed.events }])
  assert.deepEqual(discovery.artifacts, observed.turns.map(turn => turn.artifact))
  assert.deepEqual(discovery.record.data.context.map(entry => entry.text), [selectedContext])
  assert.equal(discovery.responseCoverage, "no_draft")
  assert.deepEqual((await invoke("list", { kind: "unit" })).items, [])
  assert.deepEqual((await invoke("list", { kind: "delivery" })).items, [])
})
