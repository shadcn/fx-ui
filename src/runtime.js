// What every page loads. It fills data templates, defines the components the page uses,
// and, when the page is served by the local tool, connects it to the agent:
// the page reports what rendered, sends what the person submits, and runs the agent's steps.
// On any other host (a deployed copy, a file) it stays a plain static page.
import { agent } from "./agent-first.js"

const entries = __UI_ENTRIES__
const pageId = document.querySelector('meta[name="ui-page"]')?.content ?? ""
const errors = []

addEventListener("error", (event) => errors.push(String(event.message)))
addEventListener("unhandledrejection", (event) => errors.push(String(event.reason?.message ?? event.reason)))

// Data templates: <template data-each="rows"> repeats its content once per item, with {{field}} filled in.

function readPath(scope, path) {
  if (path === ".") return scope
  return path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), scope)
}

function fill(text, scope) {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path) => {
    const value = readPath(scope, path)
    return value == null ? "" : String(value)
  })
}

function fillNode(node, scope) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.data.includes("{{")) node.data = fill(node.data, scope)
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return
  if (node.localName === "template" && node.hasAttribute("data-each")) {
    expand(node, scope)
    return
  }
  for (const attribute of [...node.attributes]) {
    if (attribute.value.includes("{{")) node.setAttribute(attribute.name, fill(attribute.value, scope))
  }
  for (const child of [...node.childNodes]) fillNode(child, scope)
}

function expand(template, scope) {
  const value = readPath(scope, template.getAttribute("data-each"))
  const items = Array.isArray(value) ? value : value == null ? [] : [value]
  for (const item of items) {
    const copy = template.content.cloneNode(true)
    for (const child of [...copy.childNodes]) fillNode(child, item)
    template.before(copy)
  }
  template.remove()
}

function fillTemplates() {
  const source = document.getElementById("ui-data")
  if (!source) return
  let data
  try {
    data = JSON.parse(source.textContent)
  } catch {
    errors.push("The page's data is not valid JSON.")
    return
  }
  window.data = data
  for (const template of [...document.querySelectorAll("template[data-each]")]) {
    if (template.isConnected) expand(template, data)
  }
}

// Components: a tag's file loads the first time the tag appears.

function entryOf(tag) {
  let match
  for (const entry of entries) {
    const named = [entry, entry.replace(/s$/, "")].some((stem) => tag === `ui-${stem}` || tag.startsWith(`ui-${stem}-`))
    if (named && entry.length > (match?.length ?? 0)) match = entry
  }
  return match
}

const requested = new Map()

function load(node) {
  if (!(node instanceof Element)) return
  for (const element of [node, ...node.querySelectorAll("*")]) {
    const tag = element.localName
    if (!tag.startsWith("ui-") || customElements.get(tag)) continue
    const entry = entryOf(tag)
    if (!entry || requested.has(entry)) continue
    requested.set(entry, import(new URL(`./c/${entry}.js`, import.meta.url).href).catch((error) => errors.push(`${entry} did not load: ${error.message}`)))
  }
}

// What the person submits, as plain JSON.

function valuesOf(form, submitter) {
  const values = {}
  const data = submitter?.name ? new FormData(form, submitter) : new FormData(form)
  for (const key of new Set(data.keys())) {
    if (submitter?.name === key) continue
    const all = data.getAll(key).map((value) => (typeof value === "string" ? value : value.name))
    values[key] = all.length > 1 ? all : all[0]
  }
  // Switches and checkboxes read better as true and false, and a group of checkboxes as a list.
  for (const control of form.querySelectorAll("ui-switch[name], ui-checkbox[name]")) {
    const name = control.getAttribute("name")
    if (control.localName === "ui-checkbox" && control.hasAttribute("value")) {
      if (!Array.isArray(values[name])) values[name] = values[name] == null ? [] : [values[name]]
    } else {
      values[name] = control.checked === true
    }
  }
  return values
}

function notice(text) {
  let chip = document.getElementById("ui-notice")
  if (!chip) {
    chip = document.createElement("div")
    chip.id = "ui-notice"
    chip.setAttribute("role", "status")
    chip.setAttribute("data-agent-hidden", "")
    document.body.append(chip)
  }
  chip.textContent = text
  chip.hidden = false
  clearTimeout(notice.timer)
  notice.timer = setTimeout(() => (chip.hidden = true), 6000)
}

// Filters: a control with data-filter="field" keeps the rows whose data-field is its value,
// an input with data-search keeps the rows whose text holds every word typed,
// and an element with data-count shows how many rows are left. Nothing here needs a script on the page.

