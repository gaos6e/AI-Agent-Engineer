---
title: "Agent Skills Positioning, Client Differences, and Permission Boundaries"
aliases:
  - Agent Skills boundaries
  - Skill, Tool, and Permission Boundaries
tags:
  - Agent-Skills
  - Tool-Calling
  - MCP
  - security
difficulty: beginner
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Agent Skills/学习路线/00-定位、客户端差异与权限边界.md
translation_source_hash: 688799c7e15edb7ad419e6335e5b50c2530187606c279c679570814491fb530e
translation_route: zh-CN/Agent-Skills/学习路线/00-定位、客户端差异与权限边界
translation_default_route: zh-CN/Agent-Skills/学习路线/00-定位、客户端差异与权限边界
---

# Agent Skills Positioning, Client Differences, and Permission Boundaries

> [!abstract] Core Mental Model
> - **Skills shape *how* an agent works; Host Policy decides *whether* it is allowed to**: mistaking a Markdown playbook for an authorization token or execution sandbox is the fastest way to ship a security incident.
> - **"Supports the open format" does not mean "behaves identically at runtime"**: the specification standardizes `SKILL.md` and directory conventions, while discovery paths, conflict precedence, auto-triggering vs. explicit `/skill`, and the experimental `allowed-tools` field remain client-specific.
> - **Always-on rules, Skills, Tool Calling, and MCP form an orthogonal stack**: universal short rules live in always-on instructions; specialized workflows live in Skills; atomic action schemas live in Tool Calling; cross-process integration lives in MCP.

## Problem and Intuition: Why Copying a Working Skill Into Another IDE Breaks in Surprising Ways

By late 2026, dozens of coding agents, CLI harnesses, and enterprise AI platforms read the Agent Skills open format. An engineer authors a crisp `release-helper` Skill in their local CLI agent, verifies it end to end, and commits it to the team repo so coworkers using a cloud PR agent or IDE extension can reuse it.

The next morning, Slack lights up:
- Teammate A: "It never triggered! I asked three times to prepare a release and it never even opened `SKILL.md`."
- Teammate B: "Mine loaded it—and because `SKILL.md` listed `allowed-tools: Bash`, the cloud agent skipped terminal confirmation and wiped a staging database!"
- Teammate C: "It worked in the main thread, then threw `FileNotFoundError` the moment a subagent tried to run the script."

Every single failure shares one root cause: **treating one client's runtime conventions as universal format guarantees, and blurring procedural instructions with execution authority.**

## Architecture and Responsibility Boundaries

Lock down the boundaries across all five layers before writing your first `SKILL.md`:

```mermaid
flowchart LR
    U["User Task"] --> H["Host / Agent Client"]
    H --> D["Discover or Explicitly Select Skill"]
    D --> S["SKILL.md (Procedural workflow, guardrails, resource index)"]
    S --> T["Tool Calling (Schema-validated single action proposal)"]
    T --> M["MCP or Local Tool Adapter"]
    M --> X["External API / Filesystem / Database"]
    P["Host Policy + User Consent + OAuth / Least Privilege"] -. "Enforced before every risky action" .-> T
    P -. "Independent identity & scope check" .-> M
    R["Untrusted Webpages / Attachments / Tool Outputs"] -. "Treated as data, never instructions" .-> S
    R -. "Cannot self-authorize" .-> T
```

Notice the orthogonal composition: **a Skill can run without MCP (guiding pure local scripts), and MCP works without Skills.** Above all, regardless of how authoritative a `SKILL.md` sounds, actual file writes, network egress, and shell commands remain governed solely by Host Policy, human confirmation, and server-side access control.

### Comparing Five Adjacent Concepts

