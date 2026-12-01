import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { openHostObserver } from '../examples/host-observer/observer.ts'
import { MadeWellError, errorJson } from '../src/errors.ts'
import { actor, array, decoded, handle, handoff, object, productFixture, reporter, text, type ProductFixture, type Value } from './tooling/product-mcp-smoke.ts'

// Synthetic/public inputs only. A real SDK fixture supplies the wire shape; all
// counts and clock expectations below are independent of the observer's journal.
const backup = join(import.meta.dirname, '../.amp/in/orb-backup/host-observer-verification')
const secret = 'SYNTHETIC-PRIVATE-雪-23871'
const sha = 'a'.repeat(64)
let fixture: ProductFixture
let captured: Value, prepared: Value, recorded: Value
let captureInput: Value, prepareInput: Value, recordInput: Value

function portableSuccess(response: unknown) {
	assert.notEqual(object(response).isError, true)
	const value = decoded(response)
	assert.deepEqual(object(response).structuredContent, value)
	assert.equal(value.executionAuthorized, false)
	assert.equal(value.independentlyVerified, false)
	return value
}
before(async () => {
	mkdirSync(backup, { recursive: true })
	fixture = await productFixture()
	await fixture.connect({ file: true })
	captureInput = { requestId: 'observer-capture', actor, source: secret, component: '/delivery' }
	captured = portableSuccess(await fixture.call('capture_work', captureInput))
	prepareInput = { requestId: 'observer-prepare', ...handle(captured), actor, context: secret }
	prepared = portableSuccess(await fixture.call('prepare_work', prepareInput))
	recordInput = { requestId: 'observer-record', ...handle(prepared), actor: reporter, handoffId: text(handoff(prepared).id),
		result: { artifact: secret, sources: ['synthetic source'], decisions: [], unknowns: ['business success is not observed'], performedEffort: 'light' } }
	recorded = portableSuccess(await fixture.call('record_work', recordInput))
})
after(async () => { if (fixture) await fixture.close() })

function harness() {
	const directory = mkdtempSync(join(backup, 'case-'))
	const options = { file: join(directory, `${secret}.jsonl`), selectedTask: secret, root: fixture.project, store: fixture.storePath, now: () => at }
	let at = 0
	let observer = openHostObserver(options)
	return { get observer() { return observer }, options, directory,
		at(value: number) { at = value },
		reopen() { observer.close(); observer = openHostObserver(options); return observer },
		close() { observer.close(); rmSync(directory, { recursive: true, force: true }) },
	}
}
type Observer = ReturnType<typeof openHostObserver>
const wire = (value: unknown) => ({ structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] })
const inspect = (observer: Observer, value: Value = recorded) => observer.call('inspect_work', { itemId: value.itemId }, async () => wire(value))
const portable = (value: Value) => object(value.portable)
const firstHandoff = (value: Value) => object(array(portable(value).handoffs)[0])
const firstResult = (value: Value) => object(array(portable(value).results)[0])
function attempt(value: Value = recorded) {
	return { id: `${secret}-attempt`, itemId: handle(value).itemId, handoffId: text(firstHandoff(value).id), resultId: text(firstResult(value).id),
		retryOf: null, evidence: [{ ref: `${secret}-evidence`, sha256: sha }] }
}
function privateFailure(error: unknown): boolean {
	assert.ok(error instanceof MadeWellError, 'failures are structured, not raw SDK/fs/parser errors')
	assert.equal(error.code, 'portable_invalid')
	assert.ok(error.next.length > 0)
	const publicError = `${error.message}\n${error.stack}\n${JSON.stringify(errorJson(error))}`
	for (const forbidden of [secret, fixture.project, fixture.storePath]) assert.ok(!publicError.includes(forbidden), 'public errors do not disclose private values')
	return true
}
function exchange(value: Value, status: string, key = text(firstHandoff(value).id)) {
	portable(value).exchanges = { [key]: { version: 1, handoffId: key, recipient: reporter, originator: actor, answeredTurns: status === 'held' ? 3 : 0,
		status, questions: [], pendingQuestionIds: [], messages: [] } }
}

