# Private host observation

`observer.ts` is a development-host helper for the five portable capture/inspect/prepare/exchange/record tools. It joins their actual receipts to one externally selected task and explicit host attempt/evidence references. It uses the product input/output schemas, existing digest function and Store-file separation check. It is outside the domain-independent engine and is not a scheduler, exporter, execution store or acceptance service.

## Use with the host's existing SDK connection

Import `openHostObserver` from `examples/host-observer/observer.ts`. Node's source TypeScript support and the repository dependencies are required. The caller owns the already-connected SDK `client`, explicit approved requests and actual external work. For example, after an authorized preparation:

```ts
const observer = openHostObserver({
  file: '/absolute/private/session.jsonl',
  selectedTask: 'private external task reference',
  root: '/absolute/granted/project',
  store: '/absolute/selected/madewell.db',
})
const send = (name, input) => client.callTool({ name, arguments: input })
try {
  const inspected = await observer.call('inspect_work', { itemId }, send)
  const pending = inspected.view.handoffs.find(h =>
    !inspected.view.results.some(r => r.handoffId === h.id))
  // The host confirms NQ, performs the actual prepared work, and retains its evidence.
  // Supply the original approved record request, not a generated replacement on reconnect.
  const recorded = await observer.call('record_work', recordRequest, send)
  const result = recorded.view.results.find(r => r.handoffId === pending.id)
  observer.linkAttempt({
    id: externalAttemptId, itemId, handoffId: pending.id, resultId: result.id,
    retryOf: null, evidence: [{ ref: privateEvidenceRef, sha256: independentlyObservedDigest }],
  })
  console.log(JSON.stringify(observer.summary())) // allowlisted aggregates only
} finally {
  observer.close()
}
```

`view` is the normalized private receipt projection. It exposes work/revision/status, selection identity, handoff/occurrence/method/recipe identities, selected package identities and declared versions, binding origins/project constraints, results and exchange statuses. Missing package versions or historical recipes remain null. Handoffs are read from the actual `portable.handoffs` property, not a guessed top-level array. `current(itemId)` returns the latest eligible validated observation; it is not a fresh server read. Inspect before deciding on another transition, especially after uncertain recovery.

`call` validates request shapes before sending once. It validates response shapes, structured/text agreement, scope, occurrence/package/recipe/result/exchange links and known immutable history. It never retries. Changed intent under a saved request ID fails locally. A pending operation is fsynced before the supplied transport callback; errors are bounded MadeWell errors, not raw response/error text. The caller must retain the exact original request body privately: the observer stores its digest, not a second copy of its source/artifact payload.

Reopen the **same file and scope** after reconnect. Disposition `first-observed` means new to this observer, not proof of a fresh server effect; the protocol exposes no replay flag. `replayed` means the same request and exact successful response were previously observed. `recovered` means a request was observed before but had no validated successful response. `read` identifies inspection. Counts use unique work/handoff/result/attempt identities rather than counting snapshots or receipts. Attempt IDs and evidence references are host declarations, not provider calls; linking the same attempt again is idempotent. Evidence digests/references are retained, not fetched or independently accepted by the helper.

`summary().coherent` requires at least one result, no unresolved latest operation, no pending observed handoff and an attempt/evidence link for every observed result. It describes link consistency, **not business completion or successful independent acceptance**. Open/completed work statuses remain private in `view`; this helper never changes them. The external selected-task reference does not invent a Discovery/promotion identity.

## Timing and privacy limits

SDK-call wall intervals are automatically active observations. Wrap actual observed external work with `await observer.interval('active', async () => ...)` and a coordinator's real wait with `await observer.interval('wait', async () => ...)`. The host supplies these classifications; they are not model reasoning or CPU time. Closed intervals are unioned without double counting, with active taking precedence over overlapping wait. Uncovered time, including reconnect gaps and interrupted unclosed intervals, stays unknown. The default clock is monotonic epoch-based host time; an injected `now` supports deterministic checks. Backward time is refused. Totals cover observer opening to summary, not operator selection or automatic task acceptance.

For a host boundary spanning tool calls or reconnects, retain the ID returned by `beginInterval('wait')` privately and call `endInterval(id)` only when the observed wait actually ends. Unknown or already-closed IDs fail. A process restart alone never supplies a missing end timestamp; do not close an abandoned interval retrospectively as if it had been continuously observed.

The JSONL is private local evidence: existing files must be regular, single-link and owner-only; new files use mode 0600. Symlink destinations, Store/SQLite-sidecar collisions, changed file identity/permissions/size and truncated records are refused. Keep the containing directory private and outside tracked source, retain the file across reconnects, and use one trusted writer at a time. This is not concurrent multi-process storage or tamper-proof authentication. Do not append this file to public telemetry. `value`, `view` and `current` are private; only `summary()` and sanitized errors are designed for public output. There are no metric labels or network exporters. The helper cannot stop the caller from logging raw SDK data.

Native host activation, provider internals, exact model-active time, tokens, cost and independent acceptance remain unavailable or external. No productivity comparison follows from one observed run.

## Scoped checks and decision

Run `node --test test/host-observer.test.ts`, `npm run typecheck` and `npm run bundle`. These checks cover the adapter, not a full product acceptance sweep. The narrow product adapter entry guard also permits importing its exported schemas from a stdin host without treating `-` as a CLI filename.

Purpose: remove the pilot's wrong property-path assumption and manual correlation arithmetic without changing work authority. An aggregate-only logger would lose the joins; changing core receipts would broaden the task. Reuse public schemas and existing receipts with one private host observation file instead. **DX, cell 4: hit** for normalized pointers/reconnect checks, costing a small host module. **UX, cell 4: hit** for one honest summary with unknowns, costing explicit external evidence declarations. **AX, cell 1: hit** for validated joins and exact replay handling, costing retained private identities. These are design judgments, not measured resource or productivity gains. Revisit only if real host usage exposes a missing link or unacceptable local-record size.
