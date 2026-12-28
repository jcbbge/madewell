# Claude Code and Codex hooks across Made Well

**Implementation blueprint · 18 December 2026.** A host observes a turn, tool call or lifecycle change. Made Well owns the work and its revision. An agent can change, a tab can close and a session can fork without advancing the work.

[Phase map](#phase-map) · [Delivery by step](#delivery-by-step) · [Event contract](#shared-event-contract) · [Recovery](#recovery-and-acceptance) · [Machine-readable map](hooks.json)

See the [Pi extension mapping and phase audit](pi-workunits.md) for the twelve equivalents, resource ownership and Rivet workflow boundaries.

**Scope.** Twelve shared settings events have the same spelling. Payloads, coverage and decisions differ. The tables specify how adapters should handle them. No adapter is installed by this document. The existing [Pi and Pi Durable bindings](../packages/madewell/SHARED.md#confirm-collection-on-the-host) demonstrate how a trusted host confirms a visible exchange. A command or MCP hook alone cannot prove a human submitted a message or saw a reply.

## What moves the work

Use the [selected methods](../packages/madewell/src/methods.ts) and [saved record](../packages/madewell/CONTINUITY.md). Explore and Discovery allow direct entry. A phase can stand alone. Apply the rows below only to the selected composition.

| Phase | Bind the host to | What the operator sees | Authority to advance |
| --- | --- | --- | --- |
| Explore | Project, conversation branch, pinned guide and confirmed exchange revision when recording | Recording state, last receipt, chosen artifacts and open questions | The operator invites recording and chooses what to carry forward. A conversation may end without work. |
| Discovery | Chosen artifacts or exchange revision, reading ID and revision | One Thing, Delta, decisions and actions with evidence and corrections | An analyst drafts through `review`. Operator `rule` stages confirmed proposals. Separate `select` promotes exact WorkUnit revisions. |
| Delivery | Promoted WorkUnit revision, preparation digest, delivery ID and revision, current method and conditions | Current step, owner, evidence, blocker and next decision | Operator `deliver.open` requires fresh preparation. Contributors submit evidence. Operator `fix` sets the brief and `accept` or `return` resolves the reviewed work. |
| Landing | Same delivery, accepted result digest, exact destination and recovery instructions | Authorization, action receipt, observation, unresolved risk and next owner | Operator `land.authorize` precedes external action. A matching verified observation enables a separate operator `land.complete`. |

The dotted labels above pair a command with its `event.action`. Use the [command contract](../packages/madewell/src/contract.ts), [Delivery schemas](../packages/madewell/src/delivery/schema.ts) and [transition checks](../packages/madewell/src/delivery/flow.ts). Hooks have **zero automatic project writes**. Trusted recording, an authorized contribution and an operator ruling each use their own existing path. Keep the same WorkUnit ID from staging through Landing. Never create one just to bind an Explore session.

### Evidence through Delivery

| Default step | Separate submission | What has to match |
| --- | --- | --- |
| Ideation | `submit.step` with the selected skill | Active method step, intended outcome, options and rationale |
| Planning | `submit.step` with the selected skill | Active step, dependencies, scope and checks. Wait for the operator to fix the brief. |
| Implementation | `submit.candidate` by the assigned maker | Current fixed brief and conditions digests, candidate and supporting evidence |
| Verification | `submit.review` by the independent verifier | Same brief, conditions and candidate result digest, attached evidence and `pass` or `repair`. A pass awaits acceptance. Repair returns to making. |

A real blocker uses `submit.blocked` on an eligible open step. Scope checks to the changed work. For software, a moved base requires fresh evidence against the resulting tree. A completed tool call, an agent saying “done” and a checked session plan box each leave acceptance unchanged.

<!-- hook tables -->

## Phase map

| Event | Explore | Discovery | Delivery | Landing |
| --- | --- | --- | --- | --- |
| `SessionStart` | Show the last confirmed exchange and recording state. | Read the selected sources, draft and open questions. | Load the promoted revision, preparation and active step. | Read acceptance, target, recovery and last observation. |
| `UserPromptSubmit` | Match an invited human contribution or recording control. | Separate new source, clarification and correction. | Flag changed intent for review against the brief. | Surface a proposed destination or recovery change for review. |
| `PreToolUse` | Check read scope and protect private material. | Check the selected evidence and access scope. | Check the assignment, phase, allowed writes and current basis. | Check destination and authorization before any external effect. |
| `PermissionRequest` | Keep tool access separate from recording consent. | Surface restricted-source access to its owner. | Keep host approval separate from work authority. | Require separate release authority even if a tool is allowed. |
| `PostToolUse` | Offer a reference for a named artifact. | Compare observed evidence to the claim and source. | Associate evidence with the exact step and result. | Distinguish an action receipt from destination evidence. |
| `SubagentStart` | Give a bounded question and approved references. | Scope an inspection to specific evidence. | Pass the active assignment and evidence limits. | Scope independent destination inspection to the target. |
| `SubagentStop` | Treat findings as attributed leads. | Return observations to the analyst for reconciliation. | Compare the return to its assigned step. | Treat an inspection report as evidence awaiting validation. |
| `Stop` | Match the completed visible answer to its human input. | Present the draft, delta and unresolved decisions. | Show the evidence, blocker or next required decision. | Show the last observation and who can complete the unit. |
| `Interrupt` | Clear the pending reply and retain the confirmed position. | Hold the draft at its last confirmed revision. | Reconcile pending writes before resuming. | Inspect the destination before considering a retry. |
| `PreCompact` | Keep the exchange reference and last receipt. | Keep the reading revision and evidence references. | Keep the active step, basis and outstanding blockers. | Keep authorization, recovery and observation references. |
| `PostCompact` | Read the pinned exchange only within the invitation. | Recheck rulings and later corrections. | Recheck revision and conditions before continuing. | Recheck the target and any uncertain effects. |
| `SessionEnd` | End the local invitation and retain the last receipt. | Leave unconfirmed proposals unstaged. | Leave the unit at its last confirmed transition. | Leave any unverified outcome open for inspection. |

## Delivery by step

| Event | Ideation | Planning | Implementation | Verification |
| --- | --- | --- | --- | --- |
| `SessionStart` | Read the intended outcome and exclusions. | Load decisions, dependencies and selected method. | Check the fixed brief and current conditions. | Load the candidate digest, criteria and reviewer assignment. |
| `UserPromptSubmit` | Distinguish constraints from possible directions. | Identify changed assumptions and dependencies. | Flag scope drift before affected edits. | Keep changed criteria separate from the pending verdict. |
| `PreToolUse` | Limit research to allowed sources. | Check dependency and target reads. | Compare requested writes to the fixed brief. | Restrict checks to the candidate and owned acceptance scope. |
| `PermissionRequest` | Identify a restricted reference. | Identify a resource requiring permission. | Preserve the host decision for a gated write. | Keep verifier privileges independent of the maker. |
| `PostToolUse` | Link research supporting each option. | Check assumptions against observed dependencies. | Identify changed outputs and affected checks. | Match check results to the candidate and conditions. |
| `SubagentStart` | Assign one option to investigate. | Assign a dependency to inspect. | Bind the maker to the fixed brief. | Bind a separate reviewer to the exact result. |
| `SubagentStop` | Compare findings with competing options. | Expose unresolved risks and dependencies. | Check the returned candidate against the brief. | Require matching evidence before a review submission. |
| `Stop` | Present options, costs and recommendation. | Present the plan for a separate brief decision. | Summarize the candidate and remaining checks. | Present pass or repair evidence for review. |
| `Interrupt` | Keep only confirmed research. | Keep unresolved choices open. | Inspect partial effects before further edits. | Leave interrupted checks unverified. |
| `PreCompact` | Keep references for the options examined. | Keep the proposed scope and dependencies. | Keep the brief and candidate references. | Keep the result digest and unfinished checks. |
| `PostCompact` | Reopen selected evidence. | Check for superseding decisions. | Revalidate the basis before writing. | Invalidate conclusions for a changed result. |
| `SessionEnd` | Leave unchosen options open. | Keep the last submitted plan. | Retain the last confirmed candidate reference. | Leave outstanding review or acceptance open. |

## Shared event contract

| Event | Role | Shared matcher | Useful input fields | Common behavior | Host differences |
| --- | --- | --- | --- | --- | --- |
| `SessionStart` | `read` | `source` | `source` | Load context for startup, resume, clear, compact or fork. | Claude skips MCP at launch. Codex may start before MCP connects. A fork needs fresh consent. |
| `UserPromptSubmit` | `operator-candidate` | None | `prompt` | Read prompt text, inject context or block submission. | Claude includes automated turns and can include attachments. Codex supplies turn_id and prompt text. Neither proves who typed it. |
| `PreToolUse` | `guard` | `tool_name` | `tool_name`, `tool_input`, `tool_use_id` | Inspect supported calls, deny them or rewrite supported inputs. | Codex requires allow for updatedInput and lacks ask and defer. Edit and Write can match apply_patch with a different input shape. |
| `PermissionRequest` | `approval` | `tool_name` | `tool_name`, `tool_input` | Allow or deny a pending host approval. Leave undecided requests to the host. | Claude also supports input and permission updates. Codex rejects those fields. Calls needing no approval can skip this hook. |
| `PostToolUse` | `evidence` | `tool_name` | `tool_name`, `tool_input`, `tool_use_id`, `tool_response` | Inspect output and give feedback after execution. Effects may already exist. | Codex includes nonzero Bash exits. Claude separates PostToolUseFailure with exceptions for managed hooks. Inspect actual outcomes. |
| `SubagentStart` | `read` | `agent_type` | `agent_id`, `agent_type` | Supply scoped context to a child. | Agent types are host-specific. Claude can also fire on resume and teammate messages. Codex cannot veto startup with continue:false. |
| `SubagentStop` | `evidence` | `agent_type` | `agent_id`, `agent_type`, `stop_hook_active`, `last_assistant_message` | Read a child response when available or request continuation with a reason. | Codex child transcript path and answer may be null. Agent identity alone cannot establish independent review. |
| `Stop` | `guide-candidate` | None | `stop_hook_active`, `last_assistant_message` | Read the latest answer when available. A block with a reason requests continuation. | Codex may create a continuation prompt. Claude can supply additional context. Guard against loops and partial or invisible answers. |
| `Interrupt` | `suspend` | None | `hook_event_name` | Observe interruption of the main turn. Discard partial text. | Claude exposes source filters. Codex ignores matchers and uses a one to three second timeout. |
| `PreCompact` | `checkpoint` | `trigger` | `trigger` | Observe manual or automatic compaction. Each host can prevent it. | Claude accepts exit 2 or decision:block and can take summary instructions. Codex uses continue:false and ignores plain output. |
| `PostCompact` | `read` | `trigger` | `trigger` | Observe completed compaction and check durable references. | Claude supplies compact_summary and ignores continue. Codex provides no summary here and can stop with continue:false. |
| `SessionEnd` | `revoke` | `reason` | `reason` | Release local resources if notified. Use a synchronous command for portability. | Claude reports several reasons. Codex reports other and may defer the event until an unopened thread has been idle for 30 minutes. |

## Codex diagnostics only

- `PreModelRequest` — Observe each request attempt, including retries.
- `PostModelRequest` — Observe status and available error and token usage per attempt.

<!-- end hook tables -->

Both model-request hooks are diagnostic. Claude's model-switch events observe a different action. Request attempts may repeat within a turn. Count attempts separately from messages and work outcomes.

## Adapter rules

1. **Bind explicitly.** Resolve project, origin, branch, method and current record revision through the trusted host. Select a delivery step from saved state. Never infer phase, owner or consent from a prompt, active pane, directory or agent name. An unbound session leaves recording off. A fresh reader can still read authorized records.
2. **Separate observations from transcript text.** `operator-candidate` and `guide-candidate` require the host to confirm an interactive submission and its matching final, visible reply. Use [VisibleEvent](../packages/madewell/src/explore-session.ts) for Explore. Keep the original text and attribution. Exclude automated prompts, injected context, control phrases, tool output, child answers, hidden reasoning and partial streams. If the host cannot prove the pair, show recording unavailable. Never reconstruct it from history.
3. **Constrain effects.** `read` loads permitted context. `guard` checks a supported tool call against existing scope. `approval` leaves undecided requests to host policy. `evidence` identifies a potential source for review. `checkpoint` retains confirmed references locally. `suspend` clears unfinished work from the pending reply. `revoke` ends local permission. A required guard needs enforcement at the actual tool or service because some calls bypass hooks.
4. **Keep the right identity.** Correlate tool events by host, session, agent when available and `tool_use_id`. Use `turn_id` only where supplied. Use a stable trusted event ID for deduplication. Equal text can represent different submissions. Keep one serialized writer per exchange. Use [the recorder](../packages/madewell/src/recorder.ts) for authorized recording and [the exchange schema](../packages/madewell/src/exchange.ts) for `open`, `turn`, `phase`, `link`, `pause`, `resume` and `stop`. Changing the recorded phase carries no promotion or release authority.
5. **Minimize data.** The fields in the table are useful inputs when present, never a storage allowlist. Keep raw payloads, transcripts, secrets and signing keys out of diagnostics. Expose the current stage, last confirmed revision, evidence reference, owner and next action. Escalate a decision with options, consequences and a recommendation once, only for the affected work.

### Host bindings and failure behavior

[Claude Code hooks](https://code.claude.com/docs/en/hooks) and [Codex hooks](https://learn.chatgpt.com/docs/hooks) define handler behavior. The [Codex registry](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/hooks/src/lib.rs) and [wire schemas](https://github.com/openai/codex/tree/rust-v0.179.0/codex-rs/hooks/schema/generated) pin the comparison. A parsed field can still be unsupported at runtime.

- Prefer `command` for the common lifecycle path. Use `mcp_tool` only when the connection is available and authorized. Codex excludes MCP at `SessionEnd`. Keep approval, validation and capture acknowledgements synchronous. Reserve asynchronous commands for disposable telemetry. Never rely on a background process to commit a final turn.
- Use the shared matcher dimension or omit the matcher. Normalize tool names and inputs per host. For example a Codex `Edit` match can carry a patch in `tool_input.command`. Never assume Claude's edit fields. Treat nested tools and hosted calls as separate coverage cases.
- For `PreToolUse` denial use `hookSpecificOutput.permissionDecision`. For `PermissionRequest` use `hookSpecificOutput.decision.behavior`. Include the matching `hookEventName` inside `hookSpecificOutput`. A tool approval grants no project authority. A post-tool block cannot undo side effects.
- For `Stop` or `SubagentStop`, `decision: "block"` plus `reason` requests more work. Default to observation. Bound intentional retries and check `stop_hook_active`. Ignore generated continuation prompts for attribution. Never keep a conversation running to repair a missing recording receipt.
- Native HTTP, prompt and agent handlers are Claude extensions. Keep them outside the shared dependency set. Claude's separate failure events may supplement diagnostics. Missing data stays unknown. On an unavailable recorder suspend collection and let ordinary conversation proceed.

### Installation boundary

Retain the [documented installation and version evidence](architecture.md#evidence-for-the-installation-boundaries). [Executor MCP](https://github.com/UsefulSoftwareCo/executor/blob/v1.6.11/packages/plugins/mcp/README.md) carries Josh's agent calls. Use the restricted `search` and `execute` adapter. The enrolled host signs each shared `mw_capture` through Executor. An MCP connection alone cannot observe the conversation. [Rex](https://www.superlogical.com/rex/docs/automate/cli) can display state and decisions. Its window identity has no durable authority. [Rivet actor keys](https://rivet.dev/docs/actors/keys/) address the shared project and its WorkUnits. Portable SQLite has independent history. Never switch writers on failure. No deployed host behavior is inferred from this map.

## Recovery and acceptance

| Exercise before enabling an adapter | Required observation |
| --- | --- |
| Submit a human prompt, an automatic continuation and a completed visible reply | Only the confirmed human text and paired guide reply reach the invited exchange. An interrupted partial produces no final reply. |
| Redeliver an event, then repeat identical text with a new event ID | An exact retry has one receipt. A distinct human event survives. A changed payload under the old ID is rejected. |
| Lose an acknowledgement, compact, then reopen or fork | Show the last confirmed revision and gap. Reconcile only the exact pending request. Require explicit resume or fresh invitation as appropriate. Never backfill a gap. |
| Change Discovery evidence after the draft | Preserve the earlier reading and correction. Require a fresh ruling on the affected revision before staging. |
| Run two units concurrently and return a stale candidate or a maker self-review | Keep evidence separate. Reject the mismatch. Only the affected unit waits. |
| Interrupt a destination action after authorization | Inspect before retry. Submit `observation` with matching result, destination, time and evidence. `uncertain` requires inspection, `failed` or `reverted` requires return. Only `verified` enables completion. |
| End the process without a shutdown hook | The last confirmed revision remains recoverable. No implicit task completion, replay or authorization occurs. |

## Maintaining the map

Edit [hooks.json](hooks.json), then run `node docs/check-hooks.mjs --write` from the repository root to refresh the tables. Run `node docs/check-hooks.mjs` to check the shared events, matcher fields, capture roles, default phases and Delivery steps against the rendered document. The check runs offline. Live adapter acceptance requires the exercises above on each supported host.