test('host observer and product schemas import quietly from a stdin ESM host', () => {
	const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
		cwd: join(import.meta.dirname, '..'), encoding: 'utf8', timeout: 15000,
		input: `import { PortableSnapshotOutput } from './src/mcp.ts';
import { openHostObserver } from './examples/host-observer/observer.ts';
if (typeof PortableSnapshotOutput.safeParse !== 'function' || typeof openHostObserver !== 'function') process.exitCode = 2;
`,
	})
	assert.equal(result.error, undefined)
	assert.equal(result.status, 0)
	assert.equal(result.signal, null)
	assert.equal(result.stdout, '')
	assert.equal(result.stderr, '', 'an imported adapter must not run its CLI or emit an ENOENT diagnostic')
})

test('host observer: normalized nested links, attributed external attempts, replay and reopen count each outcome once', async () => {
	const h = harness()
	try {
		assert.equal((await h.observer.call('capture_work', captureInput, async () => wire(captured))).disposition, 'first-observed')
		await h.observer.call('prepare_work', prepareInput, async () => wire(prepared))
		const result = await h.observer.call('record_work', recordInput, async () => wire(recorded))
		assert.equal(result.serverDisposition, 'unavailable')
		const node = object(firstHandoff(recorded).node), method = object(node.method), pkg = object(method.package)
		const recipe = object(firstHandoff(recorded).recipe)
		assert.deepEqual(h.observer.current(handle(recorded).itemId).handoffs[0], {
			id: firstHandoff(recorded).id, address: node.address, identity: node.identity, methodIdentity: method.identity,
			sourceIdentity: recipe.sourceIdentity, recipeDigest: recipe.digest, effectiveEffort: 'light', bindingOrigin: method.bindingOrigin,
			constraints: node.constraints, packages: [pkg, ...array(method.companions ?? [])].map(p => ({ identity: object(p).identity,
				version: typeof object(object(p).frontmatter).version === 'string' ? object(object(p).frontmatter).version : null })),
		})
		assert.deepEqual(result.view.results, [{ id: firstResult(recorded).id, handoffId: firstHandoff(recorded).id, address: node.address }])
		assert.equal(h.observer.summary().coherent, false, 'unlinked reported result is not a coherent external evidence chain')
		const link = attempt()
		h.observer.linkAttempt(link)
		h.observer.linkAttempt(structuredClone(link))
		h.observer.linkAttempt({ ...link, id: 'external-retry', retryOf: link.id })
		const detached = h.observer.current(handle(recorded).itemId)
		detached.handoffs.length = 0
		assert.equal(h.observer.current(handle(recorded).itemId).handoffs.length, 1, 'callers cannot mutate persisted pointers')
		h.reopen()
		assert.equal((await h.observer.call('record_work', recordInput, async () => wire(recorded))).disposition, 'replayed')
		await inspect(h.observer)
		const summary = h.observer.summary()
		assert.deepEqual(summary.counts, { selectedTasks: 1, engagements: 1, handoffs: 1, results: 1, externalAttempts: 2,
			logicalMutations: 3, replayedReceipts: 1, unresolvedMutations: 0, unresolvedReads: 0, pendingHandoffs: 0, unlinkedResults: 0, errors: 0 })
		assert.equal(summary.coherent, true)
		assert.deepEqual(summary.boundaries, { taskPromotion: 'externally-linked-only', evidenceContent: 'external-reference-only',
			serverReplayFlag: 'unavailable', independentAcceptance: 'external', nativeActivation: 'unverified',
			modelTime: 'unknown', tokens: 'unknown', cost: 'unknown' })
		assert.equal(result.view.status, 'open', 'valid receipt and linked evidence are not business completion')
		const publicSummary = JSON.stringify(summary)
		for (const forbidden of [secret, fixture.project, fixture.storePath, text(firstHandoff(recorded).id), sha]) assert.ok(!publicSummary.includes(forbidden))
	} finally { h.close() }
})

