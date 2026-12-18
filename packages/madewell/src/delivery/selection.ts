import type { Entry, Ref, UnitState } from "../contract.ts"
import { openReading, type Session } from "../reading.ts"
import { checkChoice } from "../reconcile.ts"
import { disposition } from "../participation.ts"
import { MadeWellError, type Reader } from "../store.ts"

const ref = ({ id, revision }: Ref): Ref => ({ id, revision })

function inconsistent(message: string, id: string): never {
  throw new MadeWellError("invalid_state", message, "Review the current unit and its linked records.", { id })
}

function checkStage(run: Session, unit: Entry<"unit">, row: string) {
  const { review, v3 } = run.data
  const route = review?.delta[unit.data.finding - 1]
  if (unit.data.discovery !== run.id || unit.data.row !== row ||
      !route || route.key !== row || !route.proposal || v3.stages[row] !== unit.id) {
    inconsistent("The unit does not match its Discovery stage.", unit.id)
  }
}

function readDecisions(db: Reader, unit: Entry<"unit">): Ref[] {
  const linked = new Map<string, Entry<"decision">>()
  for (const id of unit.data.decisions) {
    const decision = db.get(id)
    if (decision.kind !== "decision" || linked.has(id) || !decision.data.units.some(u => u.id === unit.id)) {
      inconsistent("The unit has an inconsistent decision link.", id)
    }
    linked.set(id, decision)
  }

  const current: Ref[] = []
  const resolved = new Set<string>()
  for (const decision of linked.values()) {
    const { supersededBy } = decision.data
    if (supersededBy !== undefined) {
      if (linked.get(supersededBy)?.data.supersedes !== decision.id) {
        inconsistent("A superseded decision needs its linked successor.", decision.id)
      }
      continue
    }
    current.push(ref(decision))
    let prior: Entry<"decision"> | undefined = decision
    while (prior && !resolved.has(prior.id)) {
      resolved.add(prior.id)
      const predecessor: Entry<"decision"> | undefined = linked.get(prior.data.supersedes ?? "")
      if (predecessor && predecessor.data.supersededBy !== prior.id) {
        inconsistent("The decision supersession links disagree.", predecessor.id)
      }
      prior = predecessor
    }
  }
  if (resolved.size !== linked.size) inconsistent("Linked decision successors form a cycle.", unit.id)
  return current
}

export function readSelection(db: Reader, selected: Ref) {
  const unit = db.get(selected.id)
  if (unit.kind !== "unit") {
    throw new MadeWellError("invalid_input", "Expected a WorkUnit ID.", "Select a promoted WorkUnit.")
  }
  if (unit.revision !== selected.revision) {
    throw new MadeWellError("stale_revision", "The selected WorkUnit changed.", "Review the current WorkUnit.",
      { id: unit.id, current: unit.revision })
  }
  const data = unit.data
  if (data.landed) inconsistent("This WorkUnit already has a confirmed Landing.", unit.id)
  if (data.state !== "promoted") inconsistent("The WorkUnit is not promoted.", unit.id)

  const { row, waitsOn, decisions } = data
  if (!row || !Array.isArray(waitsOn) || !Array.isArray(decisions)) {
    inconsistent("The WorkUnit needs a V3 Discovery stage and links.", unit.id)
  }
  const run = openReading(db, data.discovery)
  const { review, v3 } = run.data
  if (v3.mode !== "live" || !v3.stages || !review) {
    inconsistent("The WorkUnit needs a reviewed live Discovery stage.", unit.id)
  }
  checkStage(run, unit, row)
  checkChoice(db, run.id, row)

  const remaining = new Set(waitsOn)
  if (remaining.size !== waitsOn.length) inconsistent("The WorkUnit has duplicate prerequisites.", unit.id)
  const requirements: { producer: Ref, state: UnitState, landed?: { delivery: Ref, result: string, at: string }, artifact: string, because: string }[] = []
  for (const edge of review.edges) {
    if (!edge.needed || edge.to !== row) continue
    const id = v3.stages[edge.from]
    if (!edge.artifact || !edge.because || !id || id === unit.id || !remaining.delete(id)) {
      inconsistent("A required Discovery edge does not match the unit's prerequisites.", unit.id)
    }
    const producer = db.get(id)
    if (producer.kind !== "unit" || disposition(run, edge.from) !== "confirm") {
      inconsistent("A required producer needs a confirmed Discovery stage.", id)
    }
    checkStage(run, producer, edge.from)
    requirements.push({ producer: ref(producer), state: producer.data.state, ...(producer.data.landed && { landed: producer.data.landed }),
      artifact: edge.artifact, because: edge.because })
  }
  if (remaining.size) inconsistent("A prerequisite is missing its required Discovery edge.", unit.id)

  const { title, making, excluding, doneWhen, kind, result, owner, role, area, priority,
    scheduledFor, due, next, blocker } = data
  return {
    unit: ref(unit), reading: ref(run), row,
    terms: {
      title, making, excluding: [...excluding], doneWhen, kind, priority,
      ...(result === undefined ? {} : { result }),
      ...(owner === undefined ? {} : { owner }),
      ...(role === undefined ? {} : { role }),
      ...(area === undefined ? {} : { area }),
      ...(scheduledFor === undefined ? {} : { scheduledFor }),
      ...(due === undefined ? {} : { due }),
      ...(next === undefined ? {} : { next }),
      ...(blocker === undefined ? {} : { blocker: blocker === null ? null : { owner: blocker.owner, reason: blocker.reason } })
    },
    decisions: readDecisions(db, unit), requirements
  }
}

export type Selection = ReturnType<typeof readSelection>
