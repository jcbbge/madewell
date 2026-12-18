import { strict as assert } from "node:assert"
import { randomBytes } from "node:crypto"
import { chmodSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { request } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { methods, sqlite } from "../src/index.ts"
import { listen } from "../src/rivet/http.ts"

test("a private relay shares only the owner socket, preserves Host and requires a bearer", async t => {
  const root = mkdtempSync(join(tmpdir(), "mw-s-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const socket = join(root, "mcp.sock")
  const token = randomBytes(40).toString("base64url")
  const options = { storage: sqlite(root), methods: methods(), readOnly: true }
  const relay = { port: 7481, host: "madewell-mcp", token, socket }
  chmodSync(root, 0o755)
  await assert.rejects(listen(options, relay), { code: "invalid_input" })
  chmodSync(root, 0o700)
  const service = await listen(options, relay)
  try {
    assert.equal(service.endpoint, "http://madewell-mcp:7481/mcp")
    assert.equal(statSync(socket).mode & 0o777, 0o600)
    await assert.rejects(listen(options, relay), { code: "invalid_input" })
    const call = (host: string, authorization: string) => new Promise<{ code?: number, body: string }>((ok, fail) => {
      const req = request({ socketPath: socket, path: "/mcp", method: "POST", agent: false,
        headers: { host, authorization, "content-type": "application/json", accept: "application/json, text/event-stream" } }, res => {
        let body = ""
        res.setEncoding("utf8")
        res.on("data", piece => { body += piece })
        res.once("end", () => ok({ code: res.statusCode, body }))
      })
      req.once("error", fail)
      req.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }))
    })
    const auth = "Bearer " + token
    assert.equal((await call("other:7481", auth)).code, 403)
    assert.equal((await call("madewell-mcp:7481", "Bearer bad")).code, 401)
    const allowed = await call("madewell-mcp:7481", auth)
    assert.equal(allowed.code, 200)
    assert.match(allowed.body, /mw_list/)
    assert.doesNotMatch(allowed.body, /mw_plan|mw_rule/)
    assert.equal(existsSync(join(root, ".madewell")), false)
  } finally { await service.close() }
  assert.equal(existsSync(socket), false)
})
