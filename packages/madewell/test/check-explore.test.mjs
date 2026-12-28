import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { test } from "node:test"
import { assess, inspect } from "../examples/check-explore.mjs"
import { reads, edits, decisions } from "../src/roles.ts"

test("read-only release check distinguishes guide, modes, host confirmation, tool and approval drift", async () => {
  const method = "example"
  const hash = createHash("sha256").update(method).digest("hex")
  const active = {
    method, phase: { steps: [{ sha256: hash }] },
    catalog: [...reads, ...edits, ...decisions, "capture", "guide"].map(op => ({
      name: "mw_" + op, approval: false, sealed: ["capture", "explore", "explore_append", "explore_control"].includes(op)
    })),
    caps: { v: 1, views: ["index", "recall"], writeModes: ["selected", "session"], methodHashes: [hash], requiresHostProof: true }
  }
  assert.equal(assess(active, method).ok, true)
  for (const op of decisions) {
    const changed = active.catalog.map(t => t.name === "mw_" + op ? { ...t, approval: true } : t)
    assert.deepEqual(assess({ ...active, catalog: changed }, method).issues, ["approval"])
  }
  assert.deepEqual(assess(active, method + " ").issues, ["method"])
  assert.deepEqual(assess({ ...active, catalog: active.catalog.slice(1) }, method).issues, ["catalog"])
  assert.deepEqual(assess({ ...active, caps: { ...active.caps, writeModes: [] } }, method).issues, ["capabilities"])
  assert.deepEqual(assess(active, method, ["mw_list"]).issues, ["approval"])
  assert.deepEqual(assess({ ...active, caps: { ...active.caps, requiresHostProof: false } }, method).issues, ["host confirmation"])
  assert.deepEqual(assess({ ...active, phase: { steps: [] } }, method).issues, ["method"])
  let closed = 0
  await assert.rejects(inspect(async () => ({
    call: async (_, {code}) => {
      assert.doesNotMatch(code ?? "", /mw_explore_(?:append|control)\s*\(/)
      return { status: "not_available" }
    },
    close: async () => { closed++ }
  })), /did not complete/)
  assert.equal(closed, 1)
})
