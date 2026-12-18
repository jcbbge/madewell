import assert from "node:assert/strict"
import { generateKeyPairSync, randomBytes } from "node:crypto"
import { test } from "node:test"
import { join } from "node:path"
import { readFileSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { Effect } from "effect"
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client"
import { listen } from "../src/rivet/http.ts"
import { sealEdit, trustedHosts } from "../src/consent.ts"
import { createPiWriter } from "../src/pi-extension.ts"
import {
  createRecorder,
  defaultGrant,
  ExploreGrantService,
  methods,
  run,
  sqlite,
  type Receipt,
  type CaptureTransport
} from "../src/index.ts"
import { project, ref } from "./helpers.ts"

const sendTo =
  (root: string, operator = "pat"): CaptureTransport =>
  (data, grant) =>
    Effect.runPromise(
      run("capture", data).pipe(
        Effect.provideService(ExploreGrantService, { ...grant, operator }),
        Effect.provide(sqlite(root))
      )
    )
const expires = () => Date.now() + 60000
const cmd = (arg: string[], root: string) => {
  const result = spawnSync(process.execPath, arg, { encoding: "utf8", env: { ...process.env, HOME: root } })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

test("authorized recording follows four independently replayable phases across a lost host", async t => {
  const { root, invoke } = project(t)
  const send = sendTo(root)
  const first = createRecorder(send)
  const earlier = await first.begin({ phase: "explore" }, expires())
  const text = "  Raw ☂\nOne.\r\n"
  await first.append({ action: "turn", by: "operator", text })
  const start = (await first.append({ action: "turn", by: "guide", text: "CONTROL ZERO" }))!
  const early = await invoke("archive", start)
  assert.equal(early.kind, "exchange")
  assert.equal(early.turns[0]!.artifact.data.text, text)
  const reading = await invoke("discovery", { requestId: "read-exchange", sources: [{ exchange: start }] })
  assert.equal(reading.changes.length, 1)
  const input = await invoke("archive", ref(reading, "discovery"))
  assert.equal(input.kind, "discovery")
  assert.deepEqual(
    input.artifacts.map(a => a.data.text),
    [text, "CONTROL ZERO"]
  )
  const next = createRecorder(send)
  await assert.rejects(createRecorder(sendTo(root, "other")).begin({ resume: start }, expires()), { code: "forbidden" })
  await assert.rejects(next.begin({ resume: earlier! }, expires()), { code: "stale_revision" })
  await next.begin({ resume: start }, expires())
  await assert.rejects(first.append({ action: "turn", by: "operator", text: "late" }), { code: "forbidden" })
  for (const phase of ["discovery", "delivery", "landing"] as const) {
    await next.append({ action: "phase", phase, ...(phase === "discovery" && { anchor: ref(reading, "discovery") }) })
    await next.append({ action: "turn", by: "operator", text: phase })
    await next.append({ action: "turn", by: "guide", text: "CONTROL " + phase })
  }
  const closed = (await next.append({ action: "stop" }))!
  assert.deepEqual(await invoke("archive", start), early)
  assert.deepEqual(await invoke("archive", ref(reading, "discovery")), input)
  await assert.rejects(first.begin({ resume: closed }, expires()), { code: "invalid_state" })
  const bundle = await invoke("archive", closed)
  assert.equal(bundle.kind, "exchange")
  assert.equal(bundle.turns.length, 8)
  assert.equal(bundle.events.length, 14)
  const path = join(root, "archive.json")
  writeFileSync(path, JSON.stringify(bundle))
  for (const phase of ["explore", "discovery", "delivery", "landing"]) {
    const out = join(root, phase)
    cmd(
      ["examples/replay/replay.mjs", "prepare", "--archive", path, "--out", out, "--phase", phase, "--archived-method"],
      root
    )
    assert.deepEqual(JSON.parse(readFileSync(join(out, "inputs.jsonl"), "utf8")), {
      role: "user",
      content: phase === "explore" ? text : phase
    })
    const planned = JSON.parse(readFileSync(join(out, "case.json"), "utf8"))
    assert.equal(planned.budget, 0)
    assert.equal(planned.source.turns.length, 2)
    assert.equal(planned.guide.steps[0].from, "archive")
  }
})

test("host signature binds the exchange operation and exact event, rejects forgery, replay is idempotent", async t => {
  const { root, invoke } = project(t)
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const policy = trustedHosts("demo", [
    { operator: "pat", publicKey: publicKey.export({ format: "pem", type: "spki" }) }
  ])
  const token = randomBytes(32).toString("base64url")
  const listener = await listen(
    { methods: methods(), storage: sqlite(root), hostPolicy: policy },
    { token, host: "127.0.0.1", port: 0 }
  )
  const client = new Client({ name: "recording-test", version: "1" })
  t.after(async () => {
    await client.close()
    await listener.close()
  })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(listener.endpoint), {
      requestInit: { headers: { authorization: "Bearer " + token } }
    })
  )
  const call = (args: object) => client.callTool({ name: "mw_capture", arguments: { ...args } })
  const session = defaultGrant(false, { writeModes: ["session"], expiresAt: expires(), branch: "a".repeat(64) })
  const open = { requestId: "open", event: { action: "open", phase: "explore" } }
  assert.ok((await call(open)).isError)
  await assert.rejects(invoke("capture", { requestId: "open", event: { action: "open", phase: "explore" } }), {
    code: "forbidden"
  })
  assert.throws(() => sealEdit("demo", privateKey, "capture", open, { ...session, writeModes: ["selected"] }))
  const args = sealEdit("demo", privateKey, "capture", open, session)
  assert.ok((await call({ ...args, event: { action: "open", phase: "delivery" } })).isError)
  const confirmed = await call(args)
  assert.equal(confirmed.isError, false)
  assert.deepEqual((await call(args)).structuredContent, confirmed.structuredContent)
  const r = ref(confirmed.structuredContent as unknown as Receipt, "exchange")
  const turn = { action: "turn", previous: r, by: "operator", text: "Once" }
  const signed = sealEdit("demo", privateKey, "capture", { requestId: "one", event: turn }, session)
  assert.ok((await call({ ...signed, event: { ...turn, text: "Twice" } })).isError)
  assert.equal((await call(signed)).isError, false)
  assert.equal((await call(signed)).isError, false)
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 1)
  assert.equal((await invoke("get", { id: r.id })).revision, 2)
})

