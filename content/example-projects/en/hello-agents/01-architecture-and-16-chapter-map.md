---
title: "Architecture Landscape & 16-Chapter Map: Studying hello-agents Effectively"
tags:
  - hello-agents
  - study-map
  - agent-architecture
  - curriculum-mapping
difficulty: beginner
estimated_minutes: 25
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
project_id: hello-agents
translation_key: examples/hello-agents/01-架构全景与16章学习地图.md
translation_source_hash: 5018495763581b4e18bfd78ecce7ee6c4ad46a4913296af06971a00ac757a900
translation_route: zh-CN/examples/hello-agents/01-架构全景与16章学习地图
translation_default_route: zh-CN/examples/hello-agents/01-架构全景与16章学习地图
---

# Architecture Landscape & 16-Chapter Map: Studying `hello-agents` Effectively

> [!info] Attribution & Licensing Boundary
> This page is a **100% original engineering study guide and architectural map** referencing the open-source curriculum **Datawhale `hello-agents`** ([GitHub Repository](https://github.com/datawhalechina/hello-agents) · [Online Docs](https://datawhalechina.github.io/hello-agents)). The upstream project is licensed under **CC BY-NC-SA 4.0**, with all rights retained by Datawhale and its authors. This guide synthesizes public chapter topics into an independent architectural roadmap and never copies upstream prose or source code.

> [!abstract] Core Mental Model
> - **`hello-agents` climbs an "abstraction elevator"**: Parts 1–2 move from raw model primitives to hand-written paradigms, low-code platforms, mainstream frameworks, and a transparent custom framework; Parts 3–5 layer cognitive memory, GSSC context engineering, protocols, Agentic-RL, evaluations, and real-world capstones.
> - **Do not read 16 chapters strictly linearly**: Experienced engineers should follow a role-calibrated spine-first route—hitting core runtime, memory, context, and eval chapters early and skimming background chapters on demand.
> - **Teaching code intentionally omits production hardening**: Pair each `hello-agents` chapter with its corresponding v3 engineering course here so you catch security, observability, and cancellation gaps before shipping.

## Why Linear Chapter-by-Chapter Reading Frequently Stalls

When experienced backend or full-stack engineers open a 16-chapter open-source book, two opposite traps commonly derail momentum. Reading front-to-back like a textbook means spending two weekends revisiting familiar Transformer basics in Chapters 1–3 and dragging visual low-code blocks in Chapter 5—running out of energy right before the highest-leverage material in Chapters 7–12 (building a clean framework, GSSC context pipelines, MCP/A2A protocols, and Agentic-RL).

The reverse shortcut is just as risky: jumping straight into the Chapter 13–15 capstones without understanding the core loop means the first rate limit, MCP timeout, or memory drift turns the runtime into an unreadable black box.

The cure is to inspect the **30,000-foot dependency topology** first, distinguish the load-bearing architectural spine from optional breadth chapters, and pick a track matched to your engineering role.

## Five Parts & 16-Chapter Architectural Dependency Map

Viewed through a systems lens, the 5 parts of `hello-agents` map cleanly onto the five evolutionary layers of a modern AI Agent stack:

```mermaid
flowchart TB
    subgraph P1["Part 1: Foundations (Ch.1-3)"]
        C1["Ch.1 Intro to Agents"] --> C2["Ch.2 History of Agents"] --> C3["Ch.3 LLM & Prompting Basics"]
    end

    subgraph P2["Part 2: Paradigms & Framework Design (Ch.4-7)"]
        C4["Ch.4 Classic Paradigms (ReAct / Plan / Reflect)"]
        C5["Ch.5 Low-Code Platforms (Coze / Dify / n8n)"]
        C6["Ch.6 Mainstream Frameworks (AutoGen / AgentScope / LangGraph)"]
        C7["Ch.7 Build Your Own HelloAgents Framework"]
        C4 --> C7
        C5 -.-> C6
        C6 --> C7
    end

    subgraph P3["Part 3: Core Subsystems & Post-Training (Ch.8-12)"]
        C8["Ch.8 Cognitive Memory & RAG"]
        C9["Ch.9 GSSC Context Engineering"]
        C10["Ch.10 Communication Protocols (MCP / A2A / ANP)"]
        C11["Ch.11 Agentic-RL (SFT -> GRPO)"]
        C12["Ch.12 Agent Evaluation & Benchmarks"]
        C8 --> C9
    end

    subgraph P4["Parts 4 & 5: Capstones & Graduation (Ch.13-16)"]
        C13["Ch.13 Intelligent Travel Assistant"]
        C14["Ch.14 Automated Deep Research Agent"]
        C15["Ch.15 Cyber Town Multi-Agent Simulation"]
        C16["Ch.16 Graduation Multi-Agent Project"]
    end

    P1 --> P2
    C7 --> C8
    C7 --> C10
    C9 --> C13
    C10 --> C13
    C9 --> C14
    C8 --> C15
    C12 --> C16
    C11 -.-> C16
```

Three structural insights stand out immediately from this graph:
1. **Chapters 4 and 7 form the load-bearing spine**: Chapter 4 implements ReAct, Plan-and-Solve, and Reflection without framework magic, and Chapter 7 distills those loops into a clean, inspectable `HelloAgents` abstraction. Skipping them turns Chapters 8–15 into opaque API calls.
2. **Chapters 8 (Memory) and 9 (GSSC Context) protect production reliability**: Short 2-turn demos survive on raw prompt templates, but beyond 5 tool calls, unbudgeted histories trigger quadratic token spend and severe instruction drift.
3. **Chapter 11 (Agentic-RL) marks a strategic inflection point**: It shifts your perspective from pure application-layer prompt orchestration to understanding how verifiable environment rewards reshape smaller model weights via GRPO.

## Complete 16-Chapter Index & Mapping to Our v3 Curriculum

Use this cross-reference table to jump seamlessly between `hello-agents` chapters, our 33 v3 engineering courses, landmark paper guides, and the deep dives in this series:

| Part | Ch. | Upstream Topic Focus | Target Depth | Paired v3 Curriculum Course(s) | Companion Guide |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Part 1** | Ch.1 | Agent definitions, taxonomy, environment loops | Rapid vocabulary sync | [[Knowledge/AI Agent Engineer/docs-EN/ai-foundations/00-index\|AI Foundations]] | This page |
| **Part 1** | Ch.2 | Symbolic AI, expert systems to LLM-driven agents | High-level context | [[Knowledge/AI Agent Engineer/docs-EN/ai-foundations/00-index\|AI Foundations]] | This page |
| **Part 1** | Ch.3 | Transformers, tokens, prompting, LLM limits | Inference physics intuition | [[Knowledge/AI Agent Engineer/docs-EN/deep-learning-and-transformers/00-index\|Deep Learning & Transformers]], [[Knowledge/AI Agent Engineer/docs-EN/prompt-engineering/00-index\|Prompt Engineering]] | This page |
| **Part 2** | Ch.4 | Hand-coded ReAct, Plan-and-Solve, Reflection | **Core hands-on** | [[Knowledge/AI Agent Engineer/docs-EN/agent-core/00-index\|Agent Core Runtime]], [[Knowledge/AI Agent Engineer/content/landmarks/en/01-react-reasoning-and-acting-loop\|ReAct Landmark]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/02-building-a-framework-from-scratch\|Guide 02]] |
| **Part 2** | Ch.5 | Low-code platforms (Coze, Dify, n8n) | Scope & trade-off awareness | [[Knowledge/AI Agent Engineer/docs-EN/agentic-patterns-and-workflows/00-index\|Agentic Patterns & Workflows]] | Comparison below |
| **Part 2** | Ch.6 | Mainstream frameworks (AutoGen, AgentScope, LangGraph) | Comparative evaluation | [[Knowledge/AI Agent Engineer/docs-EN/modern-agent-frameworks/00-index\|Modern Agent Frameworks]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/02-building-a-framework-from-scratch\|Guide 02]] |
| **Part 2** | Ch.7 | Building the lightweight `HelloAgents` framework | **Core hands-on** | [[Knowledge/AI Agent Engineer/docs-EN/tool-calling/00-index\|Tool Calling]], [[Knowledge/AI Agent Engineer/docs-EN/llm-api-integration/00-index\|LLM API Integration]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/02-building-a-framework-from-scratch\|Guide 02]] |
| **Part 3** | Ch.8 | Cognitive memory (working/episodic/semantic/perceptual) & RAG | **Core hands-on** | [[Knowledge/AI Agent Engineer/docs-EN/agent-memory/00-index\|Agent Memory]], [[Knowledge/AI Agent Engineer/docs-EN/knowledge-base-and-retrieval/00-index\|Knowledge Base & Retrieval]], [[Knowledge/AI Agent Engineer/docs-EN/rag/00-index\|RAG]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/03-gssc-context-pipeline-and-memory-architecture\|Guide 03]] |
| **Part 3** | Ch.9 | Context engineering & the GSSC pipeline | **Core hands-on** | [[Knowledge/AI Agent Engineer/docs-EN/context-engineering/00-index\|Context Engineering]], [[Knowledge/AI Agent Engineer/content/landmarks/en/11-effective-context-engineering-managing-limited-attention\|Context Engineering Landmark]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/03-gssc-context-pipeline-and-memory-architecture\|Guide 03]] |
| **Part 3** | Ch.10 | Agent protocols (MCP, A2A, ANP) | **Core hands-on** | [[Knowledge/AI Agent Engineer/docs-EN/mcp/00-index\|MCP]], [[Knowledge/AI Agent Engineer/docs-EN/multi-agent-and-protocols/00-index\|Multi-Agent & A2A]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/04-protocols-and-agentic-rl-pipeline\|Guide 04]] |
| **Part 3** | Ch.11 | Agentic-RL: from SFT cold start to GRPO | Advanced focus | [[Knowledge/AI Agent Engineer/docs-EN/fine-tuning-and-agentic-rl/00-index\|Fine-Tuning & Agentic RL]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/04-protocols-and-agentic-rl-pipeline\|Guide 04]] |
| **Part 3** | Ch.12 | Agent evaluation metrics, benchmarks & harnesses | **Production mandatory** | [[Knowledge/AI Agent Engineer/docs-EN/evaluation-framework/00-index\|Evaluation Framework]], [[Knowledge/AI Agent Engineer/docs-EN/benchmark-design/00-index\|Benchmark Design]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/04-protocols-and-agentic-rl-pipeline\|Guide 04]] |
| **Part 4** | Ch.13 | Intelligent Travel Assistant (MCP + multi-agent) | Capstone study | [[Knowledge/AI Agent Engineer/docs-EN/mcp/00-index\|MCP]], [[Knowledge/AI Agent Engineer/docs-EN/multi-agent-and-protocols/00-index\|Multi-Agent Collaboration]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/05-three-capstone-case-studies\|Guide 05]] |
| **Part 4** | Ch.14 | Automated Deep Research Agent (To-Do-driven) | Capstone study | [[Knowledge/AI Agent Engineer/docs-EN/rag/00-index\|Agentic RAG]], [[Knowledge/AI Agent Engineer/docs-EN/agentic-patterns-and-workflows/00-index\|Durable Workflows]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/05-three-capstone-case-studies\|Guide 05]] |
| **Part 4** | Ch.15 | Cyber Town (Godot engine + social simulation) | Architectural breadth | [[Knowledge/AI Agent Engineer/docs-EN/environment-agents-and-sandboxes/00-index\|Environment Agents & Sandboxes]], [[Knowledge/AI Agent Engineer/content/landmarks/en/03-generative-agents-memory-reflection-and-planning\|Generative Agents Landmark]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/05-three-capstone-case-studies\|Guide 05]] |
| **Part 5** | Ch.16 | Graduation capstone & open-ended delivery | Synthesis check | [[Knowledge/AI Agent Engineer/docs-EN/llmops/00-index\|LLMOps]], [[Knowledge/AI Agent Engineer/docs-EN/ai-safety/00-index\|Agent Security]] | [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/06-dual-mode-companion-lab-gssc-react\|Guide 06]] |

