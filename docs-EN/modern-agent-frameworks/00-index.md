---
title: "Modern Agent Frameworks and SDK Selection"
tags:
  - ai-agent-engineer
  - learning-path
  - agent-frameworks
  - sdk-selection
  - langgraph
  - openai-agents-sdk
  - claude-agent-sdk
  - google-adk
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: modern-agent-frameworks
ai_learning_domain: frameworks-and-adaptation
ai_learning_catalog_order: 6100
ai_learning_hard_prerequisites:
  - agent-core
ai_learning_track_agent_app_order: 600
ai_learning_track_agent_app_kind: recommended
ai_learning_track_agent_platform_order: 600
ai_learning_track_agent_platform_kind: optional
difficulty: intermediate
estimated_hours: "12-16"
lang: en
translation_key: 现代Agent框架与SDK/00-目录.md
translation_source_hash: c8cf2bb0f8b9d7c7c30d4beeadcbb10fdad8a18e3a4a5fa21de00759b66bd55a
translation_route: zh-CN/现代Agent框架与SDK/00-目录
translation_default_route: zh-CN/现代Agent框架与SDK/00-目录
---

# Modern Agent Frameworks and SDK Selection

> [!abstract] Core Mental Model
> - **A framework is not the brain; it is the control plane**: The LLM performs semantic decisions, while a framework should carry only deterministic engineering weight—state persistence, pause/resume recovery, tool dispatch, observability, and protocol adapters.
> - **Start from a plain Python baseline and adopt abstractions only on pain**: If an 80-line Python `while` loop ships reliably, adding five inheritance layers for architectural aesthetics is pure operational debt.
> - **The 2026 SDK landscape has converged into clear niches**: LangGraph owns explicit state graphs and durable human-in-the-loop recovery; OpenAI Agents SDK owns lightweight loops and typed handoffs; Claude Agent SDK owns computer-and-shell autonomous harnesses; Google ADK 2.0 owns polyglot enterprise orchestration and native A2A; CrewAI, PydanticAI, and Mastra serve role-based flows, strict type safety, and TypeScript full-stack teams.
> - **Anti-lock-in architecture matters more than picking the "best" winner**: Isolate domain state, tool contracts, and external side effects behind a thin adapter boundary so switching frameworks later takes days instead of quarters.

## Why This Course Exists

Between 2023 and 2024, many engineering teams learned an expensive lesson from heavy chain-wrapper frameworks: minor upgrades broke import paths, prompts vanished behind opaque templates, and adding a simple timeout required reading three layers of internal source code. By 2026, the ecosystem pivoted sharply back toward minimal primitives and deterministic harnesses—while major model providers and open-source maintainers simultaneously shipped focused SDKs that genuinely solve hard production problems.

This course **does not shill for any framework**. Written from a neutral Staff Engineer perspective on top of the runtime fundamentals in [[agent-core/00-index|Agent Core Runtime]], it dissects the architectural philosophy, real boundaries, and migration tradeoffs of 2026's major agent SDKs—and wraps up with hands-on, key-free offline contract labs verifying durable checkpoints, approval interrupts, and idempotent side-effect ledgers.

## Course Architecture Overview

```mermaid
flowchart TD
    A["First Principles: Plain Python Loop vs. SDK Boundary (L01)"] --> B["Stateful Graph Path: LangGraph & LangChain 1.x (L02)"]
    A --> C["Lightweight Loop & Handoff Path: OpenAI Agents SDK (L03)"]
    A --> D["Computer Harness Path: Claude Agent SDK (L04)"]
    A --> E["Polyglot & Enterprise A2A Path: Google ADK 2.0 (L05)"]
    A --> F["Role-Based & Type-Safe Stacks: CrewAI / PydanticAI / TS (L06)"]
    B --> G["Anti-Lock-In Adapter Layer & Six-Axis Decision Matrix (L07)"]
    C --> G
    D --> G
    E --> G
    F --> G
    G --> H["Capstone Lab: LangGraph Approval Flow & CrewAI Contracts (L08)"]
```

## Learning Path and Syllabus

