// The Gazette sheet and the service that keeps it up. The blazon is written from a recorded model (test/fixtures/
// gazette-model.json, GET /api/model on hive, 2026-10-25); the service is installed into a temporary home on a
// scripted host, so neither systemd nor launchd is touched.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { after, test } from 'node:test'
import { installService, serviceStatus, servicePaths, uninstallService, type Host } from '../src/ui.ts'
// @ts-ignore: the page's own modules are plain JavaScript
import { blazonOf, lineWords, stampOf, tailWords } from '../ui/gazette/blazon.mjs'
// @ts-ignore
import { painter } from '../ui/gazette/paint.mjs'

const root = mkdtempSync(join(tmpdir(), 'mw-gazette-'))
after(() => rmSync(root, { recursive: true, force: true }))
const T = JSON.parse(readFileSync(join(import.meta.dirname, '../skills/gazette-grammar/tinctures.json'), 'utf8'))
const model = () => JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/gazette-model.json'), 'utf8'))
const cli = join(import.meta.dirname, '../src/cli.ts')

test('the Delivery sheet is written from the model: one ring per item, inks by state, one notice per wait with its exact commands, and one vermilion stamp', () => {
	const b = blazonOf(model(), { zone: 'UTC' })
	assert.deepEqual([b.sheet.masthead.name, b.sheet.masthead.number, b.sheet.masthead.date, b.sheet.sealed], ['Made Well', 102, '25 October 2026', false])
	assert.deepEqual(b.principal.steps, ['Idea', 'Questioned', 'Plan', 'Build', 'Checks', 'Verify', 'Ship'])
	// what waits on you comes first, then what was set aside
	assert.deepEqual(b.principal.rings.map((r: { item: number }) => r.item), [3, 4, 1, 2])
	assert.deepEqual(b.principal.rings[0].fills, ['sage', 'sage', 'sage', 'vermilion', null, null, null], 'done steps are sage; the stopped step is vermilion')
	assert.deepEqual(b.principal.rings[3].fills, ['ochre', 'ochre', 'ochre', null, null, null, null], 'a dropped item\'s done steps are ochre')
	assert.deepEqual(b.principal.centre, { charge: 'disc', ink: 'vermilion', value: '2', words: 'wait on you' })
	assert.equal(b.notices.length, 2)
	const [first, second] = b.notices
	assert.deepEqual([first.item, first.says, first.quote, first.since], [3, 'It stopped at a checkpoint before building, for you to look.', 'Browser verification fixture seeded; inspect the Trace tab.', 'Waiting since 24 Oct, 21:25'])
	assert.deepEqual(first.actions, [
		{ words: 'Let it go on', run: 'mw go 3', weight: 'primary' },
		{ words: 'Say what should change', run: 'mw answer 3 "<what should change>"', weight: 'plain' },
		{ words: 'Drop it', run: 'mw drop 3', weight: 'quiet' },
	])
	assert.deepEqual([second.says, second.actions[0]], ['It could not start: the folder it works in has no branch checked out.', { words: 'Check out main', run: 'git -C /home/jrg/madewell-three-lens switch main', weight: 'plain' }])
	assert.equal(b.notices.flatMap((n: { actions: { weight: string }[] }) => n.actions).filter((a: { weight: string }) => a.weight === 'primary').length, 1)
	assert.deepEqual(b.legend.map((l: { ink: string }) => l.ink), ['sage', 'vermilion', 'ochre'], 'the legend names only the inks on the sheet')
	assert.match(b.colophon, /^From the Made Well record on hive; last entry 24 Oct, 21:57\. 4 items, 19 agent calls, 755,579 tokens, 6 minutes of agent time\. Not sealed: nothing has completed\.$/)
	// The sheet's own words carry no Made Well jargon; titles and Made Well's messages are quoted as they are.
	const own = JSON.stringify([b.sheet, b.principal.steps, b.principal.centre, b.notices.map((n: { says: string; since: string; actions: { words: string }[] }) => [n.says, n.since, n.actions.map((a) => a.words)]), b.legend, b.colophon])
	for (const word of ['UX', 'DX', 'AX', 'lens', 'cartridge', 'profile', 'NQ', 'hold', 'runner']) assert.doesNotMatch(own, new RegExp(`\\b${word}\\b`), `no "${word}" on the sheet`)
})

