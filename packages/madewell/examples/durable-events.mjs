// Bind at the authenticated human ingress. The actor and agent tools never receive the credential.
import { bindDurableExplore } from "../dist/durable-events.js"
import { enrolledHost } from "./client-gateway.mjs"

/** @param {Omit<Parameters<typeof bindDurableExplore>[0], "enrollment">} host */
export default function operator(host) {
  return bindDurableExplore({ ...host, enrollment: enrolledHost() })
}
