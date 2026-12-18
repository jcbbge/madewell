#!/usr/bin/env node
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { basename, resolve } from "node:path"
import { parseArgs } from "node:util"
import { Effect } from "effect"
import { z } from "zod"
import { renderPlan, run } from "./application.ts"
import { commands, descriptions, type Command, type Input, type Ref } from "./contract.ts"
import { defaultGrant, ExploreGrantService } from "./explore.ts"
import { readScope } from "./inspect.ts"
import { guide, methods } from "./methods.ts"
import { isRead as readCommand } from "./roles.ts"
import { sqlite } from "./sqlite.ts"
import { failure, invalid, MadeWellError } from "./store.ts"

const usage = {
  start: [
    "mw guide explore",
    "mw explore_view --input capabilities.json",
    "mw discovery - --kind idea --medium dictation --as analyst",
    "mw discovery turn.txt --kind chat --as scribe --by Lee",
    "mw discovery --append-to DISCOVERY_ID@REVISION --note 'The printed example was upside down.'",
    "mw discovery meeting.txt --note 'Check what already exists'",
    "mw explore notes.txt other.txt",
    "mw read DISCOVERY_ID",
    "mw archive ID@REVISION",
    "mw prepare WORKUNIT_ID@REVISION",
    "mw deliver --input step.json",
    "mw submit --input evidence.json",
    "mw land --input destination.json",
    "mw ground DISCOVERY_ID 'an alias' 'another term'",
    "mw review --input review.json",
    "mw brief DISCOVERY_ID --full",
    "mw rule confirm DISCOVERY_ID@REVISION ROUTE --by me --reason 'This is the remaining gap.'",
    "mw inbox",
    "mw list --state staged --group-by area",
    "mw get ID",
    "mw select promote ID@REVISION --by me --reason 'Ready'",
    "mw plan 'This session' --minutes 20",
    "mw mcp --read-only",
    "mw executor"
  ],
  more: "Use mw help COMMAND for a schema. Supply JSON via --input FILE or --input - for stdin.",
  options: "Use --project DIR for local data or --rivet KEY for an explicitly configured shared project, --request-id ID for retries and --cartridge FILE with discovery, prepare, deliver, guide, serve or mcp. Git inspection is opt-in via --scope FILE on ground, serve or mcp. Use --packet on discovery for the complete handoff.",
  commands: { ...descriptions, explore: "Start with mw guide explore. " + descriptions.explore,
    guide: "List methods or open one by name.", mcp: "Serve MCP on stdio.",
    executor: "Expose search and execute on stdio through a configured Executor member connection.",
    serve: "Serve authenticated MCP over Streamable HTTP with the Rivet actor host. Requires --rivet KEY.",
    view: "Display a session checklist. Add --watch for a foreground viewer." }
}

function flags(args: string[]) {
  const option = { type: "string" } as const
  const flag = { type: "boolean" } as const
  try {
    return parseArgs({ args, allowPositionals: true, options: {
      scope: option, project: option, rivet: option, input: option, "request-id": option, cartridge: option,
      help: { ...flag, short: "h" }, "read-only": flag, watch: flag, full: flag, packet: flag, markdown: flag, blind: flag, operator: option,
      kind: option, state: option, area: option, owner: option, priority: option, sort: option,
      as: option, medium: option, "append-to": option,
      "group-by": option, discovery: option, cursor: option, limit: option, blocked: flag,
      note: { ...option, multiple: true }, by: option, reason: option, minutes: option
    } })
  } catch (error) {
    return invalid(error instanceof Error ? error.message : "Invalid option.", "Run mw help.")
  }
}

function sourceFile(path: string) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path === "-" ? 0 : path))
  } catch {
    return invalid("Could not read input.", "Choose a readable UTF-8 file or use - for stdin.")
  }
}
function object(path: string): Record<string, unknown> {
  const raw = sourceFile(path)
  try {
    const result: unknown = JSON.parse(raw)
    if (result && typeof result === "object" && !Array.isArray(result)) return result as Record<string, unknown>
  } catch { /* Report a short, source-free error below. */ }
  return invalid("Expected a JSON object.", "Run mw help COMMAND for the input shape.")
}

function revision(key?: string): Ref {
  const [id, n, ...rest] = key?.split("@") ?? []
  if (!id || !n || rest.length || !/^[1-9]\d*$/u.test(n)) return invalid("Use ID@REVISION from mw list.")
  return { id, revision: Number(n) }
}

async function shared() {
  try { return await import("./rivet/host.ts") } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ERR_MODULE_NOT_FOUND" && error.message.includes("rivetkit")) {
      return invalid("The shared backend requires RivetKit.", "Install rivetkit@3.1.3 beside Made Well.")
    }
    throw error
  }
}

