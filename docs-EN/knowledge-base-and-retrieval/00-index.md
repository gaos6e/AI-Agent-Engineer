---
title: "Knowledge Bases, Chunking, and Vector Retrieval Learning Path"
tags:
  - ai-agent-engineer
  - knowledge-base
  - chunking
  - embeddings
  - vector-search
  - learning-path
aliases:
  - Knowledge Bases, Chunking, and Vector Retrieval
  - Vector Retrieval Learning Roadmap
difficulty: intermediate
estimated_hours: "12-16"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_stage: "3. Data Engineering & Modern RAG"
ai_learning_order: 22
ai_learning_schema: 2
ai_learning_id: chunking-embedding-retrieval
ai_learning_domain: rag-and-knowledge
ai_learning_catalog_order: 2200
ai_learning_hard_prerequisites:
  - data-and-document-engineering
ai_learning_track_rag_order: 320
ai_learning_track_rag_kind: core
lang: en
translation_key: 知识库与向量检索/00-目录.md
translation_source_hash: 90d2266cf2f66ecbc5a090ab8c17a713f747d8a9cbfd22b483cf898aa33488ca
translation_route: zh-CN/知识库与向量检索/00-目录
translation_default_route: zh-CN/知识库与向量检索/00-目录
---

# Knowledge Bases, Chunking, and Vector Retrieval

> [!abstract] Core Mental Model
> - **Recall sets the hard ceiling for every RAG system**: If chunking destroys context, post-filtering collapses candidate pools, or pure dense search misses exact error codes, even the smartest downstream reasoning model cannot recover missing evidence.
> - **Decouple `retrieval_text` from citable source `body`**: Inject heading paths, table headers, and document-level context (via parent-child chunks or Anthropic Contextual Retrieval) into the retrieval representation while keeping citable spans verbatim and strictly fenced within source/ACL boundaries.
> - **Modern retrieval combines multi-representation hybrid search with late interaction**: Balancing BM25/SPLADE sparse signals, Matryoshka dense vectors, ColBERT/ColPali visual retrieval, and Pre-Filtering ANN internals lets you engineer deliberately across recall, RAM footprint, and P99 latency.

> Sources verified: 2026-12-04. Embedding leaderboards and vector database offerings evolve quickly; this course emphasizes enduring information architecture, chunking invariants, representation theory, ANN index internals (HNSW/IVF/PQ), and RRF hybrid fusion engineering.

## Why Retrieval Engineering Is the Engine Room of Modern RAG

Once [[data-and-document-engineering/00-index|Data Engineering and Document Parsing]] delivers clean structural elements, turning them into a millisecond-scale, high-recall knowledge base involves far more than "split every 500 chars -> call embedding API -> insert." Four classic production retrieval failures live right here:

1. **Context-orphaned chunks**: `"That rate rose 3% YoY"` becomes a standalone chunk detached from company name, fiscal year, and business unit—invisible to semantic search.
2. **Filtered recall collapse (Post-Filtering)**: Pulling global Top-20 from HNSW and then filtering by `tenant_id` and `acl` discards 19 unauthorized candidates and hands the LLM a single irrelevant stub.
3. **Dense blind spots on exact symbols**: Queries for `ERR_409_CAS_CONFLICT` or part number `SKU-88412-B` return generic troubleshooting guides because dense encoders smooth away rare exact identifiers.
4. **Visual information loss**: Slide decks, financial charts, and diagrams lose crucial layout semantics when flattened to plain text, calling for multi-vector visual retrieval such as ColPali.

## Course Architecture Overview

```mermaid
flowchart LR
    IR["Parsed Structural IR\n(Data & Document Engineering)"] --> IA["1. Information Architecture & ACLs (01)\n(Doc Trees + Metadata Schema + Tenant Fencing)"]
    IA --> Chunk["2. Modern Chunking Strategies (02)\n(Structure-Aware / Parent-Child / Contextual Retrieval)"]
    Chunk --> Rep
    subgraph Rep["3. Multi-Representation Encoding (03 & 04)"]
        Dense["Dense Vectors + Matryoshka MRL (03)"]
        Sparse["Sparse Search BM25 / SPLADE (03)"]
        Late["Late Interaction ColBERT / ColPali (04)"]
    end
    Rep --> VDB["4. Vector DB Internals & Filtering (05)\n(HNSW / IVF / PQ / Pre- vs. Post-Filtering)"]
    VDB --> Hybrid["5. Hybrid Retrieval & Fusion (06)\n(BM25 + Dense Recall / RRF / Weight Tuning)"]
    Hybrid --> Next["Downstream: Reranking, Citations & Agentic RAG\n(RAG Course)"]
    Lab["Capstone: 107-Test Offline Verification Suite (07)"] --> Chunk
    Lab --> VDB
    Lab --> Hybrid
```

## Course Roadmap

