import { createHash } from "node:crypto"
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { spawn } from "node:child_process"
import { fileURLToPath, pathToFileURL } from "node:url"
import { DEFAULT_LOCALE, getSiteLocale } from "../config/site-locales.mjs"
import { quartzBaseUrl } from "./site-config.mjs"

export const WEBSITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
export const RUNTIME_ROOT = path.join(WEBSITE_ROOT, ".runtime")
export const CACHE_ROOT = path.join(WEBSITE_ROOT, ".cache")
const REQUIRED_PLUGINS = [
  "alias-redirects",
  "article-title",
  "backlinks",
  "breadcrumbs",
  "content-index",
  "content-meta",
  "content-page",
  "crawl-links",
  "created-modified-date",
  "darkmode",
  "description",
  "favicon",
  "folder-page",
  "footer",
  "github-flavored-markdown",
  "hard-line-breaks",
  "latex",
  "note-properties",
  "obsidian-flavored-markdown",
  "og-image",
  "page-title",
  "reader-mode",
  "remove-draft",
  "search",
  "spacer",
  "syntax-highlighting",
  "table-of-contents",
  "tag-page",
]

export function runtimeEnvironment() {
  const npmCache = path.join(CACHE_ROOT, "npm")
  const temporary = path.join(CACHE_ROOT, "tmp")
  return {
    ...process.env,
    // Quartz v5.0.0 pins two GitHub dependencies with ssh:// URLs. Keep the
    // commits locked while allowing clean CI runners without an SSH identity
    // to fetch the public repositories over HTTPS. These settings affect only
    // child processes spawned by this build.
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "url.https://github.com/.insteadOf",
    GIT_CONFIG_VALUE_0: "ssh://git@github.com/",
    GIT_CONFIG_KEY_1: "url.https://github.com/.insteadOf",
    GIT_CONFIG_VALUE_1: "git@github.com:",
    NPM_CONFIG_CACHE: npmCache,
    npm_config_cache: npmCache,
    TEMP: temporary,
    TMP: temporary,
  }
}

export async function copyContentToRuntime(sourceDirectory) {
  const destination = path.join(RUNTIME_ROOT, "content")
  assertRuntimePath(destination)
  await rm(destination, { recursive: true, force: true })
  await cp(sourceDirectory, destination, { recursive: true, force: true, preserveTimestamps: true })
  return destination
}

export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", shell: false, ...options })
    child.once("error", reject)
    child.once("exit", (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${command} ${args.join(" ")} exited with code ${code}`))
    })
  })
}

export function runPackageManager(tool, args, options = {}) {
  const npmCli = process.env.npm_execpath
  if (npmCli && npmCli.endsWith(".js")) {
    const cli = tool === "npm" ? npmCli : path.join(path.dirname(npmCli), "npx-cli.js")
    return run(process.execPath, [cli, ...args], options)
  }
  if (process.platform === "win32") {
    return run(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `${tool}.cmd`, ...args], options)
  }
  return run(tool, args, options)
}

async function exists(target) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

function assertRuntimePath(target) {
  const relative = path.relative(WEBSITE_ROOT, target)
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || relative.split(path.sep)[0] !== ".runtime") {
    throw new Error(`Unsafe runtime path: ${target}`)
  }
}

async function output(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, shell: false, stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => { stdout += chunk })
    child.stderr.on("data", (chunk) => { stderr += chunk })
    child.once("error", reject)
    child.once("exit", (code) => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr.trim())))
  })
}

async function fileHash(target) {
  const bytes = await readFile(target)
  return createHash("sha256").update(bytes).digest("hex")
}

async function preparePluginLock(commit) {
  const lockPath = path.join(RUNTIME_ROOT, "quartz.lock.json")
  const lock = JSON.parse(await output("git", ["show", `${commit}:quartz.lock.json`], RUNTIME_ROOT))
  const missing = REQUIRED_PLUGINS.filter((name) => !lock.plugins?.[name])
  if (missing.length > 0) throw new Error(`Quartz lockfile is missing plugins: ${missing.join(", ")}`)
  lock.plugins = Object.fromEntries(REQUIRED_PLUGINS.map((name) => [name, lock.plugins[name]]))
  await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`, "utf8")
  return lock
}

async function pluginMatchesLock(pluginsDirectory, name, lock) {
  const pluginDirectory = path.join(pluginsDirectory, name)
  if (!await exists(path.join(pluginDirectory, "package.json")) ||
      !await exists(path.join(pluginDirectory, "dist")) ||
      !await exists(path.join(pluginDirectory, ".git"))) return false
  try {
    const commit = await output("git", ["rev-parse", "HEAD"], pluginDirectory)
    return commit === lock.plugins[name].commit
  } catch {
    return false
  }
}

async function pluginTreeMatchesLock(pluginsDirectory, lock) {
  for (const name of REQUIRED_PLUGINS) {
    if (!await pluginMatchesLock(pluginsDirectory, name, lock)) return false
  }
  return true
}

async function patchWindowsPluginRestore() {
  if (process.platform !== "win32") return
  const target = path.join(RUNTIME_ROOT, "quartz", "cli", "plugin-git-handlers.js")
  let source = await readFile(target, "utf8")
  const originalSource = source
  const oldImport = 'import { execSync } from "child_process"'
  const oldClone = '      execSync(`git clone${branchArg} ${entry.resolved} ${pluginDir}`, { stdio: "ignore" })\n      execSync(`git checkout ${entry.commit}`, { cwd: pluginDir, stdio: "ignore" })'
  if (source.includes(oldClone)) {
    source = source.replace(oldImport, 'import { execFileSync, execSync } from "child_process"')
    source = source.replace(
      oldClone,
      '      const cloneArgs = ["clone", ...(entry.ref ? ["--branch", entry.ref] : []), entry.resolved, pluginDir]\n      execFileSync("git", cloneArgs, { stdio: "ignore" })\n      execFileSync("git", ["checkout", entry.commit], { cwd: pluginDir, stdio: "ignore" })',
    )
  }
  if (source !== originalSource) await writeFile(target, source, "utf8")
  if (!source.includes('execFileSync("git", cloneArgs')) {
    throw new Error("Unable to apply Quartz v5.0.0 Windows path compatibility patch")
  }
}

