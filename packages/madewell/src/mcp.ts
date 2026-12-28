import { readFileSync } from "node:fs"
import { McpServer, ProtocolError, type CallToolResult, type ServerExtension } from "@modelcontextprotocol/server"
import { memorySkillFiles, SkillsExtension } from "@modelcontextprotocol/server/ext/skills"
import { serveStdio } from "@modelcontextprotocol/server/stdio"
import { Effect, type Layer } from "effect"
import { z } from "zod"
import { wire, type CollectionOp, type HostPolicy } from "./consent.ts"
import { poll, run } from "./application.ts"
import { getRecallProvenance, operatorResponses, type RecallReply, ExploreGrantService, defaultGrant, type ExploreGrant } from "./explore.ts"
import { decisions, edits, reads } from "./roles.ts"
import { commands, descriptions, recordKinds, type Command, type Input } from "./contract.ts"
import type { EvidenceScope } from "./inspect.ts"
import { guide, type Methods } from "./methods.ts"
import { failure, type MadeWellError, type Store } from "./store.ts"

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }
const eventName = "record.changed"
const empty = z.strictObject({})
const payload = z.strictObject({
  id: z.string(), kind: z.enum(recordKinds), revision: z.int().positive(), action: z.string()
})
const eventType = {
  name: eventName, delivery: ["poll"], description: "A record revision was saved. Fetch the body separately by ID.",
  inputSchema: z.toJSONSchema(empty), payloadSchema: z.toJSONSchema(payload)
}

function events(provide: Layer.Layer<Store>): ServerExtension {
  return {
    id: "io.modelcontextprotocol/events",
    setup(ctx) {
      ctx.capability({})
      ctx.setRequestHandler("events/list", { params: z.object({ cursor: z.string().optional() }).optional() }, async params => {
        if (params?.cursor !== undefined) throw new ProtocolError(-32602, "This event catalog fits in one page.")
        return { events: [eventType] }
      })
      ctx.setRequestHandler("events/poll", {
        params: z.object({
          name: z.string(), arguments: empty.optional(), cursor: z.string().nullable().optional(),
          maxEvents: z.int().positive().optional(), maxAgeMs: z.int().nonnegative().optional()
        })
      }, async params => {
        if (params.name !== eventName) throw new ProtocolError(-32023, "Unknown event.", { kind: "event" })
        try {
          const page = await Effect.runPromise(poll(params).pipe(Effect.provide(provide)))
          const events = page.events.map(({ eventId, at, ...data }) => ({
            eventId, name: eventName, timestamp: at, data
          }))
          return { ...page, events, nextPollMs: 2500 }
        } catch (cause) {
          const error = failure(cause)
          throw new ProtocolError(error.code === "invalid_cursor" ? -32602 : -32603, error.message)
        }
      })
    }
  }
}

function result(data: object, isError = false): CallToolResult {
  const provenance = !isError ? getRecallProvenance(data) : undefined
  // Some gateways project only structuredContent or text, dropping _meta.
  const body = provenance
    ? { ...data, provenance, linkedOperatorPassages: operatorResponses(data as RecallReply) } : { ...data }
  return {
    content: [{ type: "text", text: JSON.stringify(body) }],
    structuredContent: body,
    isError,
    ...(provenance ? { _meta: { "madewell/provenance": provenance } } : {})
  }
}

async function reply(use: () => Promise<object> | object) {
  try {
    return result(await use())
  } catch (cause) {
    return result({ error: failure(cause).toJSON() }, true)
  }
}

export interface ServerOptions {
  executorDecisions?: boolean
  storage: Layer.Layer<Store>
  methods: Methods
  scope?: EvidenceScope
  hostPolicy?: HostPolicy
  readOnly?: boolean
  grant?: ExploreGrant | (() => ExploreGrant)
}

