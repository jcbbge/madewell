import { invalid } from "../src/store.ts"
import { checkPacket, type Preparation } from "./prepare.ts"

type Creator = { session: string, preparation: string }

/** Proposed host-side view. The caller must supply an explicit creator binding.
 * No pane inference, session creation, API invocation or completion flags. */
export function creatorView(packet: Preparation, creator?: Creator) {
  if (creator === undefined) return undefined
  checkPacket(packet)
  if (typeof creator.session !== "string" || !/^s-[a-f0-9]{32}$/.test(creator.session) || creator.preparation !== packet.digest) {
    return invalid("The creator binding does not match this preparation.", "Check the session and unit revision.")
  }
  return {
    session: creator.session, preparation: packet.digest, unit: { ...packet.selection.unit },
    missing: packet.gaps.length, execution: packet.execution,
    steps: packet.steps.map(({ skill }, i) => ({ number: i + 1, method: skill }))
  }
}