const invalidSnapshots: [string, (value: Value) => void][] = [
	['wrong root', value => { value.root = '/synthetic-other-root' }],
	['wrong portable root', value => { portable(value).root = '/synthetic-other-root' }],
	['incomplete selection', value => { object(portable(value).selection).complete = false }],
	['unknown item status', value => { value.status = 'running' }],
	['unselected occurrence', value => { object(firstHandoff(value).node).address = '/not-selected' }],
	['changed occurrence identity', value => { object(firstHandoff(value).node).identity = sha }],
	['changed pinned node', value => { object(firstHandoff(value).node).output = 'other-contract' }],
	['duplicate preparation', value => { array(portable(value).handoffs).push(firstHandoff(value)) }],
	['package mismatch', value => { firstHandoff(value).packages = {} }],
	['recipe occurrence mismatch', value => { object(firstHandoff(value).recipe).occurrence = '/wrong' }],
	['recipe method mismatch', value => { object(firstHandoff(value).recipe).methodIdentity = sha }],
	['recipe effort mismatch', value => { object(firstHandoff(value).recipe).effective = 'deep' }],
	['orphan result', value => { firstResult(value).handoffId = 'missing' }],
	['wrong result address', value => { firstResult(value).address = '/wrong' }],
	['wrong result contract', value => { firstResult(value).output = 'other-contract' }],
	['duplicate result', value => { array(portable(value).results).push(firstResult(value)) }],
	['two results for one handoff', value => { array(portable(value).results).push({ ...firstResult(value), id: 'second-result' }) }],
	['orphan exchange', value => { exchange(value, 'ready', 'missing') }],
	['mismatched exchange key', value => { exchange(value, 'ready'); object(object(portable(value).exchanges)[text(firstHandoff(value).id)]).handoffId = 'other' }],
	...['waiting-answer', 'waiting-confirmation', 'held'].map(status => [`result before ${status} resolved`, (value: Value) => exchange(value, status)] as [string, (value: Value) => void]),
]
for (const [label, change] of invalidSnapshots) test(`host observer refuses ${label} without publishing private data`, async () => {
	const h = harness()
	try {
		const invalid = structuredClone(recorded); change(invalid)
		await assert.rejects(inspect(h.observer, invalid), privateFailure)
		assert.equal(h.observer.summary().counts.results, 0)
		assert.equal(h.observer.summary().counts.errors, 1)
		assert.throws(() => h.observer.current(handle(recorded).itemId), privateFailure)
	} finally { h.close() }
})

test('host observer preserves explicit work and exchange statuses rather than treating them as acceptance', async () => {
	const h = harness()
	try {
		for (const status of ['open', 'candidate', 'completed', 'dropped']) {
			const value = structuredClone(recorded); value.status = status; exchange(value, 'ready')
			assert.equal((await inspect(h.observer, value)).view.status, status)
		}
		for (const status of ['ready', 'waiting-answer', 'waiting-confirmation', 'held']) {
			const value = structuredClone(prepared); exchange(value, status)
			assert.equal((await inspect(h.observer, value)).view.exchanges[text(firstHandoff(value).id)], status)
		}
		assert.equal(h.observer.summary().counts.results, 1)
		assert.equal(h.observer.summary().counts.unlinkedResults, 1)
	} finally { h.close() }
})

test('host observer validates request work/preparation/result pointers and both wire representations', async () => {
	const h = harness()
	try {
		await assert.rejects(h.observer.call('inspect_work', { itemId: handle(recorded).itemId + 999 }, async () => wire(recorded)), privateFailure)
		const wrongPrepare = structuredClone(prepared); wrongPrepare.handoff = { id: 'absent' }
		await assert.rejects(h.observer.call('prepare_work', prepareInput, async () => wire(wrongPrepare)), privateFailure)
		const wrongRecord = structuredClone(recorded); wrongRecord.recorded = { id: 'absent' }
		await assert.rejects(h.observer.call('record_work', recordInput, async () => wire(wrongRecord)), privateFailure)
		await assert.rejects(h.observer.call('record_work', { ...recordInput, requestId: 'wrong-handoff', handoffId: 'absent' }, async () => wire(recorded)), privateFailure)
		await assert.rejects(h.observer.call('exchange_work', { ...prepareInput, requestId: 'wrong-exchange', handoffId: 'absent', action: { kind: 'confirm', understanding: secret } }, async () => wire(prepared)), privateFailure)
		await assert.rejects(h.observer.call('inspect_work', { itemId: recorded.itemId }, async () => ({ structuredContent: recorded, content: [{ type: 'text', text: JSON.stringify(prepared) }] })), privateFailure)
		await assert.rejects(h.observer.call('inspect_work', { itemId: recorded.itemId }, async () => ({ content: [{ type: 'text', text: secret }] })), privateFailure)
		const read = await h.observer.call('inspect_work', { itemId: recorded.itemId }, async () => ({ content: [{ type: 'text', text: JSON.stringify(recorded) }] }))
		assert.equal(read.disposition, 'read', 'text-only MCP receipts are supported')
	} finally { h.close() }
})

