import { createHash } from "node:crypto"
import { lookup as dnsLookup } from "node:dns/promises"
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import http from "node:http"
import https from "node:https"
import { BlockList, isIP } from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { isMap, parseDocument } from "yaml"
import { DEFAULT_LOCALE, getSiteLocale } from "../config/site-locales.mjs"
import {
  rewriteStructuredRepositoryReferences,
  structuredContentRoots,
} from "../config/content-layout.mjs"

const WEBSITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DEFAULT_ROOT = path.resolve(WEBSITE_ROOT, "..")
const DEFAULT_CONFIG = path.join(WEBSITE_ROOT, "config", "freshness-policy.json")
const DEFAULT_REPORT = path.join(WEBSITE_ROOT, ".generated", "freshness", "report.json")
const DEFAULT_SUMMARY = path.join(WEBSITE_ROOT, ".generated", "freshness", "report.md")
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const ALLOWED_DISPOSITIONS = new Set([
  "continue-frozen",
  "original-replacement-candidate",
  "delete-candidate",
])
const ALLOWED_STATUS_ONLY_REASONS = new Set([
  "non-success-response",
  "probe-unavailable",
  "unstable-rendered-html",
  "version-pinned-source",
])
const BLOCKED_IPV4 = new BlockList()
const BLOCKED_IPV6 = new BlockList()
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) BLOCKED_IPV4.addSubnet(address, prefix, "ipv4")
for (const [address, prefix] of [
  ["::", 128], ["::1", 128], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["100::", 64],
  ["2001::", 32], ["2001:2::", 48], ["2001:10::", 28], ["2001:20::", 28],
  ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20], ["fc00::", 7],
  ["fe80::", 10], ["ff00::", 8],
]) BLOCKED_IPV6.addSubnet(address, prefix, "ipv6")

export class FreshnessContractError extends Error {
  constructor(errors) {
    super(`Freshness contract is invalid:\n- ${errors.join("\n- ")}`)
    this.name = "FreshnessContractError"
    this.errors = errors
  }
}

function toPosix(value) {
  return value.split(path.sep).join("/")
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function exactKeys(value, allowed, label, errors) {
  if (!isRecord(value)) {
    errors.push(`${label} must be an object`)
    return false
  }
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) errors.push(`${label} has unknown field: ${key}`)
  }
  return true
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
}

function validSourceBaseline(value) {
  return typeof value === "string" && value.trim()
    || Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string" && item.trim())
}

async function markdownFiles(directory) {
  const files = []
  async function visit(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name)
      if (entry.isDirectory()) await visit(absolute)
      else if (entry.isFile() && entry.name.endsWith(".md")) files.push(absolute)
    }
  }
  await visit(directory)
  return files
}

function parseFrontmatter(markdown, relativePath) {
  const match = markdown.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) return { fields: {}, body: markdown }
  const document = parseDocument(match[1], {
    uniqueKeys: true,
    merge: false,
    prettyErrors: false,
    logLevel: "silent",
  })
  const issue = document.errors[0] ?? document.warnings[0]
  if (issue) throw new Error(`Invalid YAML frontmatter in ${relativePath}: ${issue.code}`)
  if (!isMap(document.contents)) throw new Error(`Frontmatter must be a mapping in ${relativePath}`)
  return { fields: document.toJS(), body: markdown.slice(match[0].length) }
}

async function readMarkdownTree(root, languageDirectory) {
  const directory = path.join(root, languageDirectory)
  const rows = []
  for (const absolute of await markdownFiles(directory)) {
    const relative = toPosix(path.relative(directory, absolute))
    const markdown = await readFile(absolute, "utf8")
    const { fields, body } = parseFrontmatter(markdown, `${languageDirectory}/${relative}`)
    rows.push({ absolute, relative, fields, body })
  }
  return rows
}

