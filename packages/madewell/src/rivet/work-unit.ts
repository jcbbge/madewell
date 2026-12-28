// Durable WorkUnit records. References and authority rules are in docs/pi-workunits.md.
import type { Entry, Ref } from "../contract.ts"
import type { RecordedPhase } from "../exchange.ts"
import { deliveryId } from "../history.ts"
import { fingerprint, invalid } from "../store.ts"
import { registerPiWork, roles, type Skill, type WorkHost, type WorkPi } from "../pi-work.ts"
import type { Methods } from "../methods.ts"
import { phasePins } from "../exchange.ts"
import { disposition } from "../participation.ts"
import type { Session } from "../reading.ts"

export type Phase = RecordedPhase
export type Origin = Ref & { type: Phase, digest: string }
export type Seed = {
  type: Phase
  source: Ref
  ancestry: Origin[]
  // Optional direct launch discriminator for separate, authorized readings of the same material.
  occurrence: string
}
export type WorkUnit = Ref & Pick<Entry<"unit">, "kind" | "at"> & Seed & {
  project: string
  steps: { skill: Skill, sha256: string }[]
  completed: { skill: Skill, output: Ref, digest: string, attempt: string }[]
  state: "ready" | "running" | "reaping" | "failed" | "complete"
  attempt?: string
  fault?: string
  children: Seed[]
  dispatched?: number
  reading?: Ref
  promoted?: Ref
  basis?: Ref
  repairs?: Ref[]
}
export type Assignment = {
  unit: WorkUnit
  skill: Skill
  role: typeof roles[Skill]
  attempt: string
  signal: AbortSignal
  method: string
}
export type Scope = ReturnType<typeof registerPiWork>
export type Agent = {
  pi: WorkPi
  host: WorkHost
  // The installed role owns the real method. Output is a receipt reference,
  // never an agent's assertion that a command succeeded.
  perform(job: Assignment, children: Pick<Scope, "started" | "stopped">): Promise<Ref>
}
export type Runtime = {
  catalog: Methods
  read(id: string, revision?: number): Promise<Entry | undefined>
  // No model calls here. Check grants, declared dependencies and resource headroom.
  admitted(unit: WorkUnit, skill: Skill): Promise<boolean>
  provision(job: Assignment): Promise<Agent>
  // This MUST reconcile the exact attempt before returning. A lost reply
  // cannot be treated as permission to repeat a tool call.
  recovered(attempt: string): Promise<Ref | undefined>
  reap(attempt: string): Promise<void>
  absent(attempt: string): Promise<boolean>
}
export const ref = ({ id, revision }: Ref): Ref => ({ id, revision })
const same = (a: Ref, b: Ref) => a.id === b.id && a.revision === b.revision
export const unitId = (project: string, seed: Seed) =>
  "wu_" + fingerprint(["mw.phase.1", project, seed.type, ref(seed.source), seed.occurrence]).slice(0, 32)

export function initialize(project: string, seed: Seed, catalog: Methods, at: string): WorkUnit {
  const steps = phasePins(catalog, seed.type).map(({ skill, sha256 }) => {
    if (!Object.hasOwn(roles, skill)) return invalid("No assigned Pi role for this method.")
    return { skill: skill as Skill, sha256 }
  })
  const expected = seed.type === "delivery" ? ["ideation", "planning", "implementation", "verification"] : [seed.type]
  if (steps.map(s => s.skill).join() !== expected.join()) return invalid("This adapter requires the selected default phase steps.")
  return { ...seed, id: unitId(project, seed), project, revision: 1, kind: "unit", at,
    steps, completed: [], state: "ready", children: [] }
}

async function exact(runtime: Runtime, source: Ref) {
  const entry = await runtime.read(source.id, source.revision)
  if (!entry || !same(entry, source)) return invalid("Missing source revision.")
  return entry
}

export async function eligible(unit: WorkUnit, runtime: Runtime) {
  const active = unit.steps[unit.completed.length]
  if (!active || unit.state !== "ready") return false
  const source = await exact(runtime, unit.source)
  if (unit.type === "delivery") {
    const latest = await runtime.read(source.id)
    if (source.kind !== "unit" || latest?.kind !== "unit" || latest.data.state !== "promoted" ||
      latest.data.landed || (unit.promoted && !same(unit.promoted, latest))) return false
    const dependencies = await Promise.all((latest.data.waitsOn ?? []).map(id => runtime.read(id)))
    if (dependencies.some(e => e?.kind !== "unit" || !e.data.landed)) return false
    const stream = await runtime.read(deliveryId(latest))
    if (stream?.kind !== "delivery" || !same(stream.data.unit, latest) || stream.data.blocker ||
      stream.data.phase !== "delivery" || stream.data.next !== active.skill) return false
    unit.promoted = ref(latest)
    unit.basis = ref(stream)
  }
  if (unit.type === "landing") {
    if (source.kind !== "delivery" || source.data.state !== "accepted") return false
    const stream = await runtime.read(source.id)
    if (stream?.kind !== "delivery" || stream.data.state !== "authorized" ||
      stream.data.accepted !== source.revision || !stream.data.target ||
      stream.data.candidate?.digest !== source.data.candidate?.digest) return false
    unit.basis = ref(stream)
  }
  return runtime.admitted(unit, active.skill)
}