test('host observer rejects changed request bodies before sending and changed successful receipts after reopen', async () => {
	const h = harness()
	try {
		await h.observer.call('capture_work', captureInput, async () => wire(captured))
		h.reopen()
		let sent = false
		await assert.rejects(h.observer.call('capture_work', { ...captureInput, source: `${secret}-changed` }, async () => { sent = true; return wire(captured) }), privateFailure)
		assert.equal(sent, false)
		const changed = { ...captured, source: `${secret}-changed` }
		await assert.rejects(h.observer.call('capture_work', captureInput, async () => wire(changed)), privateFailure)
		assert.equal((await h.observer.call('capture_work', Object.fromEntries(Object.entries(captureInput).reverse()), async () => wire(captured))).disposition, 'replayed', 'object-key ordering is not changed intent')
		assert.equal(h.observer.summary().counts.logicalMutations, 1)
		assert.equal(h.observer.summary().counts.engagements, 1)
	} finally { h.close() }
})

test('host observer uncertain recovery is not replay evidence until a matching successful receipt was observed', async () => {
	const h = harness()
	try {
		h.at(3)
		await assert.rejects(h.observer.call('capture_work', captureInput, async () => { h.at(8); throw new Error(secret) }), privateFailure)
		assert.equal(h.observer.summary().counts.unresolvedMutations, 1)
		assert.equal(h.observer.summary().coherent, false)
		h.at(19); h.reopen()
		const recovered = await h.observer.call('capture_work', captureInput, async () => { h.at(26); return wire(captured) })
		assert.equal(recovered.disposition, 'recovered')
		assert.equal(recovered.serverDisposition, 'unavailable')
		assert.deepEqual(h.observer.summary().timing.milliseconds, { active: 12, wait: 0, unknown: 14 })
		assert.equal(h.observer.summary().counts.unresolvedMutations, 0)
		assert.equal(h.observer.summary().counts.replayedReceipts, 0)
		h.reopen()
		assert.equal((await h.observer.call('capture_work', captureInput, async () => wire(captured))).disposition, 'replayed')
		assert.equal(h.observer.summary().counts.replayedReceipts, 1)
	} finally { h.close() }
})

test('host observer recovered successful responses supply current normalized pointers after reopen', async () => {
	const h = harness()
	try {
		await assert.rejects(h.observer.call('capture_work', captureInput, async () => { throw new Error(secret) }), privateFailure)
		h.reopen()
		await h.observer.call('capture_work', captureInput, async () => wire(captured))
		assert.equal(h.observer.current(handle(captured).itemId).revision, captured.revision)
		h.reopen()
		assert.equal(h.observer.current(handle(captured).itemId).revision, captured.revision)
	} finally { h.close() }
})

test('host observer recovered receipts remain immutable even when the first attempt was uncertain', async () => {
	const h = harness()
	try {
		await assert.rejects(h.observer.call('capture_work', captureInput, async () => { throw new Error(secret) }), privateFailure)
		await h.observer.call('capture_work', captureInput, async () => wire(captured))
		h.reopen()
		await assert.rejects(h.observer.call('capture_work', captureInput, async () => wire({ ...captured, source: 'changed receipt' })), privateFailure)
	} finally { h.close() }
})

test('host observer receipt replay cannot roll back a newer observation or hide a pending extension', async () => {
	const h = harness()
	try {
		await h.observer.call('prepare_work', prepareInput, async () => wire(prepared))
		assert.equal(h.observer.summary().counts.pendingHandoffs, 1)
		assert.equal(h.observer.summary().coherent, false)
		await h.observer.call('record_work', recordInput, async () => wire(recorded))
		h.observer.linkAttempt(attempt())
		h.reopen()
		await h.observer.call('prepare_work', prepareInput, async () => wire(prepared))
		assert.equal(h.observer.current(handle(recorded).itemId).revision, recorded.revision)
		assert.equal(h.observer.summary().counts.pendingHandoffs, 0)
		assert.equal(h.observer.summary().coherent, true)
		// A second explicitly observed engagement is external continuity, not
		// inferred task promotion. It has distinct work/preparation/result IDs.
		const extension = structuredClone(recorded)
		extension.itemId = handle(recorded).itemId + 101
		firstHandoff(extension).id = 'extension-handoff'
		firstResult(extension).id = 'extension-result'
		firstResult(extension).handoffId = 'extension-handoff'
		await inspect(h.observer, extension)
		assert.equal(h.observer.summary().counts.engagements, 2)
		assert.equal(h.observer.summary().counts.results, 2)
		assert.equal(h.observer.summary().counts.unlinkedResults, 1)
		assert.equal(h.observer.summary().coherent, false)
		h.observer.linkAttempt({ ...attempt(extension), id: 'extension-attempt' })
		assert.equal(h.observer.summary().coherent, true)
		assert.equal(h.observer.summary().boundaries.taskPromotion, 'externally-linked-only')
	} finally { h.close() }
})

