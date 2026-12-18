import { createHash } from "node:crypto"
import { Context } from "effect"
import { pinSteps } from "./exchange.ts"
import { z } from "zod"
import type { Entry, Material, Ref } from "./contract.ts"
import type { Methods } from "./methods.ts"
import { fingerprint, invalid, MadeWellError, sha, type Reader, type Writer } from "./store.ts"

const nonBlank = z.string()
  .refine(s => /\S/u.test(s), "Provide nonblank text.")
  .refine(s => Buffer.from(s).toString("utf8") === s, "Use well-formed Unicode text.")
const digest = z.string().regex(/^[a-f0-9]{64}$/, "Expected a 64-character lowercase hex SHA-256 digest.")
const inquiryId = z.string().regex(/^inq_[0-9a-f]{32}$/, "Use a valid inquiry ID.")
const traceId = z.string().regex(/^tr_[0-9a-f]{32}$/, "Use a valid trace ID.")
const artifactId = z.string().regex(/^art_[0-9a-f]{32}$/, "Use a valid artifact ID.")
const artifactRef = z.strictObject({ id: artifactId, revision: z.int().positive() })
const range = z.tuple([z.int().nonnegative(), z.int().nonnegative()])

export const exploreSpeakers = ["operator", "guide", "reference"] as const
export const exploreLabels = [
  "intent", "idea", "question", "assumption", "analogy", "observation", "boundary", "correction", "pause"
] as const
export const exploreRelations = [
  "follows", "relates", "coexists", "qualifies", "corrects", "withdraws", "parks", "reopens"
] as const
export const exploreModes = ["selected", "session"] as const
export const inquiryStates = ["active", "paused", "closed"] as const

export type Speaker = typeof exploreSpeakers[number]
export type TraceLabel = typeof exploreLabels[number]
export type Relation = typeof exploreRelations[number]
export type ExploreMode = typeof exploreModes[number]
export type InquiryState = typeof inquiryStates[number]

const relationship = z.strictObject({ rel: z.enum(exploreRelations), to: traceId })
const uniqueTopics = z.array(nonBlank).refine(
  items => new Set(items).size === items.length,
  "Topics must be unique."
)
const uniqueLinks = z.array(relationship).refine(
  items => new Set(items.map(link => link.rel + ":" + link.to)).size === items.length,
  "Links must be unique."
)
const uniqueTraceIds = z.array(traceId).refine(
  items => new Set(items).size === items.length,
  "Excluded trace IDs must be unique."
)

const newSource = z.strictObject({
  turnRef: nonBlank,
  by: z.enum(exploreSpeakers),
  text: nonBlank
})
const existingSource = z.strictObject({
  turnRef: nonBlank,
  by: z.enum(exploreSpeakers),
  artifact: artifactRef,
  span: range,
  sha256: digest
})
const exploreSource = z.union([newSource, existingSource])

export const exploreControlSchema = z.union([
  z.strictObject({
    v: z.literal(1),
    requestId: nonBlank,
    action: z.literal("open"),
    mode: z.enum(exploreModes),
    guideHash: digest
  }),
  z.strictObject({
    v: z.literal(1),
    inquiryId,
    requestId: nonBlank,
    expectedRevision: z.int().positive(),
    action: z.enum(["pause", "resume", "close"])
  })
])

export const exploreAppendSchema = z.strictObject({
  v: z.literal(1),
  inquiryId,
  requestId: nonBlank,
  expectedRevision: z.int().positive(),
  name: nonBlank,
  source: exploreSource,
  context: nonBlank.optional(),
  observation: nonBlank.optional(),
  progress: nonBlank,
  label: z.enum(exploreLabels),
  topics: uniqueTopics,
  links: uniqueLinks
})

export const exploreViewSchema = z.union([
  z.strictObject({
    v: z.literal(1),
    mode: z.literal("capabilities")
  }),
  z.strictObject({
    v: z.literal(1),
    inquiryId,
    mode: z.literal("index"),
    limit: z.int().min(1).max(100).optional(),
    cursor: nonBlank.optional(),
    topic: nonBlank.optional(),
    label: z.enum(exploreLabels).optional()
  }),
  z.strictObject({
    v: z.literal(1),
    inquiryId,
    mode: z.literal("recall"),
    anchor: traceId,
    excludeOptional: uniqueTraceIds.optional()
  }),
  z.strictObject({
    v: z.literal(1),
    inquiryId,
    mode: z.literal("recall"),
    topic: nonBlank,
    excludeOptional: uniqueTraceIds.optional()
  })
])

export type ExploreControlInput = z.output<typeof exploreControlSchema>
export type ExploreAppendInput = z.output<typeof exploreAppendSchema>
export type ExploreViewInput = z.output<typeof exploreViewSchema>
export type ExploreLink = z.output<typeof relationship>
export type SourceVerification = "trusted_event" | "supplied"
export type RelationAuthority = "operator_signal" | "guide_self" | "proposed"

