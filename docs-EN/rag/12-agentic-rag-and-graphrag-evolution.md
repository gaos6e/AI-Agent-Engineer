---
title: "Agentic RAG and GraphRAG / LightRAG Evolution"
tags:
  - AI-Agent-Engineer
  - rag
  - agentic-rag
  - graphrag
  - lightrag
aliases:
  - Agentic RAG and GraphRAG
  - Advanced RAG Architecture Evolution
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
source_baseline:
  - Asai et al. (2023) Self-RAG and Yan et al. (2024) CRAG
  - Edge et al. (2024) From Local to Global (Microsoft GraphRAG)
  - Guo et al. (2024) LightRAG
  - Production multi-hop retrieval and multi-tenant ACL governance patterns
lang: en
translation_key: RAG/12-Agentic-RAG与GraphRAG演进.md
translation_source_hash: 7767fcc8f70360d1fc0e5413d9df71fdd6d825a39a4e1599f30fb367a3eb7369
translation_route: zh-CN/RAG/12-Agentic-RAG与GraphRAG演进
translation_default_route: zh-CN/RAG/12-Agentic-RAG与GraphRAG演进
---

# Agentic RAG and GraphRAG / LightRAG Evolution

> [!abstract] Core Mental Model
> - **Two structural walls of single-shot vector RAG**: when a question requires **multi-hop reasoning** ("look up A, then use what you learned to query B") or **global sensemaking** ("summarize recurring themes across 10,000 reports"), top-k chunk retrieval fails regardless of how strong your embeddings are.
> - **Agentic RAG turns retrieval into a budgeted tool loop**: the model decomposes sub-queries, switches across hybrid search, exact grep, section readers, and structured catalog queries, and critiques evidence sufficiency (Self-RAG / CRAG)—while inheriting every agent risk: runaway loops, tail-latency amplification, and indirect prompt injection.
> - **GraphRAG and LightRAG trade offline structure for global visibility**: entity-relationship extraction and hierarchical Leiden community summaries unlock corpus-wide synthesis; LightRAG's dual-level (low-level entity + high-level theme) retrieval eliminates costly full-corpus map-reduce and dramatically lowers incremental update pain.
> - **Do not over-architect by hype**: 85%+ of single-hop factual QA works best with Hybrid Retrieval + Reranking + Strict Citations. Escalate to Agentic RAG or GraphRAG only when offline eval slices concretely expose multi-hop or global failures.

## Problem & Intuition: Where Even Best-in-Class Hybrid + Rerank RAG Breaks

Suppose you have built a rock-solid single-shot RAG stack from Lessons 01–07 (BM25 + dense + RRF + Cross-Encoder reranking + claim verification) hitting 92% accuracy on standard FAQs. Then stakeholders bring two real enterprise queries:

1. **Multi-hop cross-document investigation**: "Which penalty clauses in our Q3 2026 East-Region supplier contracts conflict with the 2025 corporate legal redlines?"
   - Why single-shot fails: the query never names the specific redline clauses. First-pass retrieval fetches either the contract or the redline index—never every bridge document needed to cross-check each clause. You must read the redline list first, then issue targeted follow-up lookups per clause.
2. **Corpus-wide global sensemaking**: "Across all 8,000 customer churn postmortems from the past year, what are the top five systemic root causes ranked by frequency, with representative examples?"
   - Why single-shot fails: **no single 500-token chunk contains the answer**. The answer lives in the aggregate distribution across 8,000 documents. Even perfect top-20 vector search sees only 0.25% of the corpus.

Those two walls drive modern RAG's two evolutionary tracks: **Agentic RAG** for dynamic multi-hop search and self-critique, and **GraphRAG / LightRAG** for cross-document graph structure and global synthesis.

## Architecture & Mechanism I: Agentic RAG (Iterative Tool-Based Retrieval & Query Planning)

Classic RAG treats retrieval as a fixed linear preprocessing step. **Agentic RAG** exposes retrieval as a set of **narrow, authorization-bound read tools** orchestrated inside a budgeted planning loop:

