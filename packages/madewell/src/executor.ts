import type { CaptureTransport } from "./recorder.ts"
import type { Receipt } from "./contract.ts"
import type { KeyObject } from "node:crypto"
import { compositeMethodHash } from "./explore.ts"
import { sealEdit } from "./consent.ts"
import type { ExploreTransport } from "./pi.ts"
import type { AppendReply, CapabilitiesReply, ControlReply, ExploreGrant, IndexReply, RecallReply } from "./explore.ts"
import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import { isAbsolute } from "node:path"
import { promisify } from "node:util"
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client"
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server"
import { serveStdio } from "@modelcontextprotocol/server/stdio"
import { z } from "zod"
import { commands, descriptions } from "./contract.ts"
import { reads, edits } from "./roles.ts"
import { fingerprint, invalid, MadeWellError, sha } from "./store.ts"

const prefix = "madewell.org.shared."
const guide = z.strictObject({ name: z.string().optional() })
const entry = z.object({ path: z.string(), description: z.string().nullish() })
const envelope = z.object({ status: z.string(), result: z.unknown().optional(),
  executionId: z.string().min(1).optional(), approvalUrl: z.string().optional() })
const result = z.object({ ok: z.boolean(), error: z.unknown().optional(), data: z.object({
  isError: z.boolean().optional(), structuredContent: z.record(z.string(), z.unknown()).optional(),
  content: z.array(z.unknown()).optional()
}).optional() })

const applicationError = z.object({ error: z.object({
  code: z.string(), message: z.string(), next: z.string(), context: z.record(z.string(), z.unknown())
}) })

function denied(reason: unknown) {
  // Executor 1.6 carries an upstream MCP error in the message of a failed
  // tool call. Recover its typed diagnostic without echoing transport details.
  const error = z.object({ code: z.string(), message: z.string() }).safeParse(reason)
  if (!error.success) return output({ error: "Executor denied the request." }, true)
  const { code, message } = error.data
  if (code === "mcp_tool_error") {
    try {
      const saved = applicationError.safeParse(JSON.parse(message))
      if (saved.success) return output(saved.data, true)
    } catch { /* No structured Made Well diagnostic. */ }
  }
  return output({ error: { code, message: "Executor did not allow or complete this call." } }, true)
}

function output(value: object, isError = false): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: { ...value }, isError }
}

export interface Session {
  call(name: "execute" | "resume", args: Record<string, string>): Promise<unknown>
  close(): Promise<void>
}

type Pending = { session: Session, executionId: string, timer: NodeJS.Timeout }

export interface BridgeOptions {
  allowSession?: boolean
}

/** One private bridge per client. Only Executor can take the browser decision.
 * Repeating the exact same call resumes its original session. No approval
 * argument or arbitrary TypeScript ever comes from the downstream model. */
