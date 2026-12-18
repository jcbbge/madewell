import { Effect, Layer } from "effect"
import { createClient, RivetError, type ClientConfigInput } from "rivetkit/client"
import { attachRecallProvenance, defaultGrant } from "../explore.ts"
import { MadeWellError, Store, type CommandStore } from "../store.ts"
import { identity, type Role } from "./access.ts"
import { isRead, mayEdit } from "../roles.ts"
import type { registry } from "./actors.ts"
import { emptyResult } from "./snapshot.ts"

export { registry, type HostOptions } from "./actors.ts"
export type RivetOptions = {
  project: string
  secret: string
  role: Role
  client: ClientConfigInput & { endpoint: string }
}

/** No implicit development engine or local fallback. A read never creates an actor. */
export function connect(options: RivetOptions) {
  const { project, secret, role } = options
  const access = identity(project, secret)
  const key = [project]
  const client = createClient<ReturnType<typeof registry>>({
    // The host supplies a concrete Engine URL. RivetKit's automatic metadata
    // discovery retries forever and can replace that endpoint and namespace.
    ...options.client, disableMetadataLookup: true, encoding: "json"
  })
  const storage: CommandStore = {
    dispatch: request => Effect.tryPromise({
      async try(signal) {
        const read = isRead(request.name)
        if (!read && (role === "observer" || (role === "agent" && !mayEdit(request.name)))) {
          throw new MadeWellError("invalid_input", "This connection cannot make that change.", "Use the operator channel.")
        }
        const args = { params: access.ticket(key, role),
          signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]) }
        const handle = read ? client.madeWellProject.get(key, args) : client.madeWellProject.getOrCreate(key, args)
        try {
          // Resolve a missing project once. The dynamic action path retries
          // not_found 24 times, even for a legitimate empty read.
          if (read) await handle.resolve()
          args.signal.throwIfAborted()
          const result = await handle.command(request)
          if (result.ok) {
            return result.provenance ? attachRecallProvenance(result.data, result.provenance) : result.data
          }
          const { code, message, context, next } = result.error
          throw new MadeWellError(code, message, next, context)
        } catch (e) {
          if (read && e instanceof RivetError && e.group === "actor" && e.code === "not_found") {
            const effectiveRequest = request.name !== "poll" && role === "observer" && !request.grant
              ? { ...request, grant: defaultGrant(true) }
              : request
            return emptyResult(access.scope, effectiveRequest)
          }
          throw e
        }
      },
      catch: cause => {
        const error = cause instanceof MadeWellError ? cause :
          new MadeWellError("storage", "Made Well could not reach the shared project.",
            "Check the Rivet endpoint and project access.", {}, cause)
        if (!("requestId" in request.value) || !["storage", "busy"].includes(error.code)) return error
        return new MadeWellError(error.code, "The shared change was not confirmed.",
          "Check project access and retry the same input with this request ID.",
          { ...error.context, requestId: request.value.requestId }, error)
      }
    })
  }
  return { storage, close: () => client.dispose() }
}

export function rivet(options: RivetOptions) {
  return Layer.effect(Store, Effect.acquireRelease(
    Effect.sync(() => connect(options)),
    connection => Effect.promise(() => connection.close())
  ).pipe(Effect.map(connection => connection.storage)))
}
