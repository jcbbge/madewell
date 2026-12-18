import test from "node:test"
import assert from "node:assert/strict"
import { Effect } from "effect"
import { defaultGrant, ExploreGrantService, recoverArchive, run, sqlite, type ArchivePage } from "../src/index.ts"
import { project, ref } from "./helpers.ts"

test("bound serialized pages, keep UTF-8 boundaries, fail on drift or omitted bytes, enforce project access", async t => {
  const { invoke, root } = project(t)
  const text = 'ø🎨♫\r\n"\\ \u0000'.repeat(3200) + "END"
  const key = ref(
    await invoke("explore", { requestId: "private", artifacts: [{ name: "Many bytes", text }] }),
    "artifact"
  )
  const full = await invoke("archive", key)
  const pages: ArchivePage[] = []
  const actual = await recoverArchive(key, async p => {
    const page = await invoke("archive_page", { ...p, maxBytes: 11999 })
    pages.push(page)
    assert.ok(Buffer.byteLength(JSON.stringify(page)) < 15000)
    assert.ok(!page.text.includes("�"))
    return page
  })
  assert.ok(pages.length > 5)
  assert.deepEqual(actual, full)
  const start = pages[0]!
  for (const update of [
    { offset: 1 },
    { id: "art_" + "0".repeat(32) },
    { nextOffset: 0 },
    { nextOffset: null },
    { sha256: "not a hash" },
    { text: "X" + start.text.slice(1) }
  ]) {
    let i = 0
    await assert.rejects(
      recoverArchive(key, async () => (i++ === 0 ? { ...start, ...update } : pages[i - 1]!)),
      { code: "invalid_input" }
    )
  }
  const bad = Buffer.from(JSON.stringify(full)).indexOf("🎨") + 1
  await assert.rejects(invoke("archive_page", { ...key, offset: bad }), /byte offset/)
  // @ts-expect-error A raw client may omit the required revision.
  await assert.rejects(invoke("archive_page", { id: key.id }), { code: "invalid_input" })
  await assert.rejects(
    Effect.runPromise(
      run("archive_page", key).pipe(
        Effect.provideService(ExploreGrantService, defaultGrant(true, { recallBudgetBytes: 16 })),
        Effect.provide(sqlite(root))
      )
    ),
    { code: "forbidden" }
  )
})
