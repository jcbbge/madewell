import { z } from "zod"

const title = z.string().trim().min(1).max(240)
const text = z.string().refine(s => /\S/u.test(s) && Buffer.from(s).toString("utf8") === s, "Supply the actual text.")
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const revision = z.int().positive()
const unit = z.strictObject({ id: z.string().regex(/^wu_[a-f0-9]{32}$/), revision })
const run = { id: z.string().regex(/^dl_[a-f0-9]{32}$/), revision }
const request = { requestId: title }
const named = { by: title, text }
export const assessment = z.strictObject({
  need: digest,
  output: digest,
  assessment: text,
  answer: z.enum(["usable", "insufficient"])
})
const assessments = z.array(assessment).default([])
export const prepareSchema = unit.extend({ assessments })
export const deliverSchema = z.strictObject({
  ...request,
  by: title,
  event: z.discriminatedUnion("action", [
    z.strictObject({
      action: z.literal("open"),
      unit,
      prepared: digest,
      assessments,
      conditions: text,
      verifier: title,
      criteria: text
    }),
    z.strictObject({ action: z.literal("fix"), ...run, text }),
    z.strictObject({ action: z.literal("accept"), ...run, text, result: digest, conditions: digest }),
    z.strictObject({ action: z.literal("return"), ...run, text, conditions: text })
  ])
})
const evidence = z
  .array(
    z.union([
      z.strictObject({ id: z.string().regex(/^art_[a-f0-9]{32}$/), revision }),
      z.strictObject({ name: title, text, by: title.optional(), medium: title.optional() })
    ])
  )
  .max(32)
  .default([])
export const submitSchema = z.strictObject({
  ...request,
  ...run,
  ...named,
  evidence,
  event: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("blocked") }),
    z.strictObject({ action: z.literal("step"), skill: title }),
    z.strictObject({ action: z.literal("candidate"), brief: digest, conditions: digest }),
    z.strictObject({
      action: z.literal("review"),
      brief: digest,
      conditions: digest,
      result: digest,
      verdict: z.enum(["pass", "repair"])
    }),
    z.strictObject({
      action: z.literal("observation"),
      result: digest,
      destination: title,
      outcome: z.enum(["verified", "uncertain", "failed", "reverted"]),
      observedAt: z.iso.datetime({ offset: true })
    })
  ])
})
export const landSchema = z.strictObject({
  ...request,
  ...run,
  ...named,
  result: digest,
  destination: title,
  event: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("authorize"), recovery: text }),
    z.strictObject({ action: z.literal("complete") })
  ])
})
