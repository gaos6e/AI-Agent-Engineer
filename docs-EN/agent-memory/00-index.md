---
title: "Agent Memory Systems Learning Path"
tags:
  - ai-agent-engineer
  - agent-memory
  - learning-path
aliases:
  - Agent Memory Systems
  - Agent Memory Learning Roadmap
difficulty: advanced
estimated_hours: "10-14"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_stage: "2. Models, Prompting, Context & Memory"
ai_learning_order: 15
ai_learning_schema: 2
ai_learning_id: agent-memory
ai_learning_domain: llm-and-context
ai_learning_catalog_order: 1500
ai_learning_hard_prerequisites:
  - context-engineering
ai_learning_track_agent_app_order: 280
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 280
ai_learning_track_rag_kind: recommended
ai_learning_track_agent_platform_order: 280
ai_learning_track_agent_platform_kind: recommended
ai_learning_track_multimodal_realtime_order: 280
ai_learning_track_multimodal_realtime_kind: recommended
lang: en
translation_key: Agent记忆系统/00-目录.md
translation_source_hash: a448dd55a756e79b167d6c3d876d2e5660ea7e1e6b07ea8b66ecee9362deaeed
translation_route: zh-CN/Agent记忆系统/00-目录
translation_default_route: zh-CN/Agent记忆系统/00-目录
---

# Agent Memory Systems

> [!abstract] Core Mental Model
> - **The context window is RAM; memory is tiered persistent storage**: Even a million-token context window resets when a session terminates, and stuffing raw transcripts triggers context rot and runaway inference bills.
> - **Memory is not "dump chat logs into a vector DB"**: Production agent memory separates working, episodic, semantic, and procedural layers, governed by a strict lifecycle of write gates, multi-modal indexing, consolidation, and security controls.
> - **Auditability and forgettability are first-class requirements**: Any memory store that cannot trace provenance, resolve temporal contradictions, isolate tenants, or cleanly delete and roll back derived records decays into a hallucination-amplifying landfill within weeks.

> Sources verified: 2026-12-04. Memory frameworks (Letta/MemGPT, Mem0, Zep/Graphiti) and long-context model pricing evolve rapidly; this course focuses on architectural invariants, data models, concurrency controls, and security boundaries that outlast framework churn.

## Why This Course Exists

When engineers add "long-term memory" to an agent for the first time, the default prototype chunks chat turns, embeds them into a vector database, and stuffs the top-5 matches back into the system prompt on every turn. That demo looks magical on day one and routinely collapses in production within two weeks against four walls:

1. **Contradiction avalanche**: Last week the user said "we run PostgreSQL 15"; today they said "we finished migrating to PostgreSQL 17." Vector similarity retrieves both facts with nearly identical scores, and the agent argues with itself.
2. **Noise and memory poisoning (OWASP ASI06)**: A single untrusted tool output containing prompt injection—or one transient model hallucination—gets persisted into long-term memory and silently corrupts hundreds of future sessions.
3. **Amnesia vs. runaway token spend**: Replaying 200 turns destroys latency and budget, while naive sliding-window truncation drops binding user constraints.
4. **Compliance and deletion black holes**: When an enterprise customer exercises the right to erasure for a user or project, the system has no lineage graph showing which summaries, embeddings, or knowledge-graph edges were derived from the deleted records.

This course approaches agent memory from a systems-engineering and database-internals standpoint, teaching you how to design a **tiered, bi-temporal, auditable, and rollback-safe** memory subsystem.

## Course Architecture Overview

```mermaid
flowchart LR
    Input["User Input & Tool Observations"] --> WritePipe["Write & Extraction Pipeline (02)"]
    WritePipe --> WM["Working Memory (Context Window)"]
    WritePipe --> Store
    subgraph Store["Multi-Modal Storage & Indexing (03)"]
        File["File / Markdown Memory"]
        Rel["Relational Tables & Event Ledger"]
        Vec["Vector Semantic Index"]
        TKG["Bi-Temporal Knowledge Graph"]
    end
    Store --> Consolidate["Consolidation, Decay & Conflict Resolution (04)"]
    Consolidate --> Store
    Store --> Recall["Multi-Path Recall & Budget Assembly"]
    Recall --> WM
    Gov["Security Isolation, Anti-Poisoning & Rollback (06)"] -.-> WritePipe
    Gov -.-> Store
    Gov -.-> Recall
    Arch["Architecture Teardown: Letta / Mem0 / Hello-Agents (05)"] -.-> Store
    Capstone["Capstone: Dual-Mode Tiered Memory Engine (07)"] --> Store
```

