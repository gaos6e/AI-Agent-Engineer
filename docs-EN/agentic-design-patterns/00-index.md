---
title: "Agentic Design Patterns"
aliases:
  - Agentic Design Patterns Learning Path
tags:
  - agentic-design-patterns
  - ai-agent
  - design-patterns
  - learning-path
ai_learning_stage: 5. Single Agent and Tools
ai_learning_order: 34
ai_learning_schema: 2
ai_learning_id: agentic-design-patterns
ai_learning_domain: agent-runtime
ai_learning_catalog_order: 3400
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 700
ai_learning_track_agent_app_kind: optional
ai_learning_track_agent_platform_order: 700
ai_learning_track_agent_platform_kind: optional
content_tier: practice-reference
difficulty: intermediate
estimated_hours: 6-10
content_origin: original
content_status: validated
lang: en
translation_key: Agentic Design Patterns/00-目录.md
translation_source_hash: cc572f987256e13cdee55cb3e5e8c5ea484a5820d9f6898f6aecbc94aadd644e
translation_route: zh-CN/Agentic-Design-Patterns/00-目录
translation_default_route: zh-CN/Agentic-Design-Patterns/00-目录
---

# Agentic Design Patterns

This is an original, engineering-focused learning path. It does not reproduce any book, repository chapter, or attachment. Instead, it organizes architecture selection, state, authorization, recovery, and evaluation into seven verifiable lessons and one offline project.

> [!info] Content boundary
> External articles, papers, and specifications are used only for fact checking and further reading. This project writes and organizes the lessons independently, links to sources, and does not copy third-party bodies or attachments into the site.

> [!note] Scope alongside Agent Core
> [[agent-core/00-index|Agent Core]] teaches the state loop, context, planning, checkpoints, approval, and runtime control. This course asks how to combine those capabilities—and when not to add an Agent at all.

## What you will learn

- Choose the lowest-complexity solution among ordinary code, deterministic workflows, single Agents, and multi-Agent systems.
- Design routing, parallelism, joins, reflection, and planning with explicit stopping conditions.
- Separate the responsibilities of tools, memory, business state, and protocol capabilities.
- Keep high-risk actions behind authorization and human approval.
- Verify recovery with checkpoints, idempotent receipts, error classification, and environmental outcomes.
- Evaluate systems with task success, cost, latency, safety-violation, and human-takeover rates.

## Prerequisites

- Basic Python functions, JSON state, and HTTP requests are enough.
- [[agent-core/00-index|Agent Core]] and [[tool-calling-function-calling/00-index|Tool Calling and Function Calling]] are recommended.
- No Agent framework knowledge is required.

## Learning sequence

| Order | Lesson | What you can do afterward |
| --- | --- | --- |
| 1 | [[agentic-design-patterns/beginner-route/01-pattern-selection-and-minimal-architecture\|Pattern Selection and Minimal Architecture]] | Decide whether an Agent is needed and draw the smallest state boundary |
| 2 | [[agentic-design-patterns/beginner-route/02-routing-parallelism-and-joining\|Routing, Parallelism, and Joining]] | Compose common deterministic structures and handle partial failure and conflict |
| 3 | [[agentic-design-patterns/beginner-route/03-reflection-planning-and-stopping-conditions\|Reflection, Planning, and Stopping Conditions]] | Give dynamic iteration feedback, a budget, and an exit |
| 4 | [[agentic-design-patterns/beginner-route/04-tools-memory-and-state-boundaries\|Tools, Memory, and State Boundaries]] | Assign external actions, long-lived information, and business state correctly |
| 5 | [[agentic-design-patterns/beginner-route/05-human-approval-and-safety-boundaries\|Human Approval and Safety Boundaries]] | Keep irreversible actions behind explicit authorization |
| 6 | [[agentic-design-patterns/beginner-route/06-failure-recovery-evaluation-and-observability\|Failure Recovery, Evaluation, and Observability]] | Prove reliability with traces, receipts, and environmental outcomes |
| 7 | [[agentic-design-patterns/beginner-route/07-project-recoverable-task-workflow\|Project: Recoverable Task Workflow]] | Run and verify a key-free recoverable state machine |

## Boundary between patterns and protocols

| Problem | Start with | The application still owns |
| --- | --- | --- |
| In-process or owned-backend capability | [[tool-calling-function-calling/00-index\|Tool Calling]] | Principal, object-level authorization, approval, idempotency, and receipt |
| Standardized tool, resource, and context connection | [[mcp/00-index\|MCP]] | Mapping protocol capability to business policy and validating results |
| Collaboration between independent Agent applications | [[a2a/00-index\|A2A]] | Delegation scope, remote-task access, approval, and outcome acceptance |

Protocols provide interoperability; they do not grant business authority automatically. Multiple protocols can coexist, but they are worth adding only when a boundary genuinely crosses processes, products, or organizations.

## Hands-on project

The course project lives in `beginner-route/examples/`:

- `resilient_workflow.py`: a recoverable task workflow that uses only the Python standard library.
- `test_resilient_workflow.py`: verifies strict checkpoints, parallel joins without shared writes, approval binding, classified retry, idempotent receipts, and recovery after a post-commit crash.

## Mastery standard

- [ ] I can explain why a task should use ordinary code, a workflow, one Agent, or multiple Agents.
- [ ] I can write maximum steps, completion criteria, failure criteria, and human-takeover conditions.
- [ ] I can distinguish a retryable fault, a business rejection, and an exception requiring human handling.
- [ ] I can design an offline replay set with quality, cost, latency, and safety thresholds.
- [ ] I can prove that approval binds the current action and repeated recovery does not repeat a side effect.
- [ ] I can inspect both the trace and final environmental state rather than trusting an Agent's text claim alone.

## Further reading

- [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI: A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)
- [Anthropic: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- [LangGraph: Persistence](https://docs.langchain.com/oss/python/langgraph/persistence) and [Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
- [OWASP Top 10 for Agentic Applications](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/)
- [ReAct](https://arxiv.org/abs/2210.03629), [Reflexion](https://arxiv.org/abs/2303.11366), [Plan-and-Solve](https://arxiv.org/abs/2305.04091), and [Toolformer](https://arxiv.org/abs/2302.04761)
