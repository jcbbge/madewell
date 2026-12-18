import type { FindCandidate } from "./pi.ts"

/** Light index over observed language. A turn is always kept, even when it
 * has no marker. The link to a prior thought is a proposal, never a ruling. */
export function recordedFind(
  turnRef: string, by: "operator" | "guide", text: string, previous?: string
): FindCandidate | undefined {
  const line = text.trim()
  const operator = by === "operator"
  const links = (rel: "follows" | "corrects" | "qualifies" | "relates") =>
    previous ? [{ rel, to: previous }] : []
  const base = { turnRef, topics: [] as string[] }
  if (!previous && operator) return {
    ...base, name: "Opening thought", label: "intent", progress: "The operator opened this line of inquiry."
  }
  if (operator && /^(?:no[,.! ]|actually[,: ]|i (?:meant|mean)\b|correction\b|that['’]s not\b|let me rephrase\b)/iu.test(line))
    return { ...base, label: "correction", name: "A correction", links: links("corrects"),
      progress: "The operator revisited the previous interpretation." }
  if (operator && /^(?:for context|context|the reason|what happened|when i|because)\b/iu.test(line))
    return { ...base, label: "boundary", name: "Operator context", links: links("qualifies"),
      context: line.split(/\r?\n/u)[0], progress: "The operator added context." }
  if (/\b(?:like a[n]? |imagine |analogy|reminds me of|metaphor)\b/iu.test(line))
    return { ...base, label: "analogy", name: "A comparison", links: links("relates"),
      progress: "A comparison introduced another perspective." }
  if (/^(?:what if|suppose |one possibility|another way|maybe |perhaps |we could |it might )/iu.test(line))
    return { ...base, label: "idea", name: operator ? "A possibility" : "Guide hypothesis",
      links: links("relates"), progress: "A possibility is open for exploration." }
  if (/[?？]$/u.test(line))
    return { ...base, label: "question", name: operator ? "Operator question" : "Guide question",
      links: links("follows"), progress: "A question remains open." }
  if (!operator && /^(?:i (?:notice|wonder|think|see)|my (?:reading|observation)|it sounds like|the distinction|observation[: ])/iu.test(line))
    return { ...base, label: "observation", name: "Guide observation", links: links("relates"),
      observation: line.split(/\r?\n/u)[0], progress: "The guide offered an interpretation." }
  return undefined
}