async function patchTagPageRootLinks(pluginLock) {
  const pluginDirectory = path.join(RUNTIME_ROOT, ".quartz", "plugins", "tag-page")
  const target = path.join(pluginDirectory, "src", "components", "TagContent.tsx")
  const marker = path.join(RUNTIME_ROOT, ".aae-tag-page-root-links-ready")
  const patchVersion = `${pluginLock.plugins["tag-page"].commit}:root-links-v4`
  let source = await readFile(target, "utf8")
  const originalSource = source
  const patchedList = 'fileData: { ...props.fileData, slug: "tags/index" as FullSlug },'
  const patchedHref = 'resolveRelative("tags/index" as FullSlug, tagListingPage)'
  const patchedDescription = "const tagDesc: ComponentChildren | undefined = undefined;"
  source = source
    .replace('fileData: { ...props.fileData, slug: "tags" as FullSlug },', patchedList)
    .replace('resolveRelative("tags" as FullSlug, tagListingPage)', patchedHref)
    .replace(
      /\s+const contentPage = \(allFiles as PageFileData\[\]\)\.find\([\s\S]*?const tagDesc =\s+!root \|\| root\.children\.length === 0 \? contentPage\?\.description : htmlToJsx\(root\);/,
      `\n\n              // Virtual tag pages already contain TagContent; nesting them breaks root-relative links.\n              ${patchedDescription}`,
    )
  const alreadyPatched = source.includes(patchedList) &&
    source.includes(patchedHref) &&
    source.includes(patchedDescription)
  const markerMatches = await exists(marker) && (await readFile(marker, "utf8")).trim() === patchVersion
  const compiledTargets = [
    path.join(pluginDirectory, "dist", "index.js"),
    path.join(pluginDirectory, "dist", "components", "index.js"),
  ]
  const compiledReady = (await Promise.all(compiledTargets.map((compiled) => exists(compiled)))).every(Boolean)
  if (alreadyPatched && source === originalSource && markerMatches && compiledReady) return

  if (!alreadyPatched) {
    source = source.replace(
      /const listProps = \{\r?\n\s+\.\.\.props,\r?\n\s+allFiles: pages,\r?\n\s+\};/,
      `const listProps = {\n                ...props,\n                ${patchedList}\n                allFiles: pages,\n              };`,
    )
    source = source.replace(
      "resolveRelative(slug as FullSlug, tagListingPage)",
      patchedHref,
    )
    if (!source.includes(patchedList) ||
        !source.includes(patchedHref) ||
        !source.includes(patchedDescription)) {
      throw new Error("Unable to apply Quartz v5.0.0 tag index link compatibility patch")
    }
  }
  if (source !== originalSource) await writeFile(target, source, "utf8")

  for (const compiledTarget of compiledTargets) {
    let compiled = await readFile(compiledTarget, "utf8")
    compiled = compiled
      .replace('fileData: { ...props.fileData, slug: "tags" }', 'fileData: { ...props.fileData, slug: "tags/index" }')
      .replace('resolveRelative("tags", tagListingPage)', 'resolveRelative("tags/index", tagListingPage)')
    if (!compiled.includes('fileData: { ...props.fileData, slug: "tags/index" }')) {
      compiled = compiled.replace(
        /const listProps = \{\r?\n(\s+)\.\.\.props,\r?\n\1allFiles: pages\r?\n(\s+)\};/,
        (_full, propertyIndent, closingIndent) =>
          `const listProps = {\n${propertyIndent}...props,\n${propertyIndent}fileData: { ...props.fileData, slug: "tags/index" },\n${propertyIndent}allFiles: pages\n${closingIndent}};`,
      )
    }
    compiled = compiled.replace(
      "resolveRelative(slug, tagListingPage)",
      'resolveRelative("tags/index", tagListingPage)',
    )
    compiled = compiled.replace(
      /\s+const contentPage = allFiles\.find\([\s\S]*?const tagDesc = !root \|\| root\.children\.length === 0 \? contentPage\?\.description : htmlToJsx\(root\);/,
      "\n          const tagDesc = void 0;",
    )
    if (!compiled.includes('fileData: { ...props.fileData, slug: "tags/index" }') ||
        !compiled.includes('resolveRelative("tags/index", tagListingPage)') ||
        !compiled.includes("const tagDesc = void 0;")) {
      throw new Error("Unable to patch compiled Quartz tag index links")
    }
    await writeFile(compiledTarget, compiled, "utf8")
  }
  await writeFile(marker, `${patchVersion}\n`, "utf8")
}

async function patchSearchBasePath(pluginLock) {
  const pluginDirectory = path.join(RUNTIME_ROOT, ".quartz", "plugins", "search")
  const target = path.join(pluginDirectory, "src", "components", "scripts", "search.inline.ts")
  const marker = path.join(RUNTIME_ROOT, ".aae-search-base-path-ready")
  const patchVersion = `${pluginLock.plugins.search.commit}:base-path-v2`
  let source = await readFile(target, "utf8")
  const originalSource = source
  const helper = `function siteUrl(slug: string): string {
  const postscript = document.querySelector<HTMLScriptElement>('script[src$="/postscript.js"]')?.src;
  const base = new URL(".", postscript ?? window.location.origin + "/");
  return new URL(slug.replace(/^\\/+/, ""), base).toString();
}`
  if (!source.includes("function siteUrl(slug: string)")) {
    source = source.replace("const parser = new DOMParser();", `const parser = new DOMParser();\n\n${helper}`)
  }
  source = source
    .replace('const targetUrl = new URL("/" + slug, window.location.origin).toString();', "const targetUrl = siteUrl(slug);")
    .replace('itemTile.href = "/" + item.slug;', "itemTile.href = siteUrl(item.slug);")
    .replace(
      /  const response = await fetch\("\/static\/contentIndex\.json"\);\r?\n  const data = await response\.json\(\);/,
      "  const data = await fetchData;",
    )
    .replace(/^\s*console\.log\("\[Search\] hideSearch called, stack:", new Error\(\)\.stack\);\r?\n/m, "")
    .replace(/^\s*console\.log\("\[Search\] showSearch called, type:", type\);\r?\n/m, "")
    .replace(/^\s*console\.log\("\[Search\] container\.classList after add:", container\.classList\.toString\(\)\);\r?\n/m, "")
    .replace(
      /\s+console\.log\(\r?\n\s+"\[Search\] focus called, container active:",\r?\n\s+container\.classList\.contains\("active"\),\r?\n\s+\);/,
      "",
    )
    .replace(
      /\s+console\.log\(\r?\n\s+"\[Search\] Button click event, target:",\r?\n\s+e\.target,\r?\n\s+"currentTarget:",\r?\n\s+e\.currentTarget,\r?\n\s+\);/,
      "",
    )
  const sourceReady = source.includes("function siteUrl(slug: string)") &&
    source.includes("const targetUrl = siteUrl(slug);") &&
    source.includes("itemTile.href = siteUrl(item.slug);") &&
    source.includes("const data = await fetchData;") &&
    !source.includes("[Search]")
  if (!sourceReady) throw new Error("Unable to apply Quartz v5.0.0 search base-path patch")
  if (source !== originalSource) await writeFile(target, source, "utf8")

  const compiledTargets = [
    path.join(pluginDirectory, "dist", "index.js"),
    path.join(pluginDirectory, "dist", "components", "index.js"),
  ]
  const compiledHelper = `function aaeSiteUrl(t){let e=document.querySelector('script[src$="/postscript.js"]')?.src??window.location.origin+"/";return new URL(t.replace(/^\\\\/+/,""),new URL(".",e)).toString()}`
  for (const compiledTarget of compiledTargets) {
    let compiled = await readFile(compiledTarget, "utf8")
    if (compiled.includes("function aaeSiteUrl(t)")) {
      compiled = compiled.replace(/function aaeSiteUrl\(t\)\{[^}]+\}/, compiledHelper)
    } else {
      compiled = compiled.replace('var ut="basic"', `${compiledHelper}var ut="basic"`)
    }
    compiled = compiled
      .replace('new URL("/"+t,window.location.origin).toString()', "aaeSiteUrl(t)")
      .replace('M.href="/"+y.slug', "M.href=aaeSiteUrl(y.slug)")
      .replace('await(await fetch("/static/contentIndex.json")).json()', "await fetchData")
      .replace('console.log("[Search] hideSearch called, stack:",new Error().stack),', "")
      .replace('console.log("[Search] showSearch called, type:",_),', "")
      .replace('console.log("[Search] container.classList after add:",n.classList.toString()),', "")
      .replace('console.log("[Search] focus called, container active:",n.classList.contains("active"))', "")
      .replace('console.log("[Search] Button click event, target:",_.target,"currentTarget:",_.currentTarget),', "")
      .replace(/\.focus\(\),\}/g, ".focus()}")
    const compiledReady = compiled.includes("function aaeSiteUrl(t)") &&
      compiled.includes("t.replace(/^\\\\/+/,") &&
      compiled.includes("aaeSiteUrl(t)") &&
      compiled.includes("M.href=aaeSiteUrl(y.slug)") &&
      compiled.includes("await fetchData") &&
      !compiled.includes('fetch("/static/contentIndex.json")') &&
      !compiled.includes("[Search]")
    if (!compiledReady) throw new Error("Unable to patch compiled Quartz search base paths")
    await writeFile(compiledTarget, compiled, "utf8")
  }
  await writeFile(marker, `${patchVersion}\n`, "utf8")
}

