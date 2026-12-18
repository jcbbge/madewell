import type { Entry, Ref, Receipt } from "./contract.ts"
import { captureSchema, visible, type Capture } from "./exchange.ts"
import { defaultGrant } from "./explore.ts"
import { exploreIntent } from "./explore-intent.ts"
import { isExplicitStopOrPause } from "./pi.ts"
import { looksSensitive } from "./visible-privacy.ts"
import type { CaptureTransport } from "./recorder.ts"
import { fingerprint, invalid, MadeWellError, sha } from "./store.ts"

export type SessionGateway = {
  method(): Promise<{ text: string, hash: string }>
  capture: CaptureTransport
  head?(id: string): Promise<Entry<"exchange">>
}
export type VisibleEvent =
  | { id: string, by: "operator", source: "interactive", text: string }
  | { id: string, by: "guide", replyTo: string, final: true, text: string }

export type ExploreCursor = {
  v: 1
  origin: string
  branch: string
  expiresAt: number
  guideHash: string
  exchange?: Ref
  inquiry?: Ref
  state: "opening" | "active" | "paused" | "closed" | "gap"
  awaiting?: string
  seen: Record<string, string>
  pending?: { key: string, hash: string, requestId: string, action: Capture["event"]["action"] }
}

export type ExploreOptions = {
  /** A host-chosen stable project, conversation and branch identifier. */
  origin: string
  connect: () => Promise<SessionGateway>
  cursor?: ExploreCursor
  checkpoint?: (cursor: ExploreCursor) => void
}

const lifetime = 2 * 60 * 60 * 1000
const digest = (value: string) => fingerprint(["explore-event-v1", value])

function confirmed(receipt: Receipt, kind: "exchange" | "inquiry" | "artifact", prior?: Ref): Ref {
  const rows = receipt.changes.filter(c => c.kind === kind)
  const row = rows[0]
  const prefix = { exchange: "ex", inquiry: "inq", artifact: "art" }[kind]
  if (rows.length !== 1 || !row || !new RegExp("^" + prefix + "_[0-9a-f]{32}$").test(row.id) ||
      row.revision !== (prior?.revision ?? 0) + 1 || (prior && row.id !== prior.id))
    return invalid("Unexpected " + kind + " receipt.")
  return { id: row.id, revision: row.revision }
}

/** Bind only trusted, original user submissions and completed visible answers.
 * A guide read, message history or model-proposed call is never an event source. */
