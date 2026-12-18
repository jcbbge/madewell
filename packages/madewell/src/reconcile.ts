import type { Parsed } from "./contract.ts"
import { disposition, latest, openQuestion } from "./participation.ts"
import { cite, openReading, originals, priorIndex, type Session } from "./reading.ts"
import { fingerprint, invalid, MadeWellError, sha, type Reader, type Writer } from "./store.ts"
import type { Analysis, Draft, Finding, Lens, Match } from "./v3.ts"

export function findings(analysis: Analysis) {
  const byKey = new Map<string, { lens: Lens, item: Finding }>()
  for (const [name, entries] of Object.entries(analysis.lenses)) {
    for (const item of entries) {
      if (byKey.has(item.key)) invalid("Repeated finding " + item.key + ".")
      byKey.set(item.key, { lens: name as Lens, item })
    }
  }
  return byKey
}

function distinct<K extends string | number>(keys: K[]) {
  if (new Set(keys).size !== keys.length) invalid("Use each key only once.")
  return new Set(keys)
}

function address(db: Reader, run: Session, draft: Analysis, items: ReturnType<typeof findings>) {
  const files = originals(db, run)
  const classified = distinct(draft.sources.map(s => s.source))
  const spans = new Map<string, [number, number][]>()
  for (const { item } of items.values()) {
    for (const n of distinct(item.context ?? [])) {
      if (!run.data.context[n - 1]) invalid("A finding cites unknown supplemental context.")
    }
    for (const ref of item.evidence) {
      const list = spans.get(ref.source) ?? []
      list.push(cite(ref, files))
      spans.set(ref.source, list)
    }
  }
  if (classified.size !== files.size) invalid("Classify each supplied source once.")
  for (const { source, topics } of draft.sources) {
    const data = files.get(source)
    if (!data) return invalid("The classification refers to another source.")
    const bytes = Buffer.from(data.text)
    let start = 0
    for (const topic of topics) {
      const end = topic.through ?? bytes.length
      if (end <= start || end > bytes.length || ((bytes[end] ?? 0) & 0xc0) === 0x80) {
        invalid("Topic ends must increase at UTF-8 boundaries.")
      }
      if (!spans.get(source)?.some(([a, b]) => a < end && b > start)) {
        invalid("No finding accounts for topic " + topic.name + ".", "Give it a sourced disposition, including context or withdrawal.")
      }
      topic.through = end
      start = end
    }
    if (start !== bytes.length) invalid("The topic map leaves source material unaddressed.")
  }
  const synthesis = draft.synthesis
  if (files.size > 1 && !synthesis) invalid("Compare the sources, including disagreements or missing overlap.")
  if (synthesis) {
    const seen = new Set<string>()
    for (const ref of synthesis.evidence) {
      cite(ref, files)
      seen.add(ref.source)
    }
    if (seen.size !== files.size) invalid("Synthesis must address each paired source.")
  }
  if (Array.from(files.values()).some(f => f.kind === "spec") && !synthesis?.compression) {
    invalid("Account for what the specification retained, omitted or added.")
  }
  for (const action of draft.actions) for (const ref of action.evidence) cite(ref, files)
  for (const question of draft.questions) for (const ref of question.answer?.evidence ?? []) cite(ref, files)
}

type Row = Analysis["delta"][number]
function checkEvidence(db: Reader, row: Row, matches: Match[]) {
  const ground = row.ground
  if (!ground) return invalid("Missing Ground for " + row.key + ".")
  let established = false
  for (const check of ground.checks) {
    if (check.kind === "local") {
      const ref = db.get(check.id)
      if (ref.revision !== check.revision) invalid("The cited local work or decision has changed.")
    }
    if (check.kind !== "unavailable" && check.kind !== "absent") established = true
  }
  if ((row.verdict === "cite" || row.verdict === "restate") && !established) {
    invalid("An existing capability needs positive evidence.")
  }
  if ((row.verdict === "propose" || row.verdict === "restate") && !ground.gap) {
    invalid("Explain what the current evidence leaves unsolved.")
  }
  if (row.proposal?.kind === "change" && ground.checks.every(c => c.kind === "unavailable")) {
    invalid("Missing access cannot establish a change. Record the unknown or propose an observation.")
  }
  if (row.proposal && matches.some(m => m.state !== "dismissed" && m.title.trim().toLowerCase() === row.proposal!.title.trim().toLowerCase())) {
    invalid("A matching proposal already exists. Cite its ID or narrow the new scope.")
  }
}

