import { strict as assert } from "node:assert"
import { test } from "node:test"
import { sha } from "../../src/store.ts"
import { compareReturn, type Basis, type Candidate, type Review } from "../returns.ts"

const basis: Basis = { unit: { id: "wu_" + "9".repeat(32), revision: 2 },
  brief: sha("one interaction"), conditions: sha("test environment A"), verifier: "reviewer-A" }
const candidate: Candidate = { basis, maker: "maker-B", digest: sha("candidate-1") }
const review: Review = { basis, candidate: candidate.digest, reviewer: basis.verifier,
  verdict: "pass", evidence: ["observed in environment A"] }

test("matches an independent observation of this candidate, including an explicit repair", () => {
  assert.equal(compareReturn(basis, candidate, review).state, "matched")
  assert.equal(compareReturn(basis, candidate, { ...review, verdict: "repair" }).state, "repair")
  assert.equal(compareReturn(basis).state, "waiting")
  assert.equal(compareReturn(basis, candidate).state, "waiting")
  assert.equal(compareReturn(basis, candidate, { ...review, evidence: [] }).state, "waiting")
})

test("a changed scope, verifier, condition, brief or result invalidates the comparison", () => {
  for (const change of [{ unit: { ...basis.unit, revision: 3 } }, { unit: { ...basis.unit, id: "other" } },
    { conditions: sha("a new environment") }, { verifier: "another" }, { brief: sha("two interactions") }]) {
    const changed = { ...basis, ...change }
    assert.equal(compareReturn(changed, candidate, review).state, "stale")
    assert.equal(compareReturn(basis, candidate, { ...review, basis: changed }).state, "stale")
  }
  assert.equal(compareReturn(basis, { ...candidate, digest: sha("candidate-2") }, review).state, "conflict")
})

test("refuses self-review, an unexpected reviewer and malformed or empty evidence", () => {
  assert.equal(compareReturn(basis, { ...candidate, maker: basis.verifier }, review).state, "conflict")
  for (const change of [{ reviewer: candidate.maker }, { reviewer: "unassigned" },
    { evidence: ["  "] }, { evidence: Array<string>(1) }, { candidate: "missing" }]) {
    assert.equal(compareReturn(basis, candidate, { ...review, ...change }).state, "conflict")
  }
  assert.equal(compareReturn({ ...basis, verifier: " " }, candidate, review).state, "conflict")
  assert.equal(compareReturn(basis, { ...candidate, digest: "short" }, review).state, "conflict")
})