## Low-Code vs. Mainstream Frameworks vs. Custom Core: Choosing the Right Abstraction Tier

Chapters 5, 6, and 7 place three radically different delivery philosophies side by side. Many teams forced into a painful rewrite three months post-launch did not pick the wrong LLM—they picked the wrong **abstraction tier** for their product lifecycle.

| Selection Axis | Low-Code Platforms (Coze / Dify / n8n) | Mainstream SDKs (LangGraph / AutoGen / AgentScope) | Thin Custom Core (`HelloAgents` Style) |
| :--- | :--- | :--- | :--- |
| **Time to First Prototype** | Hours (visual node wiring) | Days (built-in graphs and checkpointers) | Moderate (300–500 lines of explicit contracts first) |
| **Git Diffs & CI/CD Testing** | Weak (opaque DSL exports, brittle unit tests) | Strong (code-first graphs integrate cleanly with CI) | Excellent (zero hidden layers, deterministic unit tests) |
| **Context & KV-Cache Precision** | Limited (templates often mask exact message layout) | Medium (requires inspecting internal middleware hooks) | Total (byte-level control of prefixes and budgets) |
| **Production Debugging Clarity** | Black-box feel during incidents | Moderate (deep decorator/callback stacks) | Maximum (raw HTTP payloads and traces visible directly) |
| **Sweet-Spot Lifecycle Stage** | Rapid MVP validation, non-engineering workflows | Multi-team platforms needing durable checkpointers | Latency-, cost-, or compliance-sensitive core products |

