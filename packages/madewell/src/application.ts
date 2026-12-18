import { prepare, deliver, submit, land } from "./delivery/flow.ts"
import { capture, readExchange, requireRecorder } from "./exchange.ts"
import { inspect, type EvidenceScope } from "./inspect.ts"
import { archivePage, type ArchivePage } from "./archive-page.ts"
import { archive, checkArchiveAccess, type Archive } from "./archive.ts"
import { brief, inbox } from "./brief.ts"
import { applyAppend, applyControl, defaultGrant, enforceLegacyExploreGrant, enforceWriteGrant,
  ExploreGrantService, viewExplore, type AppendReply, type CapabilitiesReply, type ControlReply,
  type ExploreAppendInput, type ExploreControlInput, type ExploreGrant, type ExploreViewInput,
  type IndexReply, type InquiryState, type RecallReply } from "./explore.ts"
import { methods, type Methods } from "./methods.ts"
import { discoveryPhase, localGround, openReading, packet, pinMethod } from "./reading.ts"
import { amend, checkChoice, ruleOnDraft, saveDraft } from "./reconcile.ts"
import { Clock, Effect, Option } from "effect"
import { commands, type Command, type Entry, type Input, type Kind, type Material, type Mutation,
  type Parsed, type Phase, type Receipt, type Ref, type UnitState } from "./contract.ts"
import { failure, fingerprint, invalid, MadeWellError, sha, Store, type Batch, type Page, type Poll, type Reader,
  type Writer } from "./store.ts"

function read<K extends Kind>(db: Reader, id: string, kind: K, revision?: number): Entry<K> {
  const result = db.get(id)
  if (result.kind !== kind) return invalid("Expected a " + kind + " ID.")
  if (revision !== undefined && result.revision !== revision) {
    throw new MadeWellError("stale_revision", "This record changed.",
      "Read it again with mw get " + id + " and review the changes.", { id, current: result.revision })
  }
  return result as Entry<K>
}

function unique(ids: string[], message = "A record can occur only once in this change.") {
  if (new Set(ids).size !== ids.length) invalid(message)
}

function record(db: Writer, artifact: Material) {
  unique(artifact.parents)
  for (const id of artifact.parents) read(db, id, "artifact")
  return db.put("artifact", { ...artifact, sha256: sha(artifact.text) }).id
}

function currentUnits(db: Writer, units: Ref[]) {
  unique(units.map(u => u.id))
  return units.map(({ id, revision }) => read(db, id, "unit", revision))
}

function stateAfter(state: UnitState, action: Parsed<"select">["action"]): UnitState {
  if (action === "reopen" && state !== "staged") return "staged"
  if (state === "staged" || state === "deferred") {
    if (action === "promote") return "promoted"
    if (action === "dismiss") return "dismissed"
    if (action === "defer" && state === "staged") return "deferred"
  }
  throw new MadeWellError("invalid_state", "Cannot " + action + " a " + state + " unit.",
    "Read the current proposal. Reopen a closed choice before changing it.")
}

function updatePlan(db: Writer, input: Parsed<"agenda">) {
  const plan = read(db, input.id, "plan", input.revision)
  const { change } = input
  const data = structuredClone(plan.data)
  if (change.op === "phase") data.phases.push({ title: change.title, steps: [] })
  else {
    const phase = data.phases[change.phase - 1]
    if (!phase) return invalid("This agenda has no such phase.")
    if (change.op === "step") phase.steps.push({ text: change.text, done: false })
    else {
      const step = phase.steps[change.step - 1]
      if (!step) return invalid("This phase has no such step.")
      step.done = change.done
    }
  }
  db.put("plan", data, plan)
}

export function renderPlan(phases: Phase[]) {
  const box = (done: boolean) => done ? "[X]" : "[ ]"
  const label = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, " ")
  return phases.flatMap(({ title, steps }, i) => [
    box(steps.length > 0 && steps.every(s => s.done)) + " " + (i + 1) + " " + label(title),
    ...steps.map((s, j) => box(s.done) + "   " + (i + 1) + "." + (j + 1) + " " + label(s.text))
  ]).join("\n")
}