async function patchReadOnlyCheckboxes(pluginLock) {
  const pluginDirectory = path.join(RUNTIME_ROOT, ".quartz", "plugins", "obsidian-flavored-markdown")
  const sourceTarget = path.join(pluginDirectory, "src", "scripts", "checkbox.inline.ts")
  const compiledTarget = path.join(pluginDirectory, "dist", "index.js")
  const readOnlySource = `const setupReadOnlyCheckboxes = () => {
  const checkboxes = document.querySelectorAll(
    "input.checkbox-toggle",
  ) as NodeListOf<HTMLInputElement>;
  checkboxes.forEach((checkbox) => {
    checkbox.disabled = true;
    checkbox.setAttribute("aria-disabled", "true");
  });
};

document.addEventListener("nav", setupReadOnlyCheckboxes);
document.addEventListener("render", setupReadOnlyCheckboxes);
`
  await writeFile(sourceTarget, readOnlySource, "utf8")

  let compiled = await readFile(compiledTarget, "utf8")
  const scriptMarker = "// src/scripts/checkbox.inline.ts"
  const nextMarker = "// src/scripts/mermaid.inline.ts"
  const markerIndex = compiled.indexOf(scriptMarker)
  const declarationIndex = compiled.indexOf("var checkbox_inline_default =", markerIndex)
  const nextMarkerIndex = compiled.indexOf(nextMarker, declarationIndex)
  if (markerIndex < 0 || declarationIndex < 0 || nextMarkerIndex < 0) {
    throw new Error("Unable to locate the Quartz checkbox runtime for the read-only patch")
  }
  const browserScript = `const setupReadOnlyCheckboxes = () => {
  document.querySelectorAll("input.checkbox-toggle").forEach((checkbox) => {
    checkbox.disabled = true;
    checkbox.setAttribute("aria-disabled", "true");
  });
};
document.addEventListener("nav", setupReadOnlyCheckboxes);
document.addEventListener("render", setupReadOnlyCheckboxes);
`
  compiled = `${compiled.slice(0, declarationIndex)}var checkbox_inline_default = ${JSON.stringify(browserScript)};\n\n${compiled.slice(nextMarkerIndex)}`
  const checkboxNode = `      disabled: false,
      className: "checkbox-toggle"`
  const readOnlyCheckboxNode = `      disabled: true,
      ariaDisabled: "true",
      className: "checkbox-toggle"`
  if (compiled.includes(checkboxNode)) compiled = compiled.replace(checkboxNode, readOnlyCheckboxNode)
  await writeFile(compiledTarget, compiled, "utf8")

  const sourceReady = !readOnlySource.includes("localStorage") && readOnlySource.includes("checkbox.disabled = true")
  const compiledReady = !compiled.slice(markerIndex, nextMarkerIndex).includes("localStorage") &&
    compiled.includes("aria-disabled") &&
    compiled.includes('disabled: true,\n      ariaDisabled: "true"') &&
    compiled.includes("var checkbox_inline_default =")
  if (!sourceReady || !compiledReady) {
    throw new Error(`Unable to disable checkbox progress persistence for plugin ${pluginLock.plugins["obsidian-flavored-markdown"].commit}`)
  }
}