export function bridge(open: () => Promise<Session> = memberSession, readOnly = false, options: BridgeOptions = {}) {
  const allowed = new Map<string, { description: string, input: z.ZodType }>()
  allowed.set("mw_guide", { description: "List methods or read one by name.", input: guide })
  for (const op of [...reads, ...(readOnly ? [] : edits)]) {
    allowed.set("mw_" + op, { description: descriptions[op], input: commands[op] })
  }
  const pending = new Map<string, Pending>()
  const running = new Set<string>()
  let closed = false

  async function request(id: string, code: string, transform: (result: unknown) => CallToolResult): Promise<CallToolResult> {
    if (closed || running.has(id)) return output({ error: "This request is unavailable or in progress." }, true)
    running.add(id)
    const prior = pending.get(id)
    if (prior) { clearTimeout(prior.timer); pending.delete(id) }
    let session: Session | undefined
    try {
      session = prior?.session ?? await open()
      const reply = envelope.parse(await (prior
        ? session.call("resume", { executionId: prior.executionId })
        : session.call("execute", { code })))
      if (reply.status === "user_approval_required" && reply.executionId && reply.approvalUrl && !closed) {
        const held = session
        const timer = setTimeout(() => {
          pending.delete(id)
          void held.close().catch(() => {})
        }, 4 * 60_000)
        timer.unref()
        pending.set(id, { session, timer, executionId: reply.executionId })
        return output({ status: "approval_required", url: reply.approvalUrl,
          next: "After the operator decides in Executor, repeat this exact call within four minutes." })
      }
      if (reply.status !== "completed") return output({ error: "Executor did not complete the request.", status: reply.status }, true)
      return transform(reply.result)
    } catch {
      if (prior) return output({ error: "Executor did not confirm the approval.",
        next: "Stop here. Check the operator’s decision and the saved record before any further action." }, true)
      return output({ error: "Executor did not confirm this call. Retry mutations only with the same request ID." }, true)
    } finally {
      running.delete(id)
      if (session && !pending.has(id)) await session.close().catch(() => {})
    }
  }

  const find = {
    description: "Find permitted Made Well operations. Give an exact name for its input schema.",
    inputSchema: z.strictObject({ query: z.string().trim().max(180).default("") }),
    annotations: { readOnlyHint: true, openWorldHint: false }
  }
  const call = {
    description: "Call one permitted Made Well operation through Executor. Use search for its input. Supply a stable requestId for edits.",
    inputSchema: z.strictObject({ name: z.string(), input: z.record(z.string(), z.unknown()) })
  }

  function search(audience: string, { query }: z.output<typeof find.inputSchema>) {
    const code = 'return (await tools.search({namespace:"madewell",query:"madewell",limit:64})).items.map(({path,description})=>({path,description}))'
    return request(fingerprint([audience, "search", query]), code, raw => {
      const paths = new Map(z.array(entry).parse(raw).map(t => [t.path, t]))
      const exact = allowed.has(query)
      const items = []
      for (const [name, tool] of allowed) {
        const remote = paths.get(prefix + name)
        if (!remote || (exact && query !== name)) continue
        const description = remote.description || tool.description
        if (!query.toLowerCase().split(/\s+/).every(word => (name + " " + description).toLowerCase().includes(word))) continue
        items.push({ name, description,
          ...(query === name ? { input: z.toJSONSchema(tool.input, { io: "input" }) } : {}) })
      }
      return output({ items })
    })
  }

  function execute(audience: string, { name, input }: z.output<typeof call.inputSchema>) {
    const tool = allowed.get(name)
    if (!tool) return output({ error: "No such permitted Made Well operation." }, true)
    const args = tool.input.safeParse(input)
    if (!args.success) return output({ error: "Invalid input.", path: args.error.issues[0]?.path, next: "Search for " + name + "." }, true)
    if (
      name === "mw_explore_control" &&
      !options.allowSession &&
      typeof args.data === "object" &&
      args.data !== null &&
      "action" in args.data &&
      args.data.action === "open" &&
      "mode" in args.data &&
      args.data.mode === "session"
    ) {
      return output({
        error: {
          code: "forbidden",
          message: "Ongoing session collection requires a trusted host grant binding.",
          next: "Use mode \"selected\" or bind an operator session grant.",
          context: {}
        }
      }, true)
    }
    const code = "return await tools[" + JSON.stringify(prefix + name) + "](" + JSON.stringify(args.data) + ")"
    return request(fingerprint([audience, name, args.data]), code, raw => {
      const value = result.parse(raw)
      if (!value.ok || !value.data) return denied(value.error)
      const data = value.data
      if (!data.structuredContent) return output({ error: "Missing Made Well result." }, true)
      if (name === "mw_explore_view" && (readOnly || !options.allowSession) && Array.isArray(data.structuredContent.writeModes)) {
        const writeModes = readOnly ? [] : data.structuredContent.writeModes.filter(m => m !== "session")
        return output({ ...data.structuredContent, writeModes }, data.isError)
      }
      return output(data.structuredContent, data.isError)
    })
  }

  function factory() {
    const server = new McpServer({ name: "madewell-executor", version: "1.0.0" })
    server.registerTool("search", find, args => search("stdio", args))
    server.registerTool("execute", call, args => execute("stdio", args))
    return server
  }

  // Pi Durable accepts plain JSON Schema. Scope in-flight approvals to the
  // original actor and conversation even when one host serves many roles.
  function piTool<T extends z.ZodType>(config: { description: string, inputSchema: T },
      replay: "safe" | "unsafe", invoke: (scope: string, args: z.output<T>) => CallToolResult | Promise<CallToolResult>) {
    return {
      description: config.description,
      parameters: z.toJSONSchema(config.inputSchema, { io: "input" }),
      replay, callers: ["model"] as const,
      async execute(c: { actorId: string }, args: unknown, api: { conversationId: number }) {
        const parsed = config.inputSchema.safeParse(args)
        const reply = parsed.success && c.actorId && Number.isSafeInteger(api.conversationId) ?
          await invoke(fingerprint([c.actorId, api.conversationId]), parsed.data) : output({ error: "Invalid tool call." }, true)
        return { isError: !!reply.isError, output: [{ type: "text" as const, text: JSON.stringify(reply.structuredContent) }] }
      }
    }
  }

  return {
    factory,
    tools: { search: piTool(find, "safe", search), execute: piTool(call, "unsafe", execute) },
    async close() {
      closed = true
      const sessions = [...pending.values()]
      pending.clear()
      await Promise.all(sessions.map(async item => { clearTimeout(item.timer); await item.session.close().catch(() => {}) }))
    }
  }
}