const handlers: { [K in Mutation]: (db: Writer, input: Parsed<K>, at: string, catalog?: Methods, grant?: ExploreGrant, now?: number) => void } = {
  deliver(db, input, _at, catalog) { deliver(db, input, catalog) },
  submit(db, input) { submit(db, input) },
  land(db, input, at) { land(db, input, at) },
  capture(db, input, _at, catalog, grant, now) {
    capture(db, input, catalog, grant!, now!)
  },
  explore(db, input) {
    for (const artifact of input.artifacts) record(db, artifact)
  },
  explore_control(db, input, _at, catalog, grant, now) {
    applyControl(db, input, catalog!, grant!, now!)
  },
  explore_append(db, input, _at, _catalog, grant, now) {
    applyAppend(db, input, grant!, now!)
  },
  discovery(db, input, at, catalog) {
    const { appendTo, participation, operator, mode } = input
    const prior = appendTo && openReading(db, appendTo.id, appendTo.revision)
    if (prior) {
      if (prior.data.v3.mode !== "live" || prior.data.review) {
        invalid("Append only while collecting a live reading.", "Use the operator pass for a saved review or start a separate comparison.")
      }
      if (mode !== "live" || participation || (operator !== "Project operator" && operator !== prior.data.v3.operator)) {
        invalid("An additional contribution retains the original participation, operator and mode.")
      }
    }
    if (!input.sources.length && !(prior && input.context.length)) invalid("Supply material for this reading.")
    if (participation?.people) {
      unique(participation.people.map(p => p.name), "Give each person a distinct name or label.")
      for (const p of participation.people) unique(p.roles, "List each role once per person.")
    }
    const exchanges: Ref[] = []
    const added = input.sources.flatMap(s => {
      if (typeof s === "string") return [read(db, s, "artifact").id]
      if (!("exchange" in s)) return [record(db, s)]
      const { turns } = readExchange(db, s.exchange)
      if (!turns.length) return invalid("The selected exchange has no recorded turns.")
      exchanges.push(s.exchange)
      return turns.map(t => t.artifact.id)
    })
    const sources = [...(prior?.data.sources ?? []), ...added]
    unique(sources)
    const earlier = prior?.data.context ?? []
    const context = [...earlier, ...input.context.map(c => ({ ...c, at }))]
    // The receipt time of an imported artifact is different from the time it
    // entered this reading. Keep batches in revision order without copying text.
    const previous = prior?.data.v3.intake ?? (prior?.revision === 1 ? [{
      revision: 1, at: prior.at, sources: prior.data.sources, context: earlier.map((_, i) => i + 1)
    }] : [])
    const intake = [...previous, {
      revision: (prior?.revision ?? 0) + 1, at, sources: added, ...(exchanges.length && { exchanges }), context: input.context.map((_, i) => earlier.length + i + 1)
    }]
    const v3 = prior?.data.v3 ?? {
      mode, operator, participation, steps: pinMethod(catalog), rulings: [], stages: {}, revised: {}
    }
    db.put("discovery", { sources, context, v3: { ...v3, intake } }, prior)
  },
  review: saveDraft,
  amend,
  rule: ruleOnDraft,
  revise(db, input, at) {
    const prior = read(db, input.id, "unit", input.revision)
    if (prior.data.state === "dismissed" || prior.data.state === "promoted") {
      throw new MadeWellError("invalid_state", "This choice is closed.", "Reopen the unit before revising its scope.")
    }
    const notes = [...prior.data.notes, { by: input.by, at, note: input.note }]
    const next = { ...prior.data, ...input.changes, notes }
    if (next.row && (next.kind === "observe" || next.kind === "decide") && !next.role) {
      invalid("An observation needs a role. A decision needs an authority.")
    }
    db.put("unit", next, prior)
  },
  select(db, { action, by, reason, units }, at) {
    for (const prior of currentUnits(db, units)) {
      const state = stateAfter(prior.data.state, action)
      if (state === "promoted" && prior.data.row) checkChoice(db, prior.data.discovery, prior.data.row)
      const notes = [...prior.data.notes, { by, at, note: reason }]
      db.put("unit", { ...prior.data, ...(action === "reopen" && { landed: undefined }), state, notes }, prior)
    }
  },
  decide(db, { by, title, decision, why, units, supersedes }) {
    const affected = currentUnits(db, units)
    const former = supersedes ? read(db, supersedes, "decision") : undefined
    if (former?.data.supersededBy) {
      throw new MadeWellError("invalid_state", "This decision was already superseded.", "Read its successor before ruling again.")
    }
    const current = db.put("decision", { by, title, decision, why, units, supersedes })
    if (former) db.put("decision", { ...former.data, supersededBy: current.id }, former)
    for (const u of affected) db.put("unit", { ...u.data, decisions: [...u.data.decisions, current.id] }, u)
  },
  plan(db, { title, budgetMinutes, phases }) {
    db.put("plan", { title, budgetMinutes, phases })
  },
  agenda: updatePlan
}

