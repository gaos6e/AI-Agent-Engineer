---
title: "Harness Engineering: designing a legible, testable environment for coding agents"
aliases:
  - Harness Engineering guide
tags:
  - ai-agent
  - landmark-readings
  - harness-engineering
content_origin: original
content_status: validated
source_type: official-article
source_title: "Harness engineering: leveraging Codex in an agent-first world"
source_url: https://openai.com/index/harness-engineering/
source_version: web article
source_date: 2026-02-11
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/12-Harness-Engineering-为编码Agent设计环境.md"
translation_source_hash: 60182d2c4db15cb3b6968407ae22d7da74f162215c22fa72c6ef38275c1894f9
translation_route: zh-CN/landmarks/12-Harness-Engineering-为编码Agent设计环境
translation_default_route: zh-CN/landmarks/12-Harness-Engineering-为编码Agent设计环境
---

# Harness Engineering: designing a legible, testable environment for coding agents

> [!info] Original source
> Ryan Lopopolo, OpenAI, 2026-02-11: [Harness engineering: leveraging Codex in an agent-first world](https://openai.com/index/harness-engineering/).
>
> This is an original learning guide, not a reproduction. Copyright and the complete article remain with the original source.

## The idea in one sentence

When agents perform much of the implementation, the engineer's scarce contribution shifts from typing each line to making intent, knowledge, tools, constraints, feedback, and cleanup mechanisms understandable to the agent and mechanically verifiable.

```mermaid
flowchart TD
    I["Human intent and product judgment"] --> K["Repository knowledge map"]
    K --> A["Coding agent"]
    T["Tools, isolated environments, and observability"] --> A
    G["Architecture constraints, CI, and quality gates"] --> A
    A --> D["Code, tests, docs, and runtime results"]
    D --> V["Machine acceptance + human sampling"]
    V -->|"Failure evidence"| A
    V -->|"Repeated bad pattern"| C["Continuous garbage collection"]
    C --> G
```

## The experiment behind the article

The OpenAI team describes an internal product experiment in which Codex generated application code, tests, CI, documentation, observability, and internal tools, while people primarily set direction and improved the work environment. The article reports that the team built a large codebase over roughly five months and observed changes in throughput and responsibilities.

This is an engineering case study, not a controlled academic experiment. It offers reusable design lessons, but speed, code volume, and the share written by people all depend on the team, model, product, and measurement method. They are not a productivity promise for another organization.

## Six layers of a harness

1. **Runnable repository**: every worktree can start, test, and reproduce a problem independently.
2. **Observable environment**: the agent can inspect pages, logs, metrics, and traces rather than receiving only an error summary.
3. **Knowledge as a map**: short entry files point to structured documentation, and the repository remains the current source of truth instead of one giant instruction file.
4. **Agent legibility**: directories, names, dependencies, and business domains help the model navigate and form an accurate local model.
5. **Executable constraints**: boundary checks, architecture tests, lint, and CI enforce invariants instead of prescribing every implementation detail.
6. **Continuous entropy cleanup**: repeated bad patterns become mechanical rules and small recurring repairs so agents do not learn and amplify poor precedents.

## How this differs from “write a better prompt”

A prompt is one layer. A harness also includes the filesystem, dependencies, tests, browser and terminal interfaces, worktree isolation, observability, documentation indexes, permissions, and merge policy. Effective agent capability emerges from the model together with those environmental conditions.

> [!warning] Agent-generated does not mean ownerless
> People remain responsible for goals, tradeoffs, architecture judgment, risk authorization, and final acceptance. If the environment cannot prove a real terminal state, greater autonomy only produces harder-to-detect mistakes faster.

## A minimal version you can adopt today

- Keep one short `AGENTS.md` for stable rules and pointers to detailed material.
- Make every critical command non-interactive and give it an explicit exit code.
- Let the agent inspect the diff, run the most relevant tests, and observe the real application state.
- Turn one important architecture boundary into a check that can fail instead of leaving it only in prose.
- When the same bad pattern appears a second time, consider a shared constraint or cleanup rule.

## Relationship to SWE-agent

[[09-swe-agent-agent-computer-interfaces|SWE-agent]] shows that an immediate ACI changes coding-task performance. Harness Engineering extends that interface idea across the software lifecycle. Good editing commands matter, but repository knowledge, isolated execution, real acceptance, and continuous maintenance also determine how far an agent can go.

## Check your understanding

- [ ] Identify three states in your repository that an agent cannot currently observe on its own.
- [ ] Rewrite one important architecture rule as an executable check.
- [ ] Distinguish “the agent generated the code” from “who owns the outcome.”
- [ ] Design a small, sustainable technical-debt cleanup loop.

Previous: [[11-effective-context-engineering-managing-limited-attention|Effective Context Engineering]] · Back to the [[index|landmark reading index]]
