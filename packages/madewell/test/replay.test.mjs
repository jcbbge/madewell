import assert from "node:assert/strict"
import { readFileSync, writeFileSync, mkdtempSync, rmSync, statSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import test from "node:test"
import { execute, load, prepare, summary } from "../examples/replay/case.mjs"
import { report } from "../examples/replay/report.mjs"
import { hashOf, transcript } from "../examples/replay/sources.mjs"

const bin = fileURLToPath(new URL("../examples/replay/replay.mjs", import.meta.url))
const cartridge = fileURLToPath(new URL("../examples/replay/cartridge.json", import.meta.url))
/** @type {[string, string]} */
const model = ["one/first", "two/second"]
const sample = /** @type {const} */ ([
  { role: "user", text: "/end\n  first idea — café 🙂 " },
  { role: "assistant", text: "original only" },
  { role: "user", text: "future <script>alert(0)</script>" },
  { role: "assistant", text: "another control" }
])
/** @param {import("node:test").TestContext} t @param {object[]} [entries] */
function files(t, entries = [...sample]) {
  const dir = mkdtempSync(join(tmpdir(), "mw-replay-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const source = join(dir, "source.json")
  writeFileSync(source, JSON.stringify({ turns: entries }))
  return { source, out: join(dir, "case"), model }
}
/** @param {string} path */
const get = (path) => readFileSync(path, "utf8")
/** @param {string} text */
const ok = (text) => ({ text, status: "stop" })

test("turns stay blind, preserve literal bytes, isolate candidates and never re-bill a complete run", async (t) => {
  const c = await prepare(files(t))
  assert.equal(c.inputs.length, 2)
  assert.equal(statSync(c.dir).mode & 0o777, 0o700)
  assert.equal(statSync(join(c.dir, "case.json")).mode & 0o777, 0o600)
  /** @type {import("../examples/replay/types.d.ts").Invocation[]} */
  const requests = []
  /** @type {import("../examples/replay/types.d.ts").Adapter} */
  const adapter = {
    name: "example",
    reply(args) {
      requests.push(args)
      return { ...ok(args.model + " answer"), thinking: "PRIVATE", usage: { totalTokens: 17 } }
    }
  }
  await assert.rejects(execute(c.dir, "wrong", adapter))
  const run = await execute(c.dir, c.digest, adapter)
  await execute(c.dir, c.digest, adapter, true)
  assert.deepEqual(
    requests.map((q) => q.model),
    [model[0], model[0], model[1], model[1]]
  )
  assert.ok(requests[0] && requests[2])
  for (const i of [0, 2]) {
    const first = requests[i], next = requests[i + 1]
    assert.ok(first && next)
    assert.deepEqual(
      first.history.map((t) => t.text),
      [sample[0].text]
    )
    assert.deepEqual(
      next.history.map((t) => t.text),
      [sample[0].text, first.model + " answer", sample[2].text]
    )
    assert.equal(first.system, c.spec.guide.system)
    assert.equal(first.sessionId, next.sessionId)
    assert.match(first.sessionId, /^mw-[a-f0-9]{32}$/)
    assert.notEqual(requests[0].sessionId, requests[2].sessionId)
    assert.ok(!JSON.stringify(requests[i]).includes("original only"))
  }
  assert.equal(summary(run).completed, 4)
  assert.ok(run.events[1])
  assert.equal(run.events[1].kind, "response")
  assert.equal(run.events[1].usage.totalTokens, 17)
  assert.equal(run.events[1].usage.output, null)
  assert.ok(!JSON.stringify(run.events).includes("PRIVATE"))
  assert.ok(run.events[0])
  assert.equal(run.events[0].kind, "request")
  assert.equal(
    run.events[0].inputHash,
    hashOf(Object.fromEntries(Object.entries(requests[0]).filter(([k]) => !["signal", "timeoutMs"].includes(k))))
  )
  const page = get(report(run))
  assert.ok(page.includes("original only") && page.includes("&lt;script&gt;") && !page.includes("<script>"))
})

test("Discovery receives one complete, attributed source and no Pi instructions, hidden content or tool output", async (t) => {
  const opts = files(t)
  const messages = [
    { role: "system", content: "OMIT" },
    { role: "user", content: [{ type: "text", text: "ask" }] },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "OMIT" },
        { type: "toolCall", name: "OMIT" }
      ]
    },
    { role: "toolResult", content: "OMIT" },
    { role: "assistant", content: [{ type: "text", text: "visible" }] }
  ]
  const events = [
    { type: "session", id: "session" },
    ...messages.map((message, i) => ({
      type: "message",
      message,
      id: String(i + 1),
      parentId: i === 0 ? null : String(i)
    }))
  ]
  writeFileSync(opts.source, events.map((x) => JSON.stringify(x)).join("\n"))
  const c = await prepare({ ...opts, phase: "discovery", cartridge })
  assert.equal(c.inputs.length, 1)
  assert.ok(c.inputs[0])
  assert.deepEqual(JSON.parse(c.inputs[0]), [
    { turn: 1, role: "user", text: "ask" },
    { turn: 2, role: "assistant", text: "visible" }
  ])
  assert.equal(JSON.stringify(c.spec).includes("OMIT"), false)
  assert.equal(c.spec.guide.steps[0]?.skill, "discovery")
  events.push({ type: "message", id: "other", parentId: "2", message: { role: "assistant", content: "other branch" } })
  writeFileSync(opts.source, events.map((x) => JSON.stringify(x)).join("\n"))
  assert.throws(() => transcript(opts.source), /branches/)
  assert.deepEqual(
    transcript(opts.source, "other").turns.map((x) => x.text),
    ["ask", "other branch"]
  )
  assert.throws(() => transcript(opts.source, "missing"), /leaf/)
})

