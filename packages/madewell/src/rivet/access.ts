import { createHmac, timingSafeEqual } from "node:crypto"
import { UserError } from "rivetkit"
import { invalid, sha } from "../store.ts"

export type Role = "observer" | "agent" | "operator"
type Audience = Role | "journal"
type Ticket = { role: Audience, expires: number, signature: string }

export function identity(project: string, secret: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(project)) invalid("Choose a stable project key of 1 to 96 characters.")
  if (Buffer.byteLength(secret) < 32) invalid("A private Rivet service key of at least 32 bytes is required.")
  const sign = (key: string[], role: Audience, expires: number) =>
    createHmac("sha256", secret).update(JSON.stringify(["mw.v1", key, role, expires])).digest()
  return {
    project,
    scope: sha(JSON.stringify(["rivet", project])).slice(0, 24),
    ticket(key: string[], role: Audience): Ticket {
      const expires = Math.floor(Date.now() / 1000) + 60
      return { role, expires, signature: sign(key, role, expires).toString("hex") }
    },
    authenticate(key: string[], ticket: Ticket) {
      const deny = (): never => { throw new UserError("Made Well access denied.", { code: "forbidden" }) }
      if (key[0] !== project || !ticket || !Number.isSafeInteger(ticket.expires) || ticket.expires <= Date.now() / 1000 ||
        typeof ticket.signature !== "string" || !/^[a-f0-9]{64}$/.test(ticket.signature)) return deny()
      if (key.length === 1 ? !["observer", "agent", "operator"].includes(ticket.role) :
        key.length !== 2 || !/^wu_[0-9a-f]{32}$/.test(key[1]!) || ticket.role !== "journal") return deny()
      if (!timingSafeEqual(sign(key, ticket.role, ticket.expires), Buffer.from(ticket.signature, "hex"))) return deny()
      return { role: ticket.role, expires: ticket.expires }
    }
  }
}
export type Access = ReturnType<typeof identity>
export type Proof = ReturnType<Access["ticket"]>
