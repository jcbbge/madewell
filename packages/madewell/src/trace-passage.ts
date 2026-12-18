import type { Ref } from "./contract.ts"
import { exploreAppendSchema, verifySpan, type ExploreAppendInput } from "./explore.ts"
import type { FindCandidate } from "./pi.ts"
import { invalid, sha } from "./store.ts"

/** Build a trace of a passage in a recorded turn. The caller supplies the recording and its provenance. */
export function tracePassage(input: {
  inquiryId: string
  expectedRevision: number
  requestId: string
  artifact: Ref
  by: "operator" | "guide"
  text: string
  turnRef: string
  find: FindCandidate
}): ExploreAppendInput {
  const { inquiryId, expectedRevision, requestId, artifact, by, text, turnRef, find } = input
  if (find.turnRef !== turnRef) {
    return invalid("The find does not identify the recorded turn.", "Choose a find from this turn.")
  }

  const passage = find.passage ?? text
  if (Buffer.from(text, "utf8").toString("utf8") !== text ||
      Buffer.from(passage, "utf8").toString("utf8") !== passage) {
    return invalid("The recorded turn and passage must contain well-formed Unicode text.")
  }

  const index = text.indexOf(passage)
  if (!/\S/u.test(passage) || index < 0 || index !== text.lastIndexOf(passage)) {
    return invalid("The find does not identify a unique nonblank passage.",
      "Select a passage that occurs exactly once in the recorded turn.")
  }

  const start = Buffer.byteLength(text.slice(0, index), "utf8")
  const span: [number, number] = [start, start + Buffer.byteLength(passage, "utf8")]
  const sha256 = sha(passage)
  verifySpan(text, span, sha256)

  const payload = exploreAppendSchema.safeParse({
    v: 1,
    inquiryId,
    expectedRevision,
    requestId,
    name: find.name,
    source: {
      artifact: { id: artifact.id, revision: artifact.revision },
      by: find.quotedReference ? "reference" : by,
      turnRef,
      span,
      sha256
    },
    context: find.context,
    observation: find.observation,
    progress: find.progress,
    label: find.label,
    topics: find.topics,
    links: find.links ?? []
  })
  if (!payload.success) return invalid("Invalid recorded passage append.", "Check the turn reference and find metadata.")
  return payload.data
}