test("recordings match in order, show partial coverage and cannot change the prompts", async (t) => {
  const opts = files(t)
  const a = join(opts.source + ".jsonl")
  writeFileSync(
    a,
    sample
      .slice(0, 2)
      .map((x) => JSON.stringify(x))
      .join("\n")
  )
  const c = await prepare({ ...opts, record: ["Earlier=" + a] })
  assert.equal(c.spec.records[0]?.replies.length, 1)
  assert.match(get(report(c)), /missing/)
  writeFileSync(a, JSON.stringify([{ role: "user", content: "wrong" }, sample[1]]))
  await assert.rejects(prepare({ ...opts, out: opts.out + "2", record: ["Earlier=" + a] }), /differs/)
  assert.throws(() => report(c, [opts.out + "2"]))
  const d = await prepare({ ...opts, out: opts.out + "3", phase: "discovery" })
  assert.throws(() => report(c, [d.dir]), /identical/)
  const p = join(c.dir, "notes.json")
  const notes = {
    cases: [c.digest],
    by: "Reviewer",
    title: "Read",
    summary: "X",
    notes: [{ turn: 1, title: "Cue", text: "<note>", dependent: true }]
  }
  writeFileSync(p, JSON.stringify(notes))
  const html = get(report(c, [], p))
  assert.ok(html.includes("&lt;note&gt;") && html.includes("original reply"))
  assert.ok(!JSON.stringify(load(c.dir).spec).includes("<note>"))
  assert.throws(() => report(d, [], p), /different cases/)
})

test("partial output, manual retry and budget exhaustion survive a new process", async (t) => {
  const c = await prepare({ ...files(t), model: [model[0]], "max-calls": 2 })
  let calls = 0
  const adapter = {
    name: "bounded",
    reply() {
      return ++calls === 1 ? { status: "length", text: "partial" } : ok("retry")
    }
  }
  const first = await execute(c.dir, c.digest, adapter)
  assert.equal(summary(first).completed, 0)
  assert.match(get(report(first)), /partial/)
  await execute(c.dir, c.digest, adapter)
  assert.equal(calls, 1)
  const final = await execute(c.dir, c.digest, adapter, true)
  assert.equal(calls, 2)
  assert.equal(summary(final).completed, 1)
  assert.deepEqual(
    final.events.filter((e) => e.kind === "request").map((e) => e.turn),
    [1, 1]
  )
  assert.equal(load(c.dir).events.length, 4)
})

