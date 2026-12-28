import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { Effect } from "effect"
import { createClient } from "rivetkit/client"
import { Store, run, methods, type Command, type Input, type Ref } from "../../src/index.ts"
import { connect, workflowRegistry, startUnit, type Runtime, type Seed } from "../../src/rivet/index.ts"
import { identity } from "../../src/rivet/access.ts"
import { unitId } from "../../src/rivet/work-unit.ts"
import { confirm, draft, example, ref } from "../helpers.ts"

const project = "phase-test", secret = randomBytes(32).toString("hex")
const enginePort = Number(process.argv[2]), httpPort = Number(process.argv[3])
const options = { endpoint: "http://127.0.0.1:" + enginePort, namespace: "default", token: "default" }
const connection = connect({ project, secret, role: "operator", client: options })
const invoke = <K extends Command>(op: K, data: Input<K>) => Effect.runPromise(run(op, data).pipe(
  Effect.provideService(Store, connection.storage)))
const resources = new Set<string>(), ran: string[] = []
const saved = new Map<string, Ref>()
let stream: Ref, approved: Ref
const person = "Sam", destination = "Desk"
const runtime: Runtime = {
  catalog: methods(),
  async read(id, revision) { return invoke("get", { id, revision }) },
  async admitted() { return true },
  async recovered(id) { return saved.get(id) },
  async reap(id) { resources.delete(id) },
  async absent(id) { return !resources.has(id) },
  async provision(job) {
    assert.ok(!resources.has(job.attempt))
    resources.add(job.attempt)
    return {
      pi: { on: () => () => {} }, host: { async observe() {}, async policy() { return "deny" } },
      async perform({ skill, unit, attempt: requestId }) {
        ran.push(skill)
        let receipt: Ref
        if (skill === "explore") receipt = unit.source
        else if (skill === "discovery") {
          const source = unit.source.id
          const intake = await invoke("discovery", { requestId, sources: [source] })
          const reviewed = await invoke("review", draft(ref(intake, "discovery"),
            [example(source, "Entrance"), example(source, "Seating")]))
          const ruled = await invoke("rule", confirm(reviewed, "R1", "R2"))
          receipt = ref(ruled, "discovery")
          for (const index of [0, 1]) {
            const dwu = await invoke("get", ref(ruled, "unit", index))
            assert.equal(dwu.kind, "unit")
            assert.equal(dwu.data.type, "discovery")
            assert.deepEqual(dwu.data.provenance?.reading, receipt)
            assert.equal(dwu.data.provenance?.row, "R" + (index + 1))
          }
          const promotion = await invoke("select", { requestId: "go", units: [ref(ruled, "unit")],
            by: person, action: "promote", reason: "Start only one" })
          approved = ref(promotion, "unit")
          const prepared = await invoke("prepare", approved)
          stream = ref(await invoke("deliver", { requestId: "open", by: person, event: {
            action: "open", unit: approved, prepared: prepared.digest, verifier: "Ruth",
            conditions: "Indoors", criteria: "Observe one visitor." } }), "delivery")
        } else {
          const row = await invoke("get", stream)
          assert.equal(row.kind, "delivery")
          const { basis, candidate } = row.data
          const evidence = [{ name: "observation", text: "Visitor entered." }]
          const result = candidate?.digest ?? ""
          const event: Input<"submit">["event"] = skill === "ideation" || skill === "planning"
            ? { action: "step", skill }
            : skill === "implementation" ? { action: "candidate", brief: basis!.brief, conditions: basis!.conditions }
            : skill === "verification" ? { action: "review", verdict: "pass", brief: basis!.brief, conditions: basis!.conditions, result }
            : { action: "observation", outcome: "verified", destination, result, observedAt: new Date().toISOString() }
          receipt = stream = ref(await invoke("submit", { requestId, ...stream, event, evidence,
            by: skill === "verification" || skill === "landing" ? "Ruth" : "Avery", text: skill }), "delivery")
          if (skill === "planning") stream = ref(await invoke("deliver", { requestId: "fix", by: person,
            event: { action: "fix", ...stream, text: "Observe one visitor" } }), "delivery")
          if (skill === "verification") {
            stream = ref(await invoke("deliver", { requestId: "accept", by: person, event: {
              action: "accept", ...stream, result, conditions: basis!.conditions, text: "Accepted" } }), "delivery")
            stream = ref(await invoke("land", { requestId: "authorize", by: person, ...stream,
              result, destination, text: "Permission", event: { action: "authorize", recovery: "Remove note" } }), "delivery")
          }
          if (skill === "landing") await invoke("land", { requestId: "complete", by: person, ...stream,
            result, destination, text: "Observed", event: { action: "complete" } })
        }
        saved.set(requestId, receipt)
        return receipt
      }
    }
  }
}
const host = workflowRegistry(project, secret, runtime, {
  startEngine: true, startServices: false, engineHost: "127.0.0.1", enginePort,
  httpHost: "127.0.0.1", httpPort, logging: { level: "error" }
})
const client = createClient<typeof host>({ ...options, disableMetadataLookup: true, encoding: "json" })
async function existing(seed: Seed) {
  const key = [project, unitId(project, seed)]
  const accessor = { explore: client.madeWellExplore, discovery: client.madeWellDiscovery,
    delivery: client.madeWellDelivery, landing: client.madeWellLanding }[seed.type]
  const handle = accessor.get(key, { params: identity(project, secret).ticket(key, "journal") })
  try { await handle.resolve() } catch (e) {
    if ((e as { code?: string }).code === "not_found") return
    throw e
  }
  return handle.current()
}
async function done(seed: Seed) {
  for (let i = 0; i < 160; i++) {
    const head = await existing(seed)
    if (!head) { await wait(80); continue }
    assert.notEqual(head.state, "failed", JSON.stringify(head))
    if (head.state === "complete" && head.children.length === (head.dispatched ?? 0)) return head
    await wait(80)
  }
  throw new Error("Workflow timed out " + seed.type + " " + ran.join(","))
}
try {
  await host.startAndWait()
  const material = await invoke("explore", { requestId: "source", artifacts: [{ name: "Visit", text: "Observe entry and seating." }] })
  const seed: Seed = { source: ref(material, "artifact"), type: "explore", ancestry: [], occurrence: "test" }
  await startUnit(client, project, secret, seed)
  const explored = await done(seed)
  const discovered = await done(explored.children[0]!)
  assert.equal(discovered.children.length, 2)
  const progress = await done(discovered.children.find(child => child.source.id === approved.id)!)
  const landed = await done(progress.children[0]!)
  const waiting = await existing(discovered.children.find(child => child.source.id !== approved.id)!)
  assert.equal(waiting?.state, "ready")
  assert.equal(waiting?.completed.length, 0)
  assert.equal(landed.ancestry.length, 3)
  assert.equal(landed.children.length, 0)
  assert.equal(resources.size, 0)
  assert.deepEqual(ran, ["explore", "discovery", "ideation", "planning", "implementation", "verification", "landing"])
  assert.equal((await startUnit(client, project, secret, seed)).revision, explored.revision)
  console.log(JSON.stringify({ ran, resources: resources.size, outcomes: discovered.children.length }))
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  await client.dispose()
  await connection.close()
  await host.shutdown()
}
process.exit(process.exitCode ?? 0)
