---
title: "Data Contracts and Data Structures"
tags:
  - AI-Agent-Engineer
  - data-contracts
  - data-structures
  - json-schema
  - pydantic
  - learning-path
difficulty: beginner
estimated_hours: 8-10
content_origin: original
content_status: validated
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: data-contracts-and-structures
ai_learning_domain: foundations
ai_learning_catalog_order: 300
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 140
ai_learning_track_agent_app_kind: recommended
ai_learning_track_rag_order: 140
ai_learning_track_rag_kind: core
ai_learning_track_agent_platform_order: 140
ai_learning_track_agent_platform_kind: recommended
lang: en
translation_key: 数据契约与数据结构/00-目录.md
translation_source_hash: e2c77b9f47c97bc9dc1266d252241dbebca902178f0d18318791c56ae27d28a3
translation_route: zh-CN/数据契约与数据结构/00-目录
translation_default_route: zh-CN/数据契约与数据结构/00-目录
---

# Data Contracts and Data Structures

> [!abstract] Core Mental Model
> - **LLM output is untrusted text until validated**: Structured outputs, tool-call arguments, scraped web documents, and user configs must cross three gates—parsing boundary, schema contract, and domain invariants—before touching any execution layer.
> - **Data formats are protocols**: JSON handles strict machine contracts, Pydantic enforces typed runtime boundaries, Markdown carries dense semi-structured context for models and humans, and bounded regular expressions extract patterns without exposing the runtime to ReDoS.
> - **Agent reliability rests on classic data structures**: Session lookups and idempotency keys rely on hash tables, Top-K retrieval and priority queues rely on heaps, cache hit rates depend on LRU/TTL eviction, and document hierarchies, code ASTs, and multi-step workflows are all trees and DAGs.

## Why Software Engineers Building Agents Need This Course First

When an engineer first wires up an LLM API, the first three days feel magical: write a prompt asking for JSON, pass the response to `json.loads()`, and the prototype works. On day four, canary traffic arrives and production starts breaking in mundane, painful ways:

1. The model wraps its JSON inside triple-backtick Markdown fences or appends a polite closing sentence, crashing the pipeline with `JSONDecodeError`.
2. A tool call passes `{"timeout": "30"}` or `{"amount": NaN}`. Python's standard library accepts `NaN` by default, silently poisoning downstream billing services and analytics charts.
3. Someone writes a nested-quantifier regex to strip `<think>...</think>` blocks or extract Markdown tables; a single malformed 8 KB completion pins a worker core at 100% CPU for 40 seconds.
4. A 15-step workflow scans dependency lists linearly on every tick, misses a subtle cycle, and produces non-deterministic execution orders when tasks share a priority.

None of these failures mean the model "isn't smart enough." Every single one stems from **missing boundary contracts** and **casual data-structure choices**. This course combines the data contracts and core data structures that production agent runtimes and RAG pipelines depend on daily—no competitive-programming trivia, only the engineering mechanics that prevent silent corruption and outages.

## Course Architecture Overview

```mermaid
flowchart TB
    subgraph Boundary["Layer 1: Untrusted Input & Data Contract Boundaries"]
        L1["01 Strict JSON Parsing & JSON Schema"]
        L2["02 Pydantic Runtime Boundary Validation"]
        L3["03 Markdown as LLM-Native I/O Protocol"]
        L4["04 Bounded Regex & ReDoS Defense"]
    end

    subgraph Structures["Layer 2: Core Agent Runtime Data Structures"]
        L5["05 Hash Tables, Heaps & Caches (State & Retrieval)"]
        L6["06 Trees, Graphs & DAGs (Docs, AST & Tasks)"]
    end

    subgraph Capstone["Layer 3: End-to-End Offline Lab"]
        L7["07 Capstone: Task Scheduler & JSON Contract Pipeline"]
    end

    L1 --> L2
    L2 --> L3
    L3 --> L4
    L4 --> L5
    L5 --> L6
    L1 --> L7
    L5 --> L7
    L6 --> L7
```

## Learning Objectives

By the end of this course, you will be able to:

- Enforce byte limits, nesting limits, duplicate-key rejection, and non-finite number blocking on untrusted JSON/JSONL streams, and separate syntax, JSON Schema Draft 2020-12, and domain invariant errors.
- Use Pydantic v2 strict mode, discriminated unions, and custom validators to turn untrusted payloads into immutable domain objects without letting silent type coercion slip into billing or authorization fields.
- Design Markdown protocols that save tokens while remaining deterministically chunkable across heading trees, fenced code blocks, and tables.
- Spot regex patterns prone to catastrophic backtracking and eliminate ReDoS risk using linear-time patterns, input caps, or real parsers.
- Choose time- and space-appropriate structures for agent session indices, idempotency stores, Top-K retrieval merging, priority scheduling, and LRU/TTL caches.
- Model document outlines, source-code ASTs, and multi-step workflows as trees and DAGs, and build deterministic topological schedulers with exact cycle detection.

## Recommended Learning Path

