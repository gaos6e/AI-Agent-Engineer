---
title: "Capstone Project: End-to-End Verification of Chunking, Vector Storage, and Semantic Search"
tags:
  - ai-agent-engineer
  - chunking
  - vector-store
  - semantic-search
  - capstone
difficulty: intermediate
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 知识库与向量检索/07-综合实战-切分向量存储与语义检索验证.md
translation_source_hash: cd6068987b16701e210d4b8fc0ef8607342e0498cbdfe962f72f55c118a41a04
translation_route: zh-CN/知识库与向量检索/07-综合实战-切分向量存储与语义检索验证
translation_default_route: zh-CN/知识库与向量检索/07-综合实战-切分向量存储与语义检索验证
---

# Capstone Project: End-to-End Verification of Chunking, Vector Storage, and Semantic Search

> [!abstract] Core Mental Model
> - **Three zero-dependency offline labs cover every load-bearing layer of retrieval**: Structure-aware vs. fixed-window chunking (**32 tests**), contract-enforced vector storage (**41 tests**), and BM25 + Dense + RRF hybrid search auditing (**34 tests**)—totaling **107 deterministic unit tests**.
> - **Real production outages are codified as deterministic assertions**: From table rows detached from headers, to cross-tenant `point_id` hijacking and zombie tombstones, to verifying zero ACL violations across the entire hybrid candidate window.
> - **Honest scope boundary**: These labs deliberately use deterministic lexical units, fixture vectors, and exact scanning for 100% reproducible testing; Section 4 maps every component directly to its production counterpart.

## 1. Inventory of Bundled Offline Labs

All three standard-library Python suites live under `content/example-resources/en/knowledge-base-and-retrieval/examples/`:

| Lab Module | Source Files | Verified Engineering Invariants | Unit Tests |
| --- | --- | --- | --- |
| **Lab 1: Structure-Aware Chunking** | [[knowledge-base-and-retrieval/examples/chunking/chunking_lab.py\|chunking_lab.py]], [[knowledge-base-and-retrieval/examples/chunking/corpus.json\|corpus.json]], [[knowledge-base-and-retrieval/examples/chunking/queries.json\|queries.json]], [[knowledge-base-and-retrieval/examples/chunking/test_chunking_lab.py\|test_chunking_lab.py]] | Never merge across `source/revision/ACL/family`, 100% unit coverage validation, separate citable `text` vs. enriched `retrieval_text` (paths + headers), strategy-agnostic `(element_id, quote)` anchor evals | **32 tests** |
| **Lab 2: Strict-Contract Vector Store** | [[knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py\|toy_vector_store.py]], [[knowledge-base-and-retrieval/examples/vector_store/test_toy_vector_store.py\|test_toy_vector_store.py]] | Immutable `StoreContract` (dimension, metric, norm tolerance $10^{-6}$), disk-revision optimistic lock, source-CAS upserts, fenced `Tombstone` & `ResurrectionToken`, mandatory `tenant/ACL/status` pre-filtering + allow-listed filters | **41 tests** |
| **Lab 3: BM25 + Dense + RRF Hybrid Audit** | [[knowledge-base-and-retrieval/examples/semantic_search/toy_semantic_search.py\|toy_semantic_search.py]], [[knowledge-base-and-retrieval/examples/semantic_search/semantic-search-fixture.json\|semantic-search-fixture.json]], [[knowledge-base-and-retrieval/examples/semantic_search/test_toy_semantic_search.py\|test_toy_semantic_search.py]] | Shared security pre-filter, CJK-bigram BM25 + exact vector scoring, RRF fusion with per-channel `source_ranks`, graded Recall/MRR/nDCG, unanswerable abstention, zero `security_violations` across full candidate window | **34 tests** |

