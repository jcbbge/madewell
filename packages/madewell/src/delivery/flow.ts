import type { Parsed, Ref } from "../contract.ts"
import { phasePins, type MethodPin } from "../exchange.ts"
import { deliveryId } from "../history.ts"
import type { Methods } from "../methods.ts"
import { fingerprint, invalid, MadeWellError, sha, type Reader, type Writer } from "../store.ts"
import { prepareDelivery, recipeFor, reviewBasis, type Preparation } from "./prepare.ts"
import { compareReturn, type Basis, type Candidate } from "./returns.ts"

type State =
  | "preparing"
  | "awaiting_brief"
  | "making"
  | "checking"
  | "reviewed"
  | "accepted"
  | "authorized"
  | "uncertain"
  | "failed"
  | "observed"
  | "landed"
type Opening = {
  prepared: Preparation
  method: MethodPin[]
  landing: MethodPin[]
  criteria: string
}
type Control = Parsed<"deliver">["event"] | Parsed<"land">["event"]
type Submission = Parsed<"submit">["event"]
type Observation = Extract<Submission, { action: "observation" }>
type Evidence = Ref & { sha256: string }
export type Delivery = {
  v: 1
  title: string
  unit: Ref
  phase: "delivery" | "landing"
  state: State
  next: string
  position: number
  owner: string
  verifier: string
  conditions: string
  opening?: Opening
  previousHash?: string
  event: {
    action: Control["action"] | Submission["action"]
    by: string
    text: string
    authority: "operator" | "submission"
    evidence: Evidence[]
    conditions?: string
    detail?: Submission
  }
  basis?: Basis
  candidate?: Candidate
  accepted?: number
  target?: { destination: string; recovery: string; revision: number }
  observation?: Observation
  blocker?: { owner: string; reason: string }
}

function stop(message: string): never {
  throw new MadeWellError("invalid_state", message, "Check the selected revision and its last confirmed evidence.")
}
function changed(): never {
  throw new MadeWellError(
    "stale_revision",
    "Work, conditions or preparation changed.",
    "Read the current WorkUnit and preparation before continuing."
  )
}
const same = (a: string, b: string) =>
  a.normalize("NFKC").trim().toLowerCase() === b.normalize("NFKC").trim().toLowerCase()
const ref = ({ id, revision }: Ref) => ({ id, revision })

export function prepare(db: Reader, input: Parsed<"prepare">, catalog: Methods) {
  const packet = prepareDelivery(db, ref(input), recipeFor(catalog), input.assessments)
  const landing = catalog.phases.find(p => p.id === "landing")?.steps ?? []
  return { ...packet, digest: fingerprint([packet.digest, landing]), stream: deliveryId(input), landing }
}

function recipe(open: Opening) {
  const files = Object.fromEntries(open.method.map(m => [m.skill + "/SKILL.md", m.text]))
  return { steps: open.method.map(({ text, ...step }) => step), files }
}
function current(db: Reader, key: Ref) {
  const previous = db.get(key.id)
  if (previous.kind !== "delivery") return invalid("Expected a Delivery stream.")
  if (previous.revision !== key.revision) return changed()
  if (previous.data.state === "landed") return stop("This result already has a confirmed Landing.")
  const first = db.get(key.id, 1)
  if (first.kind !== "delivery" || !first.data.opening) return invalid("Missing Delivery basis.")
  const opening = first.data.opening
  const assessments = opening.prepared.needs.flatMap(n => (n.evidence ? [n.evidence] : []))
  const prepared = prepareDelivery(db, previous.data.unit, recipe(opening), assessments)
  if (prepared.digest !== opening.prepared.digest || prepared.gaps.length) return changed()
  const data = structuredClone(previous.data)
  delete data.opening
  data.previousHash = fingerprint(previous)
  return { previous, opening, data }
}

