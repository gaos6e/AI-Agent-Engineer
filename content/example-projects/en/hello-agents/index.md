---
title: "Datawhale hello-agents Architectural Dissection & Study Guide"
aliases:
  - hello-agents study guide
  - hello-agents architecture overview
tags:
  - hello-agents
  - agent-architecture
  - open-source-study
  - gssc
difficulty: intermediate
estimated_minutes: 20
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
project_id: hello-agents
site_page: example-library
translation_key: examples/hello-agents/index.md
translation_source_hash: 8553d030c4c01d171af45944f55b605c017f74020460fa2efada7b280ada00f4
translation_route: zh-CN/examples/hello-agents
translation_default_route: zh-CN/examples/hello-agents
---

# Datawhale `hello-agents` Architectural Dissection & Study Guide

> [!info] Attribution & Licensing Boundary
> This page is a **100% original engineering study guide and architectural dissection** referencing the open-source curriculum **Datawhale `hello-agents`** ([GitHub Repository](https://github.com/datawhalechina/hello-agents) · [Online Docs](https://datawhalechina.github.io/hello-agents)). The upstream project is published under **CC BY-NC-SA 4.0**, and all rights to the original text and code remain with Datawhale and its authors. Every paragraph, Mermaid diagram, and companion Python lab in this guide is independently authored from first principles—**zero upstream prose or source code is copied or mirrored**. Please visit the upstream links above for the official book and code.

> [!abstract] Core Mental Model
> - **From Deterministic Workflows to AI-Native Agents**: Software engineers instinctively hard-code every branch in a static DAG; `hello-agents` walks across 16 chapters to show how control shifts incrementally toward model reasoning, standardized tool protocols, cognitive memory, budgeted context pipelines, and reinforcement learning.
> - **Build Before You Adopt a Framework**: Implementing a transparent, debuggable `Message / LLM / ToolRegistry / ReAct` core before adopting a heavyweight orchestration library strips away the magic and exposes the shared primitives inside every modern Agent SDK.
> - **Bidirectional Synergy with Our 33-Course v3 Curriculum**: `hello-agents` delivers a cohesive end-to-end narrative and three signature capstones, while our 33 core courses supply production-grade ACI contracts, OpenTelemetry tracing, defense-in-depth security, and contamination-resistant evaluation gates.

## Why Study `hello-agents` Alongside This Curriculum?

Software engineers transitioning into production AI Agent engineering routinely hit one of two failure modes. Some bolt their product onto an opaque, heavyweight orchestration framework on day one—and feel completely blind the moment an infinite loop, token bill spike, or malformed tool argument breaks production. Others read a handful of ReAct papers, build a 60-line toy demo, and still have no mental model for how tiered memory, context budgets, MCP/A2A protocols, Agentic-RL post-training, and multi-agent capstones snap together into a real system.

The open-source curriculum **`hello-agents`** (*Building Intelligent Agents from Scratch*) from the Datawhale community bridges that exact gap. Rather than stopping at a thin Chat API wrapper with two search functions, it organizes 5 parts and 16 chapters into a continuous engineering progression: foundational paradigms implemented in plain code, visual low-code and major framework trade-offs, a clean from-scratch framework (`HelloAgents`), cognitive memory and the **GSSC context pipeline**, interoperability protocols, **SFT → GRPO** post-training, quantitative evaluation, and three full-scale capstones (a travel assistant, an automated deep-research agent, and a multi-agent virtual town).

Within this knowledge base, this guide forms a direct complement to our [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/index|nanobot source code study library]]. Whereas `nanobot` focuses on **line-by-line forensic reading of a single production runtime** (async cancellation, session replay, and plugin contracts), the `hello-agents` guide focuses on **full-stack architectural composition**—welding the specialized disciplines across our 33 v3 courses into a cohesive, testable, production-hardened whole.

## Two Architectural Lenses: Deterministic Workflows vs. AI-Native Agents

Before exploring the 16-chapter roadmap, calibrate the single most important architectural yardstick in Agent engineering: knowing when to build a **deterministic software workflow** versus an **autonomous AI-native Agent loop**. Most early production incidents—runaway latency, unpredictable spend, and silent compliance regressions—stem from handing a static compliance pipeline to an unconstrained loop, or conversely forcing an open-ended research task into a brittle rule tree.

```mermaid
flowchart LR
    U["User Task Input"] --> Gate{"Task Determinism & Uncertainty Check"}
    Gate -->|"Fixed steps / strict auditability"| WF["Deterministic Workflow"]
    Gate -->|"Unknown info / dynamic trial-and-error"| AG["AI-Native Agent Loop"]

    WF --> W1["Explicit DAG Nodes & Routing"]
    W1 --> W2["Structured Outputs + Unit Tests"]
    W2 --> Out["Auditable Delivery"]

    AG --> A1["GSSC Context Assembly"]
    A1 --> A2["Model Planning & Tool Calls"]
    A2 --> A3["Environment Observation & Memory Write"]
    A3 -->|"Incomplete & within step budget"| A1
    A3 -->|"Verified or circuit-broken"| Out
```

| Evaluation Axis | Deterministic Workflow | AI-Native Agent | Practical Architecture Guidance |
| :--- | :--- | :--- | :--- |
| **Control Flow Owner** | Engineer-authored code and explicit state graphs | LLM dynamically selects actions from observations | Start with a workflow; introduce an Agent only where branching explodes |
| **Latency & Cost Bounds** | Tight and statically bounded | Variable (depends on steps, retries, and tool RTT) | Every Agent loop requires `max_steps`, token budgets, and timeouts |
| **Primary Engineering Risk** | State persistence, idempotent retries, schema drift | ACI tool ergonomics, GSSC truncation, memory poisoning | Combine both patterns via [[Knowledge/AI Agent Engineer/docs-EN/agentic-patterns-and-workflows/00-index\|Agentic Design Patterns and Durable Workflows]] |
| **Canonical Use Cases** | Ticket triage, expense approvals, structured ETL | Deep research, repo-scale bug fixing, open itinerary design | ~80% of production systems pair an outer deterministic workflow with bounded inner Agent nodes |

## 5-Step Study Path & 6 Architectural Dissections

This companion library consists of **6 independently authored architectural guides** plus **1 zero-dependency dual-mode Python lab**. You can execute the entire offline lab in 15 minutes with no API key before diving into upstream chapters selectively:

```mermaid
flowchart TD
    S0["Step 1: Map the 16-Chapter Landscape"] --> S1["Step 2: Dissect the From-Scratch Core"]
    S1 --> S2["Step 3: Master GSSC & Cognitive Memory"]
    S2 --> S3["Step 4: Connect Protocols, RL & Evals"]
    S3 --> S4["Step 5: Review Capstones & Run Dual-Mode Lab"]

    S0 -.-> P1["01 Architecture & 16-Chapter Map"]
    S1 -.-> P2["02 Building a Framework from Scratch"]
    S2 -.-> P3["03 GSSC Context Pipeline & Memory"]
    S3 -.-> P4["04 Protocols & Agentic-RL Pipeline"]
    S4 -.-> P5["05 Three Capstone Case Studies"]
    S4 -.-> P6["06 Dual-Mode Companion Lab"]
```

| # | Companion Guide | Engineering Problem Solved | Upstream Scope | Paired v3 Courses |
| :---: | :--- | :--- | :--- | :--- |
| 01 | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/01-architecture-and-16-chapter-map\|Architecture & 16-Chapter Map]] | Chart the 5-part dependency graph and role-based reading tracks | Ch. 1–16 Overview | [[Knowledge/AI Agent Engineer/docs-EN/ai-foundations/00-index\|AI Foundations]], [[Knowledge/AI Agent Engineer/docs-EN/modern-agent-frameworks/00-index\|Modern Agent Frameworks]] |
| 02 | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/02-building-a-framework-from-scratch\|Building a Framework from Scratch]] | Demystify heavy SDKs via `Message`, `LLM`, `ToolRegistry`, and 3 core loops | Ch. 4 & Ch. 7 | [[Knowledge/AI Agent Engineer/docs-EN/tool-calling/00-index\|Tool Calling]], [[Knowledge/AI Agent Engineer/docs-EN/agent-core/00-index\|Agent Core Runtime]] |
| 03 | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/03-gssc-context-pipeline-and-memory-architecture\|GSSC Context Pipeline & Memory]] | Prevent context rot, enforce hard token budgets, and rank multi-tier memory | Ch. 8 & Ch. 9 | [[Knowledge/AI Agent Engineer/docs-EN/context-engineering/00-index\|Context Engineering]], [[Knowledge/AI Agent Engineer/docs-EN/agent-memory/00-index\|Agent Memory]], [[Knowledge/AI Agent Engineer/docs-EN/rag/00-index\|RAG]] |
| 04 | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/04-protocols-and-agentic-rl-pipeline\|Protocols, Agentic-RL & Evals]] | Separate MCP/A2A/ANP roles, grasp SFT→GRPO intuition, and build eval suites | Ch. 10–12 | [[Knowledge/AI Agent Engineer/docs-EN/mcp/00-index\|MCP]], [[Knowledge/AI Agent Engineer/docs-EN/multi-agent-and-protocols/00-index\|Multi-Agent & A2A]], [[Knowledge/AI Agent Engineer/docs-EN/fine-tuning-and-agentic-rl/00-index\|Fine-Tuning & Agentic RL]], [[Knowledge/AI Agent Engineer/docs-EN/evaluation-framework/00-index\|Evaluation Framework]] |
| 05 | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/05-three-capstone-case-studies\|Three Capstone Case Studies]] | Dissect Travel Assistant, Deep Research, and Cyber Town plus production gaps | Ch. 13–15 | [[Knowledge/AI Agent Engineer/docs-EN/observability-and-monitoring/00-index\|OTel Observability]], [[Knowledge/AI Agent Engineer/docs-EN/ai-safety/00-index\|Agent Security]], [[Knowledge/AI Agent Engineer/docs-EN/llmops/00-index\|LLMOps]] |
| 06 | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/06-dual-mode-companion-lab-gssc-react\|Dual-Mode Companion Lab]] | Run our stdlib-only Mock + Live engine and verify 28 deterministic unit tests | Hands-On Capstone Lab | [[Knowledge/AI Agent Engineer/docs-EN/python-fundamentals/00-index\|Python Foundations]], [[Knowledge/AI Agent Engineer/docs-EN/llm-api-integration/00-index\|LLM API Integration]] |

