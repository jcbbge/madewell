/** Embed the same application layer the CLI and MCP server use. */
export { localRecorder } from "./local-recorder.ts"
export { createRecorder, type CaptureTransport } from "./recorder.ts"
export type { Capture, RecordedPhase, Exchange } from "./exchange.ts"
export { recoverArchive, type ArchivePage } from "./archive-page.ts"
export type { Archive } from "./archive.ts"
export { run, renderPlan, poll } from "./application.ts"
export { commands, descriptions, recordKinds } from "./contract.ts"
export type { Command, Entry, Input, Parsed, Kind, RecordData, Receipt, Change, Phase, Ref } from "./contract.ts"
export { methods, guide, cartridge, defaults } from "./methods.ts"
export type { Cartridge, Methods } from "./methods.ts"
export { MadeWellError, Store } from "./store.ts"
export type { CommandStore, Request, Storage, Reader, Writer, Batch, Page, Summary, Poll } from "./store.ts"
export { sqliteStorage, sqlite } from "./sqlite.ts"
export type { Analysis, Draft, Finding, Lens, Participation, Ruling, Reading, Proposal } from "./v3.ts"
export { readScope, type EvidenceScope } from "./inspect.ts"
export {
  ExploreGrantService, defaultGrant, exploreMethods, compositeMethodHash, capabilitiesReply,
  getRecallProvenance, operatorResponses, verifySpan, exploreLabels, exploreRelations, exploreSpeakers, exploreModes, inquiryStates
} from "./explore.ts"
export type {
  ExploreAppendInput, ExploreControlInput, ExploreViewInput,
  ExploreGrant, ExploreMode, InquiryState, Speaker, TraceLabel, Relation, ExploreLink,
  InquiryData, TraceData, TraceProvenance, SourceVerification, RelationAuthority,
  ExploreGap, CapabilitiesReply, IndexItem, IndexReply, RecallItem, RecallReply, ControlReply, AppendReply
} from "./explore.ts"
export {
  createExploreHost, extractVisibleText, isAccessOrRetryPrompt, isExplicitStopOrPause,
  formatEvidenceForContext, formatRexPaneView
} from "./pi.ts"
export type {
  ExploreTransport, VisibleTurn, FindCandidate, ViewMove, ReaderViewState, PiMessage, PiExtensionApi, ExploreHostOptions
} from "./pi.ts"
export { exploreIntent } from "./explore-intent.ts"
export { createExploreSession, type ExploreCursor, type ExploreOptions, type VisibleEvent, type SessionGateway } from "./explore-session.ts"
export { registerExploreEvents, recordingStatus } from "./pi-events.ts"
export { sessionBookmark } from "./session-bookmark.ts"
export { bindDurableExplore, type DurablePort } from "./durable-events.ts"
