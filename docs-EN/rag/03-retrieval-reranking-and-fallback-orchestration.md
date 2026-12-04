---
title: "Retrieval, Reranking, and Fallback Orchestration"
tags:
  - AI-Agent-Engineer
  - rag
  - retrieval
  - reranking
  - rrf
aliases:
  - RAG Retrieval Orchestration
  - RAG Retrieval and Reranking
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
execution_verified: 2026-12-04
source_baseline:
  - DPR, BEIR, ColBERT, and Reciprocal Rank Fusion (RRF) seminal papers
  - OWASP RAG Security Cheat Sheet
  - Companion reranking lab (toy_reranker.py and 30 unit tests)
lang: en
translation_key: RAG/03-检索重排与降级编排.md
translation_source_hash: 7eac0e5f54fb116ccac49733212d653e9642c59ce41c5dacb705b4b1b7570aaf
translation_route: zh-CN/RAG/03-检索重排与降级编排
translation_default_route: zh-CN/RAG/03-检索重排与降级编排
---

# Retrieval, Reranking, and Fallback Orchestration

> [!abstract] Core Mental Model
> - **Stage 1 optimizes for Recall; Stage 2 optimizes for Precision**: fast BM25 and Bi-Encoder vector search pull the top 50–100 candidates from millions of chunks, while a Cross-Encoder or Late Interaction (ColBERT) reranker inspects fine-grained query-document interactions to push the exact answer into the top 5.
> - **Never add raw scores across heterogeneous retrievers**: BM25 might return `14.2` while cosine similarity returns `0.78`. Use **Reciprocal Rank Fusion (RRF)** to merge lists by rank without fragile score calibration.
> - **Hard authorization filtering happens before relevance scoring—and fallbacks may never bypass it**: enforce tenant, ACL, publication status, and effective dates at the search boundary. If the reranker times out or returns malformed output, fall back strictly to the first-stage order of the *same* authorized window.
> - **Treat rerankers as untrusted external dependencies**: validate output contracts strictly (exact candidate set, no duplicates, finite scores) and cap latency under an end-to-end budget.

## Problem & Intuition: Why Single-Stage Embedding Top-5 Misses the Real Answer

Consider a customer asking: "How long does an overseas order refund take when error code `E042` occurs?"

If you rely on a single Bi-Encoder vector index:
1. Bi-Encoders compress each passage into **one fixed-length vector** offline and the query into one vector online. Because query tokens and document tokens never attend to each other during encoding, exact identifiers like `E042` and subtle qualifiers ("overseas" vs. "domestic") wash out.
2. Top-3 gets filled with topically similar passages ("How to request a refund", "Domestic instant refund FAQ"), while the exact `E042` overseas refund clause sits at rank 8 and gets truncated away.
3. Conversely, relying solely on BM25 misses paraphrases like "when will the money return to my card?" that never mention the literal phrase "refund timeline."

The battle-tested production funnel solves both sides: **Hard Filtering -> Sparse + Dense Hybrid Recall -> RRF Fusion -> Bounded Reranking (Cross-Encoder / Late Interaction) -> Canonical Cap & Context Assembly**.

## Architecture & Mechanism: Two-Stage Funnel and Three Reranking Paradigms

```mermaid
flowchart LR
    Q["Trusted Identity + Query + as_of"] --> FLT["Hard Filter (Tenant / ACL / Status / Effective Dates)"]
    FLT --> BM25["Sparse Recall (BM25 Exact Terms & Codes)"]
    FLT --> DENSE["Dense Recall (Bi-Encoder Semantics)"]
    BM25 --> RRF["RRF Rank Fusion (Calibration-Free)"]
    DENSE --> RRF
    RRF --> WIN["Cap Bounded Rerank Window (Top-N, e.g. 30-50)"]
    WIN --> RR{"Reranker (Cross-Encoder / ColBERT) + Timeout & Output Contract"}
    RR -- "Valid output" --> CAP["Canonical Diversity Cap (max_per_canonical)"]
    RR -- "Timeout / Error / Malformed" --> FB["Safe Fallback: Same Authorized RRF Order (degraded=true)"]
    FB --> CAP
    CAP --> CTX["Top-K Evidence into Context Assembly (Lesson 04)"]
```

