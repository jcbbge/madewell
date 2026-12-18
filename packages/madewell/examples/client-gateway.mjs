// This module is for the enrolled host only. No access by a model or tool handler.
import { collectionGateway, memberSession } from "../dist/executor.js"
import { sessionBookmark } from "../dist/session-bookmark.js"
import { createPrivateKey } from "node:crypto"
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"

const config = join(homedir(), ".config", "madewell")
function profile() {
  const file = join(config, "explore-host.json")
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

export function enrolledHost() {
  /** @type {{ project: string, url: string, helper: string } | undefined} */
  let bound
  function binding() {
    const { project, url, helper } = profile()
    if (bound && (bound.project !== project || bound.url !== url || bound.helper !== helper))
      throw Error("The Explore host changed. Start a new session.")
    bound ??= { project, url, helper }
    return bound
  }

  return {
    get project() { return binding().project },
    /** @param {string} origin */
    bookmark(origin) { return sessionBookmark(join(config, "bookmarks"), origin) },
    async connect() {
      const { project } = binding()
      const gateway = collectionGateway(() => memberSession({ ...binding(), eventTimeoutMs: 12_000 }), project, () => {
        const current = profile()
        if (current.project !== project || current.url !== bound?.url || current.helper !== bound?.helper)
          throw Error("Explore host enrollment changed.")
        return createPrivateKey(current.privateKey)
      })
      if (!gateway.capture) throw Error("The recording transport is unavailable.")
      return { method: gateway.method, capture: gateway.capture, head: gateway.head }
    }
  }
}
