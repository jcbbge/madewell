// Private Pi event binding. No commands, model tools or startup enrollment reads.
import { registerExploreEvents } from "../dist/pi-events.js"
import { enrolledHost } from "./client-gateway.mjs"

/** @param {Parameters<typeof registerExploreEvents>[0]} pi */
export default function observe(pi) {
  registerExploreEvents(pi, enrolledHost())
}
