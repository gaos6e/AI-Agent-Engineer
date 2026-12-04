---
title: "Reranking, Agentic RAG, and GraphRAG"
tags:
  - AI-Agent-Engineer
  - rag
  - reranking
  - agentic-rag
  - graphrag
  - learning-path
aliases:
  - RAG
  - Retrieval-Augmented Generation
  - RAG Learning Path
difficulty: advanced
estimated_hours: "14-18"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - RAG / DPR / BEIR / ColBERT / RRF / Lost in the Middle / Self-RAG / CRAG / RAGAS / ARES / GraphRAG / LightRAG seminal papers
  - W3C PROV / Web Annotation, RFC 8785, JSON Schema 2020-12
  - OWASP LLM01/LLM08:2025, OWASP RAG Security Cheat Sheet, and NIST AI RMF Playbook
ai_learning_schema: 2
ai_learning_id: rag
ai_learning_domain: rag-and-knowledge
ai_learning_catalog_order: 2300
ai_learning_hard_prerequisites:
  - chunking-embedding-retrieval
ai_learning_track_rag_order: 340
ai_learning_track_rag_kind: core
lang: en
translation_key: RAG/00-目录.md
translation_source_hash: 8113e685eb9487f4d79c9617f77c14891a10d34fe6745d365906ac7c7b0aebc4
translation_route: zh-CN/RAG/00-目录
translation_default_route: zh-CN/RAG/00-目录
---

# Reranking, Agentic RAG, and GraphRAG

> [!abstract] Core Mental Model
> - **Modern RAG is two versioned pipelines plus a control plane—not "vector DB + LLM"**: the offline pipeline governs which admitted, traceable knowledge enters the index; the online pipeline enforces hard authorization filtering -> hybrid recall -> RRF fusion & reranking -> budgeted context assembly -> claim-level citation and abstention.
> - **Three dangerous illusions**: retrieving a document does not prove it supports a claim, emitting `[S1]` does not mean the citation is valid, and putting private files in a vector store never guarantees tenant or ACL isolation.
> - **Match architecture to query topology instead of over-engineering**: use Hybrid Retrieval + Cross-Encoder/Late Interaction Reranking for single-hop grounded QA; step up to bounded **Agentic RAG** for multi-hop investigative tasks; evaluate **GraphRAG / LightRAG** when users need global corpus sensemaking.
> - **Test every safety, fallback, and provenance seam offline**: this course includes five zero-dependency Python standard-library labs (254 unit tests total) spanning reranker contracts, cited QA, source-to-citation provenance, cross-layer adaptation, and external provenance bundles.

## Why "Vector DB + Prompt" Hits a Wall Fast in Production

Wiring a 20-line framework RAG demo takes minutes. Running it against real enterprise corpora quickly triggers four recurring failures:

1. **Good recall, wrong answer**: vector search fills the top slots with topically related fluff while the actual clause sits at rank 11 and gets dropped—or an expired policy sneaks into the prompt as current law.
2. **ACL leaks and cache bleed**: post-filtering top-k leaves regular employees with empty results, or a shared semantic cache returns a finance draft to an external guest.
3. **Decorative citations and parametric hallucination**: the generator prints a neat `[S1]` badge while fabricating "guaranteed same-day zero-fee refund" from parametric memory.
4. **The single-shot retrieval ceiling**: asking "What are the top five recurring root causes across all Q1–Q3 compliance audits?" breaks standard top-k chunk retrieval—requiring Agentic RAG or GraphRAG / LightRAG.

Building directly on [[data-and-document-engineering/00-index|Data Engineering and Document Parsing]] and [[knowledge-base-and-retrieval/00-index|Knowledge Bases, Chunking, and Vector Retrieval]], this course takes you from reranking and grounded citations through provenance engineering, Agentic RAG, and GraphRAG.

## Course Architecture Overview

