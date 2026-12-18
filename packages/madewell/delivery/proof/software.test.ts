import { strict as assert } from "node:assert"
import { test } from "node:test"
import { Effect } from "effect"
import { sqliteStorage } from "../../src/sqlite.ts"
import { fingerprint, sha } from "../../src/store.ts"
import { confirm, draft, example, project, ref } from "../../test/helpers.ts"
import { deliveryMethods, prepareDelivery, reviewBasis } from "../prepare.ts"
import { compareReturn } from "../returns.ts"

test("a role-specific software change cannot inherit proof after the target or method changes", async t => {
  const { root, invoke } = project(t)
  const intake = await invoke("discovery", { requestId: "request", sources: [{
    name: "Operator", text: "Keep the title. Let an editor see the origin label without exposing source bodies."
  }] })
  const source = ref(intake, "artifact").id
  const input = draft(ref(intake, "discovery"), [example(source, "Expose an origin label")])
  input.oneThing = "Give editors attribution without disclosing source bodies."
  input.delta[0]!.proposal = {
    kind: "change", owner: "Ari", title: "Expose an origin label", making: "Add the label to the editor view.",
    excluding: ["Source bodies", "Changes to permissions"], result: "Reviewable view change",
    doneWhen: "Preserve the title. Show the label to editors only and expose no bodies."
  }
  await assert.rejects(invoke("review", input), /Missing access cannot establish a change/)
  const fixture = { title: "Private note" }
  input.lenses.product[0]!.evidence = [{ source, quote: "origin label" }]
  input.delta[0]!.ground = { terms: ["editor", "attribution"], checks: [{ kind: "observed",
    role: "editor", environment: "synthetic fixture", asOf: "base A", action: "Inspect the response",
    detail: "Visible fields include " + Object.keys(fixture).join(", ") }], gap: "No attribution on this fixture." }
  const staged = await invoke("rule", confirm(await invoke("review", { ...input, requestId: "review-observed" }), "R1"))
  const chosen = await invoke("select", { requestId: "choose", units: [ref(staged, "unit")],
    action: "promote", reason: "Test within one private candidate.", by: "Noor" })
  const selected = ref(chosen, "unit")
  const recipe = deliveryMethods()
  const fresh = () => Effect.runPromise(sqliteStorage(root).read(db => prepareDelivery(db, selected, recipe)))
  const packet = await fresh()
  assert.equal(packet.selection.terms.kind, "change")
  const fixed = { brief: fingerprint(packet.selection.terms), conditions: sha("base A"), verifier: "Noor" }
  const basis = reviewBasis(packet, fixed)
  const candidate = { basis, maker: "Ari", digest: sha("draft diff A") }
  const review = { basis, candidate: candidate.digest, reviewer: "Noor", verdict: "pass" as const,
    evidence: ["editor title and label", "no label for visitor", "no source body in either response"] }
  const inspect = (current: typeof basis) => compareReturn(current, candidate, review).state
  assert.equal(inspect(reviewBasis(await fresh(), fixed)), "matched")
  assert.equal(inspect(reviewBasis(await fresh(), { ...fixed, conditions: sha("base B") })), "stale")
  recipe.steps.splice(1, 0, { ...recipe.steps[0]! })
  const extended = await fresh()
  assert.equal(extended.steps.length, 5)
  assert.equal(inspect(reviewBasis(extended, fixed)), "stale")
  assert.equal(extended.execution, "closed")
})
