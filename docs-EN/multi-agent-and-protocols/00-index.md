---
title: "Multi-Agent Collaboration, A2A, and AG-UI"
tags:
  - AI-Agent-Engineer
  - multi-agent
  - a2a
  - ag-ui
  - interoperability
  - learning-path
difficulty: advanced
estimated_hours: "12-16"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: multi-agent-collaboration
ai_learning_domain: agent-architecture
ai_learning_catalog_order: 3600
ai_learning_hard_prerequisites:
  - agent-core
ai_learning_track_agent_app_order: 380
ai_learning_track_agent_app_kind: optional
ai_learning_track_agent_platform_order: 380
ai_learning_track_agent_platform_kind: recommended
ai_learning_track_multimodal_realtime_order: 380
ai_learning_track_multimodal_realtime_kind: optional
lang: en
translation_key: 多Agent协作与互操作协议/00-目录.md
translation_source_hash: 5a679c7850b1ac29d488a775d37ec7acc0ed1bf7808f2f5ce991d7605fef55e7
translation_route: zh-CN/多Agent协作与互操作协议/00-目录
translation_default_route: zh-CN/多Agent协作与互操作协议/00-目录
---

# Multi-Agent Collaboration, A2A, and AG-UI

> [!abstract] Core Mental Model
> - **Split into multiple agents for isolation, not theatrical role-play**: context isolation, privilege isolation, parallel throughput, and organizational boundaries justify multiple agents; splitting prematurely before hitting those walls amplifies both errors and coordination token tax.
> - **A multi-agent system is a distributed coordination problem**: without explicit delegation contracts, shared global budgets, least-privilege capability checks, and conflict escalation, multi-agent chat rooms decay into cascading failures (OWASP ASI08).
> - **The 2026 open interoperability stack divides cleanly across three complementary protocols**: **MCP** connects agents to tools and data, **A2A v1.0** connects agents to remote agents across teams or vendors, and **AG-UI** connects agent runtimes bidirectionally to human-facing interfaces.

## Why Multi-Agent Systems, A2A, and AG-UI Belong in One Course

Early multi-agent frameworks focused heavily on writing five persona prompts (PM, Architect, Coder, QA, Editor) and letting them chat in memory. In production, that pattern collides with two hard realities:
1. **Internal fragility**: natural-language telephone chains drop constraints, one agent's hallucination becomes another agent's authoritative fact, and five polite agents burn \$3 agreeing on the wrong answer.
2. **External silos**: the moment Legal's compliance agent needs to invoke Finance's Go-based budget agent—while streaming live task states and interactive approval cards to a React UI—in-process function calls stop working. You need standardized **agent-to-agent (A2A v1.0)** and **agent-to-user-interface (AG-UI)** protocols.

This course unifies disciplined multi-agent orchestration with the full enterprise interoperability protocol stack.

## Course Architecture: Coordination Control Plane and the Three-Protocol Stack

```mermaid
flowchart TB
    USER["Human User (Web / Mobile / IDE)"] <--> |"AG-UI Bidirectional Events + State Sync (Lesson 07)"| FRONT["Frontend App & Generative UI"]
    FRONT <--> |"Sessions / Approvals / Takeover (Lesson 04)"| ORCH["Lead Agent / Coordinator (Lessons 01-03: Topology, Contracts, Budgets)"]

    ORCH <--> |"MCP 2026: Tools / Resources / Prompts"| TOOLS["Local & Remote Tools, Databases, Repos"]
    ORCH <--> |"A2A v1.0: Agent Card + 9-State Task + Artifacts (Lessons 05-06)"| REMOTE["Cross-Vendor / Cross-Team Remote Agent (JWS + OAuth 2.0 + Tenants)"]
    ORCH --> SUB1["Isolated Subagent A (Read-Only Search)"]
    ORCH --> SUB2["Isolated Subagent B (Scoped Execution)"]
```

## Where This Course Fits and Prerequisites

This course lives in the **Agent Runtime & Open Protocols** domain of the [[all-of-ai|Full Learning Roadmap]].

- **Hard Prerequisite**: [[agent-core/00-index|Agent Core Runtime]] (authoritative state machines, budgets, untrusted observation defense, and crash recovery).
- **Recommended Companions**:
  - [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]] (DAG scheduling, idempotency, and durable execution).
  - [[mcp/00-index|Model Context Protocol (MCP 2026)]] (completes the three-protocol view alongside A2A and AG-UI).
  - [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]] (deep coverage of OWASP Agentic Top 10 and trust boundaries).

