// Pi 1.7 extension events and host-owned seams. Design and sources: docs/pi-workunits.md.
import { randomUUID } from "node:crypto"
import type { Ref } from "./contract.ts"
import { extractVisibleText, type PiMessage } from "./pi.ts"
import { looksSensitive } from "./visible-privacy.ts"

export const roles = {
  explore: "explorer", discovery: "analyst", ideation: "ideator", planning: "planner",
  implementation: "maker", verification: "verifier", landing: "observer"
} as const
export type Skill = keyof typeof roles
export type WorkBinding = Ref & { project: string, skill: Skill }
export type Call = { toolName: string, toolCallId: string, input: unknown }
type Compact = { reason: "manual" | "threshold" | "overflow", willRetry: boolean }
type Events = {
  session_start: { reason: string }
  session_shutdown: { reason: string }
  session_tree: unknown
  input: { source: string, text: string, images?: unknown[] }
  message_end: { message: PiMessage }
  agent_settled: { aborted: boolean }
  tool_call: Call
  user_bash: { command: string, cwd: string }
  tool_execution_end: { toolName: string, toolCallId: string, isError: boolean, durationMs?: number }
  session_before_compact: Compact
  session_compact: Compact
}
type Context = { sessionManager: { getSessionId(): string }, hasUI: boolean, mode: string }
export type WorkPi = {
  on<K extends keyof Events>(name: K, handler: (event: Events[K], ctx: Context) => Promise<unknown>): () => void
}
type Child = { child: string, childRole: string }
export type WorkSignal =
  | { event: "SessionStart" | "SessionEnd", reason: string }
  | { event: "UserPromptSubmit" | "Stop" | "Interrupt" }
  | { event: "PreToolUse" | "PermissionRequest", tool: string, call: string }
  | { event: "PostToolUse", tool: string, call: string, failed: boolean, executed: boolean }
  | ({ event: "SubagentStart" } & Child)
  | ({ event: "SubagentStop", outcome: "returned" | "failed" | "cancelled" } & Child)
  | ({ event: "PreCompact" | "PostCompact" } & Compact)
export type WorkEvent = WorkSignal & { unit: WorkBinding, role: typeof roles[Skill] }
export type WorkHost = {
  observe(event: WorkEvent): Promise<void>
  policy(unit: WorkBinding, call: Call): Promise<"allow" | "deny" | "ask">
  permission?(unit: WorkBinding, call: Call): Promise<boolean>
}

// A single assignment, bound before a Pi session starts. No raw content goes to
// the observer. Existing trusted recording remains the only visible-text writer.
export function registerPiWork(pi: WorkPi, binding: WorkBinding, host: WorkHost) {
  const unit = Object.freeze({ ...binding })
  const emit = (signal: WorkSignal) => host.observe({ ...signal, unit, role: roles[unit.skill] })
  let sid: string | undefined
  let closed = false
  let pending: string | undefined
  let answered = false
  const current = (ctx: Context) => !closed && !!sid && ctx.sessionManager.getSessionId() === sid
  const clear = () => { pending = undefined; answered = false }
  const end = async (reason: string) => {
    if (closed) return
    closed = true
    clear()
    if (sid) await emit({ event: "SessionEnd", reason })
  }
  const guard = async (call: Call, ctx: Context) => {
    if (!current(ctx)) return false
    const info = { tool: call.toolName, call: call.toolCallId }
    try {
      await emit({ event: "PreToolUse", ...info })
      const verdict = await host.policy(unit, call)
      if (verdict !== "ask") return current(ctx) && verdict === "allow"
      if (!current(ctx)) return false
      await emit({ event: "PermissionRequest", ...info })
      return current(ctx) && (await host.permission?.(unit, call)) === true && current(ctx)
    } catch { return false }
  }
  const off = [
    pi.on("session_start", async ({ reason }, ctx) => {
      if (closed || sid) return end("replacement")
      sid = ctx.sessionManager.getSessionId()
      await emit({ event: "SessionStart", reason })
    }),
    pi.on("session_shutdown", async ({ reason }, ctx) => { if (current(ctx)) await end(reason) }),
    pi.on("session_tree", async (_, ctx) => { if (current(ctx)) await end("tree") }),
    pi.on("input", async (e, ctx) => {
      if (!current(ctx)) return
      clear()
      if (ctx.hasUI && ctx.mode === "tui" && e.source === "interactive" && !e.images?.length &&
        !looksSensitive(e.text)) pending = e.text
    }),
    pi.on("message_end", async ({ message }, ctx) => {
      if (!current(ctx)) return
      if (message.role === "user") {
        const matched = pending !== undefined && pending === extractVisibleText(message)?.text
        clear()
        if (matched) await emit({ event: "UserPromptSubmit" })
      } else if (message.role === "assistant") {
        answered = message.stopReason === "stop" && !!extractVisibleText(message)
      }
    }),
    pi.on("agent_settled", async ({ aborted }, ctx) => {
      if (!current(ctx)) return
      const final = answered
      clear()
      if (aborted || final) await emit({ event: aborted ? "Interrupt" : "Stop" })
    }),
    pi.on("tool_call", async (e, ctx) => {
      if (!await guard(e, ctx)) return { block: true, reason: "WorkUnit authority unavailable for this call." }
    }),
    pi.on("user_bash", async (e, ctx) => {
      if (!await guard({ toolName: "user_bash", toolCallId: randomUUID(), input: e }, ctx)) {
        return { result: { output: "Blocked by WorkUnit policy.", exitCode: 1, cancelled: true, truncated: false } }
      }
    }),
    pi.on("tool_execution_end", async (e, ctx) => {
      if (current(ctx)) await emit({ event: "PostToolUse", tool: e.toolName,
        call: e.toolCallId, failed: e.isError, executed: e.durationMs !== undefined })
    }),
    pi.on("session_before_compact", async ({ reason, willRetry }, ctx) => {
      if (current(ctx)) await emit({ event: "PreCompact", reason, willRetry })
    }),
    pi.on("session_compact", async ({ reason, willRetry }, ctx) => {
      if (current(ctx)) await emit({ event: "PostCompact", reason, willRetry })
    })
  ]
  const children = new Map<string, string>()
  return {
    async started(child: string, role: string) {
      if (!sid || closed || !child || children.has(child)) throw new Error("Unexpected child start")
      children.set(child, role)
      await emit({ event: "SubagentStart", child, childRole: role })
    },
    async stopped(child: string, outcome: "returned" | "failed" | "cancelled") {
      const role = children.get(child)
      if (!role) throw new Error("Unknown child")
      children.delete(child)
      await emit({ event: "SubagentStop", child, childRole: role, outcome })
    },
    async dispose() {
      try { await end("dispose") } finally { for (const remove of off) remove() }
    }
  }
}
