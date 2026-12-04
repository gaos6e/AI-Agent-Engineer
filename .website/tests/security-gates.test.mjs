import test from "node:test"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { runtimeEnvironment } from "../scripts/bootstrap-runtime.mjs"
import { containsNonAnonSupabaseRoleJwt, scanPublicRepository, validateWorkflow } from "../scripts/scan-public-repository.mjs"
import { readPublicAuthConfig } from "../config/public-auth.mjs"

async function withRepositoryFixture(callback) {
  const root = mkdtempSync(path.join(tmpdir(), "aae-security-"))
  try {
    writeFileSync(path.join(root, "README.md"), "safe")
    return await callback(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test("runtime rewrites pinned public GitHub SSH dependencies to HTTPS only for child processes", () => {
  const environment = runtimeEnvironment()
  assert.equal(environment.GIT_CONFIG_COUNT, "2")
  assert.equal(environment.GIT_CONFIG_KEY_0, "url.https://github.com/.insteadOf")
  assert.equal(environment.GIT_CONFIG_VALUE_0, "ssh://git@github.com/")
  assert.equal(environment.GIT_CONFIG_KEY_1, "url.https://github.com/.insteadOf")
  assert.equal(environment.GIT_CONFIG_VALUE_1, "git@github.com:")
})

test("repository scanner permits only the documented environment template", async () => {
  await withRepositoryFixture(async (root) => {
    writeFileSync(path.join(root, ".env.example"), "API_KEY=replace-me")
    await assert.doesNotReject(scanPublicRepository(root))
    writeFileSync(path.join(root, ".env.production"), "API_KEY=replace-me")
    await assert.rejects(
      scanPublicRepository(root),
      /Sensitive configuration filename/,
    )
  })
})

test("public Supabase configuration accepts only browser-safe credentials", () => {
  const jwt = (role) => [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(JSON.stringify({ role })).toString("base64url"),
    "signature-long-enough",
  ].join(".")
  assert.deepEqual(readPublicAuthConfig({}), { enabled: false, url: "", key: "", magicLinkEnabled: false })
  assert.equal(readPublicAuthConfig({
    PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt("anon"),
    PUBLIC_MAGIC_LINK_ENABLED: "true",
  }).magicLinkEnabled, true)
  assert.equal(readPublicAuthConfig({
    PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    PUBLIC_SUPABASE_PUBLISHABLE_KEY: `sb_publishable_${"x".repeat(24)}`,
  }).enabled, true)
  assert.throws(() => readPublicAuthConfig({ PUBLIC_SUPABASE_URL: "https://project.supabase.co" }), /must be set together/)
  assert.throws(() => readPublicAuthConfig({
    PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    PUBLIC_SUPABASE_PUBLISHABLE_KEY: `sb_secret_${"x".repeat(24)}`,
  }), /secret or service-role/)
  assert.throws(() => readPublicAuthConfig({
    PUBLIC_SUPABASE_URL: "https://project.supabase.co",
    PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt("service_role"),
  }), /secret or service-role/)
  for (const invalid of ["x".repeat(24), jwt("authenticated"), "not.a.jwt"]) {
    assert.throws(() => readPublicAuthConfig({
      PUBLIC_SUPABASE_URL: "https://project.supabase.co",
      PUBLIC_SUPABASE_PUBLISHABLE_KEY: invalid,
    }), /must be a publishable key or legacy anon JWT/)
  }
  assert.equal(containsNonAnonSupabaseRoleJwt(`prefix ${jwt("service_role")} suffix`), true)
  assert.equal(containsNonAnonSupabaseRoleJwt(`prefix ${jwt("authenticated")} suffix`), true)
  assert.equal(containsNonAnonSupabaseRoleJwt(`prefix ${jwt("anon")} suffix`), false)
  const roleless = [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(JSON.stringify({ user_id: "teaching-example" })).toString("base64url"),
    "signature-long-enough",
  ].join(".")
  assert.equal(containsNonAnonSupabaseRoleJwt(`prefix ${roleless} suffix`), false)
})

test("repository scanner rejects authenticated Supabase JWTs", async () => {
  await withRepositoryFixture(async (root) => {
    const jwt = [
      Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
      Buffer.from(JSON.stringify({ role: "authenticated" })).toString("base64url"),
      "signature-long-enough",
    ].join(".")
    writeFileSync(path.join(root, "leak.txt"), jwt)
    await assert.rejects(scanPublicRepository(root), /non-anon Supabase role JWT/)
  })
})

test("repository scanner rejects package-manager credential files", async () => {
  await withRepositoryFixture(async (root) => {
    writeFileSync(path.join(root, ".npmrc"), "registry=https://registry.npmjs.org/")
    await assert.rejects(scanPublicRepository(root), /Sensitive configuration filename/)
  })
})

test("repository scanner rejects unexpected or unpinned workflows", async () => {
  await withRepositoryFixture(async (root) => {
    const workflows = path.join(root, ".github", "workflows")
    mkdirSync(workflows, { recursive: true })
    writeFileSync(path.join(workflows, "extra.yml"), "permissions: {}\n")
    await assert.rejects(scanPublicRepository(root), /Unexpected workflow/)
    rmSync(path.join(workflows, "extra.yml"))
    writeFileSync(
      path.join(workflows, "deploy-pages.yml"),
      "permissions: {}\nsteps:\n  - uses: actions/checkout@main\n    with:\n      persist-credentials: false\n",
    )
    await assert.rejects(scanPublicRepository(root), /not pinned to a full commit SHA/)
  })
})

test("repository scanner requires every checkout step to disable persisted credentials", () => {
  const workflow = [
    "permissions: {}",
    "jobs:",
    "  test:",
    "    steps:",
    "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
    "        with:",
    "          persist-credentials: false",
    "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
    "",
  ].join("\n")
  assert.throws(() => validateWorkflow(".github/workflows/deploy-pages.yml", workflow), /disable persisted credentials/)
})

test("repository scanner rejects checkout flow mappings that bypass step checks", () => {
  const workflow = [
    "permissions: {}",
    "jobs:",
    "  test:",
    "    steps:",
    "      - { uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 }",
    "",
  ].join("\n")
  assert.throws(() => validateWorkflow(".github/workflows/deploy-pages.yml", workflow), /supported block syntax/)
})

test("repository scanner permits the pinned Tier A course workflow", async () => {
  await withRepositoryFixture(async (root) => {
    const workflows = path.join(root, ".github", "workflows")
    mkdirSync(workflows, { recursive: true })
    writeFileSync(
      path.join(workflows, "course-tests.yml"),
      [
        "permissions: {}",
        "jobs:",
        "  test:",
        "    steps:",
        "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
        "        with:",
        "          persist-credentials: false",
        "",
      ].join("\n"),
    )
    await assert.doesNotReject(scanPublicRepository(root))
  })
})

test("repository scanner permits the pinned freshness workflow", async () => {
  await withRepositoryFixture(async (root) => {
    const workflows = path.join(root, ".github", "workflows")
    mkdirSync(workflows, { recursive: true })
    writeFileSync(
      path.join(workflows, "freshness.yml"),
      [
        "permissions: {}",
        "jobs:",
        "  monitor:",
        "    permissions:",
        "      contents: read",
        "      issues: write",
        "    steps:",
        "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
        "        with:",
        "          persist-credentials: false",
        "",
      ].join("\n"),
    )
    await assert.doesNotReject(scanPublicRepository(root))
  })
})

test("Supabase workflow is local-only, pinned, and gates Pages", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/supabase-tests.yml", import.meta.url), "utf8")
  const deploy = readFileSync(new URL("../../.github/workflows/deploy-pages.yml", import.meta.url), "utf8")
  assert.match(workflow, /^permissions:\s*\{\}\s*$/m)
  assert.match(workflow, /npx supabase start/)
  assert.match(workflow, /npx supabase db lint --local --level error/)
  assert.match(workflow, /node --test tests\/security-gates\.test\.mjs/)
  assert.match(workflow, /npm run test:supabase/)
  assert.match(workflow, /supabase stop --no-backup/)
  assert.doesNotMatch(workflow, /supabase (?:link|push|deploy)/)
  assert.match(deploy, /supabase-tests:\s*[\s\S]*?uses:\s*\.\/\.github\/workflows\/supabase-tests\.yml/)
  assert.match(deploy, /needs:\s*\[course-tests, supabase-tests\]/)
  assert.match(deploy, /PUBLIC_MAGIC_LINK_ENABLED:\s*"false"/)
  const header = readFileSync(new URL("../overlay/quartz/components/SiteHeader.tsx", import.meta.url), "utf8")
  const account = readFileSync(new URL("../overlay/quartz/components/scripts/account.inline.ts", import.meta.url), "utf8")
  assert.match(header, /authConfig\.magicLinkEnabled &&/)
  assert.match(account, /!currentConfig\(\)\.magicLinkEnabled/)
  assert.doesNotThrow(() => validateWorkflow(".github/workflows/supabase-tests.yml", workflow))
})

test("delete-account freezes an isolated Deno dependency graph", () => {
  const root = new URL("../../supabase/functions/delete-account/", import.meta.url)
  const source = readFileSync(new URL("index.ts", root), "utf8")
  const config = JSON.parse(readFileSync(new URL("deno.json", root), "utf8"))
  const lock = JSON.parse(readFileSync(new URL("deno.lock", root), "utf8"))

  assert.deepEqual(config.imports, {
    "@supabase/supabase-js": "npm:@supabase/supabase-js@2.111.0",
  })
  assert.deepEqual(config.lock, { path: "./deno.lock", frozen: true })
  assert.equal(config.nodeModulesDir, "none")
  assert.match(source, /from "@supabase\/supabase-js"/)
  assert.equal(lock.version, "5")
  assert.equal(lock.specifiers["npm:@supabase/supabase-js@2.111.0"], "2.111.0")
  assert.deepEqual(Object.keys(lock.npm).sort(), [
    "@supabase/auth-js@2.111.0",
    "@supabase/functions-js@2.111.0",
    "@supabase/phoenix@0.4.5",
    "@supabase/postgrest-js@2.111.0",
    "@supabase/realtime-js@2.111.0",
    "@supabase/storage-js@2.111.0",
    "@supabase/supabase-js@2.111.0",
    "iceberg-js@0.8.1",
    "tslib@2.8.1",
  ].sort())
  assert.ok(Object.values(lock.npm).every((entry) => /^sha512-/.test(entry.integrity)))
})

test("account export uses one server snapshot and busy controls preserve focus intent", () => {
  const account = readFileSync(new URL("../overlay/quartz/components/scripts/account.inline.ts", import.meta.url), "utf8")
  const migration = readFileSync(new URL("../../supabase/migrations/202607310001_learning_progress.sql", import.meta.url), "utf8")
  const exportFunction = migration.match(
    /create function public\.export_my_learning_data\(\)[\s\S]*?\$\$;/,
  )?.[0]

  assert.ok(exportFunction)
  assert.match(exportFunction, /returns jsonb/)
  assert.match(exportFunction, /security invoker/)
  assert.match(exportFunction, /set search_path = ''/)
  assert.match(exportFunction, /jsonb_agg\([\s\S]*?order by course_id\s*\)/)
  assert.match(exportFunction, /auth\.uid\(\)/)
  assert.match(migration, /revoke all on function public\.export_my_learning_data\(\) from public, anon, service_role/)
  assert.match(migration, /grant execute on function public\.export_my_learning_data\(\) to authenticated/)
  assert.match(account, /\.rpc\("export_my_learning_data"\)/)
  assert.doesNotMatch(account, /EXPORT_PAGE_SIZE|loadAllProgress/)
  assert.match(account, /focusedMagicControl\(\)/)
  assert.match(account, /document\.activeElement !== focusedControl/)
  assert.match(account, /restoreDisabledControl\(focusedControl, displacedFocus\)/)
  assert.match(account, /privateControlWithFocus\(\)/)
  assert.match(account, /document\.activeElement !== intent\.displacedFocus/)
  assert.match(account, /document\.activeElement !== intent\.control/)
})

test("Pages deployment waits for the Windows and Ubuntu Tier A matrix", () => {
  const courseWorkflow = readFileSync(
    new URL("../../.github/workflows/course-tests.yml", import.meta.url),
    "utf8",
  )
  const deployWorkflow = readFileSync(
    new URL("../../.github/workflows/deploy-pages.yml", import.meta.url),
    "utf8",
  )
  assert.match(courseWorkflow, /workflow_call:/)
  assert.match(courseWorkflow, /pull_request:/)
  assert.match(courseWorkflow, /os:\s*\[ubuntu-latest, windows-latest\]/)
  assert.match(courseWorkflow, /python:\s*\["3\.11", "3\.14"\]/)
  assert.match(courseWorkflow, /\$\{\{ runner\.temp \}\}\/course-tests/)
  assert.match(courseWorkflow, /npm ci/)
  assert.match(courseWorkflow, /freshness\.test\.mjs/)
  assert.match(courseWorkflow, /\.github\/workflows\/freshness\.yml/)
  assert.match(deployWorkflow, /uses:\s*\.\/\.github\/workflows\/course-tests\.yml/)
  assert.match(deployWorkflow, /push:\s*\n\s*branches:\s*\n\s*- main/)
  assert.match(deployWorkflow, /build:\s*\n\s*needs:\s*\[course-tests, supabase-tests\]/)
  assert.match(deployWorkflow, /example\/\*\/learning-CN\/\*\*/)
  assert.match(deployWorkflow, /example\/\*\/learning-EN\/\*\*/)
  assert.match(deployWorkflow, /github\.event\.repository\.default_branch/)
  assert.doesNotThrow(() => validateWorkflow(".github/workflows/course-tests.yml", courseWorkflow))
  assert.doesNotThrow(() => validateWorkflow(".github/workflows/deploy-pages.yml", deployWorkflow))
})

test("weekly freshness workflow has a pinned, least-privilege rolling issue contract", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/freshness.yml", import.meta.url),
    "utf8",
  ).replace(/\r\n?/g, "\n")
  assert.match(workflow, /schedule:\s*\n\s*- cron: "17 3 \* \* 1"/)
  assert.match(workflow, /workflow_dispatch:/)
  assert.match(workflow, /^permissions:\s*\{\}\s*$/m)
  assert.match(workflow, /permissions:\s*\n\s*contents: read\s*\n\s*issues: write/)
  const probe = workflow.match(/\n  probe:\n([\s\S]*?)\n  issue:/)?.[1] ?? ""
  assert.doesNotMatch(probe, /issues: write/)
  assert.match(workflow, /\n  issue:\n[\s\S]*?issues: write/)
  assert.match(workflow, /github\.event\.repository\.default_branch/)
  assert.match(workflow, /npm run freshness:check/)
  assert.match(workflow, /sync-freshness-issue\.mjs/)
  assert.match(workflow, /actions\/download-artifact@[0-9a-f]{40}/)
  assert.match(workflow, /\$RUNNER_TEMP\/content-freshness/)
  assert.match(workflow, /actions\/upload-artifact@[0-9a-f]{40}/)
  assert.doesNotMatch(workflow, /pull_request(?:_target)?:/)
  assert.doesNotThrow(() => validateWorkflow(".github/workflows/freshness.yml", workflow))
})
