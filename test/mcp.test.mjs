// Talks to the MCP server over stdio the way an agent's client does.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { tools } from "../lib/tools.mjs"

const bin = fileURLToPath(new URL("../bin/ui.mjs", import.meta.url))
const folder = mkdtempSync(join(tmpdir(), "fx-ui-"))
const waiting = new Map()
let server
let nextId = 0

function request(method, params) {
  const id = ++nextId
  server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`)
  return new Promise((resolve) => waiting.set(id, resolve))
}

async function call(name, args) {
  const { result } = await request("tools/call", { name, arguments: args })
  return { failed: result.isError === true, text: result.content[0].text }
}

before(async () => {
  server = spawn(process.execPath, [bin, "mcp"], { env: { ...process.env, FX_UI_OPEN: "0" }, stdio: ["pipe", "pipe", "inherit"] })
  createInterface({ input: server.stdout }).on("line", (line) => {
    const message = JSON.parse(line)
    waiting.get(message.id)?.(message)
    waiting.delete(message.id)
  })
  await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } })
})

after(async () => {
  server.stdin.end()
  await tools.stop({ dir: join(folder, ".ui") })
  rmSync(folder, { recursive: true, force: true })
})

test("lists its five tools", async () => {
  const { result } = await request("tools/list")
  assert.deepEqual(result.tools.map((tool) => tool.name), ["docs", "show", "wait", "snapshot", "act"])
})

test("docs returns only the sections asked for", async () => {
  const { failed, text } = await call("docs", { components: ["switch"] })
  assert.equal(failed, false)
  assert.match(text, /^### Switch/)
})

test("a page with a wrong tag is not shown", async () => {
  const { failed, text } = await call("show", { id: "bad", folder, html: "<ui-swich></ui-swich>" })
  assert.equal(failed, true)
  assert.match(text, /1 problem, nothing opened/)
  assert.match(text, /Did you mean <ui-switch>\?/)
})

test("a good page is written into the project and served", async () => {
  const html = '<h1>Hello</h1><label>Dark mode <ui-switch name="dark"><ui-switch-thumb></ui-switch-thumb></ui-switch></label>'
  const { failed, text } = await call("show", { id: "hello", folder, html })
  assert.equal(failed, false)
  assert.match(text, /^hello  http:\/\/localhost:\d+\/hello\//)
  assert.ok(text.includes(join(folder, ".ui", "hello")))
  const page = await fetch(text.match(/http:\S+/)[0])
  assert.equal(page.status, 200)
  assert.match(await page.text(), /<ui-switch name="dark">/)
})

test("wait says so when nobody has answered", async () => {
  const { failed, text } = await call("wait", { id: "hello", timeout: 1 })
  assert.equal(failed, false)
  assert.match(text, /No answer yet/)
})