async function readLocaleMarkdown(root, locale) {
  const definition = getSiteLocale(locale)
  const rows = await readMarkdownTree(root, definition.sourceDirectory)
  for (const structured of structuredContentRoots(root, locale)) {
    let files
    try {
      files = await markdownFiles(structured.root)
    } catch (error) {
      if (error?.code === "ENOENT") continue
      throw error
    }
    for (const absolute of files) {
      const sourceRelative = toPosix(path.relative(structured.root, absolute))
      const relative = structured.publicPath(sourceRelative)
      const markdown = rewriteStructuredRepositoryReferences(await readFile(absolute, "utf8"), locale)
      const repositoryRelative = toPosix(path.relative(root, absolute))
      const { fields, body } = parseFrontmatter(markdown, repositoryRelative)
      rows.push({ absolute, relative, fields, body })
    }
  }
  return rows.sort((left, right) => left.relative.localeCompare(right.relative, "zh-CN", { numeric: true }))
}

function normalizedTranslationKey(value) {
  return String(value ?? "")
    .trim()
    .replaceAll("\\", "/")
    .replace(/^Knowledge\/AI Agent Engineer\/docs-CN\//, "")
    .replace(/^docs-CN\//, "")
    .replace(/^content\/example-resources\/zh-CN\//, "")
    .replace(/^content\/example-projects\/zh-CN\//, "examples/")
    .replace(/^content\/landmarks\/zh-CN\//, "landmarks/")
    .replace(/^\/+/, "")
}

function parsePolicy(text, relativePath) {
  let json
  try {
    json = JSON.parse(text)
  } catch (error) {
    throw new Error(`Invalid JSON in ${relativePath}: ${error.message}`)
  }
  const document = parseDocument(text, {
    uniqueKeys: true,
    merge: false,
    prettyErrors: false,
    logLevel: "silent",
  })
  const issue = document.errors[0] ?? document.warnings[0]
  if (issue) throw new Error(`Invalid or duplicate policy key in ${relativePath}: ${issue.code}`)
  return json
}

function ipv6Number(address) {
  let value = address.toLowerCase().split("%")[0]
  if (value.includes(".")) {
    const index = value.lastIndexOf(":")
    const parts = value.slice(index + 1).split(".").map(Number)
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null
    const ipv4 = parts.reduce((result, part) => ((result << 8) | part) >>> 0, 0)
    value = `${value.slice(0, index)}:${((ipv4 >>> 16) & 0xffff).toString(16)}:${(ipv4 & 0xffff).toString(16)}`
  }
  const halves = value.split("::")
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(":") : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : []
  const missing = 8 - left.length - right.length
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null
  const groups = [...left, ...Array(missing).fill("0"), ...right]
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null
  return groups.reduce((result, group) => (result << 16n) | BigInt(`0x${group}`), 0n)
}

function publicIpv6(address) {
  const value = ipv6Number(address)
  if (value === null) return false
  return (value >> 125n) === 1n && !BLOCKED_IPV6.check(address, "ipv6")
}

export function isPublicAddress(address) {
  const family = isIP(address)
  return family === 4 ? !BLOCKED_IPV4.check(address, "ipv4") : family === 6 ? publicIpv6(address) : false
}

export function validatePublicSourceUrl(raw, options = {}) {
  if (typeof raw !== "string") throw new Error("Source URL must be a string")
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error("Source URL is invalid")
  }
  if (!new Set(["http:", "https:"]).has(parsed.protocol)) throw new Error("Source URL must use HTTP(S)")
  if (parsed.username || parsed.password) throw new Error("Source URL must not contain credentials")
  if (parsed.hash) throw new Error("Source URL must not contain a fragment")
  if (!options.allowNonDefaultPort && parsed.port) throw new Error("Source URL must use the default port")
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[(.*)\]$/, "$1")
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".home.arpa") || hostname.endsWith(".onion")) {
    throw new Error("Source URL hostname is not public")
  }
  if (isIP(hostname) && !options.allowPrivate && !isPublicAddress(hostname)) {
    throw new Error("Source URL IP address is not public")
  }
  return parsed
}

function declaredSourceUrls(fields, label, errors, options = {}) {
  const names = options.names ?? ["source_url", "source", "original_url", "overview_source_url"]
  const values = []
  for (const name of names) {
    const raw = fields[name]
    if (raw === undefined) continue
    const entries = name === "source" && Array.isArray(raw) ? raw : [raw]
    if (name !== "source" && typeof raw !== "string") {
      errors.push(`${label}.${name} must be a string URL`)
      continue
    }
    for (const value of entries) {
      if (typeof value !== "string") {
        errors.push(`${label}.${name} must contain only strings`)
        continue
      }
      if (!/^https?:\/\//i.test(value)) {
        if (name !== "source") errors.push(`${label}.${name} must be an absolute HTTP(S) URL`)
        continue
      }
      try {
        values.push(validatePublicSourceUrl(value).href)
      } catch (error) {
        errors.push(`${label}.${name}: ${error.message}`)
      }
    }
  }
  if (options.includeBaseline !== false && fields.source_baseline !== undefined) {
    const baselines = Array.isArray(fields.source_baseline) ? fields.source_baseline : [fields.source_baseline]
    for (const value of baselines) {
      if (typeof value !== "string" || !/^https?:\/\//i.test(value)) continue
      try {
        values.push(validatePublicSourceUrl(value).href)
      } catch (error) {
        errors.push(`${label}.source_baseline: ${error.message}`)
      }
    }
  }
  return [...new Set(values)]
}

function validateBaseline(baseline, label, errors) {
  if (!exactKeys(baseline, new Set(["captured_at", "status", "final_url", "etag", "last_modified", "sha256", "status_only_reason"]), label, errors)) return
  if (!validDate(baseline.captured_at)) errors.push(`Invalid baseline captured_at: ${label}`)
  if (!Number.isInteger(baseline.status) || baseline.status < 100 || baseline.status > 599) errors.push(`Invalid baseline status: ${label}`)
  try {
    validatePublicSourceUrl(baseline.final_url)
  } catch (error) {
    errors.push(`${label}: ${error.message}`)
  }
  for (const field of ["etag", "last_modified"]) {
    if (baseline[field] !== undefined && (typeof baseline[field] !== "string" || !baseline[field])) errors.push(`Invalid baseline ${field}: ${label}`)
  }
  if (baseline.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(baseline.sha256)) errors.push(`Invalid baseline sha256: ${label}`)
  const hasFingerprint = [baseline.etag, baseline.last_modified, baseline.sha256].some(Boolean)
  if (hasFingerprint && baseline.status_only_reason !== undefined) {
    errors.push(`Fingerprint baseline must not declare status_only_reason: ${label}`)
  } else if (!hasFingerprint && !ALLOWED_STATUS_ONLY_REASONS.has(baseline.status_only_reason)) {
    errors.push(`Baseline requires a fingerprint or valid status_only_reason: ${label}`)
  }
}

function englishReferenceStub(row) {
  return row.fields.lang === "en"
    && (row.fields.third_party_stub === true || (
      row.fields.content_origin === undefined
      && row.fields.content_status === undefined
      && typeof row.fields.source_url === "string"
      && /full body is not republished or translated here/i.test(row.body)
    ))
}

export async function validateFreshnessContract(rootArgument = DEFAULT_ROOT, configArgument = DEFAULT_CONFIG) {
  const root = path.resolve(rootArgument)
  const configPath = path.resolve(configArgument)
  const errors = []
  let policy
  try {
    policy = parsePolicy(await readFile(configPath, "utf8"), toPosix(path.relative(root, configPath)))
  } catch (error) {
    throw new FreshnessContractError([error.message])
  }

  exactKeys(policy, new Set(["schema_version", "manual_reasons", "dynamic_pages", "needs_review"]), "policy", errors)
  if (policy.schema_version !== 1) errors.push("policy.schema_version must be 1")
  exactKeys(policy.manual_reasons, new Set(Object.keys(policy.manual_reasons ?? {})), "policy.manual_reasons", errors)
  if (isRecord(policy.manual_reasons)) {
    for (const [id, reason] of Object.entries(policy.manual_reasons)) {
      if (!/^[a-z0-9-]+$/.test(id) || typeof reason !== "string" || !reason.trim()) {
        errors.push(`Invalid manual reason: ${id}`)
      }
    }
  }
  const dynamicConfig = isRecord(policy.dynamic_pages) ? policy.dynamic_pages : {}
  const reviewConfig = isRecord(policy.needs_review) ? policy.needs_review : {}
  if (!isRecord(policy.dynamic_pages)) errors.push("policy.dynamic_pages must be an object")
  if (!isRecord(policy.needs_review)) errors.push("policy.needs_review must be an object")

  let chinese = []
  let english = []
  try {
    ;[chinese, english] = await Promise.all([
      readLocaleMarkdown(root, DEFAULT_LOCALE),
      readLocaleMarkdown(root, "en"),
    ])
  } catch (error) {
    throw new FreshnessContractError([error.message])
  }
  const dynamicPages = chinese.filter((row) => row.fields.content_status === "dynamic")
  const needsReviewPages = chinese.filter((row) => row.fields.content_status === "needs-review")
  const dynamicByPath = new Map(dynamicPages.map((row) => [row.relative, row]))
  const reviewByPath = new Map(needsReviewPages.map((row) => [row.relative, row]))
  const declaredByPath = new Map()

  for (const page of dynamicPages) {
    if (!validDate(String(page.fields.source_checked ?? ""))) {
      errors.push(`Dynamic page has no valid source_checked date: docs-CN/${page.relative}`)
    }
    if (page.fields.source_baseline !== undefined && !validSourceBaseline(page.fields.source_baseline)) {
      errors.push(`Dynamic page source_baseline must be a string or string list: docs-CN/${page.relative}`)
    }
    declaredByPath.set(page.relative, declaredSourceUrls(page.fields, `docs-CN/${page.relative}`, errors))
  }
  for (const pathKey of dynamicByPath.keys()) {
    if (!Object.hasOwn(dynamicConfig, pathKey)) errors.push(`Dynamic page is missing from policy: ${pathKey}`)
  }
  for (const pathKey of Object.keys(dynamicConfig)) {
    if (!dynamicByPath.has(pathKey)) errors.push(`Policy has a stale or non-dynamic page: ${pathKey}`)
  }
  for (const pathKey of reviewByPath.keys()) {
    if (!Object.hasOwn(reviewConfig, pathKey)) errors.push(`needs-review page is missing from debt policy: ${pathKey}`)
  }
  for (const pathKey of Object.keys(reviewConfig)) {
    if (!reviewByPath.has(pathKey)) errors.push(`Debt policy has a stale or non-needs-review page: ${pathKey}`)
  }

  for (const [pathKey, entry] of Object.entries(dynamicConfig)) {
    const page = dynamicByPath.get(pathKey)
    if (!exactKeys(entry, new Set(["mode", "sources", "reason"]), `dynamic_pages.${pathKey}`, errors)) continue
    if (!new Set(["http", "manual"]).has(entry.mode)) {
      errors.push(`dynamic_pages.${pathKey}.mode must be http or manual`)
      continue
    }
    if (entry.mode === "manual") {
      if (entry.sources !== undefined) errors.push(`Manual page must not declare sources: ${pathKey}`)
      if (typeof entry.reason !== "string" || !Object.hasOwn(policy.manual_reasons ?? {}, entry.reason)) {
        errors.push(`Manual page has an unknown reason: ${pathKey}`)
      }
      if (page && declaredByPath.get(pathKey).length > 0) {
        errors.push(`Page declares a source URL but is not monitored: ${pathKey}`)
      }
      continue
    }
    if (entry.reason !== undefined) errors.push(`HTTP page must not declare a manual reason: ${pathKey}`)
    if (!Array.isArray(entry.sources) || entry.sources.length === 0) {
      errors.push(`HTTP page must declare at least one source: ${pathKey}`)
      continue
    }
    const configuredUrls = []
    for (const [index, source] of entry.sources.entries()) {
      const label = `dynamic_pages.${pathKey}.sources[${index}]`
      if (!exactKeys(source, new Set(["url", "baseline"]), label, errors)) continue
      try {
        configuredUrls.push(validatePublicSourceUrl(source.url).href)
      } catch (error) {
        errors.push(`${label}: ${error.message}`)
      }
      validateBaseline(source.baseline, `${label}.baseline`, errors)
    }
    const declaredUrls = page ? declaredByPath.get(pathKey).sort() : []
    const uniqueConfigured = [...new Set(configuredUrls)].sort()
    if (configuredUrls.length !== uniqueConfigured.length) errors.push(`HTTP page repeats a source URL: ${pathKey}`)
    if (JSON.stringify(declaredUrls) !== JSON.stringify(uniqueConfigured)) {
      errors.push(`HTTP policy sources do not match declared page sources: ${pathKey}`)
    }
  }

  for (const [pathKey, entry] of Object.entries(reviewConfig)) {
    if (!exactKeys(entry, new Set(["disposition", "reason"]), `needs_review.${pathKey}`, errors)) continue
    if (!ALLOWED_DISPOSITIONS.has(entry.disposition)) errors.push(`Invalid debt disposition: ${pathKey}`)
    if (typeof entry.reason !== "string" || !entry.reason.trim()) errors.push(`Debt entry needs a reason: ${pathKey}`)
  }

  const englishByKey = new Map()
  for (const row of english) {
    const key = normalizedTranslationKey(row.fields.translation_key)
    if (!key) continue
    const bucket = englishByKey.get(key) ?? []
    bucket.push(row)
    englishByKey.set(key, bucket)
  }
  for (const page of dynamicPages) {
    const counterparts = englishByKey.get(page.relative) ?? []
    if (counterparts.length !== 1) {
      errors.push(`Dynamic page needs exactly one English counterpart: ${page.relative}`)
      continue
    }
    const counterpart = counterparts[0]
    const stub = englishReferenceStub(counterpart)
    if (!stub && counterpart.fields.content_status !== "dynamic") {
      errors.push(`English content_status differs from Chinese authority: ${counterpart.relative}`)
    }
    if (!stub && String(counterpart.fields.source_checked ?? "") !== String(page.fields.source_checked ?? "")) {
      errors.push(`English source_checked differs from Chinese authority: ${counterpart.relative}`)
    }
    if (counterpart.fields.source_baseline !== undefined && !validSourceBaseline(counterpart.fields.source_baseline)) {
      errors.push(`English source_baseline must be a string or string list: ${counterpart.relative}`)
    }
    const sourceOptions = stub
      ? { names: ["source_url", "source"], includeBaseline: false }
      : undefined
    const chineseUrls = stub
      ? declaredSourceUrls(page.fields, `docs-CN/${page.relative}`, [], sourceOptions).sort()
      : declaredByPath.get(page.relative).sort()
    const englishUrls = declaredSourceUrls(counterpart.fields, `docs-EN/${counterpart.relative}`, errors, sourceOptions).sort()
    if (JSON.stringify(chineseUrls) !== JSON.stringify(englishUrls)) {
      errors.push(`English source URLs differ from Chinese authority: ${counterpart.relative}`)
    }
    if (!stub) {
      for (const field of ["source_version", "source_commit"]) {
        if (JSON.stringify(counterpart.fields[field] ?? null) !== JSON.stringify(page.fields[field] ?? null)) {
          errors.push(`English ${field} differs from Chinese authority: ${counterpart.relative}`)
        }
      }
    }
  }

  if (errors.length) throw new FreshnessContractError(errors)
  return { root, configPath, policy, dynamicPages, needsReviewPages }
}

async function resolvePublicAddress(hostname, options = {}) {
  if (isIP(hostname)) {
    if (!options.allowPrivate && !isPublicAddress(hostname)) throw new Error(`Resolved address is not public: ${hostname}`)
    return { address: hostname, family: isIP(hostname) }
  }
  const addresses = await (options.lookup ?? dnsLookup)(hostname, { all: true, verbatim: true })
  if (!Array.isArray(addresses) || addresses.length === 0) throw new Error(`DNS returned no addresses for ${hostname}`)
  if (!options.allowPrivate) {
    const blocked = addresses.find(({ address }) => !isPublicAddress(address))
    if (blocked) throw new Error(`DNS resolved ${hostname} to a non-public address`)
  }
  return addresses[0]
}

function requestOnce(url, options) {
  return new Promise(async (resolve, reject) => {
    let request
    let settled = false
    const timeoutError = Object.assign(new Error(`Request timed out after ${options.timeoutMs}ms`), { code: "timeout" })
    const timer = setTimeout(() => {
      if (request) request.destroy(timeoutError)
      else fail(timeoutError)
    }, options.timeoutMs)
    const succeed = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const fail = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    }
    let selected
    try {
      selected = await resolvePublicAddress(url.hostname, options)
    } catch (error) {
      fail(error)
      return
    }
    if (settled) return
    const transport = url.protocol === "https:" ? https : http
    request = transport.request(url, {
      method: "GET",
      headers: {
        Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.1",
        "Accept-Encoding": "identity",
        "User-Agent": "AI-Agent-Engineer-Freshness/1.0",
      },
      lookup: (_hostname, lookupOptions, callback) => {
        if (lookupOptions?.all) callback(null, [selected])
        else callback(null, selected.address, selected.family)
      },
    }, (response) => {
      const status = response.statusCode ?? 0
      const location = response.headers.location
      if (REDIRECT_STATUSES.has(status) && location) {
        succeed({ redirect: location, status })
        response.destroy()
        return
      }
      const contentLength = Number(response.headers["content-length"] ?? 0)
      let finished = false
      const finish = (payload) => {
        if (finished || settled) return
        finished = true
        succeed(payload)
      }
      if (Number.isFinite(contentLength) && contentLength > options.maxBytes) {
        response.destroy()
        finish({ status, headers: response.headers, bytes: 0, sha256: null, too_large: true })
        return
      }
      const chunks = []
      let bytes = 0
      response.on("error", (error) => {
        if (!finished) fail(error)
      })
      response.on("aborted", () => fail(Object.assign(new Error("Response was aborted"), { code: "response-aborted" })))
      response.on("data", (chunk) => {
        bytes += chunk.length
        if (bytes > options.maxBytes) {
          response.destroy()
          finish({ status, headers: response.headers, bytes: options.maxBytes, sha256: null, too_large: true })
          return
        }
        chunks.push(chunk)
      })
      response.on("end", () => {
        const body = Buffer.concat(chunks)
        finish({
          status,
          headers: response.headers,
          bytes: body.length,
          sha256: createHash("sha256").update(body).digest("hex"),
          too_large: false,
        })
      })
    })
    request.on("error", fail)
    request.end()
  })
}

export async function fetchPublicUrl(raw, options = {}) {
  const settings = {
    timeoutMs: options.timeoutMs ?? 10_000,
    maxBytes: options.maxBytes ?? 1_000_000,
    maxRedirects: options.maxRedirects ?? 5,
    lookup: options.lookup,
    allowPrivate: options.allowPrivateForTests === true,
  }
  const deadline = Date.now() + settings.timeoutMs
  let current = validatePublicSourceUrl(raw, {
    allowPrivate: settings.allowPrivate,
    allowNonDefaultPort: settings.allowPrivate,
  })
  const redirects = []
  for (let index = 0; ; index += 1) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw Object.assign(new Error(`Request timed out after ${settings.timeoutMs}ms`), { code: "timeout" })
    const response = await requestOnce(current, { ...settings, timeoutMs: remaining })
    if (!response.redirect) {
      const headers = response.headers
      return {
        status: response.status,
        final_url: current.href,
        redirects,
        etag: typeof headers.etag === "string" ? headers.etag : null,
        last_modified: typeof headers["last-modified"] === "string" ? headers["last-modified"] : null,
        cache_control: typeof headers["cache-control"] === "string" ? headers["cache-control"] : null,
        expires: typeof headers.expires === "string" ? headers.expires : null,
        retry_after: typeof headers["retry-after"] === "string" ? headers["retry-after"] : null,
        bytes: response.bytes,
        sha256: response.sha256,
        too_large: response.too_large,
      }
    }
    if (index >= settings.maxRedirects) throw Object.assign(new Error("Redirect limit exceeded"), { code: "redirect-limit" })
    const next = validatePublicSourceUrl(new URL(response.redirect, current).href, {
      allowPrivate: settings.allowPrivate,
      allowNonDefaultPort: settings.allowPrivate,
    })
    if (current.protocol === "https:" && next.protocol !== "https:") {
      throw Object.assign(new Error("HTTPS source redirected to HTTP"), { code: "redirect-downgrade" })
    }
    redirects.push({ status: response.status, from: current.href, to: next.href })
    current = next
  }
}