### 1. Reciprocal Rank Fusion (RRF) Math

Because retriever score scales are incomparable, RRF discards raw scores and combines rank positions $r_i(d)$ directly:

$$
\operatorname{RRF}(d) = \sum_{i \in \text{channels}} \frac{w_i}{k + r_i(d)}
$$

The classic smoothing constant is $k = 60$, preventing a single noisy rank-1 hit from overwhelming candidates ranked strongly across multiple channels. Tune channel weights $w_i$, $k$, and recall depth against local qrels rather than guessing.

### 2. Comparing Reranking Architectures

| Paradigm | Core Mechanism | Latency Profile | Precision Profile | Best Fit |
| --- | --- | --- | --- | --- |
| **Bi-Encoder (Stage 1 Recall)** | Encodes query and passage independently into single vectors; online ANN search | Ultra-fast (milliseconds across millions of chunks) | Weak token-level interaction; misses exact codes & negations | Stage-1 high-recall candidate generation (Top-50 to Top-200) |
| **Cross-Encoder Reranker** (e.g., BGE-Reranker, Cohere Rerank, Qwen3-Reranker) | Concatenates `[Query, Doc]` into a Transformer with **full cross-attention** | Linear in candidate window (typically 60–200 ms for Top-30) | Very high precision on qualifiers, negation, and exact matches | Default Stage-2 reranker for most production RAG pipelines |
| **Late Interaction (ColBERT / MaxSim)** | Precomputes compressed **per-token** doc embeddings offline; online MaxSim ($\sum_i \max_j q_i^\top d_j$) | Fast even over large candidate windows | Far stronger than single-vector Bi-Encoders; close to Cross-Encoders | High-throughput search, wide rerank windows (Top-200+), strict P99 budgets |
| **LLM Listwise / Pointwise Reranker** | Prompts a compact or reasoning LLM to rank a batch of passages with custom rules | Slow & expensive (hundreds of ms to seconds) | Can encode complex domain preferences (e.g., official rulings over blogs) | Offline curation, low-QPS legal/research tasks, or Agentic critique loops |

> [!important] The Recall Ceiling Law: Rerankers Cannot Invent Missing Evidence
> If the gold passage never enters `rerank_window` (`Recall@window == 0`), even the strongest Cross-Encoder yields `MRR == 0`. Always inspect `Recall@rerank_window` first, then measure net `MRR@k` and `nDCG@k` lift from reranking.

### 3. Hard Filtering, Third-Party Data Handling, and Safe Fallbacks

- **Enforce filters at the searchable set boundary**: push `tenant_id`, `subject_groups`, `status == "published"`, and half-open validity `[effective_from, effective_to)` into index metadata filters or isolated partitions—never fetch global top-k and post-filter. Re-verify `authorization_revision` before reranking and citation rendering.
- **Treat hosted reranker APIs as data processors**: transmit only minimal snippets already authorized for the caller under approved data-residency rules; never send unauthorized passages out for scoring only to discard them later.
- **Fallback Matrix (Graceful Degradation Without Compromising Safety)**:

| Failure Mode | Approved Fallback | Non-Negotiable Invariant |
| --- | --- | --- |
| Dense retrieval timeout | Continue with authorized sparse (BM25) channel only | Emit `degraded=true` and missing-channel metadata |
| Sparse retrieval failure | Continue with authorized dense channel only | Log elevated risk on exact-code queries |
| Reranker timeout / error / duplicate / missing / `NaN` ID | Fall back to Stage-1 RRF order over the **same authorized window** | Never widen ACLs or admit unauthorized candidates |
| All retrieval channels unavailable | Return explicit `dependency_unavailable` abstention | **Never** fall back to ungrounded parametric generation |

## Concrete Engineering Practice: RRF Fusion and the Safe Reranking Lab

