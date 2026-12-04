---
title: "Agent Skills and Procedural Knowledge"
aliases:
  - Agent Skills Open Format
  - Agent Skills
tags:
  - AI-Agent-Engineer
  - Agent-Skills
  - procedural-knowledge
  - open-protocols
  - learning-path
difficulty: intermediate
estimated_hours: "6-8"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: agent-skills
ai_learning_domain: agent-architecture
ai_learning_catalog_order: 3500
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 370
ai_learning_track_agent_app_kind: recommended
lang: en
translation_key: Agent Skills/00-目录.md
translation_source_hash: 2ad86f9122400d393d264518d1f1380f4270262c54036d084150f2c00ebfab71
translation_route: zh-CN/Agent-Skills/00-目录
translation_default_route: zh-CN/Agent-Skills/00-目录
---

# Agent Skills and Procedural Knowledge

> [!abstract] Core Mental Model
> - **MCP gives agents hands; Agent Skills give agents muscle memory**: MCP standardizes access to external tools and context, whereas Agent Skills package battle-tested procedural knowledge (SOPs, gotchas, templates, and deterministic scripts) inside version-controlled directories (`SKILL.md` + `scripts/` + `references/` + `assets/`).
> - **Three-tier progressive disclosure fights context rot**: stuffing 15,000 tokens of team handbooks into always-on system prompts or `AGENTS.md` dilutes attention on every turn; Agent Skills load lightweight metadata first, activate `SKILL.md` only on match, and pull scripts or references strictly on demand.
> - **An open format is never a permission grant**: the existence, activation, or experimental `allowed-tools` field of a Skill only shapes *how* the agent proposes to work—it never proves user consent, identity authorization, or script safety.

## Why Agent Skills Matter for Production Agents in 2026

Almost every engineering team deploying agents across real repositories hits the same wall within ninety days. Week one: put coding conventions in an always-on instruction file (`AGENTS.md` / `CLAUDE.md`). Month two: SREs append incident rollback checklists. Month three: data engineering adds SQL audit rules and security drops vulnerability triage runbooks into the exact same always-on prompt.

The failure mode is immediate: even a trivial typo fix burns 12,000 tokens of irrelevant instructions before the model writes a word, conflicting rules fight for attention, and whenever deterministic logic is required (schema validation, metric counting, log checks), the model keeps reinventing buggy one-off scripts on the fly.

The **Agent Skills open format** pulls task-specific workflows out of always-on prompts and packages them into **discoverable, on-demand, portable, and testable skill folders**. In this course you will learn how to:

- Draw crisp responsibility boundaries among always-on instructions, Agent Skills, Tool Calling, MCP, and runtime authorization;
- Structure cohesive Skill folders with valid YAML frontmatter;
- Apply three-tier progressive disclosure to keep context lean and attention sharp;
- Calibrate `description` routing with positive prompts plus near-miss negatives and held-out validation splits;
- Build non-interactive, deterministic JSON scripts and audit third-party Skills like executable supply-chain dependencies;
- Prove net value using with-Skill vs. no-Skill baselines and run the bundled 56-test offline verification suite.

## Three-Tier Progressive Disclosure Architecture

```mermaid
flowchart TB
    U["User Task Request"] --> H["Host / Agent Client (IDE / CLI / Cloud Agent)"]

    subgraph T1["Tier 1: Discovery Layer (Minimal Context Cost)"]
        M1["Skill A: name + description"]
        M2["Skill B: name + description"]
        M3["Skill C: name + description"]
    end

    H -->|"Load compact metadata at startup (~tens of tokens each)"| T1
    T1 -->|"Semantic routing match or explicit /skill-name"| T2

    subgraph T2["Tier 2: Activation Layer (Loaded Only on Match)"]
        BODY["SKILL.md Body (Workflow steps, guardrails, gotchas; target <=500 lines)"]
    end

    T2 -->|"Loaded or executed only when specific branches trigger"| T3

    subgraph T3["Tier 3: Resource Layer (Conditional & Deterministic)"]
        SC["scripts/ (Non-interactive, structured JSON stdout)"]
        RF["references/ (Long error tables, specialized specs)"]
        AS["assets/ (Output templates, static schemas)"]
    end

    T3 --> POL{"Host Policy + User Approval + MCP / OS Least Privilege"}
    POL -->|"Authorized"| ACT["Controlled Execution & Verifiable Artifacts"]
```

## Where This Course Fits and Suggested Background

This course sits in the **Agent Runtime & Open Protocols** domain of the [[all-of-ai|Full Learning Roadmap]]. It has no hard prerequisites and pairs tightly with:

- [[context-engineering/00-index|Context Engineering]] and [[prompt-engineering/00-index|Prompt Engineering]]: progressive disclosure is context budgeting put into practice;
- [[tool-calling/00-index|Tool Calling and ACI Tool Design]] and [[mcp/00-index|Model Context Protocol (MCP 2026)]]: Tool Calling and MCP define *what atomic actions exist*, while Skills codify *when and how to orchestrate them safely*;
- [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]: see how production coding harnesses integrate repository Skills with verification loops;
- [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]] and [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]: fold trigger accuracy, baseline lift, and supply-chain review into CI release gates.