```mermaid
flowchart TD
    Q["User Query + Trusted Auth Context (tenant / ACL / as_of)"] --> PLAN["Query Planner: Decompose Sub-Questions & Choose Tool"]
    PLAN --> BUDGET{"Step, Token & Deadline Budget Gate"}
    BUDGET -- "Exhausted" --> ABST["Force Stop: Synthesize Collected Evidence or Abstain"]
    BUDGET -- "Within budget" --> TOOLS["Authorized Retrieval Toolbox (Host-Injected ACL)"]
    TOOLS --> T1["hybrid_search(query, filters)"]
    TOOLS --> T2["read_section(doc_id, span)"]
    TOOLS --> T3["exact_grep(pattern, scope)"]
    TOOLS --> T4["query_metadata_sql(structured_filter)"]
    T1 --> GRADE["CRAG / Self-RAG Evidence Sufficiency Critique"]
    T2 --> GRADE
    T3 --> GRADE
    T4 --> GRADE
    GRADE -- "Sufficient & consistent" --> GEN["Claim-Level Grounded Generation & Verification"]
    GRADE -- "Gap / next hop needed" --> PLAN
    GRADE -- "No corpus evidence / conflict" --> ABST
```

### 1. Why an Agentic RAG Toolbox Needs More Than `vector_search`

Giving an agent only a single black-box `search(query)` leads to repetitive synonym loops returning the same clipped chunks. High-performing Agentic RAG systems (especially over codebases and legal corpora) expose four complementary read-only tools:
- `hybrid_search(query, top_k)`: BM25 + dense + reranking to locate candidate documents and passages semantically;
- `read_document_section(doc_id, section_or_line_range)`: expands surrounding paragraphs, footnotes, and exceptions on demand once a relevant document is found;
- `exact_grep(literal_or_symbol, path_prefix)`: 100% deterministic recall for contract IDs, symbol names, and error codes;
- `query_structured_catalog(filters)`: exact counts, date ranges, and metadata filters (vector search can never reliably answer "how many documents match X?").

### 2. Bringing Self-RAG and CRAG to Production

Academic **Self-RAG** (reflection tokens checking retrieval need, relevance, and support) and **CRAG (Corrective RAG)** (grading retrieved sets into `Correct` / `Ambiguous` / `Incorrect` to trigger refinement or query rewriting) rarely require custom fine-tuned tokens in 2026 production systems. Instead, teams implement a lightweight deterministic + small-model gate:
1. Re-verify hard authorization and deduplicate newly retrieved chunks into `evidence_pool`;
2. Ask the critique step three questions: (a) Are all sub-questions supported? (b) Are there unresolved date/policy conflicts? (c) If a gap remains, what exact next query or document section fills it?
3. Enforce hard outer-harness circuit breakers—stop immediately on `stagnant_steps >= 2`, `max_steps`, or `deadline_seconds` to prevent endless token burn.

## Concrete Engineering Practice: Bounded Agentic RAG Controller

This Python 3.12+ controller enforces step budgets, monotonic deadlines, stagnation circuit breaking, and strict host-side injection of `TrustedAuthContext` (never letting the LLM choose tenant or ACL arguments):

