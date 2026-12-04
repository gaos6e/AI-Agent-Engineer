import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parse } from "yaml"
import { NANOBOT_BASELINE } from "../config/nanobot-baseline.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const PREFIX = "examples/nanobot/"
const SOURCE_PREFIX = "https://github.com/HKUDS/nanobot/blob/"

async function files(root, relative = "") {
  const result = new Map()
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "__pycache__") continue
    const key = path.posix.join(relative, entry.name)
    if (entry.isDirectory()) {
      for (const [name, data] of await files(root, key)) result.set(name, data)
    } else result.set(key, await readFile(path.join(root, key)))
  }
  return result
}

function metadata(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown)
  if (!match) throw new Error("Nanobot page is missing frontmatter")
  return parse(match[1])
}

export function assertNanobotLearning({ chinese, english, baseline = NANOBOT_BASELINE, publicationSnapshot = false }) {
  const cnPages = new Map([...chinese].filter(([name]) => name.endsWith(".md")))
  const enPages = new Map([...english].filter(([name]) => name.endsWith(".md")))
  const mapped = new Set()
  for (const [name, bytes] of enPages) {
    const markdown = bytes.toString("utf8")
    const meta = metadata(markdown)
    const key = meta.translation_key
    if (meta.lang !== "en" || typeof key !== "string" || !key.startsWith(PREFIX)) {
      throw new Error(`Invalid nanobot English mapping: ${name}`)
    }
    const cnName = key.slice(PREFIX.length)
    const cn = cnPages.get(cnName)
    if (!cn || mapped.has(cnName)) throw new Error(`Missing or duplicate nanobot counterpart: ${name}`)
    const normalized = cn.toString("utf8").replaceAll("\r\n", "\n")
    const hash = createHash("sha256").update(normalized).digest("hex")
    if (hash !== meta.translation_source_hash) throw new Error(`Stale nanobot translation: ${name}`)
    mapped.add(cnName)
  }
  if (mapped.size !== cnPages.size) throw new Error("Nanobot Chinese pages lack English counterparts")
  for (const [locale, pages] of [["zh-CN", cnPages], ["en", enPages]]) {
    for (const [name, bytes] of pages) {
      const markdown = bytes.toString("utf8")
      if (String(metadata(markdown).nanobot_version) !== baseline.version) {
        throw new Error(`Stale nanobot page baseline: ${locale}/${name}`)
      }
      for (const match of markdown.matchAll(/https:\/\/github\.com\/HKUDS\/nanobot\/blob\/([^/\s)<>]+)\//g)) {
        if (match[1] !== baseline.commit) throw new Error(`Unpinned nanobot source: ${locale}/${name}`)
      }
      if (/\[\[example\/nanobot\/learning-/.test(markdown) ||
          (!publicationSnapshot && /\[\[examples\/nanobot\//.test(markdown))) {
        throw new Error(`Nanobot link does not resolve in Obsidian: ${locale}/${name}`)
      }
      if (publicationSnapshot) {
        for (const match of markdown.matchAll(/\[\[examples\/nanobot\/([^\]\n|#]+)(?:[^\]\n]*)\]\]/g)) {
          const target = match[1].replace(/\\$/, "").replace(/\.md$/, "") + ".md"
          if (!pages.has(target)) throw new Error(`Unresolved nanobot snapshot link: ${locale}/${name} -> ${target}`)
        }
      }
    }
  }
  const resources = [...chinese].filter(([name]) => name.startsWith("examples/") && !name.endsWith(".md"))
  const enResources = [...english].filter(([name]) => name.startsWith("examples/") && !name.endsWith(".md"))
  if (resources.length !== enResources.length) throw new Error("Nanobot resource inventory differs by language")
  for (const [name, data] of resources) {
    if (!english.get(name)?.equals(data)) throw new Error(`Nanobot resource differs by language: ${name}`)
  }
  for (const map of [chinese, english]) {
    const lock = JSON.parse(map.get("examples/version-lock.json").toString("utf8"))
    if (lock.commit !== baseline.commit || lock.version !== baseline.version) throw new Error("Nanobot version lock differs")
    const plugin = map.get("examples/text-stats-tool-plugin/pyproject.toml").toString("utf8")
    if (!plugin.includes(`nanobot-ai==${baseline.version}`)) throw new Error("Nanobot plugin dependency is stale")
  }
  return { pagesPerLanguage: cnPages.size, resourcesPerLanguage: resources.length }
}

export async function checkNanobotLearning({ root = ROOT, sourceRoot } = {}) {
  const courseRoot = path.join(root, "content/example-projects")
  const [chinese, english] = await Promise.all([
    files(path.join(courseRoot, "zh-CN/nanobot")), files(path.join(courseRoot, "en/nanobot")),
  ])
  // The exporter intentionally stores rewritten public routes. Accept that
  // consistent dialect while retaining the Obsidian gate for maintenance
  // sources; mixing authored vault paths and public paths remains an error.
  const pageTexts = [...chinese, ...english]
    .filter(([name]) => name.endsWith(".md"))
    .map(([, bytes]) => bytes.toString("utf8"))
  const hasVaultLinks = pageTexts.some((text) => /\[\[Knowledge\/AI Agent Engineer\/content\/example-projects\//.test(text))
  const hasPublicLinks = pageTexts.some((text) => /\[\[examples\/nanobot\//.test(text))
  const publicationSnapshot = hasPublicLinks && !hasVaultLinks
  const summary = assertNanobotLearning({ chinese, english, publicationSnapshot })
  summary.linkLayout = publicationSnapshot ? "publication-snapshot" : "maintenance-vault"
  if (sourceRoot) {
    const source = path.resolve(sourceRoot)
    for (const [relative, expected] of Object.entries(NANOBOT_BASELINE.source_sha256)) {
      const actual = createHash("sha256").update(await readFile(path.join(source, relative))).digest("hex")
      if (actual !== expected) throw new Error(`Pinned nanobot source hash differs: ${relative}`)
    }
    const audited = new Set()
    for (const bytes of chinese.values()) {
      const markdown = bytes.toString("utf8")
      for (const match of markdown.matchAll(/\[([^\]\n]+)\]\(https:\/\/github\.com\/HKUDS\/nanobot\/blob\/([a-f0-9]{40})\/([^\s)#]+)(?:#L(\d+))?\)/g)) {
        const [, label, commit, relative, anchor] = match
        if (commit !== NANOBOT_BASELINE.commit) throw new Error(`Wrong source commit: ${label}`)
        const resolved = path.resolve(source, relative)
        if (!resolved.startsWith(source + path.sep)) throw new Error(`Source path escaped root: ${relative}`)
        const code = await readFile(resolved, "utf8")
        if (anchor) {
          const line = code.split(/\r?\n/)[Number(anchor) - 1]
          const symbol = label.split("::")[1]?.split(".").at(-1)
          if (!line || (symbol && !new RegExp(`^\\s*(?:async\\s+)?(?:def|class)\\s+${symbol}\\b`).test(line))) {
            throw new Error(`Source definition anchor does not match: ${label}#L${anchor}`)
          }
        }
        audited.add(relative)
      }
    }
    summary.sourceFilesChecked = audited.size
  }
  return summary
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const index = process.argv.indexOf("--source-root")
  if (index !== -1 && !process.argv[index + 1]) throw new Error("--source-root requires a path")
  console.log(JSON.stringify(await checkNanobotLearning({ sourceRoot: index === -1 ? undefined : process.argv[index + 1] }), null, 2))
}