export interface TraceProvenance {
  annotator: string
  sourceVerification: SourceVerification
  relationAuthority: Record<string, RelationAuthority>
}

export interface PinnedMethodStep {
  skill: string
  from: "built-in" | "local"
  sha256: string
}

export interface InquiryData {
  method?: import("./exchange.ts").MethodPin[]
  v: 1
  mode: ExploreMode
  state: InquiryState
  guideHash: string
  methodSteps: PinnedMethodStep[]
  audience: string
  branch?: string
  operator?: string
  coverage: "selected_passages"
  traces: string[]
}

export interface TraceData {
  v: 1
  inquiryId: string
  atRevision: number
  name: string
  label: TraceLabel
  topics: string[]
  links: ExploreLink[]
  progress: string
  context?: string
  observation?: string
  artifact: Ref
  span: [number, number]
  sha256: string
  source: {
    by: Speaker
    turnRef: string
  }
  provenance: TraceProvenance
  audience: string
}

/** Out-of-band authority supplied by the trusted host or transport. Never comes from model payload. */
export interface ExploreGrant {
  audience: string
  caller: string
  operator?: string
  suggestedLinks?: boolean
  writeModes: readonly ExploreMode[]
  branch?: string
  inquiryId?: string
  expiresAt?: number
  revoked?: boolean
  sourceVerification?: SourceVerification
  recallBudgetBytes?: number
  /** Project-wide readers (legacy mw_list/mw_get/Discovery) only allow project-scoped material unless restricted. */
  projectWideReader?: boolean
}

export class ExploreGrantService extends Context.Service<ExploreGrantService, ExploreGrant>()("madewell/ExploreGrant") {}

export function defaultGrant(readOnly = false, overrides: Partial<ExploreGrant> = {}): ExploreGrant {
  return {
    audience: "project",
    caller: "local-guide",
    writeModes: readOnly ? [] : ["selected", "session"],
    sourceVerification: "supplied",
    projectWideReader: true,
    ...overrides
  }
}

export interface ExploreGap {
  reason: string
  omitted?: string[]
  guideHash?: string
  recovery?: {
    mode: "recall" | "index"
    inquiryId: string
    anchor?: string
  }
}

export interface CapabilitiesReply {
  v: 1
  writeModes: ExploreMode[]
  requiresHostProof?: boolean
  views: ("index" | "recall")[]
  methodHashes: string[]
}

export interface IndexItem {
  traceId: string
  atRevision: number
  name: string
  label: TraceLabel
  topics: string[]
}

export interface IndexReply {
  v: 1
  inquiryId: string
  through: number
  coverage: "selected_passages"
  items: IndexItem[]
  gaps: ExploreGap[]
  cursor?: string
}

export interface RecallItem {
  traceId: string
  atRevision: number
  name: string
  label: TraceLabel
  topics: string[]
  links: ExploreLink[]
  progress: string
  context?: string
  observation?: string
  artifact: Ref
  span: [number, number]
  sha256: string
  source: {
    by: Speaker
    text: string
    turnRef: string
  }
}

export interface RecallReply {
  /** Mirrored by MCP for clients that drop protocol metadata. */
  provenance?: Record<string, TraceProvenance>
  v: 1
  inquiryId: string
  through: number
  coverage: "selected_passages"
  items: RecallItem[]
  optional: string[]
  gaps: ExploreGap[]
}

export interface ControlReply {
  v: 1
  requestId: string
  inquiryId: string
  revision: number
  state: InquiryState
}

export interface AppendReply {
  v: 1
  requestId: string
  inquiryId: string
  revision: number
  traceId: string
  artifact: Ref
}

// Carry trace provenance out-of-band on recall responses so MCP transport can
// attach it to CallToolResult._meta without altering the CONTRACT.md wire keys.
const recallMeta = new WeakMap<object, Record<string, TraceProvenance>>()
export function getRecallProvenance(reply: object): Record<string, TraceProvenance> | undefined {
  return recallMeta.get(reply) ?? ("provenance" in reply && "items" in reply
    ? (reply as RecallReply).provenance : undefined)
}
export function attachRecallProvenance<T extends object>(reply: T, provenance: Record<string, TraceProvenance>): T {
  recallMeta.set(reply, provenance)
  return reply
}

/** Count distinct attributable replies, never occurrences of a phrase. These
 * references show where to read a person's response. A response can be an
 * objection, a narrower condition, or a later change of mind. */