### 1. Python 3.12+ RRF Fusion and Strict Reranker Output Contract

```python
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
import math
from typing import Mapping, Sequence


def reciprocal_rank_fusion(
    rankings: Mapping[str, Sequence[str]],
    *,
    weights: Mapping[str, float] | None = None,
    k: int = 60,
) -> list[tuple[str, float]]:
    """Merge multi-channel authorized candidates by rank without score calibration."""
    scores: dict[str, float] = defaultdict(float)
    first_seen: dict[str, int] = {}
    order = 0
    for channel, doc_ids in rankings.items():
        weight = (weights or {}).get(channel, 1.0)
        for rank_idx, doc_id in enumerate(doc_ids, start=1):
            if doc_id not in first_seen:
                first_seen[doc_id] = order
                order += 1
            scores[doc_id] += weight / (k + rank_idx)
    # Break score ties deterministically by first-seen position
    return sorted(scores.items(), key=lambda kv: (-kv[1], first_seen[kv[0]]))


@dataclass(frozen=True, slots=True)
class RerankScore:
    candidate_id: str
    score: float


def validate_rerank_output(
    raw_scores: Sequence[RerankScore],
    expected_ids: Sequence[str],
) -> list[str]:
    """Validate reranker output strictly: exact set match, no duplicates, finite scores."""
    expected_set = set(expected_ids)
    seen: set[str] = set()
    valid: list[RerankScore] = []
    for item in raw_scores:
        if item.candidate_id not in expected_set:
            raise ValueError(f"Unknown candidate_id from reranker: {item.candidate_id!r}")
        if item.candidate_id in seen:
            raise ValueError(f"Duplicate candidate_id from reranker: {item.candidate_id!r}")
        if not math.isfinite(item.score):
            raise ValueError(f"Non-finite rerank score for {item.candidate_id!r}")
        seen.add(item.candidate_id)
        valid.append(item)
    if seen != expected_set:
        missing = sorted(expected_set - seen)
        raise ValueError(f"Reranker omitted candidates: {missing}")

    # Preserve original Stage-1 order on exact score ties
    orig_pos = {cid: idx for idx, cid in enumerate(expected_ids)}
    valid.sort(key=lambda item: (-item.score, orig_pos[item.candidate_id]))
    return [item.candidate_id for item in valid]
```

### 2. Hands-On Lab: Run the Safe Reranking Sandbox (30 Unit Tests)

The migrated reranking lab lets you execute and inspect the entire orchestration boundary offline: **hard filtering (tenant / ACL / half-open effective dates) -> bounded window -> transparent rule scoring & strict output validation -> `max_per_canonical` diversity cap -> timeout/error/empty/malformed fallback -> graded MRR / Precision / nDCG metrics**:

| File | Responsibility |
| --- | --- |
| [[rag/examples/reranking/toy_reranker.py\|toy_reranker.py]] | Deterministic, contract-checked reranking adapter with five failure-injection modes and protected audit output |
| [[rag/examples/reranking/reranker-fixture.json\|reranker-fixture.json]] | 9 candidates, graded qrels, 3 `must_not_return` negatives (wrong tenant / expired / ACL denied), and `authorization_revision` |
| [[rag/examples/reranking/test_toy_reranker.py\|test_toy_reranker.py]] | **30 unit tests** verifying tokenization, output contract rejections, half-open dates, safe fallbacks, and security invariants |

Run from the repository root (zero external dependencies, no `.pyc` files):

**Bash (macOS / Linux):**

```bash
export PYTHONDONTWRITEBYTECODE=1
RR_SCRIPT="content/example-resources/en/rag/examples/reranking/toy_reranker.py"
RR_DIR="content/example-resources/en/rag/examples/reranking"

# 1. Normal reranking: observe MRR / nDCG lift and hard blocking of 3 denied/expired docs
python3 -B -W error "$RR_SCRIPT"

# 2. Inject timeout & malformed output failures: confirm safe fallback to Stage-1 authorized order
python3 -B -W error "$RR_SCRIPT" --failure-mode timeout
python3 -B -W error "$RR_SCRIPT" --failure-mode malformed

# 3. Run all 30 reranking tests in normal and -O optimized modes
python3 -B -W error -m unittest discover -s "$RR_DIR" -p "test_toy_reranker.py" -v
python3 -O -B -W error -m unittest discover -s "$RR_DIR" -p "test_toy_reranker.py" -v
```

