import { z } from "zod"
import type { Entry, Ref } from "./contract.ts"
import { recordedFind } from "./recorded-find.ts"
import { tracePassage } from "./trace-passage.ts"
import { applyAppend, applyControl, compositeMethodHash, enforceWriteGrant, type ExploreGrant } from "./explore.ts"
import type { Methods } from "./methods.ts"
import { fingerprint, invalid, MadeWellError, sha, type Reader, type Writer } from "./store.ts"

export const phases = ["explore", "discovery", "delivery", "landing"] as const
const phase = z.enum(phases)
const previous = z.strictObject({ id: z.string().regex(/^ex_[a-f0-9]{32}$/), revision: z.int().positive() })
const link = z.strictObject({
  id: z.string().regex(/^(art|inq|tr|dis|wu|adr|dl)_[a-f0-9]{32}$/),
  revision: z.int().positive()
})
export const visible = z
  .string()
  .min(1)
  .refine(
    s => /\S/u.test(s) && Buffer.byteLength(s) <= 256 * 1024 && Buffer.from(s).toString("utf8") === s,
    "Supply a complete visible text event up to 256 KiB."
  )
export const captureSchema = z.strictObject({
  requestId: z.string().trim().min(1),
  event: z.discriminatedUnion("action", [
    z.strictObject({
      action: z.literal("open"), phase, anchor: link.optional(),
      explore: z.strictObject({ guideHash: z.string().regex(/^[a-f0-9]{64}$/) }).optional()
    }),
    z.strictObject({ action: z.literal("phase"), previous, phase, anchor: link.optional() }),
    z.strictObject({ action: z.literal("link"), previous, anchor: link }),
    z.strictObject({ action: z.literal("turn"), previous, by: z.enum(["operator", "guide"]), text: visible }),
    z.strictObject({ action: z.literal("pause"), previous }),
    z.strictObject({ action: z.literal("resume"), previous }),
    z.strictObject({ action: z.literal("stop"), previous })
  ])
})
export type Capture = z.infer<typeof captureSchema>
export type RecordedPhase = (typeof phases)[number]
export type MethodPin = { skill: string; from: "built-in" | "local"; sha256: string; text: string }
export type Exchange = {
  v: 1
  title: string
  phase: RecordedPhase
  action: Capture["event"]["action"]
  state: "active" | "paused" | "closed"
  operator: string
  branch: string
  previousHash?: string
  receiptHash?: string
  method?: MethodPin[]
  anchor?: Ref
  /** Current position of an inquiry opened together with this exchange. */
  inquiry?: Ref
  turn?: { by: "operator" | "guide"; artifact: Ref; sha256: string }
}

export function pinSteps(catalog: Methods, steps: Methods["phases"][number]["steps"]) {
  return steps.map(step => {
    const text = catalog.files[step.skill + "/SKILL.md"]
    if (!text || sha(text) !== step.sha256) return invalid("A selected method is unavailable or changed.")
    return { ...step, text }
  })
}

export function phasePins(catalog: Methods, name: string) {
  const recipe = catalog.phases.find(p => p.id === name)
  if (!recipe?.steps.length) return invalid("This phase is unavailable in the selected cartridge.")
  return pinSteps(catalog, recipe.steps)
}

function refuse(): never {
  throw new MadeWellError(
    "forbidden",
    "This recording needs a current operator invitation on its own host branch.",
    "Leave recording off until the operator confirms the project and branch."
  )
}

export function requireRecorder(grant: ExploreGrant, now: number) {
  enforceWriteGrant(grant, now, "session")
  if (
    !grant.operator ||
    !grant.branch ||
    grant.inquiryId ||
    grant.audience !== "project" ||
    !grant.projectWideReader ||
    grant.recallBudgetBytes !== undefined ||
    !grant.expiresAt ||
    grant.sourceVerification !== "trusted_event"
  )
    return refuse()
  return { operator: grant.operator, branch: grant.branch }
}