## Syllabus and Learning Roadmap

| No. | Lesson | Core Engineering Problem Solved | Difficulty | Est. Time |
| ---: | --- | --- | --- | ---: |
| 01 | [[multi-agent-and-protocols/01-multi-agent-reality-and-pitfalls\|The Truth and Pitfalls of Multi-Agent Systems]] | Quantify error amplification, context distortion, and coordination tax to know when splitting helps vs. hurts | Advanced | 30 min |
| 02 | [[multi-agent-and-protocols/02-collaboration-topologies-and-context-isolation\|Collaboration Topologies and Context Isolation]] | Compare Supervisor, Handoff, Subagent Isolation, Swarm, and Debate across context and privilege boundaries | Advanced | 35 min |
| 03 | [[multi-agent-and-protocols/03-delegation-contracts-shared-state-and-conflict-resolution\|Task Delegation Contracts, Shared State, and Conflict Resolution]] | Design typed delegation schemas, event-sourced authoritative state, and idempotency-conflict escalation | Advanced | 35 min |
| 04 | [[multi-agent-and-protocols/04-cross-agent-budgets-cascading-failures-and-hitl\|Cross-Agent Budgets, Cascading Failures (ASI08), and HITL]] | Stop retry storms and privilege drift with shared budget trees, circuit breakers, and human takeover | Advanced | 35 min |
| 05 | [[multi-agent-and-protocols/05-a2a-v1-protocol-deep-dive\|A2A v1.0 Protocol Deep Dive]] | Master Agent Card discovery, member-based v1.0 Parts, the 9 `TASK_STATE_*` states, and Artifact lifecycle | Advanced | 40 min |
| 06 | [[multi-agent-and-protocols/06-a2a-enterprise-security-and-transports\|A2A Enterprise Security and Transports]] | Wire JSON-RPC, gRPC, HTTP+JSON, and SSE transports with JWS card signing, OAuth 2.0, and multi-tenant isolation | Advanced | 40 min |
| 07 | [[multi-agent-and-protocols/07-ag-ui-generative-ui-and-three-protocol-stack\|AG-UI Human-Agent Protocol and Generative UI]] | Master AG-UI event streams, JSON Patch state sync, and the unified MCP + A2A + AG-UI architecture | Advanced | 35 min |
| 08 | [[multi-agent-and-protocols/08-capstone-multi-agent-simulation-and-a2a-validation\|Capstone: Offline Multi-Agent Simulation & A2A Contract Validation]] | Execute and dissect two offline standard-library validators backed by 76 unit tests | Advanced | 45 min |

## Offline Companion Reference Implementations

Lesson 08 pairs with two zero-dependency Python standard-library testbeds:

| Module | File Link | Capabilities Demonstrated |
| --- | --- | --- |
| Multi-Agent Simulator | [collaboration_simulator.py](examples/multi_agent/collaboration_simulator.py) | Role capability gating, dependency failure propagation, global step budgets, explicit state machine, and conflict freeze (`needs_review`) |
| Simulation Fixture | [scenario.json](examples/multi_agent/scenario.json) | 3-role (`researcher`/`writer`/`reviewer`) dependency graph with transient retry recovery |
| Simulator Test Suites | [test_collaboration_simulator.py](examples/multi_agent/test_collaboration_simulator.py) & [test_contract_and_cli.py](examples/multi_agent/test_contract_and_cli.py) | 66 tests covering legal state transitions, defensive deep copies, deadlock vs. block classification, and CLI exit codes |
| A2A v1.0 Validator | [a2a_contract_validator.py](examples/a2a/a2a_contract_validator.py) | Validates v1.0 `supportedInterfaces`, member-based Parts (rejecting v0.3 `kind`), `TASK_STATE_*` enums, and irreversible terminal invariants |
| A2A Fixtures & Tests | [a2a_cases.json](examples/a2a/a2a_cases.json) & [test_a2a_contract_validator.py](examples/a2a/test_a2a_contract_validator.py) | 10 tests verifying valid v1.0 contracts, v0.3 shape rejection, terminal regression blocking, and ambiguous Part rejection |
