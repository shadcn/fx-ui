// The verbs, shared by the CLI and the MCP server. Each returns { ok, text } written for an agent to read.
import { spawn } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { check, formatProblems } from "./check.mjs"
import { docs } from "./docs.mjs"
import { rootDir, writePage } from "./pages.mjs"

const bin = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "ui.mjs")

async function request(server, method, body) {
  const response = await fetch(`http://127.0.0.1:${server.port}/__ui/api/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-ui-token": server.token },
    body: JSON.stringify(body ?? {}),
  })
  if (!response.ok) throw new Error(`The local server answered ${response.status}.`)
  return response.json()
}

function running(root) {
  const file = join(root, ".server.json")
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return null
  }
}

// One server per pages folder. The first call starts it in the background and later calls reuse it.
async function server(root, { start = true } = {}) {
  const found = running(root)
  if (found) {
    try {
      await request(found, "list")
      return found
    } catch {
      // A stale state file from a server that is gone.
    }
  }
  if (!start) return null
  const child = spawn(process.execPath, [bin, "serve", "--dir", root], { stdio: "ignore", detached: true })
  child.unref()
  for (let attempt = 0; attempt < 50; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    const state = running(root)
    if (state && state.pid === child.pid) {
      try {
        await request(state, "list")
        return state
      } catch {
        // Not listening yet.
      }
    }
  }
  throw new Error("The local server did not start.")
}

const tools = {
  docs({ components = [] }) {
    return { ok: true, text: docs(components) }
  },

  check({ html }) {
    const result = check(html)
    if (!result.problems.length) return { ok: true, text: "0 problems" }
    return { ok: result.errors === 0, text: `${result.problems.length} ${result.problems.length === 1 ? "problem" : "problems"}\n${formatProblems(result.problems)}` }
  },

  async show({ id, html, title, width, data, dir, open = true }) {
    const result = check(html)
    if (result.errors) {
      const count = result.problems.length
      return { ok: false, text: `${count} ${count === 1 ? "problem" : "problems"}, nothing opened. Fix and show again.\n${formatProblems(result.problems)}` }
    }
    const { root, folder } = writePage({ dir, id, html, title, width, data })
    const shown = await request(await server(root), "shown", { id, open })
    const lines = [`${id}  ${shown.url}`]
    const ready = shown.ready
    if (ready) {
      const found = [
        ...ready.undefined.map((tag) => `<${tag}> never became a component.`),
        ...(ready.unnamed.length ? [`${ready.unnamed.length} controls have no label the agent or a screen reader can use: ${ready.unnamed.join(", ")}. Wrap each in a label or a ui-field.`] : []),
        ...ready.errors.map((message) => `Script error: ${message}`),
      ]
      const count = found.length + result.problems.length
      lines.push(`${shown.how}, ${ready.components} ${ready.components === 1 ? "component" : "components"}, ${count} ${count === 1 ? "problem" : "problems"}`)
      lines.push(...found)
    } else {
      lines.push(shown.how === "served" ? "served, not opened in a browser" : `${shown.how}, but the page has not reported back yet`)
    }
    if (result.problems.length) lines.push(formatProblems(result.problems))
    lines.push(`files  ${dir ? folder : relative(process.cwd(), folder)}  (a static folder; deploy it as it is)`)
    return { ok: true, text: lines.join("\n") }
  },

  async wait({ id, timeout, dir }) {
    const state = await server(rootDir(dir), { start: false })
    if (!state) return { ok: false, text: `Nothing is being served. Show "${id}" first.` }
    const { answer, open } = await request(state, "wait", { id, timeout })
    if (answer) return { ok: true, text: JSON.stringify(answer, null, 2) }
    return { ok: true, text: open ? "No answer yet. The page is still open; wait again or carry on." : "No answer yet, and no browser has the page open." }
  },

  async snapshot({ id, dir }) {
    return call({ id, dir, tool: "snapshot" })
  },

  async act({ id, steps, dir }) {
    return call({ id, dir, tool: "act", input: { steps } })
  },

  async list({ dir }) {
    const state = await server(rootDir(dir), { start: false })
    if (!state) return { ok: true, text: "Nothing is being served." }
    const { pages } = await request(state, "list")
    return { ok: true, text: pages.map((page) => `${page.id}  ${page.url}${page.open ? "  open" : ""}`).join("\n") || "No pages yet." }
  },

  async stop({ dir }) {
    const state = await server(rootDir(dir), { start: false })
    if (state) await request(state, "stop")
    return { ok: true, text: state ? "Stopped." : "Nothing was running." }
  },
}

async function call({ id, dir, tool, input }) {
  const state = await server(rootDir(dir), { start: false })
  if (!state) return { ok: false, text: `Nothing is being served. Show "${id}" first.` }
  const answer = await request(state, "call", { id, tool, input })
  if (answer.error) return { ok: false, text: answer.error }
  return { ok: answer.result?.ok !== false, text: JSON.stringify(answer.result, null, 2) }
}

export { tools }