test("interactive recording needs a fresh invitation, ignores surrounding material, stops locally and never backfills", async t => {
  const { root, invoke } = project(t)
  let approve = false,
    session = "first"
  const notices: string[] = []
  const ctx = {
    hasUI: true,
    isIdle: () => true,
    sessionManager: { getSessionId: () => session, getBranch: () => [] },
    ui: {
      notify: (s: string) => {
        notices.push(s)
      },
      confirm: async () => approve,
      async editor() {
        return undefined
      },
      async select() {
        return undefined
      },
      setStatus() {}
    }
  }
  const unused = async () => {
    throw Error("unavailable")
  }
  const host = createPiWriter(
    {
      capture: sendTo(root),
      method: async () => ({ hash: "a".repeat(64), text: "guide" }),
      control: unused,
      view: unused,
      append: unused
    },
    "example"
  )
  const say = async (text: string, source = "interactive") => {
    await host.input({ text, source }, ctx)
    await host.message({ message: { role: "user", content: text } }, ctx)
  }
  const respond = async (text: string) =>
    host.message(
      {
        message: {
          role: "assistant",
          content: [
            { type: "thinking", text: "HIDDEN" },
            { type: "text", text }
          ],
          stopReason: "stop"
        }
      },
      ctx
    )
  await host.recording("record explore", ctx)
  await say("before")
  assert.equal((await invoke("list", { kind: "exchange" })).items.length, 0)
  approve = true
  await host.recording("record explore", ctx)
  await say("try again")
  await respond("How?")
  await say("hidden", "extension")
  await respond("hidden reply")
  await say("A")
  await host.message({ message: { role: "system", content: "SYSTEM" } }, ctx)
  await host.message({ message: { role: "toolResult", content: "TOOL" } }, ctx)
  await respond("B")
  await respond("duplicate")
  await host.recording("phase discovery", ctx)
  await say("C")
  await say("off the record, omit this")
  await respond("after stop")
  const ex = (await invoke("list", { kind: "exchange" })).items[0]!
  const saved = await invoke("archive", { id: ex.id })
  assert.equal(saved.kind, "exchange")
  assert.deepEqual(
    saved.turns.map(t => t.artifact.data.text),
    ["A", "B", "C"]
  )
  assert.equal(saved.record.data.state, "paused")
  await host.recording("resume " + ex.id + "@" + ex.revision, ctx)
  await say("password=secret")
  await respond("forbidden")
  assert.ok(notices.some(s => s.includes("paused")))
  await host.recording("stop", ctx)
  const closed = await invoke("archive", { id: ex.id })
  assert.equal(closed.kind, "exchange")
  assert.equal(closed.record.data.state, "closed")
  assert.equal(closed.events.at(-2)?.data.action, "pause")
  assert.equal(closed.turns.length, 3)
  await host.recording("record discovery", ctx)
  session = "other"
  await say("not this branch")
  await respond("no")
  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 3)
})

test("a lost receipt halts automatic collection and an in-flight boundary never reactivates it", async () => {
  let complete: ((r: Receipt) => void) | undefined
  let requestId: string | undefined
  const pending = createRecorder(
    input =>
      new Promise<Receipt>(resolve => {
        complete = resolve
        requestId = input.requestId
      })
  )
  const start = pending.begin({ phase: "delivery" }, expires())
  pending.revoke()
  complete!({ requestId: requestId!, changes: [] })
  assert.equal(await start, undefined)
  assert.equal(pending.status.active, false)
  const failed = createRecorder(async () => {
    throw Error("transport unavailable")
  })
  await assert.rejects(failed.begin({ phase: "explore" }, expires()), { code: "storage" })
  assert.equal(failed.status.gap, true)
  assert.equal(failed.status.active, false)
  await assert.rejects(failed.append({ action: "turn", by: "operator", text: "never retry" }))
})
