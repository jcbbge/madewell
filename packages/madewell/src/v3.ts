import { z } from "zod"

// A citation is resolved against immutable bytes on admission. A unique quotation
// spares the analyst from counting bytes. Repeated phrases need an exact range.
export const line = z.string().trim().min(1)
// A relationship to this material describes who could know something.
// It is independent of storage grants, operator status and cartridge choice.
export const contributorRole = z.enum(["author", "witness", "participant", "interpreter", "expert", "authority"])
export const participation = z.strictObject({
  as: z.enum(["analyst", "participant", "scribe"]),
  people: z.array(z.strictObject({
    name: line, roles: z.array(contributorRole).min(1),
    scope: line.optional().describe("What this person can speak to. A label grants no permissions.")
  })).default([])
})
export type Participation = z.infer<typeof participation>
const key = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]*$/).refine(k => !Object.hasOwn(Object.prototype, k))
const keys = z.array(key).min(1)
const source = z.string().regex(/^art_[0-9a-f]{32}$/)
const range = z.tuple([z.int().nonnegative(), z.int().positive()])
const citation = z.strictObject({ source, span: range.optional(),
  by: line.optional().describe("Reported speaker of this passage. Omit when uncertain."),
  quote: z.string().refine(s => /\S/u.test(s) && Buffer.from(s).toString("utf8") === s).optional()
})
const evidence = z.array(citation).min(1)
const classification = z.strictObject({
  source,
  date: line.nullable(),
  phase: z.enum(["substrate", "ideation", "planning", "implementation", "verification", "field"]),
  density: z.enum(["low", "medium", "high"]),
  participants: z.array(line), offstage: z.array(line),
  topics: z.array(z.strictObject({
    name: line, through: z.int().positive().optional().describe("Exclusive UTF-8 end. Omit only for the last topic.")
  })).min(1)
})
const finding = {
  key, name: line, evidence,
  context: z.array(z.int().positive()).min(1).optional().describe("One-based links to separate supplemental context in mw_read."),
  authority: z.enum(["request", "proposal", "commitment", "decision", "observation", "example", "withdrawal", "inference", "unknown"])
}
const lenses = z.strictObject({
  product: z.array(z.strictObject({ ...finding, friction: line, who: line, cause: line })),
  interaction: z.array(z.strictObject({ ...finding, person: line, role: line, optimizes: line })),
  technical: z.array(z.strictObject({ ...finding, constraint: line, implication: line })),
  integration: z.array(z.strictObject({ ...finding, handoff: line, owner: line, system: line })),
  process: z.array(z.strictObject({ ...finding, practice: line, consequence: line })),
  meta: z.array(z.strictObject({ ...finding, cost: line, correction: line })),
  subtext: z.array(z.strictObject({
    ...finding, signal: line, reading: line, alternative: line, attribution: line
  }))
})
export type Lens = keyof z.infer<typeof lenses>
export type Finding = z.infer<typeof lenses>[Lens][number]
export type Citation = z.infer<typeof citation>

export const terms = {
  title: line, making: line, excluding: z.array(line), doneWhen: line, area: line.optional(),
  kind: z.enum(["change", "observe", "decide", "action"])
}
export const priority = z.enum(["urgent", "normal", "later"])
const time = z.union([z.iso.date(), z.iso.datetime({ offset: true })])
export const assignment = {
  owner: line.nullable().optional(), priority: priority.optional(),
  scheduledFor: time.nullable().optional(), due: time.nullable().optional(), next: line.nullable().optional(),
  blocker: z.strictObject({ reason: line, owner: line }).nullable().optional()
}
export const proposal = z.strictObject({
  ...terms, ...assignment, owner: line,
  result: line.describe("The artifact, observation or decision to keep."),
  role: line.optional().describe("Role for an observation or authority for a decision.")
})
export type Proposal = z.infer<typeof proposal>

