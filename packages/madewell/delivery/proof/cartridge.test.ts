import { strict as assert } from "node:assert"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { commands } from "../../src/contract.ts"
import { methods, guide } from "../../src/methods.ts"
import { sha } from "../../src/store.ts"

test("an explicit cartridge exposes four pinned local methods without opening either phase", () => {
  const path = fileURLToPath(new URL("../cartridge.json", import.meta.url))
  const { phases, files } = methods(path)
  assert.deepEqual(phases.map(p => p.id), ["delivery"])
  const names = ["ideation", "planning", "implementation", "verification"]
  assert.deepEqual(phases[0]!.steps.map(s => s.skill), names)
  for (const step of phases[0]!.steps) {
    const text = guide({ phases, files }, step.skill).text!
    assert.equal(step.from, "local")
    assert.equal(sha(text), step.sha256)
    assert.match(text, /WorkUnit/)
    assert.match(text, names.indexOf(step.skill) < 2 ? /Ground/ : /Rumen/)
  }
  assert.deepEqual(methods().phases.map(p => p.id), ["explore", "discovery"])
  assert.ok(!Object.hasOwn(commands, "delivery") && !Object.hasOwn(commands, "landing"))
})