function baselineDifferences(baseline, observation) {
  const fields = [
    ["status", observation.status],
    ["final_url", observation.final_url],
    ["etag", observation.etag],
    ["last_modified", observation.last_modified],
    ["sha256", observation.sha256],
  ]
  return fields
    .filter(([field]) => baseline[field] !== undefined)
    .filter(([field, actual]) => baseline[field] !== actual)
    .map(([field, actual]) => ({ field, expected: baseline[field], actual }))
}

function sourceStatus(observation, differences) {
  if (observation.too_large) return "response-too-large"
  if (observation.status === 429) return "rate-limited"
  if (observation.status === 404) return "not-found"
  if (observation.status < 200 || observation.status >= 300) return "unavailable"
  return differences.length ? "changed" : "healthy"
}

function errorStatus(error) {
  if (error?.code === "timeout") return "timeout"
  if (error?.code === "response-too-large") return "response-too-large"
  return "unavailable"
}

async function mapConcurrent(values, concurrency, callback) {
  const results = new Array(values.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (next < values.length) {
      const index = next
      next += 1
      results[index] = await callback(values[index], index)
    }
  }))
  return results
}

export async function runFreshnessCheck(contract, options = {}) {
  const targets = new Map()
  for (const [page, entry] of Object.entries(contract.policy.dynamic_pages)) {
    if (entry.mode !== "http") continue
    for (const source of entry.sources) {
      const normalized = validatePublicSourceUrl(source.url).href
      const target = targets.get(normalized) ?? { url: normalized, pages: [], baselines: [] }
      target.pages.push(page)
      target.baselines.push({ page, baseline: source.baseline })
      targets.set(normalized, target)
    }
  }
  const fetchPage = options.fetchPage ?? fetchPublicUrl
  const sources = await mapConcurrent([...targets.values()], options.concurrency ?? 4, async (target) => {
    const status_only_reasons = target.baselines
      .filter(({ baseline }) => baseline.status_only_reason)
      .map(({ page, baseline }) => ({ page, reason: baseline.status_only_reason }))
    const coverage = status_only_reasons.length ? "availability-only" : "content-change"
    try {
      const observation = await fetchPage(target.url, options)
      const baseline_changes = target.baselines.flatMap(({ page, baseline }) => baselineDifferences(baseline, observation).map((difference) => ({ page, ...difference })))
      const no_cache_headers = !observation.etag && !observation.last_modified && !observation.cache_control && !observation.expires
      return {
        url: target.url,
        pages: target.pages,
        coverage,
        status_only_reasons,
        outcome: sourceStatus(observation, baseline_changes),
        ...observation,
        no_cache_headers,
        baseline_changes,
        error: null,
      }
    } catch (error) {
      return {
        url: target.url,
        pages: target.pages,
        coverage,
        status_only_reasons,
        outcome: errorStatus(error),
        status: null,
        final_url: null,
        redirects: [],
        etag: null,
        last_modified: null,
        cache_control: null,
        expires: null,
        retry_after: null,
        bytes: 0,
        sha256: null,
        no_cache_headers: true,
        baseline_changes: [],
        error: String(error?.message ?? error).slice(0, 500),
      }
    }
  })
  const manual_pages = Object.entries(contract.policy.dynamic_pages)
    .filter(([, entry]) => entry.mode === "manual")
    .map(([page, entry]) => ({ page, reason: entry.reason, explanation: contract.policy.manual_reasons[entry.reason] }))
  const needs_review = Object.entries(contract.policy.needs_review)
    .map(([page, entry]) => ({ page, ...entry }))
  const outcomeCounts = Object.fromEntries(["healthy", "changed", "rate-limited", "not-found", "timeout", "response-too-large", "unavailable"].map((status) => [status, sources.filter((source) => source.outcome === status).length]))
  const coverageCounts = {
    content_change_sources: sources.filter((source) => source.coverage === "content-change").length,
    availability_only_sources: sources.filter((source) => source.coverage === "availability-only").length,
  }
  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    status: "complete",
    summary: {
      dynamic_pages: contract.dynamicPages.length,
      automatic_pages: Object.values(contract.policy.dynamic_pages).filter((entry) => entry.mode === "http").length,
      unique_sources: sources.length,
      manual_pages: manual_pages.length,
      needs_review_pages: needs_review.length,
      ...coverageCounts,
      ...outcomeCounts,
    },
    sources,
    manual_pages,
    needs_review,
    note: "HTTP status, redirects, cache headers, and fingerprints identify review candidates; they do not prove that page claims remain correct.",
  }
}

