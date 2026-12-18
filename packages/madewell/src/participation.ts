import type { Session } from "./reading.ts"
import type { Analysis, Participation, Ruling } from "./v3.ts"

export function latest(rulings: Ruling[], key: string, question = false) {
  return rulings.findLast(r =>
    question
      ? (r.action === "answer" ? r.keys : r.answers)?.includes(key)
      : r.action !== "answer" && r.keys.includes(key)
  )
}

export function disposition(run: Session, key: string) {
  const v3 = run.data.v3
  const rule = latest(v3.rulings, key)
  if (!rule) return "pending"
  if (rule.action === "correct" && (v3.revised[key] ?? 0) > rule.revision) return "revised"
  return rule.action
}

export function participants(run: Session): Participation {
  return run.data.v3.participation ?? { as: "analyst", people: [] }
}

// Downstream scope is a prompt to inspect, never a claim that the operator
// corrected these other rows. No inferred link can reopen settled work.
function affected(review: Analysis, keys: string[]) {
  const reached = new Set(keys)
  const queue = [...keys]
  for (const key of queue) {
    const add = (k: string) => {
      if (reached.has(k)) return
      reached.add(k)
      queue.push(k)
    }
    for (const edge of review.edges) if (edge.needed && edge.from === key) add(edge.to)
    for (const item of [...review.actions, ...review.questions]) {
      if (item.rows.includes(key)) item.rows.forEach(add)
    }
  }
  return queue.slice(keys.length)
}

export function openQuestion(data: Session["data"], q: Analysis["questions"][number]) {
  const { rulings } = data.v3
  return (
    !q.answer &&
    !latest(rulings, q.key, true) &&
    q.rows.some(key => {
      const action = latest(rulings, key)?.action
      return (
        action !== "withdraw" &&
        action !== "resolve" &&
        data.review?.delta.some(row => row.key === key && row.verdict !== "withdraw")
      )
    })
  )
}

// The analyst chooses whether a question is worth asking and orders it.
// The server selects only the first unresolved one and never contacts anybody.
export function followUp(run: Session) {
  const { v3, review } = run.data
  if (!review) return
  const keys = review.delta.filter(row => disposition(run, row.key) === "correct").map(row => row.key)
  if (keys.length)
    return {
      kind: "reconcile" as const,
      rows: keys,
      inspect: affected(review, keys).map(key => ({ key, state: disposition(run, key) }))
    }
  const q = review.questions.find(item => item.purpose === "context" && openQuestion(run.data, item))
  if (!q) return
  const kind =
    v3.mode === "blind"
      ? ("compare" as const)
      : participants(run).as === "scribe"
        ? ("hold" as const)
        : ("ask" as const)
  return {
    kind,
    key: q.key,
    owner: q.owner,
    role: q.role,
    question: q.question,
    rows: q.rows,
    unblocks: q.unblocks,
    observation: q.observation
  }
}