export function secureMermaidSource(source) {
  const patched = source
    // Mermaid re-renders the original source before parsing it.  textContent
    // keeps hostile HTML/event-handler text inert until Mermaid parses the
    // diagram under its strict security policy.
    .replace("node.innerHTML = oldText;", "node.textContent = oldText;")
    .replace('securityLevel: "loose"', 'securityLevel: "strict"')
  if (!patched.includes("node.textContent = oldText;") ||
      !patched.includes('securityLevel: "strict"') ||
      patched.includes("node.innerHTML = oldText;")) {
    throw new Error("Unable to apply Mermaid source security patch")
  }
  return patched
}

// Quartz's locked plugin currently embeds this legacy CDN URL. It is only the
// patch target; the browser receives the separately pinned Mermaid dependency
// from this website's own node_modules tree.
const QUARTZ_MERMAID_REMOTE_URL = "https://cdnjs.cloudflare.com/ajax/libs/mermaid/11.4.0/mermaid.esm.min.mjs"

const MERMAID_SOURCE_URL_HELPER = `const getMermaidAssetUrl = () => {
  const postscript = [...document.scripts].find((script) =>
    script.src.split("?")[0].endsWith("/postscript.js"),
  )?.src;
  if (!postscript) throw new Error("Unable to resolve the same-origin Mermaid asset");
  return new URL("static/mermaid.esm.min.mjs", new URL(".", postscript)).href;
};`

export function localMermaidSource(source) {
  let patched = source
  const existingHelper = /const getMermaidAssetUrl = \(\) => \{[\s\S]*?\n\};/
  if (existingHelper.test(patched)) {
    patched = patched.replace(existingHelper, MERMAID_SOURCE_URL_HELPER)
  } else {
    const declaration = "let mermaidImport = undefined;"
    if (!patched.includes(declaration)) {
      throw new Error("Unable to locate the Mermaid import declaration")
    }
    patched = patched.replace(declaration, `${declaration}\n${MERMAID_SOURCE_URL_HELPER}`)
  }
  patched = patched.replace(
    /mermaidImport\s*\|\|=\s*await import\(\s*\/\/ @ts-expect-error -- remote ESM import\s*"https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/mermaid\/11\.4\.0\/mermaid\.esm\.min\.mjs"\s*\);/s,
    "mermaidImport ||= await import(getMermaidAssetUrl());",
  )
  if (!patched.includes("getMermaidAssetUrl()") || patched.includes(QUARTZ_MERMAID_REMOTE_URL)) {
    throw new Error("Unable to switch Mermaid to the same-origin asset")
  }
  return patched
}

export function removeMermaidCdnPreconnect(source) {
  const patched = source.replace(
    /\s*<link\s+rel="preconnect"\s+href="https:\/\/cdnjs\.cloudflare\.com"\s+crossOrigin="anonymous"\s*\/>/g,
    "",
  )
  if (patched.includes("https://cdnjs.cloudflare.com")) {
    throw new Error("Unable to remove the obsolete cdnjs preconnect from Quartz Head")
  }
  return patched
}

const QUARTZ_KATEX_CSS_URL = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css"
const QUARTZ_COPY_TEX_URL = "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/copy-tex.min.js"

export function localKatexResources(source) {
  let patched = source.replace(
    "externalResources() {",
    'externalResources(ctx) {\n      const basePath = new URL(`https://${ctx.cfg.configuration.baseUrl ?? "example.com"}`).pathname.replace(/\\\/$/, "");',
  )
  patched = patched.replace(`"${QUARTZ_KATEX_CSS_URL}"`, '`${basePath}/static/katex/katex.min.css`')
  patched = patched.replace(
    /js:\s*\[\s*\{\s*src:\s*"https:\/\/cdn\.jsdelivr\.net\/npm\/katex@0\.16\.11\/dist\/contrib\/copy-tex\.min\.js",\s*loadTime:\s*"afterDOMReady",\s*contentType:\s*"external",?\s*\},?\s*\]/,
    "js: []",
  )
  if (!patched.includes("externalResources(ctx)") ||
      !patched.includes("`${basePath}/static/katex/katex.min.css`") ||
      !patched.includes("js: []") ||
      patched.includes(QUARTZ_KATEX_CSS_URL) ||
      patched.includes(QUARTZ_COPY_TEX_URL)) {
    throw new Error("Unable to switch KaTeX resources to same-origin static assets")
  }
  return patched
}

export function woff2OnlyKatexCss(source) {
  const patched = source.replace(
    /,url\(fonts\/[^)]+\.woff\) format\("woff"\),url\(fonts\/[^)]+\.ttf\) format\("truetype"\)/g,
    "",
  )
  if (!patched.includes('.woff2) format("woff2")') || /fonts\/[^)]+\.(?:woff|ttf)\)/.test(patched)) {
    throw new Error("Unable to restrict KaTeX CSS to WOFF2 fonts")
  }
  return patched
}

export function secureMermaidCompiled(compiled) {
  const scriptMarker = "// src/scripts/mermaid.inline.ts"
  const styleMarker = "// src/styles/mermaid.inline.scss"
  const markerIndex = compiled.indexOf(scriptMarker)
  const nextMarkerIndex = compiled.indexOf(styleMarker, markerIndex)
  if (markerIndex < 0 || nextMarkerIndex < 0) {
    throw new Error("Unable to locate the Quartz Mermaid runtime for the security patch")
  }
  const before = compiled.slice(0, nextMarkerIndex)
  const after = compiled.slice(nextMarkerIndex)
  const patchedBefore = before
    .replace("i.innerHTML=c", "i.textContent=c")
    .replace('securityLevel:"loose"', 'securityLevel:"strict"')
  if (!patchedBefore.includes("i.textContent=c") ||
      !patchedBefore.includes('securityLevel:"strict"') ||
      patchedBefore.includes("i.innerHTML=c")) {
    throw new Error("Unable to apply compiled Mermaid security patch")
  }
  return `${patchedBefore}${after}`
}

const MERMAID_COMPILED_URL_HELPER =
  'function aaeMermaidAssetUrl(){let e=[...document.scripts].find(e=>e.src.split("?")[0].endsWith("/postscript.js"))?.src;if(!e)throw new Error("Unable to resolve the same-origin Mermaid asset");return new URL("static/mermaid.esm.min.mjs",new URL(".",e)).href}'