```mermaid
flowchart TD
    PRE["Upstream: Document Parsing + Knowledge Bases & Vector Retrieval"] --> ROUTE["02 Query Understanding, Routing & Hard Filtering (Tenant / ACL / as_of)"]
    ROUTE -- "Live state / mutations" --> TOOL["Hand Off to Tool Calling & Authz Gate"]
    ROUTE -- "Single-hop factual QA" --> REC["03 Hybrid Recall + RRF Fusion + Reranking (Cross-Encoder / Late Interaction)"]
    ROUTE -- "Multi-hop / missing evidence" --> AGENTIC["12 Agentic RAG (Iterative Tool Retrieval + Sufficiency Critique + Budgets)"]
    ROUTE -- "Corpus-wide sensemaking" --> GRAPH["12 GraphRAG / LightRAG (Entity-Community Graph + Local/Global Search)"]
    REC --> CTX["04 Budgeted Context Selection, Canonical Dedup & Prompt-Injection Isolation"]
    AGENTIC --> CTX
    GRAPH --> CTX
    CTX --> GEN["05 Claim-Level Citation, Verification & Explicit Abstention"]
    GEN --> OPS["06-07 Failure Debugging, Layered Evals & 08-11 Provenance Projects"]
```

## Where This Course Fits in the Roadmap

This course sits in the **Data Engineering & Modern RAG** domain of the [[all-of-ai|Full Learning Roadmap]] and serves as the capstone track for RAG specialists:

- **Hard prerequisite**: [[knowledge-base-and-retrieval/00-index|Knowledge Bases, Chunking, and Vector Retrieval]] (chunk boundaries, embeddings, ANN/BM25 indexes, and hybrid recall), backed by [[data-and-document-engineering/00-index|Data Engineering and Document Parsing]].
- **Recommended background**: [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]], [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]], [[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]], plus [[prompt-engineering/00-index|Prompt Engineering]], [[context-engineering/00-index|Context Engineering]], and [[llm-api-integration/00-index|LLM API Integration]].
- **Adjacent & downstream courses**: [[tool-calling/00-index|Tool Calling and ACI Tool Design]], [[agent-core/00-index|Agent Core Runtime]], [[mcp/00-index|Model Context Protocol (MCP 2026)]], [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]], [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]], and [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]].

## Syllabus and Learning Roadmap

| No. | Lesson | Core Engineering Problem Solved | Difficulty | Est. Time |
| ---: | --- | --- | --- | ---: |
| 01 | [[rag/01-system-boundaries-and-the-complete-pipeline\|System Boundaries and the Complete Pipeline]] | Offline/online pipelines, control plane, and two-point authorization enforcement | Intermediate | 30 min |
| 02 | [[rag/02-query-understanding-routing-and-rewriting\|Query Understanding, Routing, and Rewriting]] | Knowledge vs. live-tool routing, original+rewrite dual retrieval, and trusted filters | Intermediate | 30 min |
| 03 | [[rag/03-retrieval-reranking-and-fallback-orchestration\|Retrieval, Reranking, and Fallback Orchestration]] | RRF fusion, Cross-Encoder vs. Late Interaction reranking, fallbacks, and reranker lab (30 tests) | Advanced | 45 min |
| 04 | [[rag/04-context-selection-and-assembly\|Context Selection and Assembly]] | Token budgeting, canonical deduplication, neighbor expansion, conflicts, and injection isolation | Intermediate | 30 min |
| 05 | [[rag/05-citations-generation-and-abstention\|Citations, Generation, and Abstention]] | Four-layer claim citation checks, explicit abstention states, and click-time re-authorization | Advanced | 35 min |
| 06 | [[rag/06-failure-taxonomy-and-system-debugging\|Failure Taxonomy and System Debugging]] | Layer-by-layer failure traceback tree and incident-to-regression closure | Advanced | 30 min |
| 07 | [[rag/07-end-to-end-evaluation-and-monitoring\|End-to-End Evaluation and Monitoring]] | Eight-layer metrics, leak-free offline sets, RAGAS/ARES judge calibration, and release gates | Advanced | 35 min |
| 08 | [[rag/08-project-offline-cited-qa\|Project: Offline Cited QA]] | Public/audit dual contracts, conflict & ACL non-interference, fault injection, and 73 tests | Advanced | 45 min |
| 09 | [[rag/09-project-offline-provenance-from-source-to-citation\|Project: Offline Provenance from Source to Citation]] | Canonical span recomputation, index generations, revocation/tombstones, and 72 tests | Advanced | 50 min |
| 10 | [[rag/10-project-cross-layer-provenance-adaptation-and-atomic-publication\|Project: Cross-Layer Provenance Adaptation and Atomic Publication]] | Multi-module ID schemes, coordinate crosswalks, atomic releases, and 37 red-team tests | Advanced | 50 min |
| 11 | [[rag/11-project-external-provenance-artifact-v2\|Project: External Provenance Artifact v2]] | Protected bundles, out-of-band trust bindings, staged consumer publishing, and 42 tests | Advanced | 55 min |
| 12 | [[rag/12-agentic-rag-and-graphrag-evolution\|Agentic RAG and GraphRAG / LightRAG Evolution]] | Iterative tool-based retrieval, Self-RAG/CRAG critique, entity-community graphs, and selection matrix | Advanced | 45 min |

