import { strict as assert } from "node:assert"
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
import { test } from "node:test"
import { Client } from "@modelcontextprotocol/client"
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills"
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio"
import { z } from "zod"
import { commands } from "../src/index.ts"
import { draft, example, project, ref } from "./helpers.ts"

const event = "record.changed"
const pollShape = z.object({
  events: z.array(z.object({
    eventId: z.string(), timestamp: z.iso.datetime(), name: z.literal(event),
    data: z.strictObject({ id: z.string(), kind: z.string(), action: z.string(), revision: z.int().positive() })
  })), cursor: z.string(), truncated: z.boolean(), hasMore: z.boolean(), nextPollMs: z.int().nonnegative()
})

async function session<T>(root: string, args: string[], use: (client: Client) => Promise<T>, legacy = false) {
  const c = new Client({ name: "mw-test", version: "1.0" }, legacy ? {} : {
    versionNegotiation: { mode: { pin: "2026-07-28" } },
    capabilities: { extensions: { "io.modelcontextprotocol/skills": {}, "io.modelcontextprotocol/events": {} } }
  })
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [resolve("dist/cli.js"), "mcp", "--project", root, ...args] })
  try {
    await c.connect(transport)
    assert.equal(c.getProtocolEra(), legacy ? "legacy" : "modern")
    return await use(c)
  } finally {
    await c.close()
  }
}
const poll = (c: Client, params: Record<string, unknown>) =>
  c.request({ method: "events/poll", params: { name: event, ...params } }, pollShape)

test("a fresh tools-only client can start Explore before any idea, file or project exists", async t => {
  const { root } = project(t)
  for (const readOnly of [false, true]) {
    await session(root, readOnly ? ["--read-only"] : [], async c => {
      const { tools } = await c.listTools()
      const matches = tools.filter(tool => /explore/i.test(tool.name + " " + tool.description))
      const guide = matches.find(tool => tool.name === "mw_guide")
      assert.equal(guide?.annotations?.readOnlyHint, true)
      assert.match(guide!.description!, /\{"name":"explore"\}/)
      // Exploration must be discoverable on the read path, even without editing rights.
      for (const phrase of ["exploration", "let's explore", "think with me"]) {
        assert.deepEqual(tools.filter(tool => tool.description?.toLowerCase().includes(phrase)).map(t => t.name), ["mw_guide"])
      }
      const save = matches.find(tool => tool.name === "mw_explore")
      if (readOnly) assert.equal(save, undefined)
      else {
        assert.equal(save?.annotations?.readOnlyHint, false)
        assert.match(save!.description!, /mw_guide\(\{"name":"explore"\}\)/)
        assert.match(save!.description!, /^This is a write\./)
        assert.match(save!.description!, /Never save to check access/)
        assert.deepEqual(save!.inputSchema.required?.slice().sort(), ["artifacts", "requestId"])
      }
      const response = await c.callTool({ name: guide!.name, arguments: { name: "explore" } })
      assert.equal(response.isError, false)
      assert.deepEqual(response.structuredContent, { name: "explore", text: readFileSync("skills/explore/SKILL.md", "utf8") })
      assert.match(String(response.structuredContent?.text), /You are the Explorer/)
      for (const name of ["mw_explore_view", "mw_explore_control", "mw_explore_append"]) {
        assert.ok(String(response.structuredContent?.text).includes(name))
      }
      const caps = await c.callTool({ name: "mw_explore_view", arguments: { v: 1, mode: "capabilities" } })
      assert.deepEqual(z.object({ writeModes: z.array(z.string()) }).parse(caps.structuredContent).writeModes, readOnly ? [] : ["selected", "session"])
      assert.deepEqual(z.object({ methodHashes: z.array(z.string()) }).parse(caps.structuredContent).methodHashes,
        [createHash("sha256").update(String(response.structuredContent?.text)).digest("hex")])
      const retry = await c.callTool({ name: guide!.name, arguments: { name: "explore" } })
      assert.deepEqual(retry.structuredContent, response.structuredContent)
    }, true)
  }
  assert.deepEqual(readdirSync(root), [])
})

