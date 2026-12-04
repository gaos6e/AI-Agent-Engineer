---
title: "Memory Storage and Indexing Architectures: File Memory, Vector Stores, Relational Tables, and Temporal Knowledge Graphs (Graphiti/Zep)"
tags:
  - ai-agent-engineer
  - agent-memory
  - vector-store
  - temporal-knowledge-graph
  - graphiti
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Agent记忆系统/03-记忆存储与索引架构.md
translation_source_hash: 74e4eb74193b8c8e8326b33360a757ae113f4e7c288fdb54f7a298619c377f6e
translation_route: zh-CN/Agent记忆系统/03-记忆存储与索引架构
translation_default_route: zh-CN/Agent记忆系统/03-记忆存储与索引架构
---

# Memory Storage and Indexing Architectures: File Memory, Vector Stores, Relational Tables, and Temporal Knowledge Graphs (Graphiti/Zep)

> [!abstract] Core Mental Model
> - **No single storage engine fits every memory tier**: Markdown files optimize human auditability and coding-agent workflows but fail at high-concurrency multi-tenant scale; vector stores excel at fuzzy semantic recall but struggle with exact temporal bounds and multi-hop links; relational ledgers enforce ACID and tenant isolation; temporal knowledge graphs handle evolving cross-entity relationships.
> - **Bi-temporal modeling is the backbone of dynamic memory**: As formalized in Zep/Graphiti, separating **Valid Time ($T_{valid}$)** (when a fact held in reality) from **Transaction Time ($T_{tx}$)** (when the system recorded or expired it) answers both "What is true now?" and "What did the agent believe last Tuesday?"
> - **Anchor everything on one Source of Truth plus rebuildable derived indexes**: Make a relational ledger (SQLite/PostgreSQL) the single authoritative record, and treat vector and graph stores as replayable projections—eliminating dual-write drift.

## 1. The Problem & Intuition: Why a Lone Vector Database Hits a Wall

Picture an enterprise sales and solutions-engineering agent that has interacted with `Acme Corp` 40 times over three months. The VP of Sales asks:

> "Before signing last month, who was Acme's technical decision-maker, why did they reject Proposal A, and what change convinced them to accept Proposal B?"

If all 40 interactions live as flat chunks in a single vector table, cosine Top-5 recall breaks in three ways:
1. **Semantically close, temporally wrong**: Both January's departed CTO and October's VP of Engineering score high against "technical decision-maker," because vector similarity has no native understanding of "before signing last month."
2. **Broken multi-hop causality**: "Rejected Proposal A" sits in meeting note #14, "compliance requirement" in email #19, and "on-prem option added to Proposal B" in ticket #23. Single-hop nearest-neighbor search rarely stitches `Acme -> rejected -> Proposal A` and `compliance_req -> motivated -> Proposal B` together cleanly.
3. **Dual-write drift**: Writing directly to Postgres, Qdrant, and Neo4j from application code without a transactional ledger guarantees that a single network timeout leaves ghost facts alive in two stores after deletion in the third.

The storage design question is therefore not "which database is trendiest?"—it is **what each storage paradigm actually solves, where it breaks, and how to combine them with minimal operational failure surface**.

## 2. Deep Dive: Four Memory Storage Paradigms

```mermaid
flowchart TB
    SoT["Authoritative Event Ledger (Source of Truth)\n(PostgreSQL / SQLite Append-Only Ledger)"]
    SoT --> FileView["View 1: File / Markdown Memory\n(MEMORY.md / Git-Tracked / Human-Editable)"]
    SoT --> RelView["View 2: Relational State Tables\n(ACID / Tenant RLS / Exact Slots / Idempotency)"]
    SoT --> VecView["View 3: Vector + BM25 Hybrid Index\n(Semantic Paraphrase + Exact Codes/Names)"]
    SoT --> TKGView["View 4: Bi-Temporal Knowledge Graph\n(Graphiti/Zep Style: Entities + Bi-Temporal Edges)"]
    FileView & RelView & VecView & TKGView --> Router["Hybrid Recall Router & Fusion\n(RRF + Recency Decay + Trust Weighting)"]
```

### Paradigm 1: File-Backed & Markdown Memory

