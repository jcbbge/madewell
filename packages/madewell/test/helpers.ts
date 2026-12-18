import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { TestContext } from "node:test"
import { Effect } from "effect"
import { run, sqlite, type Command, type Input, type Receipt, type Kind } from "../src/index.ts"

export function project(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "mw-test-"))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const invoke = <K extends Command>(op: K, input: Input<K>) =>
    Effect.runPromise(run(op, input).pipe(Effect.provide(sqlite(root))))
  return { root, invoke }
}

export function ref(result: Receipt, kind: Kind, index = 0) {
  const { id, revision } = result.changes.filter(c => c.kind === kind)[index]!
  return { id, revision }
}
export function example(source: string, title: string) {
  return { source, title }
}

export function draft(reading: { id: string, revision: number }, entries: { source: string, title: string }[],
    requestId = "review"): Input<"review"> {
  const articles = [...new Set(entries.map(e => e.source))]
  const evidence = (source: string) => [{ source, span: [0, 1] as [number, number] }]
  return {
    requestId, ...reading, oneThing: "Find out what a keyboard user can complete.",
    sources: articles.map(source => ({ source, date: null, phase: "field", participants: [],
      offstage: [], density: "low", topics: [{ name: "Keyboard navigation" }] })),
    lenses: {
      product: entries.map(({ title, source }, i) => ({
        key: "F" + (i + 1), name: title, evidence: evidence(source), authority: "request",
        friction: "Cannot see the next focus target", who: "Customer", cause: "Undetermined"
      })),
      interaction: [], technical: [], integration: [], process: [], meta: [], subtext: []
    },
    synthesis: articles.length > 1 ? { comparison: "Separate steps in one flow.", evidence: articles.flatMap(evidence) } : undefined,
    delta: entries.map(({ title }, i) => ({
      key: "R" + (i + 1), findings: ["F" + (i + 1)], verdict: "propose",
      why: "Check " + title + " with the intended customer role.",
      ground: { terms: [title], checks: [{ kind: "unavailable", ref: "User journey", detail: "No recorded walkthrough." }],
        gap: "No evidence for this interaction." },
      proposal: { kind: "observe", title, making: "Check the flow", role: "Customer",
        result: "Observation log", excluding: ["Redesign"], area: "Signup", doneWhen: "One complete observation", owner: "Avery" }
    }))
  }
}

export const confirm = (r: Receipt, ...keys: string[]): Input<"rule"> => ({
  ...ref(r, "discovery"), action: "confirm", by: "Sam", words: "I want to observe this.",
  keys, requestId: "confirm-" + r.requestId
})
