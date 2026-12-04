---
title: "Production Memory Architectures Compared: MemGPT/Letta, Mem0, and Hello-Agents"
tags:
  - ai-agent-engineer
  - agent-memory
  - letta
  - memgpt
  - mem0
  - hello-agents
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Agent记忆系统/05-主流记忆系统架构剖析.md
translation_source_hash: a241b4725b3a0bcad5d6cb5d09dab4ef7c0bc04953a2652d113106ab520dfb8e
translation_route: zh-CN/Agent记忆系统/05-主流记忆系统架构剖析
translation_default_route: zh-CN/Agent记忆系统/05-主流记忆系统架构剖析
---

# Production Memory Architectures Compared: MemGPT/Letta, Mem0, and Hello-Agents

> [!abstract] Core Mental Model
> - **There is no single "best" memory framework—only different answers to who owns the control loop**: MemGPT/Letta hands paging controls directly to the agent (OS virtual memory paradigm); Mem0 externalizes memory as an extract-and-reconcile middleware service; Zep/Graphiti specializes in bi-temporal knowledge graphs; and transparent layered kernels like Hello-Agents give full white-box control over every tier.
> - **Selection comes down to three hard constraints**: Do you want the main agent to self-edit its own core memory blocks? Do you need a drop-in external service shared across heterogeneous agent stacks? And can you budget for background extraction LLM calls and graph operations?
> - **Never let a third-party memory SDK become your sole source of truth**: Always wrap memory behind a clean `MemoryPort` interface and keep an application-owned event ledger so you can audit, benchmark, and migrate without lock-in.

> Sources verified: 2026-12-04. Open-source memory frameworks evolve rapidly; this lesson focuses on enduring architectural tradeoffs and control-flow boundaries rather than transient SDK method signatures.

## 1. The Problem & Intuition: Why Do Major Memory Systems Look So Different?

Engineers surveying open-source agent memory often notice something jarring: **MemGPT/Letta** wants to own your entire stateful agent runtime, **Mem0** exposes a simple `add()`/`search()` middleware API, and layered educational/custom kernels like **Hello-Agents** wire Working, Episodic, Semantic, and Perceptual stores directly as modular Python classes.

The split comes down to one foundational architectural question: **Who decides when and what to read or write—does the LLM actively page its own memory via tools (Agent-in-the-Loop), or does an external pipeline silently extract, reconcile, and inject memory behind the scenes (Pipeline-as-a-Service)?**

```mermaid
flowchart TB
    subgraph L["Path A: MemGPT / Letta (OS Virtual Memory)"]
        direction LR
        LAgent["Stateful Agent Runtime"] <--> LCore["Core Memory Blocks\n(In-Prompt / Self-Edited)"]
        LAgent -- "Explicit archival_insert / search" --> LArch["Recall & Archival Stores\n(External Disk / Vector + Text)"]
    end

    subgraph M["Path B: Mem0 (External Memory Middleware)"]
        direction LR
        MApp["Any External Agent / LLM"] -- "add(messages, user_id)" --> MPipe["Async Extract & Reconcile\n(ADD/UPDATE/DELETE/NOOP)"]
        MPipe --> MStore["Vector + Optional Graph Store"]
        MApp -- "search(query, filters)" --> MStore
    end

    subgraph H["Path C: Hello-Agents / Transparent Layered Kernel"]
        direction LR
        HApp["Custom Production Agent"] <--> HRouter["Unified MemoryManager Facade"]
        HRouter --> HWork["Working (Bounded Window + TTL)"]
        HRouter --> HEp["Episodic (Event Log + Index)"]
        HRouter --> HSem["Semantic (Structured Facts / KG)"]
    end
```

## 2. Deep Architectural Teardown

### 1. MemGPT / Letta: Treating the LLM Like an Operating System

**Philosophy**: Born from the UC Berkeley paper *MemGPT: Towards LLMs as Operating Systems* and evolved into **Letta**, this paradigm rejects passive external injection and grants the agent direct OS-style paging tools.