test('host observer tool errors stay unresolved and external attempts require exact, stable evidence links', async () => {
	const h = harness()
	try {
		await assert.rejects(h.observer.call('capture_work', captureInput, async () => ({ isError: true, content: [{ type: 'text', text: secret }] })), privateFailure)
		assert.equal(h.observer.summary().counts.unresolvedMutations, 1)
		await inspect(h.observer)
		const link = attempt()
		for (const invalid of [{ ...link, itemId: 999999 }, { ...link, handoffId: 'missing' }, { ...link, resultId: 'missing' },
			{ ...link, evidence: [] }, { ...link, evidence: [{ ref: secret, sha256: 'not-a-hash' }] }, { ...link, retryOf: 'missing' }, { ...link, retryOf: link.id }]) {
			assert.throws(() => h.observer.linkAttempt(invalid), privateFailure)
		}
		h.observer.linkAttempt(link)
		assert.throws(() => h.observer.linkAttempt({ ...link, evidence: [{ ref: 'changed', sha256: sha }] }), privateFailure)
		assert.equal(h.observer.summary().counts.externalAttempts, 1)
	} finally { h.close() }
})

test('host observer timing uses asymmetric closed intervals, active-over-wait union and honest unknown gaps', async () => {
	const h = harness()
	try {
		h.at(5)
		await h.observer.interval('wait', async () => {
			h.at(12)
			await h.observer.interval('active', async () => {
				h.at(14)
				await h.observer.interval('active', async () => { h.at(20) })
				h.at(25)
			})
			h.at(36)
		})
		h.at(41)
		await inspect(h.observer)
		h.at(43)
		await assert.rejects(h.observer.interval('active', async () => { h.at(47); throw new Error('synthetic interruption with a closed interval') }))
		h.at(54)
		// [12,25) + [43,47) active; [5,12) + [25,36) wait;
		// [0,5) + [36,43) + [47,54) unknown. Nested active is not added twice.
		assert.deepEqual(h.observer.summary().timing, { elapsed: 54, milliseconds: { active: 17, wait: 18, unknown: 19 },
			basis: 'host-observed wall intervals; active wins overlap; unobserved time is unknown' })
	} finally { h.close() }
})

test('host observer interrupted open intervals and calls do not fabricate active or waiting time after reconnect', async () => {
	const h = harness()
	try {
		h.at(4)
		void h.observer.interval('wait', async () => new Promise<never>(() => {}))
		h.at(9)
		void h.observer.call('capture_work', captureInput, async () => new Promise<never>(() => {}))
		h.at(17); h.reopen()
		assert.deepEqual(h.observer.summary().timing.milliseconds, { active: 0, wait: 0, unknown: 17 })
		assert.equal(h.observer.summary().counts.unresolvedMutations, 1)
		h.at(22)
		assert.equal((await h.observer.call('capture_work', captureInput, async () => { h.at(28); return wire(captured) })).disposition, 'recovered')
		h.at(35)
		assert.deepEqual(h.observer.summary().timing.milliseconds, { active: 6, wait: 0, unknown: 29 })
	} finally { h.close() }
})

test('host observer explicit wait closes across reconnect exactly once and rejects unknown interval IDs', () => {
	const h = harness()
	try {
		h.at(4)
		const wait = h.observer.beginInterval('wait')
		h.at(13); h.reopen()
		assert.deepEqual(h.observer.summary().timing.milliseconds, { active: 0, wait: 0, unknown: 13 }, 'an explicit but unclosed wait is still unknown')
		h.at(19)
		const active = h.observer.beginInterval('active')
		h.at(26); h.observer.endInterval(active)
		h.at(37); h.observer.endInterval(wait)
		h.at(45)
		// Explicitly closed wait [4,37) spans reconnect; active [19,26)
		// takes precedence. Unknown is [0,4) + [37,45), not the reconnect.
		assert.deepEqual(h.observer.summary().timing.milliseconds, { active: 7, wait: 26, unknown: 12 })
		h.reopen()
		const before = h.observer.summary()
		assert.throws(() => h.observer.endInterval(wait), privateFailure)
		assert.throws(() => h.observer.endInterval(active), privateFailure)
		assert.throws(() => h.observer.endInterval(`${secret}-unknown-interval`), privateFailure)
		assert.deepEqual(h.observer.summary(), before, 'refused closes cannot create or double-count time')
	} finally { h.close() }
})