function reconcile(db: Reader, run: Session, draft: Analysis, amendment?: Set<string>): Draft {
  const items = findings(draft)
  const blind = run.data.v3.mode === "blind"
  const search = blind ? undefined : priorIndex(db)
  const prior: Draft["prior"] = Object.create(null)
  if (/[\r\n]/u.test(draft.oneThing)) invalid("Keep the One Thing on one line.")
  const routes = distinct(draft.delta.map(row => row.key))
  distinct(draft.delta.flatMap(r => r.proposal ? [r.proposal.title.normalize("NFKC").toLowerCase()] : []))
  distinct(draft.delta.flatMap(row => row.findings))
  const assigned = new Set<string>()
  address(db, run, draft, items)
  for (const row of draft.delta) {
    const { verdict, proposal, ground, key } = row
    let humanOnly = true, withdrawn = true
    for (const id of row.findings) {
      const hit = items.get(id)
      if (!hit) return invalid("Unknown finding " + id + ".")
      if ((hit.lens === "meta") !== (verdict === "meta")) invalid("Method findings belong only in the Meta inbox.")
      if (!["subtext", "interaction", "meta"].includes(hit.lens)) humanOnly = false
      if (!["withdrawal", "example"].includes(hit.item.authority)) withdrawn = false
      assigned.add(id)
    }
    if (proposal && withdrawn) invalid("A withdrawal or an example alone cannot become a proposal.")
    if (proposal && humanOnly) invalid("A stance alone cannot authorize a proposal. Link its product or process finding.")
    if ((verdict === "propose" || verdict === "restate") !== Boolean(proposal)) {
      invalid("Only Propose and Restate carry a proposal. Check " + key + ".")
    }
    if ((proposal?.kind === "observe" || proposal?.kind === "decide") && !proposal.role) {
      invalid("Name the observer's role or the decision authority.")
    }
    if (verdict === "question" && !draft.questions.some(q => q.rows.includes(key))) invalid("Name the question and its owner.")
    if (blind) {
      if (ground || proposal || verdict === "cite") invalid("A blind reading skips Ground and cannot claim existing work or create proposals.")
    } else if (ground || !humanOnly || verdict === "cite") {
      const aliases = [...(ground?.terms ?? []), ...(proposal ? [proposal.title] : [])]
      if (amendment && !amendment.has(key)) {
        prior[key] = run.data.review!.prior[key]!
      } else {
        const matches = search!(aliases)
        checkEvidence(db, row, matches)
        prior[key] = matches
      }
    }
  }
  for (const key of items.keys()) if (!assigned.has(key)) invalid("No route for finding " + key + ".")
  distinct(draft.questions.map(q => q.key))
  for (const item of [...draft.questions, ...draft.actions]) {
    for (const row of distinct(item.rows)) if (!routes.has(row)) invalid("Unknown route " + row + ".")
  }
  checkEdges(draft)
  return { ...draft, prior }
}

function checkEdges(draft: Analysis) {
  const proposals = new Set(draft.delta.filter(row => row.proposal).map(row => row.key))
  const downstream = new Map<string, string[]>()
  distinct(draft.edges.map(e => e.from + "/" + e.to))
  for (const { from, to, needed, artifact } of draft.edges) {
    if (from === to || !proposals.has(from) || !proposals.has(to)) invalid("Edges need distinct proposals.")
    if (!needed) continue
    if (!artifact) invalid("Name the artifact a real dependency supplies.")
    downstream.set(from, [...(downstream.get(from) ?? []), to])
  }
  const active = new Set<string>(), seen = new Set<string>()
  function walk(key: string) {
    if (active.has(key)) invalid("Required dependencies form a cycle.")
    if (seen.has(key)) return
    active.add(key)
    for (const child of downstream.get(key) ?? []) walk(child)
    active.delete(key)
    seen.add(key)
  }
  for (const key of proposals) walk(key)
}