**Three-tier store**:
1. **Core Memory (RAM-pinned blocks)**: Bounded, named prompt blocks (such as `persona` and `human`) compiled straight into the system prompt. The agent edits its own beliefs in place using tools like `core_memory_replace` and `core_memory_append`.
2. **Recall Memory**: Full conversational transcript history searchable by keyword or date range (`conversation_search`).
3. **Archival Memory (Disk)**: Unbounded vector-indexed archive read and written explicitly via `archival_memory_insert` and `archival_memory_search`.

**Modern evolution (Sleep-time Agents)**: To avoid burning user-facing latency and main-loop attention on memory housekeeping, Letta introduced background **Sleep-time Agents** that share the same core memory blocks and consolidate context asynchronously between turns.

**Real-world strengths & friction**:
- **Strengths**: Exceptional persona continuity and self-directed memory curation; core blocks sit cleanly in the prompt prefix and are trivial for humans to inspect.
- **Friction**:
  1. **Model-capability sensitivity**: Smaller or cheaper models frequently forget to query archival memory or accidentally clobber important facts when editing core blocks.
  2. **Runtime coupling**: Adopting Letta means adopting a stateful agent server, which can clash with teams that already operate custom harnesses (see [[agent-core/00-index|Agent Core]]).
  3. **Multi-hop tool latency**: Searching archival memory, updating core blocks, and then answering adds extra LLM round-trips to user-facing turns.

### 2. Mem0: Drop-In Extract-and-Reconcile Middleware

**Philosophy**: Built for teams that already own their agent loop and want plug-and-play long-term memory scoped by `user_id`, `agent_id`, and `run_id`.

**Core mechanics**:
1. **Two-stage write pipeline**: Calling `add(messages, user_id=...)` triggers an extractor LLM to distill candidate facts, queries the top-S existing vector matches, and runs an arbiter LLM to emit `ADD`, `UPDATE`, `DELETE`, or `NONE` (as detailed in [[agent-memory/02-memory-write-and-extraction-pipeline|Lesson 02]]).
2. **Storage modes**: Base Mem0 stores concise vector-indexed facts for low latency and low token overhead; **Mem0g** pairs a graph database to capture entity-relation triples for multi-hop reasoning.
3. **Multi-scope isolation**: Composes `user_id` (cross-session preferences), `agent_id` (agent-wide knowledge), and `run_id` (single-session state).

**Real-world strengths & friction**:
- **Strengths**: Fast integration into any SDK (OpenAI, Anthropic, Gemini, or custom runtimes); dramatic token savings and strong recall efficiency compared to raw transcript stuffing on long-conversation benchmarks like LOCOMO.
- **Friction**:
  1. **Hidden write-path LLM spend**: Every unfiltered `add()` triggers multiple background LLM calls—high-volume apps can burn more tokens on extraction than on chat unless fronted by deterministic preflight gates.
  2. **Limited native bi-temporal auditing**: In-place fact updates do not natively preserve four-timestamp transaction-time history unless you wrap an external event ledger around it.
  3. **Prompt opacity**: Out-of-the-box extraction prompts target generic consumer chat; vertical domains (finance, healthcare, codebases) require customizing extraction schemas and prompts heavily.

### 3. Hello-Agents Memory Subsystem (and White-Box Layered Kernels)

**Philosophy**: Exemplified by Datawhale's open-source **Hello-Agents** curriculum and engineering subsystem, this approach avoids black-box magic by mapping cognitive tiers directly to clean, inspectable Python modules.

**Core design traits**:
1. **Unified `MemoryManager` facade + explicit tier classes**: Separates `WorkingMemory` (bounded capacity + TTL), `EpisodicMemory` (SQLite/document records + vector recall), `SemanticMemory` (structured entities/KG), and `PerceptualMemory` (multimodal artifacts), letting developers toggle each layer independently.
2. **Transparent scoring and consolidation**: Decay curves, salience weights, `forget()`, and `consolidate()` (promoting high-value short-term items to long-term storage) live in plain, unit-testable code.
3. **Clean storage layering**: Pairs SQLite for structured metadata with Qdrant for vectors and optional Neo4j for graphs—an ideal reference blueprint for teams building an owned internal memory kernel.

