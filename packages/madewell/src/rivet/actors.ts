import { Effect, Layer } from "effect"
import { actor, setup, UserError, type RegistryConfigInput } from "rivetkit"
import { db } from "rivetkit/db"
import type { ActorAccessor } from "rivetkit/client"
import { poll, run } from "../application.ts"
import { commands } from "../contract.ts"
import { defaultGrant, ExploreGrantService, getRecallProvenance, type TraceProvenance } from "../explore.ts"
import { isRead, mayEdit } from "../roles.ts"
import { failure, Store, type MadeWellError, type Request } from "../store.ts"
import { identity, type Proof } from "./access.ts"
import { appendUnit, projectSchema, storage, unitSchema, type Units, type Version } from "./ledger.ts"

export type Reply = { ok: true, data: object, provenance?: Record<string, TraceProvenance> } | { ok: false, error: ReturnType<MadeWellError["toJSON"]> }

export function actors(project: string, secret: string) {
  const access = identity(project, secret)
  const onBeforeConnect = (c: { key: string[] }, proof: Proof) => { access.authenticate(c.key, proof) }
  const madeWellWorkUnit = actor({
    db: db({ onMigrate: unitSchema }),
    onBeforeConnect,
    actions: {
      async append(c, version: Version) {
        if (access.authenticate(c.key, c.conn.params).role !== "journal") throw new UserError("Access denied.")
        await appendUnit(c.db, c.key[1]!, version)
        return version.revision
      },
      async revision(c, revision: number) {
        if (access.authenticate(c.key, c.conn.params).role !== "journal") throw new UserError("Access denied.")
        const [row] = await c.db.execute("SELECT body FROM revisions WHERE revision=?", revision)
        if (typeof row?.body !== "string") throw new Error("Missing WorkUnit revision")
        return row.body
      }
    }
  })

  const madeWellProject = actor({
    db: db({ onMigrate: projectSchema }),
    onBeforeConnect,
    actions: {
      async command(c, request: Request): Promise<Reply> {
        const { role } = access.authenticate(c.key, c.conn.params)
        const name = request.name
        if (c.key.length !== 1 || role === "journal" ||
          (!isRead(name) && !(role === "agent" && mayEdit(name)) && !(role === "operator" && Object.hasOwn(commands, name)))) {
          throw new UserError("Made Well access denied.", { code: "forbidden" })
        }
        const client = c.client<{ madeWellWorkUnit: ActorAccessor<typeof madeWellWorkUnit> }>()
        const units: Units = {
          async append(version) {
            const key = [project, version.id]
            const options = { params: access.ticket(key, "journal") }
            const actor = version.revision === 1 ? client.madeWellWorkUnit.getOrCreate(key, options) :
              client.madeWellWorkUnit.get(key, options)
            if (await actor.append(version) !== version.revision) throw new Error("Unconfirmed WorkUnit revision")
          },
          async fetch(id, revision) {
            const key = [project, id]
            const unit = client.madeWellWorkUnit.get(key, { params: access.ticket(key, "journal") })
            return unit.revision(revision)
          }
        }
        try {
          const backend = storage({ db: c.db, scope: access.scope + "." + c.actorId, units }, request)
          const operation: Effect.Effect<object, MadeWellError, Store> = request.name === "poll" ? poll(request.value) : (() => {
            const effectiveGrant = role === "observer"
              ? defaultGrant(true, { ...request.grant, writeModes: [] })
              : (request.grant ?? defaultGrant(false, { caller: role }))
            return run(request.name, request.value, request.catalog).pipe(Effect.provideService(ExploreGrantService, effectiveGrant))
          })()
          const data = await Effect.runPromise(Effect.provide(operation, Layer.succeed(Store, backend)))
          const provenance = getRecallProvenance(data)
          return { ok: true, data, ...(provenance ? { provenance } : {}) }
        } catch (error) {
          return { ok: false, error: failure(error).toJSON() }
        }
      }
    }
  })
  return { madeWellProject, madeWellWorkUnit }
}

export type HostOptions = Omit<RegistryConfigInput<ReturnType<typeof actors>>, "use">

export function registry(project: string, secret: string, options: HostOptions) {
  return setup({
    noWelcome: true,
    maxIncomingMessageSize: 8 * 1024 * 1024,
    maxOutgoingMessageSize: 16 * 1024 * 1024,
    ...options, use: actors(project, secret)
  })
}
