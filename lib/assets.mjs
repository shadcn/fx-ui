// Where the built files live, and lazy readers for the two JSON files.
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "assets")
let cache

function assets() {
  cache ??= {
    dir: assetsDir,
    elements: JSON.parse(readFileSync(join(assetsDir, "elements.json"), "utf8")),
    docs: JSON.parse(readFileSync(join(assetsDir, "docs.json"), "utf8")),
  }
  return cache
}

export { assets, assetsDir }