**Real-world strengths & friction**:
- **Strengths**: 100% transparent, debuggable, and unit-testable; zero vendor lock-in; straightforward to wire enterprise tenant ACLs, approval workflows, and compliance tombstones.
- **Friction**:
  1. **Production hardening is on you**: Turning a clean single-node kernel into a distributed multi-tenant service requires adding Outbox projectors, CAS concurrency controls, connection pooling, and PostgreSQL RLS yourself.
  2. **Ongoing maintenance ownership**: Your team maintains extractor prompts and benchmarks over time.

## 3. Head-to-Head Architecture Decision Matrix

(Including Zep/Graphiti from [[agent-memory/03-memory-storage-and-indexing-architecture|Lesson 03]] for a complete comparison.)

| Dimension | MemGPT / Letta | Mem0 (incl. Mem0g) | Zep / Graphiti | Hello-Agents / Custom Dual-Mode Kernel |
| --- | --- | --- | --- | --- |
| **Core paradigm** | OS virtual memory (agent-controlled paging + sleep-time) | External extract-and-reconcile middleware | Bi-temporal knowledge graph engine | Transparent layered classes + owned ledger |
| **Who drives writes?** | Main agent via explicit tools (+ sleep-time agent) | Automated background extract/arbiter pipeline | Real-time episode entity-edge extraction | Explicit policy gates + pluggable extractors |
| **Time travel & audit replay** | Weak (core blocks overwritten; logs searched separately) | Moderate (updates facts; lacks native bi-temporal slices) | **Strongest (native 4-timestamp bi-temporal edges)** | Strong (full control over SQLite/PG bi-temporal tables) |
| **Coupling to agent runtime** | High (owns stateful agent server) | Low (REST/SDK drop-in) | Low-moderate (standalone memory service/lib) | Minimal (embedded or internal microservice) |
| **Governance & compliance** | Moderate (core blocks clear; archival needs extra governance) | Moderate (default prompts opaque; wrap for strict audit) | High (edges link directly to source episodes) | **Highest (every SQL row, ACL, and rollback owned)** |
| **Best fit** | Stateful companions, deep long-lived personal assistants | Fast personalization add-on to existing apps | Enterprise CRM, support, complex evolving relationships | Regulated or latency/cost-sensitive production teams |

## 4. Code Practice: Decoupling Memory via a Port-and-Adapter Boundary

Never scatter Letta, Mem0, or Graphiti SDK calls throughout your agent loop. Isolate memory behind a strict `MemoryPort` protocol with a fail-closed scope guard and graceful availability fallback:

```python
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol


@dataclass(frozen=True)
class MemoryQuery:
    tenant_id: str
    user_id: str
    agent_id: str
    query_text: str
    top_k: int = 5
    as_of: datetime | None = None
    include_tiers: tuple[str, ...] = ("semantic", "episodic")


@dataclass(frozen=True)
class RecalledMemory:
    memory_id: str
    tier: str
    content: str
    score: float
    trust_level: str
    provenance_id: str
    event_time: datetime


@dataclass(frozen=True)
class WriteReceipt:
    status: str                  # "committed" | "noop" | "blocked" | "degraded"
    affected_ids: tuple[str, ...]
    audit_reason: str


class MemoryPort(Protocol):
    """Stable domain interface decoupling business agents from any concrete backend."""

    def recall(self, query: MemoryQuery) -> list[RecalledMemory]: ...

    def ingest_turn(
        self,
        *,
        tenant_id: str,
        user_id: str,
        agent_id: str,
        event_id: str,
        text: str,
        trust_level: str,
        occurred_at: datetime,
    ) -> WriteReceipt: ...

    def erase_subject(self, *, tenant_id: str, user_id: str, reason: str) -> int: ...


class ResilientMemoryFacade:
    """Wraps any memory backend with fail-closed scope validation and timeout fallback."""

    def __init__(self, backend: MemoryPort) -> None:
        self._backend = backend

    def safe_recall(self, query: MemoryQuery) -> list[RecalledMemory]:
        if not query.tenant_id.strip() or not query.user_id.strip():
            raise ValueError("fail-closed: tenant_id and user_id are mandatory")
        try:
            items = self._backend.recall(query)
        except Exception:
            # Memory recall outages should not crash live chat; emit metrics and degrade cleanly
            return []
        return sorted(items, key=lambda x: (-x.score, x.memory_id))[: query.top_k]
```