// The structured draft is always durable. Store a supplied visible response
// once as a separate artifact, linked to the exact draft revision. Its words
// never become evidence for that same draft.
function recordOutput(db: Writer, run: Session, reply: Parsed<"review">["reply"]) {
  const revision = run.revision + 1
  const outputs = run.data.v3.outputs ?? []
  const artifact = reply && db.put("artifact", {
    name: "Discovery reply · " + run.id + "@" + revision, kind: "chat", medium: "visible reply",
    text: reply.text, by: reply.by, sha256: sha(reply.text), parents: []
  })
  run.data.v3.outputs = [...outputs, { revision, ...(artifact && { reply: artifact.id }) }]
}

export function saveDraft(db: Writer, input: Parsed<"review">) {
  const { id, requestId: _, revision, reply, ...analysis } = input
  const run = openReading(db, id, revision)
  if (run.data.review) throw new MadeWellError("invalid_state", "A draft is already on file.",
    "Inspect the brief. Use amend for a corrected row or start another reading with the same artifacts.")
  const review = reconcile(db, run, analysis)
  recordOutput(db, run, reply)
  db.put("discovery", { ...run.data, review }, run)
}

// One correction can invalidate a cause, its interpretation and several routes.
// Only the operator names mutable rows. All edits share one validation and revision.
export function amend(db: Writer, input: Parsed<"amend">) {
  const { id, revision, row, related = [] } = input
  const run = openReading(db, id, revision)
  const { review: previous, v3 } = run.data
  if (!previous) return invalid("Amend only an operator-corrected row.")
  const rows = [row, ...related]
  const keys = distinct(rows.map(r => r.key))
  const allowed = new Set<string>()
  const { prior: _, ...draft } = structuredClone(previous)
  for (const replacement of rows) {
    const i = draft.delta.findIndex(r => r.key === replacement.key)
    if (i < 0 || disposition(run, replacement.key) !== "correct") invalid("Amend only an operator-corrected row.")
    if (fingerprint(replacement.findings) !== fingerprint(draft.delta[i]!.findings)) {
      invalid("Keep the original finding IDs and their route.")
    }
    replacement.findings.forEach(key => allowed.add(key))
    draft.delta[i] = replacement
  }
  for (const [name, changes] of Object.entries(input.lenses ?? {})) {
    const entries: Finding[] = draft.lenses[name as Lens]
    distinct(changes.map(x => x.key))
    for (const replacement of changes) {
      const i = entries.findIndex(old => old.key === replacement.key)
      if (i < 0 || !allowed.has(replacement.key)) invalid("Amend findings only within their original lens and corrected row.")
      entries[i] = replacement
    }
  }
  if (input.actions) {
    const inside = (a: Analysis["actions"][number]) => a.rows.every(k => keys.has(k))
    if (!input.actions.every(inside)) invalid("A changed commitment must belong only to corrected rows.")
    draft.actions = [...draft.actions.filter(a => !inside(a)), ...input.actions]
  }
  if (input.edges) {
    const inside = (e: Analysis["edges"][number]) => keys.has(e.from) && keys.has(e.to)
    if (!input.edges.every(inside)) invalid("A changed dependency needs both rows explicitly corrected.")
    draft.edges = [...draft.edges.filter(e => !inside(e)), ...input.edges]
  }
  if (input.synthesis) draft.synthesis = input.synthesis
  if (input.oneThing) draft.oneThing = input.oneThing
  const review = reconcile(db, run, draft, keys)
  const before = findings(previous), after = findings(review)
  // Compare normalized citations and unordered commitments and dependencies.
  // Moving an unchanged action past a shared one cannot resolve a correction.
  for (const r of rows) {
    const state = (d: Analysis, index: ReturnType<typeof findings>) => fingerprint({
      row: d.delta.find(x => x.key === r.key),
      findings: r.findings.map(k => index.get(k)),
      actions: d.actions.filter(a => a.rows.includes(r.key)).map(a => fingerprint({ ...a, rows: [...a.rows].sort() })).sort(),
      edges: d.edges.filter(e => e.from === r.key || e.to === r.key).map(fingerprint).sort()
    })
    if (state(previous, before) === state(review, after)) invalid("Change the reading of the cited findings for " + r.key + ".")
    v3.revised[r.key] = revision + 1
  }
  recordOutput(db, run, input.reply)
  db.put("discovery", { ...run.data, review }, run)
}

