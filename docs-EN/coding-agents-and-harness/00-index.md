---
title: "Coding Agents and Harness Engineering"
tags:
  - AI-Agent-Engineer
  - coding-agent
  - harness-engineering
  - ast
  - git-worktree
  - learning-path
difficulty: advanced
estimated_hours: "14-18"
content_origin: original
content_status: validated
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: coding-agents-and-harness
ai_learning_domain: embodied-and-coding-agents
ai_learning_catalog_order: 4100
ai_learning_hard_prerequisites:
  - agent-core
ai_learning_track_agent_app_order: 400
ai_learning_track_agent_app_kind: core
ai_learning_track_agent_platform_order: 400
ai_learning_track_agent_platform_kind: optional
lang: en
translation_key: Coding Agent与Harness工程/00-目录.md
translation_source_hash: b59671059276041cf9392989e87772cc2b5fab8921eb131845c9ad371c3287cf
translation_route: zh-CN/Coding-Agent与Harness工程/00-目录
translation_default_route: zh-CN/Coding-Agent与Harness工程/00-目录
---

# Coding Agents and Harness Engineering

> [!abstract] Core Mental Model
> - **The exact same foundation model can swing by 20–40 percentage points on real repositories depending purely on its Harness**: tools, file-editing protocol, codebase indexing, and verification loops now define the competitive moat of coding agents.
> - **Software engineering offers the richest deterministic verifier ecosystem in AI**: compilers, static type checkers, linters, and test suites supply fast, objective ground truth—making the TDD inner loop the ultimate proving ground for autonomous agents.
> - **Harness Engineering works in both directions**: upgrade the agent's tools (Repo Maps, LSP, resilient Search/Replace, Git Worktrees) **and** engineer the repository itself (`AGENTS.md`, layered docs, architectural linters) so the codebase becomes natively legible to agents and humans alike.

## Why This Is a Flagship Course for 2026 Agent Engineers

Software engineering has moved rapidly from inline tab-completion to autonomous coding agents (Claude Code, Codex, SWE-agent, Aider, Devin) capable of diagnosing bugs across 500,000-line repositories, applying multi-file refactors, iterating against live test suites, and opening review-ready pull requests. Because coding demands long-horizon planning, surgical tool precision, context discipline, and strict verification, it is the **crucible** where every production agent-engineering principle gets battle-tested first.

This flagship 8-lesson course distills hard-won 2025–2026 systems practices—from codebase perception and edit protocols to Git Worktree isolation and repository-level **Harness Engineering**—culminating in a complete, verifiable minimal coding-agent harness.

## Course Architecture: The Four Pillars of a Coding Agent Harness

```mermaid
flowchart TB
    REPO["Agent-Legible Repository (AGENTS.md + Layered Docs + Arch Lint, Lesson 06)"] --> PERCEIVE["1. Codebase Perception (Lesson 02: Repo Map / Tree-sitter / ripgrep / LSP)"]
    PERCEIVE --> LOOP["2. Long-Horizon Control (Lessons 01 & 07: Planning / Compaction / Subagents / Rollback)"]
    LOOP --> EDIT["3. Reliable Edit Protocol (Lesson 03: Search-Replace / Unified Diff / AST Patch)"]
    EDIT --> ISO["4. Isolated Workspace (Lesson 05: Git Worktree + Ephemeral DB + Clean Reset)"]
    ISO --> VERIFY["5. Deterministic Verifier Loop (Lesson 04: Compiler / Type Check / Lint / Tests)"]
    VERIFY -- "Structured diagnostic feedback" --> LOOP
    VERIFY -- "Green build + clean minimal diff" --> PR["6. Human PR Gate & Merge (Lessons 07 & 08)"]
```

## Where This Course Fits and Prerequisites

This course anchors the **Coding, Sandboxes & Multimodal Agents** domain of the [[all-of-ai|Full Learning Roadmap]] and is a **core** requirement for the **Agent Application & Coding Engineer** track.