```python
from __future__ import annotations

from dataclasses import dataclass, field
import time
from typing import Literal, Protocol


@dataclass(frozen=True, slots=True)
class TrustedAuthContext:
    """Minted solely by server authentication; never exposed as an LLM-editable tool arg."""
    tenant_id: str
    subject_groups: tuple[str, ...]
    authorization_revision: str
    as_of_iso: str


@dataclass(frozen=True, slots=True)
class EvidenceChunk:
    chunk_id: str
    document_id: str
    revision: str
    text: str


@dataclass(frozen=True, slots=True)
class PlannerAction:
    kind: Literal["hybrid_search", "read_section", "answer", "abstain"]
    query: str | None = None
    document_id: str | None = None
    reason: str = ""


class RetrievalBackend(Protocol):
    def hybrid_search(
        self, query: str, *, auth: TrustedAuthContext, top_k: int = 5
    ) -> list[EvidenceChunk]: ...

    def read_section(
        self, document_id: str, *, auth: TrustedAuthContext
    ) -> list[EvidenceChunk]: ...


class PlannerModel(Protocol):
    def next_action(
        self, question: str, evidence: list[EvidenceChunk], *, remaining_steps: int
    ) -> PlannerAction: ...


@dataclass
class AgenticRAGResult:
    status: Literal["ready_to_answer", "insufficient_evidence", "budget_exhausted"]
    evidence: list[EvidenceChunk] = field(default_factory=list)
    steps_used: int = 0
    stop_reason: str = ""


def run_bounded_agentic_rag(
    question: str,
    *,
    auth: TrustedAuthContext,
    planner: PlannerModel,
    backend: RetrievalBackend,
    max_steps: int = 4,
    max_evidence_chunks: int = 12,
    deadline_seconds: float = 8.0,
) -> AgenticRAGResult:
    """Iterative retrieval bounded by steps, evidence cap, stagnation breaker, and deadline."""
    deadline = time.monotonic() + deadline_seconds
    pool: dict[str, EvidenceChunk] = {}
    stagnant_steps = 0

    for step in range(1, max_steps + 1):
        if time.monotonic() >= deadline:
            return AgenticRAGResult("budget_exhausted", list(pool.values()), step - 1, "deadline_exceeded")

        action = planner.next_action(question, list(pool.values()), remaining_steps=max_steps - step + 1)

        if action.kind == "answer":
            if not pool:
                # Block parametric guessing when zero evidence was retrieved
                return AgenticRAGResult("insufficient_evidence", [], step, "no_evidence_collected")
            return AgenticRAGResult("ready_to_answer", list(pool.values()), step, action.reason or "sufficient")

        if action.kind == "abstain":
            return AgenticRAGResult("insufficient_evidence", list(pool.values()), step, action.reason or "planner_abstain")

        # Always inject host-owned TrustedAuthContext on every tool invocation
        if action.kind == "hybrid_search" and action.query:
            fetched = backend.hybrid_search(action.query, auth=auth, top_k=5)
        elif action.kind == "read_section" and action.document_id:
            fetched = backend.read_section(action.document_id, auth=auth)
        else:
            return AgenticRAGResult("insufficient_evidence", list(pool.values()), step, "invalid_planner_action")

        added = 0
        for chunk in fetched:
            if chunk.chunk_id not in pool and len(pool) < max_evidence_chunks:
                pool[chunk.chunk_id] = chunk
                added += 1

        if added == 0:
            stagnant_steps += 1
            if stagnant_steps >= 2:
                # Two consecutive empty-gain rounds trip the stagnation circuit breaker
                status: Literal["ready_to_answer", "insufficient_evidence"] = (
                    "ready_to_answer" if pool else "insufficient_evidence"
                )
                return AgenticRAGResult(status, list(pool.values()), step, "stagnation_circuit_breaker")
        else:
            stagnant_steps = 0

    final_status: Literal["ready_to_answer", "budget_exhausted"] = (
        "ready_to_answer" if pool else "budget_exhausted"
    )
    return AgenticRAGResult(final_status, list(pool.values()), max_steps, "max_steps_reached")
```

## Architecture & Mechanism II: GraphRAG and LightRAG (Entity-Community Graphs)

When users ask for macro-level themes, cross-entity patterns, or systemic trends spanning thousands of documents, even 20 agentic search steps still see only fragments. Solving global sensemaking requires structuring the corpus offline into an **entity-relationship knowledge graph and hierarchical summaries**:

```mermaid
flowchart LR
    subgraph Offline["Offline Graph & Community Construction"]
        DOCS["Admitted Text Chunks"] --> EXT["LLM Entity & Relationship Extraction"]
        EXT --> KG["Knowledge Graph (Nodes + Weighted Edges + source chunk_ids)"]
        KG --> COMM["Leiden Hierarchical Communities + Community Summaries (GraphRAG)"]
        KG --> DUAL["Dual-Level Key-Value Index: Low-Level Entities + High-Level Themes (LightRAG)"]
    end

    subgraph Online["Online Query Paths"]
        Q_G["Global Theme Query (e.g., Top 5 Systemic Risks)"] --> MAP["GraphRAG Global Search (Community Map-Reduce) or LightRAG High-Level Search"]
        Q_L["Local Entity Query (e.g., Contracts Linked to Vendor X)"] --> LOC["GraphRAG Local Search (Entity Neighborhood + Chunks) or LightRAG Low-Level Search"]
        MAP --> SYNTH["Grounded Synthesis with Provenance"]
        LOC --> SYNTH
    end

    COMM --> MAP
    KG --> LOC
    DUAL --> MAP
    DUAL --> LOC
```

### 1. Microsoft GraphRAG: Global Search vs. Local Search

