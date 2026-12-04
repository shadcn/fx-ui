// Checks a fragment against the element manifest before anyone sees it.
// Returns problems with a line and column, worded so an agent can fix them in one pass.
import { assets } from "./assets.mjs"

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])
const RAW = new Set(["script", "style"])
const GLOBAL = new Set([
  "id", "class", "style", "hidden", "slot", "title", "lang", "dir", "tabindex", "role", "inert", "part",
  "for", "as-child", "debug", "popover", "draggable", "translate", "is", "autofocus", "contenteditable",
])
// Parts whose usage is shown as HTML in the reference, not as a tree.
const ALSO_WRAPS = { "ui-button": "button", "ui-input": "input", "ui-textarea": "textarea" }

function scan(html) {
  const nodes = []
  const pattern = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi
  let match
  while ((match = pattern.exec(html))) {
    if (!match[2]) {
      if (/^<!doctype/i.test(match[0])) nodes.push({ doctype: true, at: match.index })
      continue
    }
    const tag = match[2].toLowerCase()
    const attributes = []
    if (!match[1]) {
      const attributePattern = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
      let attribute
      while ((attribute = attributePattern.exec(match[3]))) {
        attributes.push({ name: attribute[1].toLowerCase(), value: attribute[2] ?? attribute[3] ?? attribute[4] ?? "" })
      }
    }
    nodes.push({ tag, close: Boolean(match[1]), attributes, at: match.index })
    if (!match[1] && RAW.has(tag)) {
      const end = html.toLowerCase().indexOf(`</${tag}`, pattern.lastIndex)
      pattern.lastIndex = end === -1 ? html.length : end
    }
  }
  return nodes
}

function place(html, at) {
  const before = html.slice(0, at)
  const line = before.split("\n").length
  return { line, column: at - before.lastIndexOf("\n") }
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = current
    }
  }
  return row[b.length]
}

function closest(word, candidates) {
  let best
  let bestDistance = Math.max(2, Math.floor(word.length / 3)) + 1
  for (const candidate of candidates) {
    const d = distance(word, candidate)
    if (d < bestDistance) {
      best = candidate
      bestDistance = d
    }
  }
  return best
}

function check(html) {
  const { elements } = assets().elements
  const tags = Object.keys(elements)
  const problems = []
  const used = new Set()
  const add = (level, at, message) => problems.push({ level, ...place(html, at), message })
  const open = []

  for (const node of scan(html)) {
    if (node.doctype) {
      add("note", node.at, "Leave out the doctype. Send only what goes inside the body.")
      continue
    }
    const { tag } = node
    if (node.close) {
      const index = open.findLastIndex((entry) => entry.tag === tag)
      if (index === -1) continue
      for (const entry of open.splice(index)) finish(entry)
      continue
    }

    if (["html", "head", "body"].includes(tag)) {
      add("note", node.at, `Leave out <${tag}>. Send only what goes inside the body.`)
      continue
    }
    if (tag === "link" && /stylesheet/i.test(node.attributes.find((a) => a.name === "rel")?.value ?? "")) {
      add("note", node.at, "Leave out the stylesheet link. The page already has the components' styles.")
    }
    const src = node.attributes.find((a) => a.name === "src")?.value ?? ""
    if (tag === "script" && /ui-sdk|web(@[^/]*)?\.js/.test(src)) {
      add("note", node.at, "Leave out the loader script. The page already defines every component it uses.")
    }

    const inTemplate = open.some((entry) => entry.tag === "template")
    const unfilled = node.attributes.find((a) => a.value.includes("{{"))
    if (unfilled && !inTemplate && tag !== "template") {
      add("warn", node.at, `${unfilled.name}="${unfilled.value}" is outside a data-each template, so it is not filled in.`)
    }

    if (tag.startsWith("ui-")) {
      const element = elements[tag]
      if (!element) {
        const suggestion = closest(tag, tags)
        add("error", node.at, `<${tag}> is not a UI SDK element.${suggestion ? ` Did you mean <${suggestion}>?` : ""}`)
      } else {
        used.add(element.entry)
        for (const attribute of node.attributes) {
          const { name } = attribute
          if (GLOBAL.has(name) || /^(data-|aria-|on)/.test(name) || element.attributes.includes(name)) continue
          const part = `${tag}-${name}`
          if (elements[part]) {
            add("error", node.at, `<${tag}> has no attribute "${name}". Put a <${part}> inside it.`)
            continue
          }
          const suggestion = closest(name, element.attributes)
          const takes = element.attributes.filter((a) => !["debug", "container", "for", "as-child"].includes(a)).slice(0, 12).join(", ")
          add("error", node.at, `<${tag}> has no attribute "${name}".${suggestion ? ` Did you mean "${suggestion}"?` : takes ? ` It takes: ${takes}.` : " It takes no attributes of its own."}`)
        }
        if (node.attributes.some((a) => a.name === "data-variant") && (elements[tag]?.wraps ?? ALSO_WRAPS[tag]) === "button") {
          add("warn", node.at, `data-variant on <${tag}> does nothing. Put it on the <button> inside.`)
        }
        const roots = element.partOf
        const hasFor = node.attributes.some((a) => a.name === "for")
        if (roots.length && !hasFor && !open.some((entry) => roots.includes(entry.tag))) {
          add("warn", node.at, `<${tag}> is a part of ${roots.map((root) => `<${root}>`).join(" or ")}. Put it inside one, or name its root with for="id".`)
        }
      }
    }

    const wraps = elements[tag]?.wraps ?? ALSO_WRAPS[tag]
    const entry = { tag, at: node.at, wraps: node.attributes.some((a) => a.name === "as-child") ? null : wraps, found: false }
    for (const ancestor of open) {
      if (ancestor.wraps === tag) ancestor.found = true
    }
    if (VOID.has(tag)) finish(entry)
    else open.push(entry)
  }
  for (const entry of open.splice(0)) finish(entry)

  function finish(entry) {
    if (entry.wraps && !entry.found) {
      add("error", entry.at, `<${entry.tag}> needs a native <${entry.wraps}> inside it, like <${entry.tag}><${entry.wraps}>${entry.wraps === "button" ? "Label</button>" : ""}</${entry.tag}>.`)
    }
  }

  problems.sort((a, b) => a.line - b.line || a.column - b.column)
  return { problems, errors: problems.filter((problem) => problem.level === "error").length, entries: [...used].sort() }
}

function formatProblems(problems) {
  return problems.map((problem) => `${String(problem.line).padStart(3)}:${String(problem.column).padEnd(3)} ${problem.message}`).join("\n")
}

export { check, formatProblems }
