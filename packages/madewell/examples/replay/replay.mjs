#!/usr/bin/env node
import { parseArgs } from "node:util"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { execute, load, prepare, summary } from "./case.mjs"
import { report } from "./report.mjs"
import { check, sha, read } from "./sources.mjs"
import { piAdapter } from "./pi.mjs"

/** @type {Record<string, string>} */
const commands = {
  prepare: "source archive archived-method out leaf phase mode model guide cartridge effort record max-calls max-output max-input-bytes stop-cost-usd timeout",
  run: "case live pi adapter retry",
  report: "case other review"
}
/** @param {unknown} value */
const print = (value) => console.log(JSON.stringify(value, null, 2))
const [command, ...args] = process.argv.slice(2)
const help = {
  commands,
  usage: [
    "prepare --source SESSION --out NEW_DIR --phase explore --model PROVIDER/MODEL",
    "prepare --source SESSION --out NEW_DIR --phase discovery --model PROVIDER/MODEL",
    "prepare --source MATERIAL.json --out NEW_DIR --phase discovery --mode exchange [--record NAME=FILE]",
    "prepare --archive SAVED.json --out NEW_DIR [--phase PHASE] [--archived-method]",
    "report --case DIR [--other DIR] [--review NOTES.json]",
    "run --case DIR --live CASE_HASH (--pi SDK_DIR | --adapter TRUSTED_MODULE) [--retry]"
  ],
  note: "Only run sends inputs. Review the case, adapter and limits first."
}
process.umask(0o077)
try {
  if (!command || command === "--help") print(help)
  else {
    check(Object.hasOwn(commands, command), "Unknown command. Use --help.")
    /** @type {import('node:util').ParseArgsOptionsConfig} */
    const options = Object.fromEntries(
      (commands[command] ?? "").split(" ").map((key) => [
        key,
        {
          type: key === "retry" || key === "archived-method" ? "boolean" : "string",
          multiple: ["model", "record", "other"].includes(key)
        }
      ])
    )
    const { values, tokens } = parseArgs({ args, options, tokens: true })
    const seen = new Set()
    for (const arg of tokens) {
      if (arg.kind !== "option") continue
      check(options[arg.name]?.multiple || !seen.has(arg.name), "Repeated option --" + arg.name)
      seen.add(arg.name)
    }
    const o =
      /** @type {import("./types.d.ts").Options & {case:string,live:string,pi?:string,adapter?:string,retry?:boolean,other?:string[],review?:string}} */ (
        values
      )
    let run = command === "prepare" ? await prepare(o) : load(o.case)
    if (command === "run") {
      check(o.live === run.digest && run.spec.models.length, "Run needs the full case hash and at least one model.")
      check(Boolean(o.pi) !== Boolean(o.adapter), "Select exactly one trusted adapter.")
      const limits = summary(run)
      console.error("Made Well · " + limits.experiment + " · " + limits.phase + " · " +
        limits.callsStarted + "/" + limits.callLimit + " calls used · " + limits.maxOutput + " output tokens per call" +
        (limits.inputLimit ? " · " + limits.inputLimit + " cumulative input bytes" : "") +
        (limits.stopCost ? " · stop after reported USD " + limits.stopCost : ""))
      let adapter
      if (o.pi) adapter = await piAdapter(o.pi)
      else {
        const filename = resolve(String(o.adapter))
        const name = "local:" + sha(read(filename))
        const { reply } = await import(pathToFileURL(filename).href)
        check(typeof reply === "function", "Adapter must export reply.")
        adapter = { name, reply }
      }
      run = await execute(o.case, o.live, adapter, o.retry === true)
    }
    const result = summary(run)
    print({ ...result, report: report(run, Array.isArray(o.other) ? o.other : [], o.review) })
    if (command === "run" && result.completed !== result.plannedCalls) process.exitCode = 2
  }
} catch (error) {
  const e = /** @type {NodeJS.ErrnoException} */ (error instanceof Error ? error : new Error("Replay failed."))
  const problem =
    e.code === "EEXIST"
      ? "The output already exists or a run holds the lock."
      : e.code === "ENOENT"
        ? "File or parent directory not found."
        : e.code || e.name !== "Error"
          ? "Invalid selection or unavailable dependency. Check --help."
          : e.message
  print({ error: problem })
  process.exitCode = 1
}
