import test from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import mermaid from "mermaid"
import { assertNanobotLearning, checkNanobotLearning } from "../scripts/check-nanobot-learning.mjs"
import { NANOBOT_BASELINE as baseline } from "../config/nanobot-baseline.mjs"

function fixture() {
  const cn = `---\nlang: zh-CN\nnanobot_version: "${baseline.version}"\n---\n\n# 学习\n`
  const hash = createHash("sha256").update(cn).digest("hex")
  const en = `---\nlang: en\nnanobot_version: "${baseline.version}"\ntranslation_key: examples/nanobot/index.md\ntranslation_source_hash: ${hash}\n---\n\n# Learning\n`
  const common = [
    ["examples/version-lock.json", Buffer.from(JSON.stringify(baseline))],
    ["examples/text-stats-tool-plugin/pyproject.toml", Buffer.from(`dependencies = ["nanobot-ai==${baseline.version}"]`)],
  ]
  return { chinese: new Map([["index.md", Buffer.from(cn)], ...common]), english: new Map([["index.md", Buffer.from(en)], ...common]) }
}

test("maintained nanobot pages and teaching resources have current bilingual contracts", async () => {
  const summary = await checkNanobotLearning()
  assert.ok(summary.pagesPerLanguage >= 50)
  assert.ok(summary.resourcesPerLanguage >= 8)
  assert.ok(["maintenance-vault", "publication-snapshot"].includes(summary.linkLayout))
})

function addChineseLink(data, target) {
  const cn = Buffer.from(data.chinese.get("index.md") + `\n[[examples/nanobot/${target}|Reference]]\n`)
  data.chinese.set("index.md", cn)
  const hash = createHash("sha256").update(cn).digest("hex")
  data.english.set("index.md", Buffer.from(data.english.get("index.md").toString()
    .replace(/translation_source_hash: [a-f0-9]+/, `translation_source_hash: ${hash}`)))
}

test("publication snapshots accept existing public routes without weakening the maintenance link gate", () => {
  const data = fixture()
  addChineseLink(data, "index")
  assert.throws(() => assertNanobotLearning(data), /does not resolve in Obsidian/)
  assertNanobotLearning({ ...data, publicationSnapshot: true })
})

test("publication snapshots reject missing local nanobot targets", () => {
  const data = fixture()
  addChineseLink(data, "missing-page")
  assert.throws(() => assertNanobotLearning({ ...data, publicationSnapshot: true }), /Unresolved nanobot snapshot link/)
})

test("Chinese revisions require an updated English source hash", () => {
  const data = fixture()
  data.chinese.set("index.md", Buffer.from(data.chinese.get("index.md") + "\nChanged\n"))
  assert.throws(() => assertNanobotLearning(data), /Stale nanobot translation/)
})

test("English source links must use the locked commit", () => {
  const data = fixture()
  data.english.set("index.md", Buffer.from(data.english.get("index.md") + "\n[Source](https://github.com/HKUDS/nanobot/blob/main/nanobot/agent/loop.py)\n"))
  assert.throws(() => assertNanobotLearning(data), /Unpinned nanobot source/)
})

test("bilingual teaching resources cannot silently diverge", () => {
  const data = fixture()
  data.english.set("examples/version-lock.json", Buffer.from(JSON.stringify({ ...baseline, checked_on: "different" })))
  assert.throws(() => assertNanobotLearning(data), /resource differs by language/)
})

test("English pages require matching nanobot API baselines", () => {
  const data = fixture()
  data.english.set("index.md", Buffer.from(data.english.get("index.md").toString().replace(`nanobot_version: "${baseline.version}"`, 'nanobot_version: "0.0.0"')))
  assert.throws(() => assertNanobotLearning(data), /Stale nanobot page baseline/)
})

test("nanobot Turn sequence diagrams parse in both languages", async () => {
  for (const locale of ["zh-CN", "en"]) {
    const root = new URL(`../../content/example-projects/${locale}/nanobot/`, import.meta.url)
    const paths = []
    const directory = (await readdir(root)).find((name) => name.startsWith("03-"))
    paths.push(`${directory}/${(await readdir(new URL(`${directory}/`, root))).find((name) => name.startsWith("00-"))}`)
    for (const relative of paths) {
      const markdown = await readFile(new URL(relative, root), "utf8")
      const blocks = [...markdown.matchAll(/```mermaid\r?\n([\s\S]*?)\r?\n```/g)]
      assert.equal(blocks.length, 1, `Missing main diagram: ${locale}/${relative}`)
      await mermaid.parse(blocks[0][1])
    }
  }
})
