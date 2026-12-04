---
title: "Vector Database Internals and Index Tradeoffs: HNSW, IVF, PQ Quantization, and Filtered Recall Collapse"
tags:
  - ai-agent-engineer
  - vector-database
  - hnsw
  - ivf
  - quantization
  - filtered-search
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 知识库与向量检索/05-向量数据库内核与索引取舍.md
translation_source_hash: eee674035beb6909c8dbc6eeb87e1fbd465be0fc507e9a8d1f9acb625b7f36fe
translation_route: zh-CN/知识库与向量检索/05-向量数据库内核与索引取舍
translation_default_route: zh-CN/知识库与向量检索/05-向量数据库内核与索引取舍
---

# Vector Database Internals and Index Tradeoffs: HNSW, IVF, PQ Quantization, and Filtered Recall Collapse

> [!abstract] Core Mental Model
> - **Exact Flat scan is often the fastest, 100%-recall winner under ~50K vectors**: Adopt approximate nearest-neighbor (ANN) indexes only once corpus size pushes exact latency past your SLA, trading a controlled 1%–5% recall margin for 100x–1000x throughput.
> - **HNSW wins sub-15ms latency at high RAM cost, IVF/DiskANN wins memory efficiency at massive scale, and quantization (SQ/PQ/BQ) tames RAM bills**: Always calculate `vectors × dims × bytes + graph edges` before provisioning hardware.
> - **Filtered recall collapse (Post-Filtering) is the #1 multi-tenant RAG outage pattern**: When `tenant_id` and `acl` leave only 1% of the corpus eligible, post-filtering returns empty results while naive pre-filtering disconnects the HNSW graph. Production systems rely on **Filter-Aware HNSW (ACORN / iterative scan), Tenant Partitioning, and low-cardinality exact fallback**.

## 1. The Problem & Intuition: "Why Did Adding `tenant_id` and `acl` Filters Empty Our Search Results?"

A team launched a 5M-chunk multi-tenant vector index serving 200 customers. Global unfiltered HNSW tests scored **98% Recall@10** at 8 ms P99. The moment live multi-tenant traffic hit, smaller customers (each owning ~0.3% of the corpus) got **0 to 2 hits per query** even when searching verbatim phrases!

That textbook outage is **Filtered Recall Collapse**. Understanding index internals, quantization math, and filter execution plans prevents it permanently.

## 2. Inside Three Index Engines: Flat, IVF, and HNSW

```mermaid
flowchart TB
    Query["Query Vector q + Filter Predicate F"] --> Choice{"Eligible Pool Size & Latency SLA"}
    Choice -- "Eligible Pool <= 20,000 Vectors" --> Flat["1. Exact Flat Scan\n100% Recall / Few ms via SIMD / Zero Graph Overhead"]
    Choice -- "10M to 1B+ / RAM-Constrained" --> IVF["2. Inverted File (IVF / DiskANN)\nProbe nearest nprobe cluster centroids -> Scan bucket members"]
    Choice -- "100K to 10M+ / Sub-15ms P99" --> HNSW["3. Hierarchical Navigable Small World (HNSW)\nSparse top-layer jumps -> Dense bottom-layer greedy walk"]
    IVF & HNSW --> Quant["Optional Compression: SQ8 (4x) / PQ (8x-32x) / BQ (32x)\n+ Full-Precision Oversampling Rescore"]
```

### 1. Exact Flat Scan

Computes exact dot products over all eligible vectors. With modern AVX-512 / NEON SIMD instructions, scanning 20,000 1,024-d `float32` vectors in RAM takes just **~3–6 ms**, delivering **100% recall**, zero index build overhead, and immunity to arbitrary SQL/ACL filters.

### 2. IVF (Inverted File Index)

Partitions vectors offline via k-means into `nlist` clusters ($\approx \sqrt{N}$ to $4\sqrt{N}$). At query time, probe the closest `nprobe` buckets. Tiny memory overhead makes IVF-PQ ideal for hundred-million-scale indexes, though skewed clusters and boundary queries require careful `nprobe` tuning and periodic centroid retraining.

### 3. HNSW (Hierarchical Navigable Small World)

The workhorse behind Qdrant, pgvector, Milvus, and Weaviate—analogous to flights -> high-speed rail -> subway -> walking:
- **`M` (max edges per node, typically 16–32)**: Higher `M` preserves graph connectivity under filtering at higher RAM/build cost.
- **`efConstruction` (build-time candidate beam, typically 100–256)**: Higher yields better graph recall without raising online latency.
- **`efSearch` (query-time beam width, typically 64–256)**: **Tunable per request**—raise it dynamically on selective filtered queries.
- **RAM reality**: Both vectors and adjacency lists must stay resident in memory (~6.5–7.5 GB for 1M × 1,536-d `float32` at `M=16`).

