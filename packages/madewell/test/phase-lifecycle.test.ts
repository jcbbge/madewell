import { test } from "node:test"
import assert from "node:assert/strict"
import { methods } from "../src/methods.ts"
import { advance } from "../src/rivet/phase-actors.ts"
import { initialize, type Runtime } from "../src/rivet/work-unit.ts"
import { piRuntime } from "../src/rivet/pi-runtime.ts"
import { project, confirm, draft, example, ref } from "./helpers.ts"

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}
const source = { id: "art_" + "b".repeat(32), revision: 1 }
const start = (occurrence: string) => initialize("project", {
  occurrence, source, type: "explore", ancestry: []
}, methods(), "2026-12-18T12:30:00Z")
const active = new AbortController().signal
const read: Runtime["read"] = async () => ({
  ...source, kind: "artifact", at: "2026-12-18T12:00:00Z",
  data: { name: "Sample", kind: "idea", text: "Sample", parents: [], sha256: "c".repeat(64) }
})

test("overlapping WorkUnits own distinct Pi agents, Executor sessions and cleanup retries", async () => {
  const a = start("a"), b = start("b")
  const gates = new Set<unknown>(), allocated = new Set<string>()
  const hold = deferred()
  const entered = deferred()
  let closed = 0, refuse = true
  const runtime = piRuntime({
    catalog: methods(), read,
    async admitted() { return true },
    async recovered() { return undefined },
    async member() {
      return {
        async close() { closed++ },
        async call() { return { status: "user_approval_required", executionId: "owned", approvalUrl: "https://example.invalid/" } }
      }
    },
    async acquire(job, tools) {
      allocated.add(job.attempt)
      gates.add(tools)
      return {
        pi: { on: () => () => {} },
        host: { async observe() {}, async policy() { return "deny" } },
        methods: { async explore() {
          if (job.unit.id === a.id) {
            await tools.search.execute({ actorId: a.id }, { query: "" }, { conversationId: 1 })
            entered.resolve()
            await hold.promise
          }
          return source
        } }
      }
    },
    async destroy(attempt) {
      if (attempt === a.attempt && refuse) return
      allocated.delete(attempt)
    },
    async absent(attempt) { return !allocated.has(attempt) }
  })
  await Promise.all([advance(a, runtime, active), advance(b, runtime, active)])
  assert.notEqual(a.attempt, b.attempt)
  const first = advance(a, runtime, active)
  await entered.promise
  await advance(b, runtime, active)
  await advance(b, runtime, active)
  assert.equal(gates.size, 2)
  assert.deepEqual([...allocated], [a.attempt])
  assert.equal(closed, 0)
  hold.resolve()
  await first
  assert.equal(await advance(a, runtime, active), "wait")
  assert.equal(a.state, "reaping")
  assert.equal(closed, 1)
  refuse = false
  await advance(a, runtime, active)
  assert.equal(a.state, "ready")
  assert.equal(allocated.size, 0)
  assert.equal(closed, 1)
})

test("lost reply recovers the original result and a failed allocation still reaps", async () => {
  const unit = start("recover")
  const released: string[] = []
  let recovered = true
  const runtime: Runtime = {
    catalog: methods(), read,
    async admitted() { return true },
    async recovered() { return recovered ? source : undefined },
    async provision() { throw new Error("failure after allocation") },
    async reap(id) { released.push(id) },
    async absent(id) { return released.includes(id) }
  }
  await advance(unit, runtime, active)
  const afterRestart = structuredClone(unit)
  await advance(afterRestart, runtime, active)
  await advance(afterRestart, runtime, active)
  assert.deepEqual(afterRestart.completed[0]?.output, source)
  assert.equal(released[0], unit.attempt)
  const failed = start("failed")
  recovered = false
  for (let i = 0; i < 3; i++) await advance(failed, runtime, active)
  assert.equal(failed.state, "failed")
  assert.equal(failed.children.length, 0)
  assert.equal(released.length, 2)
})

test("a confirmed DWU dispatches while another row is undecided, later rulings add only new work", async t => {
  const { invoke } = project(t)
  const item = ref(await invoke("explore", { requestId: "src", artifacts: [{ name: "Idea", text: "Sample" }] }), "artifact")
  const intake = await invoke("discovery", { requestId: "in", sources: [item.id] })
  const review = await invoke("review", draft(ref(intake, "discovery"), [example(item.id, "Door"), example(item.id, "Light")]))
  const unit = initialize("project", { type: "discovery", source: item, ancestry: [], occurrence: "test" }, methods(), "now")
  const runtime: Runtime = {
    catalog: methods(), async read(id, revision) { return invoke("get", { id, revision }) },
    async admitted() { return true },
    async recovered() { return ref(review, "discovery") },
    async provision() { throw new Error("unexpected allocation") },
    async reap() {}, async absent() { return true }
  }
  for (let i = 0; i < 3; i++) await advance(unit, runtime, active)
  assert.equal(await advance(unit, runtime, active), "wait")
  const first = await invoke("rule", confirm(review, "R1"))
  assert.equal(await advance(unit, runtime, active), "changed")
  assert.equal(unit.children.length, 1)
  const original = structuredClone(unit.children[0]!)
  assert.deepEqual(original.source, ref(first, "unit"))
  assert.equal(await advance(unit, runtime, active), "wait")
  const second = await invoke("rule", confirm(first, "R2"))
  await advance(unit, runtime, active)
  assert.equal(unit.state, "complete")
  assert.equal(unit.children.length, 2)
  assert.deepEqual(unit.children[0], original)
  assert.deepEqual(unit.children[1]!.source, ref(second, "unit"))
})