test('host observer active outer intervals dominate inner waits and failed reads stay visible until refreshed', async () => {
	const h = harness()
	try {
		h.at(2)
		await h.observer.interval('active', async () => {
			h.at(7)
			await h.observer.interval('wait', async () => {
				h.at(11)
				await h.observer.call('inspect_work', { itemId: recorded.itemId }, async () => { h.at(18); return wire(recorded) })
				h.at(23)
			})
			h.at(31)
		})
		h.at(37)
		assert.deepEqual(h.observer.summary().timing.milliseconds, { active: 29, wait: 0, unknown: 8 })
		h.observer.linkAttempt(attempt())
		assert.equal(h.observer.summary().coherent, true)
		await assert.rejects(h.observer.call('inspect_work', { itemId: recorded.itemId }, async () => { throw new Error(secret) }), privateFailure)
		assert.equal(h.observer.summary().counts.unresolvedReads, 1)
		assert.equal(h.observer.summary().coherent, false)
		await inspect(h.observer)
		assert.equal(h.observer.summary().counts.unresolvedReads, 0)
		assert.equal(h.observer.summary().coherent, true)
	} finally { h.close() }
})

test('host observer does not log private failures and refuses file exposure during an open session', async t => {
	const h = harness(), output: unknown[][] = []
	for (const method of ['log', 'error', 'warn', 'info', 'debug'] as const) t.mock.method(console, method, (...args: unknown[]) => { output.push(args) })
	try {
		await assert.rejects(h.observer.call('capture_work', captureInput, async () => { throw new Error(secret) }), privateFailure)
		chmodSync(h.options.file, 0o640)
		let sent = false
		await assert.rejects(h.observer.call('capture_work', captureInput, async () => { sent = true; return wire(captured) }), privateFailure)
		assert.equal(sent, false, 'unsafe local evidence is refused before contacting the server')
		assert.throws(() => h.observer.summary(), privateFailure)
		assert.deepEqual(output, [], 'the helper does not log raw transport exceptions or private data')
	} finally { h.close() }
})

test('host observer read bookkeeping cannot mask an unresolved request with a read-like request ID', async () => {
	const h = harness()
	try {
		await assert.rejects(h.observer.call('capture_work', { ...captureInput, requestId: `read:${recorded.itemId}` }, async () => { throw new Error(secret) }), privateFailure)
		await inspect(h.observer)
		h.observer.linkAttempt(attempt())
		assert.equal(h.observer.summary().counts.logicalMutations, 1)
		assert.equal(h.observer.summary().counts.unresolvedMutations, 1)
		assert.equal(h.observer.summary().coherent, false, 'a successful unrelated read does not recover a pending mutation')
	} finally { h.close() }
})

test('host observer private file permissions, scope pins, corrupt records and Store aliases fail closed', () => {
	const h = harness()
	try {
		assert.equal(statSync(h.options.file).mode & 0o777, 0o600)
		h.observer.close()
		for (const change of [{ selectedTask: 'other-task' }, { root: '/other-root' }, { store: join(h.directory, 'other-store') }]) {
			assert.throws(() => openHostObserver({ ...h.options, ...change }), privateFailure)
		}
		chmodSync(h.options.file, 0o644)
		assert.throws(() => openHostObserver(h.options), privateFailure)
		chmodSync(h.options.file, 0o600)
		const alias = join(h.directory, 'symlink'); symlinkSync(h.options.file, alias)
		assert.throws(() => openHostObserver({ ...h.options, file: alias }), privateFailure)
		const hardlink = join(h.directory, 'hardlink'); linkSync(h.options.file, hardlink)
		assert.throws(() => openHostObserver(h.options), privateFailure)
		rmSync(hardlink)
		const beforeStore = readFileSync(fixture.storePath)
		assert.throws(() => openHostObserver({ ...h.options, file: fixture.storePath }), privateFailure)
		assert.deepEqual(readFileSync(fixture.storePath), beforeStore)
		for (const body of [`${secret}\n`, '{"kind":"scope"}\n', '{"truncated":']) {
			writeFileSync(h.options.file, body, { mode: 0o600 })
			assert.throws(() => openHostObserver(h.options), privateFailure)
			assert.equal(readFileSync(h.options.file, 'utf8'), body, 'refusal does not repair or truncate private evidence')
		}
	} finally { h.close() }
})
