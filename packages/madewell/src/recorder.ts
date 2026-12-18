import { randomUUID } from "node:crypto"
import { captureSchema, type Capture, type RecordedPhase } from "./exchange.ts"
import type { Ref, Receipt } from "./contract.ts"
import { defaultGrant, type ExploreGrant } from "./explore.ts"
import { fingerprint, invalid, MadeWellError } from "./store.ts"

export type CaptureTransport = (request: Capture, grant: ExploreGrant) => Promise<Receipt>
type Prior = Exclude<Capture["event"], { action: "open" | "resume" }>
type WithoutPrior<E> = E extends Prior ? Omit<E, "previous"> : never

/** Host-only. Call begin after an operator accepts the named audience. Neither
 * construction nor recovery reads any surrounding conversation. Serialize
 * events at their source. Revoke synchronously at every branch boundary. */
export function createRecorder(send: CaptureTransport) {
  let grant: ExploreGrant | undefined
  let pausedBranch: string | undefined
  let prior: Ref | undefined
  let busy = false
  let epoch = 0
  let gap = false
  function revoke() {
    epoch++
    if (grant) grant.revoked = true
    grant = undefined
    pausedBranch = undefined
    busy = false
  }
  function active() {
    return !!grant && !grant.revoked && (grant.expiresAt ?? 0) > Date.now()
  }
  async function push(event: Capture["event"]) {
    if (busy || !active() || !grant) {
      if (busy) {
        gap = true
        revoke()
      }
      throw new MadeWellError(
        "invalid_state",
        "Recording is unavailable.",
        "Check the last confirmed revision before resuming."
      )
    }
    busy = true
    const started = epoch
    const key = randomUUID()
    try {
      const request = captureSchema.parse({ requestId: key, event })
      const ending = event.action === "stop" || event.action === "pause"
      // Ending immediately invalidates the live invitation, including any queued use.
      const permission = ending ? { ...grant } : grant
      if (ending) {
        grant.revoked = true
        grant = undefined
      }
      const receipt = await send(request, permission)
      if (started !== epoch) return
      const rows = receipt.changes.filter(c => c.kind === "exchange")
      const accepted = rows[0]
      const prev = event.action === "open" ? undefined : event.previous
      if (
        receipt.requestId !== key ||
        rows.length !== 1 ||
        !accepted ||
        !/^ex_[a-f0-9]{32}$/.test(accepted.id) ||
        (prev && accepted.id !== prev.id) ||
        accepted.revision !== (prev?.revision ?? 0) + 1
      )
        return invalid("Unconfirmed recording receipt.")
      pausedBranch = event.action === "pause" ? permission.branch : undefined
      prior = { id: accepted.id, revision: accepted.revision }
      return { ...prior }
    } catch (error) {
      if (started === epoch) {
        gap = true
        revoke()
      }
      if (error instanceof MadeWellError) throw error
      throw new MadeWellError(
        "storage",
        "Visible exchange has an unconfirmed event.",
        "Check the last receipt. No automatic backfill."
      )
    } finally {
      if (started === epoch) busy = false
    }
  }
  return {
    get status() {
      return { active: active(), paused: !!pausedBranch, busy, gap, latest: prior && { ...prior } }
    },
    revoke,
    async begin(input: { phase: RecordedPhase; anchor?: Ref } | { resume: Ref }, expiresAt: number) {
      if (busy || active()) return invalid("End the current recording first.")
      revoke()
      gap = false
      prior = "resume" in input ? { ...input.resume } : undefined
      grant = defaultGrant(false, {
        branch: fingerprint(randomUUID()),
        writeModes: ["session"],
        expiresAt,
        sourceVerification: "trusted_event"
      })
      return push("resume" in input ? { action: "resume", previous: input.resume } : { action: "open", ...input })
    },
    async append(event: WithoutPrior<Prior>) {
      if (!prior) return invalid("Confirm a new recording or resume an existing exchange.")
      // An explicit stop after pausing closes the same branch without an intervening resume.
      if (event.action === "stop" && pausedBranch && !busy && !grant) {
        grant = defaultGrant(false, {
          branch: pausedBranch,
          writeModes: ["session"],
          expiresAt: Date.now() + 20000,
          sourceVerification: "trusted_event"
        })
        pausedBranch = undefined
      }
      return push({ ...event, previous: prior })
    }
  }
}