export async function serverFactory(options: ServerOptions) {
  // A new private host can replace a different catalog on the same connection.
  // Advertise once across the stateless HTTP request handlers. The MCP client
  // decides whether and when to re-list. A failed notification is retryable.
  let announce = !!options.executorDecisions && !options.readOnly
  const hasExplore = Object.hasOwn(options.methods.files, "explore/SKILL.md")
  const exploreGuide = 'mw_guide({"name":"explore"})'
  const start = hasExplore
    ? `For exploration on the madewell server ("let's explore", "think with me"), call ${exploreGuide} first. Guide the conversation toward clarity. Answer access questions without writing. Only an enrolled host can confirm recording after a direct invitation. Never save turns yourself. `
    : ""
  const save = "This is a write. " + (hasExplore ? `Start Explore with ${exploreGuide}. ` : "") +
    "Never save to check access, demonstrate the tool or retry a question. "
  const resolveGrant = () => typeof options.grant === "function"
    ? options.grant()
    : (options.grant ?? defaultGrant(!!options.readOnly))
  const catalog = await SkillsExtension.load(memorySkillFiles(options.methods.files), {
    prefix: "madewell", strict: true, cacheHint: { ttlMs: 0, cacheScope: "private" },
    onWarning: warning => { throw new Error(String(warning)) }
  })
  return () => {
    const mcp = new McpServer({ name: "madewell", version }, { extensions: [events(options.storage)] })
    catalog.attach(mcp)
    const register = <K extends Command>(op: K, readOnly: boolean) => {
      const isExploreWrite = op === "explore" || op === "explore_control" || op === "explore_append"
      const policy = (isExploreWrite || op === "capture") && options.hostPolicy
      const schema = policy ? wire[op as CollectionOp] : commands[op]
      mcp.registerTool("mw_" + op, {
        description: (isExploreWrite ? save : "") + descriptions[op] +
          (policy ? " Requires a signed event from the trusted host." : ""),
        inputSchema: schema as unknown as z.ZodObject,
        annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: false, idempotentHint: true }
      }, (params: unknown) => reply(() => {
        let grant = resolveGrant()
        if (policy) {
          const { hostProof, ...input } = params as Record<string, unknown>
          const verified = policy.verify(op as CollectionOp, input, hostProof)
          // A valid signature can never override a narrower installation policy.
          grant = {
            ...grant, ...verified, revoked: grant.revoked || grant.audience !== verified.audience ||
              (grant.branch !== undefined && grant.branch !== verified.branch) ||
              (grant.inquiryId !== undefined && grant.inquiryId !== verified.inquiryId),
            writeModes: verified.writeModes.filter(mode => grant.writeModes.includes(mode)),
            expiresAt: Math.min(grant.expiresAt ?? Infinity, verified.expiresAt!)
          }
          params = input
        }
        const action: Effect.Effect<object, MadeWellError, Store> = run(op, params as Input<K>, options.methods, options.scope).pipe(
          Effect.provideService(ExploreGrantService, grant)
        )
        return Effect.runPromise(action.pipe(Effect.provide(options.storage))).then(value =>
          op === "explore_view" && options.hostPolicy && "writeModes" in value
            ? { ...value, writeModes: options.hostPolicy.enabled && !options.readOnly ? value.writeModes : [],
                requiresHostProof: true }
            : value
        )
      }))
    }
    for (const op of reads) register(op, true)
    mcp.registerTool("mw_guide", {
      description: start + "Read a Made Well method by name or omit name to list configured phases and steps. No file or project write is needed.",
      inputSchema: z.strictObject({ name: z.string().optional() }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    }, async ({ name }, ctx) => {
      if (announce) {
        announce = false
        try { await ctx.mcpReq.notify({ method: "notifications/tools/list_changed" }) }
        catch { announce = true }
      }
      return reply(() => guide(options.methods, name))
    })
    if (!options.readOnly && options.hostPolicy) register("capture", false)
    if (!options.readOnly) for (const op of edits) register(op, false)
    if (!options.readOnly && options.executorDecisions) for (const op of decisions) register(op, false)
    return mcp
  }
}

export async function startServer(options: ServerOptions) {
  const factory = await serverFactory(options)
  return serveStdio(factory, {
    onerror: () => process.stderr.write(JSON.stringify({ error: { code: "protocol", message: "MCP transport error." } }) + "\n")
  })
}
