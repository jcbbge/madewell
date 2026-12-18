import { strict as assert } from "node:assert"
import { generateKeyPairSync, randomBytes } from "node:crypto"
import { readdirSync } from "node:fs"
import { test } from "node:test"
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client"
import { sealEdit, trustedHosts } from "../src/consent.ts"
import { defaultGrant, methods, sqlite } from "../src/index.ts"
import { listen } from "../src/rivet/http.ts"
import { project } from "./helpers.ts"

function identity(operator: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  return { privateKey, entry: { operator, publicKey: publicKey.export({ format: "pem", type: "spki" }) } }
}
const host = identity("owner")
const otherHost = identity("other")
const name = "sample"
const policy = trustedHosts(name, [host.entry, otherHost.entry])
const branch = "a".repeat(64)
const grant = defaultGrant(false, { branch, writeModes: ["session"], expiresAt: Date.now() + 120_000 })
const open = { v: 1, requestId: "open", action: "open", mode: "session", guideHash: methods().phases[0]!.steps[0]!.sha256 }
const legacy = { requestId: "example", artifacts: [{ name: "Unauthorized", text: "Try again" }] }

test("signatures apply to one operation, project, host, mode, branch, lifetime and exact body", () => {
  const now = Date.now()
  const { hostProof, ...input } = sealEdit(name, host.privateKey, "explore_control", open, grant, now)
  const received = policy.verify("explore_control", input, hostProof, now)
  assert.equal(received.branch, branch)
  assert.equal(received.expiresAt, now + 20_000)
  for (const check of [
    () => policy.verify("explore_control", open, undefined),
    () => policy.verify("explore_control", { ...open, requestId: "substitution" }, hostProof),
    () => policy.verify("explore", legacy, hostProof),
    () => policy.verify("explore_control", input, hostProof, now + 20_000),
    () => policy.verify("explore_control", input, hostProof, now - 3_000),
    () => policy.verify("explore_control", input, { ...hostProof, branch: "b".repeat(64) }),
    () => policy.verify("explore_control", input, { ...hostProof, mode: "selected" }),
    () => trustedHosts("elsewhere", [host.entry]).verify("explore_control", input, hostProof),
    () => trustedHosts(name, [otherHost.entry]).verify("explore_control", input, hostProof),
    () => sealEdit(name, host.privateKey, "explore", legacy, grant),
    () => sealEdit(name, host.privateKey, "explore_control", open, { ...grant, revoked: true }),
    () => sealEdit(name, host.privateKey, "explore_control", open, { ...grant, expiresAt: now }, now)
  ]) assert.throws(check, { code: "forbidden" })
})

test("shared MCP refuses unilateral saves before storage and supports scoped, idempotent host edits", async t => {
  const { root, invoke } = project(t)
  const token = randomBytes(32).toString("base64url")
  const options = { storage: sqlite(root), methods: methods() }
  const connect = async (enabled: boolean) => {
    const listener = await listen({ ...options, hostPolicy: enabled ? policy : undefined }, { token, host: "127.0.0.1", port: 0 })
    const client = new Client({ name: "host-test", version: "1" })
    t.after(async () => { await client.close(); await listener.close() })
    await client.connect(new StreamableHTTPClientTransport(new URL(listener.endpoint),
      { requestInit: { headers: { authorization: "Bearer " + token } } }))
    return async (name: string, args: object, ok = true) => {
      const result = await client.callTool({ name: "mw_" + name, arguments: { ...args } })
      assert.equal(result.isError, !ok, JSON.stringify(result.content).slice(0, 400))
      return result.structuredContent as Record<string, unknown>
    }
  }
  const disabled = await connect(false)
  const caps = { v: 1, mode: "capabilities" }
  assert.deepEqual((await disabled("explore_view", caps)).writeModes, [])
  await disabled("explore_control", sealEdit(name, host.privateKey, "explore_control", open, grant), false)
  const call = await connect(true)
  assert.equal((await call("explore_view", caps)).requiresHostProof, true)
  await call("guide", { name: "explore" })
  await call("explore", legacy, false)
  await call("explore", legacy, false)
  await call("explore_control", { ...open, authorized: true }, false)
  await call("explore_control", open, false)
  assert.deepEqual(readdirSync(root), [])
  const signed = sealEdit(name, host.privateKey, "explore_control", open, grant)
  const opened = await call("explore_control", signed)
  assert.deepEqual(await call("explore_control", signed), opened)
  const inquiryId = String(opened.inquiryId)
  const scope = { ...grant, inquiryId }
  const change = {
    v: 1, requestId: "item", inquiryId, expectedRevision: 1, name: "Exact",
    source: { turnRef: "one", by: "operator", text: "Music only outside." },
    progress: "The setting matters.", label: "boundary", topics: ["music"], links: []
  }
  const append = sealEdit(name, host.privateKey, "explore_append", change, scope)
  await call("explore_append", change, false)
  await call("explore_append", { ...append, source: { ...change.source, text: "Music everywhere." } }, false)
  for (const invalid of [
    sealEdit(name, host.privateKey, "explore_append", change, { ...scope, branch: "d".repeat(64) }),
    sealEdit(name, otherHost.privateKey, "explore_append", change, scope),
    sealEdit(name, host.privateKey, "explore_append", change, { ...scope, writeModes: ["selected"] })
  ]) await call("explore_append", invalid, false)
  assert.equal((await invoke("get", { id: inquiryId })).revision, 1)
  const first = await call("explore_append", append)
  assert.deepEqual(await call("explore_append", sealEdit(name, host.privateKey, "explore_append", change, scope)), first)
  const pause = { v: 1, requestId: "pause", action: "pause", inquiryId, expectedRevision: 2 }
  await call("explore_control", sealEdit(name, otherHost.privateKey, "explore_control", pause, scope), false)
  await call("explore_control", sealEdit(name, host.privateKey, "explore_control", pause, scope))
  const rebind = { ...scope, branch: "b".repeat(64) }
  const resume = { ...pause, requestId: "resume", expectedRevision: 3, action: "resume" }
  await call("explore_control", sealEdit(name, otherHost.privateKey, "explore_control", resume, rebind), false)
  await call("explore_control", sealEdit(name, host.privateKey, "explore_control", resume, rebind))
  const more = { ...change, requestId: "other", expectedRevision: 4 }
  await call("explore_append", sealEdit(name, host.privateKey, "explore_append", more, scope), false)
  await call("explore_control", sealEdit(name, host.privateKey, "explore_control",
    { ...resume, requestId: "end", action: "close", expectedRevision: 4 }, rebind))
  await call("explore_append", sealEdit(name, host.privateKey, "explore_append", { ...more, expectedRevision: 5 }, rebind), false)
  assert.equal((await invoke("list", { kind: "trace" })).items.length, 1)
  const selected = sealEdit(name, host.privateKey, "explore", legacy, { ...grant, writeModes: ["selected"] })
  const receipt = await call("explore", selected)
  assert.equal(receipt.requestId, legacy.requestId)
  assert.deepEqual(await call("explore", selected), receipt)
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 2)
})