test('a running step is a slate-blue notice with its live output in plain words; a lost connection is a warning on the same sheet', () => {
	const m = model()
	m.runner = { pid: 1 }
	m.items[2].status = 'running'
	m.items[2].steps[3].state = 'active'
	m.running = [{ item: 3, kind: 'execute', job: 'implement', who: 'implementer', since: '2026-10-25T18:00:00.000Z', live: '/x/live/item-3-implement-execute.log', title: m.items[2].title, activity: [] }]
	m.needs = m.needs.filter((n: { item: number }) => n.item !== 3)
	const stream = [
		'{"type":"user","message":{"content":[{"type":"text","text":"the prompt"}]}}',
		'{"type":"assistant","message":{"content":[{"type":"text","text":"Reading the plan first."}]}}',
		'{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"npm test"}}]}}',
		'{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"/w/worktrees/x/src/a.ts"}}]}}',
	].join('\n')
	assert.deepEqual(tailWords(stream), ['Reading the plan first.', '$ npm test', 'Read src/a.ts'])
	assert.equal(lineWords('plain text line'), 'plain text line')
	const b = blazonOf(m, { zone: 'UTC', live: { 'item-3-implement-execute.log': stream } })
	assert.deepEqual(b.principal.rings.map((r: { item: number }) => r.item), [4, 3, 1, 2], 'what waits on you comes before what moves')
	assert.deepEqual(b.principal.rings[1].fills.slice(0, 4), ['sage', 'sage', 'sage', 'slate-blue'])
	const running = b.notices.find((n: { ink: string }) => n.ink === 'slate-blue')
	assert.deepEqual([running.item, running.since, running.output], [3, 'Running since 25 Oct, 18:00', ['Reading the plan first.', '$ npm test', 'Read src/a.ts']])
	assert.deepEqual(b.legend.map((l: { ink: string }) => l.ink), ['sage', 'vermilion', 'slate-blue', 'ochre'])
	const stale = blazonOf(m, { zone: 'UTC', stale: '2026-10-25T18:30:00.000Z' })
	assert.equal(stale.sheet.warning, 'Made Well has not answered since 25 Oct, 18:30. This is the sheet as it was then.')
	assert.deepEqual(stampOf({ run: 'mw something 9', why: 'look at it, then decide' }), { words: 'Look at it', run: 'mw something 9', weight: 'plain' })
})

