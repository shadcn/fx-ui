// The checker and the page writer, with no server and no browser.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { check } from "../lib/check.mjs"
import { docs } from "../lib/docs.mjs"
import { writePage } from "../lib/pages.mjs"

const example = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8")

test("the example pages have no problems", () => {
  for (const name of ["login.html", "upgrades.html", "test-run.html", "deployments.html"]) {
    assert.deepEqual(check(example(name)).problems, [], name)
  }
})

test("a wrong tag, attribute or nesting is reported with its place and a fix", () => {
  const { problems, errors } = check(example("broken.html"))
  const messages = problems.map((problem) => problem.message).join("\n")
  assert.equal(problems.length, 5)
  assert.equal(errors, 4)
  assert.match(messages, /<ui-switch-thum> is not a UI SDK element\. Did you mean <ui-switch-thumb>\?/)
  assert.match(messages, /<ui-select> has no attribute "label"\. Put a <ui-select-label> inside it\./)
  assert.match(messages, /<ui-select-trigger> needs a native <button> inside it/)
  assert.match(messages, /<ui-select-item> has no attribute "selected"/)
  assert.match(messages, /<ui-dialog-title> is a part of <ui-dialog>/)
  assert.ok(problems.every((problem) => problem.line > 0 && problem.column > 0))
})

test("a variant on the wrapper is pointed at the button inside", () => {
  const { problems, errors } = check('<ui-button data-variant="solid"><button>Save</button></ui-button>')
  assert.equal(errors, 0)
  assert.match(problems[0].message, /Put it on the <button> inside/)
})

test("docs gives the index first and one section per name after", () => {
  assert.match(docs(), /## Write a Page[\s\S]+## Components[\s\S]+- switch:/)
  const section = docs(["switch"])
  assert.match(section, /^### Switch/)
  assert.doesNotMatch(section, /### Select/)
  assert.match(docs(["nope"]), /No component named nope/)
})

test("a page is a folder that stands on its own", () => {
  const dir = mkdtempSync(join(tmpdir(), "fx-ui-"))
  try {
    const { folder } = writePage({ dir, id: "hello", html: "<h1>Hello There</h1>", data: { rows: ["<a>"] } })
    const html = readFileSync(join(folder, "index.html"), "utf8")
    assert.match(html, /<title>Hello There<\/title>/)
    assert.match(html, /href="ui\.css"/)
    assert.match(html, /src="app\/ui\.js"/)
    assert.ok(html.includes('{"rows":["\\u003ca>"]}'))
    assert.ok(existsSync(join(folder, "ui.css")))
    assert.ok(existsSync(join(folder, "app", "ui.js")))
    assert.throws(() => writePage({ dir, id: "../up", html: "<p></p>" }), /not a usable page id/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
