// The component reference, a little at a time: an index first, then only the sections asked for.
import { assets } from "./assets.mjs"

const PAGE_RULES = `## Write a Page

Send only what goes inside the body: no doctype, head, loader script or stylesheet. Plain elements already read well: h1, h2, p, ul, table, form, small, code, pre, hr. A p right after the h1 is the page's subtitle.

Layout classes: \`stack\` (column), \`row\` (wraps, centered), \`spread\` (two ends of a row), \`end\` (right aligned), \`grid\` (equal columns that wrap), \`card\` (bordered box), \`scroll\` (around a wide table), \`muted\`, \`mono\`, \`stat\` (a strong number over a span), \`tag\` with data-tone="good|warn|bad|info", and \`num\` on a right-aligned th or td.

To get an answer back, put the controls in one form, give each a \`name\`, and end with a submit button: \`<ui-button><button type="submit" name="action" value="save" data-variant="solid">Save Changes</button></ui-button>\`. The agent receives the button's value and every named control's value. Button text is Title Case, with no icons.

Data: pass JSON beside the fragment and repeat a row with \`<template data-each="rows"><tr><td>{{name}}</td></tr></template>\`. \`{{a.b}}\` reads a nested field and \`{{.}}\` the item itself.

Filters need no script. Put \`data-row\` on each repeated row with the fields to filter by as data attributes, like \`<tr data-row data-status="{{status}}">\`. A control with \`data-filter="status"\` keeps the rows whose \`data-status\` is its value, and an empty value or \`all\` keeps every row. A switch or checkbox with \`data-filter\` and a \`value\` filters only while it is on. An input with \`data-search\` keeps the rows whose text has every word typed. An element with \`data-count\` shows how many rows are left, and one with \`data-empty\` shows only when none are.`

function find(name) {
  const { components } = assets().docs
  const wanted = name.toLowerCase().replace(/^ui-/, "").replace(/[\s_]+/g, "-")
  return (
    components.find((component) => component.slug === wanted) ??
    components.find((component) => component.slug === wanted.replace(/s$/, "")) ??
    components.find((component) => wanted.startsWith(`${component.slug}-`))
  )
}

function docs(names = []) {
  const { components, rules, version } = assets().docs
  if (!names.length) {
    const index = components.map((component) => `- ${component.slug}: ${component.summary}`).join("\n")
    return `# UI SDK web components (@ui-sdk/web ${version})\n\n${PAGE_RULES}\n\n${rules}\n\n## Components\n\nAsk for the ones you need by name, like \`docs select switch\`, to get their tags and attributes.\n\n${index}\n`
  }
  const sections = []
  const missing = []
  for (const name of names) {
    const component = find(name)
    if (component) sections.push(`### ${component.name}\n\n${component.body}`)
    else missing.push(name)
  }
  return `${sections.join("\n\n")}${missing.length ? `\n\nNo component named ${missing.join(", ")}. Run docs with no names for the index.` : ""}\n`
}

export { docs }
