---
title: "SKILL.md Frontmatter and Progressive Disclosure"
aliases:
  - SKILL.md frontmatter
  - progressive disclosure
tags:
  - Agent-Skills
  - context-engineering
  - YAML
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Agent Skills/学习路线/02-SKILL前置元数据与渐进披露.md
translation_source_hash: 08b635d0ea6d0d34bbab6f444deed52e6e639e829030cd74d6b495f6c7a1f946
translation_route: zh-CN/Agent-Skills/学习路线/02-SKILL前置元数据与渐进披露
translation_default_route: zh-CN/Agent-Skills/学习路线/02-SKILL前置元数据与渐进披露
---

# SKILL.md Frontmatter and Progressive Disclosure

> [!abstract] Core Mental Model
> - **Frontmatter is the machine-readable discovery contract**: `name` and `description` are required; `name` uses lowercase kebab-case matching the parent folder exactly so identity stays stable across clients.
> - **Three-tier progressive disclosure protects context economics**: Tier 1 loads ~50–100 tokens of metadata per Skill at startup → Tier 2 loads the concise `SKILL.md` body (target ≤500 lines / ~5,000 tokens) only upon activation → Tier 3 pulls `references/`, `assets/`, or `scripts/` strictly when conditional branches fire.
> - **Never defer safety guardrails to Tier 3**: mandatory pre-execution prohibitions ("never log secrets", "always dry-run before writing") must stay in Tier 2 (`SKILL.md`), never buried inside an optional reference file that may never be read.

## Problem and Intuition: Why Installing 30 Great Skills Can Make Your Agent Worse

Suppose your engineering org curates 30 high-value workflows averaging 2,500 tokens each. If a naive host injects all 30 full playbooks into the system prompt at startup, **75,000 tokens vanish before the user types a single word**. Latency and API bills spike, and the classic *Lost-in-the-Middle* / context-rot phenomenon kicks in: buried under 29 irrelevant runbooks, the model starts missing simple requirements in the active task.

**Progressive disclosure** solves this scaling wall—applying the core principles of [[context-engineering/00-index|Context Engineering]] to split *discoverability*, *core execution flow*, and *conditional deep detail* into three distinct token-cost tiers.

## Architecture: Three-Tier Progressive Disclosure Sequence

```mermaid
sequenceDiagram
    participant U as User
    participant C as Progressive-Disclosure Client
    participant FS as Repo / Local Skills Tree
    participant M as LLM Inference Engine

    Note over C,FS: Tier 1 - Discovery (Session Startup)
    C->>FS: Scan YAML frontmatter across installed SKILL.md files
    FS-->>C: Return compact name + description index (~50-100 tokens/skill)
    C->>M: Provide lightweight Skill index + user prompt

    Note over C,M: Tier 2 - Activation (Task Match)
    M-->>C: Select and activate text-statistics Skill
    C->>FS: Read full text-statistics/SKILL.md body
    FS-->>C: Return core workflow, guardrails, and resource triggers (~1,000-4,000 tokens)
    C->>M: Inject SKILL.md body into active reasoning context

    Note over C,FS: Tier 3 - Resources (Conditional On-Demand)
    M-->>C: Invoke scripts/text_stats.py or read references/edge-cases.md
    C->>FS: Run script / load single file subject to Host Policy
    FS-->>C: Return bounded JSON summary or targeted spec snippet
    C->>M: Feed concise evidence back to synthesize final answer
```

> [!note] Remember Client Runtime Variations
> Progressive disclosure is the canonical loading pattern, but some hosts support explicit `/skill-name` invocation or preloading full Skill bodies into custom agents. Always verify actual loading behavior on each target client rather than assuming Tier 1 filtering runs unconditionally.

## Dissecting `SKILL.md` and YAML Frontmatter Rules

Every `SKILL.md` consists of YAML frontmatter delimited by `---` lines followed by a Markdown body:

```markdown
---
name: text-statistics
description: "Count words, characters, and lines with deterministic JSON output. Use when a user asks for text-size metrics, word counts, or a machine-readable text summary."
license: MIT
compatibility: "Requires Python 3.10+; offline only, no network access."
metadata:
  owner: "platform-docs-team"
  schema-version: "1.0"
---

# Text Statistics

## When to Run the Script
1. Always invoke `scripts/text_stats.py` rather than counting tokens or characters manually.
2. Never echo raw sensitive user text back to logs.

## Conditional References
- Only if you encounter mixed CJK/Unicode normalization discrepancies, read `references/unicode-counting.md`.
```

### Frontmatter Field Reference

| Field | Required? | Specification Rules & Engineering Tips |
| --- | --- | --- |
| **`name`** | **Required** | 1–64 chars; safest cross-client portable subset is lowercase ASCII `[a-z0-9-]`; cannot start/end with `-`, cannot contain `--`, and **must match the parent folder name verbatim** |
| **`description`** | **Required** | 1–1024 chars; clearly state *what* the Skill delivers and *when* to activate it using real user-intent phrasing |
| **`license`** | Optional | SPDX license identifier (`MIT`, `Apache-2.0`) or pointer to a bundled `LICENSE` file |
| **`compatibility`** | Optional | 1–500 chars; include only when specific runtimes, OS packages, or network/offline constraints apply |
| **`metadata`** | Optional | Flat string-to-string key-value map (`owner`, `version`); avoid collisions with host-reserved keys |
| **`allowed-tools`** | Optional (**Experimental**) | Uneven client support; never treat it as a portable authorization or security guarantee |

### Three YAML Traps That Break Strict Parsers

