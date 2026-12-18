import { lstatSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import { invalid, MadeWellError, sha } from "./store.ts"

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(64)
const step = z.strictObject({ skill: id, from: z.enum(["built-in", "local"]) })
export const cartridge = z.strictObject({
  version: z.literal(1),
  phases: z.array(z.strictObject({ id, steps: z.array(step).min(1) })).min(1)
})
export type Cartridge = z.infer<typeof cartridge>
const shipped = fileURLToPath(new URL("../skills/", import.meta.url))
const delivery = ["ideation", "planning", "implementation", "verification"]
const builtIns = ["explore", "discovery", ...delivery, "landing"]
export const defaults: Cartridge = {
  version: 1,
  phases: ["explore", "discovery", "delivery", "landing"].map(id => ({
    id, steps: (id === "delivery" ? delivery : [id]).map(skill => ({ from: "built-in" as const, skill }))
  }))
}

function textFile(path: string) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1) invalid("Expected a regular, unlinked method file.")
  return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path))
}

/** Only the operator can choose this manifest. Project contents are never scanned. */
export function methods(manifest?: string) {
  try {
    const location = manifest && resolve(manifest)
    const config = cartridge.parse(location ? JSON.parse(textFile(location)) : defaults)
    const local = location && join(realpathSync(dirname(location)), "skills")
    const files: Record<string, string> = Object.create(null)
    const phaseIds = new Set<string>()
    const names = new Map<string, string>()
    const phases = config.phases.map(phase => {
      if (phaseIds.has(phase.id)) invalid("Phase IDs must be unique.")
      phaseIds.add(phase.id)
      const steps = phase.steps.map(({ skill, from }) => {
        if (from === "built-in" && !builtIns.includes(skill)) invalid("Unknown built-in skill.")
        if (names.has(skill) && names.get(skill) !== from) invalid("A skill name cannot have different sources.")
        names.set(skill, from)
        const base = from === "built-in" ? shipped : local
        if (!base || !lstatSync(base).isDirectory() || !lstatSync(join(base, skill)).isDirectory()) {
          return invalid("Each skill needs its own directory. Links are not allowed.")
        }
        const key = skill + "/SKILL.md"
        const text = files[key] ?? textFile(join(base, key))
        const header = /^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1]
        if (!header || !header.split(/\r?\n/).includes("name: " + skill) || !/^description: \S.+$/m.test(header)) {
          invalid("The skill must declare its directory name and a description.", "Check the header in " + key + ".")
        }
        files[key] = text
        return { skill, from, sha256: sha(text) }
      })
      return { id: phase.id, steps }
    })
    return { phases, files }
  } catch (e) {
    if (e instanceof MadeWellError) throw e
    throw new MadeWellError("invalid_input", "Could not read the selected cartridge.",
      "Check the manifest and its skills/<name>/SKILL.md files.", {}, e)
  }
}

export type Methods = ReturnType<typeof methods>
export function guide(catalog: Methods, name?: string) {
  if (name === undefined) return { phases: catalog.phases }
  const key = name + "/SKILL.md"
  if (!Object.hasOwn(catalog.files, key)) return invalid("Unknown method.", "Use mw guide for the available steps.")
  return { name, text: catalog.files[key]! }
}