test("saving a chosen Explore thread still returns the same receipt on retry", async t => {
  const { root, invoke } = project(t)
  await session(root, [], async c => {
    const args = { requestId: "chosen", artifacts: [{ name: "Route", kind: "idea", text: "A quieter route home" }] }
    const save = () => c.callTool({ name: "mw_explore", arguments: args })
    const first = await save()
    assert.equal(first.isError, false)
    assert.deepEqual((await save()).structuredContent, first.structuredContent)
    assert.equal((await invoke("list", { kind: "artifact" })).items.length, 1)
    assert.equal((await invoke("list", {})).items.length, 0)
  }, true)
})

test("Explore accepts the standalone README example and rejects misplaced attribution before saving", async t => {
  const { root, invoke } = project(t)
  await session(root, [], async c => {
    const guide = await c.callTool({ name: "mw_guide", arguments: { name: "explore" } })
    const { text } = z.object({ text: z.string() }).parse(guide.structuredContent)
    assert.match(text, /direct invitation to Explore/)
    assert.match(text, /Never call recording tools/)
    assert.doesNotMatch(text, /"requestId"|\/madewell record|separate invitation/)
    const readme = readFileSync("README.md", "utf8").split("### What Explore collects")[1]!
    const sample = /```json\r?\n([\s\S]*?)\r?\n```/.exec(readme)?.[1]
    assert.ok(sample, "Keep the standalone example outside the model's working instructions.")
    const request = commands.explore.parse(JSON.parse(sample))
    const item = request.artifacts[0]!
    assert.ok(item.exploration?.context && item.exploration.observation)
    const write = (artifacts: unknown[]) => c.callTool({ name: "mw_explore",
      arguments: { requestId: request.requestId, artifacts } })

    for (const invalid of [
      { ...item, by: item.exploration.by }, { ...item, context: item.exploration.context },
      { name: item.name, exploration: item.exploration }, { ...item, kind: "observation" }
    ]) {
      assert.equal((await write([item, invalid])).isError, true)
    }
    assert.deepEqual(readdirSync(root), [])
    const saved = await c.callTool({ name: "mw_explore", arguments: request })
    assert.equal(saved.isError, false)
    const changes = z.array(z.object({ id: z.string(), kind: z.literal("artifact") })).length(1)
    const id = z.object({ changes }).parse(saved.structuredContent).changes[0]!.id
    const stored = await invoke("get", { id })
    assert.equal(stored.kind, "artifact")
    assert.equal(stored.data.text, item.text)
    assert.deepEqual(stored.data.exploration, item.exploration)
  }, true)
})

