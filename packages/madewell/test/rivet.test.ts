import { strict as assert } from "node:assert"
import { once } from "node:events"
import { execFile, fork } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { promisify } from "node:util"
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client"
import { Effect } from "effect"
import { createClient } from "rivetkit/client"
import { recoverArchive, type ArchivePage, createRecorder, commands, defaultGrant, ExploreGrantService, methods, poll, run, sqlite, type Command, type Input, type Methods } from "../src/index.ts"
import { type registry, rivet, type RivetOptions } from "../src/rivet/index.ts"
import { identity } from "../src/rivet/access.ts"
import { listen } from "../src/rivet/http.ts"
import { confirm, draft, example, ref } from "./helpers.ts"

const exec = promisify(execFile)
const loopback = "127.0.0.1"
const key = () => randomBytes(32).toString("base64url")
async function port() {
  const probe = createServer()
  await new Promise<void>((ok, fail) => probe.once("error", fail).listen(0, loopback, ok))
  const n = (probe.address() as AddressInfo).port
  await new Promise<void>(ok => probe.close(() => ok()))
  return n
}

test("shared installation preserves exact Discovery, selection and retry semantics across a real engine restart", { timeout: 120_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), "mw-rivet-"))
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: root, RIVETKIT_STORAGE_PATH: root }
  for (const name of Object.keys(env)) if (/^(RIVET|MW_)/.test(name) && name !== "RIVETKIT_STORAGE_PATH") delete env[name]
  const after: Array<() => Promise<void>> = []
  t.after(async () => {
    try {
      const failures: unknown[] = []
      for (const task of after.reverse()) await task().catch(error => failures.push(error))
      if (failures.length) throw new AggregateError(failures)
    } finally {
      rmSync(root, { recursive: true, force: true })
      assert.equal(existsSync(root), false)
    }
  })
  const enginePort = await port()
  const httpPort = await port()
  const secret = key(), token = key(), project = "test-" + key().slice(0, 12)
  const options: RivetOptions = {
    project, secret, role: "operator",
    client: { endpoint: "http://" + loopback + ":" + enginePort, namespace: "default", token: "default" }
  }
  const launch = async () => {
    const child = fork(resolve("test/fixtures/rivet-host.ts"), [project, String(enginePort), String(httpPort)], {
      cwd: root, execArgv: [], env: { ...env, TEST_SECRET: secret }
    })
    const exit = once(child, "exit")
    const shutdown = async () => {
      if (child.connected) child.disconnect()
      const timer = setTimeout(() => child.kill("SIGTERM"), 18_000)
      try { assert.deepEqual(await exit, [0, null]) } finally { clearTimeout(timer) }
    }
    after.push(shutdown)
    const message = async () => {
      const result = await Promise.race([once(child, "message"), exit])
      if (result.length === 2 && result[1] === null) throw new Error("Host stopped unexpectedly")
      return result[0]
    }
    assert.equal(await message(), "ready")
    return { shutdown, async count() { const count = message(); child.send("count"); return count } }
  }
  let host = await launch()
  const store = rivet(options)
  const agent = rivet({ ...options, role: "agent" })
  const invoke = <K extends Command>(op: K, args: Input<K>) => Effect.runPromise(run(op, args).pipe(Effect.provide(store)))
  const feed = (cursor?: string) => Effect.runPromise(poll({ cursor }).pipe(Effect.provide(store)))
  const serve = () => listen({ storage: agent, methods: methods() }, { host: loopback, token, port: 0 })
  let http = await serve()
  after.push(() => http.close())
  const httpClient = async (modern: boolean) => {
    const client = new Client({ name: "executor-contract", version: "1" },
      modern ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : {})
    await client.connect(new StreamableHTTPClientTransport(new URL(http.endpoint),
      { requestInit: { headers: { authorization: "Bearer " + token } } }))
    return client
  }
  const call = async (client: Client, name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args })
    assert.equal(result.isError, false, JSON.stringify(result.content).slice(0, 400))
    assert.ok(result.structuredContent && typeof result.structuredContent === "object")
    return result.structuredContent as Record<string, unknown>
  }
  const noAuth = await fetch(http.endpoint, { method: "POST" })
  assert.equal(noAuth.status, 401)
  assert.equal((await fetch(http.endpoint, { method: "POST", headers: { authorization: "Bearer " + token,
    origin: "https://other.example" } })).status, 403)
  assert.equal((await fetch(http.endpoint + "?project=other", { method: "POST" })).status, 404)
  const first = await httpClient(false)
  after.push(() => first.close())
  const tools = (await first.listTools()).tools.map(t => t.name)
  assert.equal(tools.length, 22)
  assert.ok(tools.includes("mw_capture"))
  assert.equal((await first.callTool({name:"mw_capture",arguments:{requestId:"no-host",event:{action:"open",phase:"explore"}}})).isError,true)
  assert.ok(tools.includes("mw_submit") && tools.includes("mw_prepare"))
  assert.ok(tools.includes("mw_archive"))
  for (const name of ["mw_rule", "mw_select", "mw_decide", "mw_deliver", "mw_land", "dispatch", "delivery", "landing"]) assert.ok(!tools.includes(name))
  assert.deepEqual(await call(first, "mw_list", {}), { items: [] })
  const start = await feed()
  assert.equal(await host.count(), 0)
  const direct = { sources: [{ name: "Meeting", text: "Field note\n" + "✓".repeat(28000) }], requestId: "direct" }
  const receipt = await call(first, "mw_discovery", direct)
  const retry = await invoke("discovery", direct)
  assert.deepEqual(receipt, retry)
  const reading = ref(retry, "discovery"), source = ref(retry, "artifact").id
  assert.equal((await invoke("read", { id: reading.id })).sources[0]!.text, direct.sources[0]!.text)
  const input = draft(reading, [example(source, "Focus ring"), example(source, "Keyboard reach")])
  input.reply = { by: "Guide", text: "Original keyboard review." }
  const review = await invoke("review", input)
  assert.deepEqual(await call(first, "mw_review", input), review)
  const originalArchive = await call(first, "mw_archive", ref(review, "discovery"))
  const words = "  Check the keyboard without changing the dialog.\n"
  const correction = await invoke("rule", { ...confirm(review, "R2"), words, action: "correct" })
  await assert.rejects(invoke("rule", confirm(correction, "R2")), { code: "invalid_input" })
  const amendment = { ...ref(correction, "discovery"), requestId: "corrected",
    row: { ...input.delta[1]!, why: "Observe only the current dialog." } }
  const reconciled = await invoke("amend", amendment)
  assert.deepEqual(await call(first, "mw_amend", amendment), reconciled)
  assert.equal((await invoke("list", {})).items.length, 0)
  assert.equal((await invoke("read", { id: reading.id })).rulings[0]!.words, words)
  const ruling = confirm(reconciled, "R1", "R2")
  const denied = first.callTool({ name: "mw_rule", arguments: ruling })
  await denied.then(r => assert.equal(r.isError, true), e => assert.equal(typeof e.code, "number"))
  await assert.rejects(Effect.runPromise(run("rule", ruling).pipe(Effect.provide(agent))), { code: "invalid_input" })
  const raw = createClient<ReturnType<typeof registry>>(options.client)
  try {
    const proof = identity(project, secret).ticket([project], "agent")
    await assert.rejects(raw.madeWellProject.get([project], { params: proof }).command({
      name: "rule", value: commands.rule.parse(ruling)
    }), { code: "forbidden" })
    await assert.rejects(raw.madeWellProject.get([project]).command({ name: "inbox", value: {} }))
  } finally { await raw.dispose() }
  const staged = await invoke("rule", ruling)
  const one = ref(staged, "unit"), two = ref(staged, "unit", 1)
  assert.equal(await host.count(), 3)
  const rev = { ...one, by: "Analyst", note: "Update owner", changes: { owner: "Sky" }, requestId: "rev" }
  const changed = await call(first, "mw_revise", rev)
  const current = ref(await invoke("revise", rev), "unit")
  assert.equal(current.revision, 2)
  const selection = { action: "promote" as const, by: "Operator", reason: "Work chosen", units: [two, one], requestId: "stale" }
  await assert.rejects(invoke("select", selection), { code: "stale_revision" })
  assert.equal((await invoke("get", { id: two.id })).revision, 1)
  const page = await invoke("list", { limit: 1, state: "staged" })
  assert.ok(page.cursor)
  assert.equal(page.items[0]?.owner, "Sky")
  const accepted = await invoke("select", { ...selection, requestId: "promote", units: [current, two] })
  const rest = await invoke("list", { state: "staged", cursor: page.cursor })
  assert.equal(rest.items[0]?.revision, 1)
  assert.deepEqual((await invoke("list", { state: "staged" })).items, [])
  const adr = await invoke("decide", { requestId: "adr", by: "Operator", title: "Keep both", decision: "Check the paths",
    why: "Independent outcomes", units: [ref(accepted, "unit"), ref(accepted, "unit", 1)] })
  assert.equal((await invoke("ground", { id: reading.id, terms: ["check the paths"] })).matches.length, 1)
  const agenda = { requestId: "agenda", title: "Admin" }
  const replies = await Promise.all(Array.from({ length: 4 }, () => invoke("plan", agenda)))
  for (const reply of replies) assert.deepEqual(reply, replies[0])
  assert.equal((await invoke("list", { kind: "plan" })).items.length, 1)
  const plan = ref(replies[0]!, "plan")
  const race = await Promise.allSettled(["A", "B"].map(title => invoke("agenda", {
    ...plan, requestId: title, change: { op: "phase", title }
  })))
  assert.equal(race.filter(r => r.status === "fulfilled").length, 1)
  const scribed = await invoke("discovery", { requestId: "scribe", participation: { as: "scribe" },
    sources: [{ name: "Table", medium: "live conversation", text: "A smaller sample." }] })
  const continuation: Input<"discovery"> = { requestId:"next-turn", appendTo:ref(scribed,"discovery"), sources:[],
    context:[{kind:"observation", role:"witness", by:"Kim", text:"A paper sample."}] }
  const firstAppend = await call(first,"mw_discovery",continuation)
  const recorder = () => createRecorder((input, grant) => Effect.runPromise(run("capture", input).pipe(
    Effect.provideService(ExploreGrantService, { ...grant, operator: "demo" }), Effect.provide(agent))))
  const before = recorder()
  await before.begin({phase:"explore"},Date.now()+120_000)
  const interrupted = (await before.append({ action:"turn", by:"operator", text:"Local sample. ☂" }))!
  const preserved = await call(first, "mw_archive", interrupted)
  const chosen = ref(adr, "unit")
  const prep = await invoke("prepare", chosen)
  assert.deepEqual(await call(first, "mw_prepare", chosen), prep)
  const openedWork = ref(await invoke("deliver",{requestId:"open-work",by:"Operator",event:{
    action:"open",unit:chosen,prepared:prep.digest,conditions:"Original day.",criteria:"Observe a traversal.",verifier:"Lee"
  }}),"delivery")
  const idea = await invoke("submit",{requestId:"idea", ...openedWork,by:"Sky",text:"Observation.",event:{action:"step",skill:"ideation"}})
  const workBefore = await call(first, "mw_archive", ref(idea,"delivery"))
  const visible = await feed(start.cursor)
  assert.doesNotMatch(JSON.stringify(visible), /Field note|Focus ring|paper sample|smaller sample|Original keyboard review/)
  await first.close()
  await http.close()
  await host.shutdown()
  host = await launch()
  http = await serve()
  const second = await httpClient(true)
  after.push(() => second.close())
  assert.equal(second.getProtocolEra(), "modern")
  assert.deepEqual(await call(second, "mw_archive", interrupted),preserved)
  assert.deepEqual(await call(second, "mw_archive", ref(idea,"delivery")),workBefore)
  assert.deepEqual(await call(second, "mw_revise", rev), changed)
  assert.deepEqual(await call(second, "mw_discovery", direct), receipt)
  await assert.rejects(invoke("discovery", { ...direct, operator: "Different" }), { code: "request_reused" })
  assert.deepEqual(await call(second,"mw_discovery",continuation), firstAppend)
  assert.deepEqual(await feed(start.cursor), visible)
  const resumedHost=recorder()
  await resumedHost.begin({resume:interrupted},Date.now()+120_000)
  const nextTurn=(await resumedHost.append({action:"turn",by:"guide",text:"Leave the door open."}))!
  const imported=await invoke("discovery",{requestId:"from-visible",sources:[{exchange:nextTurn}]})
  const copy=await invoke("archive",ref(imported,"discovery"))
  assert.equal(copy.kind,"discovery")
  assert.deepEqual(copy.artifacts.map(a=>a.data.text),["Local sample. ☂","Leave the door open."])
  assert.deepEqual(await call(second,"mw_archive",interrupted),preserved)
  await resumedHost.append({action:"stop"})
  const planWork=ref(await invoke("submit",{requestId:"plan-work", ...ref(idea,"delivery"),by:"Sky",text:"One traversal.",
    event:{action:"step",skill:"planning"}}),"delivery")
  const fixed=ref(await invoke("deliver",{requestId:"basis",by:"Operator",event:{...planWork,action:"fix",text:"Use the east door."}}),"delivery")
  const basisRow=await invoke("get",fixed)
  assert.equal(basisRow.kind,"delivery")
  const {brief:workBrief,conditions}=basisRow.data.basis!
  const maker:Input<"submit">={requestId:"make",...fixed,by:"Sky",text:"Done at the east door.",
    event:{action:"candidate",brief:workBrief,conditions}}
  const made=ref(await invoke("submit",maker),"delivery")
  const madeRow=await invoke("get",made)
  assert.equal(madeRow.kind,"delivery")
  const digest=madeRow.data.candidate!.digest
  const checked=ref(await invoke("submit",{requestId:"verify",...made,by:"Lee",text:"Independent review.",
    event:{action:"review",brief:workBrief,conditions,result:digest,verdict:"pass"},evidence:[{name:"Audit",text:"No missing rows."}]}),"delivery")
  const acceptedWork=ref(await invoke("deliver",{requestId:"accepted",by:"Operator",event:{...checked,action:"accept",
    text:"Approved traversal.",result:digest,conditions}}),"delivery")
  const destination="Desk"
  const permit=ref(await invoke("land",{requestId:"permission",by:"Operator",...acceptedWork,text:"Separate handoff.",result:digest,
    destination,event:{action:"authorize",recovery:"Collect the log."}}),"delivery")
  const arrived=ref(await invoke("submit",{requestId:"seen",...permit,by:"Lee",text:"Checked receipt.",evidence:[{name:"Desk",text:"Matched."}],
    event:{action:"observation",result:digest,destination,outcome:"verified",observedAt:"2026-12-17T20:00:00Z"}}),"delivery")
  const complete=await invoke("land",{requestId:"complete",...arrived,by:"Operator",text:"Desk confirmed.",destination,result:digest,event:{action:"complete"}})
  const workArchive=await invoke("archive",ref(complete,"delivery"))
  assert.equal(workArchive.kind,"delivery")
  assert.equal(workArchive.record.data.state,"landed")
  assert.equal(workArchive.artifacts.length,2)
  assert.deepEqual(await call(second,"mw_archive",ref(complete,"delivery")),workArchive)
  assert.deepEqual(await call(second,"mw_archive",ref(idea,"delivery")),workBefore)
  const activeUnit=await invoke("archive",ref(complete,"unit"))
  assert.equal(activeUnit.kind,"unit")
  assert.equal(activeUnit.versions.length,chosen.revision+1)
  await assert.rejects(Effect.runPromise(run("land",{requestId:"bad",...arrived,by:"Operator",text:"Desk confirmed.",
    destination,result:digest,event:{action:"complete"}}).pipe(Effect.provide(agent))),{code:"invalid_input"})
  const same = await invoke("discovery",continuation)
  const scribe = ref(same,"discovery")
  assert.equal(scribe.revision, 2)
  const next = await invoke("discovery", { requestId:"third", appendTo:scribe, sources:[
    { name:"Next turn", kind:"chat", by:"Alex", text:"The small print." }
  ] })
  const resumed = await invoke("read", { id:scribe.id })
  assert.equal(resumed.participation.as,"scribe")
  assert.equal(resumed.context[0]?.role,"witness")
  assert.deepEqual(resumed.intake?.map(x=>[x.sources.length,x.context]),[[1,[]],[0,[1]],[1,[]]])
  assert.equal(resumed.sources[1]?.by,"Alex")
  assert.equal(resumed.revision,ref(next,"discovery").revision)
  await assert.rejects(invoke("discovery", { ...continuation, requestId:"stale-append" }), {code:"stale_revision"})
  assert.deepEqual(await call(second, "mw_archive", ref(review, "discovery")), originalArchive)
  assert.deepEqual(await recoverArchive(ref(review,"discovery"), async input => {
    const part = await call(second, "mw_archive_page", input)
    assert.ok(JSON.stringify(part).length < 20000)
    return part as unknown as ArchivePage
  }), originalArchive)
  const exported = await invoke("archive", { id: reading.id })
  assert.equal(exported.kind, "discovery")
  assert.equal(exported.responseCoverage, "partial_replies")
  assert.equal(exported.earlier[0]?.revision, 2)
  assert.equal(exported.replies[0]?.artifact.data.text, input.reply.text)
  assert.equal(exported.artifacts[0]?.data.text, direct.sources[0]?.text)
  assert.deepEqual(await call(second, "mw_archive", { id: reading.id }), exported)
  const brief = await call(second, "mw_brief", { id: reading.id, full: true })
  assert.match(String(brief.markdown), /Original @2/)
  assert.match(String(brief.markdown), /Observe only the current dialog/)
  assert.deepEqual(await call(second, "mw_inbox", {}), { items: [] })
  const now = await invoke("get", { id: one.id })
  assert.ok(now.kind === "unit")
  assert.deepEqual(now.data.decisions, [ref(adr, "decision").id])
  assert.equal(now.data.state, "promoted")
  const original = await invoke("get", one)
  assert.ok(original.kind === "unit")
  assert.equal(original.data.state, "staged")
  const secretFile = join(root, "secret")
  writeFileSync(secretFile, secret, { mode: 0o600 })
  const cliEnv = { ...env, RIVET_ENDPOINT: options.client.endpoint, RIVET_TOKEN: "default",
    RIVET_NAMESPACE: "default", RIVET_POOL: "default", MW_RIVET_SECRET_FILE: secretFile }
  const result = await exec(process.execPath, [resolve("dist/cli.js"), "get", one.id, "--rivet", project], { cwd: root, env: cliEnv })
  assert.deepEqual(JSON.parse(result.stdout), now)
  const cli = resolve("dist/cli.js")
  await assert.rejects(exec(process.execPath, [cli, "mcp", "--rivet", project], { cwd: root, env: cliEnv }),
    { code: 1, stderr: /through Executor/ })
  const opened = await exec(process.execPath, [cli, "--rivet", project, "discovery", source, "--request-id", "second"],
    { cwd: root, env: cliEnv })
  const added = JSON.parse(opened.stdout)
  const id = ref(added, "discovery").id
  assert.equal(added.next, "mw --rivet " + project + " read " + id)
  assert.equal((await invoke("read", { id })).sources[0]?.text, direct.sources[0]!.text)
  assert.equal(existsSync(join(root, ".madewell")), false)

  // Verify the 17-step gallery Explore fixture against an isolated Rivet project and compare with SQLite!
  const fixtureDir = resolve(import.meta.dirname, "fixtures/explore")
  const roundTrip = JSON.parse(readFileSync(resolve(fixtureDir, "round-trip.json"), "utf8")) as {
    steps: Array<{ case: string, actor: string, tool: string, input: Record<string, unknown>, expect: Record<string, unknown> }>
  }
  const pilotText = readFileSync(resolve(fixtureDir, "pilot.md"), "utf8")
  const pilotHash = "f0ef0889c5dae58a7de3964f00d71766fc0aa8c8a85d0398ab7e48ad82602e62"
  const pilotCatalog: Methods = {
    phases: [{ id: "explore", steps: [{ skill: "explore", from: "built-in", sha256: pilotHash }] }],
    files: Object.assign(Object.create(null), { "explore/SKILL.md": pilotText })
  }
  const mapIds = (val: unknown, table: Map<string, string>): unknown => {
    if (typeof val === "string") return table.get(val) ?? val
    if (Array.isArray(val)) return val.map(item => mapIds(item, table))
    if (val !== null && typeof val === "object") {
      return Object.fromEntries(Object.entries(val).map(([k, v]) => [k, mapIds(v, table)]))
    }
    return val
  }

  // Run the 17-step gallery trip on the isolated Rivet project actor vs a fresh SQLite project and compare normalized outputs.
  const sqliteRoot = mkdtempSync(join(root, "sqlite-compare-"))
  const sqliteOtherRoot = mkdtempSync(join(root, "sqlite-other-"))
  const rivetIdMap = new Map<string, string>()
  const sqliteIdMap = new Map<string, string>()
  const unitsBefore = (await invoke("list", { kind: "unit" })).items.length

  for (const step of roundTrip.steps) {
    const op = step.tool.slice(3) as "explore_view" | "explore_control" | "explore_append"
    const grantFor = (actor: string) => defaultGrant(false, {
      audience: actor === "other" ? "other-project-scope" : "project",
      caller: actor,
      branch: "gallery-branch",
      sourceVerification: "trusted_event",
      projectWideReader: false
    })
    const rivetInput = mapIds(step.input, rivetIdMap) as Input<typeof op>
    const sqliteInput = mapIds(step.input, sqliteIdMap) as Input<typeof op>

    if ("error" in step.expect) {
      const code = (step.expect.error as { code: string }).code
      await assert.rejects(
        Effect.runPromise(run(op, rivetInput, pilotCatalog).pipe(
          Effect.provideService(ExploreGrantService, grantFor(step.actor)),
          Effect.provide(agent)
        )),
        { code }
      )
      await assert.rejects(
        Effect.runPromise(run(op, sqliteInput, pilotCatalog).pipe(
          Effect.provideService(ExploreGrantService, grantFor(step.actor)),
          Effect.provide(sqlite(step.actor === "other" ? sqliteOtherRoot : sqliteRoot))
        )),
        { code }
      )
      continue
    }

    const rReply: Record<string, unknown> = { ...await Effect.runPromise(run(op, rivetInput, pilotCatalog).pipe(
      Effect.provideService(ExploreGrantService, grantFor(step.actor)),
      Effect.provide(agent)
    )) }
    const sReply: Record<string, unknown> = { ...await Effect.runPromise(run(op, sqliteInput, pilotCatalog).pipe(
      Effect.provideService(ExploreGrantService, grantFor(step.actor)),
      Effect.provide(sqlite(sqliteRoot))
    )) }

    const exp = step.expect
    if (typeof exp.inquiryId === "string") {
      if (!rivetIdMap.has(exp.inquiryId)) rivetIdMap.set(exp.inquiryId, String(rReply.inquiryId))
      if (!sqliteIdMap.has(exp.inquiryId)) sqliteIdMap.set(exp.inquiryId, String(sReply.inquiryId))
    }
    if (typeof exp.traceId === "string") {
      if (!rivetIdMap.has(exp.traceId)) rivetIdMap.set(exp.traceId, String(rReply.traceId))
      if (!sqliteIdMap.has(exp.traceId)) sqliteIdMap.set(exp.traceId, String(sReply.traceId))
    }
    if (exp.artifact && typeof exp.artifact === "object") {
      const expArt = (exp.artifact as { id: string }).id
      if (!rivetIdMap.has(expArt)) rivetIdMap.set(expArt, (rReply.artifact as { id: string }).id)
      if (!sqliteIdMap.has(expArt)) sqliteIdMap.set(expArt, (sReply.artifact as { id: string }).id)
    }

    assert.deepEqual(rReply, mapIds(exp, rivetIdMap), `Rivet gallery step ${step.case} mismatch`)
    assert.deepEqual(sReply, mapIds(exp, sqliteIdMap), `SQLite gallery step ${step.case} mismatch`)

    // Normalize generated IDs back to canonical fixture IDs and verify byte-exact equality between Rivet and SQLite!
    const invert = (m: Map<string, string>) => new Map([...m.entries()].map(([k, v]) => [v, k]))
    assert.deepEqual(mapIds(rReply, invert(rivetIdMap)), mapIds(sReply, invert(sqliteIdMap)))
  }

  const inquiry = [...rivetIdMap.values()].find(value => value.startsWith("inq_"))
  assert.ok(inquiry)
  const bundle = await invoke("archive", { id: inquiry })
  assert.equal(bundle.kind, "inquiry")
  assert.ok(bundle.passages.length)
  assert.deepEqual(await call(second, "mw_archive", { id: inquiry }), bundle)
  const firstTrace = bundle.passages[0]!
  const isolated = await invoke("archive", { id: firstTrace.trace.id })
  assert.equal(isolated.kind, "trace")
  assert.equal(isolated.text, firstTrace.text)
  // Explore inquiries and traces live in the project actor and create zero WorkUnit actors.
  assert.equal((await invoke("list", { kind: "unit" })).items.length, unitsBefore)
  assert.ok((await host.count()) <= 3)
})

