import { spawn } from "node:child_process"
import { lstatSync, readFileSync, realpathSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { z } from "zod"
import { invalid, MadeWellError } from "./store.ts"

// The operator binds the search root and literal paths when starting the host.
// An analyst supplies only phrases. No repository reads on discovery or review.
const paths = z.array(z.string().min(1).refine(s =>
  !s.startsWith("/") && !/[\x00-\x1f\\]/u.test(s) && !s.split("/").some(p => !p || p === "." || p === "..")
)).min(1)
const scope = z.strictObject({
  root: z.string().min(1), cards: paths, decisions: paths, implementation: paths
})
export type EvidenceScope = z.infer<typeof scope>

function inputError() {
  return new MadeWellError("invalid_input", "Cannot inspect the selected Git scope.",
    "Check the authorized root, committed paths and Git installation. A failed search is not evidence of absence.")
}

export function readScope(path: string): EvidenceScope {
  try {
    if (!lstatSync(path).isFile()) throw inputError()
    const parsed = scope.parse(JSON.parse(readFileSync(path, "utf8")))
    return { ...parsed, root: realpathSync(resolve(dirname(path), parsed.root)) }
  } catch { throw inputError() }
}

async function git(root: string, args: string[], noMatch = false): Promise<string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")))
  const child = spawn("git", ["--no-pager", "--literal-pathspecs", "-C", root, ...args], {
    env: { ...env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1" },
    stdio: ["ignore", "pipe", "ignore"]
  })
  const chunks: Buffer[] = []
  child.stdout.on("data", chunk => chunks.push(chunk))
  const exit = await new Promise<number | null>((done, fail) => {
    child.once("error", () => fail(inputError()))
    child.once("close", done)
  })
  if (exit !== 0 && !(noMatch && exit === 1)) throw inputError()
  return Buffer.concat(chunks).toString("utf8")
}

export async function inspect(config: EvidenceScope, terms: string[]) {
  const parsed = scope.safeParse(config)
  if (!parsed.success || !terms.length || terms.some(t => /[\x00-\x1f]/u.test(t) || !t.trim())) {
    return invalid("Use a valid scope and literal, nonempty search phrases.")
  }
  const { root, ...paths } = parsed.data
  const revision = (await git(root, ["rev-parse", "--verify", "HEAD"])).trim()
  if (!/^[0-9a-f]{40,64}$/u.test(revision) || (await git(root, ["rev-parse", "--show-prefix"])).trim()) throw inputError()
  const groups = await Promise.all(Object.entries(paths).map(async ([key, locations]) => {
    const tracked = (await git(root, ["ls-tree", "-r", "-z", "--name-only", revision, "--", ...locations]))
      .split("\0").filter(Boolean)
    const missing = locations.filter(path => !tracked.some(f => f === path || f.startsWith(path + "/")))
    const hits = (await git(root, ["grep", "--no-textconv", "-I", "-F", "-i", "-l", "-z",
      ...terms.flatMap(t => ["-e", t]), revision, "--", ...locations], true))
      .split("\0").filter(Boolean).map(s => s.slice(revision.length + 1))
    return [key, { locations, missing, files: tracked.length, hits }] as const
  }))
  const history = (await git(root, ["log", "--no-show-signature", "--format=%H", "--fixed-strings",
    "--regexp-ignore-case", ...terms.map(t => "--grep=" + t), revision, "--", ...Object.values(paths).flat()]))
    .split("\n").filter(Boolean)
  return { revision, terms, paths: Object.fromEntries(groups), history }
}