## 5. Selection Checklist and Common Traps

1. **Never pick a framework from leaderboard headlines alone**: Public comparisons on LOCOMO or LongMemEval frequently vary underlying LLMs, Top-K budgets, and prompts. **Always benchmark candidates on 50 real multi-session traces from your own domain**—explicitly including fact reversals, transient travel states, cross-month follow-ups, and prompt-injection decoys.
2. **Model your write-path bill up front**: At 500,000 turns per day, two unthrottled background LLM calls per turn can outspend your main chat model. Multiply expected daily turns by extraction cost and enforce preflight gating plus checkpoint batching.
3. **Verify export and deletion before signing a SaaS contract**: Confirm you can export every record per `user_id` in plain text, trigger verifiable cascading erasure, and replay historical snapshots.

## 6. Self-Check

1. **What is the fundamental control-flow difference between MemGPT/Letta's self-edited Core Memory and Mem0's background extraction pipeline, and what failure mode characterizes each?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Control flow**: MemGPT/Letta is **Agent-in-the-Loop**—the main model explicitly calls memory tools to page archival records and edit in-prompt Core Memory blocks. Mem0 is **Pipeline-as-a-Service**—the main agent stays unaware while an asynchronous external extract/reconcile pipeline mutates storage.
- **Characteristic failure modes**: MemGPT/Letta suffers when models forget to search archival memory, accidentally overwrite vital core facts, or add latency via chained tool calls. Mem0 suffers from hidden write-path LLM spend, mis-extracted facts invisible to the main loop, and lack of native bi-temporal history unless wrapped in an external ledger.

</details>

2. **You are architecting memory for a B2B healthcare/finance enterprise agent with three hard requirements: (a) point-in-time historical audit replay, (b) strict row-level multi-tenant isolation with verifiable cascading erasure, and (c) dense cross-month entity relationship updates. What architecture would you pick or combine?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Avoid opaque hosted SDKs or overwrite-only flat stores. Combine: (1) **PostgreSQL with Row-Level Security (RLS)** as the authoritative event ledger and bi-temporal store (guaranteeing tenant isolation, audit replay, and atomic cascading erasure); (2) a **Graphiti-style bi-temporal entity-edge model** (starting inside Postgres with recursive CTEs and projecting via Outbox to a dedicated graph engine only if multi-hop traversal becomes a measured bottleneck); and (3) a strict `MemoryPort` abstraction verified by offline regression evals.

</details>

3. **Why does `ResilientMemoryFacade.safe_recall` raise an exception (fail closed) on missing `tenant_id`/`user_id`, yet return an empty list (fail open for availability) on a backend storage exception?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Security boundaries must always fail closed, while optional context enrichment should degrade gracefully for uptime. Missing `tenant_id` or `user_id` violates the isolation contract and risks catastrophic cross-tenant leakage, so execution must halt immediately. Conversely, a transient vector-store timeout during optional memory recall should emit observability alerts and degrade to empty recall rather than taking down live chat (whereas mandatory safety/policy procedural memories should still fail closed).

</details>

## 7. Verified References

- Packer et al., [MemGPT: Towards LLMs as Operating Systems](https://arxiv.org/abs/2310.08560) and [Letta Documentation](https://docs.letta.com/)
- Chhikara et al., [Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory](https://arxiv.org/abs/2504.19413) and [Mem0 Documentation](https://docs.mem0.ai/)
- Rasmussen et al., [Zep: A Temporal Knowledge Graph Architecture for Agent Memory](https://arxiv.org/abs/2501.13956) and [Graphiti Repository](https://github.com/getzep/graphiti)
- Datawhale, [Hello-Agents Open-Source Curriculum and Memory Subsystem](https://github.com/datawhalechina/hello-agents)