**PowerShell (Windows):**

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
$rrScript = '.\content\example-resources\en\rag\examples\reranking\toy_reranker.py'
$rrDir = '.\content\example-resources\en\rag\examples\reranking'

# 1. Normal reranking: observe MRR / nDCG lift and hard blocking of 3 denied/expired docs
python -B -W error $rrScript

# 2. Inject timeout & malformed output failures: confirm safe fallback to Stage-1 authorized order
python -B -W error $rrScript --failure-mode timeout
python -B -W error $rrScript --failure-mode malformed

# 3. Run all 30 reranking tests in normal and -O optimized modes
python -B -W error -m unittest discover -s $rrDir -p 'test_toy_reranker.py' -v
python -O -B -W error -m unittest discover -s $rrDir -p 'test_toy_reranker.py' -v
```

Next, compare `reranker_error` (safe fallback to fused order) against `retrieval_error` (explicit abstention, zero parametric guessing) in Lesson 08's [[rag/08-project-offline-cited-qa|Offline Cited QA project]]:

**Bash (macOS / Linux):**

```bash
SCRIPT="content/example-resources/en/rag/examples/offline_cited_qa.py"
FIXTURE="content/example-resources/en/rag/examples/rag-fixture.json"
python3 -B "$SCRIPT" --fixture "$FIXTURE" inspect --query-id Q-refund --failure reranker_error --operator-view
python3 -B "$SCRIPT" --fixture "$FIXTURE" inspect --query-id Q-refund --failure retrieval_error --operator-view
```

**PowerShell (Windows):**

```powershell
$script = '.\content\example-resources\en\rag\examples\offline_cited_qa.py'
$fixture = '.\content\example-resources\en\rag\examples\rag-fixture.json'
python -B $script --fixture $fixture inspect --query-id Q-refund --failure reranker_error --operator-view
python -B $script --fixture $fixture inspect --query-id Q-refund --failure retrieval_error --operator-view
```

## Engineering Tradeoffs & Common Pitfalls

| Tuning Dimension | Common Mistake | Recommended Practice |
| --- | --- | --- |
| **Rerank window size** | Feeding Top-200 straight into a Cross-Encoder, pushing P95 past 1.2 s | Benchmark your latency/nDCG knee: Top-25 to Top-50 captures 90%+ of lift; evaluate ColBERT if you truly need wider windows |
| **Single-doc domination** | Letting 5 overlapping chunks from one long FAQ fill all top-5 slots | Enforce `max_per_canonical` (e.g., 1–2 chunks per canonical document) so diverse independent sources fill remaining slots |
| **End-to-end latency budget** | Giving every parallel branch independent long timeouts and retries | Budget a total deadline (e.g., 2.0 s: routing 150 ms + parallel recall 350 ms + rerank 250 ms + assembly 100 ms + generation 900 ms + 250 ms margin) and degrade cleanly when a stage expires |
| **Semantic / candidate cache** | Keying caches purely by normalized query text | Bind every cache entry to `tenant_id`, `authorization_revision`, `index_generation`, and route; invalidate immediately on revocations |

**Common Pitfalls**:
- **Post-filtering global top-k**: if 18 of the top 20 global hits belong to restricted departments, regular users are left with 2 noisy hits and a potential existence side channel.
- **Trusting raw reranker payloads blindly**: hosted rerankers can occasionally drop IDs, duplicate indices, or emit `NaN` on truncated batches; without `validate_rerank_output()`, silently corrupted rankings slip into generation.
- **Ignoring multilingual & code tokenization**: whitespace-only tokenizers break CJK strings and full-width error codes (like `Ｅ０４２`); `toy_reranker.py` shows how NFKC normalization + CJK bigrams stabilize lexical matching.

## Self-Check Exercises

1. **Why must tenant, ACL, and validity filters execute before Stage-1 scoring instead of filtering out unauthorized chunks after Cross-Encoder reranking?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Three critical reasons: first, **recall collapse**—unauthorized documents crowd out the finite top-k/rerank window, starving legitimate users of evidence; second, **data exfiltration**—post-filtering sends unauthorized text to external reranker APIs before discarding it; third, **side-channel leakage**—rank shifts, cache entries, and debug traces leak the existence of restricted files.
   </details>

2. **What mathematical ceiling does Stage-1 `Recall@window` place on a Cross-Encoder reranker, and which layer should you inspect first when end-to-end MRR drops?**
   <details><summary>Show Reference Answer & Explanation</summary>
   A reranker can only permute candidates already present in `rerank_window`; it can never recover a gold passage that was never retrieved, so final `Recall@k` and `MRR` are strictly bounded above by `Recall@rerank_window`. Always check whether the gold chunk entered the candidate window first: if absent, fix chunking, embeddings, BM25, or query rewriting; if present but pushed down, debug reranker truncation, model revision, or hard negatives.
   </details>

3. **Compare Cross-Encoder, Late Interaction (ColBERT), and RRF: what distinct problem does each solve, and why do production stacks frequently chain RRF into a Cross-Encoder?**
   <details><summary>Show Reference Answer & Explanation</summary>
   - **RRF** merges incompatible score scales (e.g., BM25 + dense cosine) at near-zero compute cost to produce one high-recall candidate list.
   - **Cross-Encoder** supplies full query-document token cross-attention to judge exact qualifiers, negations, and relevance over a small window (Top-30 to Top-50).
   - **Late Interaction (ColBERT)** precomputes per-token vectors and computes fast online MaxSim, hitting a sweet spot when wide candidate windows or strict tail latencies make Cross-Encoders too slow.
   Chaining RRF -> Cross-Encoder captures both lexical precision and semantic breadth while keeping expensive cross-attention strictly bounded.
   </details>

4. **Why is falling back to the authorized Stage-1 RRF order usually preferable to returning empty on a reranker timeout, whereas total retrieval failure must trigger explicit abstention instead of ungrounded LLM generation?**
   <details><summary>Show Reference Answer & Explanation</summary>
   A reranker is a precision booster, not a security gate: when it times out, the pre-filtered RRF window still holds authorized, relevant evidence, so falling back with `degraded=true` preserves availability safely. When *all* retrieval fails, however, the generator has zero current evidence—allowing free-form generation invites stale parametric hallucinations, so failing closed with `dependency_unavailable` is mandatory.
   </details>

5. **Why does `toy_reranker.py` model effective validity as a half-open interval `[effective_from, effective_to)`? If a policy has `effective_to == as_of`, is it eligible?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Half-open intervals `[effective_from, effective_to)` let sequential policy revisions meet cleanly with zero overlap and zero gap: revision v1 `[2025-01-01, 2026-01-01)` expires at the exact instant revision v2 `[2026-01-01, null)` activates. When `effective_to == as_of`, the old document is strictly `expired` and ineligible, preventing transition-day dual-policy conflicts.
   </details>

## Next Step

Ranked candidates still cannot be dumped raw into a prompt. Continue to [[rag/04-context-selection-and-assembly|Context Selection and Assembly]] to handle token budgets, canonical deduplication, neighbor expansion, conflicts, and prompt-injection isolation.

## Verified References

- Karpukhin et al. (2020), [Dense Passage Retrieval for Open-Domain Question Answering](https://arxiv.org/abs/2004.04906)
- Khattab & Zaharia (2020), [ColBERT: Efficient and Effective Passage Search via Contextualized Late Interaction over BERT](https://arxiv.org/abs/2004.12832)
- Thakur et al. (2021), [BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models](https://arxiv.org/abs/2104.08663)
- Cormack, Clarke & Büttcher (2009), [Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf)
- [OWASP RAG Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html)