## Preview of the Standalone Dual-Mode Companion Lab

To ground every architectural diagram in runnable code, we wrote a **zero-dependency (Python 3.11+ standard library only)** dual-mode lab from scratch:

- [gssc_react_lab.py](examples/gssc_react_lab.py): Implements typed `Message`, `ToolSpec`, and fail-closed `ToolRegistry` (with JSON schema checks and isolated exception handling), a three-tier `MemoryStore` (working, episodic, and semantic memory with weighted recall), a strict-budget `GSSCContextBuilder` (`Gather → Select → Structure → Compress`), and `DualModeAgent` supporting `ReAct`, `Plan-and-Solve`, and `Reflection`. Default `--mode mock` runs 100% offline with deterministic traces; `--mode live` connects to any OpenAI-compatible endpoint using stdlib `urllib.request`.
- [test_gssc_react_lab.py](examples/test_gssc_react_lab.py): 28 Tier-A offline `unittest` cases validating hard token budget clamping, priority eviction order, malformed JSON tool-call recovery, reflection retry caps, cross-turn episodic recall, and fail-closed missing-API-key rejection.

Try the offline trace right now, then walk through the full lab guide in [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/06-dual-mode-companion-lab-gssc-react|Guide 06]]:

```bash
# macOS / Linux (Bash)
cd content/example-projects/en/hello-agents/examples
python3 -B gssc_react_lab.py --mode mock --pattern react --token-budget 280 --reserved-output 60 --simulate-bad-json
python3 -B -O -W error -m unittest -v test_gssc_react_lab.py
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\en\hello-agents\examples"
python -B gssc_react_lab.py --mode mock --pattern react --token-budget 280 --reserved-output 60 --simulate-bad-json
python -B -O -W error -m unittest -v test_gssc_react_lab.py
Pop-Location
```

## References & Landmark Readings

- Datawhale `hello-agents` Official Repository: [github.com/datawhalechina/hello-agents](https://github.com/datawhalechina/hello-agents) (CC BY-NC-SA 4.0)
- Datawhale `hello-agents` Online Documentation: [datawhalechina.github.io/hello-agents](https://datawhalechina.github.io/hello-agents)
- Companion Landmark Guides: [[Knowledge/AI Agent Engineer/content/landmarks/en/10-building-effective-agents-workflows-to-agents|Building Effective Agents]], [[Knowledge/AI Agent Engineer/content/landmarks/en/11-effective-context-engineering-managing-limited-attention|Effective Context Engineering]]