export async function memberSession(fixed?: { url: string, helper: string, eventTimeoutMs?: number }): Promise<Session> {
  const url = new URL(fixed?.url ?? process.env.EXECUTOR_MCP_URL ?? "http://127.0.0.1:4788/mcp")
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.protocol !== "http:" ||
    url.username || url.password || url.pathname !== "/mcp" || url.search || url.hash) invalid("Use the loopback Executor endpoint.")
  url.search = "artifacts=false&elicitation_mode=browser"
  const file = fixed ? undefined : process.env.EXECUTOR_KEY_FILE
  const helper = fixed?.helper ?? process.env.EXECUTOR_AUTH_HELPER
  if (!!file === !!helper || !isAbsolute(file ?? helper ?? "")) invalid("Set an absolute EXECUTOR_KEY_FILE or EXECUTOR_AUTH_HELPER.")
  const auth = file ? "Bearer " + readFileSync(file, "utf8").trim() :
    (await promisify(execFile)(helper!, ["--value"], { timeout: 8000, maxBuffer: 16384 })).stdout.trim()
  if (!/^Bearer \S+$/.test(auth)) invalid("The Executor member credential is unavailable.")
  const client = new Client({ name: "madewell-executor", version: "1.0.0" })
  const transport = new StreamableHTTPClientTransport(url, {
    fetch: async (input, init) => {
      if ((input instanceof Request ? input.url : String(input)) !== url.href) throw new Error("Unexpected endpoint")
      const headers = new Headers(init?.headers)
      headers.set("authorization", auth)
      const signals = [AbortSignal.timeout(init?.method === "DELETE" ? 4_000 : 250_000)]
      if (init?.signal) signals.push(init.signal)
      return fetch(url, { ...init, headers, redirect: "error", signal: AbortSignal.any(signals) })
    },
    reconnectionOptions: { maxRetries: 0, initialReconnectionDelay: 1000, maxReconnectionDelay: 1000, reconnectionDelayGrowFactor: 1 }
  })
  const close = async () => {
    try { if (transport.sessionId) await transport.terminateSession() } finally { await client.close() }
  }
  try { await client.connect(transport, { timeout: 12_000 }) } catch (error) { await close(); throw error }
  return { close, async call(name, args) {
    const reply = await client.callTool({ name, arguments: args }, { timeout: name === "resume" ? 245_000 : fixed?.eventTimeoutMs ?? 60_000 })
    if (reply.isError) throw new Error("Executor operation failed")
    return reply.structuredContent
  } }
}

// The host's private transport is deliberately separate from the model bridge.
// Edits use fixed operations and exact parsed inputs. Never accept code, proof,
// approval, project or key location from the conversation.
export interface CollectionGateway extends ExploreTransport {
  capture?: CaptureTransport
  head?(id: string): Promise<import("./contract.ts").Entry<"exchange">>
  method(): Promise<{ text: string, hash: string }>
}