test("Explore keeps the source, its context and the Explorer’s judgment distinct through Discovery", async t => {
  const { root, invoke } = project(t)
  const raw = "  Je veux être seul.\r\n"
  const observation = "Perhaps a quiet room would help."
  const exploration = { by: "Guest", context: "Describing arrival.", observation, progress: "Solitude is a possibility." }
  const entry = { name: "Arrival", text: raw, kind: "chat", exploration }
  const request = { requestId: "arrival", artifacts: [entry] }

  await session(root, [], async c => {
    const send = (args: Record<string, unknown>) => c.callTool({ name: "mw_explore", arguments: args })
    for (const bad of [{ by: "Guest" }, { ...exploration, by: "   " }, { ...exploration, action: "promote" }]) {
      const invalid = await send({ ...request, artifacts: [{ ...entry, exploration: bad }] })
      assert.equal(invalid.isError, true)
    }
    assert.deepEqual(readdirSync(root), [])
    const first = (await send(request)).structuredContent
    const receipt = z.object({ changes: z.array(z.object({ id: z.string(), kind: z.literal("artifact") })).length(1) })
    const prior = receipt.parse(first).changes[0]!.id
    assert.deepEqual((await send(request)).structuredContent, first)
    assert.equal((await send({ ...request, artifacts: [{ ...entry,
      exploration: { ...exploration, observation: "This is a commitment." } }] })).isError, true)

    const next = { name: "Arrival", text: "I meant alone together.", parents: [prior],
      exploration: { by: "Guest", progress: "The guest corrected the first interpretation." } }
    const call = await send({ requestId: "correction", artifacts: [next] })
    const later = receipt.parse(call.structuredContent).changes[0]!.id
    assert.equal((await invoke("list", { kind: "discovery" })).items.length, 0)
    const listed = await invoke("list", { kind: "artifact" })
    assert.equal(listed.items.length, 2)
    assert.ok(!JSON.stringify(listed).includes(observation))

    const opened = await invoke("discovery", { requestId: "read-both", sources: [prior, later] })
    const reading = ref(opened, "discovery")
    const packet = await invoke("read", { id: reading.id })
    assert.deepEqual(packet.sources.map(s => s.source), [prior, later])
    const [one, two] = packet.sources
    assert.equal(one!.text, raw)
    assert.equal(one!.sha256, createHash("sha256").update(raw).digest("hex"))
    assert.deepEqual(one!.exploration, exploration)
    assert.deepEqual(two!.parents, [prior])
    assert.deepEqual(two!.exploration, next.exploration)
    assert.deepEqual(packet.context, [])
    const review = draft(reading, [example(prior, "First"), example(later, "Correction")])
    review.lenses.product[0]!.evidence = [{ source: prior, quote: observation }]
    await assert.rejects(invoke("review", review), { code: "invalid_input", message: "Quote missing or ambiguous." })
    review.lenses.product[0]!.evidence = [{ source: prior, quote: "être seul." }]
    await invoke("review", { ...review, requestId: "verified-quote" })
    assert.equal((await invoke("list", {})).items.length, 0)
  }, true)
})

test("the pinned client negotiates public Skills and reads them without touching the store", async t => {
  const { root } = project(t)
  await session(root, ["--read-only"], async c => {
    const tools = (await c.listTools()).tools
    assert.deepEqual(tools.map(t => t.name).sort(), ["mw_archive", "mw_archive_page", "mw_brief", "mw_explore_view", "mw_get", "mw_ground", "mw_guide", "mw_inbox", "mw_list", "mw_prepare", "mw_read"])
    const skill = new SkillsClient(c)
    assert.ok(skill.supported)
    const { skills } = await skill.list()
    assert.deepEqual(skills.map(s => s.uri).sort(), ["discovery", "explore", "ideation", "implementation", "landing", "planning", "verification"]
      .map(skill => "skill://madewell/" + skill + "/SKILL.md"))
    const explore = await skill.read(skills.find(s => s.uri.includes("/explore/"))!)
    assert.equal(explore.verified, true)
    assert.equal(explore.text, readFileSync("skills/explore/SKILL.md", "utf8"))
    const discovery = await skill.read(skills.find(s => s.uri.includes("/discovery/"))!)
    assert.equal(discovery.verified, true)
    assert.match(discovery.text!, /One Thing/)
    await assert.rejects(c.readResource({ uri: "file:///etc/passwd" }))
    const denied = c.callTool({ name: "mw_plan", arguments: { title: "No", requestId: "deny" } })
    await denied.then(r => assert.equal(r.isError, true), e => assert.equal(typeof e.code, "number"))
    await c.callTool({ name: "mw_list", arguments: {} })
    await poll(c, {})
  })
  assert.deepEqual(readdirSync(root), [])
})

