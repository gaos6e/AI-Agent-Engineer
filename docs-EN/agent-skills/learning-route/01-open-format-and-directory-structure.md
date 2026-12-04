---
title: "Agent Skills Open Format and Directory Structure"
aliases:
  - Agent Skill structure
tags:
  - Agent-Skills
  - open-format
  - structure
difficulty: beginner
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Agent Skills/学习路线/01-开放格式与目录结构.md
translation_source_hash: 33d9cb61d9f6a68a963c4aba73cd4437e69aa55a1925be5e199a9b05a336c4b1
translation_route: zh-CN/Agent-Skills/学习路线/01-开放格式与目录结构
translation_default_route: zh-CN/Agent-Skills/学习路线/01-开放格式与目录结构
---

# Agent Skills Open Format and Directory Structure

> [!abstract] Core Mental Model
> - **One folder equals one cohesive capability boundary**: resist dumping your entire engineering wiki into a monolithic Skill; whenever two tasks have different input contracts, failure risks, or verification criteria, split them into separate Skills.
> - **Distinguish spec requirements, optional folders, and testing conventions**: the only mandatory directory artifact is `SKILL.md`; `scripts/`, `references/`, and `assets/` are optional standard folders; `evals/` is a widely adopted engineering convention for regression suites.
> - **Keep file references one hop deep**: link every resource directly from `SKILL.md` via normalized POSIX relative paths paired with explicit conditional loading rules—never create multi-hop doc chains.

## Problem and Intuition: Why Exporting Confluence to Markdown Makes a Terrible Skill

A common first instinct is to treat Skill authoring like dropping documentation into a folder: export a 2,000-line *Backend Engineering Playbook*, name it `backend-guide`, and expect the agent to become a senior engineer overnight.

In practice, it backfires three ways:
1. **Blurry trigger boundaries**: because the doc mixes SQL tuning, Docker builds, and on-call handoffs, the client either triggers on everything or misses genuine matches.
2. **Immediate context bloat**: activating the Skill floods the prompt with 2,000 lines, burying the five critical guardrails under noise.
3. **Zero deterministic leverage**: steps that 20 lines of Python could validate with 100% reliability stay trapped in prose, leaving the LLM to count lines or eyeball JSON manually.

High-leverage Skills are distilled from **recurring real-world tasks, painful edge cases, reusable templates, and deterministic verification scripts**.

## Architecture and Standard Folder Layout

```mermaid
flowchart LR
    ROOT["my-skill/ (Folder name must match frontmatter.name exactly)"] --> SKILL["SKILL.md (Required: YAML metadata + core workflow + guardrails)"]
    ROOT --> SC["scripts/ (Optional: non-interactive deterministic scripts)"]
    ROOT --> RF["references/ (Optional: conditional deep-dive specs & error tables)"]
    ROOT --> AS["assets/ (Optional: output templates, static schemas, lookup tables)"]
    ROOT --> EV["evals/ (Engineering convention: trigger sets & behavior assertions)"]
```

Taking our capstone `text-statistics` Skill as a concrete model:

```text
text-statistics/
├── SKILL.md                  # Required: YAML frontmatter + core steps & guardrails
├── scripts/                  # Optional: deterministic CLI scripts (JSON stdout)
│   └── text_stats.py
├── references/               # Optional: long docs loaded only on explicit condition
│   └── tokenization-rules.md
├── assets/                   # Optional: templates, schemas, static fixtures
│   └── summary-template.md
└── evals/                    # Testing convention: trigger & quality evaluation suite
    └── evals.json
```

### Placement Guide: What Goes Where?

| Folder / File | Best Content | Load Timing | Anti-Pattern to Avoid |
| --- | --- | --- | --- |
| **`SKILL.md` Body** | Essential workflow steps, input/output contracts, non-negotiable safety gotchas, explicit resource triggers | Loaded on Skill activation | Pasting an 800-line API error catalog directly into `SKILL.md` |
| **`scripts/`** | Repetitive calculations, schema validators, parsers, format converters | Executed when workflow hits deterministic steps | Interactive `input()` prompts or undocumented network fetches |
| **`references/`** | Specialized error tables, dialect edge cases, deep compliance checklists | Read only when a specific condition in `SKILL.md` matches | Hiding mandatory pre-execution safety bans inside `references/` |
| **`assets/`** | Report templates, static JSON Schemas, canonical lookup tables | Loaded when rendering final outputs or validating formats | Checking in multi-megabyte binaries or unredacted production data |
| **`evals/`** | `should-trigger` / `should-not-trigger` prompts, input fixtures, assertions | Executed during CI and iteration (never loaded in prod inference) | Storing runtime production logic inside `evals/` |

## Spec Requirements vs. Client Implementation Decisions

Knowing where the open specification ends and host behavior begins keeps your Skills genuinely portable:

| Concern | Defined by Open Format Spec | Decided by Each Client / Host |
| --- | --- | --- |
| **Mandatory Entry** | `SKILL.md` at Skill root; directory matches `name` | Which project/user paths get scanned |
| **Discovery Metadata** | `name` and `description` syntax and length ceilings | How metadata is formatted into routing prompts or `/` menus |
| **Body & Resources** | Markdown body and normalized POSIX relative paths | Underlying file-read or shell-execution tools |
| **Environment & Permissions** | `compatibility` string; `allowed-tools` (experimental) | Whether `allowed-tools` is honored and when confirmation dialogs fire |
| **Trigger Routing** | `description` supplies primary discovery signal | Model choice, routing heuristics, or custom-agent preloading |

## Concrete Practice: Single-Hop Conditional References

Always reference scripts and docs from `SKILL.md` using **normalized POSIX relative paths** anchored at the Skill root, paired with crisp loading conditions—never `..` traversal or nested doc chains.

### Before (Vague, Unconditional, Multi-Hop)

```markdown
## Resources
Check the `references/` folder if you need more info. Also see `scripts/../SKILL.md` or read `references/overview.md` which links to `references/sub/errors_part2.md`.
```

### After (Single-Hop, Normalized POSIX Paths, Explicit Conditions)

```markdown
## Workflow & Conditional Resources
1. Run deterministic validation first via `scripts/check_schema.py --input <path>`.
2. **Only if** the validator exits with code `2` (legacy dialect error), read `references/legacy-migration-rules.md` before proposing a patch.
3. Format the final review summary using the exact headings in `assets/review-template.md`.
```

Why insist on **single-hop references**? When `SKILL.md` states "if exit code is 2, read `references/legacy-migration-rules.md`," agent behavior is predictable. Once Doc A links to Doc B which links to Doc C, models routinely stop following links mid-chain and miss critical constraints buried at depth 3.

## Engineering Tradeoffs and Common Pitfalls

| Pitfall | Why It Breaks | Better Practice |
| --- | --- | --- |
| Dumping all team playbooks into one mega-Skill | Trigger precision collapses; every activation wastes thousands of tokens | Split by input contract, risk tier, and verification goal |
| Hardcoding one IDE's private install command inside `SKILL.md` | Confuses agents running in different compatible hosts | Keep `SKILL.md` host-agnostic; document client install steps in an outer repo README |
| Assuming files in `references/` auto-load | Progressive-disclosure clients only read `SKILL.md` initially; unmentioned files stay invisible | Name every optional file in `SKILL.md` with an explicit trigger condition |
| Letting `scripts/` fetch unpinned code from the internet | Breaks offline testability and opens supply-chain attacks | Favor stdlib-only offline scripts; declare any external runtime in `compatibility` |

## Self-Check

1. You are creating a Skill to review Python CLIs in your repo and have four pieces of content: (a) five mandatory security rules checked on every review, (b) a 200-line legacy exit-code lookup table, (c) a deterministic script verifying `--help` and exit codes, and (d) a PR review Markdown template. Where does each belong?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **(a) Five mandatory security rules** → **`SKILL.md` body** (must always be visible on activation).
- **(b) 200-line exit-code table** → **`references/exit-codes.md`** (with a note in `SKILL.md`: "read only when encountering non-standard exit codes").
- **(c) Deterministic check script** → **`scripts/check_cli_contract.py`** (moves mechanical checks out of LLM prose).
- **(d) PR review template** → **`assets/pr-review-template.md`** (loaded only when formatting the final comment).

</details>

2. Is `evals/` a mandatory directory under the Agent Skills specification? Why do production teams maintain it anyway?

<details>
<summary>Show Reference Answer & Explanation</summary>

**No.** Only `SKILL.md` is mandatory under the specification. `evals/` is a recommended engineering convention for storing trigger sets and behavior assertions so every edit to `description` or instructions can be regression-tested before release.

</details>

3. Why does our local teaching validator reject `scripts/../SKILL.md` even though it resolves inside the Skill root?

<details>
<summary>Show Reference Answer & Explanation</summary>

Allowing non-normalized paths containing `..` introduces two hazards: (1) multiple syntactic spellings for the same resource complicate static auditing and allowlisting, and (2) unnormalized paths easily turn into path-traversal bugs. Enforcing clean POSIX paths anchored at `scripts/`, `references/`, or `assets/` keeps asset references unambiguous and auditable.

</details>

4. Why should "analyze slow SQL logs" and "apply production database index migrations" live in two separate Skills instead of one combined `db-helper` Skill?

<details>
<summary>Show Reference Answer & Explanation</summary>

They have completely different **side-effect profiles, privilege boundaries, and verification criteria**. Slow-query analysis is read-only and safe for frequent auto-triggering; production index migration is a high-impact write requiring explicit invocation, lock-duration analysis, dry-run validation, and DBA approval. Merging them blurs routing and forces read tasks to inherit write-level exposure.

</details>

## Next Step

Continue to [[agent-skills/learning-route/02-skill-frontmatter-and-progressive-disclosure|SKILL.md Frontmatter and Progressive Disclosure]] to master YAML validation rules and three-tier context economics.

## Verified References

All sources below are primary specifications or docs verified on `2026-12-04`.

- [Agent Skills Specification](https://agentskills.io/specification)
- [Best Practices for Skill Creators](https://agentskills.io/skill-creation/best-practices)
- [GitHub Copilot: About Agent Skills](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills)
