import { test } from "node:test"
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { createServer, type AddressInfo } from "node:net"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

async function port() {
  const s = createServer()
  await new Promise<void>((ok, fail) => s.once("error", fail).listen(0, "127.0.0.1", ok))
  const n = (s.address() as AddressInfo).port
  await new Promise<void>(ok => s.close(() => ok()))
  return String(n)
}

test("Rivet moves one ready branch to Landing independently of the unpromoted sibling", async t => {
  const home = mkdtempSync(join(tmpdir(), "mw-phases-"))
  t.after(() => { rmSync(home, { recursive: true, force: true }); assert.ok(!existsSync(home)) })
  const fixture = fileURLToPath(new URL("./fixtures/phase-run.ts", import.meta.url))
  const env = { HOME: home, RIVETKIT_STORAGE_PATH: home, PATH: process.env.PATH }
  const { stdout } = await promisify(execFile)(process.execPath, [fixture, await port(), await port()],
    { cwd: home, env, timeout: 55000, killSignal: "SIGKILL" })
  assert.match(stdout, /"resources":0,"outcomes":2/)
})
