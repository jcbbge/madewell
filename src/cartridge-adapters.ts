// Explicit host-side transition seam. Never imported or invoked by the MCP server.
import { Effect } from 'effect'
import { MadeWellError } from './errors.ts'
import { runGroup } from './worker.ts'

/** The caller authorizes this command and records its returned evidence with record_work.
 * No automatic retry: a lost return is an uncertain external action, not permission to repeat it. */
export const runTransitionAdapter = Effect.fn('mw.runTransitionAdapter')(function*(input: {
	readonly command: string; readonly args: ReadonlyArray<string>; readonly cwd: string
	readonly stdin: string; readonly env: NodeJS.ProcessEnv; readonly minutes: number
}) {
	if (!input.command.trim() || input.command.includes('\0') || !Number.isFinite(input.minutes) || input.minutes <= 0) {
		return yield* Effect.fail(new MadeWellError({ code: 'portable_invalid', message: 'Supply an explicit executable and positive time budget.', context: {}, next: [] }))
	}
	const result = yield* runGroup({ command: input.command, args: input.args, cwd: input.cwd, env: input.env,
		input: input.stdin, budget: { minutes: input.minutes } })
	return { version: 1 as const, command: input.command, args: input.args, cwd: input.cwd,
		status: result.overBudget ? 'unavailable' as const : result.code === 0 ? 'passed' as const : 'failed' as const,
		exitCode: result.code, stdout: result.stdout, stderr: result.stderr,
		validation: 'external-process-report-not-independent-acceptance' as const }
})