Examples: Claude Code's `CLAUDE.md` / `MEMORY.md`, and local/coding-agent Markdown memory directories.

- **Strengths**:
  - **100% human-readable, editable, and `git diff`-reviewable**: if the agent remembers something wrong, an engineer fixes two lines directly.
  - Zero external database ops; coding agents already excel at `ripgrep` and file traversal.
  - Ideal for **high-signal core preferences, repo conventions, and distilled procedural memory**.
- **Hard limits**:
  - Breaks down once a user accumulates hundreds of memories or when serving thousands of concurrent tenants—full-file loading blows context budgets while regex misses paraphrases.
  - No row-level ACLs or ACID concurrency locks across distributed workers.

### Paradigm 2: Relational Tables & Event Ledgers (SQLite / PostgreSQL)

- **Strengths**:
  - **Native ACID transactions, foreign-key lineage, unique idempotency keys, and Row-Level Security (RLS)**.
  - Ideal backing store for append-only episode logs, single-valued attribute tables, deletion tombstones, and rollback checkpoints.
  - Modern SQLite (FTS5 + `sqlite-vec`) and PostgreSQL (`pg_trgm` + `pgvector`) unify relational state, full-text search, and vector indexing inside **one transactional boundary**—the highest-reliability sweet spot for 90% of production agent deployments.

### Paradigm 3: Dedicated Vector Indexes (Qdrant / Milvus / pgvector)

- **Strengths**: Sub-100ms approximate nearest-neighbor (ANN) recall over millions of episodes/facts with metadata pre-filtering (see [[knowledge-base-and-retrieval/05-vector-database-internals-and-index-tradeoffs|Vector Database Internals and Index Tradeoffs]]).
- **Critical discipline**: Treat vector stores strictly as **derived retrieval indexes**, never as the sole source of truth. Whenever you upgrade embedding models or change Matryoshka dimensions, you must be able to rebuild the vector index cleanly from the authoritative ledger.

### Paradigm 4: Bi-Temporal Knowledge Graphs (Zep / Graphiti)

Unlike static offline GraphRAG (which builds heavy community summaries over mostly fixed document corpora), **Graphiti (open-sourced by Zep)** is designed specifically for **continuously mutating agent memory**.

Its graph model stays clean across three layers:
1. **Episode nodes**: Immutable raw conversation turns or JSON events acting as provenance anchors.
2. **Entity nodes**: Resolved canonical entities (people, services, projects) with summaries and embeddings.
3. **Bi-temporal edges**: Relationships stamped with **four timestamps**:
   - `t_valid`: When the fact became true in the real world;
   - `t_invalid`: When the fact ceased to be true in the real world (`NULL` = currently active);
   - `t_created`: When the memory engine recorded the edge (transaction time start);
   - `t_expired`: When the memory engine learned the edge was superseded (transaction time end).

Walk through a concrete timeline:
- **May 1**: System records `Alice --[leads]--> Project_Apollo` with `t_valid=2026-05-01, t_invalid=NULL, t_created=2026-05-01, t_expired=NULL`.
- **Nov 10**: User states, "Actually Bob took over Project_Apollo back on Nov 1."
- Instead of deleting the old edge, a bi-temporal engine:
  1. Updates the old edge to `t_invalid = 2026-11-01` (reality end) and `t_expired = 2026-11-10` (system awareness end);
  2. Inserts `Bob --[leads]--> Project_Apollo` with `t_valid = 2026-11-01, t_invalid = NULL, t_created = 2026-11-10, t_expired = NULL`.

Now two distinct queries work with surgical accuracy:
- **Current state**: Filter `t_invalid IS NULL` -> **Bob**.
- **Incident audit**: "Why did the agent route an approval to Alice on Nov 5?" -> Query `t_created <= 2026-11-05 AND (t_expired IS NULL OR t_expired > 2026-11-05)` -> proves that on Nov 5 the system had not yet been told about the handover, so Alice was legitimately the known lead.

## 3. Storage Paradigm Selection Matrix

