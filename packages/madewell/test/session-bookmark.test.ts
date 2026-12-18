import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { createExploreSession, type ExploreCursor } from "../src/explore-session.ts"
import { sessionBookmark } from "../src/session-bookmark.ts"

const origin = "private project path and original client session"
const mode = (path: string) => lstatSync(path).mode & 0o777

function fixture(t: TestContext) {
  const temp = mkdtempSync(join(tmpdir(), "mw-bookmark-"))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const root = join(temp, "bookmarks")
  const bookmark = sessionBookmark(root, origin)
  assert.equal(bookmark.read(), undefined)
  assert.equal(existsSync(root), false)

  const refs = {
    exchange: "ex_" + "1".repeat(32),
    inquiry: "inq_" + "2".repeat(32),
    artifact: "art_" + "3".repeat(32)
  }
  const session = createExploreSession({
    origin,
    checkpoint: bookmark.write,
    connect: async () => ({
      async method() { return { hash: "4".repeat(64), text: "PRIVATE PINNED METHOD TEXT" } },
      async capture({ requestId, event }) {
        if (event.action === "open") {
          return { requestId, changes: [
            { id: refs.inquiry, kind: "inquiry", revision: 1, action: "capture", at: "2026-12-17T00:00:00Z" },
            { id: refs.exchange, kind: "exchange", revision: 1, action: "capture", at: "2026-12-17T00:00:00Z" }
          ] }
        }
        assert.equal(event.action, "turn")
        return { requestId, changes: [
          { id: refs.artifact, kind: "artifact", revision: 1, action: "capture", at: "2026-12-17T00:00:00Z" },
          { id: refs.exchange, kind: "exchange", revision: 2, action: "capture", at: "2026-12-17T00:00:00Z" }
        ] }
      }
    })
  })
  const text = "Let’s explore an unpublished journal and its pale blue ink."
  const event = { id: "PRIVATE RAW EVENT ID", source: "interactive", by: "operator", text } as const
  async function saved() {
    await session.accept(event)
    const cursor = session.status
    assert.ok(cursor)
    assert.equal(cursor.state, "active")
    assert.deepEqual(cursor.exchange, { id: refs.exchange, revision: 2 })
    const files = readdirSync(root)
    assert.equal(files.length, 1)
    const path = join(root, files[0]!)
    return { path, cursor, serialized: readFileSync(path, "utf8") }
  }
  return { temp, root, bookmark, event, saved }
}

test("bookmark persists only private cursor metadata and a fresh process can recover it", async t => {
  const { root, bookmark, event, saved } = fixture(t)
  const { path, cursor, serialized } = await saved()
  assert.equal(mode(root), 0o700)
  assert.equal(mode(path), 0o600)
  assert.equal(lstatSync(root).uid, process.getuid!())
  assert.equal(lstatSync(path).uid, process.getuid!())
  assert.equal(lstatSync(path).nlink, 1)
  // JSON omits optional properties set to undefined, including a settled pending event.
  const expected = JSON.parse(JSON.stringify(cursor))
  assert.deepEqual(JSON.parse(serialized), expected)
  for (const raw of [origin, event.id, event.text, "PRIVATE PINNED METHOD TEXT"]) {
    assert.ok(!serialized.includes(raw))
    assert.ok(!path.includes(raw))
  }
  const source = new URL("../src/session-bookmark.ts", import.meta.url)
  const read = `import { sessionBookmark } from ${JSON.stringify(source.href)};
    process.stdout.write(JSON.stringify(sessionBookmark(process.argv[1], process.argv[2]).read()));`
  const fresh = execFileSync(process.execPath, ["--input-type=module", "-e", read, root, origin], { encoding: "utf8" })
  assert.deepEqual(JSON.parse(fresh), expected)
  assert.equal(sessionBookmark(root, "another conversation").read(), undefined)
  bookmark.remove()
  assert.equal(bookmark.read(), undefined)
  assert.deepEqual(readdirSync(root), [])
})

test("bookmark rejects malformed bytes, inconsistent receipts, and injected raw data", async t => {
  const { root, bookmark, event, saved } = fixture(t)
  const { path, cursor, serialized } = await saved()
  assert.throws(() => bookmark.write({ ...cursor, text: event.text } as ExploreCursor), { code: "invalid_input" })
  assert.equal(readFileSync(path, "utf8"), serialized)

  for (const corrupted of [
    Buffer.from([0xff]),
    "{",
    JSON.stringify({ ...cursor, text: event.text }),
    JSON.stringify({ ...cursor, origin: "8".repeat(64) }),
    JSON.stringify({ ...cursor, inquiry: undefined }),
    JSON.stringify({
      ...cursor, pending: { key: "5".repeat(64), hash: "6".repeat(64), requestId: "7".repeat(64), action: "turn" }
    }),
    Buffer.alloc(512 * 1024 + 1, 0x20)
  ]) {
    writeFileSync(path, corrupted)
    assert.throws(() => sessionBookmark(root, origin).read(), { code: "invalid_input" })
  }
})

test("bookmark refuses broad modes, a mismatched owner and replacement filesystem links", async t => {
  const { temp, root, bookmark, saved } = fixture(t)
  const { path, cursor, serialized } = await saved()
  chmodSync(path, 0o644)
  assert.throws(() => bookmark.read(), { code: "invalid_input" })
  chmodSync(path, 0o600)
  chmodSync(root, 0o755)
  assert.throws(() => bookmark.read(), { code: "invalid_input" })
  assert.throws(() => bookmark.write(cursor), { code: "invalid_input" })
  chmodSync(root, 0o700)

  // Exercise the owner check with a different process UID in this test only.
  const owner = process.getuid!()
  const otherOwner = t.mock.method(process as { getuid(): number }, "getuid", () => owner + 1)
  try {
    const unowned = sessionBookmark(root, origin)
    assert.throws(() => unowned.read(), { code: "invalid_input" })
    assert.throws(() => unowned.write(cursor), { code: "invalid_input" })
  } finally {
    otherOwner.mock.restore()
  }

  const substitute = join(temp, "substitute.json")
  writeFileSync(substitute, serialized, { mode: 0o600 })
  unlinkSync(path)
  symlinkSync(substitute, path)
  assert.throws(() => bookmark.read())
  assert.equal(readFileSync(substitute, "utf8"), serialized)
  unlinkSync(path)
  linkSync(substitute, path)
  assert.throws(() => bookmark.read(), { code: "invalid_input" })

  const linkedRoot = join(temp, "linked-bookmarks")
  symlinkSync(root, linkedRoot)
  assert.throws(() => sessionBookmark(linkedRoot, origin).read(), { code: "invalid_input" })
  assert.throws(() => sessionBookmark(linkedRoot, origin).write(cursor), { code: "invalid_input" })

  unlinkSync(path)
  mkdirSync(path, { mode: 0o700 })
  assert.throws(() => bookmark.read(), { code: "invalid_input" })
})