## 3. Quantization RAM Budget: Float32 vs. SQ8 vs. PQ vs. Binary (BQ)

Pair compressed in-RAM ANN search with **Oversampling + Disk Full-Precision Rescoring** (fetch top-$3K$ quantized candidates, rescore with exact `float32`/`float16` vectors from NVMe/page cache) to recover 98%+ recall at a fraction of the RAM bill:

| Mode | Compression | 1M × 1,536-d Vectors | Mechanism & Tradeoff | Best Fit |
| --- | --- | --- | --- | --- |
| **Float32** | 1x | ~5.72 GB | Exact unquantized floats | <500K corpora or disk rescoring tier |
| **SQ8 (`int8`)** | **4x** | ~1.43 GB | Linear scalar mapping to `[-128, 127]`; <1% recall loss | **Default production compression sweet spot** |
| **PQ (Product Quantization)** | **8x–32x** | ~0.18–0.72 GB | Splits vector into sub-vectors coded by k-means codebooks; needs training & oversampling rescore | 100M+ ultra-compact IVF-PQ clusters |
| **BQ (1-bit Binary)** | **32x** | ~0.18 GB | Sign bit per dim; shines on high-dim ($\ge 1024$) centered embeddings with 4x oversampling rescore | Massive scale & ColPali multi-vector corpora |

## 4. Deep Dive: Pre-Filtering vs. Post-Filtering vs. Single-Stage Filter-Aware Search

Suppose a tenant + ACL filter matches **1% (10,000 of 1M)** vectors (`selectivity = 0.01`):

```mermaid
flowchart LR
    subgraph Post["A: Post-Filtering (Broken!)"]
        P1["Global HNSW Top-20"] --> P2["Apply tenant & acl (1% pass)"] --> P3["0-1 hits left! Recall Collapse"]
    end
    subgraph NaivePre["B: Naive Pre-Filtering (Broken Graph!)"]
        N1["Bitmap filter 1% eligible IDs"] --> N2["Walk HNSW skipping 99% neighbors"] --> N3["Disconnected graph -> Local dead ends!"]
    end
    subgraph Modern["C: Modern Adaptive Engine"]
        M1{"Estimate Selectivity s"} -- "Very Low (<10K-20K matches)" --> M2["Bitmap + SIMD Exact Scan (100% Recall!)"]
        M1 -- "Medium (1%-20%)" --> M3["Filter-Aware HNSW (ACORN / Iterative Scan) or Tenant Partitioning"]
        M1 -- "High (>50%)" --> M4["Single-Stage Walk + Boosted efSearch"]
    end
```

Modern engines (Qdrant, pgvector 0.8+, Milvus, ACORN) prevent collapse via three complementary mechanisms:
1. **Tenant Partitioning** (`is_tenant=true` / Partition Keys): Builds dedicated connected HNSW subgraphs per tenant so tenants never disconnect each other.
2. **Filter-Aware Traversal & Iterative Scans** (ACORN / `pgvector` `hnsw.iterative_scan`): Traverses ineligible "bridge" nodes to keep graph navigation connected while admitting only eligible nodes into the result heap.
3. **Exact Scan Fallback**: When the metadata bitmap shows fewer than ~10K–20K eligible vectors, skip the graph entirely and run an exact SIMD scan for guaranteed 100% recall.

## 5. Code Practice: Simulating Filtered Recall Collapse + HNSW RAM Estimator

