/** Portable text-only adapter boundary. No control answers, ratings, project data or future turns. */
export type Message = { role: "user" | "assistant"; text: string; at: string }
export type Request = {
  sessionId: string
  model: string
  system: string
  history: Message[]
  effort: string
  maxOutput: number
  timeout: number
}
export type Invocation = Request & { signal: AbortSignal; timeoutMs: number }
export type Return = {
  status: string
  text?: string
  usage?: {
    input?: number
    output?: number
    cacheRead?: number
    cacheWrite?: number
    totalTokens?: number
    cost?: { total: number; totalFromProvider?: boolean }
  }
}
export type Adapter = { name: string; reply(args: Invocation): Promise<Return> | Return }
export type Turn = {
  role: "user" | "assistant"
  text: string
  id: string
  at: string | number | null
  model?: string
  provider?: string
  stop?: string
}
export type Source = {
  sourceHash: string
  leaf: string | null
  turns: Turn[]
  archive?: { kind: string; revision: number; sha256: string; coverage: string; segment?: number; responses?: string }
}
export type Options = {
  source?: string
  archive?: string
  "archived-method"?: boolean
  out?: string
  phase?: string
  mode?: string
  leaf?: string
  guide?: string
  cartridge?: string
  effort?: string
  model?: string[]
  record?: string[]
  "max-calls"?: string | number
  "max-output"?: string | number
  "max-input-bytes"?: string | number
  "stop-cost-usd"?: string | number
  timeout?: string | number
}
export type Step = { skill: string; from: string; sha256: string }
export type Case = {
  format: 1
  id: string
  prepared: string
  guide: { phase: string; mode: string; steps: Step[]; system: string; systemHash: string }
  source: Source
  inputsHash: string
  records: { name: string; hash: string; replies: (Turn | null)[] }[]
  models: string[]
  effort: string
  budget: number
  inputLimit?: number
  stopCost?: number
  maxOutput: number
  timeout: number
}
export type Output = {
  status: string
  text: string
  usage: {
    input: number | null
    output: number | null
    cacheRead: number | null
    cacheWrite: number | null
    totalTokens: number | null
    cost: number | null
    billed: boolean | null
  }
}
export type EventData = { model: string; turn: number; call: string } & (
  | { kind: "request"; attempt: number; adapter: string; inputHash: string; inputBytes?: number; userAt: string }
  | ({ kind: "response"; elapsedMs: number } & Output)
)
export type Event = EventData & { sequence: number; previous: string; caseHash: string; at: string }
export type Run = { dir: string; spec: Case; inputs: string[]; digest: string; events: Event[] }
export type Column = {
  title: string
  tag: string
  replies: (null | {
    text: string
    model?: string
    provider?: string
    stop?: string
    ms?: number
    usage?: Output["usage"]
    attempts?: number
  })[]
}
export type Judgment = {
  rating: "pass" | "partial" | "miss"
  why: string
  turn: number
  quote: string
}
export type Assessment = {
  caseHash: string
  candidate: string
  extraction: Judgment
  elicitation: Judgment
  integration: Judgment | null
}
export type Review = {
  assessments?: Assessment[]
  cases: string[]
  by: string
  title: string
  summary: string
  notes: { turn: number; title: string; text: string; dependent?: boolean }[]
  next?: string
}