```mermaid
flowchart LR
    Lab1["Lab 1: chunking_lab.py (32 tests)\nElements -> Structure-Aware Chunks\n(chunk_id + retrieval_text + acl_snapshot)"] --> Lab2["Lab 2: toy_vector_store.py (41 tests)\nStoreContract + source-CAS\n+ Tombstone Fence + Tenant Pre-Filter"]
    Lab2 --> Lab3["Lab 3: toy_semantic_search.py (34 tests)\nBM25 + Dense + RRF (k=60)\n-> Recall / MRR / nDCG + Zero Violations"]
    Lab3 --> Next["Next Course: RAG\nCross-Encoder Reranking + Grounded Citations + Abstention"]
```

## 2. Step 1: Execute All 107 Bundled Offline Unit Tests

Run all three test suites from the repository root:

**Bash (macOS / Linux)**

```bash
python3 -m unittest discover -s "content/example-resources/en/knowledge-base-and-retrieval/examples/chunking" -v
python3 -m unittest discover -s "content/example-resources/en/knowledge-base-and-retrieval/examples/vector_store" -v
python3 -m unittest discover -s "content/example-resources/en/knowledge-base-and-retrieval/examples/semantic_search" -v
```

**PowerShell (Windows)**

```powershell
python -m unittest discover -s "content\example-resources\en\knowledge-base-and-retrieval\examples\chunking" -v
python -m unittest discover -s "content\example-resources\en\knowledge-base-and-retrieval\examples\vector_store" -v
python -m unittest discover -s "content\example-resources\en\knowledge-base-and-retrieval\examples\semantic_search" -v
```

Expect `Ran 32 tests ... OK`, `Ran 41 tests ... OK`, and `Ran 34 tests ... OK` (**107 tests total**).

## 3. Step 2: Run Each CLI and Audit the JSON Reports

### 3.1 Compare Structure-Aware vs. Fixed-Window Chunking

**Bash (macOS / Linux)**

```bash
python3 "content/example-resources/en/knowledge-base-and-retrieval/examples/chunking/chunking_lab.py"
```

**PowerShell (Windows)**

```powershell
python "content\example-resources\en\knowledge-base-and-retrieval\examples\chunking\chunking_lab.py"
```

Compare `strategies.structured` against `strategies.fixed_window` on `mean_anchor_recall_at_k`, `mrr`, `complete_evidence_case_rate`, `no_answer_accuracy`, and `cost.body_duplication_ratio`. Notice how every retrieved hit carries a deterministic `index_entry_id` binding `acl_snapshot_sha256`, `chunk_id`, `index_revision`, and `retrieval_sha256`.

### 3.2 Run the Contract-Enforced Vector Store Demo

**Bash (macOS / Linux)**

```bash
rm -f /tmp/aae_toy_store.json
python3 "content/example-resources/en/knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py" \
  --db /tmp/aae_toy_store.json demo
```

**PowerShell (Windows)**

```powershell
$dbPath = Join-Path $env:TEMP "aae_toy_store.json"
Remove-Item -Force -ErrorAction SilentlyContinue $dbPath
python "content\example-resources\en\knowledge-base-and-retrieval\examples\vector_store\toy_vector_store.py" `
  --db $dbPath demo
```

Inspect the JSON output:
1. `a-2-update` advances `r1 -> r2` via CAS (`updated`), and replaying the identical payload (`a-2-repeat`) returns idempotent `unchanged`.
2. Tenant `beta` stores vector `(1.0, 0.0)` matching the query with cosine `1.0`, yet never leaks into `alpha`'s search results.
3. Deleting `a-1` plants a persistent tombstone in `summary.tombstone_ids`, removing `a-1` from `alpha_after_delete` and fencing stale replays.

### 3.3 Run the Hybrid BM25 + Dense + RRF Evaluation Audit

**Bash (macOS / Linux)**

```bash
python3 "content/example-resources/en/knowledge-base-and-retrieval/examples/semantic_search/toy_semantic_search.py" \
  --top-k 3 --rank-window 5 --rrf-constant 60