export function ruleOnDraft(db: Writer, input: Parsed<"rule">, at: string) {
  const { id, revision, action, keys, by, words } = input
  const run = openReading(db, id, revision)
  const { review, v3 } = run.data
  if (!review || v3.mode === "blind") return invalid("Only a live, reviewed draft can receive operator rulings.")
  const selected = distinct(keys)
  if (input.answers) {
    if (action !== "correct") invalid("Use answers only with a correction.")
    for (const key of distinct(input.answers)) {
      const q = review.questions.find(q => q.key === key)
      if (!q || !openQuestion(run.data, q) || !q.rows.every(row => selected.has(row))) {
        invalid("Choose an open question confined to the corrected rows. For a broader answer use the answer action.")
      }
    }
  }
  if (input.source) {
    if (action !== "answer") invalid("A later artifact can be cited on an answer.")
    const artifact = db.get(input.source.source)
    if (artifact.kind !== "artifact") return invalid("Expected a source artifact.")
    cite(input.source, new Map([[artifact.id, artifact.data]]))
  }
  const index = action === "confirm" ? priorIndex(db) : undefined
  for (const key of selected) {
    if (action === "answer") {
      const q = review.questions.find(q => q.key === key)
      if (!q || !openQuestion(run.data, q)) invalid("Choose an open question.")
      continue
    }
    const row = review.delta.find(r => r.key === key)
    if (!row) return invalid("Unknown route " + key + ".")
    const state = disposition(run, key)
    if (state === "withdraw" || state === "resolve" || state === "confirm") {
      invalid("This route is settled.", "Amend the staged unit or open a new reading with the same material.")
    }
    if (action === "resolve" && row.verdict !== "meta") invalid("Only a method finding can be resolved in the inbox.")
    if (action === "confirm" && row.verdict === "meta") invalid("Use resolve to record the method fix.")
    if (action === "confirm" && state === "correct") invalid("Reconcile the operator correction before confirmation.")
    if (action === "withdraw" && review.edges.some(e => e.needed && e.from === key && v3.stages[e.to])) {
      invalid("A staged outcome still needs this producer.")
    }
    if (action === "confirm" && row.ground) {
      const matches = index!([...row.ground.terms, ...(row.proposal ? [row.proposal.title] : [])])
      checkEvidence(db, row, matches)
      const sameReading = new Set(Object.values(v3.stages))
      if (fingerprint(matches.filter(m => !sameReading.has(m.id))) !==
          fingerprint(review.prior[key]!.filter(m => !sameReading.has(m.id)))) {
        invalid("Related work or decisions changed after Ground.", "Recheck these matches and correct the affected row before confirming.")
      }
    }
  }
  if (action === "confirm") {
    const pending = review.delta.filter(row => selected.has(row.key) && row.proposal)
    while (pending.length) {
      // A batch can name consumers first. Mint each producer only once.
      const i = pending.findIndex(row => review.edges.filter(e => e.needed && e.to === row.key).every(e => v3.stages[e.from]))
      if (i < 0) invalid("A required producer has not been confirmed.", "Review it first or include it in the same confirmation.")
      const row = pending.splice(i, 1)[0]!
      const proposal = row.proposal!
      const waitsOn = review.edges.filter(e => e.needed && e.to === row.key).map(e => v3.stages[e.from]!)
      const made = db.put("unit", { ...proposal, discovery: id, discoveryRevision: revision + 1, finding: review.delta.indexOf(row) + 1, row: row.key,
        state: "staged", priority: proposal.priority ?? "normal", waitsOn, notes: [], decisions: [] })
      v3.stages[row.key] = made.id
    }
  }
  v3.rulings.push({ at, action, keys, by, words, source: input.source, role: input.role, answers: input.answers, revision: revision + 1 })
  db.put("discovery", run.data, run)
}

export function checkChoice(db: Reader, id: string, key: string) {
  const run = openReading(db, id)
  const { review, v3 } = run.data
  if (!review || disposition(run, key) !== "confirm") invalid("The selected proposal needs operator review.")
  if (review?.questions.some(q => q.blocking && q.rows.includes(key) && !q.answer && !latest(v3.rulings, q.key, true))) {
    invalid("A blocking question is still open.", "Read the brief and record its answer before promoting.")
  }
}
