import { createHash } from "node:crypto"
import { Context, type Effect } from "effect"
import type { ExploreGrant } from "./explore.ts"
import type { Methods } from "./methods.ts"
import type { Command, Change, Entry, Kind, Mutation, Parsed, Receipt, RecordData, Ref } from "./contract.ts"

export type ErrorCode = "invalid_input" | "not_found" | "stale_revision" | "request_reused" |
  "invalid_state" | "storage" | "busy" | "unsafe_path" | "invalid_cursor" | "forbidden"

export class MadeWellError extends Error {
  readonly code: ErrorCode
  readonly next: string
  readonly context: Record<string, unknown>
  constructor(code: ErrorCode, message: string, next: string, context: Record<string, unknown> = {}, cause?: unknown) {
    super(message, { cause })
    this.name = "MadeWellError"
    this.code = code
    this.context = context
    this.next = next
  }
  toJSON() {
    return { code: this.code, message: this.message, context: this.context, next: this.next }
  }
}

export function invalid(message: string, next = "Check the input with mw help and retry."): never {
  throw new MadeWellError("invalid_input", message, next)
}

export function failure(cause: unknown): MadeWellError {
  if (cause instanceof MadeWellError) return cause
  const busy = cause instanceof Error && /database is (?:busy|locked)/i.test(cause.message)
  return new MadeWellError(busy ? "busy" : "storage",
    busy ? "This project is busy." : "Could not access project data.",
    busy ? "Retry the same request ID." : "Check the project path, store format and permissions before retrying.", {}, cause)
}

export const sha = (s: string) => createHash("sha256").update(s).digest("hex")
export function fingerprint(input: unknown) {
  return sha(JSON.stringify(input, (_, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : v))
}

export type Summary = Omit<Change, "action"> & {
  title: string
  state?: string
  discovery?: string
  phase?: string
  unit?: string
  landedAt?: string
  delivery?: string
  area?: string
  owner?: string | null
  priority?: string
  scheduledFor?: string | null
  due?: string | null
  next?: string | null
  blocker?: { owner: string, reason: string } | null
}
export type Page = { items: Summary[], cursor?: string, groups?: { name: string | null, ids: string[] }[] }
export type Poll = { cursor?: string | null, maxAgeMs?: number, maxEvents?: number }
export type Batch = { events: (Change & { eventId: string })[], cursor: string, truncated: boolean, hasMore: boolean }

export interface Reader {
  /** Stable project snapshot scope used to bind pagination cursors. */
  readonly scope?: string
  /** A backend can batch a complete Ground or inbox scan at a single revision. */
  records?(kind: "unit" | "decision" | "discovery"): Entry[]
  get(id: string, revision?: number): Entry
  list(input: Parsed<"list">): Page
  poll(input: Poll, now: number): Batch
}

export interface Writer extends Reader {
  /** A prior revision is a compare-and-set, never an upsert. */
  put<K extends Kind>(kind: K, data: RecordData[K], prior?: Ref): Ref
}

export interface Storage {
  read<A>(use: (reader: Reader) => A): Effect.Effect<A, MadeWellError>
  change(command: Mutation, requestId: string, digest: string, at: string,
    apply: (writer: Writer) => void): Effect.Effect<Receipt, MadeWellError>
}

/** A remote writer runs the same validated command where its transaction lives. */
export type Request = { name: Command, value: Parsed<Command>, catalog?: Methods, grant?: ExploreGrant } | { name: "poll", value: Poll }
export interface CommandStore {
  dispatch(request: Request): Effect.Effect<object, MadeWellError>
}

export class Store extends Context.Service<Store, Storage | CommandStore>()("madewell/Store") {}