```python
from __future__ import annotations

from dataclasses import dataclass
import math
import random


def random_unit_vec(rng: random.Random, dim: int) -> tuple[float, ...]:
    raw = [rng.gauss(0.0, 1.0) for _ in range(dim)]
    norm = math.sqrt(sum(x * x for x in raw))
    return tuple(x / norm for x in raw)


def dot(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    return sum(x * y for x, y in zip(a, b, strict=True))


def simulate_filtered_recall_collapse(
    *,
    num_docs: int = 4000,
    selectivity: float = 0.01,
    top_k: int = 10,
    post_fetch_multiplier: int = 3,
    dim: int = 32,
    seed: int = 42,
) -> dict[str, float | int]:
    """Demonstrate Post-Filtering collapse vs. Exact Pre-Filtering at 1% tenant selectivity."""
    rng = random.Random(seed)
    docs = [
        (f"d_{i}", i < int(num_docs * selectivity), random_unit_vec(rng, dim))
        for i in range(num_docs)
    ]
    query = random_unit_vec(rng, dim)

    eligible = [(dot(query, v), did) for did, ok, v in docs if ok]
    eligible.sort(reverse=True)
    true_set = {did for _, did in eligible[:top_k]}

    global_ranked = [(dot(query, v), did, ok) for did, ok, v in docs]
    global_ranked.sort(reverse=True)
    post_candidates = [
        did for _, did, ok in global_ranked[: top_k * post_fetch_multiplier] if ok
    ][:top_k]

    recall = len(true_set.intersection(post_candidates)) / max(1, len(true_set))
    return {
        "eligible_count": len(eligible),
        "requested_top_k": top_k,
        "post_filter_returned": len(post_candidates),
        "post_filter_recall_at_k": round(recall, 4),
        "pre_filter_recall_at_k": 1.0,
    }


@dataclass(frozen=True)
class IndexMemoryEstimate:
    vectors_gb: float
    hnsw_graph_gb: float
    total_ram_gb: float


def estimate_hnsw_ram_gb(
    *,
    num_vectors: int,
    dim: int,
    m: int = 16,
    quantization: str = "float32",    # "float32" | "sq8" | "binary"
    overhead_factor: float = 1.25,
) -> IndexMemoryEstimate:
    """Estimate resident RAM (vectors + HNSW adjacency lists + metadata overhead)."""
    bytes_per_vec = {"float32": dim * 4, "sq8": dim * 1, "binary": math.ceil(dim / 8)}[quantization]
    graph_bytes_per_vec = m * 2 * 6
    gb = 1024 ** 3
    vec_gb = (num_vectors * bytes_per_vec) / gb
    graph_gb = (num_vectors * graph_bytes_per_vec) / gb
    return IndexMemoryEstimate(
        vectors_gb=round(vec_gb, 2),
        hnsw_graph_gb=round(graph_gb, 2),
        total_ram_gb=round((vec_gb + graph_gb) * overhead_factor, 2),
    )


if __name__ == "__main__":
    print("Recall collapse demo (1% selectivity):", simulate_filtered_recall_collapse())
    for q in ("float32", "sq8", "binary"):
        print(f"5M x 1536d HNSW ({q}):", estimate_hnsw_ram_gb(num_vectors=5_000_000, dim=1536, quantization=q))
```

## 6. Self-Check

1. **An engineer spends a week tuning HNSW `M`, `efConstruction`, and PQ quantization for an internal knowledge base containing 18,000 chunks (1,024-d `float32`). What feedback would you give in design review?**

<details>
<summary>Show Reference Answer & Explanation</summary>

18,000 × 1,024-d `float32` vectors occupy only ~70 MB of RAM. A SIMD exact Flat scan finishes in ~2–5 ms with **100% exact recall**, zero quantization loss, zero graph memory, and immunity to complex ACL filters. Ship exact search first and introduce HNSW + SQ8 only once corpus growth or measured P99 latency justifies approximate indexing.

</details>

2. **At 1% tenant selectivity over 1M vectors, why do both naive Post-Filtering and naive HNSW Pre-Filtering suffer recall collapse, and how do modern engines fix both?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Post-filtering drops ~99% of global Top-K hits, starving the result pool. Naive pre-filtering blocks traversal across the 99% ineligible neighbors, fracturing the remaining 1% into disconnected islands and trapping greedy search in dead ends. Modern engines combine **Tenant Partitioning** (per-tenant connected subgraphs), **Filter-Aware traversal / iterative scans** (traversing bridge nodes without emitting them), and **exact SIMD fallback** whenever the bitmap shows a small eligible cardinality.

</details>

3. **When deploying Binary Quantization (BQ) or Product Quantization (PQ), what query-time technique recovers 95%–98%+ Recall@10 while keeping RAM tiny?**

<details>
<summary>Show Reference Answer & Explanation</summary>

**Oversampling + full-precision rescoring**: query the compressed in-RAM ANN index for `oversampling × top_k` candidates (e.g., top-40 or top-80), read original `float32`/`float16` vectors for only those candidates from NVMe/page cache, and recompute exact similarity to select the final Top-K—adding ~1–3 ms latency while erasing nearly all quantization ranking error.

</details>

## 7. Verified References

- Malkov & Yashunin, [Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs](https://arxiv.org/abs/1603.09320) (TPAMI 2018)
- Patel et al., [ACORN: Performant and Predicate-Agnostic Search Over Vector Embeddings and Structured Data](https://arxiv.org/abs/2403.04871) (SIGMOD 2024)
- Qdrant Documentation, [Quantization](https://qdrant.tech/documentation/guides/quantization/) and [Filterable HNSW](https://qdrant.tech/articles/filtrable-hnsw/)
- pgvector Documentation, [HNSW & Iterative Index Scans](https://github.com/pgvector/pgvector)
