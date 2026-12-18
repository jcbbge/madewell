import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { mkdtempSync, rmSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { Client } from "@modelcontextprotocol/client"
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio"

// Use only public, installed interfaces. No model, callback channel, inherited
// session or test fixture can supply a missed passage to the new process.
test("a fresh host finds an interrupted exchange and resumes the same ID by revision", async t => {
  const root = mkdtempSync(join(tmpdir(), "cold-exchange-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const env = { HOME: root, TMPDIR: root, PATH: process.env.PATH, NODE_NO_WARNINGS: "1" }
  const options = { env, encoding: "utf8", cwd: root }
  const pkg = resolve(process.env.MADEWELL_PACKAGE ?? ".")
  const cli = join(pkg, "dist/cli.js")
  const run = (...args) => JSON.parse(execFileSync(process.execPath, args, options))
  const script = `import { localRecorder } from ${JSON.stringify(new URL("file://" + join(pkg, "dist/index.js")).href)}
   const writer=localRecorder(process.cwd(),"host-owner")
   const expiry=Date.now()+60000
 `
  run(
    "--input-type=module",
    "-e",
    script +
      `
    await writer.begin({phase:"explore"},expiry)
    await writer.append({action:"turn",by:"operator",text:"  Bring the lantern?\\r\\n"})
    console.log(JSON.stringify({interrupted:true}))
 `
  )
  const list = run(cli, "list", "--kind", "exchange")
  const { id, revision } = list.items[0]
  assert.equal(revision, 2)
  const client = new Client({ name: "fresh", version: "1" })
  const read = async () => {
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: [cli, "mcp", "--read-only"], cwd: root, env })
    )
    try {
      const result = await client.callTool({ name: "mw_archive", arguments: { id } })
      assert.ok(!result.isError)
      return result.structuredContent
    } finally {
      await client.close()
    }
  }
  const saved = await read()
  assert.equal(saved.turns[0].artifact.data.text, "  Bring the lantern?\r\n")
  assert.equal(saved.record.data.state, "active")
  const closed = run(
    "--input-type=module",
    "-e",
    script +
      `
    await writer.begin({resume:${JSON.stringify({ id, revision })}},expiry)
    await writer.append({action:"turn",by:"guide",text:"CONTROL ONLY"})
    console.log(JSON.stringify(await writer.append({action:"stop"})))
 `
  )
  assert.equal(closed.id, id)
  assert.equal(closed.revision, 5)
  const archived = run(cli, "archive", id)
  assert.equal(archived.record.data.state, "closed")
  assert.equal(archived.turns.length, 2)
  assert.deepEqual(run(cli, "archive", id + "@2"), saved)
  const path = join(root, "export.json")
  writeFileSync(path, JSON.stringify(archived), { mode: 0o600 })
  const out = join(root, "replay")
  run(join(pkg, "examples/replay/replay.mjs"), "prepare", "--archive", path, "--archived-method", "--out", out)
  assert.deepEqual(JSON.parse(readFileSync(join(out, "inputs.jsonl"), "utf8")), {
    role: "user",
    content: "  Bring the lantern?\r\n"
  })
  assert.equal(statSync(join(root, ".madewell/local/work.sqlite")).mode & 0o777, 0o600)
})