export function createExploreSession(options: ExploreOptions) {
  if (!options.origin.trim()) return invalid("Identify the host conversation.")
  const origin = digest(options.origin)
  let cursor = options.cursor && structuredClone(options.cursor)
  if (cursor && (cursor.v !== 1 || cursor.origin !== origin)) return invalid("Wrong Explore branch.")
  let gateway: SessionGateway | undefined
  let method = ""
  let ended = false
  let queue = Promise.resolve()
  if (cursor?.pending || cursor?.state === "opening") cursor = { ...cursor, state: "gap", awaiting: undefined }
  let interrupted = 0
  const snapshot = () => cursor && structuredClone(cursor)
  function save(next: ExploreCursor) {
    if (ended) return
    cursor = next
    options.checkpoint?.(structuredClone(next))
  }

  async function send(current: ExploreCursor, event: Capture["event"], key: string, hash: string) {
    gateway ??= await options.connect()
    if (ended) return
    const requestId = fingerprint([origin, current.branch, key, event.action])
    const input = captureSchema.parse({ requestId, event })
    const grant = defaultGrant(false, {
      branch: current.branch, writeModes: ["session"], expiresAt: current.expiresAt,
      sourceVerification: "trusted_event", suggestedLinks: true
    })
    const pending = { key, hash, requestId, action: event.action }
    save({ ...current, state: "gap", pending })
    const epoch = interrupted
    let receipt: Receipt
    try {
      receipt = await gateway.capture(input, grant)
    } catch (error) {
      // One retry of exactly the same immutable request while the operator
      // invitation is still live. Never repeat a denial or replay old text.
      if (ended || interrupted !== epoch || current.expiresAt <= Date.now() ||
          !(error instanceof MadeWellError) || !["busy", "storage"].includes(error.code)) throw error
      receipt = await gateway.capture(input, grant)
    }
    if (ended) return
    if (receipt.requestId !== requestId) return invalid("Unconfirmed Explore receipt.")
    const exchange = confirmed(receipt, "exchange", current.exchange)
    const changed = receipt.changes.some(c => c.kind === "inquiry")
    if (event.action === "turn") confirmed(receipt, "artifact")
    const inquiry = changed || event.action !== "turn"
      ? confirmed(receipt, "inquiry", current.inquiry)
      : current.inquiry
    if (!inquiry) return invalid("Unlinked Explore receipt.")
    save({ ...current, exchange, inquiry, pending: undefined,
      seen: event.action === "open" ? current.seen : { ...current.seen, [key]: hash },
      state: event.action === "pause" ? "paused" : event.action === "stop" ? "closed" : "active" })
  }

  async function reconcile(current: ExploreCursor) {
    if (!current.pending || !current.exchange) return current
    gateway ??= await options.connect()
    if (!gateway.head) return invalid("Review the missing event receipt before resuming.")
    const head = await gateway.head(current.exchange.id)
    if (head.id !== current.exchange.id || head.kind !== "exchange" || head.data.branch !== current.branch ||
        !head.data.inquiry || head.data.inquiry.id !== current.inquiry?.id)
      return invalid("The original inquiry could not be verified.")
    if (head.revision === current.exchange.revision) return { ...current, pending: undefined }
    if (head.revision !== current.exchange.revision + 1 || head.data.receiptHash !== sha(current.pending.requestId) ||
        head.data.action !== current.pending.action)
      return invalid("Another event advanced the exchange. Review its receipt.")
    return {
      ...current, exchange: { id: head.id, revision: head.revision }, inquiry: head.data.inquiry,
      state: head.data.state === "closed" ? "closed" as const : "gap" as const,
      seen: { ...current.seen, [current.pending.key]: current.pending.hash }, pending: undefined
    }
  }

  async function processEvent(event: VisibleEvent) {
    if (ended || !event.id?.trim() || !event.text?.trim()) return
    if (event.by === "operator" ? event.source !== "interactive"
      : event.by !== "guide" || event.final !== true || !event.replyTo) return
    const key = digest(event.id)
    const hash = fingerprint(event)
    if (cursor?.seen[key]) {
      if (cursor.seen[key] !== hash) return invalid("A visible event ID changed.")
      return
    }
    if (event.by === "guide" && (!cursor?.awaiting || cursor.awaiting !== digest(event.replyTo))) return
    const intent = event.by === "operator" ? exploreIntent(event.text) ?? isExplicitStopOrPause(event.text) : undefined
    const sensitive = looksSensitive(event.text)
    if (cursor?.state === "gap" && !cursor.exchange && cursor.pending?.action === "open") {
      // Recover a lost open only from the same original host event.
      if (cursor.pending.key !== key || cursor.pending.hash !== hash || cursor.expiresAt <= Date.now()) return
      cursor = undefined
    }
    if (!cursor || cursor.state === "closed") {
      if (intent !== "start" || sensitive) return
      // Reject invalid first events before creating an empty linked exchange.
      if (!visible.safeParse(event.text).success) return invalid("Expected a complete visible turn up to 256 KiB.")
      gateway ??= await options.connect()
      const guide = await gateway.method()
      if (ended) return
      method = guide.text
      const initial: ExploreCursor = {
        v: 1, origin, branch: fingerprint([origin, key]), expiresAt: Date.now() + lifetime,
        guideHash: guide.hash, state: "opening", seen: { ...cursor?.seen }
      }
      await send(initial, { action: "open", phase: "explore", explore: { guideHash: guide.hash } }, key, hash)
    }
    if (ended || !cursor?.exchange) return
    if (cursor.state === "gap" && cursor.pending && intent === "resume" && !sensitive) {
      const recovered = await reconcile(cursor)
      if (ended) return
      save(recovered)
      if (recovered.state === "closed") return
    }
    const previous = cursor.exchange!
    if (intent === "resume" && (cursor.state === "paused" || cursor.state === "gap") && !sensitive) {
      gateway ??= await options.connect()
      const guide = await gateway.method()
      if (guide.hash !== cursor.guideHash) return invalid("The archived Explore method has changed.")
      method = guide.text
      await send({ ...cursor, awaiting: undefined, branch: fingerprint([origin, key]),
        expiresAt: Date.now() + lifetime }, { action: "resume", previous }, key, hash)
    } else if (cursor.state === "active" || (cursor.state === "paused" && intent === "stop")) {
      if (cursor.expiresAt <= Date.now()) {
        save({ ...cursor, state: "gap", awaiting: undefined })
        return
      }
      if (sensitive || intent === "private" || intent === "pause" || intent === "stop") {
        await send({ ...cursor, awaiting: undefined },
          { action: intent === "stop" ? "stop" : "pause", previous }, key, hash)
      } else {
        await send({ ...cursor, awaiting: event.by === "operator" ? key : undefined },
          { action: "turn", previous, by: event.by, text: event.text }, key, hash)
      }
    } else return
  }

  return {
    get status() { return ended ? undefined : snapshot() },
    get guide() { return !ended && cursor?.state === "active" ? method : "" },
    /** A bound host lost a receipt upstream, or a final visible answer was unverifiable. */
    gap() {
      interrupted++
      if (cursor?.state === "active") save({ ...cursor, awaiting: undefined, state: "gap" })
    },
    revoke() { ended = true; method = ""; gateway = undefined },
    accept(event: VisibleEvent) {
      const input = structuredClone(event)
      if (event.by === "operator" && event.source === "interactive" &&
          (["pause", "private", "stop"].includes(exploreIntent(event.text) ?? "") || looksSensitive(event.text)))
        interrupted++
      const next = queue.then(() => processEvent(input)).catch(error => {
        if (!ended && cursor && cursor.state !== "closed")
          save({ ...cursor, state: "gap", awaiting: undefined })
        throw error instanceof MadeWellError ? error : new MadeWellError(
          "storage", "Explore could not confirm recording.", "Review the last confirmed receipt.")
      })
      queue = next.catch(() => {})
      return next
    }
  }
}