- **Hard Prerequisite**: [[agent-core/00-index|Agent Core Runtime]] (observe-decide-act loop, tool boundaries, authoritative state, and budget controls).
- **Strongly Recommended Companions**:
  - [[context-engineering/00-index|Context Engineering]] (KV-cache efficiency, context pruning, and progressive disclosure).
  - [[tool-calling/00-index|Tool Calling and ACI Tool Design]] (Agent-Computer Interface principles).
  - [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]] (anti-loop guards and grounded reflection).
- **Natural Follow-Ups**:
  - [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]] (containers, MicroVMs, browsers, and desktop sandboxes).
  - [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]] & [[benchmark-design/00-index|Benchmark Design and Contamination-Resistant Evals]].

## Syllabus and Learning Roadmap

| No. | Lesson | Core Engineering Problem Solved | Difficulty | Est. Time |
| ---: | --- | --- | --- | ---: |
| 01 | [[coding-agents-and-harness/01-why-coding-agents-are-the-crucible\|Why Coding Agents Are the Crucible of AI Agent Engineering]] | Trace the shift from autocomplete to autonomous software engineering and the Harness Multiplier | Advanced | 30 min |
| 02 | [[coding-agents-and-harness/02-codebase-perception-and-context-indexing\|Codebase Perception and Context Indexing]] | Combine Repo Maps (Tree-sitter + PageRank), `ripgrep`, and LSP to locate symbols on tight token budgets | Advanced | 40 min |
| 03 | [[coding-agents-and-harness/03-reliable-file-editing-protocols\|Reliable File Editing Protocols]] | Compare whole-file rewrites, Unified Diffs, Search/Replace blocks, and AST edits by failure modes | Advanced | 40 min |
| 04 | [[coding-agents-and-harness/04-tdd-inner-loop-and-deterministic-verifiers\|The Test-Driven Inner Loop and Deterministic Verifiers]] | Wire compilers, linters, type checkers, and targeted test runs into an anti-cheat verification loop | Advanced | 35 min |
| 05 | [[coding-agents-and-harness/05-isolated-execution-and-git-worktrees\|Isolated Execution: Parallel Git Worktrees & Clean State Resets]] | Run concurrent coding agents on one repository safely with isolated worktrees and ephemeral databases | Advanced | 35 min |
| 06 | [[coding-agents-and-harness/06-harness-engineering-in-practice\|Harness Engineering in Practice: Making Repositories Agent-Legible]] | Ship lean `AGENTS.md`, layered architecture docs, custom arch linters, and self-remediating error messages | Advanced | 40 min |
| 07 | [[coding-agents-and-harness/07-long-horizon-coding-control-and-pr-gates\|Controlling Long-Horizon Coding Tasks and Human PR Gates]] | Manage 30–100 turn refactors via context compaction, subagents, git checkpoints, and reviewable PRs | Advanced | 35 min |
| 08 | [[coding-agents-and-harness/08-capstone-minimal-verifiable-coding-agent-harness\|Capstone: Designing and Verifying a Minimal Coding Agent Harness]] | Build and verify an end-to-end minimal harness with ACI tools, unique-anchor patching, test loops, and test-tampering guards | Advanced | 50 min |

## What You Will Be Able to Ship

1. Architect and benchmark a high-signal coding-agent tool surface (Search, Repo Map, LSP, File Edit, Shell Verifier) for large real-world repositories.
2. Diagnose edit-protocol failures (line-number drift, indentation mismatches, silent truncation) and implement resilient Search/Replace and AST-validated patch pipelines.
3. Orchestrate concurrent coding agents over `git worktree` sandboxes and ephemeral test databases with deterministic cleanup and rollback.
4. Lead **Harness Engineering** across your team's repositories—crafting lean `AGENTS.md` maps, architectural lint rules, and actionable diagnostics that multiply agent throughput without accumulating tech debt.