// A single append stores one event and, for a visible turn, one immutable artifact.
// Method bytes only appear at a phase boundary. The head never stores a transcript.
export function capture(db: Writer, input: Capture, catalog: Methods | undefined, grant: ExploreGrant, now: number) {
  const identity = requireRecorder(grant, now)
  const e = input.event
  const prior = "previous" in e ? db.get(e.previous.id) : undefined
  if (
    prior &&
    (prior.kind !== "exchange" ||
      prior.data.operator !== identity.operator ||
      (prior.data.branch !== identity.branch && e.action !== "resume"))
  )
    return refuse()
  if (prior && "previous" in e && prior.revision !== e.previous.revision) {
    throw new MadeWellError(
      "stale_revision",
      "The last recording receipt has changed.",
      "Review the saved exchange before resuming.",
      { current: prior.revision }
    )
  }
  if (
    prior &&
    (prior.data.state === "closed" || (prior.data.state === "paused" && e.action !== "resume" && e.action !== "stop"))
  ) {
    throw new MadeWellError(
      "invalid_state",
      "This exchange is not collecting.",
      "Review the last receipt. A closed exchange stays closed."
    )
  }
  if (e.action === "resume" && prior?.data.branch === identity.branch && prior.data.state === "active")
    return invalid("The branch is already active.")
  const current = "phase" in e ? e.phase : prior!.data.phase
  let anchor = "anchor" in e ? e.anchor : undefined
  if (anchor && e.action === "open" && e.explore) return invalid("An Explore opening creates its own inquiry.")
  if (anchor) {
    const linked = db.get(anchor.id, anchor.revision)
    if ((linked.kind === "inquiry" || linked.kind === "trace") && linked.data.audience !== "project") return refuse()
  }
  // One request and one store transaction cover both lifecycles. Legacy
  // unbound recordings and manually linked records keep their own behavior.
  let inquiry = prior?.data.inquiry
  if (e.action === "open" && e.explore) {
    if (current !== "explore" || !catalog) return invalid("An Explore opening creates its own inquiry.")
    const steps = catalog.phases.find(p => p.id === current)?.steps
    if (!steps?.length || compositeMethodHash(current, steps) !== e.explore.guideHash)
      return invalid("The selected Explore method has changed.", "Refresh the project guide.")
    inquiry = applyControl(db, {
      v: 1, action: "open", mode: "session", requestId: input.requestId, guideHash: e.explore.guideHash
    }, catalog, grant, now)
    anchor = inquiry
  } else if (inquiry) {
    const linked = db.get(inquiry.id)
    if (linked.kind !== "inquiry" || linked.data.operator !== identity.operator ||
        linked.data.branch !== prior?.data.branch || linked.data.mode !== "session" ||
        linked.data.audience !== "project") return refuse()
    if (linked.revision !== inquiry.revision)
      throw new MadeWellError("stale_revision", "The linked inquiry changed.", "Reconcile both receipts before resuming.")
    const leaving = e.action === "phase" && current !== "explore"
    if (e.action === "pause" || e.action === "resume" || e.action === "stop" || leaving) {
      inquiry = applyControl(db, {
        v: 1, action: e.action === "pause" || e.action === "resume" ? e.action : "close",
        requestId: input.requestId, inquiryId: inquiry.id, expectedRevision: inquiry.revision
      }, catalog, grant, now, e.action === "resume")
      if (leaving) inquiry = undefined
    }
  }
  let turn: Exchange["turn"]
  if (e.action === "turn") {
    const sha256 = sha(e.text)
    const artifact = db.put("artifact", {
      name: "Visible " + e.by + " turn",
      kind: "chat",
      text: e.text,
      by: e.by,
      medium: "authorized visible text",
      parents: [],
      sha256
    })
    turn = { artifact, sha256, by: e.by }
    if (inquiry) {
      const head = db.get(inquiry.id)
      if (head.kind !== "inquiry") return refuse()
      const turnRef = e.previous.id + "@" + (e.previous.revision + 1)
      const find = recordedFind(turnRef, e.by, e.text, head.data.traces.at(-1))
      if (find) {
        const recorded = { artifact, by: e.by, text: e.text }
        const passage = tracePassage({
          ...recorded, inquiryId: inquiry.id, expectedRevision: inquiry.revision,
          requestId: input.requestId, turnRef, find
        })
        inquiry = applyAppend(db, passage, { ...grant, suggestedLinks: true }, now, recorded)
      }
    }
  }
  db.put(
    "exchange",
    {
      v: 1,
      title: current + " exchange",
      phase: current,
      action: e.action,
      ...identity,
      receiptHash: sha(input.requestId),
      state: e.action === "pause" ? "paused" : e.action === "stop" ? "closed" : "active",
      ...(prior && { previousHash: fingerprint(prior) }),
      ...("phase" in e && { method: phasePins(catalog!, current) }),
      ...(anchor && { anchor }),
      ...(inquiry && { inquiry }),
      ...(turn && { turn })
    },
    prior
  )
}

export function readExchange(db: Reader, ref: Ref) {
  const events: Entry<"exchange">[] = []
  const turns: { revision: number; phase: RecordedPhase; by: "operator" | "guide"; artifact: Entry<"artifact"> }[] = []
  const head = db.get(ref.id, ref.revision)
  if (head.kind !== "exchange") return invalid("Choose a recorded exchange.")
  for (let revision = 1; revision <= head.revision; revision++) {
    const entry = db.get(head.id, revision)
    const prior = events.at(-1)
    if (
      entry.kind !== "exchange" ||
      entry.data.operator !== head.data.operator ||
      entry.data.previousHash !== (prior ? fingerprint(prior) : undefined) ||
      entry.data.method?.some(p => sha(p.text) !== p.sha256)
    )
      return invalid("Incomplete or inconsistent recording history.")
    events.push(entry)
    const { turn, phase } = entry.data
    if (!turn) continue
    const artifact = db.get(turn.artifact.id, turn.artifact.revision)
    if (
      artifact.kind !== "artifact" ||
      turn.by !== artifact.data.by ||
      turn.sha256 !== artifact.data.sha256 ||
      sha(artifact.data.text) !== turn.sha256
    )
      return invalid("A visible turn no longer matches its receipt.")
    turns.push({ revision, phase, by: turn.by, artifact })
  }
  return { events, turns }
}