| Dimension | File / Markdown | Relational (SQLite / Postgres) | Dedicated Vector DB | Bi-Temporal KG (Graphiti/Zep) |
| --- | --- | --- | --- | --- |
| **Best memory tiers** | Core rules, repo norms, procedural memory | Event ledger, slots, ACLs, tombstones | Large-scale episodic & semantic recall | Entity-dense, multi-hop evolving relations |
| **Write latency & cost** | Minimal (disk write, 0 LLM calls) | Minimal (ms ACID) | Low (embedding only) | Medium-high (entity resolution + edge LLM) |
| **Multi-hop & time travel** | Weak | Moderate (SQL joins + bi-temporal columns) | Weak | **Strongest** |
| **Auditability & rebuild** | Native Git history | **Best (recommended Source of Truth)** | Derived index; rebuild from ledger | Strong (when edges reference episodes) |
| **Operational complexity** | Very low | Low (single transactional store) | Medium | High (graph DB + hybrid index + resolution) |
| **When to adopt** | Day 1 for local/coding agents | **Day 1 for almost every production agent** | >100K memories or high concurrent QPS | CRM, support, and long-horizon project agents |

> [!tip] Staff Engineer's Rule: Single-Store Dual-Mode First
> Do not start version 1 with three separate database clusters (Postgres + Qdrant + Neo4j). Run your bi-temporal relational ledger, full-text index, and vector column inside **one transactional engine (SQLite locally or PostgreSQL in production)**. Split out dedicated vector or graph clusters via an Outbox projector only when profiling proves multi-hop traversal or ANN throughput is an actual bottleneck.

## 4. Code Practice: A Bi-Temporal Ledger + FTS5 Core in Standard-Library SQLite

The runnable Python 3.12+ prototype below implements an ACID bi-temporal fact ledger paired with an FTS5 full-text projection—demonstrating current-state lookup, point-in-time valid-time queries, and transaction-time system-belief audits with zero external dependencies:

```python
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import sqlite3


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS episodes (
    episode_id   TEXT PRIMARY KEY,
    tenant_id    TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    raw_text     TEXT NOT NULL,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bitemporal_edges (
    edge_id       TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL,
    user_id       TEXT NOT NULL,
    subject       TEXT NOT NULL,
    predicate     TEXT NOT NULL,
    obj_value     TEXT NOT NULL,
    episode_id    TEXT NOT NULL REFERENCES episodes(episode_id),
    t_valid       TEXT NOT NULL,     -- Valid-time start (ISO-8601 UTC)
    t_invalid     TEXT,              -- Valid-time end (NULL = currently active)
    t_created     TEXT NOT NULL,     -- Transaction-time start
    t_expired     TEXT               -- Transaction-time end
);

CREATE INDEX IF NOT EXISTS idx_edges_scope_slot
    ON bitemporal_edges(tenant_id, user_id, subject, predicate, t_invalid);

CREATE VIRTUAL TABLE IF NOT EXISTS edges_fts USING fts5(
    edge_id UNINDEXED,
    tenant_id UNINDEXED,
    user_id UNINDEXED,
    content
);
"""


@dataclass(frozen=True)
class EdgeView:
    edge_id: str
    subject: str
    predicate: str
    obj_value: str
    t_valid: str
    t_invalid: str | None
    t_created: str
    t_expired: str | None
    episode_id: str


class BiTemporalMemoryStore:
    def __init__(self, db_path: str = ":memory:") -> None:
        self.conn = sqlite3.connect(db_path)
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript(SCHEMA_SQL)

    def add_episode(
        self, episode_id: str, tenant_id: str, user_id: str, raw_text: str, created_at: datetime
    ) -> None:
        with self.conn:
            self.conn.execute(
                "INSERT INTO episodes(episode_id, tenant_id, user_id, raw_text, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (episode_id, tenant_id, user_id, raw_text, created_at.astimezone(timezone.utc).isoformat()),
            )

    def upsert_fact(
        self,
        *,
        edge_id: str,
        tenant_id: str,
        user_id: str,
        subject: str,
        predicate: str,
        obj_value: str,
        episode_id: str,
        t_valid: datetime,
        t_created: datetime,
    ) -> None:
        """Atomically supersede conflicting edges, insert new edge, and update FTS5."""
        tv_iso = t_valid.astimezone(timezone.utc).isoformat()
        tc_iso = t_created.astimezone(timezone.utc).isoformat()

        with self.conn:
            self.conn.execute(
                """
                UPDATE bitemporal_edges
                SET t_invalid = ?, t_expired = ?
                WHERE tenant_id = ? AND user_id = ?
                  AND subject = ? AND predicate = ?
                  AND t_invalid IS NULL AND t_valid <= ?
                """,
                (tv_iso, tc_iso, tenant_id, user_id, subject, predicate, tv_iso),
            )
            self.conn.execute(
                """
                INSERT INTO bitemporal_edges(
                    edge_id, tenant_id, user_id, subject, predicate, obj_value,
                    episode_id, t_valid, t_invalid, t_created, t_expired
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL)
                """,
                (edge_id, tenant_id, user_id, subject, predicate, obj_value, episode_id, tv_iso, tc_iso),
            )
            self.conn.execute(
                "INSERT INTO edges_fts(edge_id, tenant_id, user_id, content) VALUES (?, ?, ?, ?)",
                (edge_id, tenant_id, user_id, f"{subject} {predicate} {obj_value}"),
            )

    def query_current(self, tenant_id: str, user_id: str, subject: str) -> list[EdgeView]:
        """Return currently active facts (t_invalid IS NULL)."""
        rows = self.conn.execute(
            """
            SELECT * FROM bitemporal_edges
            WHERE tenant_id = ? AND user_id = ? AND subject = ? AND t_invalid IS NULL
            ORDER BY t_valid DESC
            """,
            (tenant_id, user_id, subject),
        ).fetchall()
        return [self._to_view(r) for r in rows]

    def query_as_of_valid_time(
        self, tenant_id: str, user_id: str, subject: str, as_of: datetime
    ) -> list[EdgeView]:
        """Valid-time slice: what was actually true in the real world at as_of?"""
        ts = as_of.astimezone(timezone.utc).isoformat()
        rows = self.conn.execute(
            """
            SELECT * FROM bitemporal_edges
            WHERE tenant_id = ? AND user_id = ? AND subject = ?
              AND t_valid <= ? AND (t_invalid IS NULL OR t_invalid > ?)
            """,
            (tenant_id, user_id, subject, ts, ts),
        ).fetchall()
        return [self._to_view(r) for r in rows]

    def query_system_belief_at(
        self, tenant_id: str, user_id: str, subject: str, audit_time: datetime
    ) -> list[EdgeView]:
        """Transaction-time audit: what did the memory engine believe at audit_time?"""
        ts = audit_time.astimezone(timezone.utc).isoformat()
        rows = self.conn.execute(
            """
            SELECT * FROM bitemporal_edges
            WHERE tenant_id = ? AND user_id = ? AND subject = ?
              AND t_created <= ? AND (t_expired IS NULL OR t_expired > ?)
            """,
            (tenant_id, user_id, subject, ts, ts),
        ).fetchall()
        return [self._to_view(r) for r in rows]

    @staticmethod
    def _to_view(row: sqlite3.Row) -> EdgeView:
        return EdgeView(
            edge_id=row["edge_id"],
            subject=row["subject"],
            predicate=row["predicate"],
            obj_value=row["obj_value"],
            t_valid=row["t_valid"],
            t_invalid=row["t_invalid"],
            t_created=row["t_created"],
            t_expired=row["t_expired"],
            episode_id=row["episode_id"],
        )


if __name__ == "__main__":
    store = BiTemporalMemoryStore()
    store.add_episode("ep_1", "acme", "u_1", "Alice leads Apollo", datetime(2026, 5, 1, tzinfo=timezone.utc))
    store.upsert_fact(
        edge_id="e_1", tenant_id="acme", user_id="u_1",
        subject="project:apollo", predicate="tech_lead", obj_value="Alice",
        episode_id="ep_1",
        t_valid=datetime(2026, 5, 1, tzinfo=timezone.utc),
        t_created=datetime(2026, 5, 1, tzinfo=timezone.utc),
    )

    # Backfilled on Nov 10: Bob actually took over on Nov 1
    store.add_episode("ep_2", "acme", "u_1", "Bob took over Apollo on Nov 1", datetime(2026, 11, 10, tzinfo=timezone.utc))
    store.upsert_fact(
        edge_id="e_2", tenant_id="acme", user_id="u_1",
        subject="project:apollo", predicate="tech_lead", obj_value="Bob",
        episode_id="ep_2",
        t_valid=datetime(2026, 11, 1, tzinfo=timezone.utc),
        t_created=datetime(2026, 11, 10, tzinfo=timezone.utc),
    )

    nov_5 = datetime(2026, 11, 5, tzinfo=timezone.utc)
    print("Current lead:", [e.obj_value for e in store.query_current("acme", "u_1", "project:apollo")])
    print("Actual lead on Nov 5 (Valid Time):", [e.obj_value for e in store.query_as_of_valid_time("acme", "u_1", "project:apollo", nov_5)])
    print("System belief on Nov 5 (Transaction Time):", [e.obj_value for e in store.query_system_belief_at("acme", "u_1", "project:apollo", nov_5)])
```