## Offline Companion Reference Implementations

Five pure-Python standard-library labs turn every boundary in this course into executable contracts:

| Module | Files | Capabilities & Test Suite |
| --- | --- | --- |
| **Safe Reranking & Fallback (Lesson 03)** | [[rag/examples/reranking/toy_reranker.py\|toy_reranker.py]] / [[rag/examples/reranking/reranker-fixture.json\|reranker-fixture.json]] / [[rag/examples/reranking/test_toy_reranker.py\|test_toy_reranker.py]] | Hard filter before rerank, canonical cap, strict output validation, timeout/malformed fallback, MRR/nDCG (**30 tests**) |
| **Offline Cited QA (Lesson 08)** | [[rag/examples/offline_cited_qa.py\|offline_cited_qa.py]] / [[rag/examples/rag-fixture.json\|rag-fixture.json]] / [[rag/examples/test_offline_cited_qa.py\|test_offline_cited_qa.py]] | Public vs. privileged audit split, conflict/ACL/live-tool routing, deterministic claim rendering (**73 tests**) |
| **Source-to-Citation Provenance (Lesson 09)** | [[rag/examples/provenance/offline_provenance_pipeline.py\|offline_provenance_pipeline.py]] / [[rag/examples/provenance/provenance-fixture.json\|provenance-fixture.json]] / [[rag/examples/provenance/test_offline_provenance_pipeline.py\|test_offline_provenance_pipeline.py]] | LF+NFC canonical char span recomputation, atomic generation publishing, tombstones & revocation (**72 tests**) |
| **Cross-Layer Provenance Adapter (Lesson 10)** | [[rag/examples/integration/cross_layer_adapter.py\|cross_layer_adapter.py]] / [[rag/examples/integration/cross-layer-fixture.json\|cross-layer-fixture.json]] / [[rag/examples/integration/test_cross_layer_adapter.py\|test_cross_layer_adapter.py]] | Multi-module ID crosswalks, symlink checks, sidecar verification, and atomic publish gates (**37 tests**) |
| **External Provenance v2 (Lesson 11)** | [[rag/examples/provenance/external_provenance_v2.py\|external_provenance_v2.py]] / [[rag/examples/provenance/external-provenance-bundle-v2.schema.json\|external-provenance-bundle-v2.schema.json]] / [[rag/examples/provenance/test_external_provenance_v2.py\|test_external_provenance_v2.py]] | Out-of-band trusted binding, fresh consumer semantic rebuild, dual projection & non-leakage (**42 tests**) |

### Quick Start: Run the Reranking and Cited QA Labs Cross-Platform

From the repository root, run the Lesson 03 reranking sandbox and Lesson 08 cited QA demo (zero secrets, no `.pyc` output):

**Bash (macOS / Linux):**

