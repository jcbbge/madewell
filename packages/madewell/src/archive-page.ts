import type { Parsed, Ref } from "./contract.ts"
import { archive, archiveFormat, type Archive } from "./archive.ts"
import { fingerprint, invalid, type Reader } from "./store.ts"

/** UTF-8 offsets address the exact serialized archive. Also bound escaped
 * JSON size so clients that cap text can still parse every page. */
export function archivePage(db: Reader, input: Parsed<"archive_page">) {
  const full = archive(db, input)
  const raw = Buffer.from(JSON.stringify(full), "utf8")
  const offset = input.offset
  const continuation = (i: number) => (raw[i]! & 0xc0) === 0x80
  if (offset >= raw.length || continuation(offset)) return invalid("Use a byte offset from the previous page.")
  let end = Math.min(offset + input.maxBytes, raw.length)
  let text = ""
  for (;;) {
    while (end < raw.length && continuation(end)) end--
    text = raw.subarray(offset, end).toString("utf8")
    if (Buffer.byteLength(JSON.stringify(text)) <= 13000) break
    end = offset + Math.floor((end - offset) / 2)
  }
  return {
    format: "madewell.archive-page.v1" as const,
    id: input.id,
    revision: input.revision,
    offset,
    nextOffset: end === raw.length ? null : end,
    totalBytes: raw.length,
    sha256: full.sha256,
    text
  }
}
export type ArchivePage = ReturnType<typeof archivePage>

/** Use the caller's existing read transport. Keep the result on the host,
 * outside a model context. No approval, execution or implicit live retry. */
export async function recoverArchive(ref: Ref, read: (input: Ref & { offset: number }) => Promise<ArchivePage>) {
  let offset = 0
  let first: ArchivePage | undefined
  const parts: string[] = []
  for (;;) {
    const page = await read({ id: ref.id, revision: ref.revision, offset })
    first ??= page
    if (
      page.format !== "madewell.archive-page.v1" ||
      page.id !== ref.id ||
      page.revision !== ref.revision ||
      page.offset !== offset ||
      page.sha256 !== first.sha256 ||
      page.totalBytes !== first.totalBytes ||
      !Number.isSafeInteger(page.totalBytes) ||
      typeof page.text !== "string" ||
      !page.text.length ||
      Buffer.from(page.text).toString("utf8") !== page.text
    )
      return invalid("Page does not match the selected archive.")
    offset += Buffer.byteLength(page.text)
    if (offset > first.totalBytes || page.nextOffset !== (offset === first.totalBytes ? null : offset))
      return invalid("An archive page is missing, repeated or out of order.")
    parts.push(page.text)
    if (page.nextOffset === null) break
  }
  let full: Archive
  try {
    full = JSON.parse(parts.join(""))
  } catch {
    return invalid("Incomplete archive JSON.")
  }
  if (
    !full ||
    full.format !== archiveFormat ||
    full.record?.id !== ref.id ||
    full.record?.revision !== ref.revision ||
    full.kind !== full.record.kind
  )
    return invalid("Unexpected archive identity.")
  const { sha256, ...body } = full
  if (sha256 !== first.sha256 || fingerprint(body) !== sha256) return invalid("Reassembled archive digest mismatch.")
  return full
}
