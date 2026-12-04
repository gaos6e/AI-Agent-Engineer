---
title: "Agent Core Runtime"
tags:
  - AI-Agent-Engineer
  - agent-core
  - learning-path
  - harness
aliases:
  - Agent Core Index
  - Core AI Agent Runtime
  - Agent Core
difficulty: advanced
estimated_hours: "14-18"
source_checked: 2026-12-04
content_origin: original
content_status: dynamic
ai_learning_schema: 2
ai_learning_id: agent-core
ai_learning_domain: agent-architecture
ai_learning_catalog_order: 3200
ai_learning_hard_prerequisites:
  - tool-calling
ai_learning_track_agent_app_order: 320
ai_learning_track_agent_app_kind: core
ai_learning_track_agent_platform_order: 320
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 320
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: Agent核心/00-目录.md
translation_source_hash: d1beb180e5b408b40490f4ff527e4a869443ba183110de6be28412d3f0d55e94
translation_route: zh-CN/Agent核心/00-目录
translation_default_route: zh-CN/Agent核心/00-目录
---

# Agent Core Runtime

> [!abstract] Core Mental Model
> - **The model proposes; the deterministic harness controls**: a production agent is never "an LLM inside an unconstrained `while True` loop." It is a bounded state machine pairing a probabilistic decision maker (**Model / Policy**) with a deterministic execution harness (**Runtime**).
> - **Hard separation between control plane and data plane**: chat transcripts are not an authoritative database, tool outputs are never system instructions, and "the model says it is done" is not completion evidence. Authoritative state, budgets, approvals, idempotency receipts, and external verifiers must all live in deterministic host code outside the model.
> - **Master runtime invariants before adopting any SDK**: regardless of which modern Agent SDK or protocol (MCP / A2A) you eventually adopt, production reliability, crash recovery, prompt-injection containment, and cost control rest on the eight core runtime contracts built in this course.

## Course Overview

Most production agent failures happen not because the foundation model is "too weak," but because the runtime lacks hard invariants: treating chat history as durable state (losing progress on worker restart), retrying a timed-out write with a fresh key (triggering duplicate side effects), letting untrusted web text hijack tool calls, or trusting a model's self-reported completion without an external verifier.

This course builds a vendor-neutral single-agent runtime from first principles around the following closed loop:

```mermaid
flowchart LR
    G["Goal + Authoritative State (State Store)"] --> C["Assemble Minimal Context View"]
    C --> M["Model Emits Structured Proposal"]
    M --> H["Deterministic Harness (Schema / Auth / Budget / Approval)"]
    H -->|"Reject or Pause"| W["Persist Checkpoint (Waiting / Terminal)"]
    H -->|"Allow"| T["Controlled Tool Host (Idempotency Key + Timeout)"]
    T --> O["Normalized Observation (Provenance + Trust Label)"]
    O --> S["Atomic State Transition + Append-Only Event"]
    S --> V["External Verifier Checks Progress and Evidence"]
    V -->|"Continue"| C
    V -->|"Complete / Fail / Cancel"| W
```

The course pairs seven architectural lessons with a zero-dependency offline runtime project covering malicious observation injection, frozen human approvals, simulated post-commit crashes, receipt reconciliation, and 68 strict-mode regression tests.

> [!info] Dynamic-Fact Boundary
> Sources were verified on 2026-12-04. Vendor-hosted agent SDKs, session APIs, approval callbacks, and tracing schemas evolve rapidly; this course deliberately anchors on stable runtime invariants and state-machine contracts. When integrating a specific SDK, pair these principles with [[modern-agent-frameworks/00-index|Modern Agent Frameworks and SDK Selection]] and verify current official docs. References to the NIST AI RMF apply general human-oversight and role-governance principles and do not constitute domain-specific legal compliance advice.

## Where This Course Fits

This course is the central pillar of the **Agent Runtime & Open Protocols (`agent-architecture`)** domain and is a core requirement across three tracks: **Agent Application & Coding Engineer**, **Agent Platform, Safety & Reliability Engineer**, and **Multimodal & Real-Time Agent Engineer**.

- **Hard Prerequisite**: [[tool-calling/00-index|Tool Calling and ACI Tool Design]] (single-call contracts, ACI ergonomics, authorization, idempotency keys, parallel dispatch, and durable outbox recovery).
- **Recommended Background**: [[prompt-engineering/00-index|Prompt Engineering]], [[context-engineering/00-index|Context Engineering]], [[llm-api-integration/00-index|LLM API Integration]], plus the roadmap's [[all-of-ai#early-safety-and-evaluation-milestone|Early Safety and Evaluation Milestone]].
- **Adjacent Memory & Protocol Modules**:
  - Continue to [[agent-memory/00-index|Agent Memory Systems]] when building dedicated cross-session episodic, semantic, and procedural memory stores;
  - Adopt [[mcp/00-index|Model Context Protocol (MCP 2026)]] when connecting external tools and data sources over an open interoperability standard (MCP is an integration boundary, not a planner).
