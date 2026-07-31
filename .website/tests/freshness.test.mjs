import assert from "node:assert/strict"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import http from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import test from "node:test"
import {
  fetchPublicUrl,
  isPublicAddress,
  renderFreshnessSummary,
  runFreshnessCheck,
  validateFreshnessContract,
  validatePublicSourceUrl,
} from "../scripts/check-freshness.mjs"
import { syncRollingIssue } from "../scripts/sync-freshness-issue.mjs"

async function withFixture(callback, options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "aae-freshness-"))
  try {
    await mkdir(path.join(root, "docs-CN", "课程"), { recursive: true })
    await mkdir(path.join(root, "docs-EN", "course"), { recursive: true })
    await mkdir(path.join(root, ".website", "config"), { recursive: true })
    await writeFile(
      path.join(root, "docs-CN", "课程", "页面.md"),
      [
        "---",
        "title: 页面",
        "content_origin: original",
        "content_status: dynamic",
        "source_checked: 2026-07-31",
        "source_url: https://example.com/docs",
        "---",
        "",
        "# 页面",
        "",
      ].join("\n"),
    )
    await writeFile(
      path.join(root, "docs-EN", "course", "page.md"),
      [
        "---",
        "title: Page",
        "content_origin: original",
        `content_status: ${options.englishStatus ?? "dynamic"}`,
        "source_checked: 2026-07-31",
        "source_url: https://example.com/docs",
        "lang: en",
        "translation_key: 课程/页面.md",
        "translation_source_hash: fixture",
        "---",
        "",
        "# Page",
        "",
      ].join("\n"),
    )
    const policy = options.policy ?? {
      schema_version: 1,
      manual_reasons: {
        "human-review": "A human must verify this page.",
      },
      dynamic_pages: {
        "课程/页面.md": {
          mode: "http",
          sources: [{
            url: "https://example.com/docs",
            baseline: {
              captured_at: "2026-07-31",
              status: 200,
              final_url: "https://example.com/docs",
              etag: '"fixture-v1"',
            },
          }],
        },
      },
      needs_review: {},
    }
    const config = path.join(root, ".website", "config", "freshness-policy.json")
    await writeFile(config, `${JSON.stringify(policy, null, 2)}\n`)
    return await callback(root, config)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test("the checked-in freshness contract covers every dynamic and needs-review page", async () => {
  const contract = await validateFreshnessContract()
  assert.ok(contract.dynamicPages.length > 0)
  assert.equal(Object.keys(contract.policy.dynamic_pages).length, contract.dynamicPages.length)
  assert.equal(Object.keys(contract.policy.needs_review).length, contract.needsReviewPages.length)
})

test("repository metadata fails closed on missing coverage and bilingual status drift", async () => {
  await withFixture(async (root, config) => {
    const policy = JSON.parse(await (await import("node:fs/promises")).readFile(config, "utf8"))
    policy.dynamic_pages = {}
    await writeFile(config, `${JSON.stringify(policy, null, 2)}\n`)
    await assert.rejects(validateFreshnessContract(root, config), /missing from policy/)
  })
  await withFixture(
    async (root, config) => assert.rejects(validateFreshnessContract(root, config), /English content_status differs/),
    { englishStatus: "validated" },
  )
  await withFixture(async (root, config) => {
    const policy = JSON.parse(await (await import("node:fs/promises")).readFile(config, "utf8"))
    delete policy.dynamic_pages["课程/页面.md"].sources[0].baseline.etag
    await writeFile(config, `${JSON.stringify(policy, null, 2)}\n`)
    await assert.rejects(validateFreshnessContract(root, config), /requires a fingerprint or valid status_only_reason/)
    policy.dynamic_pages["课程/页面.md"].sources[0].baseline.status_only_reason = "probe-unavailable"
    await writeFile(config, `${JSON.stringify(policy, null, 2)}\n`)
    await assert.doesNotReject(validateFreshnessContract(root, config))
  })
  await withFixture(async (root, config) => {
    const policy = JSON.parse(await readFile(config, "utf8"))
    policy.dynamic_pages["课程/页面.md"].sources[0].url = ["https://example.com/docs"]
    await writeFile(config, `${JSON.stringify(policy, null, 2)}\n`)
    await assert.rejects(validateFreshnessContract(root, config), /Source URL must be a string/)
  })
  await withFixture(async (root, config) => {
    const policy = JSON.parse(await readFile(config, "utf8"))
    policy.dynamic_pages["课程/页面.md"].sources[0].baseline.final_url = ["https://example.com/docs"]
    await writeFile(config, `${JSON.stringify(policy, null, 2)}\n`)
    await assert.rejects(validateFreshnessContract(root, config), /Source URL must be a string/)
  })
  await withFixture(async (root, config) => {
    const chinese = path.join(root, "docs-CN", "课程", "页面.md")
    const markdown = await readFile(chinese, "utf8")
    await writeFile(chinese, markdown.replace("source_url: https://example.com/docs", "source_url:\n  - https://example.com/docs"))
    await assert.rejects(validateFreshnessContract(root, config), /source_url must be a string URL/)
  })
  await withFixture(async (root, config) => {
    const english = path.join(root, "docs-EN", "course", "page.md")
    const markdown = await readFile(english, "utf8")
    await writeFile(english, markdown.replace("source_url: https://example.com/docs", "source_url: https://example.com/docs\noriginal_url: https://example.com/extra"))
    await assert.rejects(validateFreshnessContract(root, config), /English source URLs differ/)
  })
  await withFixture(async (root, config) => {
    const chinese = path.join(root, "docs-CN", "课程", "页面.md")
    await writeFile(chinese, `\uFEFF${await readFile(chinese, "utf8")}`)
    await assert.doesNotReject(validateFreshnessContract(root, config))
  })
})

test("public English source stubs remain valid while malformed baselines fail closed", async () => {
  await withFixture(async (root, config) => {
    await writeFile(
      path.join(root, "docs-EN", "course", "page.md"),
      [
        "---",
        "title: Upstream reference",
        "third_party_stub: true",
        "source_url: https://example.com/docs",
        "lang: en",
        "translation_key: 课程/页面.md",
        "translation_source_hash: fixture",
        "---",
        "",
        "# Upstream reference",
        "",
      ].join("\n"),
    )
    await assert.doesNotReject(validateFreshnessContract(root, config))
    await writeFile(
      path.join(root, "docs-CN", "课程", "页面.md"),
      [
        "---",
        "title: 页面",
        "content_origin: original",
        "content_status: dynamic",
        "source_checked: 2026-07-31",
        "source_url: https://example.com/docs",
        "source_baseline:",
        "  - label: invalid mapping",
        "---",
        "",
      ].join("\n"),
    )
    await assert.rejects(validateFreshnessContract(root, config), /source_baseline must be a string or string list/)
  })
})

test("source URLs reject credentials, unsafe schemes, private addresses, and metadata endpoints", () => {
  for (const value of [
    "file:///etc/passwd",
    "https://user:secret@example.com/docs",
    "http://localhost/docs",
    "http://127.0.0.1/docs",
    "http://2130706433/docs",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "https://example.com:8443/docs",
    "https://example.com/docs#fragment",
  ]) {
    assert.throws(() => validatePublicSourceUrl(value))
  }
  assert.equal(validatePublicSourceUrl("https://example.com/docs").href, "https://example.com/docs")
  assert.throws(() => validatePublicSourceUrl(["https://example.com/docs"]), /must be a string/)
  assert.equal(isPublicAddress("8.8.8.8"), true)
  assert.equal(isPublicAddress("10.0.0.1"), false)
  assert.equal(isPublicAddress("2606:4700:4700::1111"), true)
  assert.equal(isPublicAddress("2001:db8::1"), false)
  assert.equal(isPublicAddress("2001::1"), false)
  assert.equal(isPublicAddress("2001:20::1"), false)
  assert.equal(isPublicAddress("2002:c000:0204::1"), false)
  assert.throws(
    () => validatePublicSourceUrl("https://user:secret@example.com/docs"),
    (error) => !error.message.includes("user") && !error.message.includes("secret"),
  )
})

test("DNS results containing a private address are rejected before a connection", async () => {
  await assert.rejects(
    fetchPublicUrl("https://example.com/docs", {
      lookup: async () => [{ address: "127.0.0.1", family: 4 }],
    }),
    /non-public address/,
  )
})

test("HTTP fixtures cover redirects, cache headers, no-cache responses, and timeouts", async () => {
  let closeHangingRedirect
  const hangingRedirectClosed = new Promise((resolve) => { closeHangingRedirect = resolve })
  const server = http.createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { Location: "/ok" })
      response.end()
    } else if (request.url === "/ok") {
      response.writeHead(200, { ETag: '"fixture-v1"' })
      response.end("ok")
    } else if (request.url === "/slow") {
      setTimeout(() => response.end("late"), 100)
    } else if (request.url === "/trickle") {
      let writes = 0
      const interval = setInterval(() => {
        if (response.destroyed || writes === 10) {
          clearInterval(interval)
          if (!response.destroyed) response.end()
          return
        }
        response.write("x")
        writes += 1
      }, 10)
    } else if (request.url === "/loop") {
      response.writeHead(302, { Location: "/loop" })
      response.end()
    } else if (request.url === "/delayed-redirect") {
      setTimeout(() => {
        response.writeHead(302, { Location: "/delayed-ok" })
        response.end()
      }, 15)
    } else if (request.url === "/delayed-ok") {
      setTimeout(() => response.end("ok"), 15)
    } else if (request.url === "/hanging-redirect") {
      request.socket.once("close", closeHangingRedirect)
      response.writeHead(302, { Location: "/ok" })
      response.flushHeaders()
    } else if (request.url === "/large") {
      response.end("0123456789")
    } else {
      response.writeHead(200)
      response.end("no-cache")
    }
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  try {
    const { port } = server.address()
    const redirected = await fetchPublicUrl(`http://127.0.0.1:${port}/redirect`, {
      allowPrivateForTests: true,
    })
    assert.equal(redirected.status, 200)
    assert.equal(redirected.redirects.length, 1)
    assert.equal(redirected.etag, '"fixture-v1"')
    const noCache = await fetchPublicUrl(`http://127.0.0.1:${port}/no-cache`, {
      allowPrivateForTests: true,
    })
    assert.equal(noCache.etag, null)
    assert.equal(noCache.last_modified, null)
    await assert.rejects(
      fetchPublicUrl(`http://127.0.0.1:${port}/slow`, {
        allowPrivateForTests: true,
        timeoutMs: 20,
      }),
      /timed out/,
    )
    const hangingRedirect = await fetchPublicUrl(`http://127.0.0.1:${port}/hanging-redirect`, {
      allowPrivateForTests: true,
    })
    assert.equal(hangingRedirect.status, 200)
    await Promise.race([
      hangingRedirectClosed,
      new Promise((_, reject) => setTimeout(() => reject(new Error("Redirect socket remained open")), 200)),
    ])
    await assert.rejects(
      fetchPublicUrl(`http://127.0.0.1:${port}/trickle`, {
        allowPrivateForTests: true,
        timeoutMs: 35,
      }),
      /timed out/,
    )
    await assert.rejects(
      fetchPublicUrl(`http://127.0.0.1:${port}/loop`, {
        allowPrivateForTests: true,
        maxRedirects: 1,
      }),
      /Redirect limit exceeded/,
    )
    await assert.rejects(
      fetchPublicUrl(`http://127.0.0.1:${port}/delayed-redirect`, {
        allowPrivateForTests: true,
        timeoutMs: 25,
      }),
      /timed out/,
    )
    const limited = await fetchPublicUrl(`http://127.0.0.1:${port}/large`, {
      allowPrivateForTests: true,
      maxBytes: 4,
    })
    assert.equal(limited.status, 200)
    assert.equal(limited.too_large, true)
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

function observation(overrides = {}) {
  return {
    status: 200,
    final_url: "https://example.com/docs",
    redirects: [],
    etag: '"v1"',
    last_modified: null,
    cache_control: "max-age=60",
    expires: null,
    retry_after: null,
    bytes: 2,
    sha256: "a".repeat(64),
    too_large: false,
    ...overrides,
  }
}

function contractFor(entries) {
  return {
    dynamicPages: Object.keys(entries).map((relative) => ({ relative })),
    needsReviewPages: [],
    policy: {
      manual_reasons: { "human-review": "A human must verify this page." },
      dynamic_pages: entries,
      needs_review: {},
    },
  }
}

test("source outcomes report coverage, failures, and disappearing validators without throwing", async () => {
  const statuses = new Map([
    ["https://example.com/ok", observation({ final_url: "https://example.com/ok" })],
    ["https://example.com/rate", observation({ status: 429, final_url: "https://example.com/rate", retry_after: "60" })],
    ["https://example.com/missing", observation({ status: 404, final_url: "https://example.com/missing" })],
    ["https://example.com/no-cache", observation({ final_url: "https://example.com/no-cache", etag: null, cache_control: null })],
    ["https://example.com/changed", observation({ final_url: "https://example.com/changed", sha256: "b".repeat(64) })],
  ])
  const entries = Object.fromEntries([...statuses.keys()].map((url, index) => [
    `课程/${index}.md`,
    {
      mode: "http",
      sources: [{
        url,
        baseline: {
          captured_at: "2026-07-31",
          status: index === 1 ? 429 : index === 2 ? 404 : 200,
          final_url: url,
          ...(url.endsWith("changed") ? { sha256: "a".repeat(64) } : {}),
          ...(url.endsWith("no-cache") ? { etag: '"v1"' } : {}),
          ...(!url.endsWith("changed") && !url.endsWith("no-cache") ? { status_only_reason: "probe-unavailable" } : {}),
        },
      }],
    },
  ]))
  const report = await runFreshnessCheck(contractFor(entries), {
    fetchPage: async (url) => statuses.get(url),
  })
  assert.equal(report.summary.healthy, 1)
  assert.equal(report.summary["rate-limited"], 1)
  assert.equal(report.summary["not-found"], 1)
  assert.equal(report.summary.changed, 2)
  assert.equal(report.summary.content_change_sources, 2)
  assert.equal(report.summary.availability_only_sources, 3)
  assert.equal(report.sources.find((source) => source.url.endsWith("no-cache")).no_cache_headers, true)
  assert.equal(report.sources.find((source) => source.url.endsWith("no-cache")).baseline_changes[0].field, "etag")
  assert.match(renderFreshnessSummary(report), /3 availability-only/)
  assert.match(renderFreshnessSummary(report), /HTTP status.*do not prove/)
})

test("duplicate source URLs are fetched once and retain every page", async () => {
  let calls = 0
  const baseline = { captured_at: "2026-07-31", status: 200, final_url: "https://example.com/docs", status_only_reason: "probe-unavailable" }
  const report = await runFreshnessCheck(contractFor({
    "课程/a.md": { mode: "http", sources: [{ url: "https://example.com/docs", baseline }] },
    "课程/b.md": { mode: "http", sources: [{ url: "https://example.com/docs", baseline }] },
  }), {
    fetchPage: async () => {
      calls += 1
      return observation()
    },
  })
  assert.equal(calls, 1)
  assert.equal(report.sources[0].pages.length, 2)
})

function mockResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body },
  }
}