test("events replay across processes, expose only metadata and never duplicate retries", async t => {
  const { root, invoke: viaLocalStore } = project(t)
  const secret = "Private quote never sent as an event"
  const input = { requestId: "reading", sources: [{ name: "Meeting", text: secret }] }
  const start = await session(root, [], async c => {
    assert.ok(c.getServerCapabilities()?.extensions?.["io.modelcontextprotocol/events"])
    const catalog = await c.request({ method: "events/list", params: {} },
      z.object({ events: z.array(z.object({ name: z.string(), delivery: z.array(z.string()) })) }))
    assert.deepEqual(catalog.events, [{ name: event, delivery: ["poll"] }])
    const tools = (await c.listTools()).tools.map(t => t.name)
    assert.deepEqual(tools.sort(), [
      "mw_agenda", "mw_amend", "mw_archive", "mw_archive_page", "mw_brief", "mw_discovery", "mw_explore", "mw_explore_append",
      "mw_explore_control", "mw_explore_view", "mw_get", "mw_ground", "mw_guide",
      "mw_inbox", "mw_list", "mw_plan", "mw_prepare", "mw_read", "mw_review", "mw_revise", "mw_submit"
    ])
    const first = await poll(c, { cursor: null })
    assert.deepEqual(first.events, [])
    const response = await c.callTool({ name: "mw_discovery", arguments: input })
    assert.equal(response.isError, false)
    const retry = await c.callTool({ name: "mw_discovery", arguments: input })
    assert.deepEqual(retry.structuredContent, response.structuredContent)
    assert.deepEqual(await viaLocalStore("discovery", input), response.structuredContent)
    const bad = await c.callTool({ name: "mw_discovery", arguments: { ...input, context: [{kind:"note",text:"Changed"}] } })
    assert.ok(bad.isError)
    assert.doesNotMatch(JSON.stringify(response), new RegExp(secret))
    return first.cursor
  })
  await session(root, ["--read-only"], async c => {
    const one = await poll(c, { cursor: start, maxEvents: 1 })
    assert.equal(one.hasMore, true)
    assert.equal(one.truncated, false)
    assert.equal(one.events[0]?.data.kind, "artifact")
    const two = await poll(c, { cursor: one.cursor })
    assert.equal(two.events.length, 1)
    assert.equal(two.events[0]?.data.kind, "discovery")
    assert.equal(two.hasMore, false)
    assert.notEqual(one.events[0]?.eventId, two.events[0]?.eventId)
    assert.doesNotMatch(JSON.stringify([one, two]), new RegExp(secret))
    assert.deepEqual((await poll(c, { cursor: two.cursor })).events, [])
    assert.deepEqual((await poll(c, { cursor: null })).events, [])
    await assert.rejects(poll(c, { name: "unknown" }), { code: -32023 })
    await assert.rejects(poll(c, { arguments: { extra: true } }), { code: -32602 })
    await assert.rejects(poll(c, { maxEvents: 0 }), { code: -32602 })
  })
})

test("a read-only Explore client can follow a gallery cartridge without project data", async t => {
  const { root } = project(t)
  const read = (c: Client, name?: string) =>
    c.callTool({ name: "mw_guide", arguments: name ? { name } : {} })
  await session(root, ["--read-only"], async c => {
    assert.equal((await read(c, "first-touch")).isError, true)
  }, true)
  await session(root, ["--read-only", "--cartridge", resolve("examples/gallery/cartridge.json")], async c => {
    const { tools } = await c.listTools()
    assert.equal(tools.some(tool => tool.name === "mw_explore"), false)
    const entry = await read(c, "explore")
    const index = z.object({ phases: z.array(z.object({
      id: z.string(), steps: z.array(z.object({ skill: z.string(), from: z.string(), sha256: z.string() }))
    })) }).parse((await read(c)).structuredContent)
    const phase = index.phases.find(p => p.steps.some(s => s.skill === "explore" && s.from === "built-in"))
    assert.deepEqual(phase?.steps.map(s => [s.skill, s.from]), [["explore", "built-in"], ["first-touch", "local"]])
    assert.deepEqual(index.phases.find(p => p.id === "discovery")?.steps.map(s => s.skill), ["discovery"])
    for (const { skill, from, sha256 } of phase!.steps) {
      const result = skill === "explore" ? entry : await read(c, skill)
      const base = from === "built-in" ? "skills" : "examples/gallery/skills"
      const text = readFileSync(resolve(base, skill, "SKILL.md"), "utf8")
      assert.deepEqual(result.structuredContent, { name: skill, text })
      assert.equal(createHash("sha256").update(text).digest("hex"), sha256)
    }
  }, true)
  assert.deepEqual(readdirSync(root), [])
})