| # | Lesson | Core Engineering Focus | Est. Time | Difficulty |
| --- | --- | --- | --- | --- |
| 01 | [[knowledge-base-and-retrieval/01-knowledge-base-information-architecture-and-acl\|Knowledge Base Information Architecture and ACL Boundaries]] | Document trees, metadata schemas, fail-closed tenant/ACL isolation, and publication states | 30 min | Intermediate |
| 02 | [[knowledge-base-and-retrieval/02-modern-chunking-and-contextual-retrieval\|Modern Chunking Strategies and Contextual Retrieval]] | Structure-aware splitting, parent-child chunks, Anthropic Contextual Retrieval, and anchor evals | 40 min | Intermediate |
| 03 | [[knowledge-base-and-retrieval/03-embedding-representations-and-model-selection\|Embedding Representations and Model Selection]] | Dense vectors, BM25/SPLADE sparse representations, Matryoshka MRL compression, and space contracts | 40 min | Intermediate |
| 04 | [[knowledge-base-and-retrieval/04-late-interaction-and-multimodal-retrieval\|Late Interaction and Multimodal Document Retrieval]] | ColBERT MaxSim token interaction, ColPali visual page retrieval, and memory/compute tradeoffs | 35 min | Advanced |
| 05 | [[knowledge-base-and-retrieval/05-vector-database-internals-and-index-tradeoffs\|Vector Database Internals and Index Tradeoffs]] | HNSW, IVF, PQ/SQ/BQ quantization memory budgets, and filtered recall collapse (Pre- vs. Post-Filtering) | 45 min | Advanced |
| 06 | [[knowledge-base-and-retrieval/06-hybrid-retrieval-and-fusion-algorithms\|Hybrid Retrieval and Fusion Algorithms]] | BM25 + dense complementarity, RRF mechanics, weighted fusion, and graded Recall/MRR/nDCG evals | 35 min | Advanced |
| 07 | [[knowledge-base-and-retrieval/07-project-chunking-vector-store-and-semantic-search\|Capstone: Chunking, Vector Storage, and Semantic Search Verification]] | Execute and inspect all 107 bundled offline tests spanning chunking, vector stores, and hybrid search | 50 min | Intermediate |

## Bundled Offline Example Resources

This course ships with three zero-dependency Python standard-library labs totaling **107 verified offline unit tests**:

- **Structured chunking lab (32 tests)**: [[knowledge-base-and-retrieval/examples/chunking/chunking_lab.py|chunking_lab.py]], [[knowledge-base-and-retrieval/examples/chunking/corpus.json|corpus.json]], [[knowledge-base-and-retrieval/examples/chunking/queries.json|queries.json]], and [[knowledge-base-and-retrieval/examples/chunking/test_chunking_lab.py|test_chunking_lab.py]].
- **Strict contract toy vector store (41 tests)**: [[knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py|toy_vector_store.py]] and [[knowledge-base-and-retrieval/examples/vector_store/test_toy_vector_store.py|test_toy_vector_store.py]].
- **Offline BM25 + Dense + RRF hybrid search lab (34 tests)**: [[knowledge-base-and-retrieval/examples/semantic_search/toy_semantic_search.py|toy_semantic_search.py]], [[knowledge-base-and-retrieval/examples/semantic_search/semantic-search-fixture.json|semantic-search-fixture.json]], and [[knowledge-base-and-retrieval/examples/semantic_search/test_toy_semantic_search.py|test_toy_semantic_search.py]].

## Prerequisites and Curriculum Placement

- **Hard prerequisite**: Complete [[data-and-document-engineering/00-index|Data Engineering and Document Parsing]] first to understand structured IR elements, `parse_revision`, deduplication, and tombstone delete propagation.
- **Helpful background**: Dot-product and cosine geometry from [[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]].
- **Direct handoff**: High-recall candidate pools produced here feed directly into [[rag/00-index|RAG]] for cross-encoder reranking, grounded citations, abstention, and Agentic / GraphRAG orchestration.

## Mastery Criteria

After completing this course, you should be able to:
1. Design a knowledge-base metadata schema enforcing tenant isolation, canonical ACL sets, lifecycle statuses, and immutable vector-space contracts.
2. Implement boundary-safe structure-aware chunking for prose, code, and tables, and weigh parent-child expansion against Contextual Retrieval costs.
3. Articulate exact engineering tradeoffs among dense embeddings, BM25/SPLADE, Matryoshka truncation, ColBERT, and ColPali.
4. Choose quantitatively among HNSW, IVF, quantization levels, and Pre-Filtering strategies given corpus size and filter selectivity.
5. Measure BM25, dense, and RRF hybrid gains offline with Recall@K, MRR, and nDCG@K while enforcing zero ACL security violations.
6. Run all 107 bundled offline tests locally and interpret every JSON audit report.
