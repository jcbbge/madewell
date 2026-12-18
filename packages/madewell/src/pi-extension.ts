import { piRecording, looksSensitive } from "./pi-recording.ts"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import type { CollectionGateway } from "./executor.ts"
import { defaultGrant, exploreLabels, exploreRelations, type ExploreMode, type RecallReply } from "./explore.ts"
import { createExploreHost, extractVisibleText, formatEvidenceForContext, isAccessOrRetryPrompt,
  isExplicitStopOrPause, type PiMessage } from "./pi.ts"
import { fingerprint } from "./store.ts"

type Host = ReturnType<typeof createExploreHost>
export type Context = {
  hasUI: boolean
  isIdle(): boolean
  sessionManager: {
    getSessionId(): string
    getBranch(): { type: string, message?: PiMessage }[]
  }
  ui: {
    notify(message: string, severity?: "info" | "warning"): void
    confirm(title: string, detail: string): Promise<boolean>
    select(title: string, choices: string[]): Promise<string | undefined>
    editor(title: string, value: string): Promise<string | undefined>
    setStatus(key: string, value?: string): void
  }
}
type ResultEvent = {
  toolName: string, parentToolCallId?: string, isError: boolean, input: { code?: unknown }
}
const fragment = z.string().trim().min(1).max(280)
const offer = z.strictObject({
  madeWellFind: z.strictObject({
    speaker: z.enum(["operator", "guide", "reference"]),
    passage: z.string().min(1).max(1200), name: fragment.max(90), label: z.enum(exploreLabels),
    progress: fragment, context: fragment.optional(), observation: fragment.optional(),
    topics: z.array(fragment.max(60)).max(4).default([]),
    links: z.array(z.strictObject({
      rel: z.enum(exploreRelations), to: z.string().regex(/^tr_[a-f0-9]{32}$/)
    })).max(6).default([])
  })
})
const help = "Use /explore to talk, or add collect, keep, pause, resume, stop, status or return <inquiry> <trace>."
const ttl = 2 * 60 * 60 * 1000
const printable = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu, " ")
const problem = "Collection is off. Check the last receipt before resuming. No automatic backfill."
const proposal = [
  "The operator invited selected finds from this point on. A trusted host owns all writing.",
  "Only when something materially shifts, propose a passage using mcp__executor__execute with code exactly like",
  'return {"madeWellFind":{"speaker":"operator","passage":"exact current excerpt","name":"short name","label":"idea","progress":"what changed","topics":[],"links":[]}}',
  "Return a JSON literal only. Use the latest operator turn or previous finished guide response (speaker guide).",
  "Use reference for quoted material. Labels are " + exploreLabels.join(", ") + ". Optional context and observation are separate.",
  "Links use rel and an earlier trace ID as to. Link corrections with qualifies or corrects. Your links remain suggestions.",
  "Exclude private details, access checks and retries. Never invent a passage, issue the write, mention the mechanism unasked or repeat a rejected proposal."
].join(" ")

function readOffer(event: ResultEvent) {
  if (event.toolName !== "mcp__executor__execute" || event.parentToolCallId || event.isError ||
      typeof event.input.code !== "string" || event.input.code.length > 6000) return
  const match = /^return[ \t]+(\{[\s\S]+\})\s*;?\s*$/.exec(event.input.code.trim())
  if (!match || !match[1]!.includes('"madeWellFind"')) return
  try { return offer.parse(JSON.parse(match[1]!)).madeWellFind } catch { return }
}

// Reinforce an explicit size request at the moment of response. Keep the
// provider budget, actual message, history and the person's last word intact.
export function expressionHint(text: string) {
  const quick = /\b(?:quick (?:take|analysis|assessment|comparison|breakdown|answer|version)|briefly|keep it (?:brief|short)|(?:one|three|1|3) sentences?|just one thought|in a few words)\b/i
  if (!quick.test(text) || /\b(?:no(?:t)? (?:quick|brief|short)|full (?:treatment|report|analysis)|in detail|detailed (?:comparison|report))\b/i.test(text)) return ""
  return "The person requested brevity. Follow their size and format. Otherwise fit the key contrast and any material uncertainty in one to three sentences. Skip a table or follow-up unless requested. Stop there."
}

function feedback(message: string) {
  return { content: [{ type: "text", text: message }], details: { madeWell: true } }
}

