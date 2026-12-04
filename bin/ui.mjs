#!/usr/bin/env node
// fx-ui: show a person a page built with UI SDK web components, from one HTML fragment.
import { readFileSync } from "node:fs"
import { basename } from "node:path"
import { runMcp } from "../lib/mcp.mjs"
import { rootDir } from "../lib/pages.mjs"
import { serve } from "../lib/server.mjs"
import { tools } from "../lib/tools.mjs"

const HELP = `fx-ui: show a page built with UI SDK web components

  fx-ui docs [component...]        how to write a page and the component index, or only the named components
  fx-ui show <file|-> [--id name]  check a fragment, serve it and open it in the browser
          [--data file.json] [--title text] [--wide] [--no-open] [--wait]
  fx-ui check <file|->             check a fragment without showing it
  fx-ui wait <id> [--timeout s]    print what the person submits, as JSON
  fx-ui snapshot <id>              print every control on the open page with its label, value and actions
  fx-ui act <id> '<steps json>'    run steps on the open page, like [{"ref":"Email","action":"setValue","args":["a@b.co"]}]
  fx-ui list                       pages being served
  fx-ui stop                       stop the local server
  fx-ui mcp                        run as an MCP server over stdio

Pages are written to .ui/<id>/ as static files (--dir or FX_UI_DIR changes the folder).
`

function parse(argv) {
  const flags = {}
  const rest = []
  const valued = new Set(["id", "data", "title", "dir", "timeout", "port"])
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg.startsWith("--")) {
      const name = arg.slice(2)
      flags[name] = valued.has(name) ? argv[++index] : true
    } else {
      rest.push(arg)
    }
  }
  return { flags, rest }
}

const source = (file) => readFileSync(file === "-" ? 0 : file, "utf8")

async function main() {
  const [command, ...argv] = process.argv.slice(2)
  const { flags, rest } = parse(argv)
  const dir = flags.dir
  let result

  switch (command) {
    case "docs":
      result = tools.docs({ components: rest })
      break
    case "check":
      result = tools.check({ html: source(rest[0] ?? "-") })
      break
    case "show": {
      const file = rest[0] ?? "-"
      const id = flags.id ?? (file === "-" ? "page" : basename(file).replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-"))
      result = await tools.show({
        id,
        html: source(file),
        title: flags.title,
        width: flags.wide ? "wide" : undefined,
        data: flags.data ? JSON.parse(readFileSync(flags.data, "utf8")) : undefined,
        dir,
        open: !flags["no-open"],
      })
      if (result.ok && flags.wait) {
        process.stdout.write(`${result.text}\n`)
        result = await tools.wait({ id, timeout: Number(flags.timeout) || 600, dir })
      }
      break
    }
    case "wait":
      result = await tools.wait({ id: rest[0], timeout: Number(flags.timeout) || 600, dir })
      break
    case "snapshot":
      result = await tools.snapshot({ id: rest[0], dir })
      break
    case "act":
      result = await tools.act({ id: rest[0], steps: JSON.parse(rest[1] ?? "[]"), dir })
      break
    case "list":
      result = await tools.list({ dir })
      break
    case "stop":
      result = await tools.stop({ dir })
      break
    case "serve":
      await serve({ root: rootDir(dir), port: Number(flags.port) || undefined })
      return
    case "mcp":
      await runMcp()
      return
    default:
      process.stdout.write(HELP)
      return
  }

  process.stdout.write(`${result.text.replace(/\n$/, "")}\n`)
  process.exitCode = result.ok ? 0 : 1
}

main().catch((error) => {
  process.stderr.write(`${error?.message ?? error}\n`)
  process.exitCode = 1
})
