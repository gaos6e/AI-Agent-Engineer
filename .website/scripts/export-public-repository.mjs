import { execFile } from "node:child_process"
import { cp, lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { pathToFileURL } from "node:url"
import {
  GENERATED_ROOT,
  WEBSITE_ROOT,
  prepareContent,
} from "./prepare-content.mjs"
import {
  DEFAULT_LOCALE,
  SITE_LOCALE_IDS,
  contentRootFor,
  manifestPathFor,
} from "../config/site-locales.mjs"
import { repositoryPathForPublishedPath } from "../config/content-layout.mjs"
import { ALLOWED_WORKFLOW_FILES, scanPublicRepository } from "./scan-public-repository.mjs"
import { validateFreshnessContract } from "./check-freshness.mjs"

const execFileAsync = promisify(execFile)
const PROJECT_ROOT = path.resolve(WEBSITE_ROOT, "..")
const EXPORT_ROOT = path.join(WEBSITE_ROOT, ".cache")
const EXPECTED_REMOTE = /(?:github\.com[/:])gaos6e\/AI-Agent-Engineer(?:\.git)?$/i
const WEBSITE_EXPORT_PATHS = [
  "config",
  "legal",
  "overlay",
  "scripts",
  "tests",
  ".gitignore",
  "DESIGN.md",
  "package-lock.json",
  "package.json",
  "PUBLISHING.md",
  "quartz.version.json",
]
const RAW_PUBLIC_RESOURCE_PATHS = [
  "content/example-resources/zh-CN/Agent Skills/examples/text-statistics/SKILL.md",
  "content/example-resources/en/agent-skills/examples/text-statistics/SKILL.md",
]

function assertInside(parent, child, label) {
  const relative = path.relative(parent, child)
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`${label} must be a child of ${parent}`)
  }
}

async function exists(target) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

async function assertPublicationClone(destination) {
  assertInside(EXPORT_ROOT, destination, "Export destination")
  const exportRootMetadata = await lstat(EXPORT_ROOT)
  const destinationMetadata = await lstat(destination)
  if (exportRootMetadata.isSymbolicLink() || destinationMetadata.isSymbolicLink()) {
    throw new Error("Export root and destination must not be symbolic links or junctions")
  }
  if (!exportRootMetadata.isDirectory() || !destinationMetadata.isDirectory()) {
    throw new Error("Export root and destination must be directories")
  }
  const exportRootReal = await realpath(EXPORT_ROOT)
  const destinationReal = await realpath(destination)
  assertInside(exportRootReal, destinationReal, "Real export destination")
  if (!await exists(path.join(destination, ".git"))) {
    throw new Error("Export destination must already be a Git clone")
  }
  const { stdout } = await execFileAsync(
    "git",
    ["config", "--get", "remote.origin.url"],
    { cwd: destination, encoding: "utf8" },
  )
  if (!EXPECTED_REMOTE.test(stdout.trim())) {
    throw new Error("Refusing to export into a clone with an unexpected origin remote")
  }
  const { stdout: topLevelOutput } = await execFileAsync(
    "git",
    ["rev-parse", "--show-toplevel"],
    { cwd: destination, encoding: "utf8" },
  )
  if (path.resolve(topLevelOutput.trim()) !== destination) {
    throw new Error("Export destination is not the root of the publication clone")
  }
  const { stdout: statusOutput } = await execFileAsync(
    "git",
    ["status", "--porcelain=v1", "--untracked-files=all"],
    { cwd: destination, encoding: "utf8" },
  )
  if (statusOutput.trim()) {
    throw new Error("Publication clone has uncommitted changes; refusing to overwrite them")
  }
}

async function resetExportWorktree(destination) {
  for (const entry of await readdir(destination, { withFileTypes: true })) {
    if (entry.name === ".git") continue
    const target = path.resolve(destination, entry.name)
    assertInside(destination, target, "Exported worktree path")
    await rm(target, { recursive: true, force: true })
  }
}

async function copyWebsiteSource(destination) {
  const target = path.join(destination, ".website")
  await mkdir(target, { recursive: true })
  for (const relative of WEBSITE_EXPORT_PATHS) {
    const source = path.join(WEBSITE_ROOT, relative)
    const output = path.join(target, relative)
    assertInside(WEBSITE_ROOT, source, "Website source path")
    assertInside(target, output, "Website export path")
    await cp(source, output, {
      recursive: true,
      force: true,
      filter: (candidate) => path.basename(candidate) !== "__pycache__" && !/\.py[cod]$/i.test(candidate),
    })
  }
}

async function copyPublicSnapshot(destination, locale, generatedPages) {
  const contentRoot = contentRootFor(GENERATED_ROOT, locale)
  const generated = new Set(generatedPages)
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const source = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        await visit(source)
        continue
      }
      if (!entry.isFile()) continue
      const relative = path.relative(contentRoot, source).split(path.sep).join("/")
      if (generated.has(relative) || relative.startsWith("_licenses/")) continue
      const repositoryRelative = repositoryPathForPublishedPath(locale, relative)
      const output = path.resolve(destination, ...repositoryRelative.split("/"))
      assertInside(destination, output, "Public snapshot destination")
      await mkdir(path.dirname(output), { recursive: true })
      await cp(source, output, { force: true })
    }
  }
  await visit(contentRoot)
}