test("15 starts cap repeated failures, exceptions stay private, success can exceed 15 turns", async (t) => {
  const opts = files(t)
  const c = await prepare({ ...opts, model: [model[0]], "max-calls": 99 })
  const adapter = {
    name: "failing",
    reply() {
      throw Error("private key")
    }
  }
  for (let i = 0; i < 17; i++) await execute(c.dir, c.digest, adapter, true)
  const done = load(c.dir)
  assert.equal(summary(done).callsStarted, 15)
  assert.ok(!JSON.stringify(done).includes("private key"))
  const long = await prepare({ ...files(t, Array(16).fill(sample[0])), model: [model[0]] })
  assert.equal(summary(await execute(long.dir, long.digest, { name: "ok", reply: () => ok("ok") })).completed, 16)
})

test("pin guide, reject unsafe reuse, handle literal commands and keep files out of the source", async (t) => {
  const opts = files(t)
  const guide = opts.source + ".md"
  writeFileSync(guide, "exact\n")
  const c = await prepare({ ...opts, guide })
  assert.equal(c.spec.guide.system, "exact\n")
  await assert.rejects(prepare(opts), { code: "EEXIST" })
  assert.ok(!get(join(c.dir, "inputs.jsonl")).includes("original only"))
  writeFileSync(join(c.dir, "inputs.jsonl"), "changed")
  assert.throws(() => load(c.dir), /inspection copy/)
  await assert.rejects(prepare(files(t, [{ role: "user", text: "file", images: 1 }])), /text-only/)
  const custom = await prepare({ ...files(t), cartridge, phase: "evaluation" })
  assert.equal(custom.spec.guide.steps[0]?.skill, "conversation-replay")
})

test("CLI does not import an adapter until given the reviewed case hash", (t) => {
  const { source, out } = files(t)
  const adapter = source + ".mjs"
  writeFileSync(adapter, 'export function reply({history}){return {status:"stop",text:"echo " + history.length}}')
  /** @param {string[]} args */
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" })
  const preview = run("prepare", "--source", source, "--out", out, "--model", model[0])
  const s = JSON.parse(preview.stdout)
  assert.equal(s.callsStarted, 0)
  const refused = run("run", "--case", out, "--adapter", adapter)
  assert.equal(refused.status, 1)
  assert.equal(readdirSync(join(out, "events")).length, 0)
  const issued = run("run", "--case", out, "--adapter", adapter, "--live", s.caseHash)
  assert.equal(issued.status, 0)
  assert.match(issued.stderr, /recorded conversation replay.*calls used/)
  assert.deepEqual(
    load(out)
      .events.filter((e) => e.kind === "response")
      .map((e) => e.text),
    ["echo 1", "echo 3"]
  )
})

test("input reservations and reported spend stop before the next replay request, including on resume", async t => {
  const opts = files(t)
  const guide = opts.source + ".md"
  writeFileSync(guide, "é")
  const bytes = Buffer.byteLength("é" + sample[0].text)
  const short = await prepare({ ...opts, guide, "max-input-bytes": bytes })
  const adapter = { name: "fixed", reply: () => ({ ...ok("Example?"), usage: { cost: { total: 0.04 } } }) }
  for (let n = 0; n < 2; n++) {
    const metrics = summary(await execute(short.dir, short.digest, adapter, true))
    assert.equal(metrics.inputBytes, bytes)
    assert.equal(metrics.callsStarted, 1)
    assert.equal(metrics.reportedCost, 0.04)
    assert.equal(metrics.providerBilled, false)
  }
  for (const known of [true, false]) {
    const limited = await prepare({ ...files(t), "stop-cost-usd": 0.04 })
    const trial = await execute(limited.dir, limited.digest, known ? adapter : { name: "unknown", reply: () => ok("hello") })
    assert.equal(summary(trial).callsStarted, 1)
    assert.equal(summary(trial).reportedCost, known ? 0.04 : null)
    assert.match(get(report(trial)), /1 word\b/)
  }
  await assert.rejects(prepare({ ...files(t), "stop-cost-usd": "nan" }), /spend/)
  await assert.rejects(prepare({ ...files(t), "max-input-bytes": -1 }), /positive/)
})