- **Where to Go Next**:
  - [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]]: routing, parallel fan-out, evaluator–optimizer loops, durable workflows, and Saga compensation;
  - [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]: applying deterministic harnesses to repository navigation, edit–test loops, and software engineering benchmarks;
  - [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]]: grounding observe–act loops in container sandboxes, browsers, and desktop GUIs;
  - [[agent-skills/00-index|Agent Skills and Procedural Knowledge]]: packaging reusable procedural playbooks cleanly;
  - [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]]: multi-agent delegation, isolation boundaries, A2A, and frontend agent–user protocols;
  - [[modern-agent-frameworks/00-index|Modern Agent Frameworks and SDK Selection]]: evaluating 2026 SDKs objectively once the underlying runtime contract is clear.

## Learning Objectives

After completing this course, you will be able to:

- Implement an observe–decide–act–verify loop with strict separation between **model proposals** and **runtime execution**.
- Choose defensibly among deterministic scripts, single LLM calls, fixed workflows, fixed-shell hybrids, and autonomous agents based on path uncertainty, verifiability, risk, and recovery cost.
- Separate authoritative runtime state, append-only event logs, per-turn context views, discardable working summaries, and governed long-term memory.
- Compare **ReAct**, **Plan-and-Solve**, and **Reflection** topologies while enforcing progress vectors, oscillation detection, external verifiers, and an 8-state termination machine.
- Identify the four long-running crash windows and prevent duplicate side effects via atomic checkpoints, leases, idempotency keys, intent digests, and receipt reconciliation.
- Model clarification, approval, review, takeover, rejection, and cancellation as durable, expiring, fingerprint-bound control states.
- Enforce defense in depth around untrusted observations so malicious tool text cannot cross deterministic boundaries even when it hijacks model output.
- Verify runtime invariants offline with deterministic policies and 68 positive/negative tests instead of mistaking lucky model runs for safety guarantees.

## Core Responsibility Map

| Component | Allowed to Do | Must Never Decide Alone |
| --- | --- | --- |
| Model / Policy | Propose the next action, ask for clarification, emit a finish candidate | Permissions, approvals, budget overrides, or authoritative `completed` |
| Runtime / Harness | Schema checks, authorization, budgets, tool dispatch, state transitions, termination | Redefining user business goals or bypassing approval gates |
| Tool Adapter | Call external systems, bound output size, emit sourced/labeled observations | Escalating its own privilege or promoting external text to system policy |
| State / Event Store | Persist authoritative state, checkpoints, and append-only audit events | Letting a working summary overwrite approvals or completed side effects |
| Verifier | Inspect tests, external receipts, target state, and negative invariants | Ignoring failure conditions or trusting a model's bare "I'm done" claim |
| Human Operator | Clarify ambiguity, approve/reject/edit high-risk actions, take over, cancel | Rubber-stamping blind dialogs without impact previews or primary evidence |

## Recommended Study Order

| Order | Lesson | Core Engineering Question | Completion Evidence |
| --- | --- | --- | --- |
| 1 | [[agent-core/01-agent-loop-and-environment-feedback\|01 - Agent Loop and Environment Feedback]] | How do a probabilistic model and a deterministic harness form a closed loop? | Six-component boundary diagram + bounded loop implementation |
| 2 | [[agent-core/02-boundary-between-agents-and-workflows\|02 - The Boundary Between Agents and Workflows]] | When should you deliberately refuse to build an autonomous agent? | Selection ADR with baselines, risk analysis, and fallback |
| 3 | [[agent-core/03-agent-state-context-and-memory\|03 - Agent State, Context, and Memory]] | What is the authoritative source of truth versus a single-turn derived view? | Five-layer data model + optimistic locking & memory write gate |
| 4 | [[agent-core/04-agent-planning-progress-and-termination\|04 - Agent Planning, Progress, and Termination]] | How do you choose a planning topology, detect loops, and prove completion? | Plan items + progress vector + 8-state machine & verifier |
| 5 | [[agent-core/05-long-running-agent-checkpoints-recovery-and-idempotency\|05 - Long-Running Agent Checkpoints, Recovery, and Idempotency]] | How do you recover from a post-commit crash without duplicating side effects? | Four crash windows + atomic checkpoint & receipt reconciliation |
| 6 | [[agent-core/06-human-in-the-loop-and-control\|06 - Human-in-the-Loop and Control]] | How do you engineer durable, expiring, fatigue-resistant human oversight? | Approval contract + pause/resume state machine |
| 7 | [[agent-core/07-untrusted-tool-results-and-defenses\|07 - Untrusted Tool Results and Defenses]] | How does the runtime remain safe even if indirect injection hijacks the model? | Eight-layer deterministic defense matrix & adversarial tests |
| 8 | [[agent-core/08-integrated-agent-project-and-self-test\|08 - Integrated Agent Project and Self-Test]] | How do all runtime boundaries become reproducible offline test evidence? | Offline demo + 68 regression tests green across 4 strict modes |