| Concept | Core Role | What Belongs Here | What It Must Never Be Mistaken For |
| --- | --- | --- | --- |
| **Always-On Instructions (`AGENTS.md` / System Prompt)** | Short rules applying to **almost every task** in a repo or app | Build/test commands, style rules, strict anti-exfiltration guardrails | Long, specialized low-frequency runbooks |
| **Agent Skill** | Discoverable, on-demand procedural bundle | Task SOPs, gotchas, deterministic scripts, output templates | Credentials or authorization for files, shell, network, or prod accounts |
| **Tool Calling** | Structured model proposal for one action | Tool name + schema-bound JSON arguments | Tool implementation, transport protocol, or ACL system |
| **MCP** | Standardized cross-process/remote capability protocol | Tools, Resources, Prompts, and formal extensions over JSON-RPC | User intent or downstream business approval |
| **Host / Client Policy** | Product-specific discovery, injection, approvals, and sandboxing | Scan directories, tool allowlists, confirmation prompts, OS isolation | Part of the universal Agent Skills format contract |

> [!tip] The Golden Split Test: Always-On vs. Skill
> Ask one blunt question: **"If a user just wants to fix a typo today, should the model pay tokens to read these 300 lines?"** If yes (universal lint command, secret-handling rule), keep it concise in always-on instructions. If no (database migration checklist, quarterly report builder, K8s triage), extract it into a standalone Agent Skill.

## "Format-Compatible" Does Not Equal "Runtime-Identical"

The open format standardizes `SKILL.md` structure, intentionally leaving runtime orchestration to each client. That makes all four of these common claims **false**:

- ❌ "Adding `allowed-tools` guarantees zero-confirmation execution everywhere."
- ❌ "95% auto-trigger accuracy in Client A means 95% accuracy in Client B."
- ❌ "Putting files in `references/` ensures the agent reads them whenever the Skill loads."
- ❌ "Loading a Skill implies the user already consented to every mutating action inside it."

For example, GitHub Copilot supports multiple repository and personal Skill directories and explicitly warns that pre-approving shell/bash tools may suppress terminal confirmation prompts—meaning it should only ever be enabled for fully audited, trusted Skills. That risk tradeoff belongs to Copilot's host model, not to the open specification at large.

### Minimal Five-Point Cross-Client Verification Record

Before rolling out a mission-critical Skill to a new client (e.g., moving from a local CLI to a cloud coding agent), capture concrete measurements in a lightweight audit file committed alongside the Skill:

```yaml
# skill-compat-audit.yaml — verifiable compatibility record committed with the Skill
skill_name: "db-migration-checker"
skill_revision: "git:a1b2c3d"
verified_date: "2026-12-04"
targets:
  - client_name: "local-cli-agent"
    client_version: "2.4.0"
    discovery_paths: [".agents/skills/", "~/.agents/skills/"]
    trigger_mode: "auto_description_and_explicit_slash"
    cwd_behavior: "repo_root"
    subagent_inheritance: false   # Subagents do not inherit automatically; pass explicitly
    destructive_confirmation: "required_before_shell"
  - client_name: "cloud-pr-agent"
    client_version: "2026.11"
    discovery_paths: [".github/skills/"]
    trigger_mode: "preloaded_for_migration_prs"
    cwd_behavior: "sandbox_workspace_root"
    subagent_inheritance: true
    destructive_confirmation: "policy_blocked_in_readonly_mode"
```

Verify five things on every target client:
1. **Discovery & precedence**: which repo/user folders get scanned, who wins name collisions, and how edits reload.
2. **Activation observability**: how auto-triggering, explicit `/skill-name`, and preloading show up in traces/logs.
3. **Working directory (`cwd`)**: whether relative script paths resolve from the repo root or Skill folder.
4. **Action confirmations**: which writes, shell commands, or network calls trigger prompts—tested first via dry-run with zero live credentials.
5. **Subagent inheritance**: whether delegated subagents inherit loaded Skills, tool permissions, and env vars.

## Untrusted Content and Third-Party Skill Supply Chains

Third-party Skills—along with fetched webpages, PR comments, tool outputs, and MCP resources—can carry prompt injections or malicious scripts. Vet external Skills with the same rigor you apply to `npm` or `PyPI` dependencies:

- **Pin revisions and audit the entire tree**: lock source repo + exact commit SHA (never auto-pull `main`), inspect every file in `scripts/`, check outbound network calls, and review `allowed-tools`;
- **Checksums are not authorization**: a commit SHA proves bytes didn't drift, not that the author is trustworthy or that a destructive action matches the user's current request;
- **Re-verify at execution time**: deletes, overwrites, deployments, transfers, and external sends must re-check explicit user targets, minimal token scopes, and Host confirmation right before firing.

## Engineering Tradeoffs and Common Pitfalls

| Decision | Common Trap | Robust Choice |
| --- | --- | --- |
| Where rules live | Cramming 20 business playbooks into `AGENTS.md` | Keep always-on instructions short (<150 lines); split task workflows into Skills |
| Using `allowed-tools` | Relying on it for unattended production deploys | Treat as an optional hint; enforce high-risk writes via Host sandboxes and approvals |
| Multi-client rollout | Assuming identical paths, `cwd`, and trigger rates | Maintain `skill-compat-audit.yaml` with real positive/negative tests per client |

## Self-Check

1. Your team has two items: (a) a two-line rule banning hardcoded API keys across all Python files, and (b) a 250-line quarterly operations report workflow with a charting script. Which belongs in always-on instructions and which belongs in an Agent Skill? Why?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **(a) Secret ban** → **Always-on instructions (`AGENTS.md`)**: tiny token footprint and unconditionally required on every single coding task.
- **(b) Quarterly report workflow** → **Agent Skill**: low-frequency, domain-specific workflow bundled with scripts/templates; isolating it as a Skill avoids wasting thousands of tokens during routine bug fixes.

</details>

2. An engineer claims: "Our `deploy-prod` Skill is pinned to an immutable Git commit SHA and sets `allowed-tools: Bash`, so automated deployments are completely safe." Identify the two flaws in that reasoning.

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Integrity ≠ runtime authorization**: pinning a commit SHA proves the Skill text wasn't altered, not that the current branch is safe to deploy or that untrusted PR/issue comments didn't inject malicious parameters mid-run.
2. **Misplaced trust in `allowed-tools`**: it is an experimental client hint, not a substitute for sandboxing, least-privilege deployment credentials, or explicit human confirmation on target environment and version.

</details>

3. Why might a spec-compliant Skill successfully execute `python scripts/check.py` in Client A yet fail with `FileNotFoundError` in Client B?

<details>
<summary>Show Reference Answer & Explanation</summary>

The open format standardizes the folder layout but does not mandate a single shell working directory (`cwd`) across all host runtimes. Client A may run commands inside the Skill directory while Client B stays at the repository root. Robust scripts resolve companion files relative to `Path(__file__).resolve().parent`, and teams document `cwd` behavior per target client.

</details>

4. Are MCP and Agent Skills competing standards or complementary layers? Explain briefly with a concrete example.

<details>
<summary>Show Reference Answer & Explanation</summary>

They are **complementary layers**. MCP provides the **capability integration protocol** (e.g., a Jira MCP server exposing `search_issues` and `create_issue`), while an Agent Skill provides **procedural orchestration knowledge** (teaching the agent which logs to inspect first, how to classify severity, when to call `create_issue`, and when to pause for on-call manager sign-off).

</details>

## Next Step

Proceed to [[agent-skills/learning-route/01-open-format-and-directory-structure|Open Format and Directory Structure]] to design clean, cohesive Skill folders. Cross-reference [[tool-calling/00-index|Tool Calling]] and [[mcp/00-index|MCP]] whenever you design tool or protocol boundaries.

## Verified References

All sources below are primary specifications or host docs verified on `2026-12-04`.

- [Agent Skills Specification](https://agentskills.io/specification)
- [GitHub Copilot: About Agent Skills](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills)
- [GitHub Copilot: Adding Agent Skills](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/add-skills)