type Reply<K extends Command> = K extends "archive_page" ? ArchivePage : K extends "prepare" ? ReturnType<typeof prepare> : K extends "archive" ? Archive : K extends "get" ? Entry : K extends "list" ? Page :
  K extends "read" ? ReturnType<typeof packet> : K extends "brief" ? ReturnType<typeof brief> :
  K extends "inbox" ? ReturnType<typeof inbox> : K extends "ground" ? ReturnType<typeof localGround> & { project?: Awaited<ReturnType<typeof inspect>> } :
  K extends "explore_view" ? CapabilitiesReply | IndexReply | RecallReply :
  K extends "explore_control" ? ControlReply :
  K extends "explore_append" ? AppendReply :
  K extends "discovery" | "review" | "rule" | "amend" ? Receipt & { next: string } : Receipt

function validate<K extends Command>(name: K, value: unknown): Parsed<K> {
  if (!Object.hasOwn(commands, name)) return invalid("Unknown command.")
  const parsed = commands[name].safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    const path = issue.path.join(".") || "input"
    throw new MadeWellError("invalid_input", path + " — " + issue.message, "Use mw help " + name + " to see the input schema.", { path })
  }
  return parsed.data as Parsed<K>
}

function apply<K extends Mutation>(name: K, db: Writer, data: Parsed<K>, at: string, catalog?: Methods, grant?: ExploreGrant, now?: number) {
  handlers[name](db, data, at, catalog, grant, now)
}