test("an older client uses ordinary tools and an explicit cartridge replaces the defaults", async t => {
  const { root } = project(t)
  await session(root, ["--cartridge", resolve("examples/accessibility/cartridge.json")], async c => {
    const { tools } = await c.listTools()
    assert.doesNotMatch(tools.find(t => t.name === "mw_guide")!.description!, /\bexplore\b/i)
    assert.match(tools.find(t => t.name === "mw_explore")!.description!, /^This is a write\./)
    assert.doesNotMatch(tools.find(t => t.name === "mw_explore")!.description!, /mw_guide\(\{"name":"explore"\}\)/)
    const index = await c.callTool({ name: "mw_guide", arguments: {} })
    assert.match(JSON.stringify(index.structuredContent), /field-check/)
    assert.doesNotMatch(JSON.stringify(index.structuredContent), /explore/)
    const result = await c.callTool({ name: "mw_guide", arguments: {name:"field-check"} })
    assert.match(JSON.stringify(result.structuredContent), /next focus position/)
    assert.equal((await c.callTool({ name: "mw_guide", arguments: {name:".."} })).isError, true)
  }, true)
  assert.deepEqual(readdirSync(root), [])
})

test("a client can follow the pinned method and return a draft, but cannot rule, stage, promote or dispatch it", async t => {
  const { root, invoke } = project(t)
  const editing = await invoke("discovery", { requestId: "begin", sources: [{ name: "Original", text: "See this." }] })
  const d = ref(editing, "discovery")
  await session(root, [], async c => {
    const read = await c.callTool({ name: "mw_read", arguments: { id: d.id } })
    assert.match(JSON.stringify(read.structuredContent), /See this/)
    assert.match(JSON.stringify(read.structuredContent), /Operator pass/)
    const args = draft(d, [example(ref(editing, "artifact").id, "Inspect the field")])
    const submitted = await c.callTool({ name: "mw_review", arguments: args })
    assert.equal(submitted.isError, false)
    const brief = await c.callTool({ name: "mw_brief", arguments: { id: d.id, full: true } })
    assert.match(JSON.stringify(brief.structuredContent), /Inspect the field/)
    assert.match(JSON.stringify(brief.structuredContent), /0 staged/)
    for (const name of ["mw_rule", "mw_select", "mw_decide", "mw_delivery", "mw_landing"]) {
      const denied = c.callTool({ name, arguments: { id: d.id, revision: 2, keys: ["R1"], action: "confirm",
        requestId: "denied", by: "agent", words: "Stage this" } })
      await denied.then(r => assert.equal(r.isError, true), e => assert.equal(typeof e.code, "number"))
    }
  })
  assert.equal((await invoke("list", {})).items.length, 0)
  assert.equal((await invoke("read", { id: d.id })).rulings.length, 0)
})

