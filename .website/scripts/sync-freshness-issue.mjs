import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ISSUE_TITLE = "[maintenance] Dynamic content freshness report"
const ISSUE_MARKER = "<!-- ai-agent-engineer-freshness -->"
const PAGE_SIZE = 100
const MAX_PAGES = 100

function issueBody(summary, runUrl) {
  const runLine = runUrl ? `\n\nWorkflow run: ${runUrl}` : ""
  return `${ISSUE_MARKER}\n${summary.trim()}${runLine}\n`
}

async function githubRequest(fetchImpl, url, token, init = {}) {
  const response = await fetchImpl(url, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "AI-Agent-Engineer-Freshness/1.0",
      "X-GitHub-Api-Version": "2026-03-10",
      ...(init.headers ?? {}),
    },
  })
  if (!response.ok) throw new Error(`GitHub Issues API returned HTTP ${response.status}`)
  return response.status === 204 ? null : response.json()
}

async function markedIssues(fetchImpl, apiBase, owner, repo, token) {
  const matches = []
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url = `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?state=all&sort=updated&direction=desc&per_page=${PAGE_SIZE}&page=${page}`
    const issues = await githubRequest(fetchImpl, url, token)
    matches.push(...issues.filter((issue) => !issue.pull_request && String(issue.body ?? "").includes(ISSUE_MARKER)))
    if (issues.length < PAGE_SIZE) return matches
  }
  throw new Error(`Issue scan exceeded ${MAX_PAGES * PAGE_SIZE} entries; refusing to create a possible duplicate`)
}

export async function syncRollingIssue(summary, options = {}) {
  const token = options.token
  const repository = options.repository
  if (typeof token !== "string" || !token) throw new Error("GITHUB_TOKEN is required for issue synchronization")
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("GITHUB_REPOSITORY must be owner/repo")
  if (typeof summary !== "string" || !summary.trim()) throw new Error("Freshness summary is required")
  const [owner, repo] = repository.split("/")
  const apiBase = options.apiBase ?? "https://api.github.com"
  const fetchImpl = options.fetchImpl ?? fetch
  const matches = await markedIssues(fetchImpl, apiBase, owner, repo, token)
  if (matches.length > 1) throw new Error("Multiple rolling freshness issues exist; refusing to choose one")
  const body = issueBody(summary, options.runUrl)
  if (matches.length === 1) {
    const issue = await githubRequest(fetchImpl, `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${matches[0].number}`, token, {
      method: "PATCH",
      body: JSON.stringify({ title: ISSUE_TITLE, body, state: "open" }),
    })
    return { action: "updated", number: issue.number, url: issue.html_url }
  }
  const issue = await githubRequest(fetchImpl, `${apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`, token, {
    method: "POST",
    body: JSON.stringify({ title: ISSUE_TITLE, body }),
  })
  return { action: "created", number: issue.number, url: issue.html_url }
}

function parseArguments(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (!new Set(["--report", "--summary"]).has(argument) || !argv[index + 1]) throw new Error(`Unknown or incomplete argument: ${argument}`)
    options[argument.slice(2)] = argv[index + 1]
    index += 1
  }
  if (!options.report) throw new Error("--report is required")
  return options
}

async function main() {
  const args = parseArguments(process.argv.slice(2))
  const reportPath = path.resolve(args.report)
  const summaryPath = path.resolve(args.summary ?? reportPath.replace(/\.json$/i, ".md"))
  const report = JSON.parse(await readFile(reportPath, "utf8"))
  if (report.status !== "complete") throw new Error("Refusing to synchronize an invalid freshness report")
  const summary = await readFile(summaryPath, "utf8")
  const result = await syncRollingIssue(summary, {
    token: process.env.GITHUB_TOKEN,
    repository: process.env.GITHUB_REPOSITORY,
    runUrl: process.env.GITHUB_RUN_URL,
  })
  console.log(`Freshness issue ${result.action}: #${result.number}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