test('the painter draws the blazon and nothing else: it refuses an unknown tincture and a second vermilion stamp', () => {
	const P = painter(T)
	const b = blazonOf(model(), { zone: 'UTC' })
	const html = P.sheet(b)
	assert.match(html, /<h1>Made Well<\/h1>/)
	assert.match(html, /No\. 102/)
	assert.equal((html.match(/class="stamp primary"/g) ?? []).length, 1)
	assert.match(html, /data-run="mw go 3"/)
	assert.match(html, /url\(#h-vermilion\)/, 'inks are painted with their hatching')
	assert.match(html, /aria-label="3, Three-lens browser verification trace fixture: 4 of 7 steps;/)
	assert.match(P.style(b.sheet), /--vermilion: #d56252;/)
	b.notices[1].actions[0].weight = 'primary'
	assert.throws(() => P.sheet(b), /2 primary actions/)
	const c = blazonOf(model(), { zone: 'UTC' })
	c.principal.rings[0].fills[0] = 'crimson'
	assert.throws(() => P.sheet(c), /unknown tincture: crimson/)
	assert.throws(() => P.style({ ground: 'paper', around: 'neon' }), /unknown tincture: neon/)
})

/** A host whose service manager is a script: every call is recorded, and `state` says what it answers. */
const scripted = (platform: NodeJS.Platform, env: NodeJS.ProcessEnv = {}) => {
	const calls: string[] = []
	const state = { active: false, loaded: false, linger: 'no' }
	const host: Host = {
		platform, home: mkdtempSync(join(root, `${platform}-`)), uid: 501, env, node: '/opt/node/bin/node', script: '/opt/mw/dist/mw.mjs',
		run: (file, args) => {
			const line = [file, ...args].join(' ')
			calls.push(line)
			if (line === 'systemctl --user is-active madewell-ui') return { code: state.active ? 0 : 3, out: state.active ? 'active\n' : 'inactive\n', err: '' }
			if (line.startsWith('systemctl --user show madewell-ui')) return { code: 0, out: `ActiveState=${state.active ? 'active' : 'inactive'}\nMainPID=${state.active ? 4242 : 0}\n`, err: '' }
			if (line.startsWith('systemctl --user enable --now') || line.startsWith('systemctl --user restart')) state.active = true
			if (line.startsWith('systemctl --user disable --now')) state.active = false
			if (line.startsWith('loginctl show-user')) return { code: 0, out: `${state.linger}\n`, err: '' }
			if (line === 'loginctl enable-linger') return state.linger === 'refused' ? { code: 1, out: '', err: 'Could not enable linger: Interactive authentication required.\n' } : ((state.linger = 'yes'), { code: 0, out: '', err: '' })
			if (line.startsWith('launchctl print')) return state.loaded ? { code: 0, out: `${host.platform}\n\tpid = 777\n\tstate = running\n`, err: '' } : { code: 113, out: '', err: 'Could not find service\n' }
			if (line.startsWith('launchctl bootstrap')) state.loaded = true
			if (line.startsWith('launchctl bootout')) state.loaded = false
			return { code: 0, out: '', err: '' }
		},
	}
	return { host, calls, state }
}

test('on Linux, --install writes one systemd user unit that runs this build with the MW_* variables, enables and starts it; again changes nothing; --uninstall removes it', () => {
	const { host, calls, state } = scripted('linux', { MW_STORE: '/data/mw/madewell.db', MW_TELEMETRY: '/data/tel', PATH: '/usr/bin', HOME: '/home/x' })
	assert.deepEqual(serviceStatus(host), { service: 'madewell-ui.service', platform: 'linux', installed: false, running: false, address: null, unit: join(host.home, '.config/systemd/user/madewell-ui.service'), next: [{ run: 'mw ui --install', why: 'provision the web interface as an always-on background service of this user' }] })
	assert.equal(calls.length, 0, 'status of nothing installed asks the manager nothing')

	const first = installService(host, { port: 4747 })
	const unit = servicePaths(host).unit
	assert.deepEqual([first.installed, first.running, first.changed, first.wrote, first.linger, first.pid, first.address], [true, true, true, [unit], 'enabled', 4242, 'http://127.0.0.1:4747/'])
	assert.equal(first.execStart, '/opt/node/bin/node /opt/mw/dist/mw.mjs ui --port 4747', 'the service runs the executable and script that provisioned it')
	const text = readFileSync(unit, 'utf8')
	assert.match(text, /^ExecStart="\/opt\/node\/bin\/node" "\/opt\/mw\/dist\/mw\.mjs" "ui" "--port" "4747"$/m)
	assert.match(text, /^Restart=on-failure$/m)
	assert.match(text, /^WantedBy=default\.target$/m)
	assert.match(text, /^Environment="MW_STORE=\/data\/mw\/madewell\.db"$/m)
	assert.match(text, /^Environment="MW_TELEMETRY=\/data\/tel"$/m)
	assert.doesNotMatch(text, /PATH=|HOME=/, 'only MW_* variables are carried')
	assert.deepEqual(calls, ['systemctl --user daemon-reload', 'systemctl --user is-active madewell-ui', 'systemctl --user enable --now madewell-ui', 'loginctl show-user 501 -p Linger --value', 'loginctl enable-linger', 'systemctl --user show madewell-ui -p ActiveState -p MainPID'])

	calls.length = 0
	const again = installService(host, { port: 4747 })
	assert.deepEqual([again.changed, again.wrote, again.linger, again.running], [false, [], 'already enabled', true])
	assert.equal(readFileSync(unit, 'utf8'), text, 'the unit is untouched')
	assert.ok(!calls.some((c) => c.includes('restart') || c.includes('--now')), 'nothing is restarted: ' + calls.join('; '))

	// A different port rewrites the unit and restarts the running service.
	const moved = installService(host, { port: 4800 })
	assert.deepEqual([moved.changed, moved.address, moved.execStart], [true, 'http://127.0.0.1:4800/', '/opt/node/bin/node /opt/mw/dist/mw.mjs ui --port 4800'])
	assert.ok(calls.includes('systemctl --user restart madewell-ui'))

	state.linger = 'refused'
	rmSync(unit)
	state.active = false
	const refused = installService(host, {})
	assert.match(refused.linger!, /^refused: Could not enable linger: Interactive authentication required\.; the service runs while you are logged in$/)
	assert.equal(refused.execStart, '/opt/node/bin/node /opt/mw/dist/mw.mjs ui')
	assert.deepEqual([refused.installed, refused.running, refused.address], [true, true, 'http://127.0.0.1:4747/'], 'a refused linger is reported, never an error')

	calls.length = 0
	const gone = uninstallService(host)
	assert.deepEqual([gone.installed, gone.running, gone.removed], [false, false, [unit]])
	assert.equal(existsSync(unit), false)
	assert.deepEqual(calls, ['systemctl --user disable --now madewell-ui', 'systemctl --user daemon-reload'])
	assert.deepEqual(uninstallService(host).removed, [], 'uninstalling nothing removes nothing')
	assert.equal(existsSync(join(host.home, '.config')), true, 'only the unit goes; the directory is the user\'s')
})

test('on macOS, --install writes one LaunchAgent and bootstraps it; again changes nothing; --uninstall boots it out and removes the plist and its log', () => {
	const { host, calls } = scripted('darwin', { MW_HOME: '/Users/x/Library/Application Support/madewell' })
	const first = installService(host, {})
	const { unit, log } = servicePaths(host)
	assert.equal(unit, join(host.home, 'Library/LaunchAgents/com.madewell.ui.plist'))
	assert.deepEqual([first.installed, first.running, first.changed, first.wrote, first.pid, first.address, first.linger], [true, true, true, [unit], 777, 'http://127.0.0.1:4747/', undefined])
	assert.equal(first.execStart, '/opt/node/bin/node /opt/mw/dist/mw.mjs ui')
	const text = readFileSync(unit, 'utf8')
	assert.match(text, /<key>Label<\/key><string>com\.madewell\.ui<\/string>/)
	assert.match(text, /<key>ProgramArguments<\/key><array><string>\/opt\/node\/bin\/node<\/string><string>\/opt\/mw\/dist\/mw\.mjs<\/string><string>ui<\/string><\/array>/)
	assert.match(text, /<key>MW_HOME<\/key><string>\/Users\/x\/Library\/Application Support\/madewell<\/string>/)
	assert.match(text, /<key>KeepAlive<\/key><true\/>/)
	assert.match(text, /<key>RunAtLoad<\/key><true\/>/)
	assert.deepEqual(calls, ['launchctl print gui/501/com.madewell.ui', `launchctl bootstrap gui/501 ${unit}`, 'launchctl print gui/501/com.madewell.ui'])

	calls.length = 0
	const again = installService(host, {})
	assert.deepEqual([again.changed, again.wrote], [false, []])
	assert.deepEqual(calls, ['launchctl print gui/501/com.madewell.ui', 'launchctl print gui/501/com.madewell.ui'], 'a loaded, unchanged agent is left alone')
	assert.deepEqual([serviceStatus(host).running, serviceStatus(host).execStart], [true, '/opt/node/bin/node /opt/mw/dist/mw.mjs ui'])

	calls.length = 0
	mkdirSync(join(log!, '..'), { recursive: true })
	writeFileSync(log!, 'served\n')
	const gone = uninstallService(host)
	assert.deepEqual([gone.installed, gone.removed], [false, [unit, log]])
	assert.deepEqual(calls, ['launchctl bootout gui/501/com.madewell.ui'])
	assert.deepEqual([existsSync(unit), existsSync(log!)], [false, false])
})

test('any other platform is refused with a Made Well error that names it', () => {
	const { host } = scripted('win32')
	assert.throws(() => installService(host, {}), (e: { code: string; context: { platform: string; supported: string[] }; next: { run: string }[] }) => e.code === 'ui_unsupported' && e.context.platform === 'win32' && e.context.supported.includes('linux') && e.next[0].run === 'mw ui')
	assert.throws(() => uninstallService(host), (e: { code: string }) => e.code === 'ui_unsupported')
	assert.equal(serviceStatus(host).installed, false)
})

for (const entry of [cli, join(import.meta.dirname, '../dist/mw.mjs')]) test(`${entry.endsWith('.ts') ? 'source' : 'built'} UI refuses unsupported flags and arguments before serving or writing state`, () => {
	const home = mkdtempSync(join(root, 'invalid-ui-'))
	try {
		const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('MW_'))), HOME: home, MW_HOME: join(home, 'absent-home'), MW_STORE: join(home, 'absent-store/work.db'), MW_DEBUG: '0' }
		for (const args of [['--status'], ['--watch'], ['--preview'], ['unexpected'], ['--install', '--status'], ['--uninstall']]) {
			const result = spawnSync(process.execPath, [entry, 'ui', ...args, '--port', '0'], { env, encoding: 'utf8', timeout: 10_000, killSignal: 'SIGKILL' })
			assert.equal(result.error, undefined, `${args}: ${result.error}`)
			assert.equal(result.signal, null)
			assert.equal(result.status, 1, result.stderr)
			assert.equal(result.stdout, '', 'a refused command never announces a listening address')
			const error = JSON.parse(result.stderr)
			assert.deepEqual([error.error, error.context], ['usage', { command: 'ui' }])
			assert.ok(error.message)
			assert.ok(error.next.length > 0)
			assert.equal(existsSync(join(home, 'absent-home')), false)
			assert.equal(existsSync(join(home, 'absent-store')), false)
			assert.equal(existsSync(join(home, '.config')), false)
		}
	} finally { rmSync(home, { recursive: true, force: true }) }
})

for (const entry of [cli, join(import.meta.dirname, '../dist/mw.mjs')]) test(`${entry.endsWith('.ts') ? 'source' : 'built'} UI serves in the foreground until interrupted`, { timeout: 15_000 }, async () => {
	const home = mkdtempSync(join(root, 'foreground-ui-'))
	const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('MW_'))), MW_HOME: home, MW_STORE: join(home, 'work.db'), MW_DEBUG: '0' }
	const child = spawn(process.execPath, [entry, 'ui', '--host', '127.0.0.1', '--port', '0'], { env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, killSignal: 'SIGKILL' })
	const closed = new Promise<void>(resolve => child.once('close', () => resolve()))
	const lines = createInterface({ input: child.stdout })
	let stderr = ''
	child.stderr.on('data', chunk => { stderr += chunk })
	try {
		const [line] = await Promise.race([once(lines, 'line'), closed.then(() => assert.fail(`UI exited before listening: ${stderr}`)), once(child, 'error').then(([error]) => { throw error })])
		const address = JSON.parse(line).ui
		assert.match(address, /^http:\/\/127\.0\.0\.1:[1-9]\d*\/$/)
		const response = await fetch(`${address}api/model`, { signal: AbortSignal.timeout(3000) })
		assert.equal(response.status, 200)
		assert.deepEqual((await response.json()).items, [])
		assert.equal(child.exitCode, null, 'serving does not return after printing the address')
		assert.equal(child.signalCode, null)
	} finally {
		child.kill('SIGTERM')
		await closed
		lines.close()
		rmSync(home, { recursive: true, force: true })
	}
	assert.equal(child.exitCode, 143, stderr)
})