function valueOf(control) {
  if (control.localName === "ui-switch" || control.localName === "ui-checkbox") {
    return control.checked === true ? (control.getAttribute("value") ?? "true") : ""
  }
  const value = control.value ?? control.querySelector("input, select")?.value ?? ""
  return Array.isArray(value) ? value.map(String) : String(value ?? "")
}

function applyFilters() {
  const rows = document.querySelectorAll("[data-row]")
  if (!rows.length) return
  const filters = [...document.querySelectorAll("[data-filter]")].map((control) => [control.getAttribute("data-filter"), valueOf(control)])
  const words = [...document.querySelectorAll("[data-search]")].flatMap((control) => String(valueOf(control)).toLowerCase().split(/\s+/)).filter(Boolean)
  let shown = 0
  for (const row of rows) {
    const text = words.length ? row.textContent.toLowerCase() : ""
    const keep =
      filters.every(([field, value]) => {
        const have = row.getAttribute(`data-${field}`) ?? ""
        if (Array.isArray(value)) return !value.length || value.includes(have)
        return value === "" || value === "all" || value === have
      }) && words.every((word) => text.includes(word))
    row.hidden = !keep
    if (keep) shown++
  }
  for (const count of document.querySelectorAll("[data-count]")) count.textContent = String(shown)
  for (const empty of document.querySelectorAll("[data-empty]")) empty.hidden = shown > 0
}

let filtering = false
function filterSoon() {
  if (filtering) return
  filtering = true
  // A change event fires before the control's value settles, so read it on the next frame.
  requestAnimationFrame(() => {
    filtering = false
    applyFilters()
  })
}

for (const type of ["valuechange", "checkedchange", "input", "change"]) {
  document.addEventListener(type, filterSoon, { capture: true })
}

// The connection to the local tool.

const api = (path) => `/__ui/pages/${encodeURIComponent(pageId)}/${path}`

async function post(path, body) {
  await fetch(api(path), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
}

async function settled() {
  await Promise.all(requested.values())
  const pending = [...new Set([...document.querySelectorAll("*")].map((element) => element.localName))]
    .filter((tag) => tag.startsWith("ui-") && !customElements.get(tag))
    .map((tag) => Promise.race([customElements.whenDefined(tag), new Promise((resolve) => setTimeout(resolve, 3000))]))
  await Promise.all(pending)
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
}

async function report() {
  await settled()
  const snapshot = await agent.snapshot()
  const controls = snapshot.filter((item) => item.component !== "more")
  await post("ready", {
    components: controls.length,
    unnamed: controls.filter((item) => !item.label).map((item) => item.component),
    undefined: [...new Set([...document.querySelectorAll(":not(:defined)")].map((element) => element.localName))],
    errors,
  })
}

async function connect() {
  if (!pageId) return false
  try {
    const hello = await fetch(api("hello"))
    if (!hello.ok || (await hello.json()).ui !== true) return false
  } catch {
    return false
  }

  const events = new EventSource(api("events"))
  events.addEventListener("reload", () => location.reload())
  events.addEventListener("call", async (event) => {
    const { id, tool, input } = JSON.parse(event.data)
    let result
    try {
      await settled()
      result = tool === "act" ? await agent.act(input) : tool === "query" ? await agent.query(input) : await agent.snapshot()
      if (tool === "act") applyFilters()
    } catch (error) {
      result = { ok: false, error: { message: String(error?.message ?? error) } }
    }
    await post("reply", { id, result })
  })

  document.addEventListener("submit", async (event) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement) || event.defaultPrevented) return
    event.preventDefault()
    const submitter = event.submitter
    const action = submitter?.value || submitter?.textContent?.trim() || "submit"
    try {
      await post("submit", { action, values: valuesOf(form, submitter) })
      notice("Sent to your agent.")
    } catch {
      notice("Could not reach your agent. Is it still running?")
    }
  })

  await report()
  return true
}

fillTemplates()
load(document.documentElement)
new MutationObserver((records) => {
  for (const record of records) for (const node of record.addedNodes) load(node)
}).observe(document.documentElement, { childList: true, subtree: true })

settled().then(applyFilters)
const connected = await connect()
if (!connected) {
  // A copy with no agent behind it: a form with no address of its own has nowhere to send its answer.
  document.addEventListener("submit", (event) => {
    const form = event.target
    if (form instanceof HTMLFormElement && !form.hasAttribute("action")) {
      event.preventDefault()
      notice("This copy of the page is not connected to an agent, so nothing was sent.")
    }
  })
}

window.ui = { agent, connected, version: __UI_VERSION__ }