test("interrupted calls count, and an explicit retry receives only the previous successful history", async (t) => {
  const opts = files(t)
  const c = await prepare({ ...opts, model: [model[0]], "max-calls": 3 })
  const adapter = { name: "offline", reply: () => ok("saved") }
  await execute(c.dir, c.digest, adapter)
  // Simulate an abrupt exit after the second durable request and before the return.
  rmSync(join(c.dir, "events", "000000004.json"))
  const opened = await execute(c.dir, c.digest, adapter)
  assert.equal(summary(opened).callsStarted, 2)
  assert.equal(summary(opened).completed, 1)
  assert.match(get(report(opened)), /interrupted/)
  /** @type {string[][]} */
  const seen = []
  const complete = await execute(
    c.dir,
    c.digest,
    {
      ...adapter,
      reply(args) {
        seen.push(args.history.map((h) => h.text))
        return ok("recovered")
      }
    },
    true
  )
  assert.equal(summary(complete).completed, 2)
  assert.deepEqual(seen, [[sample[0].text, "saved", sample[2].text]])
  assert.ok(complete.events[2] && complete.events[3])
  assert.equal(complete.events[2].kind, "request")
  assert.equal(complete.events[3].kind, "request")
  assert.equal(complete.events[2].inputHash, complete.events[3].inputHash)
})

test("an offline adapter may fail on one model without crossing into the next", async (t) => {
  const c = await prepare(files(t))
  /** @type {string[][]} */
  const seen = []
  const run = await execute(c.dir, c.digest, {
    name: "isolated",
    reply({ model: target, history }) {
      seen.push(history.map((t) => t.text))
      return target === model[0] ? { status: "stop", text: " " } : ok("other")
    }
  })
  assert.ok(run.events[1])
  assert.equal(run.events[1].kind, "response")
  assert.equal(run.events[1].status, "empty")
  assert.equal(summary(run).completed, 2)
  assert.deepEqual(
    seen.map((h) => h.length),
    [1, 1, 3]
  )
  assert.deepEqual(seen[2], [sample[0].text, "other", sample[2].text])
  await assert.rejects(
    execute(c.dir, c.digest, { name: "replacement", reply: () => ok("wrong") }, true),
    /Adapter changed/
  )
})

test("a reviewer can compare two guides on identical inputs without giving the candidates the review", async (t) => {
  const opts = files(t)
  const a = await prepare(opts)
  const file = opts.source + ".md"
  writeFileSync(file, "Alternate prompt")
  const b = await prepare({ ...opts, out: opts.out + "-other", guide: file })
  const page = get(report(a, [b.dir]))
  assert.ok(page.includes("Alternate prompt") && page.includes(a.spec.guide.systemHash.slice(0, 10)))
  assert.equal(summary(b).callsStarted, 0)
  assert.notEqual(a.spec.guide.systemHash, b.spec.guide.systemHash)
  assert.equal(a.spec.inputsHash, b.spec.inputsHash)
})

test("comparing identical user turns preserves distinct original exchanges and identifies the cases", async (t) => {
  const a = await prepare(files(t))
  const b = await prepare(files(t, [sample[0], { ...sample[1], text: "different context" }, ...sample.slice(2)]))
  const html = get(report(a, [b.dir]))
  assert.match(html, /original only/)
  assert.match(html, /different context/)
  assert.match(html, new RegExp("Case " + b.digest.slice(0, 10)))
  assert.equal(a.spec.inputsHash, b.spec.inputsHash)
})

test("a changed last reply halts resumption and cases cannot go into the distributable package", async (t) => {
  const opts = files(t)
  await assert.rejects(prepare({ ...opts, out: bin + ".private" }), /outside the Made Well package/)
  const a = await prepare(opts)
  let calls = 0
  const adapter = {
    name: "trusted",
    reply() {
      calls++
      return ok("visible")
    }
  }
  await execute(a.dir, a.digest, adapter)
  const file = join(a.dir, "events", "000000008.json")
  writeFileSync(file, get(file).replace("visible", "changed"))
  await assert.rejects(execute(a.dir, a.digest, adapter, true), /event sequence/)
  assert.equal(calls, 4)
})
