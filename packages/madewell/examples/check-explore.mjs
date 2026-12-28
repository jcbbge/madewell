// Read-only drift check for the shared Executor profile. Run from a built
// installation, using its existing member helper. No consent or project data.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import { memberSession } from "../dist/executor.js"
import { decisions, edits, reads } from "../dist/roles.js"

/** @param {string} text */
const hash = text => createHash("sha256").update(text).digest("hex")
const expected = [...reads, ...edits, ...decisions, "capture", "guide"].map(name => "mw_" + name).sort()
const writers = ["mw_capture", "mw_explore", "mw_explore_control", "mw_explore_append"]
const code = `
const prefix = "madewell.org.shared."
const paths = (await tools.search({ namespace: "madewell", query: "", limit: 64 })).items
  .map(t=>t.path).filter(p=>p.startsWith(prefix)).sort()
const catalog = await Promise.all(paths.map(async path => {
  const d = await tools.describe.tool({path})
  return { name: path.slice(prefix.length), approval: d.annotations?.requiresApproval ?? null,
    sealed: d.inputTypeScript?.includes("hostProof") ?? false }
}))
const mw = tools.madewell.org.shared
const a = await mw.mw_guide({}), b = await mw.mw_guide({ name: "explore" })
const c = await mw.mw_explore_view({v:1, mode:"capabilities"})
if ([a,b,c].some(r=>!r.ok || r.data.isError)) return {catalog}
return {catalog, phase:a.data.structuredContent.phases.find(p=>p.id==="explore"),
  method:b.data.structuredContent.text, caps:c.data.structuredContent}
`

/**
 * @typedef {{catalog?: {name: string, approval: boolean | null, sealed: boolean}[],
 * method?: string, phase?: {steps?:{sha256: string}[]},
 * caps?: {v: number, methodHashes: string[], views: string[], writeModes: string[], requiresHostProof: boolean}}} Projection
 * @param {Projection} remote
 * @param {string} installed
 * @param {string[]} approvals
 */
export function assess(remote, installed, approvals = []) {
  const issues = []
  const modes = ["selected", "session"]
  const members = Array.isArray(remote?.catalog) ? remote.catalog : []
  const catalog = members.map(t => t.name).sort()
  const digest = typeof remote?.method === "string" ? hash(remote.method) : null
  const caps = remote?.caps
  if (digest !== hash(installed) || remote?.phase?.steps?.length !== 1 ||
      remote?.phase?.steps?.[0]?.sha256 !== digest || caps?.methodHashes?.length !== 1 ||
      caps.methodHashes[0] !== digest) issues.push("method")
  if (JSON.stringify(catalog) !== JSON.stringify(expected)) issues.push("catalog")
  const required = new Set(approvals)
  if (members.some(t => t.approval !== required.has(t.name)) ||
      approvals.some(name => !expected.includes(name))) issues.push("approval")
  if (members.some(t => t.sealed !== writers.includes(t.name)) ||
      caps?.requiresHostProof !== true) issues.push("host confirmation")
  if (caps?.v !== 1 || JSON.stringify(caps?.views) !== JSON.stringify(["index","recall"]) ||
      JSON.stringify(caps?.writeModes) !== JSON.stringify(modes)) issues.push("capabilities")
  return { ok: !issues.length, issues, digest, catalog: members, caps }
}

/** @param {() => Promise<import("../dist/executor.js").Session>} open
 * @param {string[]} approvals */
export async function inspect(open, approvals = []) {
  const text = readFileSync(new URL("../skills/explore/SKILL.md", import.meta.url), "utf8")
  const session = await open()
  try {
    const reply = /** @type {{status?: string, result: Projection}} */ (await session.call("execute", { code }))
    if (reply.status !== "completed") throw Error("Executor did not complete the read.")
    return assess(reply.result, text, approvals)
  } finally { await session.close() }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = await inspect(memberSession, process.argv.slice(2))
    console.log(JSON.stringify(report))
    if (!report.ok) process.exitCode = 1
  } catch {
    console.error("Could not verify the installed guide, permissions and catalog through Executor.")
    process.exitCode = 2
  }
}