> [!tip] Two-Track Pragmatism Across Chapters 5–7
> Avoid dogmatism in either direction. High-velocity engineering teams frequently validate user value and prompt viability in Dify or n8n during week 1, then re-implement the proven hot path using a thin, testable core (Chapter 7 principles or a minimal graph runtime) once latency SLAs, automated regressions, and security audits kick in.

## Three Role-Calibrated Non-Linear Study Tracks

Rather than marching linearly from Chapter 1 to 16, choose the reading plan aligned with your current engineering track:

```python
# Declarative role-based onboarding plans matching our v3 curriculum tracks
STUDY_TRACKS: dict[str, dict[str, object]] = {
    "agent_app_engineer": {
        "focus": "Ship reliable, bounded tool-using and research agents end to end",
        "must_read_chapters": [4, 7, 8, 9, 10, 12, 13, 14],
        "skim_chapters": [1, 2, 3, 5, 6, 15],
        "first_lab": "gssc_react_lab.py --mode mock --pattern react --simulate-bad-json",
    },
    "rag_and_memory_specialist": {
        "focus": "Master long-horizon state, hybrid retrieval, and high-signal context windows",
        "must_read_chapters": [3, 7, 8, 9, 12, 14],
        "skim_chapters": [4, 6, 10, 13],
        "first_lab": "gssc_react_lab.py --mode mock --token-budget 280 --reserved-output 60",
    },
    "platform_and_post_training_engineer": {
        "focus": "Unify framework choices, open protocols, Agentic-RL, and automated eval gates",
        "must_read_chapters": [6, 7, 9, 10, 11, 12, 16],
        "skim_chapters": [4, 8, 13, 14],
        "first_lab": "python -B -O -W error -m unittest -v test_gssc_react_lab.py",
    },
}
```