export function operatorResponses(reply: RecallReply) {
  const origin = getRecallProvenance(reply)
  const seen = new Set<string>()
  const responses: Record<string, string[]> = Object.create(null)
  const visible = new Set(reply.items.map(item => item.traceId))
  for (const item of reply.items) {
    if (item.source.by !== "operator" || origin?.[item.traceId]?.sourceVerification !== "trusted_event") continue
    for (const { to } of item.links) {
      if (!visible.has(to)) continue
      const key = fingerprint([to, item.source.turnRef, item.sha256])
      if (seen.has(key)) continue
      seen.add(key)
      ;(responses[to] ??= []).push(item.traceId)
    }
  }
  return responses
}

/** Canonical digest for a multi-step Explore composition; single-step uses exact method SHA-256. */
export function compositeMethodHash(phaseId: string, steps: readonly PinnedMethodStep[]): string {
  if (steps.length === 1) return steps[0]!.sha256
  return sha(JSON.stringify({
    v: 1,
    phase: phaseId,
    steps: steps.map(s => ({ skill: s.skill, from: s.from, sha256: s.sha256 }))
  }))
}

export function exploreMethods(catalog: Methods): { hashes: string[], byHash: Map<string, PinnedMethodStep[]> } {
  const byHash = new Map<string, PinnedMethodStep[]>()
  const hashes: string[] = []
  const matchingPhases = catalog.phases.filter(p =>
    p.id === "explore" || p.steps.some(s => s.skill === "explore")
  )
  for (const phase of matchingPhases) {
    const steps: PinnedMethodStep[] = phase.steps.map(s => ({ skill: s.skill, from: s.from, sha256: s.sha256 }))
    const hash = compositeMethodHash(phase.id, steps)
    if (!byHash.has(hash)) {
      byHash.set(hash, steps)
      hashes.push(hash)
    }
  }
  return { hashes, byHash }
}

export function activeWriteModes(grant: ExploreGrant, now: number): ExploreMode[] {
  if (grant.revoked) return []
  if (grant.expiresAt !== undefined && now >= grant.expiresAt) return []
  const seen = new Set<ExploreMode>()
  const out: ExploreMode[] = []
  for (const mode of grant.writeModes) {
    if ((mode === "selected" || mode === "session") && !seen.has(mode)) {
      seen.add(mode)
      out.push(mode)
    }
  }
  return out
}

export function capabilitiesReply(catalog: Methods, grant: ExploreGrant, now: number): CapabilitiesReply {
  return {
    v: 1,
    writeModes: activeWriteModes(grant, now),
    views: ["index", "recall"],
    methodHashes: exploreMethods(catalog).hashes
  }
}

export function enforceWriteGrant(grant: ExploreGrant, now: number, requiredMode?: ExploreMode, targetInquiryId?: string): void {
  if (targetInquiryId !== undefined && grant.inquiryId !== undefined && grant.inquiryId !== targetInquiryId) {
    return notFound(targetInquiryId)
  }
  if (grant.revoked) {
    throw new MadeWellError("forbidden", "This collection grant has been revoked.",
      "Stop automatic collection and obtain a fresh operator grant before writing.")
  }
  if (grant.expiresAt !== undefined && now >= grant.expiresAt) {
    throw new MadeWellError("forbidden", "This collection grant has expired.",
      "Refresh the operator grant before continuing collection.")
  }
  const modes = activeWriteModes(grant, now)
  if (modes.length === 0) {
    throw new MadeWellError("forbidden", "This connection is read-only or has no write grant.",
      "Use a writable role with an authorized grant.")
  }
  if (requiredMode !== undefined && !modes.includes(requiredMode)) {
    throw new MadeWellError("forbidden", `Collection mode "${requiredMode}" is not permitted by this grant.`,
      "Use a permitted mode or obtain a trusted operator grant for ongoing collection.")
  }
}

export function enforceLegacyExploreGrant(grant: ExploreGrant, now: number): void {
  enforceWriteGrant(grant, now)
  if (grant.projectWideReader && grant.audience !== "project") {
    throw new MadeWellError("forbidden", "Cannot write narrow-audience material into a project-wide artifact store.",
      "Use an audience-isolated store or approve material for the project audience.")
  }
}

function notFound(id: string): never {
  throw new MadeWellError("not_found", "That inquiry or trace is unavailable.",
    "Check the selected project and authorized inquiry scope.", { id })
}

function readInquiry(db: Reader, id: string, grant: ExploreGrant): Entry<"inquiry"> {
  let entry: Entry
  try {
    entry = db.get(id)
  } catch (e) {
    if (e instanceof MadeWellError && e.code === "not_found") return notFound(id)
    throw e
  }
  if (entry.kind !== "inquiry") return notFound(id)
  if (entry.data.audience !== grant.audience) return notFound(id)
  if (grant.inquiryId && grant.inquiryId !== id) return notFound(id)
  return entry
}