test("a fresh MCP host can return to a corrected proposal on SQLite without prior chat history while preserving older clients", async t => {
  const { root, invoke } = project(t)
  const expectedHash = createHash("sha256").update(readFileSync("skills/explore/SKILL.md", "utf8")).digest("hex")

  // Host A opens an inquiry, records the aim, the guide's route proposal, the operator's qualification, and an analogy, then pauses.
  const hostAResult = await session(root, [], async c => {
    const caps = await c.callTool({ name: "mw_explore_view", arguments: { v: 1, mode: "capabilities" } })
    assert.equal(caps.isError, false)
    assert.deepEqual(caps.structuredContent, {
      v: 1,
      writeModes: ["selected", "session"],
      views: ["index", "recall"],
      methodHashes: [expectedHash]
    })

    const opened = await c.callTool({
      name: "mw_explore_control",
      arguments: { v: 1, requestId: "op-1", action: "open", mode: "session", guideHash: expectedHash }
    })
    assert.equal(opened.isError, false)
    const inquiryId = String(z.object({ inquiryId: z.string() }).parse(opened.structuredContent).inquiryId)

    const t1 = await c.callTool({
      name: "mw_explore_append",
      arguments: {
        v: 1, inquiryId, requestId: "tr-1", expectedRevision: 1,
        name: "Room to wander",
        source: { turnRef: "v-1", by: "operator", text: "I want people to wander freely through the gallery." },
        label: "intent", topics: ["arrival"], links: [],
        progress: "Freedom to wander is the original aim."
      }
    })
    const tr1Id = String(z.object({ traceId: z.string() }).parse(t1.structuredContent).traceId)

    const t2 = await c.callTool({
      name: "mw_explore_append",
      arguments: {
        v: 1, inquiryId, requestId: "tr-2", expectedRevision: 2,
        name: "A possible route",
        source: { turnRef: "v-2", by: "guide", text: "A line on the floor could lead visitors through the rooms." },
        label: "idea", topics: ["arrival"], links: [{ rel: "follows", to: tr1Id }],
        progress: "The guide proposes a continuous route."
      }
    })
    const tr2Id = String(z.object({ traceId: z.string() }).parse(t2.structuredContent).traceId)

    const t3 = await c.callTool({
      name: "mw_explore_append",
      arguments: {
        v: 1, inquiryId, requestId: "tr-3", expectedRevision: 3,
        name: "Where guidance ends",
        source: { turnRef: "v-3", by: "operator", text: "I meant a cue at the entrance — leave the route open." },
        label: "boundary", topics: ["arrival"],
        links: [{ rel: "qualifies", to: tr2Id }, { rel: "follows", to: tr1Id }],
        observation: "An invitation at the threshold might be enough.",
        progress: "Guidance applies at the entrance. A prescribed path conflicts with this statement."
      }
    })
    const tr3Id = String(z.object({ traceId: z.string() }).parse(t3.structuredContent).traceId)

    const t4 = await c.callTool({
      name: "mw_explore_append",
      arguments: {
        v: 1, inquiryId, requestId: "tr-4", expectedRevision: 4,
        name: "A different entrance",
        source: { turnRef: "v-4", by: "operator", text: "A café leaves a book open at the counter." },
        label: "analogy", topics: ["arrival"],
        links: [{ rel: "relates", to: tr2Id }],
        progress: "The open book offers another way to enter."
      }
    })
    const tr4Id = String(z.object({ traceId: z.string() }).parse(t4.structuredContent).traceId)

    const paused = await c.callTool({
      name: "mw_explore_control",
      arguments: { v: 1, inquiryId, requestId: "op-2", action: "pause", expectedRevision: 5 }
    })
    assert.equal(z.object({ state: z.string() }).parse(paused.structuredContent).state, "paused")
    return { inquiryId, tr1Id, tr2Id, tr3Id, tr4Id }
  }, true)

  // Fresh Host B (even in read-only mode) recovers the aim, the guide's proposal, and the operator's governing qualification together, and can suppress the optional analogy.
  await session(root, ["--read-only"], async c => {
    const caps = await c.callTool({ name: "mw_explore_view", arguments: { v: 1, mode: "capabilities" } })
    assert.deepEqual(z.object({ writeModes: z.array(z.string()) }).parse(caps.structuredContent).writeModes, [])

    const recall1 = await c.callTool({
      name: "mw_explore_view",
      arguments: { v: 1, inquiryId: hostAResult.inquiryId, mode: "recall", anchor: hostAResult.tr2Id }
    })
    assert.equal(recall1.isError, false)
    const sc1 = recall1.structuredContent as { items: Array<{ traceId: string, source: { by: string, text: string } }>, optional: string[] }
    assert.deepEqual(sc1.items.map(i => i.traceId), [hostAResult.tr1Id, hostAResult.tr2Id, hostAResult.tr3Id, hostAResult.tr4Id])
    assert.deepEqual(sc1.items.map(i => i.source.by), ["operator", "guide", "operator", "operator"])
    assert.deepEqual(sc1.optional, [hostAResult.tr4Id])
    assert.ok(recall1._meta && typeof recall1._meta === "object" && "madewell/provenance" in recall1._meta)

    const recall2 = await c.callTool({
      name: "mw_explore_view",
      arguments: {
        v: 1,
        inquiryId: hostAResult.inquiryId,
        mode: "recall",
        anchor: hostAResult.tr2Id,
        excludeOptional: [hostAResult.tr4Id]
      }
    })
    const sc2 = recall2.structuredContent as { items: Array<{ traceId: string }>, optional: string[] }
    assert.deepEqual(sc2.items.map(i => i.traceId), [hostAResult.tr1Id, hostAResult.tr2Id, hostAResult.tr3Id])
    assert.deepEqual(sc2.optional, [])
  }, true)

  assert.equal((await invoke("list", { kind: "artifact" })).items.length, 4)
  assert.equal((await invoke("list", { kind: "unit" })).items.length, 0)
})

