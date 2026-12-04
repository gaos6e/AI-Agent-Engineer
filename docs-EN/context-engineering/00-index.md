---
title: "Context Engineering"
tags:
  - ai-agent-engineer
  - context-engineering
  - learning-path
aliases:
  - Context Engineering Index
  - Context Engineering Learning Roadmap
difficulty: intermediate
estimated_hours: "10-14"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: context-engineering
ai_learning_domain: llm-and-context
ai_learning_catalog_order: 1300
ai_learning_hard_prerequisites:
  - prompt-engineering
ai_learning_track_agent_app_order: 240
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 240
ai_learning_track_rag_kind: core
ai_learning_track_agent_platform_order: 240
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 240
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: 上下文工程/00-目录.md
translation_source_hash: 908b684a634d5b095ebafc695cbbe8274d7729d252befa91fdfaa289ff5df986
translation_route: zh-CN/上下文工程/00-目录
translation_default_route: zh-CN/上下文工程/00-目录
---

# Context Engineering

> [!abstract] Course Positioning
> - **One-sentence definition**: Context Engineering is not "writing longer prompts"; it is the systems discipline of running a dynamic **GSSC pipeline (Gather → Select → Structure → Compress)** and lifecycle isolation before every LLM inference step.
> - **Why it separates demos from production**: By late 2026, frontier and reasoning models are already highly capable. Most production agent failures stem not from insufficient model intelligence, but from **missing task state, stale noise flooding the window, broken KV-cache prefix stability, or untrusted data crossing trust boundaries**.
> - **Boundary with Agent Memory**: This course focuses on single-step to single-task **working memory management (Working Context & Task State)**. Cross-session episodic, semantic, and procedural memory consolidation and forgetting are covered in the follow-on course [[agent-memory/00-index|Agent Memory Systems]].

> Sources checked on 2026-12-04. Provider context-window ceilings, reasoning-token accounting, prompt-caching pricing, and compaction APIs evolve with model snapshots. Always verify live constraints against official provider documentation, token-counting endpoints, and response `usage` fields.

## Course Architecture Map

```mermaid
flowchart LR
    G["1. Gather (Rules / RAG / JIT Tools / Memory)"] --> S["2. Select (ACL / Trust / Freshness / Dedupe / Budget)"]
    S --> T["3. Structure (KV-Cache Stable Prefix + Dynamic Suffix)"]
    T --> C["4. Compress (Tool Offloading / Masking / Summary / Compaction)"]
    C --> M["LLM Next-Step Decision & Tool Execution"]
    M -. "Write Task State / Subagent Isolation / Long-Term Memory" .-> G
```

## Where This Course Fits

This course follows [[prompt-engineering/00-index|Prompt Engineering]] and [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]], and feeds directly into [[llm-api-integration/00-index|LLM API Integration]], [[agent-memory/00-index|Agent Memory Systems]], [[rag/00-index|RAG]], and [[agent-core/00-index|Agent Core Runtime]]. It is a **core requirement** across all four career tracks (Agent Application & Coding, RAG & Knowledge, Agent Platform & Safety, and Multimodal Real-Time Agents).

## Core Learning Objectives

By completing this course, you will be able to:

1. **Manage context as an engineered subsystem**: Unify the per-turn **GSSC pipeline** (Gather → Select → Structure → Compress, popularized by the open-source `hello-agents` curriculum) with the multi-turn **Write / Select / Compress / Isolate** lifecycle primitives.
2. **Budget token capacity and effective context accurately**: Distinguish advertised window ceilings, effective context knees, and team working budgets while accounting for tool schemas, multimodal tiles, reasoning-token reserves, and safety headroom.
3. **Enforce gate-before-rank evidence selection**: Separate trusted control-plane metadata (ACL permissions, trust tiers, effective dates, safe deduplication keys) from untrusted payload text, and balance pre-loaded RAG against Just-in-Time (JIT) loading.
4. **Design KV-cache-friendly context layouts**: Apply exact prefix-matching physics to keep cache hit rates high—eliminating volatile timestamps, random IDs, and mid-session tool reshuffling—while maintaining crisp instruction-vs-data boundaries.
5. **Govern multi-turn state, context offloading, and subagent isolation**: Replace unbounded chat replay with optimistic-locked structured task state, offload bulky tool dumps to external pointers, and isolate noisy exploration inside clean-slate subagents.
6. **Stress-test long-context degradation empirically**: Replace single-needle (NIAH) illusions with a multi-variable regression matrix covering position, distractors, multi-hop recall, conflicts, and prompt injection, and validate a deterministic Context Pack builder with 18 passing offline tests.

## Prerequisites

- Familiarity with goal-first specification, structured output contracts, and injection boundaries from [[prompt-engineering/00-index|Prompt Engineering]].
- Comfort reading and writing modern Python 3.12+ and JSON Schema (see [[python-fundamentals/00-index|Python Foundations]] and [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]]).
- Exposure to effective context and reasoning-token budgets from [[modern-llms-and-reasoning/00-index|Modern LLMs and Reasoning Models]] is helpful.

## Recommended Study Order