function readTrace(db: Reader, id: string, expectedInquiryId: string, grant: ExploreGrant): Entry<"trace"> {
  let entry: Entry
  try {
    entry = db.get(id)
  } catch (e) {
    if (e instanceof MadeWellError && e.code === "not_found") return notFound(id)
    throw e
  }
  if (entry.kind !== "trace" || entry.data.inquiryId !== expectedInquiryId || entry.data.audience !== grant.audience) {
    return notFound(id)
  }
  return entry
}

const isUtf8Boundary = (bytes: Buffer, pos: number) => pos === bytes.length || ((bytes[pos] ?? 0) & 0xc0) !== 0x80

export function verifySpan(text: string, span: [number, number], expectedDigest: string): string {
  const bytes = Buffer.from(text, "utf8")
  const [start, end] = span
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > bytes.length) {
    return invalid("Invalid source byte span.", "Supply a non-empty half-open UTF-8 byte range [start, end).")
  }
  if (!isUtf8Boundary(bytes, start) || !isUtf8Boundary(bytes, end)) {
    return invalid("Source byte span does not align with Unicode code-point boundaries.",
      "Align span boundaries to valid UTF-8 characters.")
  }
  const slice = bytes.subarray(start, end)
  const actual = createHash("sha256").update(slice).digest("hex")
  if (actual !== expectedDigest) {
    return invalid("Source span digest mismatch.", "Recompute sha256 over the exact UTF-8 bytes of the span.")
  }
  return slice.toString("utf8")
}

function checkOwner(inquiry: InquiryData, grant: ExploreGrant, resume = false) {
  if (inquiry.operator !== grant.operator || (inquiry.operator &&
      (!grant.branch || (!resume && inquiry.branch !== grant.branch) || !grant.writeModes.includes(inquiry.mode)))) {
    throw new MadeWellError("forbidden", "This edit belongs to another operator, branch or collection mode.",
      "Use the authorized host on the original branch. Resume a paused inquiry only on renewed invitation.")
  }
}

export function applyControl(
  db: Writer,
  input: ExploreControlInput,
  catalog: Methods | undefined,
  grant: ExploreGrant,
  now: number,
  reconnect = false
): Ref {
  if (input.action === "open") {
    if (!catalog) return invalid("An Explore method is required.")
    enforceWriteGrant(grant, now, input.mode)
    if (grant.projectWideReader && grant.audience !== "project") {
      throw new MadeWellError("forbidden", "Cannot open a narrower-audience inquiry in a project-wide store.",
        "Approve the inquiry for the project audience or use an audience-isolated store.")
    }
    const available = exploreMethods(catalog)
    const steps = available.byHash.get(input.guideHash)
    if (!steps) {
      return invalid("Unknown or unavailable Explore method digest.",
        "Read capabilities or mw_guide to obtain an available method hash.")
    }
    const data: InquiryData = {
      v: 1,
      mode: input.mode,
      state: "active",
      guideHash: input.guideHash,
      methodSteps: steps,
      method: pinSteps(catalog, steps),
      audience: grant.audience,
      ...(grant.operator !== undefined ? { operator: grant.operator } : {}),
      ...(grant.branch !== undefined ? { branch: grant.branch } : {}),
      coverage: "selected_passages",
      traces: []
    }
    return db.put("inquiry", data)
  }

  const current = readInquiry(db, input.inquiryId, grant)
  checkOwner(current.data, grant, input.action === "resume")
  const state = current.data.state

  if (input.action === "pause") {
    enforceWriteGrant(grant, now)
    if (state !== "active") {
      throw new MadeWellError("invalid_state", `Cannot pause an inquiry in state "${state}".`,
        "Only an active inquiry can be paused.")
    }
  } else if (input.action === "resume") {
    enforceWriteGrant(grant, now, current.data.mode)
    if (state !== "paused" && !(reconnect && state === "active" && grant.branch !== current.data.branch)) {
      throw new MadeWellError("invalid_state", `Cannot resume an inquiry in state "${state}".`,
        "Only a paused inquiry can be resumed.")
    }
  } else if (input.action === "close") {
    enforceWriteGrant(grant, now)
    if (state === "closed") {
      throw new MadeWellError("invalid_state", "This inquiry is already closed.",
        "Start a new inquiry to continue exploring.")
    }
  }

  if (current.revision !== input.expectedRevision) {
    throw new MadeWellError("stale_revision", "This inquiry changed.",
      "Read the current inquiry state and retry with the latest revision.",
      { inquiryId: current.id, current: current.revision })
  }

  const nextState: InquiryState =
    input.action === "pause" ? "paused" : input.action === "resume" ? "active" : "closed"
  const nextData: InquiryData = {
    ...current.data,
    state: nextState,
    ...(input.action === "resume" && grant.branch !== undefined ? { branch: grant.branch } : {})
  }
  return db.put("inquiry", nextData, { id: current.id, revision: current.revision })
}