async function copyRepositoryFiles(destination) {
  for (const relative of ALLOWED_WORKFLOW_FILES) {
    const workflowTarget = path.join(destination, ...relative.split("/"))
    await mkdir(path.dirname(workflowTarget), { recursive: true })
    await cp(path.join(PROJECT_ROOT, ...relative.split("/")), workflowTarget, { force: true })
  }
  for (const relative of ["README.md", ".gitignore", "content/README.md"]) {
    const output = path.join(destination, ...relative.split("/"))
    await mkdir(path.dirname(output), { recursive: true })
    await cp(path.join(PROJECT_ROOT, ...relative.split("/")), output, { force: true })
  }
  const supabaseTarget = path.join(destination, "supabase")
  await mkdir(supabaseTarget, { recursive: true })
  for (const relative of [".gitignore", "config.toml", "seed.sql", "README.md", "ROLLBACK.md", "migrations", "functions"]) {
    await cp(path.join(PROJECT_ROOT, "supabase", relative), path.join(supabaseTarget, relative), {
      recursive: true,
      force: true,
    })
  }
}

async function restoreRawPublicResources(destination) {
  for (const relative of RAW_PUBLIC_RESOURCE_PATHS) {
    const source = path.resolve(PROJECT_ROOT, ...relative.split("/"))
    const output = path.resolve(destination, ...relative.split("/"))
    assertInside(PROJECT_ROOT, source, "Raw public resource source")
    assertInside(destination, output, "Raw public resource destination")
    await cp(source, output, { force: true })
  }
}

async function pruneUnpublishedCourseTestClassifications(destination) {
  const classificationPath = path.join(destination, ".website", "config", "course-test-classification.json")
  const classification = JSON.parse(await readFile(classificationPath, "utf8"))
  const entries = {}
  for (const [relative, entry] of Object.entries(classification.entries)) {
    const sourceCandidate = path.resolve(PROJECT_ROOT, ...relative.split("/"))
    let publicRelative = relative
    const chineseCourse = relative.match(/^docs-CN\/(.+)$/)
    const englishCourse = relative.match(/^docs-EN\/(.+)$/)
    const chineseProject = relative.match(/^example\/([^/]+)\/learning-CN\/(.+)$/)
    const englishProject = relative.match(/^example\/([^/]+)\/learning-EN\/(.+)$/)
    if (chineseCourse) publicRelative = repositoryPathForPublishedPath(DEFAULT_LOCALE, chineseCourse[1])
    else if (englishCourse) publicRelative = repositoryPathForPublishedPath("en", englishCourse[1])
    else if (chineseProject) publicRelative = repositoryPathForPublishedPath(DEFAULT_LOCALE, `examples/${chineseProject[1]}/${chineseProject[2]}`)
    else if (englishProject) publicRelative = repositoryPathForPublishedPath("en", `examples/${englishProject[1]}/${englishProject[2]}`)
    const publicCandidate = path.resolve(destination, ...publicRelative.split("/"))
    assertInside(PROJECT_ROOT, sourceCandidate, "Course test classification source")
    assertInside(destination, publicCandidate, "Public course test classification")
    if (!await exists(sourceCandidate)) {
      throw new Error(`Classified source candidate does not exist: ${relative}`)
    }
    if (await exists(publicCandidate)) entries[publicRelative] = entry
  }
  await writeFile(classificationPath, `${JSON.stringify({ ...classification, entries }, null, 2)}\n`)
}

async function countFiles(root) {
  let count = 0
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name === ".git") continue
      const absolute = path.join(directory, entry.name)
      if (entry.isDirectory()) await visit(absolute)
      else if (entry.isFile()) count += 1
    }
  }
  await visit(root)
  return count
}

export async function exportPublicRepository(destinationArgument) {
  if (!destinationArgument) throw new Error("Usage: npm run export:repo -- <clone-directory>")
  const destination = path.resolve(destinationArgument)
  await assertPublicationClone(destination)
  await validateFreshnessContract()
  await prepareContent()
  const manifests = new Map(await Promise.all(SITE_LOCALE_IDS.map(async (locale) => [
    locale,
    JSON.parse(await readFile(manifestPathFor(GENERATED_ROOT, locale), "utf8")),
  ])))
  await resetExportWorktree(destination)
  await mkdir(destination, { recursive: true })
  await Promise.all([
    copyWebsiteSource(destination),
    ...SITE_LOCALE_IDS.map((locale) =>
      copyPublicSnapshot(destination, locale, manifests.get(locale).generatedPages)),
    copyRepositoryFiles(destination),
  ])
  await restoreRawPublicResources(destination)
  await pruneUnpublishedCourseTestClassifications(destination)

  const scan = await scanPublicRepository(destination, {
    disallowedRoots: [path.resolve(PROJECT_ROOT, "..", "..")],
  })

  const result = {
    destination,
    publicMarkdown: [...manifests.values()].reduce(
      (sum, manifest) => sum + manifest.publishedMarkdown.length + manifest.stubMarkdown.length,
      0,
    ),
    publicAssets: [...manifests.values()].reduce((sum, manifest) => sum + manifest.assets.length, 0),
    excludedSourceFiles: [...manifests.values()].reduce((sum, manifest) => sum + manifest.excluded.length, 0),
    repositoryFiles: await countFiles(destination),
    sourceDigest: manifests.get(DEFAULT_LOCALE).sourceDigest,
    scan,
  }
  console.log(JSON.stringify(result))
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await exportPublicRepository(process.argv[2])
}