function start(db: Writer, by: string, input: Extract<Control, { action: "open" }>, catalog: Methods) {
  const { unit, conditions, verifier, criteria } = input
  const prepared = prepareDelivery(db, unit, recipeFor(catalog), input.assessments)
  const landingSteps = catalog.phases.find(p => p.id === "landing")?.steps ?? []
  if (fingerprint([prepared.digest, landingSteps]) !== input.prepared) return changed()
  if (prepared.gaps.length) return stop("Resolve the preparation gaps first.")
  const { terms } = prepared.selection
  if (!terms.owner || same(terms.owner, verifier)) return invalid("Name a verifier independent of the maker.")
  const id = deliveryId(unit)
  try {
    db.get(id)
    return stop("Work on this revision has already opened. Resume its existing stream.")
  } catch (e) {
    if (!(e instanceof MadeWellError && e.code === "not_found")) throw e
  }
  const method = phasePins(catalog, "delivery")
  const landing = catalog.phases.some(p => p.id === "landing") ? phasePins(catalog, "landing") : []
  const preparing = method.length > 2
  db.put("delivery", {
    v: 1,
    title: terms.title,
    unit,
    owner: terms.owner,
    verifier,
    conditions: sha(conditions),
    position: 0,
    phase: "delivery",
    state: preparing ? "preparing" : "awaiting_brief",
    next: preparing ? method[0]!.skill : "fix",
    opening: { prepared, method, landing, criteria },
    event: { action: "open", by, text: conditions, authority: "operator", evidence: [] }
  })
}

export function deliver(db: Writer, input: Parsed<"deliver">, catalog?: Methods) {
  const { event: e, by } = input
  if (e.action === "open") return start(db, by, e, catalog!)
  const { data, opening, previous } = current(db, e)
  if (e.action === "fix") {
    if (data.state !== "awaiting_brief" || data.blocker) return stop("Review the outstanding preparation first.")
    data.basis = reviewBasis(opening.prepared, {
      brief: fingerprint([data.previousHash, e.text]),
      conditions: data.conditions,
      verifier: data.verifier
    })
    data.state = "making"
    data.next = opening.method[data.position]!.skill
  } else if (e.action === "accept") {
    if (data.state !== "reviewed" || !data.candidate || data.blocker || same(by, data.candidate.maker))
      return stop("Acceptance requires an independent matched review and a separate authority.")
    if (data.candidate.digest !== e.result || data.conditions !== e.conditions) return changed()
    data.state = "accepted"
    data.accepted = previous.revision + 1
    data.next = opening.landing.length ? "authorize" : "accepted"
  } else {
    if (["authorized", "uncertain", "observed"].includes(data.state))
      return stop("Reconcile the outstanding destination effect before returning.")
    data.phase = "delivery"
    data.position = 0
    data.conditions = sha(e.conditions)
    data.state = opening.method.length > 2 ? "preparing" : "awaiting_brief"
    data.next = data.state === "preparing" ? opening.method[0]!.skill : "fix"
    delete data.candidate
    delete data.basis
    delete data.target
    delete data.observation
    delete data.accepted
    delete data.blocker
  }
  data.event = {
    action: e.action,
    authority: "operator",
    by,
    text: e.text,
    evidence: [],
    ...(e.action === "return" && { conditions: e.conditions })
  }
  db.put("delivery", data, previous)
}

function evidence(db: Writer, items: Parsed<"submit">["evidence"]): Evidence[] {
  return items.map(item => {
    if ("id" in item) {
      const saved = db.get(item.id, item.revision)
      if (saved.kind !== "artifact" || sha(saved.data.text) !== saved.data.sha256)
        return invalid("Missing or changed evidence.")
      return { ...ref(item), sha256: saved.data.sha256 }
    }
    const sha256 = sha(item.text)
    return { ...db.put("artifact", { ...item, kind: "notes", parents: [], sha256 }), sha256 }
  })
}
function matchBasis(data: Delivery, claim: { brief: string; conditions: string }) {
  if (!data.basis || data.basis.brief !== claim.brief || data.basis.conditions !== claim.conditions) return changed()
  return data.basis
}

