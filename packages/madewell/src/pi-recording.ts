import { looksSensitive } from "./visible-privacy.ts"
export { looksSensitive } from "./visible-privacy.ts"
import type { Ref } from "./contract.ts"
import type { Context } from "./pi-extension.ts"
import { phases, type RecordedPhase } from "./exchange.ts"
import { extractVisibleText, isAccessOrRetryPrompt, isExplicitStopOrPause, type PiMessage } from "./pi.ts"
import { createRecorder, type CaptureTransport } from "./recorder.ts"

const help =
  "Use /madewell record <explore|discovery|delivery|landing> [id@revision], phase <name> [id@revision], link <id@revision>, status, pause, resume <exchange@revision> or stop."
const gap = "Recording is off. Check the last confirmed exchange revision before resuming. No automatic backfill."
const reference = (value?: string): Ref | undefined => {
  const m = /^((?:art|inq|tr|dis|wu|adr|ex|dl)_[a-f0-9]{32})@([1-9]\d*)$/.exec(value ?? "")
  return m && Number.isSafeInteger(Number(m[2])) ? { id: m[1]!, revision: Number(m[2]) } : undefined
}
const print = (r?: Ref) => (r ? r.id + "@" + r.revision : "")
export function piRecording(send: CaptureTransport | undefined, project: string) {
  let recorder = send ? createRecorder(send) : undefined
  let epoch = 0
  let session = ""
  let armed = ""
  let awaiting = false
  let confirming = false
  let phase: RecordedPhase | undefined
  const clear = () => {
    armed = ""
    awaiting = false
  }
  const render = (ctx: Context) => {
    const s = recorder?.status
    if (ctx.hasUI)
      ctx.ui.setStatus(
        "madewell-recording",
        s?.active ? "Recording · " + (phase ?? "resumed") + " · " + (s.latest?.revision ?? "") : undefined
      )
  }
  function end(ctx: Context) {
    epoch++
    clear()
    confirming = false
    session = ""
    phase = undefined
    recorder?.revoke()
    recorder = send ? createRecorder(send) : undefined
    render(ctx)
  }
  function fresh(ctx: Context) {
    if (session && (session !== ctx.sessionManager.getSessionId() || !ctx.hasUI)) end(ctx)
    return !!recorder?.status.active
  }
  function warn(ctx: Context) {
    clear()
    recorder?.revoke()
    render(ctx)
    ctx.ui.notify([gap, print(recorder?.status.latest)].filter(Boolean).join(" "), "warning")
  }
  async function interrupt(ctx: Context, action: "pause" | "stop") {
    epoch++
    confirming = false
    clear()
    const active = fresh(ctx)
    const current = recorder
    if (!current || (!active && !(action === "stop" && current.status.paused))) {
      render(ctx)
      return
    }
    const start = epoch
    if (current.status.busy) return warn(ctx)
    const finished = current.append({ action })
    render(ctx)
    try {
      const receipt = await finished
      if (start === epoch && receipt)
        ctx.ui.notify("Recording " + (action === "pause" ? "paused" : "stopped") + " · " + print(receipt))
    } catch {
      if (start === epoch) warn(ctx)
    }
  }
  return {
    end,
    interrupt,
    fresh,
    async command(args: string, ctx: Context) {
      if (!ctx.hasUI) return
      const active = fresh(ctx)
      const [action, name, ref, ...extra] = args.trim().split(/\s+/)
      if (action === "stop" || action === "pause") {
        await interrupt(ctx, action)
        return
      }
      if (action === "status") {
        render(ctx)
        ctx.ui.notify(
          [
            active ? "Recording" : recorder?.status.paused ? "Recording paused" : "Recording off",
            phase,
            print(recorder?.status.latest),
            recorder?.status.gap ? "Unconfirmed event" : ""
          ]
            .filter(Boolean)
            .join(" · ")
        )
        return
      }
      if (!recorder) return ctx.ui.notify("This host has no recording adapter.", "warning")
      if (confirming || recorder.status.busy || !ctx.isIdle())
        return ctx.ui.notify("Wait for this turn to finish. Pause and stop remain available.")
      const anchor = reference(action === "link" ? name : ref)
      const resume = action === "resume" ? reference(name) : undefined
      const selected = phases.find(p => p === name)
      if (
        extra.length ||
        (ref && (!anchor || action === "link" || action === "resume")) ||
        anchor?.id.startsWith("ex_") ||
        !(action === "resume"
          ? resume?.id.startsWith("ex_")
          : action === "link"
            ? anchor
            : (action === "record" || action === "phase") && selected)
      )
        return ctx.ui.notify(help)
      if (active !== (action === "link" || action === "phase"))
        return ctx.ui.notify(
          active ? "Recording is active. Use phase, link, pause or stop." : "Start or resume a recording first."
        )
      const start = epoch
      session = ctx.sessionManager.getSessionId()
      const same = () => start === epoch && session === ctx.sessionManager.getSessionId() && ctx.hasUI
      confirming = true
      clear()
      try {
        if (
          !active &&
          (!(await ctx.ui.confirm(
            "Record " + (resume ? print(resume) : selected) + " in " + project + "?",
            "All project readers can read the next visible user turns and final replies for replay. This branch only for up to two hours. No prior messages, tools or private reasoning. /madewell pause or stop at any time."
          )) ||
            !same())
        )
          return
        const receipt = resume
          ? await recorder.begin({ resume }, Date.now() + 7200000)
          : action === "record"
            ? await recorder.begin({ phase: selected!, anchor }, Date.now() + 7200000)
            : action === "phase"
              ? await recorder.append({ action, phase: selected!, anchor })
              : await recorder.append({ action: "link", anchor: anchor! })
        if (!receipt || !same()) return
        if (action !== "link") phase = selected
        render(ctx)
        ctx.ui.notify("Recording · " + print(receipt) + " · /madewell stop")
        return selected
      } catch {
        if (same()) warn(ctx)
      } finally {
        if (start === epoch) confirming = false
      }
    },
    async input(event: { source: string; text: string }, ctx: Context) {
      clear()
      if (event.source !== "interactive") return
      const stop = isExplicitStopOrPause(event.text)
      if (stop || looksSensitive(event.text)) {
        if (confirming || fresh(ctx)) await interrupt(ctx, stop ?? "pause")
        return
      }
      if (!fresh(ctx)) {
        if (session) render(ctx)
        return
      }
      if (!confirming && !isAccessOrRetryPrompt(event.text)) armed = event.text
    },
    async message(message: PiMessage, ctx: Context) {
      if (!fresh(ctx) || !recorder || confirming) return
      const text = extractVisibleText(message)
      if (!text) {
        if (
          message.role === "user" ||
          message.aborted ||
          message.isError ||
          message.stopReason === "error" ||
          message.stopReason === "aborted"
        )
          clear()
        return
      }
      if (text.by === "operator") {
        const accepted = armed && armed === text.text
        clear()
        if (!accepted) return
        awaiting = true
      } else {
        if (!awaiting || message.stopReason !== "stop") return
        awaiting = false
      }
      if (looksSensitive(text.text)) return interrupt(ctx, "pause")
      const start = epoch
      try {
        await recorder.append({ action: "turn", ...text })
        if (start === epoch) render(ctx)
      } catch {
        if (start === epoch) warn(ctx)
      }
    }
  }
}