YAML is not informal `key: value` text! Watch out for three recurring failure modes:
1. **Unquoted `: ` inside a scalar value**: `description: Format JSON: outputs strict schema` parses as a broken nested mapping in real YAML parsers. **Always quote strings containing colons or special symbols**, or use YAML folded blocks (`>` / `|`).
2. **Unquoted numeric or boolean scalars in `metadata`**: writing `version: 1.0` parses as float `1.0` instead of string `"1.0"`, failing strict string-map validation.
3. **Validating only with toy regex scripts**: before publishing, run the official `skills-ref validate` CLI alongside real client smoke tests so YAML anchors, escapes, or multiline blocks never diverge across parsers.

## Refactoring Case Study: Splitting a 700-Line Runbook Into Three Tiers

Imagine turning a 700-line *Payments Gateway Triage Manual* into a `payment-error-triage` Skill.

### Before (Monolithic `SKILL.md`: 700 lines / ~9,000 tokens)
- Lines 1–80: triage steps and secret-redaction rules;
- Lines 81–580: all 140 bank channel error codes;
- Lines 581–650: prose explaining how to hand-code HMAC webhook verification;
- Lines 651–700: escalation ticket template.

Every activation burns ~7,500 unnecessary tokens, and the model repeatedly introduces subtle byte-encoding bugs when rewriting HMAC code from prose.

### After (Three-Tier Split: `SKILL.md` shrinks to ~110 lines / ~1,400 tokens)

1. **Tier 1 (Frontmatter, ~45 tokens)**: scopes cleanly to non-2xx payment gateway triage, webhook signature checks, and escalation tickets—explicitly excluding general accounting or initiating refunds.
2. **Tier 2 (`SKILL.md`, ~110 lines)**: retains the 4-step workflow, **mandatory safety guardrails (never log card numbers, CVVs, webhook secrets, or raw auth headers)**, and crisp branch triggers.
3. **Tier 3 (On-Demand Resources)**:
   - `scripts/verify_webhook_sig.py`: deterministic HMAC verifier returning `{"valid": true/false, "skew_seconds": ...}`;
   - `references/bank-error-codes.md`: loaded **only if** the gateway returns non-2xx with a `BNK_` error code;
   - `assets/escalation-ticket.md`: loaded only when escalating to Tier-2 payments on-call.

## Engineering Tradeoffs and Common Pitfalls

| Dimension | Over-Stuffed `SKILL.md` | Over-Fragmented (20 tiny files) | Sweet Spot |
| --- | --- | --- | --- |
| Context Cost | High; bloats window on every match | Low upfront, high multi-turn file-read latency | Keep `SKILL.md` ~100–400 lines (≤500 cap); inline core steps |
| Safety Reliability | Buried in walls of text | Easy to skip if hidden in optional files | **Pin all mandatory safety bans near the top of `SKILL.md`** |
| Maintainability | Any small edit touches main file | Hard to trace cross-file links | Split by cohesive sub-topic at strict single-hop depth |

## Self-Check

1. Which of these four Skill names are invalid, and why? (a) `PDF-Tools`, (b) `-pdf-tools`, (c) `pdf--tools`, (d) `pdf-tools` inside a directory named `pdf-utils/`.

<details>
<summary>Show Reference Answer & Explanation</summary>

**All four are invalid!**
- (a) `PDF-Tools`: uppercase letters violate lowercase naming rules.
- (b) `-pdf-tools`: cannot start or end with a hyphen.
- (c) `pdf--tools`: consecutive hyphens (`--`) are disallowed.
- (d) `pdf-tools` inside `pdf-utils/`: the string format is valid, but it violates the rule that **`name` must match the parent folder name verbatim**.

</details>

2. Why shouldn't you move a mandatory rule like "never write API tokens to disk or stdout" into `references/security-policy.md` just to make `SKILL.md` shorter?

<details>
<summary>Show Reference Answer & Explanation</summary>

Under progressive disclosure, files in `references/` are **conditional Tier-3 resources** that an agent may never open before invoking a shell or logging tool. Every constraint that applies unconditionally before acting must stay in Tier 2 (`SKILL.md`).

</details>

3. Spot the two YAML traps in this frontmatter snippet and fix them:
```yaml
---
name: api-audit
description: Audit REST APIs: checks status codes and headers.
metadata:
  version: 2.0
---
```

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) The unquoted `: ` inside `description` causes standard YAML parsers to see an invalid nested mapping; (2) unquoted `2.0` parses as a float rather than a string, violating `metadata`'s string-value contract. Fix by quoting both values:
```yaml
---
name: api-audit
description: "Audit REST APIs: checks status codes and headers."
metadata:
  version: "2.0"
---
```

</details>

4. Official best practices recommend keeping `SKILL.md` under 500 lines (~5,000 tokens). If a Skill reaches 540 lines, does it automatically fail spec compliance?

<details>
<summary>Show Reference Answer & Explanation</summary>

**No—it is a context-economics guideline, not a hard parser failure.** Most clients still load a 540-line `SKILL.md`, but crossing 500 lines is a strong code smell that reference tables or deterministic logic should be factored out into `references/` and `scripts/`.

</details>

## Next Step

Move on to [[agent-skills/learning-route/03-trigger-descriptions-and-scope-boundaries|Trigger Descriptions and Scope Boundaries]] to treat `description` like a measurable router using positive prompts, near-miss negatives, and frozen holdout splits.

## Verified References

All sources below are primary specifications or docs verified on `2026-12-04`.

- [Agent Skills Specification](https://agentskills.io/specification)
- [Adding Skills Support: Progressive Disclosure](https://agentskills.io/client-implementation/adding-skills-support)
- [Best Practices for Skill Creators](https://agentskills.io/skill-creation/best-practices)
- [GitHub Copilot SDK: Custom Skills](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/skills)
