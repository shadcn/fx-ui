// The whole loop in a real browser: show, snapshot, act, filters, submit and wait.
// Needs Playwright's Chromium: npx playwright install chromium
import assert from "node:assert/strict"
import { createReadStream, existsSync, mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { extname, join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { tools } from "../lib/tools.mjs"

const playwright = await import("playwright").catch(() => null)
const skip = playwright ? false : "Playwright is not installed"
const examples = fileURLToPath(new URL("../examples/", import.meta.url))
const dir = join(mkdtempSync(join(tmpdir(), "fx-ui-")), ".ui")
const example = async (name) => (await import("node:fs/promises")).readFile(join(examples, name), "utf8")
let browser

async function open(url, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, ...options })
  const page = await context.newPage()
  page.problems = []
  page.on("pageerror", (error) => page.problems.push(error.message))
  page.on("console", (message) => message.type() === "error" && page.problems.push(message.text()))
  await page.goto(url)
  await page.waitForFunction(() => window.ui !== undefined)
  return page
}

async function show(id) {
  const result = await tools.show({ dir, id, open: false, html: await example(`${id}.html`), data: JSON.parse(await example(`${id}.json`)), width: "wide" })
  assert.equal(result.ok, true, result.text)
  return result.text.match(/http:\S+/)[0]
}

before(async () => {
  process.env.FX_UI_OPEN = "0"
  if (playwright) browser = await playwright.chromium.launch()
})

after(async () => {
  await browser?.close()
  await tools.stop({ dir })
  rmSync(join(dir, ".."), { recursive: true, force: true })
})

test("the agent reads a page, changes it, and gets the person's answer", { skip }, async () => {
  const page = await open(await show("upgrades"))
  assert.equal(await page.evaluate(() => window.ui.connected), true)

  const snapshot = JSON.parse((await tools.snapshot({ dir, id: "upgrades" })).text)
  const box = snapshot.find((item) => item.label === "typescript")
  assert.equal(box.component, "checkbox")
  assert.equal(box.checked, false)

  const acted = await tools.act({ dir, id: "upgrades", steps: [{ ref: "typescript", action: "setChecked", args: [true] }] })
  assert.equal(acted.ok, true, acted.text)
  const wrong = await tools.act({ dir, id: "upgrades", steps: [{ ref: "typescript", action: "check" }] })
  assert.equal(wrong.ok, false)

  const answer = tools.wait({ dir, id: "upgrades", timeout: 20 })
  await page.locator('button[type="submit"]').click()
  const { action, values } = JSON.parse((await answer).text)
  assert.equal(action, "upgrade")
  assert.ok(values.packages.includes("typescript"))
  assert.equal(typeof values.split, "boolean")
  assert.deepEqual(page.problems, [])
  await page.context().close()
})

test("filters narrow the rows, by hand and from the agent", { skip }, async () => {
  const page = await open(await show("deployments"))
  const rows = () => page.evaluate(() => [...document.querySelectorAll("[data-row]")].filter((row) => !row.hidden).length)
  const count = () => page.locator("[data-count]").innerText()
  assert.equal(await rows(), 10)

  const steps = [
    { ref: "Environment", action: "setValue", args: ["production"] },
    { ref: "Status", action: "setValue", args: ["ERROR"] },
    { ref: "Branch", action: "setValue", args: ["main"] },
  ]
  assert.equal((await tools.act({ dir, id: "deployments", steps })).ok, true)
  await page.waitForFunction(() => document.querySelector("[data-count]").textContent === "2")
  assert.equal(await rows(), 2)

  await page.locator('ui-segmented-control-item[value="all"]').click()
  await page.locator('input[type="search"]').fill("zzz")
  await page.waitForFunction(() => document.querySelector("[data-count]").textContent === "0")
  assert.equal(await count(), "0")
  assert.equal(await page.evaluate(() => document.querySelector("[data-empty]").hidden), false)
  assert.deepEqual(page.problems, [])
  await page.context().close()
})

test("a page fits a phone and follows the color scheme", { skip }, async () => {
  const page = await open(await show("upgrades"), { viewport: { width: 400, height: 760 }, colorScheme: "dark" })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0)
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  assert.notEqual(background, "rgb(255, 255, 255)")
  await page.context().close()
})

test("a copy on a plain static host still works, and says nothing was sent", { skip }, async () => {
  await show("upgrades")
  const folder = join(dir, "upgrades")
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }
  const host = createServer((request, response) => {
    const file = join(folder, request.url === "/" ? "index.html" : request.url.split("?")[0])
    if (!existsSync(file)) return response.writeHead(404).end()
    response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" })
    createReadStream(file).pipe(response)
  })
  await new Promise((resolve) => host.listen(0, "127.0.0.1", resolve))
  try {
    const page = await open(`http://127.0.0.1:${host.address().port}/`)
    assert.equal(await page.evaluate(() => window.ui.connected), false)
    await page.waitForFunction(() => document.querySelectorAll(":not(:defined)").length === 0)
    await page.locator('button[type="submit"]').click()
    await page.waitForSelector("#ui-notice:not([hidden])")
    assert.match(await page.locator("#ui-notice").innerText(), /not connected to an agent/)
    await page.context().close()
  } finally {
    host.close()
  }
})
