import { fileURLToPath } from "node:url"
import { z } from "zod"
import type { Ref } from "../src/contract.ts"
import { methods, type Methods } from "../src/methods.ts"
import { fingerprint, invalid, sha, type Reader } from "../src/store.ts"
import { readSelection } from "./selection.ts"
import type { Basis } from "./returns.ts"

const manifest = fileURLToPath(new URL("cartridge.json", import.meta.url))
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const observation = z.strictObject({
  need: digest, output: digest, assessment: digest, answer: z.enum(["usable", "insufficient"])
})
export type Observation = z.infer<typeof observation>

/** Resolve only a deliberately chosen cartridge. Load before entering a read transaction. */
export function deliveryMethods(path = manifest) {
  const catalog = methods(path)
  const phase = catalog.phases.find(p => p.id === "delivery")
  if (!phase) return invalid("Select a cartridge containing a delivery phase.")
  const files = Object.fromEntries(phase.steps.map(({ skill }) => {
    const file = skill + "/SKILL.md"
    return [file, catalog.files[file]!]
  }))
  return { steps: phase.steps, files }
}

type Recipe = { steps: Methods["phases"][number]["steps"], files: Methods["files"] }

/** Inspect one snapshot. Observations are assertions by the consumer about an
 * accepted output. Never infer them from timestamps, titles or promotion. */
export function prepareDelivery(db: Reader, selected: Ref, recipe: Recipe, observations: Observation[] = []) {
  const selection = readSelection(db, selected)
  if (!db.scope?.trim()) return invalid("Supply a project-scoped snapshot for Delivery.")
  const steps = recipe.steps.map(({ skill, from, sha256 }) => {
    const method = recipe.files[skill + "/SKILL.md"]
    if (!method || sha(method) !== sha256) return invalid("Reload the changed method.", "Check the pin for " + skill + ".")
    return { skill, from, sha256 }
  })
  if (!steps.length) return invalid("Choose at least one Delivery method.")
  const project = fingerprint(["delivery/draft/1", db.scope])
  const key = fingerprint([project, selection, steps])
  const answers = new Map<string, Observation>()
  for (const value of observations) {
    const parsed = observation.safeParse(value)
    if (!parsed.success || answers.has(parsed.data.need)) return invalid("Expected one assessment per prerequisite.")
    answers.set(parsed.data.need, parsed.data)
  }
  const gaps: string[] = []
  const { terms } = selection
  if (!terms.owner) gaps.push("owner")
  if (!terms.result) gaps.push("result")
  if (terms.blocker) gaps.push("blocker")
  if ((terms.kind === "observe" || terms.kind === "decide") && !terms.role) gaps.push("role")
  const needs = selection.requirements.map(edge => {
    const need = fingerprint([key, edge])
    const evidence = answers.get(need)
    answers.delete(need)
    const state = edge.state === "promoted" ? evidence?.answer ?? "missing" : "unselected"
    if (state !== "usable") gaps.push(need)
    return { producer: edge.producer, need, state, evidence }
  })
  if (answers.size) return invalid("An assessment belongs to another preparation.", "Review the current prerequisite.")
  const packet = { execution: "closed" as const, project, selection, steps, needs, gaps }
  return { ...packet, digest: fingerprint(packet) }
}

export type Preparation = ReturnType<typeof prepareDelivery>

/** Catch accidental edits to a preparation. This cannot authenticate a source
 * or establish freshness. Re-read the selection before each comparison. */
export function checkPacket({ digest: expected, ...packet }: Preparation) {
  if (expected !== fingerprint(packet)) return invalid("The preparation changed.", "Read a current snapshot.")
}

/** An identity for comparing supplied evidence. A separate owner must still
 * authorize work, supply current conditions and authenticate both parties. */
export function reviewBasis(snapshot: Preparation, fixed: Omit<Basis, "unit">): Basis {
  checkPacket(snapshot)
  if (snapshot.gaps.length) return invalid("Delivery still has unmet prerequisites.", "Review the listed gaps.")
  if (!digest.safeParse(fixed.brief).success || !digest.safeParse(fixed.conditions).success ||
      typeof fixed.verifier !== "string" || !fixed.verifier.trim() || fixed.verifier.trim() !== fixed.verifier) {
    return invalid("Supply a fixed brief, current conditions and a named verifier.")
  }
  return { unit: { ...snapshot.selection.unit }, brief: fingerprint([snapshot.digest, fixed.brief]),
    conditions: fixed.conditions, verifier: fixed.verifier }
}