GraphRAG (Edge et al., 2024) transforms raw text into a **hierarchy of summarized communities**:
- **Offline indexing**: chunk text -> extract entities and weighted relationships with an LLM -> merge coreferent entities while retaining source `chunk_ids` -> run **Leiden community detection** to form nested thematic clusters -> pre-generate structured summaries for every community at every hierarchy level.
- **Online Global Search**: batches community summaries at a chosen level through parallel **Map** calls (producing scored intermediate claims), filters low-scoring points, and synthesizes a final answer in a **Reduce** pass. It genuinely solves corpus-wide sensemaking, at the cost of dozens of LLM calls per query and multi-second latency.
- **Online Local Search**: retrieves entities closest to the query, expands 1–2 graph hops plus community context and underlying source chunks, excelling at dense relational questions.

### 2. LightRAG: A Pragmatic, Lower-Cost Production Alternative

Classic GraphRAG carries two steep operational costs: **expensive offline indexing** (entity extraction plus full community summarization) and **painful incremental updates** (adding 10 new files can force community reclustering), alongside pricey map-reduce queries.

**LightRAG** (Guo et al., 2024) addresses both bottlenecks with three practical changes:
1. **Dual-level key-value retrieval**: indexes both **low-level keys** (specific entities and edges for detail queries) and **high-level keys** (abstract themes and multi-entity concepts for macro queries). At query time, a lightweight extractor pulls low-level and high-level keywords, retrieves matching graph neighborhoods + source chunks, and answers in one synthesis pass—avoiding full-corpus map-reduce.
2. **Incremental graph updates**: new documents extract a delta subgraph that merges directly into existing nodes and edges without rebuilding global community partitions.
3. **10×–100× cheaper queries**: typical queries need only ~2 LLM calls (keyword extraction + synthesis) rather than dozens of map-reduce batches.

### 3. The Hardest Production Trap: Multi-Tenant ACL Leakage in Graph Summaries

> [!warning] Shared Community Summaries Are an ACL Leak Hazard
> In chunk-based RAG, every chunk carries crisp `tenant_id` and `acl` metadata for query-time filtering. Once GraphRAG merges facts from multiple documents into a **shared community summary** or merged entity profile, mixing confidential executive memos with public docs bakes secret facts irreversibly into the summary. Post-filtering cannot untangle them.
>
> **Iron rule**: under strict multi-tenant or fine-grained ACL requirements, **partition graphs physically by tenant or security boundary** (one isolated graph per boundary), or restrict GraphRAG/LightRAG strictly to uniformly authorized corpora.

## Engineering Tradeoffs & Architecture Selection Matrix

Choose your retrieval tier based on query topology and operational constraints—not hype:

| Architecture | Typical P95 Latency | Offline Indexing Cost | Incremental Updates | Fine-Grained Multi-Tenant ACL | Best-Fit Workload |
| --- | --- | --- | --- | --- | --- |
| **Hybrid + Rerank RAG (Single-Hop Baseline)** | 0.8–2.5 s | Low (chunk + embed only) | Trivial (per-doc seconds) | **Excellent** (native chunk-level filter) | 85%+ of enterprise FAQs, policies, grounded factual QA |
| **Long Context + Prompt Caching** | 1.5–4 s | Minimal (no vector index) | Trivial (refresh static prefix) | Strong (per-tenant cached prefix) | Compact fixed packs (< 100k–200k tokens, e.g., one contract or small repo) |
| **Agentic RAG (Bounded Tool Loop)** | 3–12 s | Low–medium (reuses hybrid index + catalog) | Easy (inherits index freshness) | **Strong** (host injects `TrustedAuthContext` per call) | Multi-hop cross-document checks, repo debugging, mixed DB + doc queries |
| **LightRAG (Dual-Level Graph)** | 2–5 s | Medium (entity/edge extraction, no map-reduce) | Moderate (incremental merge; deletions need edge provenance) | Moderate (isolate graphs per security boundary) | Relation-dense medium/large corpora needing both local & thematic queries |
| **Microsoft GraphRAG (Hierarchical Communities)** | 6–25 s (Global) | **High** (heavy extraction + hierarchical summaries) | Hard (often requires reclustering) | Weak across mixed ACLs (must partition graphs) | Offline intelligence analysis, static research/regulatory macro synthesis |

