// Host-side private evidence only. No work execution, retry policy, acceptance or exporter.
import { randomUUID } from 'node:crypto'
import { closeSync, constants, fsyncSync, fstatSync, lstatSync, openSync, readFileSync, writeSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { MadeWellError } from '../../src/errors.ts'
import { revisionOf } from '../../src/legacy.ts'
import { assertTelemetryStoreSeparation } from '../../src/mcp-telemetry.ts'
import { PortableSnapshotOutput } from '../../src/mcp.ts'
import { CapturePortableInput, InspectPortableInput, PreparePortableInput, ExchangePortableInput, RecordPortableInput } from '../../src/portable-work.ts'

const text = z.string().min(1), hash = z.string().regex(/^[a-f0-9]{64}$/)
const id = z.number().int().positive(), time = z.number().int().nonnegative()
const schemas = { capture_work: CapturePortableInput, inspect_work: InspectPortableInput,
	prepare_work: PreparePortableInput, exchange_work: ExchangePortableInput, record_work: RecordPortableInput }
type Tool = keyof typeof schemas
const tool = z.enum(['capture_work', 'inspect_work', 'prepare_work', 'exchange_work', 'record_work'])
const scopeSchema = z.object({ selectedTask: text, root: text, store: text }).strict()
const evidence = z.object({ ref: text, sha256: hash }).strict()
const occurrence = z.object({ id: text, address: text, identity: hash, methodIdentity: hash,
	sourceIdentity: text.nullable(), recipeDigest: hash.nullable(), effectiveEffort: text,
	packages: z.array(z.object({ identity: hash, version: z.string().nullable() }).strict()),
	bindingOrigin: text, constraints: z.unknown(),
}).strict()
const viewSchema = z.object({ itemId: id, revision: hash, status: z.enum(['open', 'candidate', 'completed', 'dropped']),
	selectionIdentity: hash, handoffs: z.array(occurrence),
	results: z.array(z.object({ id: text, handoffId: text, address: text }).strict()),
	exchanges: z.record(text, z.enum(['ready', 'waiting-answer', 'waiting-confirmation', 'held'])),
}).strict()
type View = z.infer<typeof viewSchema>
const startSchema = z.object({ kind: z.literal('start'), id: text, at: time, tool,
	requestId: text.nullable(), inputHash: hash, itemId: id.nullable(), handoffId: text.nullable() }).strict()
const finishSchema = z.object({ kind: z.literal('finish'), id: text, at: time,
	outcome: z.enum(['ok', 'tool-error', 'transport-unknown', 'invalid-response']),
	responseHash: hash.nullable(), view: viewSchema.nullable() }).strict()
const attemptSchema = z.object({ kind: z.literal('attempt'), id: text, at: time, itemId: id, handoffId: text,
	resultId: text, retryOf: text.nullable(), evidence: z.array(evidence).nonempty() }).strict()
const eventSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('scope'), version: z.literal(1), at: time, scope: scopeSchema }).strict(),
	startSchema, finishSchema, attemptSchema,
	z.object({ kind: z.literal('interval-start'), id: text, at: time, mode: z.enum(['active', 'wait']) }).strict(),
	z.object({ kind: z.literal('interval-end'), id: text, at: time }).strict(),
])
type Event = z.infer<typeof eventSchema>
type Start = z.infer<typeof startSchema>
const fail = (reason: string) => new MadeWellError({ code: 'portable_invalid',
	message: 'Host observation is incomplete or inconsistent; no coherent outcome is implied.', context: { reason },
	next: [{ run: 'inspect_work', why: 'Inspect the original selected Store and retain the exact pending request body/ID. Do not automatically retry or create replacement work. Private details remain in the local observation file.' }],
})
function require(value: unknown, reason: string): asserts value { if (!value) throw fail(reason) }
function decode<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
	const parsed = schema.safeParse(value)
	if (!parsed.success) throw fail('invalid_shape')
	return parsed.data
}
// Same object-key semantics as Store request signatures; strings/arrays stay exact.
function canonical(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonical)
	if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]))
	return value
}
const digest = (value: unknown) => revisionOf(canonical(value))
const nodeSchema = PortableSnapshotOutput.shape.portable.shape.selection.shape.root
function nodes(input: unknown): z.infer<typeof nodeSchema>[] {
	const node = decode(nodeSchema, input)
	return [node, ...(Array.isArray(node.children) ? node.children.flatMap(nodes) : [])]
}