const perform = Effect.fn("MadeWell.command")(function* (name: Command, value: unknown, catalog?: Methods, scope?: EvidenceScope) {
  const db = yield* Store
  const parsed = yield* Effect.try({ try: () => validate(name, value), catch: e => e as MadeWellError })
  const grantOption = yield* Effect.serviceOption(ExploreGrantService)
  const grant = Option.getOrElse(grantOption, () => defaultGrant())
  const now = yield* Clock.currentTimeMillis
  if (name === "archive" || name === "archive_page") {
    yield* Effect.try({ try: () => checkArchiveAccess(grant, now), catch: e => e as MadeWellError })
  }
  // Enforce grant scope before checking any cached retry receipt.
  if (name === "capture") {
    yield* Effect.try({ try: () => requireRecorder(grant, now), catch: e => e as MadeWellError })
  } else if (name === "explore") {
    yield* Effect.try({ try: () => enforceLegacyExploreGrant(grant, now), catch: e => e as MadeWellError })
  } else if (name === "explore_control") {
    const ctrl = parsed as ExploreControlInput
    yield* Effect.try({
      try: () => enforceWriteGrant(
        grant,
        now,
        ctrl.action === "open" ? ctrl.mode : undefined,
        ctrl.action === "open" ? undefined : ctrl.inquiryId
      ),
      catch: e => e as MadeWellError
    })
  } else if (name === "explore_append") {
    const app = parsed as ExploreAppendInput
    yield* Effect.try({ try: () => enforceWriteGrant(grant, now, undefined, app.inquiryId), catch: e => e as MadeWellError })
  }
  const opening = name === "discovery" && !(parsed as Parsed<"discovery">).appendTo
  const boundary = name === "capture" && "phase" in (parsed as Parsed<"capture">).event
  const preparing = name === "prepare" || (name === "deliver" && (parsed as Parsed<"deliver">).event.action === "open")
  const needsCatalog = opening || boundary || preparing || name === "explore_control" || name === "explore_view"
  if ("dispatch" in db) {
    const result = yield* db.dispatch({
      name,
      value: parsed,
      catalog: needsCatalog ? catalog : undefined,
      grant: Option.isSome(grantOption) ? grant : undefined
    })
    if (name !== "ground" || !scope) return result
    const project = yield* Effect.tryPromise({ try: () => inspect(scope, (parsed as Parsed<"ground">).terms), catch: failure })
    return { ...result, project }
  }
  if (name === "prepare") {
    const available = catalog ?? (yield* Effect.try({ try: () => methods(), catch: failure }))
    return yield* db.read(r => prepare(r, parsed as Parsed<"prepare">, available))
  }
  if (name === "archive_page") return yield* db.read(r => archivePage(r, parsed as Parsed<"archive_page">))
  if (name === "archive") return yield* db.read(r => archive(r, parsed as Parsed<"archive">))
  if (name === "list") return yield* db.read(r => r.list(parsed as Parsed<"list">))
  if (name === "get") {
    const { id, revision } = parsed as Parsed<"get">
    return yield* db.read(r => r.get(id, revision))
  }
  if (name === "read") return yield* db.read(r => packet(r, (parsed as Parsed<"read">).id))
  if (name === "inbox") return yield* db.read(inbox)
  if (name === "ground") {
    const { id, terms } = parsed as Parsed<"ground">
    const local = yield* db.read(r => localGround(r, id, terms))
    if (!scope) return local
    const project = yield* Effect.tryPromise({ try: () => inspect(scope, terms), catch: failure })
    return { ...local, project }
  }
  if (name === "brief") {
    const { id, full } = parsed as Parsed<"brief">
    return yield* db.read(r => brief(r, id, full))
  }
  if (name === "explore_view") {
    const resolved = catalog ?? (yield* Effect.try({ try: () => methods(), catch: failure }))
    return yield* db.read(r => viewExplore(r, parsed as ExploreViewInput, resolved, grant, now))
  }
  const change = parsed as Parsed<Mutation>
  const at = new Date(now).toISOString()
  // A default CLI request and a retry via MCP must identify the same method.
  const resolved = (opening || boundary || preparing || name === "explore_control")
    ? catalog ?? (yield* Effect.try({ try: () => methods(), catch: failure }))
    : undefined
  const selected = name === "discovery" && resolved ? discoveryPhase(resolved) : undefined
  const isExploreV1 = name === "explore_control" || name === "explore_append"
  const owner = (isExploreV1 || name === "explore" || name === "capture") && grant.operator
    ? [grant.operator, grant.caller, grant.audience, grant.branch, grant.writeModes] : null
  const digest = fingerprint(
    owner ? [name, owner, change]
      : isExploreV1 ? [name, grant.audience, change]
      : selected ? [name, change, selected]
      : [name, change]
  )
  const receiptKey = owner ? fingerprint([name, owner, change.requestId])
    : isExploreV1 && grant.audience !== "project" ? grant.audience + "\0" + change.requestId : change.requestId
  const receipt = yield* db.change(name, receiptKey, digest, at, writer => {
    const committing = owner ? Date.now() : now
    if (owner) enforceWriteGrant(grant, committing)
    apply(name, writer, change, at, resolved, grant, committing)
  })
  if (name === "explore_control") {
    const ctrl = change as ExploreControlInput
    const inq = receipt.changes.find(c => c.kind === "inquiry")!
    const state: InquiryState = ctrl.action === "open" || ctrl.action === "resume" ? "active"
      : ctrl.action === "pause" ? "paused" : "closed"
    const reply: ControlReply = { v: 1, requestId: ctrl.requestId, inquiryId: inq.id, revision: inq.revision, state }
    return reply
  }
  if (name === "explore_append") {
    const app = change as ExploreAppendInput
    const inq = receipt.changes.find(c => c.kind === "inquiry")!
    const tr = receipt.changes.find(c => c.kind === "trace")!
    const art = receipt.changes.find(c => c.kind === "artifact")
    const artifact: Ref = art ? { id: art.id, revision: art.revision } : ("artifact" in app.source ? app.source.artifact : { id: "", revision: 1 })
    const reply: AppendReply = { v: 1, requestId: app.requestId, inquiryId: inq.id, revision: inq.revision, traceId: tr.id, artifact }
    return reply
  }
  if (name === "discovery" || name === "review" || name === "rule" || name === "amend") {
    const id = receipt.changes.find(c => c.kind === "discovery")!.id
    return { ...receipt, next: "mw " + (name === "discovery" ? "read " : "brief ") + id }
  }
  return owner ? { ...receipt, requestId: change.requestId } : receipt
})

export function run<K extends Command>(name: K, value: Input<K>, catalog?: Methods, scope?: EvidenceScope): Effect.Effect<Reply<K>, MadeWellError, Store> {
  return perform(name, value, catalog, scope) as Effect.Effect<Reply<K>, MadeWellError, Store>
}

export const poll = Effect.fn("MadeWell.poll")(function* (input: Poll) {
  const db = yield* Store
  if ("dispatch" in db) return (yield* db.dispatch({ name: "poll", value: input })) as Batch
  const now = yield* Clock.currentTimeMillis
  return yield* db.read(r => r.poll(input, now))
})