| Order | Lesson | Core Engineering Question | Est. Time |
| --- | --- | --- | --- |
| 1 | [[data-contracts-and-structures/01-strict-json-parsing-and-json-schema-contracts\|01 Strict JSON Parsing and JSON Schema Contracts]] | Why are `json.loads` defaults too permissive for untrusted outputs, and how do you layer contracts? | 70 min |
| 2 | [[data-contracts-and-structures/02-pydantic-and-runtime-boundary-validation\|02 Pydantic and Runtime Boundary Validation]] | How do you converge raw dicts into immutable typed models and sync them with JSON Schema? | 70 min |
| 3 | [[data-contracts-and-structures/03-markdown-as-llm-native-io-protocol\|03 Markdown as an LLM-Native I/O Protocol]] | When does Markdown beat JSON, and how do you design unbreakable headings and fenced blocks? | 60 min |
| 4 | [[data-contracts-and-structures/04-bounded-regex-and-redos-defense\|04 Bounded Regular Expressions and ReDoS Defense]] | How can one innocent regex freeze an entire async event loop, and how do you defend systematically? | 60 min |
| 5 | [[data-contracts-and-structures/05-hash-tables-heaps-and-caches-for-agent-state\|05 Hash Tables, Heaps, and Caches for Agent State]] | Which structures power idempotency maps, Top-K fusion, sliding windows, and LRU/TTL caches? | 75 min |
| 6 | [[data-contracts-and-structures/06-trees-graphs-and-dags-for-documents-ast-and-tasks\|06 Trees, Graphs, and DAGs for Documents, ASTs, and Tasks]] | How are heading trees, code ASTs, and workflow dependency graphs represented, traversed, and checked for cycles? | 75 min |
| 7 | [[data-contracts-and-structures/07-capstone-reliable-task-scheduler-and-json-contract-pipeline\|07 Capstone: Reliable Task Scheduler and JSON Contract Pipeline]] | Run, audit, and extend two offline engineering suites to establish a reusable validation foundation | 90 min |

## Offline Example Suites

This course ships with two fully offline Python suites and unit tests that we dissect and extend across Lessons 1, 5, 6, and 7:

| Suite | Key Files | What It Demonstrates |
| --- | --- | --- |
| JSON Contract Pipeline | [[data-contracts-and-structures/examples/json_contracts/strict_json.py\|strict_json.py]], [[data-contracts-and-structures/examples/json_contracts/validate_agent_config.py\|validate_agent_config.py]], [[data-contracts-and-structures/examples/json_contracts/validate_tool_calls.py\|validate_tool_calls.py]] | BOM-free UTF-8 strict decoding, byte/depth caps, Draft 2020-12 validation, redacted JSON Pointer errors, and atomic JSONL writes |
| Schemas & Fixtures | [[data-contracts-and-structures/examples/json_contracts/agent_config.schema.json\|agent_config.schema.json]], [[data-contracts-and-structures/examples/json_contracts/tool_call.schema.json\|tool_call.schema.json]], [[data-contracts-and-structures/examples/json_contracts/tool_calls.jsonl\|tool_calls.jsonl]] | Rejecting unknown keys (`additionalProperties: false`), mandatory approval for write tools, per-line error isolation |
| Dependency Task Scheduler | [[data-contracts-and-structures/examples/task_scheduler/task_scheduler.py\|task_scheduler.py]], [[data-contracts-and-structures/examples/task_scheduler/test_task_scheduler.py\|test_task_scheduler.py]] | Min-heap + Kahn topological sort, strict field/type guards, deterministic tie-breaking, and exact cycle blocking reports |

## Prerequisites and Downstream Links

- **Suggested background**: Basic Python fluency and shell navigation (study [[python-fundamentals/00-index|Python Foundations for Agent Engineering]] beforehand or in parallel).
- **Where this leads next**:
  - In [[data-and-document-engineering/00-index|Data Engineering and Document Parsing]], heading trees, streaming JSONL scanners, and bounded regex directly power ingestion pipelines.
  - In [[knowledge-base-and-retrieval/00-index|Knowledge Bases, Chunking, and Vector Retrieval]], heaps, hash deduplication, and tree chunking drive hybrid retrieval.
  - In [[tool-calling/00-index|Tool Calling and ACI Tool Design]] and [[mcp/00-index|Model Context Protocol (MCP 2026)]], JSON Schema contracts and Pydantic boundaries keep tool execution airtight.
  - In [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]] and [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]], DAG scheduling and AST traversal become daily tools.

## Mastery Checklist

- [ ] Name at least four interoperability or security hazards in Python's default `json.loads` behavior and implement concrete mitigations.
- [ ] Decide cleanly whether a validation rule belongs in JSON Schema, a Pydantic boundary model, or a domain policy service.
- [ ] Justify when an LLM boundary should emit Markdown versus strict JSON for a document-processing or tool-calling pipeline.
- [ ] Spot catastrophic backtracking patterns in regular expressions and rewrite them in linear time or with a parser.
- [ ] Analyze time complexity and production failure modes for hash maps, binary heaps, LRU caches, and adjacency-list DAGs.
- [ ] Run and extend both offline test suites with negative cases covering duplicate keys, excessive depth, unknown properties, self-dependencies, and dependency cycles.
