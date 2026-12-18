import assert from "node:assert/strict"
import { test } from "node:test"
import { collectionGateway } from "../src/executor.ts"
import { compositeMethodHash, guide, methods } from "../src/index.ts"

test("the recorder uses the whole selected Explore cartridge and rejects a changed step", async () => {
  const catalog = methods("examples/gallery/cartridge.json")
  const phase = catalog.phases.find(p => p.id === "explore")!
  assert.ok(phase.steps.length > 1)
  const hash = compositeMethodHash(phase.id, phase.steps)
  const text = phase.steps.map(s => catalog.files[s.skill + "/SKILL.md"]).join("\n\n")
  let changed = false
  const hub = collectionGateway(async () => ({
    async call(op, args) {
      assert.equal(op, "execute")
      const code = args.code!
      const match = /\.mw_(guide|explore_view)"\]\((.*)\)$/u.exec(code)!
      const input = JSON.parse(match[2]!)
      const data = match[1] === "guide" ? guide(catalog, input.name) :
        { v: 1, requiresHostProof: true, writeModes: ["session"], methodHashes: [hash] }
      if (changed && "text" in data && input.name === phase.steps.at(-1)!.skill) data.text += "x"
      return { status: "completed", result: { ok: true, data: { structuredContent: data } } }
    },
    async close() {}
  }), "fixture", () => assert.fail("Method reads must not load a signing key."))
  assert.deepEqual(await hub.method(), { hash, text })
  changed = true
  await assert.rejects(hub.method(), /changed mid-read/)
})