function markdownCell(value) {
  return String(value ?? "").replaceAll("|", "\\|").replaceAll("\n", " ")
}

export function renderFreshnessSummary(report) {
  if (report.status === "invalid") {
    return ["# Dynamic content freshness", "", "Repository contract validation failed.", "", ...report.errors.map((error) => `- ${error}`), ""].join("\n")
  }
  const lines = [
    "# Dynamic content freshness",
    "",
    `Generated: ${report.generated_at}`,
    "",
    `- Dynamic pages: ${report.summary.dynamic_pages} (${report.summary.automatic_pages} automatic, ${report.summary.manual_pages} manual)`,
    `- Unique HTTP sources: ${report.summary.unique_sources}`,
    `- Coverage: ${report.summary.content_change_sources} content-change; ${report.summary.availability_only_sources} availability-only`,
    `- Healthy: ${report.summary.healthy}; changed: ${report.summary.changed}; unavailable/limited: ${report.summary["rate-limited"] + report.summary["not-found"] + report.summary.timeout + report.summary["response-too-large"] + report.summary.unavailable}`,
    `- needs-review debt: ${report.summary.needs_review_pages}`,
    "",
    `> ${report.note}`,
    "",
    "## HTTP sources",
    "",
    "| Outcome | Coverage | HTTP | Source | Pages | Cache headers |",
    "| --- | --- | ---: | --- | ---: | --- |",
  ]
  for (const source of report.sources) {
    lines.push(`| ${markdownCell(source.outcome)} | ${source.coverage} | ${source.status ?? "-"} | ${markdownCell(source.url)} | ${source.pages.length} | ${source.no_cache_headers ? "none" : "present"} |`)
    if (source.error) lines.push(`| ↳ error | | | ${markdownCell(source.error)} | | |`)
    for (const change of source.baseline_changes) lines.push(`| ↳ baseline | | | ${markdownCell(`${change.page}: ${change.field}`)} | | changed |`)
  }
  lines.push("", "## Manual dynamic pages", "")
  for (const page of report.manual_pages) lines.push(`- \`${page.page}\` — ${page.explanation}`)
  lines.push("", "## needs-review debt", "")
  for (const page of report.needs_review) lines.push(`- \`${page.page}\` — **${page.disposition}**: ${page.reason}`)
  lines.push("")
  return lines.join("\n")
}