| Lesson | Topic | Core Engineering Problem Solved | Est. Time |
| --- | --- | --- | --- |
| 01 | [[modern-agent-frameworks/01-first-principles-of-framework-selection\|First Principles of Framework Selection: Plain Python vs. SDK]] | Break framework reflex with five concrete thresholds separating plain Python loops from SDK adoption | 30 min |
| 02 | [[modern-agent-frameworks/02-langgraph-and-langchain-1x\|LangGraph and LangChain 1.x: State Graphs, Checkpointers, and Interrupts]] | Master typed `StateGraph`, SQLite/Postgres checkpoints, time-travel debugging, and `interrupt()` replay hazards | 40 min |
| 03 | [[modern-agent-frameworks/03-openai-agents-sdk\|OpenAI Agents SDK: Lightweight Loops, Handoffs, Guardrails, and Voice]] | Dissect minimal primitives: typed `Handoff`, parallel input/output guardrails, tracing, and voice pipelines | 35 min |
| 04 | [[modern-agent-frameworks/04-claude-agent-sdk\|Claude Agent SDK: Computer Harness, Deterministic Hooks, and In-Process MCP]] | Understand the computer-centric harness philosophy, deterministic Pre/PostToolUse hooks, and in-process MCP tools | 35 min |
| 05 | [[modern-agent-frameworks/05-google-adk-2\|Google ADK 2.0: Polyglot Graph Orchestration, Built-In Evals, and A2A]] | Evaluate Python/TS/Go/Java parity, code-level eval suites, and native Agent-to-Agent interoperability | 35 min |
| 06 | [[modern-agent-frameworks/06-role-based-and-type-safe-ecosystems\|Role-Based and Type-Safe Ecosystems: CrewAI, PydanticAI, and TS]] | Separate CrewAI Flows from Crews, enforce dependency-injected type safety with PydanticAI, and compare Vercel AI SDK / Mastra | 35 min |
| 07 | [[modern-agent-frameworks/07-anti-lock-in-architecture-and-decision-matrix\|Anti-Lock-In Architecture and Six-Axis Selection Matrix]] | Score frameworks across six engineering axes and isolate a framework-agnostic Domain Core behind adapters | 35 min |
| 08 | [[modern-agent-frameworks/08-capstone-resumable-approval-and-offline-contracts\|Capstone Lab: Resumable Approval Flow and Offline Contract Verification]] | Run and audit key-free resumable approval graphs, node replay traps, separate receipt ledgers, and contract tests | 60 min |

## Prerequisites and Connected Courses

- **Hard prerequisite**: [[agent-core/00-index|Agent Core Runtime]] (you should already know ReAct/tool-calling loops, explicit state management, stop conditions, and context budgets).
- **Recommended companion courses**: [[tool-calling/00-index|Tool Calling and ACI Tool Design]], [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]], and [[mcp/00-index|Model Context Protocol (MCP 2026)]].
- **Where to go next**:
  - For cross-organization agent messaging and streaming UI protocols, continue to [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]].
  - For repo-scale autonomous engineering harnesses, continue to [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]].
  - For release gates and distributed telemetry around SDK-based agents, continue to [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]] and [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]].

## Repository Hands-On Example Entry Points

Lesson 08 connects directly to tested, credential-free example code shipped in this repository:

| Module | Key Files | Verified Engineering Capabilities |
| --- | --- | --- |
| Zero-dependency loop | [[modern-agent-frameworks/examples/langgraph_contracts/offline_agent_loop.py\|offline_agent_loop.py]], [[modern-agent-frameworks/examples/langgraph_contracts/test_offline_agent_loop.py\|test_offline_agent_loop.py]] | Stdlib-only tool allowlist, AST-safe calculator, step/tool budgets, duplicate-call circuit breaker |
| LangChain 1.x contracts | [[modern-agent-frameworks/examples/langgraph_contracts/langchain_layer_b/scripted_create_agent.py\|scripted_create_agent.py]], [[modern-agent-frameworks/examples/langgraph_contracts/lcel_no_key.py\|lcel_no_key.py]] | `create_agent` dispatch, `ToolMessage` correlation, deterministic validation-error handling |
| LangGraph durable approval | [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py\|langgraph_approval_flow.py]], [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/test_langgraph_approval_flow.py\|test_langgraph_approval_flow.py]] | `SqliteSaver` persistence, `interrupt()` pause/resume, node replay auditing, action fingerprinting |
| Offline Crew/Flow contracts | [[modern-agent-frameworks/examples/crewai_contracts/offline_research_flow.py\|offline_research_flow.py]], [[modern-agent-frameworks/examples/crewai_contracts/sources.json\|sources.json]] | Bounded role pipeline, deterministic citation gate, revision loop, atomic publication |
| CrewAI persistence & receipt ledger | [[modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/crewai_persistent_flow.py\|crewai_persistent_flow.py]], [[modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/test_crewai_persistent_flow.py\|test_crewai_persistent_flow.py]] | `@persist(SQLiteFlowPersistence)`, crash injection, separate idempotent `ReceiptStore` ledger |

## Mastery Checklist

After completing this course, you should be able to:

- [ ] Write a concrete architectural decision record arguing for plain Python vs. a specific SDK, backed by quantitative adoption thresholds.
- [ ] Draw the node-replay boundary of LangGraph `interrupt()` and explain why non-idempotent side effects must never execute before `interrupt()`.
- [ ] Compare OpenAI Agents SDK, Claude Agent SDK, Google ADK 2.0, LangGraph, CrewAI, and PydanticAI by their core abstraction unit and best-fit workload without looking at notes.
- [ ] Design a sub-200-line anti-lock-in adapter layer keeping domain state machines and tool executors independent of SDK types.
- [ ] Execute and extend the offline approval-flow and idempotent receipt-ledger test suites in Lesson 08.

## Back to Main Roadmap

- [[all-of-ai|Return to the AI Agent Engineer Main Roadmap]]
