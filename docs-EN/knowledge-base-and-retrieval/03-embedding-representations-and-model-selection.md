---
title: "Embedding Representations and Model Selection: Dense Vectors, Sparse Representations (BM25/SPLADE), and Matryoshka Compression"
tags:
  - ai-agent-engineer
  - embeddings
  - dense-vectors
  - bm25
  - splade
  - matryoshka
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 知识库与向量检索/03-Embedding表示与模型选型.md
translation_source_hash: e33dd6481c90fa3b5bfd4768b59769fe50b10f75f7e280d66d4e60e0b73870d6
translation_route: zh-CN/知识库与向量检索/03-Embedding表示与模型选型
translation_default_route: zh-CN/知识库与向量检索/03-Embedding表示与模型选型
---

# Embedding Representations and Model Selection: Dense Vectors, Sparse Representations (BM25/SPLADE), and Matryoshka Compression

> [!abstract] Core Mental Model
> - **Dense and sparse representations capture orthogonal retrieval signals**: Dense embeddings excel at paraphrases and cross-lingual semantics, while sparse representations (BM25 and neural sparse SPLADE) preserve exact vocabulary dimensions for rare error codes, SKUs, and statutory citations.
> - **Matryoshka Representation Learning (MRL) makes dimension truncation and funnel reranking standard practice**: MRL-trained models pack coarse semantics into leading dimensions, letting you truncate 3,072-d vectors down to 512-d or 256-d (and re-normalize!) for 6x–12x memory savings at minimal recall loss.
> - **Vector space contracts are strictly non-mixable**: Vectors from different models, revisions, truncation widths, or asymmetric prompt prefixes inhabit incompatible geometries—silently mixing them turns similarity scores into random noise.

> Sources verified: 2026-12-04. Embedding leaderboards (MTEB/MMTEB) and vendor model lines shift constantly; always decide via offline Recall@K / nDCG@K on your own golden set plus latency, language, and data-residency constraints.

## 1. The Problem & Intuition: "We Upgraded to the #1 MTEB Model—Why Did Recall Drop?"

Teams hit three classic traps when blindly chasing embedding leaderboards:

1. **Exact identifiers vanish into the dense bottleneck**: Searching `"ERR_INV_4092"` or `"SKU-900Pro"` pulls generic troubleshooting pages because compressing an entire paragraph into a fixed 1,024-d dense vector inevitably smooths away rare alphanumeric tokens.
2. **Missing asymmetric query prefixes**: Many modern bi-encoders (E5, BGE, Qwen-Embedding, Voyage, Gemini `task_type`) expect distinct query vs. passage prompts. Dropping the query prefix silently tanks MRR by 5–10 points.
3. **Cross-revision space contamination**: Gradually indexing new docs with `model-v2` alongside legacy `model-v1` vectors in the same collection computes dot products across unrelated coordinate systems—like subtracting miles from Celsius.

## 2. Comparing Three Text Representation Paradigms

```mermaid
flowchart LR
    Text["Input Retrieval Text\n(retrieval_text)"] --> Dense["1. Dense Embedding\nFixed-length float vector (256-3072 dims)\ne.g., [0.04, -0.18, ..., 0.22]"]
    Text --> BM25["2. Statistical Sparse (BM25 / FTS)\nVocab-space weights (TF saturation + IDF + length norm)\ne.g., {'err_4092': 6.4, 'retry': 1.8}"]
    Text --> SPLADE["3. Neural Sparse (SPLADE / BGE-M3 Sparse)\nLearned term expansion over vocab space\ne.g., {'err_4092': 3.2, 'conflict': 1.9, 'cas': 1.4}"]
    Dense --> Space["Vector Space Contract\n(model + rev + dim + metric + normalized)"]
    BM25 & SPLADE --> Inv["Inverted Index\nMillisecond exact-term lookups"]
```

### 1. Dense Vectors and Distance Metric Equivalence

When—and **only when**—both query and document vectors are strictly L2 unit-normalized ($\|\mathbf{u}\|_2 = \|\mathbf{v}\|_2 = 1$), cosine similarity, dot product, and squared Euclidean distance induce identical rankings:

$$\cos(\mathbf{u}, \mathbf{v}) = \mathbf{u} \cdot \mathbf{v} = 1 - \frac{1}{2}\|\mathbf{u} - \mathbf{v}\|_2^2$$

Using dot product on unit-normalized vectors avoids square roots and divisions at query time, maximizing SIMD throughput. Conversely, mixing unnormalized vectors breaks ranking silently—which is why [[knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py|Toy Vector Store]] rejects any write whose L2 norm deviates from 1.0 by more than $10^{-6}$ when `normalized=True`.

### 2. Sparse Representations: BM25 vs. Neural Sparse (SPLADE)