export function localMermaidCompiled(compiled) {
  const scriptMarker = "// src/scripts/mermaid.inline.ts"
  const styleMarker = "// src/styles/mermaid.inline.scss"
  const markerIndex = compiled.indexOf(scriptMarker)
  const nextMarkerIndex = compiled.indexOf(styleMarker, markerIndex)
  if (markerIndex < 0 || nextMarkerIndex < 0) {
    throw new Error("Unable to locate the Quartz Mermaid runtime for the local asset patch")
  }
  const before = compiled.slice(0, nextMarkerIndex)
  const after = compiled.slice(nextMarkerIndex)
  let patchedBefore = before.replace(
    `L||(L=await import("${QUARTZ_MERMAID_REMOTE_URL}"))`,
    "L||(L=await import(aaeMermaidAssetUrl()))",
  )
  const existingHelper = /function aaeMermaidAssetUrl\(\)\{[\s\S]*?\}(?=async function M\(\)\{)/
  if (existingHelper.test(patchedBefore)) {
    patchedBefore = patchedBefore.replace(existingHelper, MERMAID_COMPILED_URL_HELPER)
  } else {
    const functionMarker = "async function M(){"
    if (!patchedBefore.includes(functionMarker)) {
      throw new Error("Unable to locate the compiled Mermaid loader")
    }
    patchedBefore = patchedBefore.replace(functionMarker, `${MERMAID_COMPILED_URL_HELPER}${functionMarker}`)
  }
  if (!patchedBefore.includes("function aaeMermaidAssetUrl(){") ||
      !patchedBefore.includes("await import(aaeMermaidAssetUrl())") ||
      patchedBefore.includes(QUARTZ_MERMAID_REMOTE_URL)) {
    throw new Error("Unable to switch compiled Mermaid to the same-origin asset")
  }
  return `${patchedBefore}${after}`
}

const MERMAID_RUNTIME_SCRIPT = `(() => {
  const SANS_FONT = 'Inter, "Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif';
  let mermaidImport = undefined;
  let renderQueue = Promise.resolve();
  let renderEpoch = 0;

  const getMermaidAssetUrl = () => {
    const postscript = [...document.scripts].find((script) =>
      script.src.split("?")[0].endsWith("/postscript.js"),
    )?.src;
    if (!postscript) throw new Error("Unable to resolve the same-origin Mermaid asset");
    return new URL("static/mermaid.esm.min.mjs", new URL(".", postscript)).href;
  };

  function readMermaidSource(node) {
    if (node.dataset.aaeMermaidSource !== undefined) return node.dataset.aaeMermaidSource;
    let source = "";
    const rawClipboard = node.getAttribute("data-clipboard");
    if (rawClipboard) {
      try {
        const parsed = JSON.parse(rawClipboard);
        if (typeof parsed === "string" && parsed.trim()) source = parsed;
      } catch {
        // Fall back to textContent
      }
    }
    if (!source) source = node.textContent || "";
    node.dataset.aaeMermaidSource = source;
    return source;
  }

  function buildMermaidConfig(darkMode) {
    const themeVariables = darkMode
      ? {
          darkMode: true,
          background: "transparent",
          fontFamily: SANS_FONT,
          fontSize: "14px",
          primaryColor: "#182032",
          primaryTextColor: "#F1F5F9",
          primaryBorderColor: "#52627A",
          secondaryColor: "#1E293B",
          secondaryTextColor: "#E2E8F0",
          secondaryBorderColor: "#818CF8",
          tertiaryColor: "#131926",
          tertiaryTextColor: "#F1F5F9",
          tertiaryBorderColor: "#334155",
          mainBkg: "#182032",
          nodeBorder: "#52627A",
          nodeTextColor: "#F1F5F9",
          textColor: "#F1F5F9",
          lineColor: "#94A3B8",
          arrowheadColor: "#94A3B8",
          clusterBkg: "#121826",
          clusterBorder: "#334155",
          titleColor: "#F8FAFC",
          edgeLabelBackground: "#111622",
          labelBackgroundColor: "#111622",
          stateLabelColor: "#F1F5F9",
          transitionColor: "#94A3B8",
          specialStateColor: "#818CF8",
          innerEndBackground: "#111622",
          compositeBackground: "#111622",
          compositeTitleBackground: "#182032",
          actorBkg: "#182032",
          actorBorder: "#818CF8",
          actorTextColor: "#F1F5F9",
          actorLineColor: "#475569",
          signalColor: "#94A3B8",
          signalTextColor: "#E2E8F0",
          labelBoxBkgColor: "#1E2547",
          labelBoxBorderColor: "#6366F1",
          labelTextColor: "#E0E7FF",
          loopTextColor: "#C7D2FE",
          noteBkgColor: "#1D2442",
          noteBorderColor: "#6366F1",
          noteTextColor: "#E0E7FF",
          activationBkgColor: "#263056",
          activationBorderColor: "#818CF8",
          sequenceNumberColor: "#0B0E14",
          xyChart: {
            backgroundColor: "transparent",
            titleColor: "#F4F7FB",
            xAxisLabelColor: "#CBD5E1",
            xAxisTitleColor: "#F4F7FB",
            xAxisTickColor: "#64748B",
            xAxisLineColor: "#94A3B8",
            yAxisLabelColor: "#CBD5E1",
            yAxisTitleColor: "#F4F7FB",
            yAxisTickColor: "#64748B",
            yAxisLineColor: "#94A3B8",
            plotColorPalette: "#818CF8, #FB7185, #34D399, #FBBF24, #38BDF8",
          },
        }
      : {
          darkMode: false,
          background: "transparent",
          fontFamily: SANS_FONT,
          fontSize: "14px",
          primaryColor: "#FFFFFF",
          primaryTextColor: "#111318",
          primaryBorderColor: "#94A3B8",
          secondaryColor: "#EEF2FF",
          secondaryTextColor: "#1E1B4B",
          secondaryBorderColor: "#6366F1",
          tertiaryColor: "#F3F1EB",
          tertiaryTextColor: "#111318",
          tertiaryBorderColor: "#CBD5E1",
          mainBkg: "#FFFFFF",
          nodeBorder: "#94A3B8",
          nodeTextColor: "#111318",
          textColor: "#111318",
          lineColor: "#475569",
          arrowheadColor: "#475569",
          clusterBkg: "#F8F7F3",
          clusterBorder: "#CBD5E1",
          titleColor: "#111318",
          edgeLabelBackground: "#FAF9F6",
          labelBackgroundColor: "#FAF9F6",
          stateLabelColor: "#111318",
          transitionColor: "#475569",
          specialStateColor: "#4F46E5",
          innerEndBackground: "#FAF9F6",
          compositeBackground: "#FFFFFF",
          compositeTitleBackground: "#F3F1EB",
          actorBkg: "#FFFFFF",
          actorBorder: "#6366F1",
          actorTextColor: "#111318",
          actorLineColor: "#94A3B8",
          signalColor: "#334155",
          signalTextColor: "#111318",
          labelBoxBkgColor: "#EEF2FF",
          labelBoxBorderColor: "#A5B4FC",
          labelTextColor: "#312E81",
          loopTextColor: "#312E81",
          noteBkgColor: "#EEF2FF",
          noteBorderColor: "#A5B4FC",
          noteTextColor: "#1E1B4B",
          activationBkgColor: "#E0E7FF",
          activationBorderColor: "#6366F1",
          sequenceNumberColor: "#FFFFFF",
          xyChart: {
            backgroundColor: "transparent",
            titleColor: "#111318",
            xAxisLabelColor: "#475569",
            xAxisTitleColor: "#111318",
            xAxisTickColor: "#94A3B8",
            xAxisLineColor: "#64748B",
            yAxisLabelColor: "#475569",
            yAxisTitleColor: "#111318",
            yAxisTickColor: "#94A3B8",
            yAxisLineColor: "#64748B",
            plotColorPalette: "#4F46E5, #E11D48, #059669, #D97706, #0284C7",
          },
        };

    return {
      startOnLoad: false,
      securityLevel: "strict",
      htmlLabels: false,
      theme: "base",
      fontFamily: SANS_FONT,
      fontSize: 14,
      flowchart: {
        curve: "basis",
        padding: 14,
        nodeSpacing: 38,
        rankSpacing: 44,
        diagramPadding: 14,
        useMaxWidth: true,
        wrappingWidth: 220,
        subGraphTitleMargin: { top: 8, bottom: 10 },
      },
      sequence: {
        diagramMarginX: 36,
        diagramMarginY: 16,
        actorMargin: 44,
        boxMargin: 10,
        boxTextMargin: 8,
        noteMargin: 12,
        messageMargin: 34,
        mirrorActors: true,
        useMaxWidth: true,
        actorFontFamily: SANS_FONT,
        noteFontFamily: SANS_FONT,
        messageFontFamily: SANS_FONT,
        actorFontSize: 13.5,
        noteFontSize: 13,
        messageFontSize: 13,
      },
      state: {
        dividerMargin: 10,
        sizeUnit: 5,
        padding: 12,
        textHeight: 12,
        titleShift: -15,
        noteMargin: 12,
        nodeSpacing: 58,
        rankSpacing: 68,
        useMaxWidth: true,
      },
      xyChart: {
        width: 760,
        height: 420,
        titleFontSize: 16,
        titlePadding: 14,
        xAxis: { labelFontSize: 12, titleFontSize: 13 },
        yAxis: { labelFontSize: 12, titleFontSize: 13 },
      },
      themeVariables,
    };
  }

  function tightenSvgViewBox(svg) {
    const rawVb = (svg.getAttribute("viewBox") || "").trim().split(/[\\s,]+/).map(Number);
    let vx = rawVb.length === 4 && rawVb.every(Number.isFinite) ? rawVb[0] : 0;
    let vy = rawVb.length === 4 && rawVb.every(Number.isFinite) ? rawVb[1] : 0;
    let vw = rawVb.length === 4 && rawVb.every(Number.isFinite) ? rawVb[2] : 0;
    let vh = rawVb.length === 4 && rawVb.every(Number.isFinite) ? rawVb[3] : 0;

    try {
      const root = svg.querySelector("g.root");
      if (root && typeof root.getBBox === "function") {
        const box = root.getBBox();
        if (box && Number.isFinite(box.width) && Number.isFinite(box.height) && box.width > 0 && box.height > 0) {
          let minX = box.x;
          let minY = box.y;
          let maxX = box.x + box.width;
          let maxY = box.y + box.height;
          svg.querySelectorAll(":scope > text, :scope > g > text.flowchartTitleText, :scope > g > text.statediagramTitleText").forEach((titleEl) => {
            if (typeof titleEl.getBBox !== "function") return;
            const tb = titleEl.getBBox();
            if (tb && Number.isFinite(tb.width) && tb.width > 0 && tb.height > 0) {
              minX = Math.min(minX, tb.x);
              minY = Math.min(minY, tb.y);
              maxX = Math.max(maxX, tb.x + tb.width);
              maxY = Math.max(maxY, tb.y + tb.height);
            }
          });
          const pad = 16;
          vx = minX - pad;
          vy = minY - pad;
          vw = (maxX - minX) + pad * 2;
          vh = (maxY - minY) + pad * 2;
          svg.setAttribute("viewBox", \`\${vx.toFixed(2)} \${vy.toFixed(2)} \${vw.toFixed(2)} \${vh.toFixed(2)}\`);
        }
      } else {
        const main = svg.querySelector("g.main");
        if (main && typeof main.getBBox === "function" && vw > 0 && vh > 0) {
          const mb = main.getBBox();
          if (mb && Number.isFinite(mb.width) && mb.width > 0 && mb.height > 0) {
            const minX = Math.min(vx, mb.x - 14);
            const minY = Math.min(vy, mb.y - 8);
            const maxX = Math.max(vx + vw, mb.x + mb.width + 14);
            const maxY = Math.max(vy + vh, mb.y + mb.height + 8);
            if (minX < vx || minY < vy || maxX > vx + vw || maxY > vy + vh) {
              vx = minX;
              vy = minY;
              vw = maxX - minX;
              vh = maxY - minY;
              svg.setAttribute("viewBox", \`\${vx.toFixed(2)} \${vy.toFixed(2)} \${vw.toFixed(2)} \${vh.toFixed(2)}\`);
            }
          }
        }
      }
    } catch {
      // Keep Mermaid's computed viewBox if getBBox is unavailable
    }

    if (vw > 0 && vh > 0) {
      svg.dataset.aaeVbW = String(Math.round(vw * 100) / 100);
      svg.dataset.aaeVbH = String(Math.round(vh * 100) / 100);
    }
    svg.removeAttribute("height");
    svg.style.removeProperty("max-width");
    if (!svg.getAttribute("role")) svg.setAttribute("role", "img");
  }

  function cleanupLegacyControls(node) {
    const pre = node.parentElement;
    if (!pre || pre.tagName !== "PRE") return;
    pre.querySelectorAll(":scope > .expand-button, :scope > #mermaid-container").forEach((el) => el.remove());
  }

  async function renderAll(epoch, darkOverride) {
    if (epoch !== renderEpoch) return;
    const center = document.querySelector(".center");
    if (!center) return;
    const nodes = Array.from(center.querySelectorAll("code.mermaid"));
    if (nodes.length === 0) return;

    for (const node of nodes) {
      readMermaidSource(node);
      cleanupLegacyControls(node);
    }

    if (document.fonts && document.fonts.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => window.setTimeout(resolve, 450)),
      ]);
    }
    if (epoch !== renderEpoch) return;

    mermaidImport ||= await import(getMermaidAssetUrl());
    if (epoch !== renderEpoch) return;
    const mermaid = mermaidImport.default;
    const darkMode = typeof darkOverride === "boolean"
      ? darkOverride
      : document.documentElement.getAttribute("saved-theme") === "dark";

    mermaid.initialize(buildMermaidConfig(darkMode));

    for (const node of nodes) {
      if (epoch !== renderEpoch) return;
      if (!node.isConnected) continue;
      const oldText = readMermaidSource(node);
      node.removeAttribute("data-processed");
      node.removeAttribute("data-aae-mermaid-error");
      node.textContent = oldText;
      try {
        await mermaid.run({ nodes: [node] });
        const svg = node.querySelector("svg");
        if (svg) tightenSvgViewBox(svg);
      } catch {
        node.textContent = oldText;
        node.dataset.aaeMermaidError = "true";
      }
    }

    if (epoch === renderEpoch) {
      document.dispatchEvent(new CustomEvent("aae:mermaid-rendered"));
    }
  }

  function scheduleRender(darkOverride) {
    const epoch = ++renderEpoch;
    renderQueue = renderQueue
      .catch(() => {})
      .then(() => Promise.resolve())
      .then(() => renderAll(epoch, darkOverride));
  }

  document.addEventListener("nav", () => scheduleRender());
  document.addEventListener("render", () => scheduleRender());
  document.addEventListener("themechange", (event) => {
    const detailTheme = event && event.detail && event.detail.theme;
    scheduleRender(detailTheme ? detailTheme === "dark" : undefined);
  });
})();
`

export function buildMermaidRuntimeScript() {
  return MERMAID_RUNTIME_SCRIPT
}

export function replaceMermaidCompiledRuntime(compiled) {
  const scriptMarker = "// src/scripts/mermaid.inline.ts"
  const styleMarker = "// src/styles/mermaid.inline.scss"
  const markerIndex = compiled.indexOf(scriptMarker)
  const declarationIndex = compiled.indexOf("var mermaid_inline_default =", markerIndex)
  const nextMarkerIndex = compiled.indexOf(styleMarker, declarationIndex)
  if (markerIndex < 0 || declarationIndex < 0 || nextMarkerIndex < 0) {
    throw new Error("Unable to locate the Quartz Mermaid runtime for replacement")
  }
  const patched = `${compiled.slice(0, declarationIndex)}var mermaid_inline_default = ${JSON.stringify(MERMAID_RUNTIME_SCRIPT)};\n\n${compiled.slice(nextMarkerIndex)}`
  const section = patched.slice(markerIndex, patched.indexOf(styleMarker, markerIndex))
  if (!section.includes("node.textContent = oldText;") ||
      !section.includes('securityLevel: \\"strict\\"') ||
      !section.includes("htmlLabels: false") ||
      !section.includes("static/mermaid.esm.min.mjs") ||
      section.includes(QUARTZ_MERMAID_REMOTE_URL) ||
      section.includes("node.innerHTML = oldText;")) {
    throw new Error("Unable to verify replaced compiled Mermaid runtime")
  }
  return patched
}

async function patchMermaidSecurity(pluginLock) {
  const pluginDirectory = path.join(RUNTIME_ROOT, ".quartz", "plugins", "obsidian-flavored-markdown")
  const sourceTarget = path.join(pluginDirectory, "src", "scripts", "mermaid.inline.ts")
  const compiledTarget = path.join(pluginDirectory, "dist", "index.js")
  const marker = path.join(RUNTIME_ROOT, ".aae-mermaid-security-ready")
  const patchVersion = `${pluginLock.plugins["obsidian-flavored-markdown"].commit}:security-v3-editorial-mermaid`

  await writeFile(sourceTarget, MERMAID_RUNTIME_SCRIPT, "utf8")

  const compiled = replaceMermaidCompiledRuntime(await readFile(compiledTarget, "utf8"))
  await writeFile(compiledTarget, compiled, "utf8")
  await writeFile(marker, `${patchVersion}\n`, "utf8")
}

async function patchKatexResources() {
  const pluginDirectory = path.join(RUNTIME_ROOT, ".quartz", "plugins", "latex")
  for (const target of [
    path.join(pluginDirectory, "src", "transformer.ts"),
    path.join(pluginDirectory, "dist", "index.js"),
  ]) {
    const source = await readFile(target, "utf8")
    const patched = localKatexResources(source)
    if (patched !== source) await writeFile(target, patched, "utf8")
  }
}

async function patchQuartzHead() {
  const target = path.join(RUNTIME_ROOT, "quartz", "components", "Head.tsx")
  const source = await readFile(target, "utf8")
  const patched = removeMermaidCdnPreconnect(source)
  if (patched !== source) await writeFile(target, patched, "utf8")
}

async function stageMermaidAssets() {
  const packageRoot = path.join(WEBSITE_ROOT, "node_modules", "mermaid", "dist")
  const packageChunks = path.join(packageRoot, "chunks", "mermaid.esm.min")
  const staticRoot = path.join(RUNTIME_ROOT, "quartz", "static")
  const entryTarget = path.join(staticRoot, "mermaid.esm.min.mjs")
  const chunkTarget = path.join(staticRoot, "chunks", "mermaid.esm.min")
  assertRuntimePath(entryTarget)
  assertRuntimePath(chunkTarget)

  const chunks = (await readdir(packageChunks, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs"))
  if (chunks.length === 0) throw new Error("The installed Mermaid package has no browser ESM chunks")

  await rm(chunkTarget, { recursive: true, force: true })
  await mkdir(chunkTarget, { recursive: true })
  await cp(path.join(packageRoot, "mermaid.esm.min.mjs"), entryTarget, { force: true })
  for (const chunk of chunks) {
    await cp(path.join(packageChunks, chunk.name), path.join(chunkTarget, chunk.name), { force: true })
  }
}

async function stageKatexAssets() {
  const packageRoot = path.join(WEBSITE_ROOT, "node_modules", "katex", "dist")
  const target = path.join(RUNTIME_ROOT, "quartz", "static", "katex")
  const targetFonts = path.join(target, "fonts")
  assertRuntimePath(target)
  await rm(target, { recursive: true, force: true })
  await mkdir(targetFonts, { recursive: true })
  const css = woff2OnlyKatexCss(await readFile(path.join(packageRoot, "katex.min.css"), "utf8"))
  await writeFile(path.join(target, "katex.min.css"), css, "utf8")
  for (const font of await readdir(path.join(packageRoot, "fonts"))) {
    if (font.endsWith(".woff2")) await cp(path.join(packageRoot, "fonts", font), path.join(targetFonts, font), { force: true })
  }
}

async function stageQuartzConfig(locale) {
  const definition = getSiteLocale(locale)
  const template = await readFile(path.join(WEBSITE_ROOT, "config", "quartz.config.yaml"), "utf8")
  const replacements = new Map([
    ["__AAE_PAGE_TITLE__", definition.pageTitle],
    ["__AAE_PAGE_TITLE_SUFFIX__", definition.pageTitleSuffix],
    ["__AAE_QUARTZ_LOCALE__", definition.quartzLocale],
    ["__AAE_BASE_URL__", quartzBaseUrl(locale)],
  ])
  let rendered = template
  for (const [token, value] of replacements) {
    if (!rendered.includes(token)) throw new Error(`Quartz configuration template is missing ${token}`)
    rendered = rendered.replaceAll(token, value)
  }
  if (/__AAE_[A-Z_]+__/.test(rendered)) {
    throw new Error("Quartz configuration template contains an unresolved localization token")
  }
  await writeFile(path.join(RUNTIME_ROOT, "quartz.config.yaml"), rendered, "utf8")
}

export async function bootstrapRuntime(locale = DEFAULT_LOCALE) {
  getSiteLocale(locale)
  const version = JSON.parse(await readFile(path.join(WEBSITE_ROOT, "quartz.version.json"), "utf8"))
  assertRuntimePath(RUNTIME_ROOT)
  await mkdir(path.join(CACHE_ROOT, "npm"), { recursive: true })
  await mkdir(path.join(CACHE_ROOT, "tmp"), { recursive: true })
  const commandEnv = runtimeEnvironment()

  let currentCommit = ""
  if (await exists(path.join(RUNTIME_ROOT, ".git"))) {
    try {
      currentCommit = await output("git", ["rev-parse", "HEAD"], RUNTIME_ROOT)
    } catch {
      currentCommit = ""
    }
  }

  if (currentCommit !== version.commit) {
    if (await exists(RUNTIME_ROOT)) await rm(RUNTIME_ROOT, { recursive: true, force: true })
    await mkdir(path.dirname(RUNTIME_ROOT), { recursive: true })
    await run("git", ["clone", "--depth", "1", "--branch", version.tag, version.repository, RUNTIME_ROOT], {
      cwd: WEBSITE_ROOT,
    })
    currentCommit = await output("git", ["rev-parse", "HEAD"], RUNTIME_ROOT)
    if (currentCommit !== version.commit) {
      throw new Error(`Quartz commit mismatch: expected ${version.commit}, got ${currentCommit}`)
    }
  }

  const pluginLock = await preparePluginLock(version.commit)
  await patchWindowsPluginRestore()
  await stageQuartzConfig(locale)

  const npmMarker = path.join(RUNTIME_ROOT, ".aae-npm-ready")
  const packageLockHash = await fileHash(path.join(RUNTIME_ROOT, "package-lock.json"))
  const npmReady = await exists(path.join(RUNTIME_ROOT, "node_modules")) &&
    await exists(npmMarker) &&
    (await readFile(npmMarker, "utf8")).trim() === packageLockHash
  if (!npmReady) {
    await runPackageManager("npm", ["ci"], { cwd: RUNTIME_ROOT, env: commandEnv })
    await writeFile(npmMarker, `${packageLockHash}\n`, "utf8")
  }

  const pluginMarker = path.join(RUNTIME_ROOT, ".aae-plugins-ready")
  const pluginLockHash = await fileHash(path.join(RUNTIME_ROOT, "quartz.lock.json"))
  const pluginsDirectory = path.join(RUNTIME_ROOT, ".quartz", "plugins")
  const markerMatches = await exists(pluginMarker) &&
    (await readFile(pluginMarker, "utf8")).trim() === pluginLockHash
  const pluginsReady = await exists(pluginsDirectory) &&
    await pluginTreeMatchesLock(pluginsDirectory, pluginLock)
  if (pluginsReady && !markerMatches) {
    await writeFile(pluginMarker, `${pluginLockHash}\n`, "utf8")
  }
  if (!pluginsReady) {
    assertRuntimePath(pluginsDirectory)
    await mkdir(pluginsDirectory, { recursive: true })
    for (const entry of await readdir(pluginsDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const pluginDirectory = path.join(pluginsDirectory, entry.name)
      assertRuntimePath(pluginDirectory)
      if (!REQUIRED_PLUGINS.includes(entry.name) ||
          !await pluginMatchesLock(pluginsDirectory, entry.name, pluginLock)) {
        await rm(pluginDirectory, { recursive: true, force: true })
      }
    }
    await runPackageManager("npx", ["quartz", "plugin", version.pluginCommand], {
      cwd: RUNTIME_ROOT,
      env: commandEnv,
    })
    if (!await pluginTreeMatchesLock(pluginsDirectory, pluginLock)) {
      throw new Error("Quartz plugins failed lockfile integrity verification after restore")
    }
    await writeFile(pluginMarker, `${pluginLockHash}\n`, "utf8")
  }
  await patchTagPageRootLinks(pluginLock)
  await patchSearchBasePath(pluginLock)
  await patchReadOnlyCheckboxes(pluginLock)
  await patchMermaidSecurity(pluginLock)
  await patchKatexResources()
  await patchQuartzHead()
  await cp(path.join(WEBSITE_ROOT, "overlay"), RUNTIME_ROOT, { recursive: true, force: true })
  await stageMermaidAssets()
  await stageKatexAssets()

  return { runtimeRoot: RUNTIME_ROOT, commit: currentCommit, locale }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await bootstrapRuntime()
}