test("an independent read-only MCP process recovers exact submitted material and visible responses from SQLite", async t => {
  const { root, invoke } = project(t)
  const words = "  Draft on the train.\r\nMixed scripts · 漢字\n"
  const opening = { requestId:"train", sources:[{ name:"Reflection", text:words, by:"Ari", medium:"dictation" }] }
  const reply = { by:"Analyst", text:"  One observation for review.\n" }
  const record = await session(root, [], async c => {
    const intake = await c.callTool({ name:"mw_discovery", arguments:opening })
    assert.equal(intake.isError,false)
    const received = await invoke("discovery",opening)
    const reading = ref(received,"discovery")
    const source = ref(received,"artifact").id
    const data = draft(reading,[example(source,"Read the draft")])
    data.lenses.product[0]!.evidence = [{source,quote:"Draft"}]
    const save = () => c.callTool({name:"mw_review",arguments:{...data,reply}})
    const reviewed = await save()
    assert.equal(reviewed.isError,false)
    assert.deepEqual((await save()).structuredContent,reviewed.structuredContent)
    return reading
  })
  await session(root, ["--read-only"], async c => {
    const tool = (await c.listTools()).tools.find(t=>t.name==="mw_archive")
    assert.equal(tool?.annotations?.readOnlyHint,true)
    const current = await c.callTool({name:"mw_archive",arguments:{id:record.id}})
    const earlier = await c.callTool({name:"mw_archive",arguments:record})
    assert.equal(current.isError,false)
    assert.equal(earlier.isError,false)
    assert.deepEqual(current.structuredContent,await invoke("archive",{id:record.id}))
    assert.deepEqual(earlier.structuredContent,await invoke("archive",record))
    assert.ok(!JSON.stringify(earlier.structuredContent).includes("One observation for review."))
    const body = z.object({
      artifacts:z.array(z.object({data:z.object({text:z.string()})})).length(1),
      replies:z.array(z.object({artifact:z.object({data:z.object({text:z.string()})})})).length(1),
      responseCoverage:z.literal("supplied_replies")
    }).parse(current.structuredContent)
    assert.equal(body.artifacts[0]?.data.text,words)
    assert.equal(body.replies[0]?.artifact.data.text,reply.text)
    assert.equal((await invoke("list",{kind:"artifact"})).items.length,2)
    const changes = await poll(c,{cursor:null})
    assert.doesNotMatch(JSON.stringify(changes),/Draft on the train|One observation for review/)
    assert.equal((await invoke("list",{})).items.length,0)
  })
  const other = project(t)
  await assert.rejects(other.invoke("archive",{id:record.id}), {code:"not_found"})
  assert.deepEqual(readdirSync(other.root),[])
})