for (const platform of ['linux', 'darwin'] as const) test(`${platform} uninstall retains the manifest and logs when stopping fails, and the same installation can be retried`, () => {
	const { host, calls, state } = scripted(platform)
	installService(host, {})
	const { unit, log } = servicePaths(host)
	const manifest = readFileSync(unit, 'utf8')
	if (log) { mkdirSync(join(log, '..'), { recursive: true }); writeFileSync(log, 'Preserve service evidence.') }
	const command = platform === 'darwin' ? 'launchctl bootout gui/501/com.madewell.ui' : 'systemctl --user disable --now madewell-ui'
	const run = host.run
	const refused: Host = { ...host, run(file, args) {
		if ([file, ...args].join(' ') === command) { calls.push(command); return { code: 1, out: '', err: 'Fixture stop refused.\n' } }
		return run(file, args)
	} }
	calls.length = 0
	assert.throws(() => uninstallService(refused), (error: { code: string; context: object; next: { run: string }[] }) => {
		assert.equal(error.code, 'ui_service_failed')
		assert.deepEqual(error.context, { platform, command, exitCode: 1, stderr: 'Fixture stop refused.' })
		assert.ok(error.next.some(next => next.run.includes(platform === 'darwin' ? 'launchctl print' : 'systemctl --user status')))
		return true
	})
	assert.deepEqual(calls, [command], 'no reload or other manager step follows a refused stop')
	assert.equal(readFileSync(unit, 'utf8'), manifest)
	if (log) assert.equal(readFileSync(log, 'utf8'), 'Preserve service evidence.')
	assert.equal(platform === 'darwin' ? state.loaded : state.active, true)
	assert.equal(serviceStatus(host).running, true, 'the retained installation can still be inspected')
	const retried = uninstallService(host)
	assert.deepEqual([retried.installed, retried.running], [false, false])
	assert.equal(existsSync(unit), false)
	if (log) assert.equal(existsSync(log), false)
})