## Four Production Gaps Between Curriculum Demos and Live Systems

Even an outstanding educational curriculum deliberately simplifies operational plumbing so concepts stay legible. Before deploying any pattern from `hello-agents` into production traffic, close these four gaps using our v3 core courses:

1. **Prompt Injection & Privilege Boundaries**: Tutorial examples generally assume web search snippets, MCP tool responses, and stored memories are benign. Production agents must treat every external payload as untrusted data vulnerable to **Indirect Prompt Injection**—pair with [[Knowledge/AI Agent Engineer/docs-EN/ai-safety/00-index|Agent Security]].
2. **Async Cancellation & Resource Hygiene**: Synchronous `while` loops are ideal for clarity, yet in concurrent web servers a dropped client socket or stalled external tool can leak workers and corrupt session state. Study [[Knowledge/AI Agent Engineer/docs-EN/python-fundamentals/00-index|Python Foundations]] and [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/index|nanobot's cancellation dissection]].
3. **End-to-End Distributed Observability**: Terminal `print()` logs cannot diagnose P99 tail latency spikes or silent tool-routing drift after a provider model update. Instrument every turn and tool span via [[Knowledge/AI Agent Engineer/docs-EN/observability-and-monitoring/00-index|OpenTelemetry GenAI Tracing]].
4. **Consistency Regression Gates & FinOps**: Single-run `Pass@1` scores hide flaky production failures. Gate every release with multi-trial `Pass^k` stability checks, private anti-contamination suites, and rollback controls from [[Knowledge/AI Agent Engineer/docs-EN/evaluation-framework/00-index|Evaluation Framework]] and [[Knowledge/AI Agent Engineer/docs-EN/llmops/00-index|LLMOps]].

## Self-Check

1. **Why can Chapters 4 (hand-coded paradigms) and 7 (from-scratch framework) not simply be skipped in favor of Chapter 5 (low-code) or Chapter 6 (mainstream frameworks)?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Low-code platforms and large frameworks conceal the three most failure-prone runtime boundaries: **how message arrays are assembled turn by turn, how malformed model tool arguments are caught and surfaced, and how loop stop conditions enforce hard ceilings**. Building those contracts once by hand in Chapters 4 and 7 gives you diagnostic X-ray vision—when LangGraph, AutoGen, or any newer SDK misbehaves in production, you can pinpoint within minutes whether the bug lives in the model, prompt, schema validator, or state transition edge.

</details>

2. **Your team is scoping an enterprise expense-approval system that also investigates anomalous receipts across internal ERP and email records. How would you apply the "Workflow vs. Agent" boundary here?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Avoid wrapping the whole business process in an autonomous Agent. Keep the core approval backbone (submission → threshold routing → RBAC permission check → ledger posting) as a **deterministic workflow** for auditability, idempotency, and strict compliance. Embed a **bounded, read-only Agent node** strictly inside the "anomalous receipt investigation" branch to cross-reference invoices and historical patterns, emitting a structured evidence packet back to the outer deterministic state machine for final disposition.

</details>

3. **A backend engineer with 5 years of Python experience has four weeks to ship an internal deep-research assistant. What is the highest-leverage reading order across `hello-agents` and this companion library?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Follow the spine-first sprint: read Guides 02 and 03 and run the Guide 06 dual-mode lab immediately while studying upstream **Ch. 4 → Ch. 7 → Ch. 8 → Ch. 9** (core loops, cognitive memory, and GSSC budgeting). Next, target **Ch. 10 (MCP integration) → Ch. 14 (To-Do-driven Deep Research) → Ch. 12 (evaluations)**, paired with our [[Knowledge/AI Agent Engineer/docs-EN/ai-safety/00-index|Agent Security]] and [[Knowledge/AI Agent Engineer/docs-EN/observability-and-monitoring/00-index|OTel Observability]] courses. Skim Ch. 1–3, Ch. 5, and Ch. 15 only as needed.

</details>

## Verified References

- Datawhale `hello-agents` GitHub Repository & Table of Contents: [github.com/datawhalechina/hello-agents](https://github.com/datawhalechina/hello-agents)
- Datawhale `hello-agents` Online Documentation: [datawhalechina.github.io/hello-agents](https://datawhalechina.github.io/hello-agents)
- Anthropic Engineering, *Building Effective Agents* (2024): [anthropic.com/engineering/building-effective-agents](https://www.anthropic.com/engineering/building-effective-agents)

---
Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/02-building-a-framework-from-scratch|02 Building a Framework from Scratch]] · Back to [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/index|hello-agents Study Overview]]