- **BM25**: Zero GPU cost, instant zero-shot handling of newly coined product codenames and error codes, 100% interpretable. Its weakness is **vocabulary mismatch** (searching "train fare reimbursement" misses a doc phrased as "rail travel expense settlement").
- **SPLADE (and BGE-M3 Lexical Weights)**: Projects text through a Transformer MLM head into a sparse vocabulary-sized positive vector (~100–250 non-zero terms out of 30K–250K). It preserves exact lexical weights while simultaneously activating learned semantic expansions ("rail", "ticket", "commute")—and still runs over fast inverted indexes!

| Dimension | Dense Embeddings | Statistical Sparse (BM25) | Neural Sparse (SPLADE / BGE-M3) |
| --- | --- | --- | --- |
| **Paraphrase & cross-lingual recall** | **Strongest** | Weak (exact lexical tokens) | Strong (learned term expansion) |
| **Exact error codes / SKUs / IDs** | Weak (information bottleneck) | **Strongest (zero loss)** | Strong (subject to tokenizer splits) |
| **Zero-shot coined terms (OOD)** | Moderate | **Strongest (no training needed)** | Moderate-strong |
| **Encoding & hosting cost** | Moderate (API or GPU) | **Lowest (CPU inverted index)** | Moderate (forward pass required) |
| **Best production role** | Primary semantic channel | Deterministic lexical baseline | High-precision learned sparse channel |

### 3. Matryoshka Representation Learning (MRL)

Standard embedding models spread information uniformly across all dimensions; slicing off the first 256 dimensions wrecks recall. **Matryoshka Representation Learning (MRL)** trains nested prefixes ($64, 128, 256, 512, \dots, d$) simultaneously under contrastive loss, packing the highest-leverage semantic signal into early coordinates.

Engineering payoffs:
1. **4x–12x memory savings**: Truncating 3,072-d `float32` (12 KB/vector) down to 512-d (2 KB/vector)—or 512 bytes with `int8` quantization—fits 10M chunks comfortably inside modest RAM budgets.
2. **Two-stage MRL funnel retrieval**: Index compact 256-d prefixes inside HNSW for ultra-fast Top-100 coarse recall, then rescore just those 100 candidates with full-dimensional vectors on disk/RAM to recover near-100% full-dimension accuracy.
3. **Mandatory re-normalization**: Always re-apply L2 normalization after slicing `vec[:k]`, because prefix sub-vectors have $\|\mathbf{v}_{[:k]}\|_2 < 1$ and uneven energy across documents.

## 3. Five-Point Model Selection Checklist

1. **Data residency & privacy**: Air-gapped or regulated corpora -> self-hosted open weights (BGE-M3, Qwen-Embedding, etc.); cloud-permissible -> evaluate managed APIs to skip GPU ops.
2. **Domain & language eval**: Benchmark shortlisted models on your own 200-query golden set (measuring Recall@10 and nDCG@10) rather than generic English MTEB averages.
3. **Context length limit**: Match model max sequence length (e.g., 8,192 tokens) to your chunk ceiling so long code blocks or parent chunks are never silently truncated.
4. **MRL & quantization compatibility**: Confirm native MRL and int8/binary quantization support if scaling beyond 1M chunks.
5. **Immutable `SpaceContract`**: Pin `model_name`, `model_revision`, `dimension`, `metric`, `normalized`, and prefixes into one versioned contract—any change triggers a clean blue-green index rebuild.

## 4. Code Practice: MRL Truncation, Re-Normalization, and Two-Stage Funnel Reranking

