---
title: "Agentic Design Patterns and Durable Workflows"
tags:
  - AI-Agent-Engineer
  - agentic-patterns
  - workflows
  - durable-execution
  - learning-path
difficulty: intermediate
estimated_hours: "10-14"
content_origin: original
content_status: validated
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: agentic-patterns-and-workflows
ai_learning_domain: agent-architecture
ai_learning_catalog_order: 3300
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 340
ai_learning_track_agent_app_kind: recommended
ai_learning_track_agent_platform_order: 340
ai_learning_track_agent_platform_kind: core
lang: en
translation_key: Agent设计模式与工作流/00-目录.md
translation_source_hash: 042a49d0487bf3382c57f2a194a8fd0594a2eef737e7a977365a0e88fcf35e14
translation_route: zh-CN/Agent设计模式与工作流/00-目录
translation_default_route: zh-CN/Agent设计模式与工作流/00-目录
---

# Agentic Design Patterns and Durable Workflows

> [!abstract] Core Mental Model
> - **Most production AI systems do not need an unconstrained autonomous agent**: combining deterministic control flow (workflows) with bounded model-reasoning nodes is almost always cheaper, faster, more reliable, and easier to debug than an open-ended ReAct loop.
> - **Separate the control plane from the semantic plane**: LLMs excel at unstructured judgment and synthesis, whereas retry budgets, stopping conditions, checkpoints, idempotency ledgers, and compensations must live in deterministic code.
> - **Failures are normal operating states, not edge cases**: process crashes, ambiguous network timeouts, duplicate webhooks, and multi-hour human approval pauses require durable execution and Saga compensation from day one.

## Why This Course Determines Whether Your System Ships

Teams building their first tool-using agent almost always hit the same wall. The prototype succeeds 8 out of 10 times on a developer laptop, then breaks immediately in staging: an open loop burns through the daily token budget trying to fix a permission error, a pod restarts 50 milliseconds after charging a card and double-charges on recovery, or a webhook burst saturates provider rate limits and leaves half the queue orphaned.

The root cause is rarely that the model is "not smart enough." It is treating architecture as a binary choice between a single prompt and an autonomous loop. This course bridges classic distributed-systems reliability (state machines, DAG scheduling, durable execution, idempotency keys, Saga compensations, and backpressure queues) with modern composable agentic patterns (Chaining, Routing, Parallelization, Orchestrator-Workers, Evaluator-Optimizer, Plan-and-Solve, and Reflexion).

## Course Architecture Overview

```mermaid
flowchart TD
    IN["External Triggers (API / Cron / Webhook / Queue)"] --> GATE["Ingress Governance (Schema / Dedup / Backpressure)"]
    GATE --> DECIDE{"Control-Flow Choice (Lesson 01)"}
    DECIDE -- "Known path, crisp rules" --> WF["Composable Workflow Patterns (Lesson 02)"]
    DECIDE -- "Open path, iterative verification" --> LOOP["Bounded Autonomous Loops (Lesson 03)"]
    WF --> DURABLE["Durable Execution and DAG Engine (Lesson 04)"]
    LOOP --> DURABLE
    DURABLE --> TX["Idempotency Ledger, Approvals, and Sagas (Lesson 05)"]
    TX --> OBS["Verifiable Terminal States and Capstone (Lesson 07)"]
    IN -. "Async scheduling and throttling (Lesson 06)" .-> GATE
```

## Where This Course Fits and Suggested Background

This course sits in the **Agent Runtime & Open Protocols** domain of the [[all-of-ai|Full Learning Roadmap]]. It has no course-level hard prerequisites, though familiarity with the following will help you move faster:

- [[tool-calling/00-index|Tool Calling and ACI Tool Design]]: tool schemas, validation, and structured error categories.
- [[agent-core/00-index|Agent Core Runtime]]: the single-agent observe-decide-act loop and authoritative state model.
- [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]]: timeouts, exponential backoff, and HTTP idempotency.

After completing this course, natural next steps include:

- [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]]: scaling orchestration across specialized agents and organizational boundaries.
- [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]: pairing iterative agent loops with compilers and test suites as deterministic verifiers.
- [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]: instrumenting long-running workflows with end-to-end spans and cost alerts.

