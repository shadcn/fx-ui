// Turns a checked fragment into a page on disk. A page is a plain static folder:
// index.html plus the files it loads, all by relative path, so the folder can be served,
// zipped or deployed as it is.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { assetsDir } from "./assets.mjs"

const ID = /^[a-z0-9][a-z0-9-]{0,62}$/

function rootDir(dir) {
  return resolve(dir ?? process.env.FX_UI_DIR ?? ".ui")
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
}

function titleOf(fragment, id) {
  const heading = fragment.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, "").trim()
  return heading || id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

// A fragment sent as a whole document still works: only its body and its styles are kept.
function bodyOf(html) {
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1]
  if (body == null) return html.replace(/<!doctype[^>]*>/i, "")
  const styles = [...html.matchAll(/<style[^>]*>[\s\S]*?<\/style>/gi)].map((match) => match[0]).filter((style) => !body.includes(style))
  return `${styles.join("\n")}\n${body}`
}

function documentFor({ id, fragment, title, width, data }) {
  const dataScript =
    data === undefined ? "" : `<script type="application/json" id="ui-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>\n`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="ui-page" content="${escapeHtml(id)}">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="ui.css">
<script type="module" src="app/ui.js"></script>
</head>
<body>
${dataScript}<main class="ui-page"${width === "wide" ? ' data-width="wide"' : ""}>
${fragment.trim()}
</main>
</body>
</html>
`
}

function writePage({ dir, id, html, title, width, data }) {
  if (!ID.test(id)) {
    throw new Error(`"${id}" is not a usable page id. Use lowercase letters, digits and hyphens, like "upgrade-plan".`)
  }
  const root = rootDir(dir)
  const folder = join(root, id)
  const fragment = bodyOf(html)
  mkdirSync(folder, { recursive: true })
  // The shared files are copied once per page, so each folder stands on its own.
  const stamp = join(folder, "app", "version.txt")
  const version = readFileSync(join(assetsDir, "elements.json"), "utf8").match(/"version":"([^"]+)"/)?.[1] ?? ""
  if (!existsSync(stamp) || readFileSync(stamp, "utf8") !== version) {
    cpSync(join(assetsDir, "app"), join(folder, "app"), { recursive: true })
    writeFileSync(stamp, version)
  }
  cpSync(join(assetsDir, "ui.css"), join(folder, "ui.css"))
  writeFileSync(join(folder, "index.html"), documentFor({ id, fragment, title: title || titleOf(fragment, id), width, data }))
  return { root, folder }
}

export { rootDir, writePage }