// External inspections are attributed reports. Local work and decision matches
// are computed from the selected store, never supplied as an analyst claim.
const check = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.enum(["card", "decision", "code", "history", "external", "test", "absent"]),
    ref: line, asOf: line, detail: line
  }),
  z.strictObject({ kind: z.literal("observed"), role: line, environment: line, asOf: line, action: line, detail: line }),
  z.strictObject({ kind: z.literal("unavailable"), ref: line, detail: line }),
  z.strictObject({ kind: z.literal("local"), id: z.string().regex(/^(adr|wu)_[0-9a-f]{32}$/), revision: z.int().positive(), detail: line })
])
const ground = z.strictObject({
  terms: z.array(line).min(1).describe("Concept and aliases to reconcile with current work and decisions."),
  checks: z.array(check).min(1),
  gap: line.optional()
})
export const delta = z.strictObject({
  key, findings: keys, verdict: z.enum(["cite", "restate", "propose", "withdraw", "question", "context", "meta"]),
  why: line, ground: ground.optional(), proposal: proposal.optional()
})
const question = z.strictObject({
  key, rows: keys, question: line, owner: line, unblocks: line, cost: line, observation: line,
  purpose: z.enum(["context", "decision"]).optional().describe("Mark a consequential missing observation or interpretation as context. Order by value."),
  role: contributorRole.optional(),
  blocking: z.boolean(), answer: z.strictObject({ text: line, evidence }).optional()
})
const action = z.strictObject({ rows: keys, action: line, owner: line, when: line.nullable(), evidence })
const edge = z.strictObject({ from: key, to: key, because: line, artifact: line.optional(), needed: z.boolean() })
const synthesis = z.strictObject({
  comparison: line, evidence,
  compression: z.strictObject({ survived: z.array(line), lost: z.array(line), added: z.array(line) }).optional()
})
export const analysis = {
  sources: z.array(classification).min(1),
  lenses, synthesis: synthesis.optional(),
  oneThing: line.describe("One consequential sentence in the analyst's own words."),
  delta: z.array(delta).min(1),
  questions: z.array(question).default([]), actions: z.array(action).default([]),
  edges: z.array(edge).default([]), unknowns: z.array(line).default([]),
  tradeoff: z.strictObject({ people: line, builders: line, agents: line, why: line }).optional()
}
export type Analysis = z.infer<z.ZodObject<typeof analysis>>
// Existing single-row amendments remain valid. Changes to findings are sparse
// replacements in their original lens. References outside the correction stay fixed.
export const amendment = {
  row: delta, oneThing: line.optional(),
  related: z.array(delta).min(1).optional().describe("Other explicitly corrected rows to reconcile atomically."),
  lenses: lenses.partial().optional().describe("Replacement findings by existing key within corrected rows only."),
  actions: z.array(action).optional().describe("Replace commitments scoped wholly to the corrected rows. Omit to retain."),
  edges: z.array(edge).optional().describe("Replace dependencies wholly inside the corrected set. Preserve all other edges."),
  synthesis: synthesis.optional().describe("Updated comparison when a correction affects multiple sources.")
}
export const ruling = {
  action: z.enum(["confirm", "correct", "withdraw", "answer", "resolve"]),
  role: contributorRole.optional(),
  answers: keys.optional().describe("On correct, also close these open questions about the selected rows with these same words."),
  keys, by: line, source: citation.optional().describe("Optional citation from a later artifact answering this question."), words: z.string().refine(s => /\S/u.test(s), "Record the operator's exact words.")
}
export type Ruling = z.infer<z.ZodObject<typeof ruling>> & { at: string, revision: number }
export const query = z.array(line).min(1)
export type Match = { id: string, revision: number, title: string, state?: string }
export type Draft = Analysis & {
  prior: Record<string, Match[]>
}
export type MethodStep = { skill: string, sha256: string, text: string }
export type Reading = {
  sources: string[]
  context: { kind: "note" | "observation" | "direction" | "decision", text: string, by?: string, role?: z.infer<typeof contributorRole>, at?: string }[]
  // Missing on preview.1 records. Those records remain readable as history.
  v3?: {
    mode: "live" | "blind"
    operator: string
    participation?: Participation
    intake?: { revision: number, at: string, sources: string[], context: number[], exchanges?: { id: string, revision: number }[] }[]
    outputs?: { revision: number, reply?: string }[]
    steps: MethodStep[]
    rulings: Ruling[]
    stages: Record<string, string>
    revised: Record<string, number>
  }
  review?: Draft
}