async function main() {
  const { values: v, positionals } = flags(process.argv.slice(2))
  const [name = "help", ...args] = positionals
  const expect = (allowed: string[], count?: number) => {
    const bad = Object.keys(v).find(k => k !== "project" && k !== "rivet" && !allowed.includes(k))
    if (bad) invalid("Unexpected option --" + bad + " for " + name + ".")
    if (count !== undefined && args.length !== count) invalid("Unexpected number of arguments for " + name + ".")
  }
  if (name === "help" || v.help) {
    const target = name === "help" ? args[0] : name
    if (!target) return usage
    if (!Object.hasOwn(usage.commands, target)) return invalid("Unknown command.", "Run mw help.")
    const op = target as Command
    return { name: target, description: usage.commands[op],
      input: Object.hasOwn(commands, op) ? z.toJSONSchema(commands[op], { io: "input" }) : undefined }
  }
  if (v.rivet !== undefined && v.project !== undefined) invalid("Choose either --rivet KEY or --project DIR.")
  if (name === "executor") {
    expect(["read-only"], 0)
    if (v.rivet !== undefined || v.project !== undefined) return invalid("Executor selects the project at the upstream server.")
    const { serveBridge } = await import("./executor.ts")
    return serveBridge(!!v["read-only"])
  }
  if (name === "serve") {
    expect(["cartridge", "read-only", "scope"], 0)
    if (!v.rivet) return invalid("The shared host requires --rivet KEY.")
    const { serve } = await shared()
    await serve(v.rivet, !!v["read-only"], v.cartridge, v.scope)
    // The native Rivet runtime can retain callbacks after a successful drain.
    process.exit(0)
  }
  if (name === "mcp" && v.rivet !== undefined) {
    return invalid("Shared agent calls go through Executor.", "Use mw executor with a member credential.")
  }
  const storage = v.rivet === undefined ? sqlite(resolve(v.project ?? ".")) :
    (await shared()).operatorStore(v.rivet)
  if (name === "mcp") {
    expect(["cartridge", "read-only", "scope"], 0)
    const { startServer } = await import("./mcp.ts")
    const handle = await startServer({ storage, methods: methods(v.cartridge), scope: v.scope ? readScope(v.scope) : undefined, readOnly: v["read-only"] })
    process.once("SIGTERM", () => { void handle.close() })
    process.once("SIGINT", () => { void handle.close() })
    return
  }
  if (name === "guide") {
    expect(["cartridge"])
    if (args.length > 1) invalid("Use mw guide or mw guide NAME.")
    return guide(methods(v.cartridge), args[0])
  }
  if (name === "view") {
    expect(["watch"], 1)
    const read = () => Effect.runPromise(run("get", { id: args[0]! }).pipe(Effect.provide(storage)))
    let last = 0
    const show = async () => {
      const p = await read()
      if (p.kind !== "plan") return invalid("Choose a plan ID from mw list --kind plan.")
      if (last === p.revision) return
      last = p.revision
      const clear = v.watch && process.stdout.isTTY ? "\x1b[2J\x1b[H" : ""
      process.stdout.write(clear + renderPlan(p.data.phases) + "\n")
    }
    await show()
    if (v.watch) {
      const { setInterval } = await import("node:timers/promises")
      for await (const _ of setInterval(1000)) await show()
    }
    return
  }
  if (!Object.hasOwn(commands, name)) return invalid("Unknown command.", "Run mw help.")
  const op = name as Command
  const isRead = readCommand(op)
  const edit = ["request-id"]
  let input: Record<string, unknown>
  if (v.input !== undefined) {
    expect(isRead ? ["input", ...(op === "brief" ? ["markdown"] : op === "ground" ? ["scope"] : op === "prepare" ? ["cartridge"] : op === "explore_view" ? ["cartridge", "read-only"] : [])] :
      ["input", ...edit, ...(op === "discovery" ? ["cartridge", "packet"] : op === "explore_control" || op === "deliver" ? ["cartridge"] : [])], 0)
    input = object(v.input)
  } else if (op === "prepare") {
    expect(["cartridge"], 1)
    input = revision(args[0]!)
  } else if (op === "brief" || op === "read") {
    expect(op === "brief" ? ["full", "markdown"] : [], 1)
    input = op === "brief" ? { id: args[0], full: v.full } : { id: args[0] }
  } else if (op === "inbox") {
    expect([], 0)
    input = {}
  } else if (op === "ground") {
    expect(["scope"])
    input = { id: args[0], terms: args.slice(1) }
  } else if (op === "rule") {
    expect([...edit, "by", "reason"])
    const [action, key, ...keys] = args
    input = { action, ...revision(key), keys, by: v.by, words: v.reason }
  } else if (op === "get" || op === "archive") {
    expect([], 1)
    input = args[0]!.includes("@") ? revision(args[0]) : { id: args[0]! }
  } else if (op === "list") {
    expect(["kind", "owner", "area", "state", "priority", "discovery", "blocked", "sort", "cursor", "group-by", "limit"], 0)
    const { kind, owner, area, state, priority, discovery, blocked, sort, cursor } = v
    input = { kind, owner, area, state, priority, discovery, blocked, sort, cursor,
      groupBy: v["group-by"], limit: v.limit === undefined ? undefined : Number(v.limit) }
  } else if (op === "explore" || op === "discovery") {
    expect([...edit, "kind", ...(op === "discovery" ?
      ["note", "blind", "operator", "cartridge", "packet", "as", "medium", "by", "append-to"] : [])])
    const appendTo = v["append-to"] === undefined ? undefined : revision(v["append-to"])
    if (!args.length && !(appendTo && v.note?.length)) {
      return invalid("Choose one or more sources.", "Supply filenames, - for stdin or --input FILE.")
    }
    const material = args.map(path => op === "discovery" && /^art_[0-9a-f]{32}$/.test(path) ? path : {
      kind: v.kind ?? "notes", name: path === "-" ? "stdin" : basename(path), text: sourceFile(path),
      ...(op === "discovery" ? { medium: v.medium, by: v.by } : {})
    })
    if ((v.medium !== undefined || v.by !== undefined) && material.every(s => typeof s === "string")) {
      return invalid("--medium and --by apply only to new source text.", "Use --input FILE for attributed context.")
    }
    input = op === "explore" ? { artifacts: material } : {
      sources: material, mode: v.blind ? "blind" : "live", operator: v.operator, appendTo,
      participation: v.as === undefined ? undefined : { as: v.as },
      context: (v.note ?? []).map(text => ({ kind: "note", text }))
    }
  } else if (op === "plan") {
    expect([...edit, "minutes"], 1)
    input = { title: args[0], budgetMinutes: v.minutes === undefined ? undefined : Number(v.minutes) }
  } else if (op === "agenda") {
    const [key, action, num, label] = args
    expect(edit, action === "step" ? 4 : 3)
    if (!action || !["phase", "step", "check", "uncheck"].includes(action)) return invalid(
      "Use mw agenda PLAN@REV phase TITLE, step PHASE TEXT, check PHASE.STEP or uncheck PHASE.STEP.")
    const numbers = num?.split(".") ?? []
    if (["check", "uncheck"].includes(action) && numbers.length !== 2) return invalid("Use PHASE.STEP, e.g. 1.2.")
    input = { ...revision(key), change: action === "phase" ? { op: action, title: num } :
      action === "step" ? { op: action, phase: Number(num), text: label } :
      { op: "check", phase: Number(numbers[0]), step: Number(numbers[1]), done: action === "check" } }
  } else if (op === "select") {
    expect([...edit, "by", "reason"])
    const [action, ...refs] = args
    input = { action, units: refs.map(revision), by: v.by, reason: v.reason }
  } else {
    return invalid("This command takes --input FILE or --input -.", "Run mw help " + op + ".")
  }
  if (!isRead) {
    if (Object.hasOwn(input, "requestId") && v["request-id"] !== undefined && input.requestId !== v["request-id"]) {
      invalid("Choose one request ID.")
    }
    if (!Object.hasOwn(input, "requestId")) input.requestId = v["request-id"] ?? randomUUID()
  }
  const catalog = v.cartridge ? methods(v.cartridge) : undefined
  const grant = v["read-only"] ? defaultGrant(true) : undefined
  const Base = run(op, input as Input<Command>, catalog, v.scope ? readScope(v.scope) : undefined)
  const WithGrant = grant ? Base.pipe(Effect.provideService(ExploreGrantService, grant)) : Base
  const response = await Effect.runPromise(WithGrant.pipe(Effect.provide(storage)))
  if (v.rivet && "next" in response && response.next.startsWith("mw ")) {
    response.next = "mw --rivet " + v.rivet + " " + response.next.slice(3)
  }
  if (op === "discovery" && "changes" in response && v.packet) {
    const reading = response.changes.find(change => change.kind === "discovery")!
    const packet = await Effect.runPromise(run("read", { id: reading.id }).pipe(Effect.provide(storage)))
    return { ...response, packet }
  }
  if (op === "brief" && "markdown" in response && (v.markdown || process.stdout.isTTY)) {
    process.stdout.write(response.markdown)
    return
  }
  return response
}

try {
  const reply = await main()
  if (reply !== undefined) process.stdout.write(JSON.stringify(reply) + "\n")
} catch (e) {
  const error = e instanceof MadeWellError ? e : failure(e)
  process.stderr.write(JSON.stringify({ error: error.toJSON() }) + "\n")
  process.exitCode = 1
}