// Submissions are attributable assertions. They can never fix a brief, accept
// the result, grant a destination effect, or mark work complete.
export function submit(db: Writer, input: Parsed<"submit">) {
  const { data, opening, previous } = current(db, input)
  const { by, text, event: e } = input
  const attachments = evidence(db, input.evidence)
  const makerPosition = Math.max(0, opening.method.length - 2)
  if (e.action === "blocked") {
    if (!["preparing", "making", "checking"].includes(data.state) || data.blocker)
      return stop("Only an open step can record a blocker.")
    data.blocker = { owner: by, reason: text }
    data.next = "return"
  } else if (data.blocker) return stop("The operator must review this blocker first.")
  else if (e.action === "step") {
    if (data.state !== "preparing" || data.next !== e.skill) return stop("This method is not the active step.")
    data.position++
    if (data.position === makerPosition) {
      data.state = "awaiting_brief"
      data.next = "fix"
    } else data.next = opening.method[data.position]!.skill
  } else if (e.action === "candidate") {
    if (data.state !== "making" || by !== data.owner || same(by, data.verifier))
      return stop("Expected the assigned maker and a fixed brief.")
    const basis = matchBasis(data, e)
    data.candidate = { basis, maker: by, digest: fingerprint({ basis, by, text, attachments }) }
    data.state = "checking"
    data.position = opening.method.length - 1
    data.next = opening.method[data.position]!.skill
  } else if (e.action === "review") {
    if (data.state !== "checking" || !data.candidate || !attachments.length)
      return stop("A candidate and independent evidence are required.")
    const basis = matchBasis(data, e)
    const verdict = compareReturn(basis, data.candidate, {
      basis,
      candidate: e.result,
      reviewer: by,
      verdict: e.verdict,
      evidence: attachments.map(a => a.sha256)
    })
    if (verdict.state === "matched") {
      data.state = "reviewed"
      data.next = "accept"
    } else if (verdict.state === "repair") {
      data.position = makerPosition
      data.state = "making"
      data.next = opening.method[makerPosition]!.skill
      delete data.candidate
    } else return stop(verdict.reason)
  } else {
    if (!data.target || !["authorized", "uncertain", "observed"].includes(data.state) || !attachments.length)
      return stop("Inspect the authorized destination and supply observation evidence.")
    if (data.target.destination !== e.destination || e.result !== data.candidate?.digest) return changed()
    data.observation = e
    data.state = e.outcome === "verified" ? "observed" : e.outcome === "uncertain" ? "uncertain" : "failed"
    data.next = data.state === "observed" ? "complete" : data.state === "failed" ? "return" : "inspect"
  }
  data.event = { action: e.action, authority: "submission", by, text, evidence: attachments, detail: e }
  db.put("delivery", data, previous)
}

export function land(db: Writer, input: Parsed<"land">, at: string) {
  const { data, opening, previous } = current(db, input)
  const { by, text, destination, event: e, result } = input
  if (!opening.landing.length || !data.accepted || !data.candidate || data.candidate.digest !== result)
    return stop("Landing requires a selected method and the exact accepted result.")
  if (e.action === "authorize") {
    if (data.state !== "accepted") return stop("Only an accepted result can be authorized once.")
    data.phase = "landing"
    data.target = { destination, recovery: e.recovery, revision: previous.revision + 1 }
    data.state = "authorized"
    data.next = "inspect"
  } else {
    if (
      data.state !== "observed" ||
      data.target?.destination !== destination ||
      data.observation?.outcome !== "verified"
    )
      return stop("A verified observation at this destination is required.")
    data.state = "landed"
    data.next = "complete"
  }
  data.event = { action: e.action, authority: "operator", by, text, evidence: [] }
  const delivery = db.put("delivery", data, previous)
  if (e.action === "complete") {
    const unit = db.get(data.unit.id)
    if (unit.kind !== "unit" || unit.revision !== data.unit.revision || unit.data.landed) return changed()
    db.put("unit", { ...unit.data, landed: { delivery, result, at } }, unit)
  }
}
