---
title: "GraphRAG: global structured knowledge-graph retrieval and sensemaking"
aliases:
  - GraphRAG paper guide
  - Global Sensemaking RAG guide
tags:
  - ai-agent
  - landmark-readings
  - rag
  - graphrag
content_origin: original
content_status: validated
source_type: paper
source_title: "From Local to Global: A Graph RAG Approach to Query-Focused Summarization"
source_url: https://arxiv.org/abs/2404.16130
source_version: arXiv v2
source_date: 2024-04-24
source_checked: 2026-12-04
lang: en
translation_key: "landmarks/14-GraphRAG-全局结构化知识图谱检索.md"
translation_source_hash: 38ffd5c9675b4afdd0b70729cb8d4a1babbe5f60baddfbafea676325f6f8967d
translation_route: zh-CN/landmarks/14-GraphRAG-全局结构化知识图谱检索
translation_default_route: zh-CN/landmarks/14-GraphRAG-全局结构化知识图谱检索
---

# GraphRAG: global structured knowledge-graph retrieval and sensemaking

> [!info] Original source
> Darren Edge, Ha Trinh, Newman Cheng, Joshua Bradley, Alex Chao, Apurva Mody, Steven Truitt, and Jonathan Larson (Microsoft Research), April 24, 2024: [From Local to Global: A Graph RAG Approach to Query-Focused Summarization](https://arxiv.org/abs/2404.16130) (open-source implementation: [microsoft/graphrag](https://github.com/microsoft/graphrag)).
>
> This is an original learning guide, not a reproduction of the paper. Copyright and the complete work remain with the original source.

> [!abstract] Core Mental Model
> - **Local lookup and global sensemaking are structurally different retrieval problems.** Standard vector RAG excels at fetching the 3 chunks containing a specific local fact, yet fails systematically on corpus-wide thematic questions (Query-Focused Summarization, QFS) because no single chunk holds a global synthesis.
> - **Pre-index unstructured corpora into a hierarchical map of communities.** Offline, GraphRAG extracts entities, relationships, and claims into a knowledge graph, partitions it recursively into nested communities via the Leiden algorithm, and builds bottom-up summaries at multiple levels of granularity.
> - **Replace brute-force context stuffing with scored Map-Reduce.** At query time, GraphRAG shuffles community summaries into parallel batches, scores intermediate claims from 0 to 100 for relevance (Map), filters out score-0 noise, and synthesizes the top-ranked points into a grounded global answer (Reduce).

## What you should be able to do after this guide

By the end, you should be able to:

1. Distinguish **local point-lookup queries** from **global Query-Focused Summarization (QFS)** and explain why simply increasing `top_k` or upgrading embeddings cannot fix global sensemaking in vector RAG.
2. Draw GraphRAG's complete **six-stage offline indexing pipeline** and **online Map-Reduce query loop**.
3. Explain the exact engineering jobs performed by **multi-round gleanings**, **Leiden hierarchical community detection**, and **bottom-up community summarization**.
4. Choose accurately among **Global Search**, **Local Search**, and the later **DRIFT Search** depending on query shape.
5. Implement a minimal community-summary Map-Reduce global retrieval engine in modern Python 3.12+.
6. Weigh GraphRAG's real production bill—offline token burn, incremental update pain, and entity-aliasing drift—against hybrid vector RAG, LightRAG, and LazyGraphRAG.

## Start with the real problem: why vector RAG collapses on corpus-wide sensemaking

Suppose you lead SRE for a cloud platform whose knowledge base contains 600 incident postmortems from the past twelve months—roughly 1.2 million tokens of operational history. You ask your internal vector-RAG assistant two questions:

- **Question A (Local Lookup):** "What was the direct root cause and rollback command for the March 14, 2026 payment-gateway timeout incident?"
  - Standard vector RAG shines here: the anchors "March 14" and "payment-gateway timeout" hit the exact 2–3 chunks of that postmortem, and the LLM answers with high precision.
- **Question B (Global Sensemaking):** "Across all 600 postmortems this year, what systemic architectural weaknesses kept recurring across teams, and how do they connect?"
  - Standard vector RAG falls apart. The failure is not a weak embedding model—it is a **broken retrieval assumption**. No individual 600-token chunk contains "this year's systemic architectural weaknesses." Your query sits equidistant from hundreds of documents, so top-10 vector search pulls ten scattered anecdotes that happen to contain words like "systemic" or "architecture," while ignoring 590 concrete postmortems describing `etcd lease` timeouts, `PgBouncer` exhaustion, and `Redis hot key` storms. The LLM then confidently packages ten cherry-picked slices as an annual executive diagnosis.

Stuffing all 1.2 million tokens directly into a giant context window is rarely viable either: every single user question pays million-token prefill cost and high latency, while attention still degrades across long noisy middle spans.

Microsoft Research's GraphRAG paper attacks the bottleneck from first principles: **if thematic structure spans an entire corpus, extract that graph topology and its multi-resolution summaries at index time rather than hoping top-$k$ similarity stumbles into it at query time.**

## The mechanism in one sentence

GraphRAG uses an LLM offline to turn a document corpus into an entity-relationship knowledge graph, partitions that graph hierarchically with the Leiden algorithm, and pre-summarizes every community; at query time, it runs scored Map-Reduce over the chosen community tier so corpus-wide sensemaking becomes parallel, bounded, and traceable.

```mermaid
flowchart TD
    subgraph OFFLINE["Offline Indexing Pipeline (Index Time: Heavy Compute, Full Coverage)"]
        D["Source Documents"] --> C["Text Chunks (e.g., 600 tokens)"]
        C -->|"LLM extraction + multi-round gleanings"| E["Element Instances (Entities, Relationships, Claims)"]
        E -->|"Aggregate per node and edge"| S["Deduplicated Element Summaries"]
        S -->|"Leiden hierarchical clustering"| COM["Community Tree (C0 coarse -> C1 -> C2 -> C3 fine)"]
        COM -->|"Bottom-up report synthesis"| CS["Community Summaries"]
    end

    subgraph ONLINE["Online Global Query Pipeline (Query Time: Map-Reduce)"]
        Q["Global Sensemaking Query"] --> MAP["Map: shuffle & batch summaries, generate partial answers + 0-100 scores"]
        CS --> MAP
        MAP --> FILT["Drop score-0 items, sort descending, pack within Reduce budget"]
        FILT --> RED["Reduce: synthesize top-ranked points into final global answer"]
    end
```

## Inside the mechanism: six design decisions that make GraphRAG work

### 1. Small chunk sizes plus multi-round gleanings

Many teams assume larger chunks mean richer context during extraction, yet the GraphRAG paper documents a counterintuitive empirical trade-off:
- **Larger chunks (e.g., 2,400 tokens) cause severe entity under-extraction**—on a long passage, the LLM tends to capture headline entities while quietly skipping secondary actors and subtle links.
- **Smaller chunks (e.g., 600 tokens) paired with 1–2 rounds of gleanings** recover substantially more entities and edges.

A **gleaning** pass simply asks the model after its initial extraction: *"Were any relevant entities or relationships missed in the last extraction? (YES/NO)."* If the model replies `YES`, it performs another extraction pass targeting omitted elements until it replies `NO` or hits a loop cap. That extra recall directly improves graph connectivity downstream.

### 2. Aggregating instances into Element Summaries

Because a central entity (such as `OrderService` or `connection pool`) appears across dozens of documents, GraphRAG groups all raw mentions of the same entity and the same `(source, target)` edge, then prompts the LLM to synthesize one consolidated **Element Summary** per node and per edge while tracking node degree and edge frequency weight.

> [!note] Why optionally extract Claims (Covariates)?
> Entities and edges describe static topology ("Service A depends on Component B"), whereas investigations often hinge on dated, factual assertions ("In Q2 2026, Service A suffered four P1 outages caused by pool exhaustion"). Optional covariate/claim extraction attaches structured factual records to entities, giving community summaries sharper evidence.

### 3. Leiden hierarchical community detection

Once built, a corpus graph with 20,000 nodes and 80,000 edges still cannot fit in a prompt. GraphRAG applies the **Leiden algorithm**—a modularity-optimizing improvement over Louvain that guarantees every detected community is internally connected—to partition the graph recursively into a hierarchy:

- **Level 0 (C0, root communities):** Smallest set of broad themes spanning the whole corpus (e.g., a dozen high-level domains).
- **Level 1 / Level 2 (C1 / C2, intermediate communities):** Dozens to hundreds of coherent subsystems or thematic clusters.
- **Level 3 (C3, leaf communities):** Tightly coupled micro-clusters preserving specific case detail.

This hierarchy delivers a major runtime lever: **one offline index supports multiple cost-vs.-detail query resolutions.** Use `C0`/`C1` for fast, inexpensive macro sweeps; drop to `C2`/`C3` when long-tail nuance matters.

### 4. Bottom-up community summarization

How do you summarize a top-level community containing a thousand nodes without blowing the LLM's context window? GraphRAG summarizes **bottom-up**:

1. **Leaf communities:** Rank edges by combined node degree and edge weight, fill the prompt with the highest-centrality entity/relationship summaries and claims within the token budget, and generate a structured community report (title, summary, key findings, impact rating).
2. **Parent communities:** When raw child details exceed the prompt budget, substitute the already-computed **sub-community summaries** (prioritizing higher-weight sub-communities) to synthesize the parent report.

### 5. Global Search via shuffled, scored Map-Reduce

When a global query $Q$ arrives, GraphRAG retrieves all community summaries $\{S_1, S_2, \dots, S_M\}$ at the selected tier (for example, `C1`):

1. **Shuffle and pack:** Randomly shuffle the summaries before packing them into fixed-token batches $B_1, \dots, B_K$. Shuffling prevents related communities from clustering inside one overloaded batch where output-length limits would truncate key evidence.
2. **Parallel Map with helpfulness scoring:** Invoke the LLM concurrently across all batches. Each batch returns a list of candidate points, **each carrying an explicit 0–100 helpfulness score** measuring how directly it answers $Q$.
3. **Filter and rank:** Discard every point scored `0`, sort all remaining points in descending order of score, and greedily fill the Reduce context window up to its token budget.
4. **Reduce synthesis:** Run one final LLM call to deduplicate, group, and weave those highest-scoring points into a coherent global answer citing community IDs.

### 6. Global, Local, and DRIFT Search: matching search mode to query shape

In Microsoft's open-source GraphRAG suite and follow-up work, querying evolved into three complementary routes:

| Search Mode | Mechanism | Best Query Shape | Latency & Cost |
| --- | --- | --- | --- |
| **Global Search** | Map-Reduce across all community summaries at a chosen level | Corpus-wide themes, trend discovery, systemic risk audits | Higher ($K$ parallel Map calls + 1 Reduce call) |
| **Local Search** | Vector lookup to anchor entities, then expand neighbor entities, edges, linked community summaries, and source text chunks | Deep multi-hop questions centered on specific entities, services, or people | Low to moderate (single enriched generation) |
| **DRIFT Search** | Uses Global-style community summaries to form initial hypotheses and follow-up questions, then executes targeted Local Searches for concrete grounding | Investigative questions needing both broad framing and granular case evidence | Moderate (higher precision than Global alone, often fewer total tokens) |

```mermaid
flowchart LR
    U["User Query Q"] --> R{"Query Router"}
    R -->|"Single doc / exact clause / fresh log"| V["Hybrid Vector RAG (BM25 + Dense + Rerank)"]
    R -->|"Entity-centric multi-hop question"| L["GraphRAG Local Search (Entity subgraph + chunks)"]
    R -->|"Corpus-wide themes and patterns"| G["GraphRAG Global Search (Community Map-Reduce)"]
    R -->|"Macro hypotheses + concrete evidence"| DR["DRIFT Search (Community-guided local iteration)"]
```

## Walk through one scenario: auditing 600 incident postmortems

Return to the SRE lead's global question: *"Across 600 postmortems over the past year, what systemic architectural weaknesses kept recurring?"*

1. **Offline indexing:**
   - The 600 postmortems split into roughly 2,200 chunks of 600 tokens each.
   - Extraction plus one gleaning round yields ~4,800 entities (`PgBouncer`, `Checkout-API`, `Redis-Cluster-02`, `retry storm`, `dynamic-config-service`) and ~11,500 relationships (`Checkout-API --[unbounded retries exhausted]--> PgBouncer`).
   - Leiden at Level 1 forms 36 thematic communities. Community `#14` pulls together 47 postmortems across six product lines sharing retry and pool-exhaustion nodes; Community `#27` clusters 19 outages tied to unvalidated hot configuration pushes. Crucially, those raw documents **never needed to share the phrase "systemic architectural weakness"**—shared infrastructure entities linked them structurally.
2. **Online Map pass:**
   - The 36 Level-1 summaries are shuffled and packed into 6 parallel batches (~6,000 tokens each).
   - Batch 1 emits high-scoring points: `[score=95]` *"Cascading pool exhaustion across six services repeatedly stemmed from retries without jittered exponential backoff (Community #14)"* and `[score=88]` *"Lack of schema validation and canary rollback on config pushes triggered 19 P1 incidents (Community #27)."*
   - Batch 4 contains low-frequency noise (office VPN cert expiry, staging disk alerts), scored `0` or `15`.
3. **Online Reduce pass:**
   - Zero-scored items drop out; the top 18 ranked points enter the Reduce prompt.
   - The final response lays out four cross-service failure families, their community IDs, recurring failure chains, and common remediations—achieving corpus-wide coverage without scanning 1.2 million raw tokens on every ask.

## Minimal engineering implementation: scored Map-Reduce global search

The Python 3.12+ implementation below captures GraphRAG's core online **shuffle, batch, parallel scored Map, filter, and budget-bounded Reduce** pipeline:

```python
from __future__ import annotations

import asyncio
import random
from dataclasses import dataclass
from typing import Awaitable, Callable


@dataclass(frozen=True)
class CommunitySummary:
    community_id: str
    level: int
    title: str
    summary: str
    rank: float  # Importance / centrality weight


@dataclass(frozen=True)
class ScoredPoint:
    community_ids: list[str]
    claim: str
    score: int  # 0..100 helpfulness score


def pack_into_batches(
    summaries: list[CommunitySummary],
    max_chars_per_batch: int = 12_000,
    seed: int = 42,
) -> list[list[CommunitySummary]]:
    """Shuffle summaries before batching so related communities do not crowd one prompt."""
    shuffled = list(summaries)
    random.Random(seed).shuffle(shuffled)
    batches: list[list[CommunitySummary]] = []
    current: list[CommunitySummary] = []
    current_size = 0

    for item in shuffled:
        item_size = len(item.title) + len(item.summary) + 40
        if current and current_size + item_size > max_chars_per_batch:
            batches.append(current)
            current = []
            current_size = 0
        current.append(item)
        current_size += item_size

    if current:
        batches.append(current)
    return batches


async def global_graphrag_search(
    query: str,
    summaries: list[CommunitySummary],
    map_fn: Callable[[str, list[CommunitySummary]], Awaitable[list[ScoredPoint]]],
    reduce_fn: Callable[[str, list[ScoredPoint]], Awaitable[str]],
    max_reduce_chars: int = 16_000,
) -> str:
    """Run GraphRAG Global Search: Shuffle -> Parallel Map -> Filter/Rank -> Reduce."""
    batches = pack_into_batches(summaries)
    # 1. Parallel Map: extract scored candidate points from each summary batch
    batch_results = await asyncio.gather(*(map_fn(query, batch) for batch in batches))

    # 2. Drop score-0 noise and sort remaining evidence descending by helpfulness
    all_points = [
        pt for points in batch_results for pt in points if pt.score > 0
    ]
    all_points.sort(key=lambda pt: pt.score, reverse=True)

    # 3. Greedily pack top points within Reduce context budget
    selected: list[ScoredPoint] = []
    used_chars = 0
    for pt in all_points:
        cost = len(pt.claim) + 32
        if used_chars + cost > max_reduce_chars:
            break
        selected.append(pt)
        used_chars += cost

    if not selected:
        return "No community-level evidence in the corpus directly addresses this global query."

    # 4. Reduce: synthesize final answer with community traceability
    return await reduce_fn(query, selected)
```

Typical CLI commands for indexing and running a Global Search with the open-source Microsoft GraphRAG package:

```bash
# macOS / Linux (Bash)
graphrag init --root ./postmortem_rag
graphrag index --root ./postmortem_rag
graphrag query --root ./postmortem_rag --method global \
  --query "What systemic architectural weaknesses recurred across services this year?"
```

```powershell
# Windows (PowerShell)
graphrag init --root .\postmortem_rag
graphrag index --root .\postmortem_rag
graphrag query --root .\postmortem_rag --method global `
  --query "What systemic architectural weaknesses recurred across services this year?"
```

## How to read the paper's evidence

The authors evaluated GraphRAG across two ~1-million-token corpora (podcast transcripts and multi-topic news articles) using corpus-wide sensemaking questions. Comparing GraphRAG (levels C0 through C3) against vector chunk RAG (SS) and direct Map-Reduce over raw source text (TS), they used head-to-head LLM-judge win rates across **Comprehensiveness**, **Diversity**, **Empowerment**, and **Directness**:

1. **Large wins over vector RAG on global sensemaking:** Across both 1M-token corpora, GraphRAG achieved roughly **72%–83% win rates** over standard vector RAG on comprehensiveness and diversity.
2. **Dramatic query-time token savings over raw text Map-Reduce:** Root-level community search (C0) matched or surpassed source-text Map-Reduce (TS) in comprehensiveness while consuming roughly **2.3% of the query-time context tokens** (over 97% token reduction per query).

> [!warning] Evidence boundaries
> - **LLM-as-a-Judge preferences:** Main win rates rely on pairwise GPT-4 judging for comprehensiveness and diversity, which can reward longer, broader answers unless paired with strict claim-level faithfulness and citation verification.
> - **Query distribution bias:** The evaluation specifically targets holistic sensemaking questions. It does **not** show that GraphRAG beats hybrid vector RAG on pinpoint factual lookup, exact numbers, or code/clause retrieval—where BM25 + dense + rerank is typically faster, cheaper, and more accurate.
> - **Offline indexing bill excluded from query metrics:** Query-time efficiency is paid for upfront during offline LLM extraction and summarization, which becomes expensive when multi-round gleanings run over large corpora.

## Engineering trade-offs and common failure modes

The most common post-paper mistake was treating GraphRAG as a drop-in upgrade for every RAG pipeline—burning thousands of dollars on offline extraction only to suffer slower pinpoint queries and painful re-indexing.

| Architecture / Trade-off | Core Mechanism | Biggest Strength | Biggest Cost & Boundary |
| --- | --- | --- | --- |
| **Hybrid Vector RAG (BM25 + Dense + Rerank)** | Chunking + lexical/dense retrieval + cross-encoder reranking | Cheap indexing, instant incremental updates, low-latency pinpoint accuracy | Blind to corpus-wide themes and implicit cross-document patterns |
| **Classic Microsoft GraphRAG** | Offline LLM extraction + Leiden communities + pre-summarization + Map-Reduce | Exceptional comprehensiveness/diversity on global queries; reusable multi-level summaries | Expensive offline build (often tens of millions of LLM tokens per 1M corpus tokens); frequent doc churn triggers costly re-clustering |
| **LightRAG (2024 follow-up)** | Extracts entities/relations into dual low-level (entity) & high-level (topic key) indexes without heavy community pre-summarization | Much lower build and incremental-update cost on evolving corpora | Weaker global structural aggregation than full Leiden hierarchical reports on massive static datasets |
| **LazyGraphRAG (later Microsoft iteration)** | Uses lightweight NLP noun-phrase co-occurrence graphs offline and defers LLM summarization to query time under a relevance budget | Near-vector-RAG offline indexing cost; zero wasted spend on unqueried corpus slices | Higher per-query dynamic compute; harder to meet strict sub-second latency targets |

**Three recurring production pitfalls:**
1. **Entity-aliasing fragmentation:** Extracting `PostgreSQL`, `Postgres`, `PG16`, and `orders-primary-db` as four separate nodes fractures what should be a single community. Mitigate with domain-tuned extraction prompts and post-extraction entity resolution.
2. **Deploying full GraphRAG on high-churn feeds:** Running full Leiden + community summarization on a ticketing stream receiving 5,000 updates a day causes runaway offline bills. Use hybrid retrieval for hot operational lookups and run GraphRAG over scheduled daily/weekly snapshots.
3. **Losing source grounding through stacked summaries:** Multi-layer summarization inevitably smooths out exact error codes, dates, and caveats. Always bind community claims back to underlying `Text Unit` IDs so users and agents can drill down to verbatim evidence.

## Historical contribution, modern engineering mapping, and neighboring readings

**GraphRAG's lasting contribution** is proving that **corpus topology is itself a first-class retrieval index**. By combining offline structural organization (knowledge graphs + hierarchical communities) with online compute orchestration (scored Map-Reduce), it unlocked a whole class of holistic analytical questions unreachable by chunk similarity—and catalyzed a vibrant wave of structured retrieval designs including LightRAG, HippoRAG, LazyGraphRAG, and agentic graph navigation.

In our v3 curriculum, GraphRAG maps directly into:
- [[rag/00-index|Reranking, Agentic RAG, and GraphRAG]]: choosing objectively among Hybrid RAG, Agentic RAG, GraphRAG, LightRAG, and query routers.
- [[knowledge-base-and-retrieval/00-index|Knowledge Bases, Chunking, and Vector Retrieval]]: foundational parsing, contextual chunking, BM25, and dense vector indexing.
- [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]: measuring faithfulness, citation grounding, comprehensiveness, and cost-latency trade-offs without getting fooled by verbose LLM judges.

**Relationship to neighboring readings:** [[13-memgpt-os-style-virtual-context-and-tiered-memory|MemGPT]] addresses **temporal, session-spanning memory** for a stateful agent, whereas GraphRAG addresses **spatial, corpus-spanning structure** over large document collections. Viewed through [[10-building-effective-agents-workflows-to-agents|Building Effective Agents]], classic GraphRAG is a deterministic offline-indexing plus online Map-Reduce **workflow**—one that modern agent architectures often expose as a specialized tool invoked selectively by a routing agent.

## Check that you can apply the mechanism

### 1. On a corpus of 600 incident postmortems, why does raising vector RAG's `top_k` from 5 to 50 and upgrading the embedding model still produce skewed answers to "What were the top four systemic weaknesses this year?"

<details>
<summary>Show Reference Answer & Explanation</summary>

The mismatch is structural rather than merely embedding quality:
1. An abstract query like "systemic architectural weaknesses" shares little direct lexical or semantic proximity with concrete postmortems describing `PgBouncer` saturation or `etcd` election jitter.
2. Even retrieving 50 chunks covers less than 3% of the corpus and preferentially pulls documents that happen to use abstract phrasing ("systemic", "weakness") rather than measuring cross-document frequency and entity co-occurrence across all 600 reports.
Answering corpus-wide aggregation questions requires global graph/community structure or full-corpus scanning, not local nearest-neighbor sampling.

</details>

### 2. Why does GraphRAG run hierarchical Leiden community detection (C0/C1/C2/C3) and summarize bottom-up instead of keeping a flat graph or a single community layer?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Why not a flat graph:** A million-token corpus produces tens of thousands of nodes and edges that cannot fit in a prompt and do not surface macro themes directly.
- **Why multiple hierarchy levels (C0–C3):** Different questions demand different cost-granularity trade-offs. Top tiers (C0/C1) contain few summaries for cheap, rapid macro overviews; lower tiers (C2/C3) preserve granular detail for deep investigations.
- **Why bottom-up summarization:** Coarse parent communities contain too many raw entities for one prompt. Summarizing leaf communities first and composing parent reports from child summaries respects finite attention budgets while preserving central cross-cutting themes.

</details>

### 3. During Global Search's Map phase, why shuffle community summaries before batching, and why require an explicit 0–100 helpfulness score on every intermediate point?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Shuffling before batching:** Without shuffling, topologically adjacent relevant communities often land inside the same batch, where output-length limits compress or drop critical evidence while unrelated batches waste compute. Random shuffling spreads relevant evidence evenly across parallel workers, raising overall recall.
2. **Mandatory 0–100 scoring:** Most communities in a large corpus are irrelevant to a given query. Without explicit scores, low-value filler floods the Reduce window and pushes out high-signal insights. Dropping `0`-scored points and sorting descending lets the Reduce step pack strictly the highest-value evidence within its token cap.

</details>

### 4. Your team runs a support platform ingesting 5,000 new customer tickets daily and must answer both "exact refund policy for order #9821" and "top recurring customer complaint themes this month." Would you deploy classic GraphRAG across the whole workload? What architecture would you build instead?

<details>
<summary>Show Reference Answer & Explanation</summary>

**No—do not run classic GraphRAG synchronously across high-churn operational data.** Re-running LLM extraction and Leiden clustering on 5,000 daily tickets drives up offline token spend and ingestion lag, while exact order/policy lookups are slower and pricier on GraphRAG than on hybrid search.

**Better routed hybrid architecture:**
1. **Hot-path local lookups:** Index tickets and policies in real time using **Hybrid Vector RAG (BM25 + dense vectors + reranker + metadata filters)** for sub-second, exact order and clause queries.
2. **Macro trend analytics:** Run scheduled daily/weekly batch snapshots using incremental graph indexing (or LightRAG / LazyGraphRAG) to generate thematic community reports serving leadership trend queries.
3. **Query router + provenance:** Route local vs. global queries to the matching backend, and keep every community trend linked back to verbatim ticket IDs for verification.

</details>

## Verified references

1. Darren Edge, Ha Trinh, Newman Cheng, Joshua Bradley, Alex Chao, Apurva Mody, Steven Truitt, Jonathan Larson. *From Local to Global: A Graph RAG Approach to Query-Focused Summarization*. arXiv:2404.16130, April 24, 2024. https://arxiv.org/abs/2404.16130
2. Microsoft Research. *GraphRAG Official Open-Source Repository & Documentation*. https://github.com/microsoft/graphrag
3. Zirui Guo, Lianghao Xia, Yanhua Yu, Tu Ao, Chao Huang. *LightRAG: Simple and Fast Retrieval-Augmented Generation*. arXiv:2410.05779, 2024. https://arxiv.org/abs/2410.05779

Previous: [[13-memgpt-os-style-virtual-context-and-tiered-memory|MemGPT]] · Next: [[15-deepseek-r1-incentivizing-reasoning-with-rl-and-grpo|DeepSeek-R1]] · Back to the [[index|landmark reading index]]