## Course Roadmap

| # | Lesson | Core Engineering Focus | Est. Time | Difficulty |
| --- | --- | --- | --- | --- |
| 01 | [[agent-memory/01-why-context-windows-are-not-memory\|Why Context Windows Are Not Memory]] | Physical & economic limits of long context; working, episodic, semantic, and procedural memory taxonomy | 30 min | Intermediate |
| 02 | [[agent-memory/02-memory-write-and-extraction-pipeline\|Memory Write and Extraction Pipelines]] | Explicit vs. implicit triggers, write gates, structured fact extraction, and idempotent deduplication | 35 min | Advanced |
| 03 | [[agent-memory/03-memory-storage-and-indexing-architecture\|Memory Storage and Indexing Architectures]] | File memory, vector stores, relational ledgers, and bi-temporal knowledge graphs (Graphiti/Zep) | 40 min | Advanced |
| 04 | [[agent-memory/04-memory-consolidation-decay-and-conflict-resolution\|Memory Consolidation, Decay, and Conflict Resolution]] | Compaction, reflection, decay curves, conflict arbitration, and offline dreaming pipelines | 35 min | Advanced |
| 05 | [[agent-memory/05-production-memory-systems-compared\|Production Memory Architectures Compared]] | Deep architectural comparison of MemGPT/Letta, Mem0, and Hello-Agents memory subsystems | 35 min | Advanced |
| 06 | [[agent-memory/06-memory-security-and-governance\|Memory Security and Governance]] | Memory poisoning (OWASP ASI06), cross-tenant isolation, GDPR erasure, and event-sourced rollback | 40 min | Advanced |
| 07 | [[agent-memory/07-project-auditable-tiered-agent-memory-engine\|Capstone: Dual-Mode Tiered Agent Memory Engine]] | Interface contracts, SQLite ledger + semantic index implementation, and offline verification tests | 50 min | Advanced |

## Prerequisites and Curriculum Placement

- **Hard prerequisite**: Complete [[context-engineering/00-index|Context Engineering]] first so you are fluent with token budgets, KV-cache prefix stability, context partitioning, and compaction.
- **How this course connects**:
  - **Upstream**: [[prompt-engineering/00-index|Prompt Engineering]] and [[context-engineering/00-index|Context Engineering]] govern a single model call; this course governs state evolution across turns and sessions.
  - **Lateral**: [[knowledge-base-and-retrieval/00-index|Knowledge Bases, Chunking, and Vector Retrieval]] and [[rag/00-index|RAG]] handle shared organizational corpora, whereas agent memory handles dynamic per-user, per-session, and experiential read/write state.
  - **Downstream**: [[agent-core/00-index|Agent Core]] wires the memory engine into the execution loop; [[agent-skills/00-index|Agent Skills]] packages distilled procedural knowledge; [[ai-safety/00-index|AI Safety]] and [[privacy-and-governance/00-index|Privacy Engineering and AI Governance]] extend defense-in-depth and compliance controls.

## Mastery Criteria

After completing this course, you should be able to:

1. Partition a real agent's memory requirements across working, episodic, semantic, and procedural tiers instead of dumping everything into one vector collection.
2. Build an asynchronous write and extraction pipeline with provenance tracking, trust gating, and deduplication so small talk, guesses, and injected strings never enter long-term storage.
3. Design a bi-temporal (`event_time` vs. `ingestion_time`) schema that resolves superseded facts cleanly while still supporting point-in-time historical queries.
4. Combine file-backed memory, relational stores (SQLite/PostgreSQL), vector indexes, and temporal knowledge graphs based on workload constraints rather than hype.
5. Defend against OWASP ASI06 (Memory and Context Poisoning) with trust tiers, tenant isolation, cascading deletion, and auditable snapshot rollback.
6. Implement and verify a dual-mode tiered memory engine backed by deterministic unit tests measuring recall accuracy, contradiction resolution, and erasure completeness.