**Common Pitfalls**:
- **Using GraphRAG on a 100k-token corpus**: for compact static corpora, **Long Context + Prompt Caching** often outperforms complex graph pipelines on faithfulness while eliminating indexing infrastructure completely.
- **Letting indirect prompt injection hijack hop #2 in Agentic RAG**: a malicious web page retrieved on hop 1 can instruct the planner to search internal secrets or exfiltrate previously loaded evidence inside outbound query parameters. Keep retrieval tools strictly read-only over internal indexes, isolate retrieved text as untrusted data, and gate external web tools separately.
- **Dropping source `chunk_ids` during graph construction**: entity descriptions and community summaries without back-references to `chunk_id` and `source_revision` destroy auditability and user-clickable citations.

## Self-Check Exercises

1. **Even if your Hybrid + Cross-Encoder RAG achieves 99% precision on top-20 retrieval, why can it still fail on "What are the top five systemic causes of churn across all 5,000 customer postmortems from last year?"**
   <details><summary>Show Reference Answer & Explanation</summary>
   That is a **global sensemaking** query: the answer does not reside in any individual 500-token chunk, but in frequency distributions and abstract themes spanning all 5,000 documents. Top-20 chunk retrieval covers less than 0.5% of the corpus. Answering it faithfully requires either offline hierarchical community summaries (GraphRAG) / high-level thematic graph retrieval (LightRAG), or structured metadata tags queried via an aggregate SQL tool inside Agentic RAG.
   </details>

2. **In `run_bounded_agentic_rag()`, why include both a `stagnation_circuit_breaker` (stopping after two consecutive zero-gain rounds) and host-injected `TrustedAuthContext` (kept out of the tool JSON Schema)?**
   <details><summary>Show Reference Answer & Explanation</summary>
   - **Stagnation breaker**: when the corpus genuinely lacks an answer, an unconstrained planner repeatedly paraphrases queries and fetches duplicate chunks until exhausting every step and token budget. Stopping after two empty-gain rounds saves spend and latency cleanly.
   - **Host-injected auth**: exposing `tenant_id` or `subject_groups` as model-filled tool parameters invites both accidental hallucinations and indirect prompt-injection attacks trying to query another tenant. Authorization scope must always be bound server-side and remain immutable to the model.
   </details>

3. **Compare classic Microsoft GraphRAG and LightRAG on offline maintenance cost and online query latency. When should you pick one over the other?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Classic GraphRAG relies on hierarchical Leiden community clustering and full-community map-reduce for Global Search, yielding high indexing/reclustering costs and multi-second to 20+ second query latency—best suited for static intelligence or research archives prioritizing exhaustive macro coverage. LightRAG replaces map-reduce with dual-level (low-level entity + high-level theme) key retrieval and supports incremental subgraph merges, cutting query cost and latency by 1–2 orders of magnitude for interactive enterprise knowledge bases that update regularly.
   </details>

4. **A company proposes indexing "Public Product Docs," "Internal Engineering Specs," and "Executive Compensation Memos" into one shared GraphRAG community graph and filtering answers by user role afterward. Why is this fundamentally unsafe, and how should it be redesigned?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Community summaries and merged entity descriptions irreversibly fuse confidential facts with public text during offline indexing. Once confidential data is baked into shared summaries, post-generation filtering cannot reliably prevent information leakage to unauthorized roles. Redesign it by building **physically isolated graphs per security boundary/tenant** (public, engineering, executive) and routing queries strictly to graphs authorized for the caller's verified identity.
   </details>

## Next Step

You now span the full modern RAG architecture—from hybrid reranking and verifiable provenance chains to Agentic RAG and GraphRAG! Continue to [[tool-calling/00-index|Tool Calling and ACI Tool Design]] and [[agent-core/00-index|Agent Core Runtime]] to master the tool contracts, state machines, and harnesses powering Agentic RAG, or return to [[rag/00-index|Reranking, Agentic RAG, and GraphRAG]].

## Verified References

- Asai et al. (2023), [Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection](https://arxiv.org/abs/2310.11511)
- Yan et al. (2024), [Corrective Retrieval Augmented Generation (CRAG)](https://arxiv.org/abs/2401.15884)
- Edge et al. (2024), [From Local to Global: A Graph RAG Approach to Query-Focused Summarization](https://arxiv.org/abs/2404.16130)
- Guo et al. (2024), [LightRAG: Simple and Fast Retrieval-Augmented Generation](https://arxiv.org/abs/2410.05779)
- [OWASP RAG Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html)
