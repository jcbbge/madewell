import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { defaults } from "../packages/madewell/src/methods.ts"
import blueprint from "./hooks.json" with { type: "json" }

// The reference is a design input only. Never register hooks or connect to a project.
const phases = defaults.phases.map(p => p.id)
const steps = defaults.phases.find(p => p.id === "delivery").steps.map(s => s.skill)
const shared = Object.entries(blueprint.shared)
const matchers = {
  SessionStart: "source", UserPromptSubmit: null, PreToolUse: "tool_name",
  PermissionRequest: "tool_name", PostToolUse: "tool_name",
  SubagentStart: "agent_type", SubagentStop: "agent_type", Stop: null,
  Interrupt: null, PreCompact: "trigger", PostCompact: "trigger", SessionEnd: "reason"
}
assert.equal(blueprint.status, "blueprint")
assert.deepEqual(blueprint.automaticProjectWrites, [])
assert.deepEqual(Object.keys(blueprint.codexOnly).sort(), ["PostModelRequest", "PreModelRequest"])
assert.deepEqual(Object.keys(blueprint.shared).sort(), Object.keys(matchers).sort())
for (const [name, entry] of shared) {
  assert.equal(entry.matcher, matchers[name], name)
  assert.ok(entry.fields.length && (!entry.matcher || entry.fields.includes(entry.matcher)), name)
  assert.deepEqual(Object.keys(entry.phases).sort(), [...phases].sort(), name)
  assert.deepEqual(Object.keys(entry.deliverySteps).sort(), [...steps].sort(), name)
  for (const value of [entry.common, entry.difference, ...Object.values(entry.phases), ...Object.values(entry.deliverySteps)]) {
    assert.ok(value.trim() && !/[|\n]/.test(value), name)
  }
  assert.ok(["read", "guard", "approval", "evidence", "suspend", "checkpoint", "revoke",
    "operator-candidate", "guide-candidate"].includes(entry.role), name)
}
assert.equal(blueprint.shared.UserPromptSubmit.role, "operator-candidate")
assert.equal(blueprint.shared.Stop.role, "guide-candidate")

const code = s => "`" + s + "`"
const title = s => s[0].toUpperCase() + s.slice(1)
const row = cells => "| " + cells.join(" | ") + " |"
const table = (headers, cells) => [
  row(["Event", ...headers]), row(["---", ...headers.map(() => "---")]),
  ...shared.map(([name, entry]) => row([code(name), ...cells(entry)]))
].join("\n")
const matrix = (keys, field) => table(keys.map(title), e => keys.map(key => e[field][key]))
const start = "<!-- hook tables -->"
const end = "<!-- end hook tables -->"
const tables = [
  start, "## Phase map", matrix(phases, "phases"),
  "## Delivery by step", matrix(steps, "deliverySteps"),
  "## Shared event contract",
  table(["Role", "Shared matcher", "Useful input fields", "Common behavior", "Host differences"],
    e => [code(e.role), e.matcher ? code(e.matcher) : "None", e.fields.map(code).join(", "), e.common, e.difference]),
  "## Codex diagnostics only",
  Object.entries(blueprint.codexOnly).map(([name, note]) => "- " + code(name) + " — " + note).join("\n"),
  end
].join("\n\n")
const file = new URL("./hooks.md", import.meta.url)
const doc = readFileSync(file, "utf8")
assert.ok(doc.indexOf(start) >= 0 && doc.indexOf(end) > doc.indexOf(start))
const rendered = doc.slice(0, doc.indexOf(start)) + tables + doc.slice(doc.indexOf(end) + end.length)
if (process.argv[2] === "--write") writeFileSync(file, rendered)
else assert.ok(doc === rendered, "Stale tables. Run node docs/check-hooks.mjs --write")
console.log(JSON.stringify({ shared: shared.length, phases, delivery: steps, codexOnly: Object.keys(blueprint.codexOnly) }))