export function applyAppend(
  db: Writer,
  input: ExploreAppendInput,
  grant: ExploreGrant,
  now: number,
  // Only capture() can supply this transaction's own newly created artifact.
  recorded?: { artifact: Ref, by: "operator" | "guide", text: string }
): Ref {
  const current = readInquiry(db, input.inquiryId, grant)
  enforceWriteGrant(grant, now, current.data.mode)

  checkOwner(current.data, grant)
  if (current.data.mode === "session" && current.data.branch !== undefined && grant.branch !== current.data.branch) {
    throw new MadeWellError("forbidden", "This grant is bound to a different conversation branch.",
      "Obtain a fresh grant or rebind the inquiry to the current branch before capturing.")
  }

  if (current.data.state !== "active") {
    throw new MadeWellError("invalid_state", `Cannot append to an inquiry in state "${current.data.state}".`,
      current.data.state === "paused" ? "Resume the inquiry before appending." : "Start a new inquiry.")
  }

  if (current.revision !== input.expectedRevision) {
    throw new MadeWellError("stale_revision", "This inquiry changed.",
      "Read the current inquiry revision before appending.",
      { inquiryId: current.id, current: current.revision })
  }

  // Validate links against earlier committed traces in this same inquiry.
  const relationAuthority: Record<string, RelationAuthority> = {}
  for (const link of input.links) {
    if (!current.data.traces.includes(link.to)) return notFound(link.to)
    const target = readTrace(db, link.to, current.id, grant)
    if ((link.rel === "withdraws" || link.rel === "reopens") && target.data.source.by === "operator" && input.source.by !== "operator") {
      return invalid("A guide or reference cannot withdraw or reopen an operator's position.",
        "Record an attributable operator turn for withdrawals or reopenings, or use an observational link.")
    }
    const key = link.rel + ":" + link.to
    if (input.source.by === "operator" && grant.sourceVerification === "trusted_event" &&
        !grant.suggestedLinks && "text" in input.source) {
      relationAuthority[key] = "operator_signal"
    } else if (input.source.by === "guide" && target.data.source.by === "guide" &&
        grant.sourceVerification === "trusted_event" && !grant.suggestedLinks) {
      relationAuthority[key] = "guide_self"
    } else {
      relationAuthority[key] = "proposed"
    }
  }

  // Resolve or create the source artifact.
  let artifact: Ref
  let span: [number, number]
  let sourceSha: string

  if ("text" in input.source) {
    if (grant.projectWideReader && grant.audience !== "project") {
      throw new MadeWellError("forbidden", "Cannot persist narrow-audience text in a project-wide artifact store.",
        "Approve material for the project audience or use an audience-isolated store.")
    }
    const bytes = Buffer.from(input.source.text, "utf8")
    span = [0, bytes.length]
    sourceSha = createHash("sha256").update(bytes).digest("hex")
    const material: Material = {
      name: input.name,
      kind: "chat",
      text: input.source.text,
      parents: [],
      exploration: {
        by: input.source.by,
        ...(input.context !== undefined ? { context: input.context } : {}),
        ...(input.observation !== undefined ? { observation: input.observation } : {}),
        progress: input.progress
      }
    }
    artifact = db.put("artifact", { ...material, sha256: sourceSha })
  } else if (recorded) {
    const source = input.source
    if (source.artifact.id !== recorded.artifact.id || source.artifact.revision !== recorded.artifact.revision ||
        source.by !== recorded.by || grant.sourceVerification !== "trusted_event")
      return invalid("A recorded passage must match its visible turn.")
    verifySpan(recorded.text, source.span, source.sha256)
    artifact = recorded.artifact
    span = source.span
    sourceSha = source.sha256
  } else {
    let existing: Entry
    try {
      existing = db.get(input.source.artifact.id, input.source.artifact.revision)
    } catch (e) {
      if (e instanceof MadeWellError && e.code === "not_found") return notFound(input.source.artifact.id)
      throw e
    }
    if (existing.kind !== "artifact") return notFound(input.source.artifact.id)
    verifySpan(existing.data.text, input.source.span, input.source.sha256)
    artifact = { id: existing.id, revision: existing.revision }
    span = [input.source.span[0], input.source.span[1]]
    sourceSha = input.source.sha256
  }

  const nextRevision = current.revision + 1
  const traceData: TraceData = {
    v: 1,
    inquiryId: current.id,
    atRevision: nextRevision,
    name: input.name,
    label: input.label,
    topics: [...input.topics],
    links: input.links.map(l => ({ rel: l.rel, to: l.to })),
    progress: input.progress,
    ...(input.context !== undefined ? { context: input.context } : {}),
    ...(input.observation !== undefined ? { observation: input.observation } : {}),
    artifact,
    span,
    sha256: sourceSha,
    source: {
      by: input.source.by,
      turnRef: input.source.turnRef
    },
    provenance: {
      annotator: grant.caller,
      sourceVerification: recorded || "text" in input.source ? grant.sourceVerification ?? "supplied" : "supplied",
      relationAuthority
    },
    audience: grant.audience
  }
  const traceRef = db.put("trace", traceData)
  const nextInquiry: InquiryData = {
    ...current.data,
    traces: [...current.data.traces, traceRef.id]
  }
  return db.put("inquiry", nextInquiry, { id: current.id, revision: current.revision })
}