/** Reuses the product wire schema, then checks relationships that shape validation cannot prove. */
function project(input: unknown, root: string): View {
	const saved = decode(PortableSnapshotOutput, input)
	require(saved.root === root && saved.portable.root === root && saved.portable.selection.complete, 'scope_or_selection')
	const selected = nodes(saved.portable.selection.root)
	const seen = new Set<string>()
	const handoffs = saved.portable.handoffs.map(h => {
		require(!seen.has(h.id), 'duplicate_handoff'); seen.add(h.id)
		const matches = selected.filter(n => n.address === h.node.address && n.identity === h.node.identity)
		require(matches.length === 1, 'occurrence_not_selected')
		const methodSchema = z.object({ kind: z.enum(['skill', 'builtin']), identity: hash, origin: text,
			bindingOrigin: text.optional(), package: z.object({ identity: hash, frontmatter: z.record(text, z.unknown()) }).optional(),
			companions: z.array(z.object({ identity: hash, frontmatter: z.record(text, z.unknown()) })).optional(),
		})
		const method = decode(methodSchema, matches[0]!.method)
		require(digest(h.node) === digest(matches[0]), 'handoff_node_mismatch')
		const packages = method.kind === 'skill' ? [method.package!, ...(method.companions ?? [])] : []
		require(method.kind !== 'skill' || method.package, 'missing_package')
		require(digest(Object.keys(h.packages).sort()) === digest(packages.map(p => p.identity).sort()), 'package_link_mismatch')
		if (h.recipe) require(h.recipe.occurrence === h.node.address && h.recipe.methodIdentity === method.identity && h.recipe.effective === h.effectiveEffort, 'recipe_link_mismatch')
		return { id: h.id, address: h.node.address, identity: h.node.identity, methodIdentity: method.identity,
			sourceIdentity: h.recipe?.sourceIdentity ?? null, recipeDigest: h.recipe?.digest ?? null,
			effectiveEffort: h.effectiveEffort, bindingOrigin: method.bindingOrigin ?? method.origin,
			constraints: matches[0]!.constraints ?? null,
			packages: packages.map(p => ({ identity: p.identity, version: typeof p.frontmatter.version === 'string' ? p.frontmatter.version : null })),
		}
	})
	const results = saved.portable.results.map(r => {
		require(!seen.has(r.id), 'duplicate_result'); seen.add(r.id)
		const h = handoffs.find(h => h.id === r.handoffId)
		require(h && h.address === r.address && saved.portable.handoffs.find(v => v.id === h.id)!.node.output === r.output && saved.portable.results.filter(v => v.handoffId === h.id).length === 1, 'result_link_mismatch')
		return { id: r.id, handoffId: r.handoffId, address: r.address }
	})
	const exchanges = Object.fromEntries(Object.entries(saved.portable.exchanges ?? {}).map(([key, e]) => {
		require(key === e.handoffId && handoffs.some(h => h.id === key), 'exchange_link_mismatch')
		if (results.some(r => r.handoffId === key)) require(e.status === 'ready', 'result_before_confirmation')
		return [key, e.status]
	}))
	return decode(viewSchema, { itemId: saved.itemId, revision: saved.revision, status: saved.status,
		selectionIdentity: saved.portable.selection.identity, handoffs, results, exchanges })
}