async function writeOutput(file, content) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, content, "utf8")
}

function parseArguments(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === "--validate-only") options.validate_only = true
    else if (new Set(["--root", "--config", "--report", "--summary"]).has(argument)) {
      if (!argv[index + 1]) throw new Error(`${argument} requires a value`)
      options[argument.slice(2)] = argv[index + 1]
      index += 1
    } else throw new Error(`Unknown argument: ${argument}`)
  }
  return options
}

async function main() {
  const args = parseArguments(process.argv.slice(2))
  const root = path.resolve(args.root ?? DEFAULT_ROOT)
  const config = path.resolve(args.config ?? DEFAULT_CONFIG)
  const reportPath = path.resolve(args.report ?? DEFAULT_REPORT)
  const summaryPath = path.resolve(args.summary ?? DEFAULT_SUMMARY)
  try {
    const contract = await validateFreshnessContract(root, config)
    if (args.validate_only) {
      console.log(`Freshness contract valid: dynamic=${contract.dynamicPages.length}, needs-review=${contract.needsReviewPages.length}`)
      return
    }
    const report = await runFreshnessCheck(contract)
    const summary = renderFreshnessSummary(report)
    await writeOutput(reportPath, `${JSON.stringify(report, null, 2)}\n`)
    await writeOutput(summaryPath, summary)
    if (process.env.GITHUB_STEP_SUMMARY) await writeOutput(path.resolve(process.env.GITHUB_STEP_SUMMARY), summary)
    console.log(`Freshness check complete: healthy=${report.summary.healthy}, changed=${report.summary.changed}, manual=${report.summary.manual_pages}, needs-review=${report.summary.needs_review_pages}`)
  } catch (error) {
    if (!(error instanceof FreshnessContractError)) throw error
    const report = { schema_version: 1, generated_at: new Date().toISOString(), status: "invalid", errors: error.errors }
    const summary = renderFreshnessSummary(report)
    await writeOutput(reportPath, `${JSON.stringify(report, null, 2)}\n`)
    await writeOutput(summaryPath, summary)
    if (process.env.GITHUB_STEP_SUMMARY) await writeOutput(path.resolve(process.env.GITHUB_STEP_SUMMARY), summary)
    throw error
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