## Syllabus and Learning Roadmap

| No. | Lesson | Core Engineering Problem Solved | Difficulty | Est. Time |
| ---: | --- | --- | --- | ---: |
| 01 | [[agentic-patterns-and-workflows/01-workflow-vs-agent-decision-framework\|From Single Calls to Autonomous Loops: Workflows vs. Agents]] | Use a 4-dimension decision matrix to avoid over-agentifying or brittle hardcoding | Intermediate | 30 min |
| 02 | [[agentic-patterns-and-workflows/02-five-composable-agentic-patterns\|Five Composable Agentic Patterns]] | Select and compose Chaining, Routing, Parallelization, Orchestrator-Workers, and Evaluator-Optimizer | Intermediate | 35 min |
| 03 | [[agentic-patterns-and-workflows/03-planning-reflection-and-stopping-conditions\|Planning, Reflection, and Stopping Conditions]] | Design updatable plans, grounded reflection loops, and layered anti-loop circuit breakers | Intermediate | 35 min |
| 04 | [[agentic-patterns-and-workflows/04-durable-execution-and-dag-orchestration\|Durable Execution and DAG Orchestration]] | Master deterministic replay, checkpointed state machines, and topological parallel execution | Advanced | 40 min |
| 05 | [[agentic-patterns-and-workflows/05-transactions-idempotency-and-saga-compensation\|Transactional Consistency, Idempotency, and Saga Compensation]] | Close the commit-before-checkpoint crash window and implement verifiable reverse rollbacks | Advanced | 40 min |
| 06 | [[agentic-patterns-and-workflows/06-event-driven-and-background-agent-triggers\|Event-Driven and Background Agent Triggers]] | Govern overlapping cron jobs, webhook replays, CloudEvents deduplication, and queue backpressure | Intermediate | 35 min |
| 07 | [[agentic-patterns-and-workflows/07-capstone-resilient-workflow-and-dag-engine\|Capstone: Recoverable Task Workflow and DAG Scheduling Engine]] | Run, dissect, and extend two offline standard-library engines backed by 131 unit tests | Advanced | 50 min |

## Offline Companion Reference Implementations

Lesson 07 walks through two zero-dependency Python standard-library engines that turn every concept in this course into executable, verifiable contracts:

| Module | File Link | Capabilities Demonstrated |
| --- | --- | --- |
| Recoverable Task Workflow | [resilient_workflow.py](examples/resilient_workflow/resilient_workflow.py) | Routing, read-only parallel fan-out/join, approval fingerprint binding, atomic checkpoints, and post-commit crash recovery |
| Recoverable Workflow Tests | [test_resilient_workflow.py](examples/resilient_workflow/test_resilient_workflow.py) | 57 positive and negative unit tests covering tamper detection, duplicate JSON key rejection, and recovery invariants |
| Offline DAG Engine | [workflow_engine.py](examples/workflow_engine/workflow_engine.py) | CloudEvents deduplication, DAG cycle detection, ready batches, approval TTL, `UNKNOWN_RESULT` replay, and reverse Saga compensation |
| Order Workflow Spec | [workflow.json](examples/workflow_engine/workflow.json) | Declarative 5-step order DAG contract with explicit retryable error allowlists and compensation mappings |
| DAG Engine Tests | [test_workflow_engine.py](examples/workflow_engine/test_workflow_engine.py) | 74 strict regression tests validating checkpoint envelopes, global attempt budgets, and partial compensation failures |

## What You Will Be Able to Ship

1. Evaluate any product requirement quantitatively and choose between a single LLM call, a deterministic workflow, a bounded autonomous loop, or a hybrid design.
2. Implement all five composable agentic patterns in clean Python without heavy framework lock-in, calculating latency and token amplification upfront.
3. Diagnose and prevent the four most expensive production workflow failures: runaway loops, duplicate side effects, stale approval replays, and checkpoint drift.
4. Architect background agent systems—using Temporal or an explicit state machine—with backpressure protection, idempotency ledgers, and reverse Saga compensations.
