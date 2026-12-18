# Keep the thread from Explore through Landing

Made Well keeps authorized project changes at every phase. The shared installation holds its history on Rivet and project readers can see the saved words. SQLite holds a separate local history at `.madewell/local/work.sqlite`. Both contain plaintext. A host recording is distinct from a client’s own conversation history.

## In an interactive Pi session

Say “Let’s explore why a quiet room can feel crowded.” In an enrolled interactive session this is the recording invitation. The host fetches the phase through Executor and checks every selected method digest. It links one inquiry and exchange, saves the opening sentence and shows the project and confirmed revision. A guide lookup or access question by itself changes nothing. You can ask for an unrecorded exchange from the outset.

- Each operator message and completed visible answer has its own exact text, speaker, artifact ID, digest and exchange revision. A trace can point to a byte range in that artifact. Interpretations are attributed and corrections leave the earlier reading intact.
- “Pause recording” holds the exchange. “Resume exploring” checks the last receipt before restarting. “Stop recording” closes it. Control phrases, partial output, tool results, injected material, hidden reasoning and gaps are excluded.
- A branch, fork, missing acknowledgement, expiry or exit ends the local invitation. A new conversation starts independently. A two-hour limit bounds one invitation. The status shows the last confirmed revision. A write already in flight may complete.
- Recovery uses an owner-only bookmark for that project and conversation. It contains identifiers, state and hashes. A pending event can be reconciled only against its receipt. The host never imports a previous conversation to fill missing text. A stopped exchange remains readable.
- Discovery receives only the chosen evidence and user-supplied direction. Later phases can keep independent evidence via the same recording port. A decision or promotion always needs its own authority.

In a client without an authorized event source the conversation can still follow the guide. It has no automatic archive. The [host contract](SHARED.md#confirm-collection-on-the-host) explains the Pi and Pi Durable bindings.

## What can be recovered

| Phase | Evidence | Where to look |
| --- | --- | --- |
| Explore | Original words, selected traces, interpretations, links and method bytes on new inquiries. Older records can contain only method digests. | Exchange, inquiry, trace, named artifact |
| Discovery | Ordered intake, attribution, later operator context, corrections, drafts, optional replies, rulings and staging links. Any source medium is valid. | Discovery revision and source artifacts |
| Delivery | Promoted unit revision, decisions, producer evidence, assessments, gaps, method, conditions, brief, candidate, review, repair and acceptance. | Unit and delivery history |
| Landing | Accepted result, destination, authorization, recovery instructions, time, outcome, observation evidence and explicit completion. | Same delivery ID and landed unit revision |

Use `mw_list` and `mw_archive` via Executor on the shared installation. A new reader needs only the project, record ID and optionally its revision. Use `mw_archive_page` with the ID, exact revision and initial offset zero for a bounded response. Follow each `nextOffset` in UTF-8 bytes until null. The SDK helper `recoverArchive(ref, readPage)` checks order, length, identity and the archive digest. Each page rebuilds the selected archive on the server. For very large records, prefer one trusted operator export. A digest detects alteration against a known value. A person’s name is an attribution.

To use the recorded material in Discovery, supply `{"requestId":"one-reading","sources":[{"exchange":{"id":"ex_…","revision":4}}]}` to `mw_discovery` after substituting the actual ID and request key. This takes **all recorded turns through that revision**, including guide utterances attributed to the guide. Use individual artifact IDs instead for a smaller selection. A later correction keeps its own attribution and point of arrival. A phase change by itself never performs this handoff.

## Return and replay offline

From a project on a trusted host, assign `RECORD` to the full ID with `@revision`, `ARCHIVE` to a new private file, `PACKAGE` to the package directory and `CASE` to a new private case directory. On the shared project use the configured operator launcher in place of `mw`. Never put exports in source control.

```sh
mw list --kind exchange
(umask 077 && set -C && mw archive "$RECORD" > "$ARCHIVE")
node "$PACKAGE/examples/replay/replay.mjs" prepare --archive "$ARCHIVE" --phase explore --archived-method --out "$CASE"
node "$PACKAGE/examples/replay/replay.mjs" report --case "$CASE"
```

Preparation starts zero model calls. Inspect `inputs.jsonl` before authorizing any evaluation. An exchange yields the last visit to the requested phase through the chosen revision. A fresh reader sees only operator turns, with original guide answers held for comparison. Omit `--phase explore` for a Discovery archive or a delivery submission. To evaluate a delivery or landing answer, export the exact submission revision. Its answer stays out of its input and later approvals stay outside the case. Use `--archived-method` only with trusted stored instructions. Omit it to use the current method. Unit, decision and plan histories are for inspection. See the [replay guide](examples/replay/discovery/README.md).

## Work and release authority

1. The operator promotes the chosen unit revision. Read `mw prepare wu_…@N` or `mw_prepare` and resolve its gaps. A producer’s completed result still needs a consumer assessment where required.
2. The operator uses `mw deliver --input FILE` with `event.action` set to `open`, the unit, fresh preparation digest, assessments, conditions, criteria and verifier. Use the returned delivery ID and latest revision on every subsequent change.
3. A contributor uses `mw_submit` for the selected steps, normally ideation and planning. The operator fixes the brief with `deliver` and `fix`. The contributor supplies a candidate bound to the saved brief and conditions. Attach actual supporting material as text or exact artifact references.
4. A separate verifier submits a review with the current result digest, brief, conditions, a pass or repair verdict and evidence. A blocked, stale or mismatched result cannot advance. The operator may return work or separately accept a matching result. Names alone cannot prove who performed an external check.
5. The operator authorizes a specific result, destination and recovery path with `mw land --input FILE` and `authorize`. Perform the outside action only through its own authorized process. Submit the observed outcome, timestamp and evidence. Only a matching verified observation allows `complete`. Reconcile uncertain effects before any retry. A return or reopen preserves earlier history.

Each edit needs its own request ID. Reuse it only to retry the exact same edit. Read the current state and next action before advancing. Neither an archive nor a replay executes external work.

## Other clients

The host owns the consent prompt and filtering. Use `localRecorder(project, identity)` for SQLite or `createRecorder(send)` for a compatible host. Confirm the project, call `begin({phase}, expiresAt)`, serialize `append` calls and `revoke()` on a branch change. The [shared host](SHARED.md#confirm-collection-on-the-host) signs each `mw_capture` through Executor. Model-only clients and unrestricted shell output have no automatic transcript feed. Keep the signing key and the reconstructed text outside model context.
