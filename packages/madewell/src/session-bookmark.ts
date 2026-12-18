import { randomUUID } from "node:crypto"
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync,
  renameSync, unlinkSync, writeFileSync
} from "node:fs"
import { isAbsolute, join } from "node:path"
import { z } from "zod"
import type { ExploreCursor } from "./explore-session.ts"
import { fingerprint, invalid } from "./store.ts"

const maxBytes = 512 * 1024
const digest = z.string().regex(/^[0-9a-f]{64}$/u)
const revision = z.int().positive()
const bookmark = z.strictObject({
  v: z.literal(1),
  origin: digest,
  branch: digest,
  expiresAt: z.int().positive(),
  guideHash: digest,
  exchange: z.strictObject({ id: z.string().regex(/^ex_[0-9a-f]{32}$/u), revision }).optional(),
  inquiry: z.strictObject({ id: z.string().regex(/^inq_[0-9a-f]{32}$/u), revision }).optional(),
  state: z.enum(["opening", "active", "paused", "closed", "gap"]),
  awaiting: digest.optional(),
  seen: z.record(digest, digest),
  pending: z.strictObject({
    key: digest,
    hash: digest,
    requestId: digest,
    action: z.enum(["open", "phase", "link", "turn", "pause", "resume", "stop"])
  }).optional()
})

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT"
}

/** Store only the trusted host's metadata for a single conversation origin. */
export function sessionBookmark(root: string, origin: string) {
  if (!isAbsolute(root) || !origin.trim()) return invalid("Set an absolute private bookmark directory and an Explore origin.")
  const expectedOrigin = fingerprint(["explore-event-v1", origin])
  const path = join(root, expectedOrigin + ".json")
  const owner = process.getuid?.()

  function directory(create: boolean): boolean {
    try {
      const stat = lstatSync(root)
      if (!stat.isDirectory() || stat.uid !== owner || (stat.mode & 0o777) !== 0o700)
        return invalid("The Explore bookmark directory must be private and owned by the host user.")
      return true
    } catch (error) {
      if (!isMissing(error)) throw error
      if (!create) return false
    }
    mkdirSync(root, { mode: 0o700 })
    return directory(false)
  }

  function validate(value: unknown): ExploreCursor {
    const parsed = bookmark.safeParse(value)
    if (!parsed.success || parsed.data.origin !== expectedOrigin) return invalid("Invalid Explore bookmark for this origin.")
    const { pending, branch, exchange, inquiry, state } = parsed.data
    if (Boolean(exchange) !== Boolean(inquiry) ||
        (!exchange && state !== "opening" && state !== "gap") ||
        (pending && pending.requestId !== fingerprint([expectedOrigin, branch, pending.key, pending.action])))
      return invalid("Inconsistent Explore bookmark.")
    return parsed.data
  }

  return {
    read(): ExploreCursor | undefined {
      if (!directory(false)) return undefined
      let fd: number
      try {
        fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
      } catch (error) {
        if (isMissing(error)) return undefined
        throw error
      }
      try {
        const stat = fstatSync(fd)
        if (!stat.isFile() || stat.uid !== owner || (stat.mode & 0o777) !== 0o600 || stat.nlink !== 1 || stat.size > maxBytes)
          return invalid("The Explore bookmark must be a private, bounded regular file.")
        const bytes = Buffer.alloc(maxBytes + 1)
        let length = 0
        while (length < bytes.length) {
          const count = readSync(fd, bytes, length, bytes.length - length, null)
          if (count === 0) break
          length += count
        }
        if (length > maxBytes) return invalid("The Explore bookmark exceeds its size limit.")
        const encoded = bytes.subarray(0, length)
        const serialized = encoded.toString("utf8")
        if (!Buffer.from(serialized, "utf8").equals(encoded)) return invalid("The Explore bookmark contains invalid UTF-8.")
        let value: unknown
        try {
          value = JSON.parse(serialized)
        } catch {
          return invalid("The Explore bookmark contains invalid JSON.")
        }
        return validate(value)
      } finally {
        closeSync(fd)
      }
    },

    write(cursor: ExploreCursor): void {
      const serialized = JSON.stringify(validate(cursor))
      if (Buffer.byteLength(serialized, "utf8") > maxBytes) return invalid("The Explore bookmark exceeds its size limit.")
      directory(true)
      const temp = join(root, "." + expectedOrigin + "." + randomUUID())
      const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
      let renamed = false
      try {
        try {
          writeFileSync(fd, serialized, "utf8")
          fsyncSync(fd)
        } finally {
          closeSync(fd)
        }
        renameSync(temp, path)
        renamed = true
      } finally {
        if (!renamed) unlinkSync(temp)
      }
    },

    remove(): void {
      if (!directory(false)) return
      try {
        unlinkSync(path)
      } catch (error) {
        if (!isMissing(error)) throw error
      }
    }
  }
}
