import { test } from "node:test"
import { strict as assert } from "node:assert"
import { tracePassage } from "../src/trace-passage.ts"
import { recordedFind } from "../src/recorded-find.ts"
import { sha } from "../src/store.ts"

test("a trace binds an exact UTF-8 interval without silently picking a duplicate or copying the source", () => {
  const turnRef = "ex_" + "9".repeat(32) + "@7"
  const artifact = { id: "art_" + "b".repeat(32), revision: 1 }
  const find = { turnRef, label: "idea" as const, topics: ["place"], progress: "An image emerged.", name: "A place" }
  const input = { requestId: "one", turnRef, inquiryId: "inq_" + "a".repeat(32), expectedRevision: 1, artifact,
    by: "operator" as const, text: "🍎 café 🍊", find: { ...find, passage: "café" } }
  const result = tracePassage(input)
  assert.deepEqual(result.source, { turnRef, artifact, by: "operator", span: [5, 10], sha256: sha("café") })
  assert.throws(() => tracePassage({ ...input, text: "café café" }))
  assert.throws(() => tracePassage({ ...input, text: "aaaa", find: { ...find, passage: "aaa" } }))
  assert.throws(() => tracePassage({ ...input, turnRef: "unrelated" }))
  assert.throws(() => tracePassage({ ...input, text: "wrong" }))
})
test("raw turns remain separate from optional attributed clues", () => {
  const before = "tr_" + "c".repeat(32)
  const note = (by: "operator" | "guide", text: string) => recordedFind("turn", by, text, before)
  assert.equal(note("guide", "Got it."), undefined)
  assert.equal(note("operator", "hmm"), undefined)
  assert.equal(note("operator", "For context, I was present.")?.observation, undefined)
  assert.equal(note("operator", "For context, I was present.")?.context, "For context, I was present.")
  assert.equal(note("guide", "I notice a recurring image.")?.observation, "I notice a recurring image.")
  assert.equal(note("guide", "I notice a recurring image.")?.context, undefined)
  assert.equal(note("operator", "What if we played?")?.label, "idea")
  assert.equal(note("operator", "Imagine a cloud.")?.label, "analogy")
  assert.equal(note("operator", "No, I meant waiting")?.links?.[0]?.rel, "corrects")
})
