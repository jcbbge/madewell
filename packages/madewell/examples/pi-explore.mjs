// Optional interactive Pi binding. Loading it opens no files or network
// connections for collection. The CLI's own session history is independent.
import { createPrivateKey } from "node:crypto"
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"

function profile() {
  const file = join(homedir(), ".config", "madewell", "explore-host.json")
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = fstatSync(fd)
    if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid?.() || info.mode & 0o077 || info.size > 4096)
      throw Error("Expected a private host profile.")
    const config = JSON.parse(readFileSync(fd, "utf8"))
    if (!isAbsolute(config.helper) || typeof config.url !== "string" || !/^[a-zA-Z0-9_.-]{1,128}$/.test(config.project))
      throw Error("Invalid Explore profile.")
    return config
  } finally { closeSync(fd) }
}

async function installed() {
  const [{ createPiWriter }, { collectionGateway, memberSession }] = await Promise.all([
    import("../dist/pi-extension.js"), import("../dist/executor.js")
  ])
  const { project, url, helper } = profile()
  const transport = collectionGateway(() => memberSession({ url, helper }), project,
    () => createPrivateKey(profile().privateKey))
  return createPiWriter(transport, project)
}

// The event binding is also exercised by the isolated Pi loader fixture.
/**
 * @typedef {Awaited<ReturnType<typeof installed>>} Writer
 * @typedef {Parameters<Writer["command"]>[1] & {mode: string}} UI
 * @typedef {{input: Parameters<Writer["input"]>[0], message_end: Parameters<Writer["message"]>[0],
 *   context_with_system: Parameters<Writer["context"]>[0], tool_result: Parameters<Writer["result"]>[0]}} Events
 * @typedef {{registerCommand(name: string, command: {description: string, handler(args: string, ctx: UI): Promise<void>}): void,
 *   on<K extends string>(name: K, fn: (event: K extends keyof Events ? Events[K] : unknown, ctx: UI) => unknown): void}} Pi
 * @param {Pi} pi
 */
export function register(pi, connect = installed) {
  /** @type {Writer|undefined} */
  let writer
  let generation = 0
  for (const name of ["explore", "madewell"]) pi.registerCommand(name, {
    description: name === "explore"
      ? "Made Well · collect, keep one passage, pause, resume, stop, status or return to a trace"
      : "Made Well · record <phase>, phase <name>, link, pause, resume, status or stop",
    async handler(args, ctx) {
      if (ctx.mode !== "tui" || !ctx.hasUI) return
      const expected = generation
      try {
        const current = writer ?? await connect()
        if (expected !== generation) return
        writer = current
        if (name === "madewell") await writer.recording(args, ctx)
        else await writer.command(args, ctx)
      } catch {
        writer?.boundary(ctx)
        writer = undefined
        ctx.ui.notify("The Made Well host is unavailable. Continue in conversation only.", "warning")
      }
    }
  })
  for (const event of ["session_start", "session_shutdown", "session_before_switch",
      "session_before_fork", "session_before_tree", "session_tree"]) {
    pi.on(event, (_event, ctx) => {
      generation++
      writer?.boundary(ctx)
      writer = undefined
    })
  }
  pi.on("input", (event, ctx) => ctx.mode === "tui" ? writer?.input(event, ctx) : undefined)
  pi.on("message_end", (event, ctx) => ctx.mode === "tui" ? writer?.message(event, ctx) : undefined)
  pi.on("context_with_system", (event, ctx) => ctx.mode === "tui" ? writer?.context(event, ctx) : undefined)
  pi.on("tool_result", (event, ctx) => ctx.mode === "tui" ? writer?.result(event, ctx) : undefined)
}

/** @param {Pi} pi */
export default function explore(pi) { register(pi) }
