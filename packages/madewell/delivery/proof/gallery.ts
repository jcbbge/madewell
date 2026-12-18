import type { TestContext } from "node:test"
import { Effect } from "effect"
import type { Ref } from "../../src/contract.ts"
import { sqliteStorage } from "../../src/sqlite.ts"
import type { Reader } from "../../src/store.ts"
import { confirm, draft, example, project, ref } from "../../test/helpers.ts"

/** A new disposable store for each test. All rulings here are synthetic. */
export async function gallery(t: TestContext) {
  const { invoke, root } = project(t)
  const intake = await invoke("discovery", { requestId: "gallery",
    sources: [{ name: "Front desk", text: "Two arrivals asked where to begin. Private context stays here." }] })
  const source = ref(intake, "artifact").id
  const input = draft(ref(intake, "discovery"), ["Find the entrance", "Check a welcome point"].map(name => example(source, name)))
  input.oneThing = "Identify which entrance, if any, needs attention."
  input.delta[0]!.proposal = { ...input.delta[0]!.proposal!, owner: "Mara", role: "Floor lead",
    making: "Observe a closed-desk interval.", excluding: ["Photographs", "Signs"], result: "Door and question log",
    doneWhen: "Record the door and question or explicitly report no event during the interval." }
  input.delta[1]!.proposal = { ...input.delta[1]!.proposal!, owner: "Lee", role: "Floor lead",
    making: "Evaluate the identified entrance.", excluding: ["Installation"], result: "Access note",
    doneWhen: "Report whether a welcome point would obstruct the door." }
  input.edges = [{ from: "R1", to: "R2", needed: true, artifact: "Door and question log", because: "Need a known door." }]
  const staged = await invoke("rule", confirm(await invoke("review", input), "R1", "R2"))
  const choose = async (unit: Ref, action: "promote" | "reopen" = "promote") =>
    ref(await invoke("select", { requestId: action + unit.id + unit.revision, action, by: "Lee",
      reason: "Private ruling by the operator.", units: [unit] }), "unit")
  const read = <T>(f: (db: Reader) => T) => Effect.runPromise(sqliteStorage(root).read(f))
  return { invoke, read, choose, observation: ref(staged, "unit"), trial: ref(staged, "unit", 1) }
}
