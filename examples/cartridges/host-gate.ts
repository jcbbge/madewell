// Opt-in host/Git gate. Reads a saved check_work request; never writes the candidate.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { Effect } from 'effect'
import { MadeWellError, errorJson } from '../../src/errors.ts'
import { CheckPortableInput, PortableWork, portableWorkLayer } from '../../src/portable-work.ts'
import { storeLayer } from '../../src/store.ts'

const gate = Effect.gen(function*() {
	const { values } = yield* Effect.try({ try: () => parseArgs({ options: {
		root: { type: 'string' }, store: { type: 'string' }, input: { type: 'string' },
	} }), catch: cause => invalid(cause) })
	if (!values.root?.startsWith('/') || !values.store?.startsWith('/') || !values.input) return yield* Effect.fail(invalid('Supply absolute --root, --store and --input request filename.'))
	const input = yield* Effect.try({ try: () => CheckPortableInput.parse(JSON.parse(readFileSync(values.input!, 'utf8'))), catch: invalid })
	return yield* Effect.flatMap(PortableWork, service => service.check(input)).pipe(
		Effect.provide(portableWorkLayer({ root: values.root })), Effect.provide(storeLayer(values.store)),
	)
})
function invalid(cause: unknown) { return new MadeWellError({ code: 'portable_invalid', message: 'Host gate could not evaluate the saved request.', context: { reason: String(cause) }, next: [] }) }
const result = await Effect.runPromise(gate.pipe(Effect.match({
	onFailure: error => ({ ok: false as const, error: errorJson(error) }),
	onSuccess: value => ({ ok: true as const, value }),
})))
process.stdout.write(JSON.stringify(result) + '\n')
process.exitCode = result.ok && result.value.check.evaluation.decision === 'allow' ? 0 : 1
