// See docs/pi-workunits.md for upstream documentation and pinned Rivet source.
import { createHmac, timingSafeEqual } from "node:crypto"
import { actor, setup, UserError } from "rivetkit"
import { actors, type HostOptions } from "./actors.ts"
import { db, type RawAccess } from "rivetkit/db"
import { Loop, workflow } from "rivetkit/workflow"
import { identity, type Proof } from "./access.ts"
import { appendUnit, unitSchema } from "./ledger.ts"
import { fingerprint, invalid } from "../store.ts"
import { confirm, eligible, handoff, initialize, perform, unitId, type Phase, type Runtime,
  type Seed, type WorkUnit } from "./work-unit.ts"

const names = { explore: "madeWellExplore", discovery: "madeWellDiscovery",
  delivery: "madeWellDelivery", landing: "madeWellLanding" } as const
type Signed = { seed: Seed, signature: string }
type Accessor = {
  getOrCreate(key: string[], opts: { createWithInput: Signed, params: Proof }): { current(): Promise<WorkUnit> }
}
type Clients = Record<typeof names[Phase], Accessor>

function signature(project: string, secret: string, seed: Seed) {
  return createHmac("sha256", secret).update(fingerprint(["mw.phase.init.1", project, seed])).digest()
}

/** Trusted host entry. A model receives neither the key nor the signed initializer. */
export async function startUnit(client: Clients, project: string, secret: string, seed: Seed) {
  const key = [project, unitId(project, seed)]
  const input = { seed, signature: signature(project, secret, seed).toString("hex") }
  const params = identity(project, secret).ticket(key, "journal")
  const started = await client[names[seed.type]].getOrCreate(key, { createWithInput: input, params }).current()
  if (started.id !== key[1] || started.type !== seed.type ||
    fingerprint(started.ancestry) !== fingerprint(seed.ancestry)) return invalid("Conflicting WorkUnit origin.")
  return started
}

async function read(db: RawAccess, revision?: number): Promise<WorkUnit> {
  const [row] = revision === undefined
    ? await db.execute("SELECT body FROM revisions ORDER BY revision DESC LIMIT 1")
    : await db.execute("SELECT body FROM revisions WHERE revision=?", revision)
  if (typeof row?.body !== "string") throw new Error("Missing phase revision")
  return JSON.parse(row.body)
}

async function save(db: RawAccess, unit: WorkUnit, action: string) {
  await appendUnit(db, unit.id, { kind: "unit", id: unit.id, revision: unit.revision,
    at: unit.at, action, body: JSON.stringify(unit) })
}

async function release(runtime: Runtime, attempt: string) {
  await runtime.reap(attempt)
  if (!await runtime.absent(attempt)) throw new Error("Resource cleanup remains unconfirmed")
}

// Each loop iteration commits one transition before another side effect. A crash
// after the append but before workflow acknowledgement re-reads the saved head.
export async function advance(unit: WorkUnit, runtime: Runtime, signal: AbortSignal) {
  const skill = unit.steps[unit.completed.length]?.skill
  if (unit.state === "running") {
    try {
      const output = await perform(unit, runtime, signal)
      const proof = await confirm(unit, output, runtime)
      // The revision history keeps the rejected candidate and review.
      if (proof.repair) {
        unit.completed = unit.completed.slice(0, 2)
        unit.repairs = [...(unit.repairs ?? []), proof.output]
      } else unit.completed.push(proof)
    } catch {
      signal.throwIfAborted()
      unit.fault = "Reconcile the attempt and its saved evidence before another execution."
    }
    unit.state = "reaping"
  } else if (unit.state === "reaping") {
    try { await release(runtime, unit.attempt!) } catch { return "wait" }
    delete unit.attempt
    unit.state = unit.fault ? "failed" : "ready"
  } else if (unit.state === "ready" && skill) {
    if (!await eligible(unit, runtime)) return "wait"
    unit.attempt = fingerprint([unit.project, unit.id, unit.revision, skill, unit.basis ?? null])
    unit.state = "running"
  } else if (unit.state === "ready") {
    const previousCount = unit.children.length
    const children = await handoff(unit, runtime)
    if (children) {
      unit.children = children
      unit.state = "complete"
    } else if (previousCount === unit.children.length) return "wait"
  } else return "finished"
  unit.at = new Date().toISOString()
  unit.revision++
  return "changed"
}

export function phaseActors(project: string, secret: string, runtime: Runtime) {
  const access = identity(project, secret)
  const authorize = (key: string[], proof: Proof) => {
    if (access.authenticate(key, proof).role !== "journal") throw new UserError("Access denied.")
  }
  const define = (type: Phase) => actor({
    db: db({ onMigrate: unitSchema }),
    onBeforeConnect(c, proof: Proof) { authorize(c.key, proof) },
    async onCreate(c, raw: unknown) {
      const input = raw as Signed
      if (input?.seed?.type !== type || c.key.length !== 2 || c.key[0] !== project ||
        c.key[1] !== unitId(project, input.seed) || !/^[0-9a-f]{64}$/.test(input.signature) ||
        !timingSafeEqual(Buffer.from(input.signature, "hex"), signature(project, secret, input.seed)))
        throw new UserError("Invalid WorkUnit initializer.")
      await save(c.db, initialize(project, input.seed, runtime.catalog, new Date().toISOString()), "init")
    },
    async onDestroy(c) {
      const head = await read(c.db)
      if (head.attempt) await release(runtime, head.attempt)
    },
    actions: {
      async current(c): Promise<WorkUnit> {
        authorize(c.key, c.conn.params)
        return read(c.db)
      },
      async revision(c, revision: number): Promise<WorkUnit> {
        authorize(c.key, c.conn.params)
        return read(c.db, revision)
      }
    },
    run: workflow(async ctx => {
      await ctx.loop("unit", async loop => {
        const outcome = await loop.step("advance", async step => {
          const head = await read(step.db)
          if (head.children.length > (head.dispatched ?? 0)) return "dispatch"
          const status = await advance(head, runtime, step.abortSignal)
          if (status === "changed") await save(step.db, head, head.state)
          return status
        })
        if (outcome === "wait") await loop.sleep("prerequisite", 15_000)
        if (outcome === "finished") return Loop.break(undefined)
        if (outcome !== "dispatch") return Loop.continue(undefined)
        await loop.step("handoff", async step => {
          const head = await read(step.db)
          const unsent = head.children.slice(head.dispatched ?? 0)
          if (!unsent.length) return
          const client = step.client() as unknown as Clients
          // Await creation receipts only. No child waits for a sibling's work.
          const attempts = await Promise.allSettled(unsent.map(child =>
            startUnit(client, project, secret, child)))
          const failure = attempts.find(r => r.status === "rejected")
          if (failure) throw failure.reason
          head.dispatched = head.children.length
          head.revision++
          head.at = new Date().toISOString()
          await save(step.db, head, "handoff")
        })
        return Loop.continue(undefined)
      })
    })
  })
  return {
    madeWellExplore: define("explore"), madeWellDiscovery: define("discovery"),
    madeWellDelivery: define("delivery"), madeWellLanding: define("landing")
  }
}

/** Explicit alternative to registry(). No provider is selected by discovery. */
export function workflowRegistry(project: string, secret: string, runtime: Runtime, options: HostOptions) {
  return setup({
    noWelcome: true, ...options,
    use: { ...actors(project, secret), ...phaseActors(project, secret, runtime) }
  })
}