```

**PowerShell (Windows)**

```powershell
python "content\example-resources\en\knowledge-base-and-retrieval\examples\semantic_search\toy_semantic_search.py" `
  --top-k 3 --rank-window 5 --rrf-constant 60
```

Review four fields in the audit JSON:
1. **`macro_metrics`**: Compare `bm25`, `dense`, and `hybrid_rrf` side by side on `recall`, `mrr`, and `ndcg`.
2. **`security_violations`**: Must be `[]` across the entire candidate window.
3. **`queries[].rankings.hybrid_rrf[].source_ranks`**: Shows exact per-channel rank contributions for every fused result.
4. **Unanswerable query handling**: Returns an empty list cleanly without distorting answerable macro averages.

## 4. Production Upgrade Roadmap

| Offline Teaching Lab | Production Replacement | Preserved Core Invariants |
| --- | --- | --- |
| `chunking_lab.py` regex lexical units | Exact model tokenizer (`tiktoken` / HuggingFace Tokenizer) | Never cross `source/revision/ACL/family`; separate `text` vs. `retrieval_text`; anchor-based evals |
| `toy_vector_store.py` JSON exact scan | PostgreSQL `pgvector` (RLS + iterative scan) or Qdrant (Tenant Payload Index + SQ8) | Immutable `StoreContract`, source-CAS, fenced tombstones, mandatory security pre-filters |
| `toy_semantic_search.py` toy BM25 + fixture vectors | OpenSearch/Elasticsearch/Tantivy BM25 (or SPLADE) + real multilingual MRL embeddings | Shared pre-filtering, RRF / dynamic-weighted fusion, zero candidate-window security violations |
| First-stage Top-K hybrid candidates | Hand off to [[rag/00-index\|RAG]] for cross-encoder reranking, citation grounding, and abstention | Offline Recall/MRR/nDCG regression gates in CI |

## 5. Self-Check

1. **Why does `chunking_lab.py`'s `validate_chunks` verify both 100% source-element lexical unit coverage AND strict `max_units` + `source/revision/acl` boundary adherence?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Together they prove **completeness and soundness**: 100% unit coverage guarantees off-by-one windowing bugs never silently drop trailing clauses or paragraphs, while boundary checks guarantee chunks never exceed embedding token limits (preventing silent truncation) and never mix differing source revisions or ACL domains inside one retrievable unit.

</details>

2. **In `toy_vector_store.py`, if a deleted `point_id` is legitimately restored later, why does `upsert` require BOTH a matching `ResurrectionToken(deleted_source_revision, delete_event_id)` AND a brand-new `source_revision`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Requiring the matching `ResurrectionToken` proves the caller explicitly acknowledges the prior deletion event—blocking uninformed stale queue retries from resurrecting deleted points. Requiring a brand-new `source_revision` prevents identity collision between the pre-deletion version and the restored revision in caches, citations, and audit logs.

</details>

3. **In `toy_semantic_search.py`, why does `hybrid_rrf` outperform both single channels across the fixture's semantic-paraphrase and exact-error-code queries?**

<details>
<summary>Show Reference Answer & Explanation</summary>

On semantic paraphrases with zero lexical overlap, BM25 scores zero while the dense channel puts the target doc at rank #1, letting RRF carry it into Top-K. On exact error-code queries where multiple troubleshooting docs tie closely in dense similarity, BM25 places the exact code match at rank #1, and RRF breaks the tie decisively—exploiting the orthogonal strengths of lexical and dense retrieval.

</details>

## 6. Verified References

- Bundled offline labs:
  - [[knowledge-base-and-retrieval/examples/chunking/chunking_lab.py|chunking_lab.py]]
  - [[knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py|toy_vector_store.py]]
  - [[knowledge-base-and-retrieval/examples/semantic_search/toy_semantic_search.py|toy_semantic_search.py]]
- Next course in the RAG track: [[rag/00-index|Reranking, Agentic RAG, and GraphRAG]]