```bash
export PYTHONDONTWRITEBYTECODE=1
export PYTHONIOENCODING=utf-8

# 1. Lesson 03: run safe reranking sandbox and all 30 tests
python3 -B -W error "content/example-resources/en/rag/examples/reranking/toy_reranker.py"
python3 -B -W error -m unittest discover -s "content/example-resources/en/rag/examples/reranking" -p "test_*.py" -v

# 2. Lesson 08: run offline cited QA demo and evaluation
SCRIPT="content/example-resources/en/rag/examples/offline_cited_qa.py"
FIXTURE="content/example-resources/en/rag/examples/rag-fixture.json"
python3 -B -W error "$SCRIPT" --fixture "$FIXTURE" demo
python3 -B -W error "$SCRIPT" --fixture "$FIXTURE" ask --query-id Q-conflict
python3 -B -W error "$SCRIPT" --fixture "$FIXTURE" evaluate
```

**PowerShell (Windows):**

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONIOENCODING = 'utf-8'

# 1. Lesson 03: run safe reranking sandbox and all 30 tests
python -B -W error '.\content\example-resources\en\rag\examples\reranking\toy_reranker.py'
python -B -W error -m unittest discover -s '.\content\example-resources\en\rag\examples\reranking' -p 'test_*.py' -v

# 2. Lesson 08: run offline cited QA demo and evaluation
$script = '.\content\example-resources\en\rag\examples\offline_cited_qa.py'
$fixture = '.\content\example-resources\en\rag\examples\rag-fixture.json'
python -B -W error $script --fixture $fixture demo
python -B -W error $script --fixture $fixture ask --query-id Q-conflict
python -B -W error $script --fixture $fixture evaluate
```

## What You Will Be Able to Ship

1. Architect dual-pipeline, versioned RAG systems with query-time ACL enforcement, safe caching, and deterministic failure fallbacks.
2. Combine BM25 + dense hybrid recall, RRF fusion, and Cross-Encoder / Late Interaction rerankers guarded by strict output-contract validation.
3. Implement claim-level citation verification and explicit abstention states (`insufficient_evidence`, `conflict`, `tool_required`, `dependency_unavailable`) so decorative badges never hide hallucinations.
4. Diagnose any wrong answer systematically across data, retrieval, reranking, context assembly, and generation instead of randomly tweaking prompts.
5. Make evidence-backed architectural tradeoffs across Hybrid + Rerank RAG, Long-Context + Caching, Agentic RAG, and GraphRAG / LightRAG.

## Verified References

- Lewis et al. (2020), [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401)
- Khattab & Zaharia (2020), [ColBERT: Efficient and Effective Passage Search via Contextualized Late Interaction over BERT](https://arxiv.org/abs/2004.12832)
- Cormack, Clarke & Büttcher (2009), [Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf)
- Liu et al. (2023), [Lost in the Middle: How Language Models Use Long Contexts](https://arxiv.org/abs/2307.03172)
- Asai et al. (2023), [Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection](https://arxiv.org/abs/2310.11511)
- Yan et al. (2024), [Corrective Retrieval Augmented Generation (CRAG)](https://arxiv.org/abs/2401.15884)
- Edge et al. (2024), [From Local to Global: A Graph RAG Approach to Query-Focused Summarization](https://arxiv.org/abs/2404.16130)
- Guo et al. (2024), [LightRAG: Simple and Fast Retrieval-Augmented Generation](https://arxiv.org/abs/2410.05779)
- Es et al. (2023), [RAGAS](https://arxiv.org/abs/2309.15217) & Saad-Falcon et al. (2023), [ARES](https://arxiv.org/abs/2311.09476)
- [OWASP RAG Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html) & [OWASP LLM08:2025 Vector and Embedding Weaknesses](https://genai.owasp.org/llmrisk/llm082025-vector-and-embedding-weaknesses/)
- [W3C PROV Overview](https://www.w3.org/TR/prov-overview/), [W3C Web Annotation Data Model](https://www.w3.org/TR/annotation-model/), & [RFC 8785 JCS](https://www.rfc-editor.org/rfc/rfc8785.html)