## Recommended Learning Path

| Order | Lesson | Core Engineering Question | Completion Evidence |
| --- | --- | --- | --- |
| 0 | [[agent-skills/learning-route/00-positioning-client-differences-and-permission-boundaries\|00 · Positioning, Client Differences, and Permission Boundaries]] | How do Skills, always-on rules, Tool Calling, MCP, and Host policies divide responsibility? | Portable cross-client compatibility checklist |
| 1 | [[agent-skills/learning-route/01-open-format-and-directory-structure\|01 · Open Format and Directory Structure]] | What is required by spec vs. decided by each client, and how should folders be organized? | Cohesive Skill layout with single-hop resource pointers |
| 2 | [[agent-skills/learning-route/02-skill-frontmatter-and-progressive-disclosure\|02 · SKILL.md Frontmatter and Progressive Disclosure]] | How do you write valid YAML frontmatter and refactor a 700-line manual into three tiers? | Validated frontmatter and three-tier context split |
| 3 | [[agent-skills/learning-route/03-trigger-descriptions-and-scope-boundaries\|03 · Trigger Descriptions and Scope Boundaries]] | How do you craft a `description` with high recall and low false-positive activation? | Balanced dev/holdout trigger suite with near-miss negatives |
| 4 | [[agent-skills/learning-route/04-scripts-resources-and-safety\|04 · Scripts, Resources, and Safety]] | How do you write agent-friendly CLIs and audit third-party Skills for supply-chain risk? | Non-interactive JSON script contract plus security review matrix |
| 5 | [[agent-skills/learning-route/05-testing-evaluation-and-iteration\|05 · Testing, Evaluation, and Iteration]] | How do you prove a Skill beats a no-Skill baseline before merging? | Four-layer verification evidence and A/B comparison |
| 6 | [[agent-skills/learning-route/06-project-create-and-validate-an-agent-skill\|06 · Project: Create and Validate an Agent Skill]] | How do you verify a complete offline `text-statistics` Skill end to end? | Validator `status: ok` and all 56 tests green under strict flags |

Plan for **6–8 hours**: 40–55 minutes for Lessons 00–05 and ~90 minutes for the hands-on project in Lesson 06.

## Hands-On Project Entry Point

The bundled offline example (`text-statistics`) and standard-library validator live in `content/example-resources/en/agent-skills/examples/`.

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/en/agent-skills"
python3 -B examples/validate_skill.py examples/text-statistics
python3 -B examples/text-statistics/scripts/text_stats.py --text "Hello Agent World"
python3 -B -O -W error examples/test_validate_skill.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/en/agent-skills"
python -B .\examples\validate_skill.py .\examples\text-statistics
python -B .\examples\text-statistics\scripts\text_stats.py --text "Hello Agent World"
python -B -O -W error .\examples\test_validate_skill.py
Pop-Location
```

Baseline expectation: the validator prints `status: ok` (covering 10 positive and 10 near-miss negative trigger prompts plus script checks), the script emits clean JSON (`words`, `characters`, `lines`), and all **56 regression tests** pass under normal, `-O`, `-W error`, and `-O -W error`.

## Mastery Checklist

- [ ] Distinguish clearly among always-on instructions, Agent Skills, Tool Calling, MCP, and Host authorization policies.
- [ ] Create a compliant Skill directory and YAML frontmatter from scratch and explain why `name` must match the parent folder.
- [ ] Diagram three-tier progressive disclosure and decide accurately what belongs in `SKILL.md` vs. `references/` and `scripts/`.
- [ ] Tune `description` using positive cases, near-miss negatives, and a frozen holdout set without overfitting keywords.
- [ ] Write non-interactive scripts with `--help`, JSON `stdout`, actionable `stderr`, bounded I/O, and supply-chain discipline.
- [ ] Run all 56 offline tests and state clearly how the teaching validator differs from the official `skills-ref validate` tool.

## Verified References

All references below are primary specifications or host documentation verified on `2026-12-04`.

| Topic | Source |
| --- | --- |
| Open Format Specification | [Agent Skills Specification](https://agentskills.io/specification) |
| Reference Implementation | [Agent Skills Official Repository](https://github.com/agentskills/agentskills) |
| Authoring & Scripts | [Best Practices for Skill Creators](https://agentskills.io/skill-creation/best-practices), [Using Scripts in Skills](https://agentskills.io/skill-creation/using-scripts) |
| Triggering & Evaluation | [Optimizing Skill Descriptions](https://agentskills.io/skill-creation/optimizing-descriptions), [Evaluating Skill Output Quality](https://agentskills.io/skill-creation/evaluating-skills) |
| Client Behavior Differences | [GitHub Copilot: About Agent Skills](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills), [Adding Skills Support (Progressive Disclosure)](https://agentskills.io/client-implementation/adding-skills-support) |
