// The same verbs as an MCP server over stdio: one JSON-RPC message per line.
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import { createInterface } from "node:readline"
import { tools } from "./tools.mjs"

// An MCP server is not started in the project, so the agent says where the project is.
// Pages go to <folder>/.ui, and later calls for the same page find it again by its id.
const dirs = new Map()
let lastDir = process.env.FX_UI_DIR ?? join(homedir(), ".ui")

function dirFor(input) {
  if (typeof input.folder === "string" && isAbsolute(input.folder)) {
    lastDir = join(input.folder, ".ui")
    if (input.id) dirs.set(input.id, lastDir)
  }
  return dirs.get(input.id) ?? lastDir
}

const id = { type: "string", description: 'A short name for the page, like "upgrade-plan": lowercase letters, digits and hyphens. The same id updates the same page.' }

const definitions = [
  {
    name: "docs",
    description:
      "Look up UI SDK web components before writing a page. With no components it returns how to write a page and a one-line index of every component. With component names it returns only those components' tags, attributes and events.",
    inputSchema: { type: "object", properties: { components: { type: "array", items: { type: "string" }, description: 'Names from the index, like ["select", "switch"].' } } },
  },
  {
    name: "show",
    description:
      "Show the person an artifact: a page in their browser. Send only the HTML that goes inside the body, written with UI SDK web components. The page is checked first: if a tag or attribute is wrong, nothing opens and the problems come back with line numbers. On success it returns the address, what rendered and the folder holding the page as static files.",
    inputSchema: {
      type: "object",
      required: ["id", "html"],
      properties: {
        id,
        html: { type: "string", description: "Body content only: no doctype, head, stylesheet or loader script." },
        folder: { type: "string", description: "Absolute path of the project you are working in. The page is written to <folder>/.ui/<id>/ as static files." },
        title: { type: "string", description: "The tab title. Defaults to the page's h1." },
        width: { type: "string", enum: ["narrow", "wide"], description: "narrow suits a form or a short report, wide a dashboard or a wide table. Defaults to narrow." },
        data: { description: "JSON for the page's data-each templates." },
      },
    },
  },
  {
    name: "wait",
    description:
      "Wait for the person to submit a form on a shown page. Returns the pressed button's value as action and every named control's value. If nothing arrives in time it says so, and you can wait again.",
    inputSchema: { type: "object", required: ["id"], properties: { id, timeout: { type: "number", description: "Seconds to wait. Defaults to 120." } } },
  },
  {
    name: "snapshot",
    description: "Read a shown page as the person currently has it: every control with its label, value and the actions it takes.",
    inputSchema: { type: "object", required: ["id"], properties: { id } },
  },
  {
    name: "act",
    description:
      'Change a shown page while the person watches, without redrawing it. Each step names a control by its label or ref from snapshot, one of its actions and the arguments, like { "ref": "Run tests", "action": "setChecked", "args": [true] }.',
    inputSchema: {
      type: "object",
      required: ["id", "steps"],
      properties: {
        id,
        steps: {
          type: "array",
          items: { type: "object", required: ["ref", "action"], properties: { ref: { type: "string" }, action: { type: "string" }, args: { type: "array" } } },
        },
      },
    },
  },
]

function runMcp() {
  const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
  const lines = createInterface({ input: process.stdin })

  lines.on("line", async (line) => {
    if (!line.trim()) return
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })
    }
    const reply = (result) => message.id !== undefined && write({ jsonrpc: "2.0", id: message.id, result })
    const fail = (code, text) => message.id !== undefined && write({ jsonrpc: "2.0", id: message.id, error: { code, message: text } })

    switch (message.method) {
      case "initialize":
        return reply({
          protocolVersion: message.params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "ui", version: "0.0.1" },
          instructions: "Show the person an artifact: a page built with UI SDK web components. Call docs first, then show. Call wait when the page asks the person something.",
        })
      case "ping":
        return reply({})
      case "tools/list":
        return reply({ tools: definitions })
      case "tools/call": {
        const tool = definitions.find((definition) => definition.name === message.params?.name)
        if (!tool) return fail(-32602, `Unknown tool: ${message.params?.name}`)
        try {
          const input = message.params.arguments ?? {}
          const result = await tools[tool.name]({ ...input, dir: dirFor(input) })
          return reply({ content: [{ type: "text", text: result.text }], isError: !result.ok })
        } catch (error) {
          return reply({ content: [{ type: "text", text: String(error?.message ?? error) }], isError: true })
        }
      }
      default:
        if (message.id !== undefined) fail(-32601, `Unknown method: ${message.method}`)
    }
  })
  return new Promise((resolve) => lines.on("close", resolve))
}

export { runMcp }