export async function perform(unit: WorkUnit, runtime: Runtime, signal: AbortSignal) {
  const { skill, sha256 } = unit.steps[unit.completed.length]!
  const attempt = unit.attempt!
  const prior = await runtime.recovered(attempt)
  if (prior) return ref(prior)
  const pin = phasePins(runtime.catalog, unit.type)[unit.completed.length]
  if (pin?.skill !== skill || pin.sha256 !== sha256) return invalid("Changed method.")
  signal.throwIfAborted()
  const job = { unit: structuredClone(unit), attempt, skill, role: roles[skill], signal, method: pin.text }
  const agent = await runtime.provision(job)
  const binding = registerPiWork(agent.pi, { ...ref(unit), project: unit.project, skill }, agent.host)
  try {
    signal.throwIfAborted()
    return ref(await agent.perform(job, binding))
  } finally {
    await binding.dispose()
  }
}

export async function confirm(unit: WorkUnit, result: Ref, runtime: Runtime) {
  const output = await exact(runtime, result)
  const skill = unit.steps[unit.completed.length]!.skill
  if (unit.type === "explore") {
    if (output.kind !== "artifact" && output.kind !== "exchange") return invalid("Explore requires selected evidence.")
  } else if (unit.type === "discovery") {
    if (output.kind !== "discovery" || !output.data.review || !output.data.v3 ||
      !(output.data.sources.includes(unit.source.id) ||
        output.data.v3.intake?.some(i => i.exchanges?.some(e => same(e, unit.source)))))
      return invalid("Expected the reviewed reading of this source.")
  } else {
    if (output.kind !== "delivery" || !unit.basis || output.id !== unit.basis.id ||
      output.revision !== unit.basis.revision + 1) return invalid("Expected the next saved submission.")
    const { event } = output.data
    if (unit.type === "delivery") {
      if (!unit.promoted || output.id !== deliveryId(unit.promoted) || !same(output.data.unit, unit.promoted)) return invalid("Wrong stream.")
      const detail = event.detail
      if (!detail || (skill === "verification"
        ? detail.action !== "review" || !event.evidence.length ||
          (detail.verdict === "pass" ? output.data.state !== "reviewed" ||
            detail.result !== output.data.candidate?.digest : output.data.state !== "making")
        : skill === "implementation"
          ? detail.action !== "candidate" || output.data.state !== "checking"
          : detail.action !== "step" || detail.skill !== skill)) return invalid("Step proof mismatch.")
    } else if (output.id !== unit.source.id || output.data.accepted !== unit.source.revision ||
      event.detail?.action !== "observation" || event.detail.outcome !== "verified" ||
      output.data.state !== "observed" || !event.evidence.length) return invalid("Landing needs a verified destination observation.")
  }
  return { skill, output: ref(output), digest: fingerprint(output), attempt: unit.attempt!,
    repair: output.kind === "delivery" && output.data.event.detail?.action === "review" &&
      output.data.event.detail.verdict === "repair" }
}

// Deliberately distinct from Stop. These gates consume operator decisions saved
// by the existing application. Each discovered outcome may be selected separately.
export async function handoff(unit: WorkUnit, runtime: Runtime): Promise<Seed[] | undefined> {
  const result = unit.completed.at(-1)!
  const entry = await exact(runtime, result.output)
  if (fingerprint(entry) !== result.digest) return invalid("Changed evidence.")
  const ancestry = [...unit.ancestry, { id: unit.id, revision: unit.revision + 1, type: unit.type, digest: result.digest }]
  const next = (type: Phase, source: Ref): Seed => ({
    type, source: ref(source), ancestry, occurrence: type === "delivery" ? source.id : unit.id
  })
  if (unit.type === "explore") return [next("discovery", entry)]
  if (unit.type === "discovery") {
    if (entry.kind !== "discovery" || entry.data.v3?.mode !== "live") return []
    // Rulings may arrive long after the draft. Release each confirmed outcome
    // immediately even when the operator has not decided its siblings.
    const current = await runtime.read(entry.id)
    if (current?.kind !== "discovery" || current.data.v3?.mode !== "live" ||
      !current.data.review || current.revision < entry.revision) return
    const existing = new Set(unit.children.map(child => child.source.id))
    const added = Object.values(current.data.v3.stages).filter(id => !existing.has(id))
    const pending = current.data.review.delta.some(row => row.proposal &&
      !["confirm", "withdraw", "resolve"].includes(disposition(current as Session, row.key)))
    if (pending && !added.length) return
    unit.reading = ref(current)
    const children = [...unit.children, ...added.map(id => next("delivery", { id, revision: 1 }))]
    if (pending) { unit.children = children; return }
    return children
  }
  const head = await runtime.read(entry.id)
  if (head?.kind !== "delivery" || entry.kind !== "delivery" || head.data.candidate?.digest !== entry.data.candidate?.digest) return
  if (unit.type === "delivery") {
    if (!head.data.accepted || head.data.accepted <= entry.revision) return
    const accepted = await exact(runtime, { id: head.id, revision: head.data.accepted })
    if (accepted.kind !== "delivery" || accepted.data.state !== "accepted" ||
      accepted.data.candidate?.digest !== entry.data.candidate?.digest) return invalid("Unmatched acceptance.")
    return [next("landing", accepted)]
  }
  if (head.data.state === "landed" && head.data.accepted === unit.source.revision &&
    head.data.observation?.outcome === "verified" && head.data.event.action === "complete") return []
  return
}