Running this produces three crisp, non-contradictory views:
- Current lead: `['Bob']`
- Actual lead on Nov 5 (Valid Time): `['Bob']`
- System belief on Nov 5 (Transaction Time): `['Alice']`

## 5. Common Pitfalls and Scaling Limits

1. **Entity resolution drift**: Letting `Apollo`, `project:apollo`, and `Apollo Service` spawn three disconnected nodes fragments graph recall. Maintain a canonical alias table paired with nearest-neighbor entity merging on write.
2. **Application-level dual writes without an Outbox**: Calling `postgres.commit()` followed by `await qdrant.upsert()` in app code guarantees permanent drift on partial failure. Write to the primary table plus an Outbox table inside one transaction, and project asynchronously with idempotent workers.
3. **Supernode explosion**: Expanding 2 hops around a hub entity (like `Production` or `CEO`) can pull 500 edges into working memory. Always cap per-hop fanout, score edges by recency + relevance, and prune strictly before prompt assembly.

## 6. Self-Check

1. **In a "Source of Truth + Derived Indexes" memory architecture, why should vector databases and knowledge graphs be treated as rebuildable projections rather than the sole primary store?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Three core engineering reasons:
1. **Model and schema evolution**: Upgrading embedding models, Matryoshka dimensions, or entity-resolution prompts requires replaying raw facts from the authoritative ledger; storing only vectors locks you into legacy representations.
2. **Consistency repair**: Cross-store drift is inevitable over time; an ACID ledger lets you deterministically replay and repair derived vector/graph indexes.
3. **Guaranteed erasure and rollback**: Compliance deletion (GDPR) and poisoning rollbacks commit first to the authoritative ledger and then cascade deterministically to every derived view, preventing ghost hits in vector search.

</details>

2. **Contrast the real-world use cases for `query_as_of_valid_time` versus `query_system_belief_at`.**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **`query_as_of_valid_time`** answers real-world historical questions ("Which pricing tier applied to this customer at the end of Q3?" or "Who actually led Project Apollo on Nov 5?"), incorporating facts backfilled after the date.
- **`query_system_belief_at`** supports incident postmortems, compliance audits, and offline evaluation replays ("Why did the agent route a ticket to Alice on Nov 5?"), reconstructing exactly what the system knew at decision time without hindsight leakage.

</details>

3. **Why do local coding agents thrive on Markdown file memory while a multi-tenant SaaS support agent with a million users cannot simply store user memories in Markdown files?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Coding agents operate in a narrow, single-repo scope with dozens to a few hundred high-density conventions that benefit directly from Git diffs, human PR review, and native file tools. A large multi-tenant SaaS agent faces concurrent writes across thousands of workers, strict row-level tenant isolation (RLS/ACL), millisecond semantic + temporal filtering across massive event histories, and automated verifiable erasure—all of which break down on flat files.

</details>

## 7. Verified References

- Rasmussen et al., [Zep: A Temporal Knowledge Graph Architecture for Agent Memory](https://arxiv.org/abs/2501.13956) (arXiv:2501.13956, introducing Graphiti's bi-temporal knowledge graph design)
- Snodgrass, *Developing Time-Oriented Database Applications in SQL* (foundational treatment of valid time and transaction time)
- SQLite Documentation, [FTS5 Full-Text Search Extension](https://www.sqlite.org/fts5.html)
- PostgreSQL Documentation, [Row Security Policies (RLS)](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
