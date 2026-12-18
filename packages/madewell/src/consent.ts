import { createPublicKey, sign, verify, type KeyObject } from "node:crypto"
import { z } from "zod"
import { commands } from "./contract.ts"
import { defaultGrant, type ExploreGrant } from "./explore.ts"
import { fingerprint, MadeWellError } from "./store.ts"

export type CollectionOp = "capture" | "explore" | "explore_control" | "explore_append"
const windowMs = 20_000
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const seal = z.strictObject({
  key: digest, branch: digest, mode: z.enum(["selected", "session"]),
  issued: z.int().positive(), expires: z.int().positive(),
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/)
})
type Statement = Omit<z.infer<typeof seal>, "signature">
const extra = { hostProof: seal.optional().describe("Reserved for a confirmed host edit. Never supply this field from a model.") }
// A transport attachment only. The business schemas, receipts and stored inputs
// never contain a proof. Absent attachments get a useful, typed refusal.
export const wire = {
  capture: commands.capture.extend(extra),
  explore: commands.explore.extend(extra),
  explore_control: z.union([
    commands.explore_control.options[0].extend(extra), commands.explore_control.options[1].extend(extra)
  ]),
  explore_append: commands.explore_append.extend(extra)
}

function deny(): never {
  throw new MadeWellError("forbidden", "A trusted host must confirm collection for this conversation.",
    "Keep talking. Only the operator can enable the host writer. Do not retry through another tool.")
}

function keyId(key: KeyObject) {
  if (key.type !== "public" || key.asymmetricKeyType !== "ed25519") return deny()
  return fingerprint(key.export({ format: "pem", type: "spki" }))
}

function statement(project: string, op: CollectionOp, input: unknown, fields: Statement) {
  return Buffer.from(fingerprint(["madewell/collection/v1", project, "project", op, input, fields]), "hex")
}

/** The interactive host signs an already checked passage or control. No private
 * key or general-purpose access token leaves that host. */
export function sealEdit(project: string, key: KeyObject, op: CollectionOp, value: unknown,
    grant: ExploreGrant, now = Date.now()) {
  const input = commands[op].parse(value)
  const mode = grant.writeModes[0]
  if ((op === "capture" && mode !== "session") || !project || !mode || grant.writeModes.length !== 1 || grant.audience !== "project" || grant.revoked ||
      !grant.expiresAt || grant.expiresAt <= now || !grant.branch || !digest.safeParse(grant.branch).success ||
      ("inquiryId" in input ? input.inquiryId !== grant.inquiryId : grant.inquiryId !== undefined) ||
      ("mode" in input && input.mode !== mode) || (op === "explore" && mode !== "selected")) return deny()
  const fields = { key: keyId(createPublicKey(key)), mode, branch: grant.branch,
    issued: now, expires: Math.min(now + windowMs, grant.expiresAt) }
  const signature = sign(null, statement(project, op, input, fields), key).toString("base64url")
  return { ...input, hostProof: { ...fields, signature } }
}

export interface HostPolicy {
  readonly enabled: boolean
  verify(op: CollectionOp, input: unknown, evidence: unknown, now?: number): ExploreGrant
}

const roster = z.array(z.strictObject({
  operator: z.string().regex(/^[a-zA-Z0-9_.-]{1,80}$/),
  publicKey: z.string().startsWith("-----BEGIN PUBLIC KEY-----")
})).max(32)

/** Identity comes exclusively from the installation. The shared gateway
 * account cannot mint, widen or move an invitation. An empty roster is safe. */
export function trustedHosts(project: string, configuration: unknown): HostPolicy {
  const issuers = new Map<string, { operator: string, key: KeyObject }>()
  for (const entry of roster.parse(configuration)) {
    const key = createPublicKey(entry.publicKey)
    const id = keyId(key)
    if (!project || issuers.has(id)) return deny()
    issuers.set(id, { operator: fingerprint([project, entry.operator]), key })
  }
  return {
    enabled: issuers.size > 0,
    verify(op, input, evidence, now = Date.now()) {
      const proof = seal.safeParse(evidence)
      if (!proof.success) return deny()
      const { signature, ...fields } = proof.data
      const issuer = issuers.get(fields.key)
      if ((op === "capture" && fields.mode !== "session") || !issuer || fields.issued > now + 2_000 || fields.expires <= now || fields.expires <= fields.issued ||
          fields.expires - fields.issued > windowMs || (op === "explore" && fields.mode !== "selected") ||
          !verify(null, statement(project, op, input, fields), issuer.key, Buffer.from(signature, "base64url"))) return deny()
      const request = commands[op].parse(input)
      if ("mode" in request && request.mode !== fields.mode) return deny()
      return defaultGrant(false, {
        operator: issuer.operator, caller: "host-" + fields.key, branch: fields.branch,
        expiresAt: fields.expires, writeModes: [fields.mode],
        ...("inquiryId" in request ? { inquiryId: request.inquiryId } : {}),
        sourceVerification: op === "capture" || "source" in request && "text" in request.source ? "trusted_event" : "supplied",
        // The host attests that an event was visible. The guide still owns its analysis.
        suggestedLinks: true
      })
    }
  }
}
