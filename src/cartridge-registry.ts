// Local discovery metadata, never an installer, executable registry or access policy.
import { resolve } from 'node:path'
import { Effect } from 'effect'
import { z } from 'zod'
import { MadeWellError } from './errors.ts'
import { readGrantedFile, validateGrantedRoot } from './skill-package.ts'

const text = z.string().refine(s => !!s.trim() && !s.includes('\0'))
const relativePath = text.refine(s => !s.includes('\\') && !s.includes(':') && s.split('/').every(p => !!p && p !== '.' && p !== '..'))
export const CartridgeRegistry = z.object({ version: z.literal(1), packs: z.array(z.object({
	id: text, version: text, domain: text, description: text,
	config: relativePath,
	contracts: z.array(z.object({ component: text, input: text, output: text }).strict()).nonempty(),
	capabilities: z.array(z.enum(['context', 'deterministic-check', 'process-gate'])),
	provenance: z.object({ status: z.enum(['local-authored', 'upstream-pinned', 'unresolved']), source: text, revision: text.optional() }).strict(),
}).strict()).refine(packs => new Set(packs.map(p => p.id)).size === packs.length) }).strict()

export const inspectCartridgeRegistry = Effect.fn('mw.inspectCartridgeRegistry')(function*(options: { root: string; registry: string }) {
	return yield* Effect.try({ try: () => {
		const root = validateGrantedRoot(resolve(options.root))
		const value = CartridgeRegistry.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readGrantedFile(root, resolve(root, options.registry)))))
		// Config selectors are root-relative, just like capture_work. Confirm local presence safely;
		// declaration/contract compatibility is resolved by inspect_composition before capture.
		for (const pack of value.packs) readGrantedFile(root, resolve(root, pack.config))
		return { ...value, root, installed: false as const, executionAuthorized: false as const, validation: 'metadata-and-local-presence-only' as const }
	}, catch: cause => cause instanceof MadeWellError ? cause : new MadeWellError({ code: 'portable_invalid',
		message: 'Invalid local cartridge registry.', context: { reason: String(cause) },
		next: [{ run: 'mw cartridges --registry <file> --root <directory>', why: 'Correct local metadata; inspect the selected composition separately before capture.' }],
	}) })
})
