/** @import {Turn, Source, Options, Case, Run, EventData, Return, Output, Adapter, Request, Message} from "./types.d.ts" */
import { randomUUID } from "node:crypto"
import { closeSync, mkdirSync, openSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { check, exchange, hashOf, json, messages, method, read, sha, transcript } from "./sources.mjs"

const time = () => new Date().toISOString()
/** @param {unknown} x */
const serial = (x) => JSON.stringify(x, null, 2) + "\n"
/** @param {string} file @param {string} data */
const create = (file, data) => writeFileSync(file, data, { flag: "wx", mode: 0o600, flush: true })
const label = /^[a-z0-9][a-z0-9_.-]*$/i

/** @param {unknown} input @param {number} fallback @param {number} max */
function number(input, fallback, max) {
  const value = input === undefined ? fallback : Number(input)
  check(Number.isSafeInteger(value) && value > 0 && value <= max, "Invalid positive integer or limit exceeded.")
  return value
}

/** @param {string[]} inputs @param {string[]} files */
export function recordings(inputs, files) {
  const names = new Set()
  return files.map((spec) => {
    const index = spec.indexOf("="),
      name = spec.slice(0, index)
    check(index > 0 && label.test(name) && !names.has(name), "Give each recording a distinct NAME=FILE.")
    names.add(name)
    const source = transcript(spec.slice(index + 1))
    const actual = messages(source, "turns")
    check(
      actual.length <= inputs.length && actual.every((s, i) => inputs[i] === s),
      "Recording " + name + " differs from this case's ordered inputs."
    )
    const replies = pair(source)
    check(replies.some(Boolean), "Recording has no answers.")
    return { name, hash: source.sourceHash, replies }
  })
}

/** @param {Source} source */
export function pair({ turns }) {
  /** @type {(Turn|null)[]} */
  const rows = []
  for (const t of turns) {
    if (t.role === "user") rows.push(null)
    else if (rows.length) {
      const last = rows.at(-1)
      rows[rows.length - 1] = { ...t, text: last ? last.text + "\n\n" + t.text : t.text }
    }
  }
  return rows
}

/** @param {Options} o */
export async function prepare(o) {
  check(o.out && Boolean(o.source) !== Boolean(o.archive), "Supply --source or --archive and a new --out directory.")
  check(!o["archived-method"] || o.archive, "Use --archived-method only with --archive.")
  const saved = o.archive ? await (await import("./archives.mjs")).fromArchive(o.archive, o) : undefined
  const phase = saved?.phase ?? o.phase
  const mode = saved?.mode ?? o.mode ?? (phase === "discovery" ? "reading" : "turns")
  if (mode === "exchange") check(phase === "discovery" && !o.leaf, "Use --phase discovery --mode exchange without --leaf.")
  const source = saved?.source ?? (mode === "exchange" ? await exchange(String(o.source)) : transcript(String(o.source), o.leaf))
  const input = messages(source, mode)
  const guide = await method({ ...o, phase }, mode, saved?.pinned)
  const models = o.model ?? []
  check(
    models.every((s) => /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9_./:+-]+$/.test(s)) && new Set(models).size === models.length,
    "Use distinct, explicit provider/model names."
  )
  const effort = o.effort ?? "high"
  check(["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(effort), "Unknown effort.")
  const budget = models.length ? number(o["max-calls"], input.length * models.length, 1000000) : 0
  const stopCost = o["stop-cost-usd"] === undefined ? undefined : Number(o["stop-cost-usd"])
  check(stopCost === undefined || (Number.isFinite(stopCost) && stopCost > 0), "Invalid spend threshold.")
  const spec = {
    format: 1,
    inputLimit: o["max-input-bytes"] === undefined ? undefined : number(o["max-input-bytes"], 0, Number.MAX_SAFE_INTEGER),
    stopCost,
    id: randomUUID(),
    prepared: time(),
    guide,
    source,
    inputsHash: hashOf(input),
    records: recordings(input, o.record ?? []),
    models,
    effort,
    budget,
    maxOutput: number(o["max-output"], 8192, 1000000),
    timeout: number(o.timeout, 240, 3600)
  }
  const dir = resolve(o.out)
  const packageDir = realpathSync(fileURLToPath(new URL("../../", import.meta.url)))
  const parent = realpathSync(dirname(dir))
  check(
    parent !== packageDir && !parent.startsWith(packageDir + sep),
    "Keep the private case outside the Made Well package."
  )
  mkdirSync(dir, { mode: 0o700 })
  mkdirSync(join(dir, "events"), { mode: 0o700 })
  create(join(dir, "case.json"), serial(spec))
  create(
    join(dir, "inputs.jsonl"),
    input.map((text) => JSON.stringify({ role: "user", content: text })).join("\n") + "\n"
  )
  return load(dir)
}

/** @param {string} directory @returns {Run} */
export function load(directory) {
  check(directory, "Supply --case DIR.")
  const dir = resolve(directory)
  const raw = read(join(dir, "case.json"))
  /** @type {Case} */
  const spec = json(raw)
  check(spec.format === 1, "Unsupported case format.")
  const inputs = messages(spec.source, spec.guide.mode)
  check(
    sha(spec.guide.system) === spec.guide.systemHash && hashOf(inputs) === spec.inputsHash,
    "Changed prompt or source."
  )
  check(
    read(join(dir, "inputs.jsonl")) ===
      inputs.map((text) => JSON.stringify({ role: "user", content: text })).join("\n") + "\n",
    "The inspection copy differs from the pinned input. Prepare a new case."
  )
  const digest = sha(raw)
  const events = []
  for (const f of readdirSync(join(dir, "events")).sort()) {
    const { checksum, ...e } = json(read(join(dir, "events", f)))
    check(
      checksum === hashOf(e) &&
        e.caseHash === digest &&
        e.sequence === events.length + 1 &&
        e.previous === (events.length ? hashOf(events.at(-1)) : digest),
      "Incomplete or changed event sequence."
    )
    events.push(e)
  }
  return { dir, spec, inputs, digest, events }
}

/** Unreported and interrupted usage is unknown. Never price it at zero.
 * @param {Run["events"]} events */
function spend(events) {
  const sent = events.filter(e => e.kind === "request")
  const responses = events.filter(e => e.kind === "response")
  const costKnown = sent.length === responses.length && responses.every(e => e.usage.cost !== null)
  return {
    inputBytes: sent.some(e => e.inputBytes == null) ? null : sent.reduce((sum, e) => sum + (e.inputBytes ?? 0), 0),
    reportedCost: costKnown ? responses.reduce((sum, e) => sum + (e.usage.cost ?? 0), 0) : null,
    providerBilled: costKnown && sent.length > 0 && responses.every(e => e.usage.billed === true)
  }
}

/** @param {Run} run */
export function summary({ dir, spec, digest, inputs, events }) {
  const started = events.filter((e) => e.kind === "request").length
  return {
    directory: dir,
    caseHash: digest,
    sourceHash: spec.source.sourceHash,
    ...(spec.source.archive && { archive: spec.source.archive }),
    phase: spec.guide.phase,
    mode: spec.guide.mode,
    systemHash: spec.guide.systemHash,
    inputs: inputs.length,
    inputHash: spec.inputsHash,
    historical: spec.records.map((r) => r.name),
    models: spec.models,
    effort: spec.effort,
    maxOutput: spec.maxOutput,
    plannedCalls: spec.models.length * inputs.length,
    callLimit: spec.budget,
    callsStarted: started,
    experiment: spec.guide.mode === "exchange" ? "participatory discovery" :
      spec.guide.mode === "turns" ? "recorded conversation replay" : "blind historical reading",
    inputLimit: spec.inputLimit ?? null,
    stopCost: spec.stopCost ?? null,
    ...spend(events),
    completed: events.filter((e) => e.kind === "response" && e.status === "stop").length
  }
}

/** @param {Run} run @param {EventData} data */
function append(run, data) {
  const sequence = run.events.length + 1
  const event = {
    sequence,
    caseHash: run.digest,
    previous: sequence === 1 ? run.digest : hashOf(run.events.at(-1)),
    at: time(),
    ...data
  }
  create(
    join(run.dir, "events", String(sequence).padStart(9, "0") + ".json"),
    serial({ ...event, checksum: hashOf(event) })
  )
  run.events.push(event)
  return event
}

const known = ["stop", "length", "aborted", "error", "tool_request", "model_mismatch", "unknown_model", "timeout", "missing_session", "rate_limited", "auth_unavailable"]
/** @param {unknown} x */
const count = (x) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null)
/** @param {Return} answer @returns {Output} */
function safeResult(answer) {
  const text = typeof answer?.text === "string" ? answer.text : ""
  const status = known.includes(answer?.status) ? answer.status : "error"
  const u = answer?.usage
  return {
    status: status === "stop" && !text.trim() ? "empty" : status,
    text,
    usage: {
      input: count(u?.input),
      output: count(u?.output),
      cacheRead: count(u?.cacheRead),
      cacheWrite: count(u?.cacheWrite),
      totalTokens: count(u?.totalTokens),
      cost: count(u?.cost?.total),
      billed: typeof u?.cost?.totalFromProvider === "boolean" ? u.cost.totalFromProvider : null
    }
  }
}

/** @param {Adapter} adapter @param {Request} args */
async function reply(adapter, args) {
  const timeoutMs = args.timeout * 1000
  const controller = new AbortController()
  let timer
  try {
    /** @type {Promise<Return>} */
    const cancel = new Promise((resolve) => {
      timer = setTimeout(() => {
        controller.abort()
        resolve({ status: "timeout" })
      }, timeoutMs)
    })
    return safeResult(await Promise.race([cancel, adapter.reply({ ...args, timeoutMs, signal: controller.signal })]))
  } catch {
    // A provider exception may include headers, credentials, or customer text.
    return safeResult({ status: controller.signal.aborted ? "timeout" : "error" })
  } finally {
    clearTimeout(timer)
  }
}

// Supply only the target's own visible history. A repeat after an uncertain or
// failed call needs a new, explicit --retry and consumes another budget slot.
/** @param {string} directory @param {string} approved @param {Adapter} adapter */
export async function execute(directory, approved, adapter, retry = false) {
  const lock = join(resolve(directory), "running")
  const fd = openSync(lock, "wx", 0o600)
  try {
    writeFileSync(fd, String(process.pid))
    const run = load(directory)
    const { spec, inputs, events } = run
    check(
      approved === run.digest && spec.models.length && spec.budget > 0,
      "Select a prepared case and confirm its exact hash."
    )
    check(
      events.every((x) => x.kind !== "request" || x.adapter === adapter.name),
      "Adapter changed. Prepare a separate case."
    )
    for (const model of spec.models) {
      /** @type {Message[]} */
      const history = []
      for (let index = 0; index < inputs.length; index++) {
        const turn = index + 1
        const prior = events.filter((e) => e.model === model && e.turn === turn)
        const completed = prior.find((e) => e.kind === "response" && e.status === "stop")
        const at = prior[0]?.kind === "request" ? prior[0].userAt : time()
        const input = inputs[index]
        check(input !== undefined, "Replay input is missing.")
        history.push({ role: "user", text: input, at })
        if (completed?.kind === "response") {
          history.push({ role: "assistant", text: completed.text, at: completed.at })
          continue
        }
        if (prior.length && !retry) break
        const attempts = prior.filter((e) => e.kind === "request").length
        const requests = events.filter((e) => e.kind === "request")
        const restarts = requests.filter((e) => e.model === model && e.attempt > 1).length
        if ((prior.length && restarts >= 14) || requests.length >= spec.budget) break
        const call = randomUUID()
        const args = {
          // Stable across resumes, independent of real sessions, input words and other arms.
          sessionId: "mw-" + hashOf([spec.id, model]).slice(0, 32),
          model,
          system: spec.guide.system,
          history: structuredClone(history),
          effort: spec.effort,
          maxOutput: spec.maxOutput,
          timeout: spec.timeout
        }
        const inputBytes = Buffer.byteLength(args.system) +
          args.history.reduce((n, message) => n + Buffer.byteLength(message.text), 0)
        const used = spend(events)
        if (spec.inputLimit !== undefined && (used.inputBytes === null || used.inputBytes + inputBytes > spec.inputLimit)) break
        if (spec.stopCost !== undefined && (used.reportedCost === null || used.reportedCost >= spec.stopCost)) break
        const request = append(run, {
          inputBytes,
          kind: "request",
          model,
          turn,
          call,
          attempt: attempts + 1,
          adapter: adapter.name,
          inputHash: hashOf(args),
          userAt: at
        })
        const response = await reply(adapter, args)
        const result = append(run, {
          kind: "response",
          model,
          turn,
          call,
          elapsedMs: Date.now() - Date.parse(request.at),
          ...response
        })
        if (result.kind !== "response" || result.status !== "stop") break
        history.push({ role: "assistant", text: result.text, at: result.at })
      }
    }
    return run
  } finally {
    closeSync(fd)
    unlinkSync(lock)
  }
}