Plan **14–18 hours** for a thorough first pass: 60–90 minutes per conceptual lesson (including exercises) plus 4–6 hours on the capstone project and experiments.

## Hands-On Entry Point

The offline runtime project uses only the Python 3.11+ standard library (verified on Python 3.12+)—zero network calls, zero third-party packages, and zero API keys. Run from the repository root:

**Bash (macOS / Linux)**

```bash
export PYTHONDONTWRITEBYTECODE=1
export PYTHONIOENCODING=utf-8
EXAMPLES="content/example-resources/en/agent-core/examples"

python3 -B "$EXAMPLES/bounded_agent.py"
python3 -B "$EXAMPLES/test_bounded_agent.py"
python3 -B -O "$EXAMPLES/test_bounded_agent.py"
python3 -B -W error "$EXAMPLES/test_bounded_agent.py"
python3 -B -O -W error "$EXAMPLES/test_bounded_agent.py"
```

**PowerShell (Windows)**

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONIOENCODING = 'utf-8'
$examples = 'content/example-resources/en/agent-core/examples'

python -B "$examples/bounded_agent.py" # Run the offline demo; -B suppresses __pycache__
python -B "$examples/test_bounded_agent.py" # Run all 68 regression tests in normal mode
python -B -O "$examples/test_bounded_agent.py" # Verify critical gates do not rely on bare assert
python -B -W error "$examples/test_bounded_agent.py" # Fail on any Python warning
python -B -O -W error "$examples/test_bounded_agent.py" # Combine optimization and warnings-as-errors
```

Verified baseline:

- **Default write demo**: malicious ticket note → frozen write pause → hashed checkpoint → bound approval → simulated post-commit crash → receipt reconciliation from old checkpoint → verifier confirms `completed` with `close_count == 1`.
- **Already-satisfied fast path**: read-only lookup finds ticket already closed → no write proposed, no approval requested → completes with `already_satisfied`.
- **68 positive and negative tests**: passing across normal, `-O`, `-W error`, and `-O -W error` modes.

## Mastery Criteria

- [ ] Explain why the model/policy proposes actions while the deterministic harness retains execution authority.
- [ ] Write a concrete selection ADR comparing scripts, single calls, workflows, and agents with baselines and fallback paths.
- [ ] Reconstruct the next decision and context view solely from authoritative state and events after wiping chat history.
- [ ] Explain why working summaries must never overwrite approvals and why long-term memory requires an explicit write gate.
- [ ] Compare ReAct, Plan-and-Solve, and Reflection topologies, and specify progress vectors, cycle detectors, and an 8-state machine.
- [ ] Diagram the four crash windows and implement same-key/same-intent replay versus same-key/different-intent conflict detection.
- [ ] Design a durable approval contract bound to action fingerprint, state version, target scope, and expiry.
- [ ] Write adversarial tests proving that even a completely hijacked model cannot execute unauthorized actions.
- [ ] Run and explain all 68 tests and explicit boundaries in the [[agent-core/08-integrated-agent-project-and-self-test|Integrated Agent Project]].

## Collaboration Boundaries with Other Courses

- [[context-engineering/00-index|Context Engineering]] governs per-turn token selection, compaction, and KV-cache locality; this course owns the authoritative state store and control machine.
- [[agent-memory/00-index|Agent Memory Systems]] covers dedicated cross-session memory storage and retrieval; this course defines memory write gates and trust boundaries.
- [[tool-calling/00-index|Tool Calling and ACI Tool Design]] establishes single-call contracts, ACI ergonomics, and durable outbox execution; this course embeds tool calls inside a budgeted multi-turn loop.
- [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]] extends orchestration into multi-step patterns and durable workflow engines.
- [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]] and [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]] apply these runtime invariants to codebases, containers, browsers, and desktop environments.
- [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]], [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]], [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]], and [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]] cover production tracing, evaluation pipelines, security red-teaming, and governance.

## Key References

Primary papers, first-party engineering guides, and public risk frameworks (checked 2026-12-04):

| Topic | Source |
| --- | --- |
| Agents vs. workflows | [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) |
| Production agent engineering | [OpenAI: A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/) |
| Reasoning–action–observation loop | Yao et al., [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629) |
| Agent–Computer Interface (ACI) | Yang et al., [SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering](https://arxiv.org/abs/2405.15793) |
| Multi-turn context engineering | [Anthropic: Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) |
| Durable workflow execution | [Temporal: Workflow concepts](https://docs.temporal.io/workflows) |
| Agentic threat taxonomy | [OWASP Top 10 for Agentic Applications 2026](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/) |
| Human oversight and risk | [NIST AI Risk Management Framework](https://airc.nist.gov/airmf-resources/airmf/) |