| Lesson | Unit | Core Focus | Est. Time |
| --- | --- | --- | --- |
| 01 | [[context-engineering/01-context-engineering-in-one-guide\|Context Engineering: One Guide Is Enough]] | Panoramic mental model: three context modalities, GSSC pipeline, Write/Select/Compress/Isolate, and four pathologies | 35 min |
| 02 | [[context-engineering/02-tokens-context-windows-and-budgets\|Tokens, Context Windows, and Budgets]] | Advertised vs. effective context, hidden reasoning/schema taxes, fail-closed budgeting, and `usage` calibration | 25 min |
| 03 | [[context-engineering/03-selection-relevance-and-provenance\|Selection, Relevance, and Provenance]] | Gather & Select: control-plane gates, JIT loading, conflict preservation, and programmatic citation checks | 30 min |
| 04 | [[context-engineering/04-organization-order-and-trust-boundaries\|Organization, Order, and Trust Boundaries]] | Structure: six-zone canonical layout, KV-cache prefix stability physics, and trust boundaries | 30 min |
| 05 | [[context-engineering/05-conversation-history-state-and-memory\|Conversation History, State, and Memory]] | Raw transcripts vs. state machines vs. long-term memory, optimistic locking, and subagent handoff contracts | 30 min |
| 06 | [[context-engineering/06-trimming-summarization-compression-and-caching\|Trimming, Summarization, Compression, and Caching]] | Compress: tool-output offloading, observation masking, summary invariants, compaction, and multi-provider caching | 30 min |
| 07 | [[context-engineering/07-long-context-failure-modes-and-evaluation\|Long-Context Failure Modes and Evaluation]] | Context rot, multi-variable stress matrices, and empirical single-window vs. decomposition benchmarks | 30 min |
| 08 | [[context-engineering/08-context-pack-project-and-self-test\|Context Pack Project and Self-Test]] | Hands-on lab: five-gate deterministic selector, 18 offline unit tests (including `-O` mode), and comprehensive self-check | 45 min |

## Hands-On Project Entry

Complete the [[context-engineering/08-context-pack-project-and-self-test|Context Pack Project and Self-Test]]. All code lives under `content/example-resources/en/context-engineering/examples/`:

- [[context-engineering/examples/context_budget.py|context_budget.py]]: Strict JSON parser, five deterministic gates (permissions, trust, effective dates, boundary-safe deduplication, fail-closed required budgeting + greedy optional packing), and CLI.
- [[context-engineering/examples/chunks.json|chunks.json]]: Versioned 11-chunk fixture demonstrating all 6 exclusion reasons.
- [[context-engineering/examples/context-pack.schema.json|context-pack.schema.json]]: JSON Schema 2020-12 contract for serialized context packs.
- [[context-engineering/examples/test_context_budget.py|test_context_budget.py]]: 18 offline unit tests validating order-independence, fail-closed gates, deduplication security boundaries, schema fidelity, and CLI exit codes.

## Relationships to Other Courses

| Related Course | Architectural Boundary |
| --- | --- |
| [[prompt-engineering/00-index\|Prompt Engineering]] | Defines stable task goals, rubrics, and output contracts; this course anchors them in the cacheable prefix and assembles dynamic evidence and state around them |
| [[modern-llms-and-reasoning/00-index\|Modern LLMs & Reasoning Models]] | Supplies model-specific effective-context curves and thinking-token economics that inform our working budgets and compaction thresholds |
| [[llm-api-integration/00-index\|LLM API Integration]] | Maps partitioned context packs onto OpenAI, Anthropic, and Gemini wire payloads and collects real `usage` and cache metrics |
| [[agent-memory/00-index\|Agent Memory Systems]] | Governs cross-session episodic, semantic, and procedural memory extraction and decay; this course gates recalled memories before they enter working context |
| [[knowledge-base-and-retrieval/00-index\|Knowledge Bases & Retrieval]] & [[rag/00-index\|RAG]] | Handles offline chunking, hybrid search, and reranking; this course consumes retrieved chunks alongside state and tool results under unified governance |
| [[agent-core/00-index\|Agent Core Runtime]] & [[coding-agents-and-harness/00-index\|Coding Agents & Harness Engineering]] | Executes multi-step tool loops that trigger context offloading, observation masking, subagent isolation, and state transitions |
| [[ai-safety/00-index\|AI Safety]] & [[privacy-and-governance/00-index\|Privacy & Governance]] | Defines PII minimization and defense-in-depth against indirect prompt injection, deciding what must never reach the model window |

## Key References

- [Anthropic Engineering: Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) (checked 2026-12-04)
- [Datawhale `hello-agents`: Context Engineering and the GSSC Pipeline](https://github.com/datawhalechina/hello-agents) (checked 2026-12-04)
- [OpenAI API Docs: Conversation state](https://developers.openai.com/api/docs/guides/conversation-state), [Compaction](https://developers.openai.com/api/docs/guides/compaction), and [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) (checked 2026-12-04)
- [Anthropic Docs: Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows), [Context editing](https://platform.claude.com/docs/en/build-with-claude/context-editing), and [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) (checked 2026-12-04)
- [Google Gemini API Docs: Long context](https://ai.google.dev/gemini-api/docs/long-context) and [Context caching](https://ai.google.dev/gemini-api/docs/caching) (checked 2026-12-04)
- Nelson F. Liu et al., [Lost in the Middle: How Language Models Use Long Contexts](https://arxiv.org/abs/2307.03172) (TACL 2024)