/** One instance per interactive Pi extension. Nothing starts on load. No
 * exported model tool, prompt-file lookup, transcript sweep or second model. */
export function createPiWriter(transport: CollectionGateway, project: string) {
  const recording = piRecording(transport.capture, project)
  let host: Host | undefined
  let method = ""
  let epoch = 0
  let conversation = false
  let armed = ""
  let operator: string | undefined
  let guide: string | undefined
  let ticket: string | undefined
  let last = ""
  let seed = ""
  let busy = false
  let sending = false
  let offers = new Set<string>()
  let expiresAt = 0
  let session = ""
  const update = (ctx: Context, text?: string) => ctx.ui.setStatus("madewell-explore", text)

  function discard() {
    epoch++
    operator = guide = ticket = undefined
    conversation = false
    armed = seed = ""
    offers = new Set()
  }

  function boundary(ctx: Context) {
    recording.end(ctx)
    discard()
    host?.onSessionBoundary("leave")
    host = undefined
    method = last = session = ""
    if (ctx.hasUI) update(ctx)
  }

  function fresh(ctx: Context) {
    if (session && session !== ctx.sessionManager.getSessionId()) boundary(ctx)
    if (host?.status.state === "active" && (!host.status.grantActive || expiresAt <= Date.now())) {
      host.revoke()
      discard()
      update(ctx, "Explore · invitation ended")
    }
    return host?.status.state === "active" && host.status.grantActive
  }

  function invite(branch: string, mode: ExploreMode) {
    expiresAt = Date.now() + ttl
    return defaultGrant(false, { caller: "pi", branch, writeModes: [mode], expiresAt, sourceVerification: "trusted_event" })
  }

  async function interrupt(ctx: Context, close: boolean) {
    const active = host
    discard()
    const stopped = epoch
    update(ctx, close ? undefined : "Explore · paused")
    if (!active) { method = ""; update(ctx); return }
    try {
      if (close && active.status.state === "paused" && active.status.inquiryId) {
        // An explicit stop permits only closing the previously selected inquiry.
        active.authorize(invite(active.status.branch, "session"))
      }
      const result = await (close ? active.close() : active.pause())
      if (epoch === stopped && !result) ctx.ui.notify(problem, "warning")
    } catch {
      if (epoch === stopped) ctx.ui.notify(problem, "warning")
    } finally {
      if (epoch === stopped && close) { host = undefined; method = "" }
    }
  }

  async function select(ctx: Context, start: number) {
    // Read only on an explicit selection. Show the exact excerpt to the person
    // before sending anything. Text from an imported history is a reference.
    const rows = ctx.sessionManager.getBranch().slice(-40).reverse().flatMap(e => {
      const visible = e.type === "message" && e.message ? extractVisibleText(e.message) : null
      return visible ? [visible] : []
    }).slice(0, 8)
    if (!rows.length) return ctx.ui.notify("No visible messages to select.")
    const menu = rows.map((v, i) => (i + 1) + " · " + v.by + " · " + printable(v.text).slice(0, 84))
    const choice = await ctx.ui.select("Select one visible source", menu)
    if (choice === undefined || start !== epoch) return
    const row = rows[menu.indexOf(choice)]
    if (!row) return
    const text = await ctx.ui.editor("Keep just one exact passage", row.text)
    if (!text || start !== epoch) return
    if (!text.trim() || !row.text.includes(text) || row.text.indexOf(text) !== row.text.lastIndexOf(text) ||
        text.length > 4000 || isAccessOrRetryPrompt(text) || isExplicitStopOrPause(text)) {
      return ctx.ui.notify("Choose one unambiguous passage up to 4,000 characters. Access and stop messages are excluded.", "warning")
    }
    if (!await ctx.ui.confirm("Keep this selection in " + project + " for all project readers?", printable(text)) ||
        start !== epoch) return
    const config = await transport.method()
    if (start !== epoch || session !== ctx.sessionManager.getSessionId()) return
    const branch = fingerprint([session, randomUUID()])
    const selected = createExploreHost({ transport, branch, guideHash: config.hash, turnLimit: 2 })
    host = selected
    selected.authorize(invite(branch, "selected"))
    const receipt = await selected.open("selected")
    if (start !== epoch) return
    await selected.onMessageEnd({ message: { role: "user", content: text }, turnId: "selection" })
    const item = await selected.contribute({
      turnRef: "selection", passage: text, quotedReference: true, name: "Selected passage", label: "observation", topics: [],
      progress: "Explicit excerpt from a " + row.by + " message. Its selection implies no endorsement."
    })
    if (start !== epoch) return
    if (!item) throw new Error()
    last = receipt.inquiryId + " " + item.traceId
    await selected.close()
    if (start === epoch) {
      host = undefined
      ctx.ui.notify("Kept one reference. /explore return " + last)
    }
  }

  return {
    boundary,
    async recording(args: string, ctx: Context) {
      if (!ctx.hasUI) return
      fresh(ctx)
      if (/^(?:pause|stop)(?:\s|$)/.test(args.trim())) return this.command(args, ctx)
      if (host && /^(?:phase|record)\s+(?!explore\b)/.test(args.trim())) {
        return ctx.ui.notify("Stop the selected Explore collection first.")
      }
      const changed = await recording.command(args, ctx)
      if (!changed || host) return
      discard()
      method = ""
      if (changed === "explore") await this.command("", ctx)
    },
    async command(args: string, ctx: Context) {
      if (!ctx.hasUI) return
      fresh(ctx)
      const [action, inquiryId, trace, ...rest] = args.trim().split(/\s+/)
      if (action === "stop" || action === "pause") {
        await Promise.all([recording.interrupt(ctx, action), interrupt(ctx, action === "stop")])
        return
      }
      if (action === "status") {
        const s = host?.status
        return ctx.ui.notify([s?.grantActive ? "Collecting" : "Conversation only", s?.inquiryId,
          s ? "revision " + s.revision : "", last && "/explore return " + last].filter(Boolean).join(" · "))
      }
      if (busy || !ctx.isIdle()) return ctx.ui.notify("Wait for this turn to finish. Pause and stop remain available.")
      if (!["", "keep", "collect", "resume", "return"].includes(action!) || (action !== "return" && inquiryId)) {
        return ctx.ui.notify(help)
      }
      if (host && action !== "resume") return ctx.ui.notify("Stop the current collection first.")
      if (action === "resume" && (!host || host.status.state !== "paused")) return ctx.ui.notify("There is no paused collection here.")
      busy = true
      const start = epoch
      session = ctx.sessionManager.getSessionId()
      try {
        if (action === "") {
          const config = await transport.method()
          if (start === epoch && session === ctx.sessionManager.getSessionId()) {
            method = config.text
            conversation = true
            update(ctx, "Explore · conversation only")
          }
          return
        }
        if (action === "return") {
          if (!inquiryId || !/^inq_[0-9a-f]{32}$/.test(inquiryId) || !trace || !/^tr_[0-9a-f]{32}$/.test(trace) || rest.length) {
            return ctx.ui.notify(help)
          }
          const read = await transport.view({ v: 1, mode: "recall", inquiryId, anchor: trace }) as RecallReply
          if (start !== epoch) return
          const text = formatEvidenceForContext(read)
          if (!read.items.some(item => item.traceId === trace) || read.gaps.some(g => g.reason === "context_budget") ||
              Buffer.byteLength(text) > 16_384) return ctx.ui.notify("The qualified passage is incomplete or too large. Review its index.", "warning")
          const config = await transport.method()
          if (start !== epoch || session !== ctx.sessionManager.getSessionId()) return
          seed = [config.text, text].join("\n\n")
          ctx.ui.notify("One qualified trace is ready for your next turn. Collection is off.")
          return
        }
        if (action === "keep") return await select(ctx, start)
        if (!await ctx.ui.confirm(action === "resume" ? "Resume collecting?" : "Collect finds in " + project + "?",
          "All project readers can see selected passages from both speakers and guide observations. This branch only, up to two hours. /explore pause or stop anytime.") ||
            start !== epoch || session !== ctx.sessionManager.getSessionId()) return
        const config = await transport.method()
        if (start !== epoch || session !== ctx.sessionManager.getSessionId()) return
        method = config.text
        conversation = false
        seed = ""
        if (action === "resume" && host) {
          await host.resume(invite(host.status.branch, "session"))
        } else {
          const branch = fingerprint([session, randomUUID()])
          host = createExploreHost({ transport, branch, guideHash: config.hash, turnLimit: 2 })
          host.authorize(invite(branch, "session"))
          await host.open("session")
        }
        if (start === epoch && fresh(ctx)) {
          last = ""
          update(ctx, "Explore · collecting · " + host!.status.committedFindCount)
          ctx.ui.notify("Collecting selected finds. /explore pause or stop at any time.")
        }
      } catch {
        if (epoch === start) {
          boundary(ctx)
          ctx.ui.notify(problem, "warning")
        }
      } finally { busy = false }
    },
    async input(event: { source: string, text: string }, ctx: Context) {
      if (!ctx.hasUI) return
      await recording.input(event, ctx)
      const active = fresh(ctx)
      if (event.source !== "interactive") {
        armed = ""
        operator = ticket = undefined
        return
      }
      const stop = looksSensitive(event.text) ? "pause" : isExplicitStopOrPause(event.text)
      if (stop && (active || seed || conversation)) return interrupt(ctx, stop === "stop")
      if (active || seed || conversation) {
        operator = ticket = undefined
        armed = isAccessOrRetryPrompt(event.text) ? "" : event.text
      }
    },
    async message(event: { message: PiMessage }, ctx: Context) {
      await recording.message(event.message, ctx)
      if (!ctx.hasUI || !fresh(ctx) || !host || busy || host.status.mode !== "session") return
      const turn = extractVisibleText(event.message)
      if (!turn) return
      if (looksSensitive(turn.text)) return interrupt(ctx, false)
      if (turn.by === "operator") {
        ticket = operator = undefined
        if (!armed || turn.text !== armed) { armed = ""; guide = undefined; return }
        armed = ""
        ticket = randomUUID()
        operator = "operator-" + ticket
        offers.clear()
        await host.onMessageEnd({ message: event.message, turnId: operator })
      } else if (ticket && event.message.stopReason === "stop") {
        guide = "guide-" + ticket
        await host.onMessageEnd({ message: event.message, turnId: guide })
      }
    },
    context(event: { messages: PiMessage[] }, ctx: Context) {
      if (!ctx.hasUI) return
      const active = fresh(ctx)
      if (!((active && ticket && operator) || ((seed || conversation) && armed))) return
      const messages = [...event.messages]
      const index = messages.findLastIndex(m => m.role === "user")
      if (index < 0) return
      const current = extractVisibleText(messages[index]!)
      if (!current || (armed && current.text !== armed)) return
      const text = [
        seed || method, active ? proposal : "The operator chose conversation only. Make no writes.",
        expressionHint(current.text)
      ].filter(Boolean).join("\n\n")
      if (seed) { seed = ""; armed = "" }
      messages.splice(index, 0, { role: "user", content: [{ type: "text", text }], timestamp: Date.now() } as PiMessage)
      return { messages }
    },
    async result(event: ResultEvent, ctx: Context) {
      if (!ctx.hasUI || !fresh(ctx) || !host || !ticket || !operator || sending || busy) return
      const item = readOffer(event)
      if (!item) return
      const turnRef = item.speaker === "guide" ? guide : operator
      const key = fingerprint([turnRef, item.passage])
      if (!turnRef || offers.has(key) || offers.size >= 3) return feedback("No new eligible passage. Continue the conversation.")
      const start = epoch
      const current = host
      const index = offers.size
      offers.add(key)
      sending = true
      try {
        const receipt = await current.contribute({ ...item, turnRef, findIndex: index, quotedReference: item.speaker === "reference" })
        if (start !== epoch || !receipt) {
          if (start === epoch) { discard(); update(ctx, "Explore · unsaved gap"); ctx.ui.notify(problem, "warning") }
          return feedback("No confirmed find. Continue without writing.")
        }
        last = receipt.inquiryId + " " + receipt.traceId
        update(ctx, "Explore · collecting · " + current.status.committedFindCount)
        return feedback("Kept " + receipt.traceId + " in " + receipt.inquiryId)
      } catch {
        if (start === epoch && !current.status.grantActive) {
          discard()
          update(ctx, "Explore · unsaved gap")
          ctx.ui.notify(problem, "warning")
        }
        return feedback("No confirmed find. Only unique exact excerpts and valid links are eligible. Continue without retry.")
      } finally { sending = false }
    }
  }
}