test("rolling issue synchronization updates one marked issue and creates only when absent", async () => {
  const summary = "# Dynamic content freshness\n\nFixture summary."
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if ((init.method ?? "GET") === "GET") {
      if (url.endsWith("page=1")) return mockResponse(200, Array.from({ length: 100 }, (_, number) => ({ number, title: "other", body: "" })))
      return mockResponse(200, [{ number: 7, title: "renamed by a maintainer", body: "<!-- ai-agent-engineer-freshness -->" }])
    }
    return mockResponse(200, { number: 7, html_url: "https://github.com/example/repo/issues/7" })
  }
  const updated = await syncRollingIssue(summary, { token: "fixture", repository: "example/repo", fetchImpl })
  assert.equal(updated.action, "updated")
  assert.equal(calls[2].init.method, "PATCH")
  assert.equal(JSON.parse(calls[2].init.body).state, "open")
  assert.equal(JSON.parse(calls[2].init.body).title, "[maintenance] Dynamic content freshness report")

  const createCalls = []
  const createFetch = async (url, init) => {
    createCalls.push({ url, init })
    if ((init.method ?? "GET") === "GET") return mockResponse(200, [])
    return mockResponse(201, { number: 8, html_url: "https://github.com/example/repo/issues/8" })
  }
  const created = await syncRollingIssue(summary, { token: "fixture", repository: "example/repo", fetchImpl: createFetch })
  assert.equal(created.action, "created")
  assert.equal(createCalls[1].init.method, "POST")
})
