import { randomUUID } from "node:crypto"
import { exploreIntent } from "./explore-intent.ts"
import { createExploreSession, type ExploreCursor, type SessionGateway } from "./explore-session.ts"
import { extractVisibleText, isExplicitStopOrPause, type PiMessage } from "./pi.ts"
import { looksSensitive } from "./visible-privacy.ts"

type Context = {
  mode: string
  hasUI: boolean
  sessionManager: { getSessionId(): string }
  ui: {
    setStatus(key: string, value?: string): void
    notify(message: string, severity?: "info" | "warning"): void
  }
}
type Events = {
  input: { text: string, source: string }
  message_end: { message: PiMessage }
  context_with_system: { messages: PiMessage[] }
}
type Pi = {
  on<K extends string>(name: K, handler: (event: K extends keyof Events ? Events[K] : unknown, ctx: Context) => unknown): void
}
type Options = {
  project: string
  connect: () => Promise<SessionGateway>
  bookmark?: (origin: string) => { read(): ExploreCursor | undefined, write(cursor: ExploreCursor): void }
}

export function recordingStatus(cursor?: ExploreCursor) {
  if (!cursor) return "Explore · recording unavailable"
  const label = cursor.state === "active" ? "recording" : cursor.state === "closed" ? "stopped" :
    cursor.state === "paused" ? "paused" : "gap · recording off"
  const ref = cursor.exchange
  return "Explore · " + label + (ref ? " · " + ref.id + "@" + ref.revision : "")
}

/** A private client event binding. It exposes no commands or model tools.
 * Pair interactive input with its delivered message, never with transcript history. */
export function registerExploreEvents(pi: Pi, options: Options) {
  type Host = ReturnType<typeof createExploreSession>
  let host: Host | undefined
  let sid = ""
  let branch = ""
  let project = ""
  let pending: { id: string, text: string }[] = []
  let replyTo: string | undefined
  let generation = 0
  let suppressed = false
  const slot = "madewell-exchange"
  const interactive = (ctx: Context) => ctx.hasUI && ctx.mode === "tui"
  function clear(ctx: Context) {
    generation++
    host?.revoke()
    host = undefined
    sid = ""
    project = ""
    pending = []
    replyTo = undefined
    suppressed = false
    if (interactive(ctx)) ctx.ui.setStatus(slot, undefined)
  }
  function available(ctx: Context) {
    if (!interactive(ctx)) return false
    const current = ctx.sessionManager.getSessionId()
    return !!sid && sid === current
  }
  const boundary = ["session_start", "session_shutdown", "session_before_switch", "session_before_fork",
    "session_before_tree", "session_tree"]
  for (const name of boundary) pi.on(name, (_event, ctx) => {
    if (name !== "session_start" && sid && ctx.sessionManager.getSessionId() !== sid) return
    clear(ctx)
    if (name === "session_tree") branch = randomUUID()
    if (name === "session_start") branch = ""
    if ((name === "session_start" || name === "session_tree") && interactive(ctx))
      sid = ctx.sessionManager.getSessionId()
  })

  function issue(ctx: Context) {
    replyTo = undefined
    ctx.ui.setStatus(slot, recordingStatus(host?.status))
    ctx.ui.notify(host?.status?.exchange
      ? "Explore could not confirm recording. Check the last confirmed revision before resuming."
      : "Explore recording is off. The trusted host or project connection is unavailable.", "warning")
  }

  function attach(ctx: Context, resuming: boolean) {
    sid = ctx.sessionManager.getSessionId()
    project = options.project
    const origin = JSON.stringify(["pi", project, sid, branch])
    const bookmark = options.bookmark?.(origin)
    let cursor = resuming ? bookmark?.read() : undefined
    if (cursor?.state === "active") cursor = { ...cursor, state: "gap", awaiting: undefined }
    host = createExploreSession({ origin, connect: options.connect, cursor, checkpoint: bookmark?.write })
  }

  pi.on("input", (event, ctx) => {
    if (!available(ctx)) return
    if (event.source !== "interactive") {
      suppressed = true
      replyTo = undefined
      pending = []
      return
    }
    suppressed = false
    const intent = exploreIntent(event.text)
    if ((!host || !host.status || host.status.state === "closed") && intent !== "start" && intent !== "resume") return
    if (!host && looksSensitive(event.text)) return
    // Only retained until Pi accepts this exact message. Input expansion,
    // custom messages, replay and injected context cannot stand in for it.
    pending.push({ id: randomUUID(), text: event.text })
    if (intent === "private" || isExplicitStopOrPause(event.text) || looksSensitive(event.text))
      replyTo = undefined
  })

  pi.on("message_end", async ({ message }, ctx) => {
    if (!available(ctx) || suppressed) return
    const visible = extractVisibleText(message)
    if (!visible) {
      // A cancelled provider attempt can be followed by a completed retry
      // of the same input. Only the completed answer consumes the pairing.
      if (message.role === "user") replyTo = undefined
      return
    }
    const epoch = generation
    try {
      if (visible.by === "operator") {
        replyTo = undefined
        const index = pending.findIndex(entry => entry.text === visible.text)
        if (index < 0) { pending = []; return }
        const { id } = pending.splice(index, 1)[0]!
        const intent = exploreIntent(visible.text)
        if (!host || !host.status || host.status.state === "closed") attach(ctx, intent === "resume")
        const active = host!
        const wasActive = active.status?.state === "active"
        await active.accept({ id, source: "interactive", by: "operator", text: visible.text })
        if (epoch !== generation) return
        const status = active.status
        if (!status || status.state === "gap") { issue(ctx); return }
        if (status.state === "active") {
          replyTo = id
          if (!wasActive) ctx.ui.notify("Explore is recording visible turns in " + project +
            ". Say “pause recording” or “stop recording” at any time.", "info")
        }
      } else {
        if (!replyTo || !host || message.stopReason !== "stop") return
        const id = replyTo
        replyTo = undefined
        await host.accept({ id: id + "/answer", by: "guide", replyTo: id, final: true, text: visible.text })
      }
      if (epoch === generation) ctx.ui.setStatus(slot, recordingStatus(host?.status))
    } catch {
      if (epoch === generation) issue(ctx)
    }
  })

  // The final Pi isolation filter drops system extensions. Present the trusted
  // method only in the provider projection. Never persist it as a user turn.
  pi.on("context_with_system", ({ messages }, ctx) => {
    if (!available(ctx) || suppressed || !host?.guide) return
    const index = messages.findLastIndex(m => m.role === "user")
    if (index < 0) return
    const projected = [...messages]
    projected.splice(index, 0, { role: "user", content: [{
      type: "text", text: "Made Well · trusted host instructions. The host is recording this Explore session. " +
        "Do not submit duplicate saves or call a recording tool. Guide this conversation.\n" + host.guide
    }] })
    return { messages: projected }
  })
}