```python
from __future__ import annotations

from dataclasses import asdict, dataclass
import hashlib
import json
import math
from typing import Sequence


@dataclass(frozen=True)
class EmbeddingSpaceContract:
    """Immutable vector-space contract; any field change defines a brand-new space."""
    space_id: str
    model_name: str
    model_revision: str
    dimension: int
    metric: str                 # "cosine" | "dot" | "euclidean"
    normalized: bool
    supports_mrl: bool
    query_prefix: str = ""
    doc_prefix: str = ""

    def signature(self) -> str:
        raw = json.dumps(asdict(self), sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def l2_normalize(vec: Sequence[float]) -> tuple[float, ...]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0 or not math.isfinite(norm):
        raise ValueError("cannot normalize zero or non-finite vector")
    return tuple(v / norm for v in vec)


def truncate_mrl(
    full_vector: Sequence[float],
    target_dim: int,
    *,
    contract: EmbeddingSpaceContract,
) -> tuple[float, ...]:
    """Safely truncate an MRL-trained vector to target_dim and re-apply L2 normalization."""
    if not contract.supports_mrl:
        raise ValueError(f"model {contract.model_name} does not support Matryoshka truncation")
    if not 1 <= target_dim <= len(full_vector):
        raise ValueError(f"invalid target_dim {target_dim} for vector length {len(full_vector)}")
    sliced = full_vector[:target_dim]
    return l2_normalize(sliced) if contract.normalized else tuple(float(v) for v in sliced)


def funnel_rerank_mrl(
    query_full: Sequence[float],
    docs_full: dict[str, Sequence[float]],
    *,
    coarse_dim: int,
    coarse_k: int,
    final_k: int,
    contract: EmbeddingSpaceContract,
) -> list[tuple[str, float]]:
    """Two-stage MRL funnel: fast low-dim shortlist -> exact full-dim rescore."""
    q_coarse = truncate_mrl(query_full, coarse_dim, contract=contract)
    coarse_scores: list[tuple[float, str]] = []
    for doc_id, vec in docs_full.items():
        d_coarse = truncate_mrl(vec, coarse_dim, contract=contract)
        score = sum(a * b for a, b in zip(q_coarse, d_coarse, strict=True))
        coarse_scores.append((score, doc_id))
    coarse_scores.sort(key=lambda x: (-x[0], x[1]))
    shortlist = [doc_id for _, doc_id in coarse_scores[:coarse_k]]

    q_full_norm = l2_normalize(query_full)
    refined: list[tuple[float, str]] = []
    for doc_id in shortlist:
        d_full_norm = l2_normalize(docs_full[doc_id])
        score = sum(a * b for a, b in zip(q_full_norm, d_full_norm, strict=True))
        refined.append((round(score, 6), doc_id))
    refined.sort(key=lambda x: (-x[0], x[1]))
    return [(doc_id, score) for score, doc_id in refined[:final_k]]


if __name__ == "__main__":
    contract = EmbeddingSpaceContract(
        space_id="kb-prod-v2",
        model_name="mrl-multilingual-embed",
        model_revision="2026-10",
        dimension=8,
        metric="dot",
        normalized=True,
        supports_mrl=True,
        query_prefix="Instruct: Retrieve policy passages\nQuery: ",
    )
    q = [0.6, 0.5, 0.3, 0.2, 0.1, 0.05, 0.02, 0.01]
    docs = {
        "doc_a": [0.58, 0.52, 0.28, 0.19, 0.12, 0.04, 0.03, 0.02],
        "doc_b": [0.60, 0.48, 0.31, 0.20, -0.40, -0.30, -0.20, -0.10],
        "doc_c": [-0.5, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
    }
    print("Space signature:", contract.signature()[:16])
    print("MRL Funnel Top-2:", funnel_rerank_mrl(q, docs, coarse_dim=4, coarse_k=2, final_k=2, contract=contract))
```

## 5. Self-Check

1. **Why does truncating a non-MRL 1,536-d vector down to 256-d destroy recall, and why must you still re-normalize an MRL-trained vector after slicing?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Non-MRL models distribute information uniformly across all 1,536 dimensions, so keeping only the first 256 throws away ~83% of unranked signal. MRL explicitly trains nested prefixes to carry coherent coarse-to-fine semantics. Re-normalization after slicing is mandatory because the prefix sub-vector has norm strictly less than 1.0 (and varies per document); skipping re-normalization skews dot-product and L2 rankings toward documents with larger leading-prefix energy.

</details>

2. **Why pair BM25 or SPLADE sparse retrieval alongside even a frontier multilingual dense embedding model? Name two query patterns where dense vectors consistently struggle.**

<details>
<summary>Show Reference Answer & Explanation</summary>

Dense compression smooths away rare exact identifiers: (1) alphanumeric error codes (`ERR_CAS_4091`), SKUs (`SKU-7742B`), function names, and section numbers; (2) brand-new internal codenames or zero-shot domain terms never seen during pretraining. BM25 and SPLADE retain exact vocabulary inverted-index weights, complementing dense paraphrase recall cleanly.

</details>

3. **Why can't you index new documents with `embed-v2` into an existing `embed-v1` collection, and what is the safe migration procedure?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Different embedding models or revisions learn rotated, non-aligned latent coordinate systems; cosine or dot scores between `v1` and `v2` vectors are meaningless. Migrate via **blue-green space rebuild**: provision a new `space_id` contract, backfill all active documents from the authoritative source ledger while dual-writing incoming updates, verify offline golden-set metrics, atomically swap live reads, and then retire the legacy space.

</details>

## 6. Verified References

- Kusupati et al., [Matryoshka Representation Learning](https://arxiv.org/abs/2205.13147) (NeurIPS 2022)
- Formal et al., [SPLADE: Sparse Lexical and Expansion Model for First Stage Ranking](https://arxiv.org/abs/2107.05720) (SIGIR 2021)
- Muennighoff et al., [MTEB: Massive Text Embedding Benchmark](https://arxiv.org/abs/2210.07316)
- Robertson & Zaragoza, *The Probabilistic Relevance Framework: BM25 and Beyond* (2009)