/** One trusted local writer per file. Reopen the same file after reconnect; never an execution ledger. */
export function openHostObserver(options: { file: string; selectedTask: string; root: string; store: string; now?: () => number }) {
	const scope = decode(scopeSchema, { selectedTask: options.selectedTask, root: options.root, store: options.store })
	require([options.file, scope.root, scope.store].every(isAbsolute), 'absolute_paths_required')
	const now = options.now ?? (() => Math.floor(performance.timeOrigin + performance.now()))
	let fd: number
	try {
		assertTelemetryStoreSeparation(scope.store, options.file)
		fd = openSync(options.file, constants.O_CREAT | constants.O_APPEND | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600)
		const stat = fstatSync(fd)
		if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) !== 0) { closeSync(fd); throw fail('private_regular_file_required') }
	} catch { throw fail('private_file_unavailable') }
	let events: Event[] = [], closed = false, busy = false, bytesWritten = fstatSync(fd).size
	const assertPrivateFile = () => {
		require(!closed, 'observer_closed')
		try {
			const actual = fstatSync(fd), path = lstatSync(options.file)
			require(path.isFile() && path.dev === actual.dev && path.ino === actual.ino && actual.nlink === 1 && (actual.mode & 0o077) === 0 && actual.size === bytesWritten, 'private_file_changed')
			assertTelemetryStoreSeparation(scope.store, options.file, fd)
		} catch { throw fail('private_file_changed') }
	}
	const clock = () => {
		const at = decode(time, now())
		require(at >= (events.at(-1)?.at ?? 0), 'clock_went_backwards')
		return at
	}
	const append = (event: Event) => {
		assertPrivateFile()
		try {
			const bytes = Buffer.from(JSON.stringify(event) + '\n')
			require(writeSync(fd, bytes) === bytes.length, 'partial_private_write'); fsyncSync(fd)
			bytesWritten += bytes.length
			events.push(event)
		} catch { throw fail('private_write_failed') }
	}
	try {
		const body = readFileSync(fd, 'utf8')
		require(body === '' || body.endsWith('\n'), 'truncated_private_record')
		events = body.split('\n').filter(Boolean).map(line => decode(eventSchema, JSON.parse(line)))
		if (!events.length) append({ kind: 'scope', version: 1, at: clock(), scope })
		else require(events[0]!.kind === 'scope' && digest(events[0]!.scope) === digest(scope) && events.slice(1).every(e => e.kind !== 'scope'), 'scope_changed')
	} catch { closeSync(fd); throw fail('invalid_private_record') }
	const starts = () => events.filter((e): e is Start => e.kind === 'start')
	const finishes = () => events.filter((e): e is z.infer<typeof finishSchema> => e.kind === 'finish')
	const views = () => finishes().flatMap(e => e.outcome === 'ok' && e.view ? [e.view] : [])
	const attemptLinks = () => events.filter((e): e is z.infer<typeof attemptSchema> => e.kind === 'attempt')
	const unique = <T>(values: T[], key: (value: T) => string) => [...new Map(values.map(v => [key(v), v])).values()]
	function current(itemId: number): View {
		assertPrivateFile()
		// A known historical receipt must not replace a newer inspection/current observation.
		const view = finishes().filter(f => {
			const start = starts().find(s => s.id === f.id)!
			return !start.requestId || !starts().slice(0, starts().indexOf(start)).some(s => s.requestId === start.requestId && finishes().some(p => p.id === s.id && p.outcome === 'ok'))
		}).findLast(f => f.outcome === 'ok' && f.view?.itemId === itemId)?.view
		require(view, 'inspect_work_first')
		return structuredClone(view)
	}
	// Shape-valid local records can still have broken links. Refuse them before joining/counting.
	try {
		const seen = new Map<string, Event>(), requests = new Map<string, Start>(), completed = new Set<string>()
		let previousAt = 0
		for (const e of events) {
			require(e.at >= previousAt, 'record_clock_order'); previousAt = e.at
			if (e.kind === 'start' || e.kind === 'interval-start' || e.kind === 'attempt') {
				require(!seen.has(e.id), 'duplicate_observation'); seen.set(e.id, e)
			}
			if (e.kind === 'start' && e.requestId) {
				const previous = requests.get(e.requestId)
				require(!previous || previous.inputHash === e.inputHash && previous.tool === e.tool, 'saved_request_conflict')
				requests.set(e.requestId, e)
			}
			if (e.kind === 'finish' || e.kind === 'interval-end') {
				const start = seen.get(e.id)
				require(start?.kind === (e.kind === 'finish' ? 'start' : 'interval-start') && !completed.has(e.id), 'orphan_observation')
				completed.add(e.id)
				if (e.kind === 'finish') require(e.outcome === 'ok' ? e.view && e.responseHash : e.view === null && e.responseHash === null, 'invalid_saved_outcome')
			}
			if (e.kind === 'attempt') {
				const result = events.slice(0, events.indexOf(e)).some(f => f.kind === 'finish' && f.outcome === 'ok' && f.view?.itemId === e.itemId && f.view.results.some(r => r.id === e.resultId && r.handoffId === e.handoffId))
				require(result && (!e.retryOf || e.retryOf !== e.id && seen.get(e.retryOf)?.kind === 'attempt'), 'saved_attempt_link_mismatch')
			}
		}
	} catch { closeSync(fd); throw fail('invalid_private_links') }
	function beginInterval(mode: 'active' | 'wait') {
		const entry = { kind: 'interval-start' as const, id: randomUUID(), at: clock(), mode: decode(z.enum(['active', 'wait']), mode) }
		append(entry)
		return entry.id
	}
	function endInterval(id: string) {
		require(events.some(e => e.kind === 'interval-start' && e.id === id) && !events.some(e => e.kind === 'interval-end' && e.id === id), 'unknown_or_closed_interval')
		append({ kind: 'interval-end', id, at: clock() })
	}
	return {
		/** Returns validated normalized pointers, never a guessed top-level handoff array. */
		current,
		/** Explicit host boundaries can span a reconnect; no inferred end for interrupted spans. */
		beginInterval, endInterval,
		async call(name: Tool, input: unknown, send: (name: Tool, input: Record<string, unknown>) => Promise<unknown>) {
			require(!busy && !closed, 'serial_calls_required')
			const nameChecked = decode(tool, name)
			const args = decode(schemas[nameChecked], input) as Record<string, unknown>
			const requestId = typeof args.requestId === 'string' ? args.requestId : null
			const prior = requestId ? starts().find(e => e.requestId === requestId) : undefined
			const inputHash = digest(args)
			if (prior) require(prior.tool === name && prior.inputHash === inputHash, 'request_identity_conflict')
			const start: Start = { kind: 'start', id: randomUUID(), at: clock(), tool: nameChecked, requestId, inputHash,
				itemId: typeof args.itemId === 'number' ? args.itemId : null, handoffId: typeof args.handoffId === 'string' ? args.handoffId : null }
			append(start); busy = true
			let outcome: z.infer<typeof finishSchema>['outcome'] = 'transport-unknown'
			try {
				const wire = decode(z.object({ isError: z.boolean().optional(), structuredContent: z.unknown().optional(), content: z.array(z.unknown()).optional() }).passthrough(), await send(nameChecked, args))
				if (wire.isError) { outcome = 'tool-error'; throw fail('tool_error') }
				outcome = 'invalid-response'
				const textContent = wire.content?.find((c): c is { type: 'text'; text: string } => !!c && typeof c === 'object' && 'type' in c && c.type === 'text' && 'text' in c && typeof c.text === 'string')
				const value: unknown = wire.structuredContent ?? (textContent ? JSON.parse(textContent.text) : null)
				if (wire.structuredContent !== undefined && textContent) require(digest(value) === digest(JSON.parse(textContent.text)), 'wire_disagreement')
				const view = project(value, scope.root)
				if (start.itemId !== null) require(view.itemId === start.itemId, 'work_link_mismatch')
				const pointers = decode(z.object({ handoff: z.object({ id: text }).optional(), recorded: z.object({ id: text }).optional(), exchange: z.object({ handoffId: text, status: text }).optional() }).passthrough(), value)
				if (name === 'prepare_work') require(pointers.handoff && view.handoffs.at(-1)?.id === pointers.handoff.id && !view.results.some(r => r.handoffId === pointers.handoff!.id), 'preparation_pointer_missing')
				if (name === 'exchange_work' || name === 'record_work') require(view.handoffs.some(h => h.id === start.handoffId), 'request_handoff_mismatch')
				if (name === 'exchange_work') require(pointers.exchange?.handoffId === start.handoffId && view.exchanges[start.handoffId!] === pointers.exchange!.status, 'exchange_pointer_mismatch')
				if (name === 'record_work') require(pointers.recorded && view.results.some(r => r.id === pointers.recorded!.id && r.handoffId === start.handoffId), 'record_pointer_missing')
				for (const old of views()) {
					for (const h of view.handoffs) if (old.handoffs.some(p => p.id === h.id)) require(old.itemId === view.itemId && old.handoffs.some(p => p.id === h.id && digest(p) === digest(h)), 'historical_handoff_changed')
					for (const r of view.results) if (old.results.some(p => p.id === r.id)) require(old.itemId === view.itemId && old.results.some(p => p.id === r.id && digest(p) === digest(r)), 'historical_result_changed')
				}
				const responseHash = digest(value)
				const previous = requestId ? finishes().find(e => e.outcome === 'ok' && starts().some(s => s.id === e.id && s.requestId === requestId)) : undefined
				if (previous) require(previous.responseHash === responseHash, 'replayed_response_changed')
				append({ kind: 'finish', id: start.id, at: clock(), outcome: 'ok', responseHash, view })
				return { disposition: previous ? 'replayed' as const : prior ? 'recovered' as const : requestId ? 'first-observed' as const : 'read' as const,
					serverDisposition: 'unavailable' as const, view, value }
			} catch {
				append({ kind: 'finish', id: start.id, at: clock(), outcome, responseHash: null, view: null })
				throw fail(outcome)
			} finally { busy = false }
		},
		linkAttempt(input: Omit<z.infer<typeof attemptSchema>, 'kind' | 'at'>) {
			const link = decode(attemptSchema, { ...input, kind: 'attempt', at: clock() })
			const view = current(link.itemId)
			require(view.handoffs.some(h => h.id === link.handoffId) && view.results.some(r => r.id === link.resultId && r.handoffId === link.handoffId), 'attempt_result_link_mismatch')
			const prior = attemptLinks().find(a => a.id === link.id)
			if (prior) { require(digest({ ...prior, at: 0 }) === digest({ ...link, at: 0 }), 'attempt_identity_conflict'); return }
			if (link.retryOf) require(link.retryOf !== link.id && attemptLinks().some(a => a.id === link.retryOf), 'unknown_retry')
			append(link)
		},
		/** Closed explicit intervals only; interruption leaves uncovered time unknown. */
		async interval<T>(mode: 'active' | 'wait', run: () => Promise<T>): Promise<T> {
			const id = beginInterval(mode)
			try { return await run() } finally { endInterval(id) }
		},
		/** Allowlisted aggregates only: safe to print, with no raw IDs, text, paths or hash labels. */
		summary() {
			assertPrivateFile()
			const end = clock(), start = events[0]!.at
			const allStarts = starts(), allFinishes = finishes(), allViews = views()
			const results = unique(allViews.flatMap(v => v.results.map(r => ({ ...r, itemId: v.itemId }))), r => `${r.itemId}:${r.id}`)
			const handoffs = unique(allViews.flatMap(v => v.handoffs.map(h => ({ ...h, itemId: v.itemId }))), h => `${h.itemId}:${h.id}`)
			const intervals: { start: number; end: number; mode: 'active' | 'wait' }[] = []
			for (const e of allStarts) {
				const finish = allFinishes.find(f => f.id === e.id)
				if (finish) intervals.push({ start: e.at, end: finish.at, mode: 'active' })
			}
			for (const e of events) if (e.kind === 'interval-start') {
				const finish = events.find(f => f.kind === 'interval-end' && f.id === e.id)
				if (finish) intervals.push({ start: e.at, end: finish.at, mode: e.mode })
			}
			const points = [...new Set([start, end, ...intervals.flatMap(i => [i.start, i.end])])].sort((a, b) => a - b)
			const milliseconds = { active: 0, wait: 0, unknown: 0 }
			for (let i = 1; i < points.length; i++) {
				const a = points[i - 1]!, b = points[i]!
				const covering = intervals.filter(v => v.start <= a && v.end >= b)
				milliseconds[covering.some(v => v.mode === 'active') ? 'active' : covering.length ? 'wait' : 'unknown'] += b - a
			}
			const mutations = unique(allStarts.filter(s => s.requestId !== null), s => s.requestId!)
			const latest = unique(allStarts, s => JSON.stringify(s.requestId === null ? ['read', s.itemId] : ['mutation', s.requestId]))
			const unresolved = latest.filter(s => s.requestId && !allFinishes.some(f => f.id === s.id && f.outcome === 'ok')).length
			const unresolvedReads = latest.filter(s => !s.requestId && !allFinishes.some(f => f.id === s.id && f.outcome === 'ok')).length
			const links = attemptLinks()
			const unlinked = results.filter(r => !links.some(a => a.itemId === r.itemId && a.resultId === r.id)).length
			const pending = handoffs.filter(h => !results.some(r => r.itemId === h.itemId && r.handoffId === h.id)).length
			return { version: 1, coherent: results.length > 0 && unresolved === 0 && unresolvedReads === 0 && unlinked === 0 && pending === 0,
				counts: { selectedTasks: 1, engagements: new Set(allViews.map(v => v.itemId)).size, handoffs: handoffs.length, results: results.length,
					externalAttempts: links.length, logicalMutations: mutations.length,
					replayedReceipts: allStarts.filter(s => s.requestId && allStarts.some(p => p.requestId === s.requestId && p.id !== s.id && allStarts.indexOf(p) < allStarts.indexOf(s) && allFinishes.some(f => f.id === p.id && f.outcome === 'ok')) && allFinishes.some(f => f.id === s.id && f.outcome === 'ok')).length,
					unresolvedMutations: unresolved, unresolvedReads, pendingHandoffs: pending, unlinkedResults: unlinked, errors: allFinishes.filter(f => f.outcome !== 'ok').length },
				timing: { elapsed: end - start, milliseconds, basis: 'host-observed wall intervals; active wins overlap; unobserved time is unknown' },
				boundaries: { taskPromotion: 'externally-linked-only', evidenceContent: 'external-reference-only', serverReplayFlag: 'unavailable', independentAcceptance: 'external', nativeActivation: 'unverified', modelTime: 'unknown', tokens: 'unknown', cost: 'unknown' },
			}
		},
		close() { if (!closed) { closed = true; closeSync(fd) } },
	}
}
