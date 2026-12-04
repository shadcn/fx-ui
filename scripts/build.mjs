// Builds everything the tool serves into assets/:
//   app/         the page runtime, the agent bridge and one file per component
//   ui.css       the components' default look plus the page layer
//   elements.json  every tag, its attributes and where it belongs, for the checker
//   docs.json    the component reference, cut into one section per component
import { rolldown } from "rolldown"
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(import.meta.url)
const webDir = dirname(require.resolve("@ui-sdk/web/package.json"))
const webPackage = JSON.parse(readFileSync(join(webDir, "package.json"), "utf8"))
const assets = join(root, "assets")

rmSync(assets, { recursive: true, force: true })
mkdirSync(join(assets, "app"), { recursive: true })

// Components the loader can fetch: every entry of @ui-sdk/web that defines elements.
const manifest = JSON.parse(readFileSync(join(webDir, "custom-elements.json"), "utf8"))
const entries = [...new Set(manifest.modules.map((module) => module.path.match(/entries\/(.+)\.js$/)?.[1]).filter(Boolean))].sort()

const input = { ui: join(root, "src/runtime.js") }
for (const entry of entries) {
  input[`c/${entry}`] = `@ui-sdk/web/${entry}`
}

const bundle = await rolldown({
  input,
  platform: "browser",
  transform: { define: { __UI_ENTRIES__: JSON.stringify(entries), __UI_VERSION__: JSON.stringify(webPackage.version) } },
})
await bundle.write({
  dir: join(assets, "app"),
  format: "esm",
  entryFileNames: "[name].js",
  chunkFileNames: "chunks/[name]-[hash].js",
  minify: true,
})

// One stylesheet: components in their own layer, the page layer above it, the agent's own styles above both.
const webCss = readFileSync(join(webDir, "browser/web.css"), "utf8")
const pageCss = readFileSync(join(root, "src/page.css"), "utf8")
writeFileSync(join(assets, "ui.css"), `@layer ui-sdk, ui-page;\n${webCss}\n@layer ui-page {\n${pageCss}\n}\n`)

// The checker's view of every element.
const natives = new Set(["button", "input", "textarea", "a", "label", "fieldset", "legend", "img", "h3"])
const elements = {}
for (const module of manifest.modules) {
  const entry = module.path.match(/entries\/(.+)\.js$/)?.[1]
  for (const declaration of module.declarations ?? []) {
    if (!declaration.tagName) continue
    const description = declaration.description ?? ""
    const partOf = [...(description.match(/Part of ([^.]+)\./)?.[1] ?? "").matchAll(/<(ui-[a-z-]+)>/g)].map((match) => match[1])
    elements[declaration.tagName] = {
      entry,
      attributes: (declaration.attributes ?? []).map((attribute) => attribute.name),
      partOf,
      wraps: null,
    }
  }
}
// A part "wraps" a native element when every time it shows up in a composition tree, that element is its first child.
const wrapsSeen = {}
for (const module of manifest.modules) {
  for (const declaration of module.declarations ?? []) {
    const tree = (declaration.description ?? "").match(/```text\n([\s\S]*?)```/)?.[1]
    if (!tree) continue
    const lines = tree.split("\n").filter(Boolean).map((line) => {
      const at = line.search(/[a-z]/)
      return { depth: at / 4, name: line.slice(at).trim() }
    })
    lines.forEach((line, index) => {
      if (!elements[line.name]) return
      const child = lines[index + 1]
      const native = child && child.depth === line.depth + 1 && natives.has(child.name) ? child.name : null
      ;(wrapsSeen[line.name] ??= []).push(native)
    })
  }
}
for (const [tag, seen] of Object.entries(wrapsSeen)) {
  if (seen.every((native) => native && native === seen[0]) && ["button", "input", "textarea"].includes(seen[0])) {
    elements[tag].wraps = seen[0]
  }
}
writeFileSync(join(assets, "elements.json"), JSON.stringify({ version: webPackage.version, entries, elements }))

// The reference, one section per component.
const reference = readFileSync(join(webDir, "docs/components.md"), "utf8")
const [head, ...sections] = reference.split(/^### \[/m)
const rules = head.slice(head.indexOf("## How They Work"), head.indexOf("## Components")).trim()
const components = sections.map((section) => {
  const name = section.slice(0, section.indexOf("]"))
  const body = section.slice(section.indexOf("\n")).trim()
  return { name, slug: name.toLowerCase().replace(/\s+/g, "-"), summary: body.split("\n")[0], body }
})
writeFileSync(join(assets, "docs.json"), JSON.stringify({ version: webPackage.version, rules, components }))

cpSync(join(root, "src/page.css"), join(assets, "page.css"))
console.log(`built ${entries.length} component entries, ${Object.keys(elements).length} elements, ${components.length} reference sections for @ui-sdk/web ${webPackage.version}`)