const indexCursorSchema = z.strictObject({
  scope: z.string(),
  audience: z.string(),
  inquiryId,
  through: z.int().positive(),
  offset: z.int().nonnegative(),
  filter: z.string()
})

function encodeCursor(value: z.output<typeof indexCursorSchema>): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url")
}

function decodeCursor(raw: string): z.output<typeof indexCursorSchema> {
  try {
    return indexCursorSchema.parse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")))
  } catch {
    throw new MadeWellError("invalid_cursor", "This inquiry index cursor is not valid.",
      "Start a fresh index view.")
  }
}

// A link can be important context without granting the annotator power
// to hide its target. Recheck old stored classifications against their source.
function mayChangeVisibility(trace: TraceData, target: TraceData, link: ExploreLink): boolean {
  const binding = trace.provenance
  if (binding.sourceVerification !== "trusted_event") return false
  const authority = binding.relationAuthority[link.rel + ":" + link.to]
  if (trace.source.by === "operator") return authority === "operator_signal"
  return trace.source.by === "guide" && target.source.by === "guide" && authority === "guide_self"
}

function computeStatus(ordered: Entry<"trace">[]): { withdrawn: Set<string>, parked: Set<string> } {
  const byId = new Map(ordered.map(t => [t.id, t]))
  const withdrawn = new Set<string>()
  const parked = new Set<string>()
  for (const trace of ordered) {
    for (const link of trace.data.links) {
      const target = byId.get(link.to)
      if (!target) continue
      if (!mayChangeVisibility(trace.data, target.data, link)) continue
      if (link.rel === "withdraws") {
        withdrawn.add(link.to)
      } else if (link.rel === "parks") {
        parked.add(link.to)
      } else if (link.rel === "reopens") {
        withdrawn.delete(link.to)
        parked.delete(link.to)
      }
    }
  }
  return { withdrawn, parked }
}

const governingRels = new Set<Relation>(["qualifies", "corrects", "withdraws", "reopens", "parks"])
const backwardRels = new Set<Relation>(["follows", ...governingRels])
const optionalRels = new Set<Relation>(["relates", "coexists"])

function resolveItem(db: Reader, entry: Entry<"trace">): RecallItem {
  const art = db.get(entry.data.artifact.id, entry.data.artifact.revision)
  if (art.kind !== "artifact") return notFound(entry.data.artifact.id)
  const text = verifySpan(art.data.text, entry.data.span, entry.data.sha256)
  const item: RecallItem = {
    traceId: entry.id,
    atRevision: entry.data.atRevision,
    name: entry.data.name,
    label: entry.data.label,
    topics: [...entry.data.topics],
    links: entry.data.links.map(l => ({ rel: l.rel, to: l.to })),
    progress: entry.data.progress,
    ...(entry.data.context !== undefined ? { context: entry.data.context } : {}),
    ...(entry.data.observation !== undefined ? { observation: entry.data.observation } : {}),
    artifact: { id: entry.data.artifact.id, revision: entry.data.artifact.revision },
    span: [entry.data.span[0], entry.data.span[1]],
    sha256: entry.data.sha256,
    source: {
      by: entry.data.source.by,
      text,
      turnRef: entry.data.source.turnRef
    }
  }
  return item
}

function itemBytes(item: RecallItem): number {
  return Buffer.byteLength(JSON.stringify(item), "utf8")
}

function methodGap(inquiry: InquiryData, catalog: Methods): ExploreGap[] {
  const available = exploreMethods(catalog)
  if (!available.byHash.has(inquiry.guideHash)) {
    return [{ reason: "method_unavailable", guideHash: inquiry.guideHash }]
  }
  return []
}