for (const condition of ['already unloaded', 'inspection denied']) test(`macOS uninstall preserves its manifest when ${condition} cannot be distinguished from a stop failure`, () => {
	const { host, calls, state } = scripted('darwin')
	installService(host, {})
	const { unit } = servicePaths(host)
	const manifest = readFileSync(unit, 'utf8')
	state.loaded = condition !== 'already unloaded'
	const run = host.run
	const unconfirmed: Host = { ...host, run(file, args) {
		if (file === 'launchctl' && (args[0] === 'bootout' || args[0] === 'print')) {
			calls.push([file, ...args].join(' '))
			return { code: 1, out: '', err: `Fixture ${condition}.` }
		}
		return run(file, args)
	} }
	assert.equal(serviceStatus(unconfirmed).running, false, 'the current status projection has no distinct confirmed-absent state')
	calls.length = 0
	assert.throws(() => uninstallService(unconfirmed), (error: { code: string }) => error.code === 'ui_service_failed')
	assert.deepEqual(calls, ['launchctl bootout gui/501/com.madewell.ui'])
	assert.equal(readFileSync(unit, 'utf8'), manifest, 'an unconfirmed stop never authorizes manifest removal')
})


test('mixed Gazette packs retain every visible job and each item owns its accessible total', () => {
	const m = model()
	const item = m.items[0]
	m.items = [
		{ ...item, id: 11, title: 'Two steps', status: 'completed', since: '2026-10-25T12:00:00Z', steps: [{ job: 'plan', state: 'done' }, { job: 'verify', state: 'done' }] },
		{ ...item, id: 12, title: 'Custom step', status: 'completed', since: '2026-10-25T12:01:00Z', steps: [{ job: 'perform', state: 'done' }] },
		{ ...item, id: 13, title: 'Shared step', status: 'completed', since: '2026-10-25T12:02:00Z', steps: [{ job: 'plan', state: 'done' }] },
		{ ...item, id: 14, title: 'Empty pack', status: 'completed', since: '2026-10-25T12:03:00Z', steps: [] },
	]
	m.needs = []; m.running = []
	const b = blazonOf(m, { zone: 'UTC' })
	assert.deepEqual(b.principal.steps, ['Plan', 'Verify', 'Perform'], 'shared labels are a stable union of job identities')
	assert.deepEqual(b.principal.rings.map((ring: { item: number; total: number; fills: (string | null)[] }) => [ring.item, ring.total, ring.fills]), [
		[11, 2, ['sage', 'sage', null]], [12, 1, [null, null, 'sage']], [13, 1, ['sage', null, null]], [14, 0, [null, null, null]],
	])
	const html = painter(T).sheet(b)
	assert.match(html, /11, Two steps: 2 of 2 steps; 12, Custom step: 1 of 1 steps; 13, Shared step: 1 of 1 steps; 14, Empty pack: 0 of 0 steps/)
	assert.match(html, />Perform<\/textPath>/)
	assert.equal((html.match(/fill="url\(#h-sage\)"/g) ?? []).length, 4, 'the custom completed function has a painted segment too')
	assert.doesNotMatch(html, /NaN|Infinity/)
})
