// Optional portable-method capabilities. Evaluation is pure; hosts own actions.
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { ResolvedComponent } from './composition.ts'
import { MadeWellError } from './errors.ts'

const text = z.string().refine(s => !!s.trim() && !s.includes('\0'))
const path = text.refine(s => !s.includes('\\') && !s.includes(':') && s.split('/').every(p => !!p && p !== '.' && p !== '..'), 'Use a normalized relative file path.')
const unique = <T extends { id: string }>(values: T[]) => new Set(values.map(v => v.id)).size === values.length
export const CartridgeDeclaration = z.object({
	version: z.literal(1),
	spans: z.array(z.enum(['ground', 'rumen'])),
	materials: z.array(z.object({ id: text, path, purpose: text }).strict()).refine(unique),
	rules: z.array(z.object({ id: text, constraint: text, kind: z.enum(['forbid-text', 'max-lines']), suffix: text.optional() }).strict()).refine(unique),
}).strict()
export const ProposedAction = z.object({
	kind: z.enum(['write', 'verification']),
	files: z.array(z.object({ path, content: z.string() }).strict()).nonempty()
		.refine(files => new Set(files.map(f => f.path)).size === files.length, 'Files must have distinct paths.'),
}).strict()
export const CheckEvaluation = z.object({
	version: z.literal(1), decision: z.enum(['allow', 'deny']), reason: z.string(),
	actionDigest: z.string(), coverage: z.literal('supplied-content-only'),
	findings: z.array(z.object({ ruleId: z.string(), constraint: z.string(), path: z.string(),
		status: z.enum(['pass', 'fail', 'not-applicable']), reason: z.string(), sha256: z.string(), lines: z.number().optional(),
	})),
})
export const CartridgeCheck = z.object({ id: z.string(), handoffId: z.string(), at: z.string(),
	actor: z.object({ kind: z.enum(['operator', 'agent']), label: z.string() }), evaluation: CheckEvaluation,
})
export const SelectedMaterial = z.object({ id: z.string(), path: z.string(), purpose: z.string(),
	packageIdentity: z.string(), sha256: z.string(), bytes: z.number(), encoding: z.enum(['utf8', 'base64']), content: z.string(),
})
const fail = (message: string, context: Record<string, unknown> = {}): never => { throw new MadeWellError({
	code: 'portable_invalid', message, context,
	next: [{ run: 'inspect_work', why: 'Inspect pinned method constraints and recover pending work before revising intent.' }],
}) }

export function cartridgeOf(node: ResolvedComponent): z.infer<typeof CartridgeDeclaration> | undefined {
	if (node.method?.kind !== 'skill' || node.method.args.cartridge === undefined) return undefined
	const parsed = CartridgeDeclaration.safeParse(node.method.args.cartridge)
	if (!parsed.success) return fail('Invalid optional cartridge declaration.', { address: node.address, problems: parsed.error.issues })
	for (const rule of parsed.data.rules) {
		const value = node.constraints[rule.constraint]?.value
		if (rule.kind === 'max-lines' ? typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 : typeof value !== 'string' || !value.length) {
			fail('Cartridge rule needs a compatible recorded constraint.', { address: node.address, rule })
		}
	}
	return parsed.data
}

type File = { readonly path: string; readonly bytes: number; readonly sha256: string; readonly encoding: 'utf8' | 'base64'; readonly content: string }
export function selectMaterial(node: ResolvedComponent, packages: Readonly<Record<string, ReadonlyArray<File>>>, ids?: ReadonlyArray<string>) {
	const declaration = cartridgeOf(node)
	if (!declaration) {
		if (ids !== undefined) fail('This method declares no selectable cartridge material.')
		return undefined
	}
	const selected = ids ?? declaration.materials.map(m => m.id)
	if (new Set(selected).size !== selected.length || selected.some(id => !declaration.materials.some(m => m.id === id))) fail('Select distinct declared material IDs.', { ids: selected })
	const packageIdentity = node.method!.kind === 'skill' ? node.method!.package.identity : ''
	return selected.map(id => {
		const material = declaration.materials.find(m => m.id === id)!
		const file = packages[packageIdentity]?.find(f => f.path === material.path)
		if (!file) return fail('Declared material is not retained runtime support.', { address: node.address, material })
		return { ...file, ...material, packageIdentity }
	})
}

const digest = (content: string) => createHash('sha256').update(content).digest('hex')
export function evaluateAction(node: ResolvedComponent, input: unknown): z.infer<typeof CheckEvaluation> {
	const parsed = ProposedAction.safeParse(input)
	if (!parsed.success) return fail('Invalid proposed action.', { problems: parsed.error.issues })
	const declaration = cartridgeOf(node)
	if (!declaration?.rules.length) return fail('This method declares no deterministic rules.', { address: node.address })
	const action = parsed.data
	const findings = declaration.rules.flatMap(rule => action.files.map(file => {
		const value = node.constraints[rule.constraint]!.value
		const lines = file.content === '' ? 0 : file.content.split(/\r\n|\r|\n/).length - (/[\r\n]$/.test(file.content) ? 1 : 0)
		const applicable = !rule.suffix || file.path.endsWith(rule.suffix)
		const passed = rule.kind === 'max-lines' ? lines <= (value as number) : !file.content.includes(value as string)
		return { ruleId: rule.id, constraint: rule.constraint, path: file.path, sha256: digest(file.content),
			status: !applicable ? 'not-applicable' as const : passed ? 'pass' as const : 'fail' as const,
			reason: !applicable ? `Path does not match suffix ${rule.suffix}.` : rule.kind === 'max-lines' ? `${lines} lines; maximum ${value}.` : passed ? 'Forbidden text is absent.' : 'Content contains the forbidden text.',
			...(rule.kind === 'max-lines' ? { lines } : {}),
		}
	}))
	const denied = findings.some(f => f.status === 'fail')
	return { version: 1, decision: denied ? 'deny' : 'allow', reason: denied ? 'One or more recorded constraints failed.' : 'No applicable recorded constraint failed.',
		actionDigest: digest(JSON.stringify(action)), coverage: 'supplied-content-only', findings }
}
