// The local server. It serves the page folders and carries messages between a page and the agent:
// what rendered, what the person submitted, and the agent's snapshot and act calls.
// It listens on this machine only, and every request has to come from this machine's own address.
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { createReadStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { extname, join, normalize, sep } from "node:path"

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
}
const IDLE_MS = 30 * 60 * 1000

function openInBrowser(url) {
  if (process.env.FX_UI_OPEN === "0") return false
  const [command, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]]
  try {
    const child = spawn(command, args, { stdio: "ignore", detached: true })
    child.on("error", () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}

async function serve({ root, port: wanted = Number(process.env.FX_UI_PORT) || 4873 }) {
  mkdirSync(root, { recursive: true })
  const token = randomBytes(16).toString("hex")
  const pages = new Map()
  let lastUsed = Date.now()
  let callId = 0

  const page = (id) => {
    if (!pages.has(id)) pages.set(id, { clients: new Set(), ready: null, readyWaiters: [], answers: [], answerWaiters: [], calls: new Map() })
    return pages.get(id)
  }
  const send = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
    res.end(JSON.stringify(body))
  }
  const read = (req) =>
    new Promise((resolve, reject) => {
      let text = ""
      req.on("data", (chunk) => {
        text += chunk
        if (text.length > 8_000_000) reject(new Error("too large"))
      })
      req.on("end", () => {
        try {
          resolve(text ? JSON.parse(text) : {})
        } catch (error) {
          reject(error)
        }
      })
      req.on("error", reject)
    })
  const waitFor = (list, ms) =>
    new Promise((resolve) => {
      const entry = { resolve }
      const timer = setTimeout(() => {
        list.splice(list.indexOf(entry), 1)
        resolve(null)
      }, ms)
      entry.resolve = (value) => {
        clearTimeout(timer)
        resolve(value)
      }
      list.push(entry)
    })
  const emit = (state, event, data) => {
    for (const client of state.clients) client.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  // The agent's side: called by the CLI and the MCP server with the token from the state file.
  const control = {
    async shown({ id, open = true }) {
      const state = page(id)
      const url = `http://localhost:${port}/${id}/`
      state.ready = null
      state.answers.length = 0
      let how = "updated"
      if (state.clients.size) {
        emit(state, "reload", {})
      } else {
        how = open && openInBrowser(url) ? "opened" : "served"
      }
      const ready = state.ready ?? (await waitFor(state.readyWaiters, how === "served" ? 1500 : 8000))
      return { url, how, ready }
    },
    async wait({ id, timeout = 120 }) {
      const state = page(id)
      const answer = state.answers.shift() ?? (await waitFor(state.answerWaiters, Math.min(Math.max(timeout, 1), 3600) * 1000))
      return { answer, open: state.clients.size > 0 }
    },
    async call({ id, tool, input }) {
      const state = page(id)
      if (!state.clients.size) return { error: `No browser has "${id}" open. Show it first, or ask the person to open http://localhost:${port}/${id}/.` }
      const call = { id: ++callId, tool, input }
      const client = [...state.clients].at(-1)
      const result = new Promise((resolve) => {
        const timer = setTimeout(() => {
          state.calls.delete(call.id)
          resolve({ error: "The page did not answer in 15 seconds." })
        }, 15000)
        state.calls.set(call.id, (value) => {
          clearTimeout(timer)
          resolve({ result: value })
        })
      })
      client.write(`event: call\ndata: ${JSON.stringify(call)}\n\n`)
      return result
    },
    list() {
      return {
        pages: readdirSync(root, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "index.html")))
          .map((entry) => ({ id: entry.name, url: `http://localhost:${port}/${entry.name}/`, open: (pages.get(entry.name)?.clients.size ?? 0) > 0 })),
      }
    },
    stop() {
      setTimeout(close, 50)
      return { stopped: true }
    },
  }

  // The page's side: same-origin requests from a page this server served.
  const fromPage = {
    hello: (state, req, res) => send(res, 200, { ui: true }),
    events(state, req, res) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" })
      res.write(": connected\n\n")
      state.clients.add(res)
      req.on("close", () => state.clients.delete(res))
    },
    async ready(state, req, res) {
      state.ready = await read(req)
      for (const waiter of state.readyWaiters.splice(0)) waiter.resolve(state.ready)
      send(res, 200, { ok: true })
    },
    async submit(state, req, res) {
      const answer = await read(req)
      const waiter = state.answerWaiters.shift()
      if (waiter) waiter.resolve(answer)
      else state.answers.push(answer)
      send(res, 200, { ok: true })
    },
    async reply(state, req, res) {
      const { id, result } = await read(req)
      state.calls.get(id)?.(result)
      state.calls.delete(id)
      send(res, 200, { ok: true })
    },
  }

  const server = createServer(async (req, res) => {
    lastUsed = Date.now()
    try {
      // Only this machine's own address may talk to the server, which keeps other websites out.
      const host = req.headers.host ?? ""
      if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host)) return send(res, 403, { error: "forbidden" })
      const origin = req.headers.origin
      if (origin && origin !== `http://${host}`) return send(res, 403, { error: "forbidden" })

      const url = new URL(req.url, `http://${host}`)
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent)

      if (parts[0] === "__ui" && parts[1] === "api") {
        if (req.headers["x-ui-token"] !== token || req.method !== "POST") return send(res, 403, { error: "forbidden" })
        const handler = control[parts[2]]
        if (!handler) return send(res, 404, { error: "unknown" })
        return send(res, 200, await handler(await read(req)))
      }
      if (parts[0] === "__ui" && parts[1] === "pages" && parts.length === 4) {
        const handler = fromPage[parts[3]]
        if (!handler || !/^[a-z0-9][a-z0-9-]*$/.test(parts[2])) return send(res, 404, { error: "unknown" })
        if (parts[3] !== "hello" && parts[3] !== "events" && req.method !== "POST") return send(res, 405, { error: "method" })
        return handler(page(parts[2]), req, res)
      }

      if (!parts.length) {
        const list = control.list().pages.map((entry) => `<li><a href="/${entry.id}/">${entry.id}</a></li>`).join("")
        res.writeHead(200, { "content-type": TYPES[".html"] })
        return res.end(`<!doctype html><meta charset="utf-8"><title>Pages</title><ul>${list}</ul>`)
      }
      if (parts.length === 1 && !url.pathname.endsWith("/")) {
        res.writeHead(302, { location: `/${parts[0]}/` })
        return res.end()
      }
      const file = normalize(join(root, ...parts, url.pathname.endsWith("/") ? "index.html" : ""))
      if (!file.startsWith(root + sep) || parts.some((part) => part.startsWith(".")) || !existsSync(file) || !statSync(file).isFile()) {
        res.writeHead(404, { "content-type": "text/plain" })
        return res.end("Not found")
      }
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" })
      createReadStream(file).pipe(res)
    } catch (error) {
      send(res, 500, { error: String(error?.message ?? error) })
    }
  })

  const listen = (candidate) =>
    new Promise((resolve, reject) => {
      server.once("error", reject)
      server.listen(candidate, "127.0.0.1", () => {
        server.off("error", reject)
        resolve(server.address().port)
      })
    })
  let port
  try {
    port = await listen(wanted)
  } catch {
    port = await listen(0)
  }

  const stateFile = join(root, ".server.json")
  writeFileSync(stateFile, JSON.stringify({ port, pid: process.pid, token }), { mode: 0o600 })
  const idle = setInterval(() => {
    const busy = [...pages.values()].some((state) => state.clients.size || state.answerWaiters.length)
    if (!busy && Date.now() - lastUsed > IDLE_MS) close()
  }, 60_000)
  idle.unref()

  function close() {
    rmSync(stateFile, { force: true })
    for (const state of pages.values()) for (const client of state.clients) client.end()
    server.close()
    server.closeAllConnections?.()
    clearInterval(idle)
  }
  process.on("SIGTERM", () => {
    close()
    process.exit(0)
  })

  return { port, token, close }
}

export { serve }