export function collectionGateway(open: () => Promise<Session>, project: string,
    privateKey: () => KeyObject): CollectionGateway {
  async function call(op: "capture" | "get" | "guide" | "explore_view" | "explore_control" | "explore_append",
      input: object, grant?: ExploreGrant) {
    let session: Session | undefined
    try {
      session = await open()
      const params = op === "guide" || op === "get" || op === "explore_view" ? input
        : grant && !grant.revoked ? sealEdit(project, privateKey(), op, input, grant)
        : invalid("The host invitation has ended.")
      const code = "return await tools[" + JSON.stringify(prefix + "mw_" + op) + "](" + JSON.stringify(params) + ")"
      const response = envelope.parse(await session.call("execute", { code }))
      if (response.status !== "completed")
        throw new MadeWellError("forbidden", "The gateway did not authorize the host edit.", "Check its approval status.")
      const res = result.parse(response.result)
      if (!res.ok || !res.data?.structuredContent || res.data.isError) {
        const info = applicationError.safeParse(res.ok ? res.data?.structuredContent : denied(res.error).structuredContent)
        if (info.success) {
          const { code, message, next, context } = info.data.error
          throw new MadeWellError(code as MadeWellError["code"], message, next, context)
        }
        throw new Error()
      }
      return res.data.structuredContent
    } catch (error) {
      if (error instanceof MadeWellError) throw error
      throw new MadeWellError("storage", "Executor did not confirm this call.", "Check the same request before continuing.")
    } finally {
      await session?.close().catch(() => {})
    }
  }
  return {
    async head(id) {
      const data = await call("get", commands.get.parse({ id }))
      if (data.id !== id || data.kind !== "exchange" || !Number.isSafeInteger(data.revision) || !data.data)
        return invalid("Unconfirmed exchange head.")
      return data as unknown as import("./contract.ts").Entry<"exchange">
    },
    async capture(input, grant) {
      const data = await call("capture", input, grant)
      if (data.requestId !== input.requestId || !Array.isArray(data.changes)) invalid("Missing recording receipt.")
      return data as unknown as Receipt
    },
    async method() {
      const [catalog, available] = await Promise.all([
        call("guide", {}), call("explore_view", { v: 1, mode: "capabilities" })
      ])
      const step = z.object({
        skill: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/u).max(64),
        from: z.enum(["built-in", "local"]), sha256: z.string().regex(/^[0-9a-f]{64}$/u)
      })
      const phases = z.array(z.object({ id: z.string(), steps: z.array(step).min(1) })).parse(catalog.phases)
      const phase = phases.find(p => p.id === "explore")
      if (!phase || phases.filter(p => p.id === "explore").length !== 1)
        return invalid("Expected a single configured Explore phase.")
      const hash = compositeMethodHash(phase.id, phase.steps)
      if (available.v !== 1 || available.requiresHostProof !== true ||
          !Array.isArray(available.writeModes) || !available.writeModes.includes("session") ||
          !Array.isArray(available.methodHashes) || !available.methodHashes.includes(hash)) {
        return invalid("The host and the configured Explore method do not match.")
      }
      const texts = new Map<string, string>()
      const parts: string[] = []
      for (const { skill, sha256 } of phase.steps) {
        if (!texts.has(skill)) {
          const guide = await call("guide", { name: skill })
          if (guide.name !== skill) return invalid("Unexpected Explore method.")
          texts.set(skill, z.string().min(1).parse(guide.text))
        }
        const part = texts.get(skill)!
        if (sha(part) !== sha256) return invalid("The Explore method changed mid-read.")
        parts.push(part)
      }
      const text = parts.join("\n\n")
      return { text, hash }
    },
    async view(input) {
      const data = await call("explore_view", commands.explore_view.parse(input))
      if (data.v !== 1 || ("inquiryId" in input && data.inquiryId !== input.inquiryId)) invalid("Unexpected Explore view.")
      return data as unknown as CapabilitiesReply | IndexReply | RecallReply
    },
    async control(input, grant) {
      const data = await call("explore_control", input, grant)
      if (data.v !== 1 || data.requestId !== input.requestId || !Number.isSafeInteger(data.revision) ||
          (input.action !== "open" && data.inquiryId !== input.inquiryId) ||
          data.state !== (input.action === "pause" ? "paused" : input.action === "close" ? "closed" : "active")) {
        invalid("Unconfirmed inquiry state.")
      }
      return data as unknown as ControlReply
    },
    async append(input, grant) {
      const data = await call("explore_append", input, grant)
      if (data.v !== 1 || data.requestId !== input.requestId || data.inquiryId !== input.inquiryId ||
          data.revision !== input.expectedRevision + 1 || typeof data.traceId !== "string") invalid("Unconfirmed passage.")
      return data as unknown as AppendReply
    }
  }
}

export function serveBridge(readOnly: boolean) {
  const gateway = bridge(memberSession, readOnly, { allowSession: !readOnly })
  const server = serveStdio(gateway.factory)
  const stop = () => { void gateway.close().finally(() => server.close()) }
  process.stdin.once("end", stop)
  process.once("SIGTERM", stop)
  process.once("SIGINT", stop)
}