export function viewExplore(
  db: Reader,
  input: ExploreViewInput,
  catalog: Methods,
  grant: ExploreGrant,
  now: number
): CapabilitiesReply | IndexReply | RecallReply {
  if (input.mode === "capabilities") {
    return capabilitiesReply(catalog, grant, now)
  }

  const inquiry = readInquiry(db, input.inquiryId, grant)
  const ordered = inquiry.data.traces
    .map(tid => readTrace(db, tid, inquiry.id, grant))
    .sort((a, b) => a.data.atRevision - b.data.atRevision)

  if (input.mode === "index") {
    const scope = db.scope ?? "local"
    const limit = input.limit ?? 20
    const filter = fingerprint({ topic: input.topic ?? null, label: input.label ?? null })
    const token = input.cursor
      ? decodeCursor(input.cursor)
      : { scope, audience: grant.audience, inquiryId: inquiry.id, through: inquiry.revision, offset: 0, filter }
    if (
      token.scope !== scope ||
      token.audience !== grant.audience ||
      token.inquiryId !== inquiry.id ||
      token.through > inquiry.revision ||
      token.filter !== filter
    ) {
      throw new MadeWellError("invalid_cursor", "This cursor belongs to another inquiry, scope, or filter.",
        "Start a fresh index view.")
    }

    const eligible = ordered.filter(t => {
      if (t.data.atRevision > token.through) return false
      if (input.topic !== undefined && !t.data.topics.includes(input.topic)) return false
      if (input.label !== undefined && t.data.label !== input.label) return false
      return true
    })

    const slice = eligible.slice(token.offset, token.offset + limit)
    const items: IndexItem[] = slice.map(t => ({
      traceId: t.id,
      atRevision: t.data.atRevision,
      name: t.data.name,
      label: t.data.label,
      topics: [...t.data.topics]
    }))
    const hasMore = token.offset + slice.length < eligible.length
    const reply: IndexReply = {
      v: 1,
      inquiryId: inquiry.id,
      through: token.through,
      coverage: inquiry.data.coverage,
      items,
      gaps: methodGap(inquiry.data, catalog)
    }
    if (hasMore) {
      reply.cursor = encodeCursor({ ...token, offset: token.offset + items.length })
    }
    return reply
  }

  // Recall mode
  const byId = new Map(ordered.map(t => [t.id, t]))
  const { withdrawn, parked } = computeStatus(ordered)
  const eligible = (id: string) => !withdrawn.has(id) && !parked.has(id)
  const gaps: ExploreGap[] = methodGap(inquiry.data, catalog)

  let anchor: Entry<"trace"> | undefined
  if ("anchor" in input) {
    anchor = byId.get(input.anchor)
    if (!anchor) return notFound(input.anchor)
  } else {
    const isPureSuppression = (t: Entry<"trace">) =>
      t.data.links.length > 0 && t.data.links.every(l => l.rel === "withdraws" || l.rel === "parks")
    const isPureOptional = (t: Entry<"trace">) =>
      t.data.links.length > 0 && t.data.links.every(l => optionalRels.has(l.rel))
    const topicMatches = ordered.filter(
      t => eligible(t.id) && t.data.topics.includes(input.topic) && !isPureSuppression(t)
    )
    const primaryMatches = topicMatches.filter(t => !isPureOptional(t))
    anchor = primaryMatches.at(-1) ?? topicMatches.at(-1)
    if (!anchor) {
      return attachRecallProvenance({
        v: 1,
        inquiryId: inquiry.id,
        through: inquiry.revision,
        coverage: inquiry.data.coverage,
        items: [],
        optional: [],
        gaps
      }, {})
    }
  }

  // Step 1: Required closure (follows backward, governing links both directions).
  const required = new Set<string>([anchor.id])
  let changed = true
  while (changed) {
    changed = false
    for (const id of [...required]) {
      const current = byId.get(id)!
      for (const link of current.data.links) {
        if (backwardRels.has(link.rel) && byId.has(link.to) && !required.has(link.to)) {
          required.add(link.to)
          changed = true
        }
      }
    }
    for (const candidate of ordered) {
      if (required.has(candidate.id)) continue
      for (const link of candidate.data.links) {
        if (governingRels.has(link.rel) && required.has(link.to)) {
          required.add(candidate.id)
          changed = true
          break
        }
      }
    }
  }

  // Step 2: At most one optional neighbor via explicit relates/coexists.
  const excluded = new Set(input.excludeOptional ?? [])
  const isPureSuppression = (t: Entry<"trace">) =>
    t.data.links.length > 0 && t.data.links.every(l => l.rel === "withdraws" || l.rel === "parks")
  const optionalCandidates: Entry<"trace">[] = []
  for (const candidate of ordered) {
    if (required.has(candidate.id) || !eligible(candidate.id) || excluded.has(candidate.id) || isPureSuppression(candidate)) continue
    const linkedFromCandidate = candidate.data.links.some(l => optionalRels.has(l.rel) && required.has(l.to))
    const linkedFromRequired = [...required].some(rid =>
      byId.get(rid)!.data.links.some(l => optionalRels.has(l.rel) && l.to === candidate.id)
    )
    if (linkedFromCandidate || linkedFromRequired) optionalCandidates.push(candidate)
  }
  // Prefer latest eligible by committed order.
  optionalCandidates.sort((a, b) => b.data.atRevision - a.data.atRevision)

  // Compute governing closure for a given optional candidate.
  const optionalClosure = (seed: Entry<"trace">): Entry<"trace">[] => {
    const set = new Set<string>([seed.id])
    let grew = true
    while (grew) {
      grew = false
      for (const candidate of ordered) {
        if (set.has(candidate.id) || required.has(candidate.id)) continue
        for (const link of candidate.data.links) {
          if (governingRels.has(link.rel) && set.has(link.to)) {
            set.add(candidate.id)
            grew = true
            break
          }
        }
      }
    }
    return ordered.filter(t => set.has(t.id))
  }

  // Resolve required items first.
  const requiredEntries = ordered.filter(t => required.has(t.id))
  const resolvedById = new Map<string, RecallItem>()
  for (const entry of requiredEntries) {
    resolvedById.set(entry.id, resolveItem(db, entry))
  }

  const budget = grant.recallBudgetBytes
  let finalRequiredIds = requiredEntries.map(e => e.id)

  // Enforce context budget safely on required items: never send an unqualified earlier claim.
  if (budget !== undefined) {
    // Build governing dependency map: claim -> all governing traces that must accompany it.
    const governorsOf = (id: string): Set<string> => {
      const result = new Set<string>()
      const queue = [id]
      while (queue.length > 0) {
        const cur = queue.shift()!
        for (const candidate of requiredEntries) {
          if (result.has(candidate.id)) continue
          const governs = candidate.data.links.some(l =>
            governingRels.has(l.rel) && l.to === cur
          )
          if (governs) {
            result.add(candidate.id)
            queue.push(candidate.id)
          }
        }
      }
      return result
    }

    const totalRequiredBytes = finalRequiredIds.reduce((sum, id) => sum + itemBytes(resolvedById.get(id)!), 0)
    if (totalRequiredBytes > budget) {
      // Keep anchor + its governing closure if it fits; otherwise withhold unsafe claims and emit a gap.
      const kept = new Set<string>()
      let used = 0
      // Priority order: anchor + its governors first, then latest traces down to earliest (never a claim without its governors).
      const priority = [anchor.id, ...finalRequiredIds.filter(id => id !== anchor.id).reverse()]
      for (const id of priority) {
        if (kept.has(id)) continue
        const group = [id, ...governorsOf(id)].filter(gid => !kept.has(gid))
        const groupCost = group.reduce((sum, gid) => sum + itemBytes(resolvedById.get(gid)!), 0)
        if (used + groupCost <= budget) {
          for (const gid of group) kept.add(gid)
          used += groupCost
        }
      }
      const omitted = finalRequiredIds.filter(id => !kept.has(id))
      finalRequiredIds = finalRequiredIds.filter(id => kept.has(id))
      if (omitted.length > 0) {
        gaps.push({
          reason: "context_budget",
          omitted,
          recovery: { mode: "recall", inquiryId: inquiry.id, anchor: anchor.id }
        })
      }
    }
  }

  // Choose at most one optional neighbor if it (and its governing corrections) fits budget.
  let chosenOptionalIds: string[] = []
  const usedBytes = finalRequiredIds.reduce((sum, id) => sum + itemBytes(resolvedById.get(id)!), 0)
  const hadBudgetTruncation = gaps.some(g => g.reason === "context_budget")
  if (!hadBudgetTruncation) {
    for (const candidate of optionalCandidates) {
      const closure = optionalClosure(candidate)
      if (closure.some(e => excluded.has(e.id))) continue
      const items = closure.map(e => resolveItem(db, e))
      const cost = items.reduce((sum, item) => sum + itemBytes(item), 0)
      if (budget !== undefined && usedBytes + cost > budget) continue
      for (const item of items) resolvedById.set(item.traceId, item)
      chosenOptionalIds = closure.map(e => e.id)
      break
    }
  }

  const finalSet = new Set([...finalRequiredIds, ...chosenOptionalIds])
  const finalEntries = ordered.filter(t => finalSet.has(t.id))
  const finalItems = finalEntries.map(e => resolvedById.get(e.id)!)
  const provenance: Record<string, TraceProvenance> = {}
  for (const e of finalEntries) {
    const p = e.data.provenance
    // Old records could promote an unverified speaker label into authority.
    provenance[e.id] = p.sourceVerification === "trusted_event" ? p : {
      ...p, relationAuthority: Object.fromEntries(Object.keys(p.relationAuthority).map(k => [k, "proposed" as const]))
    }
  }

  return attachRecallProvenance({
    v: 1,
    inquiryId: inquiry.id,
    through: inquiry.revision,
    coverage: inquiry.data.coverage,
    items: finalItems,
    optional: chosenOptionalIds,
    gaps
  }, provenance)
}