test("a failed Engine connection returns the retry ID without initializing any local project", { timeout: 16_000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), "mw-offline-"))
  const offline = createServer(socket => socket.destroy())
  t.after(async () => {
    await new Promise<void>(resolve => offline.close(() => resolve()))
    rmSync(root, { recursive: true, force: true })
    assert.equal(existsSync(root), false)
  })
  offline.listen(0, loopback)
  await once(offline, "listening")
  const secret = join(root, "key")
  writeFileSync(secret, key(), { mode: 0o600 })
  const env = { HOME: root, PATH: process.env.PATH, MW_RIVET_SECRET_FILE: secret, RIVET_POOL: "default",
    RIVET_NAMESPACE: "default", RIVET_ENDPOINT: "http://127.0.0.1:" + (offline.address() as AddressInfo).port, RIVET_TOKEN: "default" }
  const invoke = (...args: string[]) => exec(process.execPath, [resolve("dist/cli.js"), "--rivet", "sample", ...args],
    { cwd: root, env, timeout: 4500 })
  await assert.rejects(invoke("list"), { code: 1, stderr: /"code":"storage"/ })
  await assert.rejects(invoke("plan", "Sample"), (e: unknown) => {
    const { code, stderr } = e as { code: number, stderr: string }
    assert.equal(code, 1)
    assert.match(JSON.parse(stderr).error.context.requestId, /^[0-9a-f-]{36}$/)
    return true
  })
  await assert.rejects(invoke("plan", "Sample", "--request-id", "retry-this"), { code: 1, stderr: /"requestId":"retry-this"/ })
  assert.equal(existsSync(join(root, ".madewell")), false)
})

test("actor access is scoped to the signed role, project and exact unit", () => {
  const access = identity("one", key())
  const project = access.ticket(["one"], "agent")
  assert.equal(access.authenticate(["one"], project).role, "agent")
  assert.throws(() => access.authenticate(["two"], project))
  assert.throws(() => access.authenticate(["one"], { ...project, role: "operator" }))
  assert.throws(() => access.authenticate(["one"], { ...project, expires: 0 }))
  const first = ["one", "wu_" + "a".repeat(32)]
  const ticket = access.ticket(first, "journal")
  assert.throws(() => access.authenticate(first, project))
  assert.throws(() => access.authenticate(["one", "wu_" + "b".repeat(32)], ticket))
  assert.equal(access.authenticate(first, ticket).role, "journal")
})
