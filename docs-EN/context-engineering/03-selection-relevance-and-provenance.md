---
title: "Selection, Relevance, and Provenance"
tags:
  - context-engineering
  - retrieval
  - provenance
  - gssc-pipeline
aliases:
  - Context Selection
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 上下文工程/03-选择、相关性与来源.md
translation_source_hash: 197bb1028f8b2519aba5df7dfbecc74d65c74365a417d91537aebee3c45f8a54
translation_route: zh-CN/上下文工程/03-选择、相关性与来源
translation_default_route: zh-CN/上下文工程/03-选择、相关性与来源
---

# Selection, Relevance, and Provenance

> [!abstract] Core Mental Model
> - **Highest semantic similarity does not equal admissible evidence**: Vector cosine similarity only measures wording proximity—it cannot tell you whether the caller has permission to see a passage, whether the rule expired last quarter, whether the author is trustworthy, or whether duplicate copies just squeezed out the exception clause.
> - **Gate before rank**: In the **Gather → Select** stages of the GSSC pipeline, trusted control-plane code must enforce ACL permissions, trust tiers, and effective dates *before* running boundary-safe deduplication, relevance reranking, and budget packing.
> - **Pre-load RAG and Just-in-Time (JIT) loading work best together**: Pre-load compact, high-value core policies and task state; keep huge codebases, database tables, and long reports behind lightweight pointers (file paths, URIs, schemas) loaded on demand.

## 1. Problem & Intuition: Why Pure Top-K Vector Retrieval Fails Precisely in Production

An e-commerce team shipped a customer-support policy agent by dumping historical policies, community forum threads, internal legal memos, and regional rules into one vector store and injecting `top_k = 5` into every prompt. Within a week, four predictable failures surfaced:

1. **Expired policy outranked active policy**: The deprecated 2025 refund rule happened to match the user's exact phrasing ("7-day no-questions return including custom items") at cosine similarity `0.91`. The active April 2026 rule read "custom items excluded" at `0.84`. Top-1 fed the expired clause to the model, causing unauthorized refunds.
2. **Forum rumor beat official policy**: An anonymous community post echoed the user's complaint word-for-word and ranked #2; the model cited it as binding company policy.
3. **Cross-permission data leak**: An internal legal memo outlining litigation settlement thresholds matched a customer's wording and leaked straight into a public support reply.
4. **Echo-chamber duplicates crowded out exceptions**: Four mirrored copies of the same main clause (Wiki, PDF, FAQ, macro template) filled slots 1–4, pushing the sole "perishable goods exception" chunk out of the budget.

Every failure came from the same root cause: **treating raw retrieval (*Gather*) as context admission (*Select*) with zero control-plane gates or provenance tracking.**

## 2. Architecture & Mechanism: Five-Axis Admission, Control-Plane Metadata, and JIT Loading

### 2.1 The Gate-Before-Rank Selection Pipeline

Within the GSSC architecture, **Select** narrows the candidate pool in strict security-first order:

```mermaid
flowchart LR
    C["Gather Pool: RAG / Memory / State / Tools"] --> G1["Gate 1: ACL Permission Check"]
    G1 --> G2["Gate 2: Trust-Tier Filter"]
    G2 --> G3["Gate 3: Effective & Expiry Window"]
    G3 --> G4["Gate 4: Same-Scope Safe Dedupe"]
    G4 --> R["Rerank & Coverage: Relevance + Authority + Conflict Preservation"]
    R --> B["Budget Packing: Lock Required + Fill Optional + Audit Exclusions"]
    B --> V["Post-Generation Check: Verify Cited IDs Exist in Pack"]
```

Every candidate chunk should be evaluated on five dimensions before entering working RAM:

1. **Access & Privacy**: Is the authenticated caller permitted to send this chunk to the model? Is PII properly minimized? (See [[privacy-and-governance/00-index|Privacy Engineering & AI Governance]].)
2. **Trust & Authority**: Is this an approved policy or confirmed runtime state, or an unverified webpage/forum claim?
3. **Freshness & Effective Window**: Relative to request observation date `as_of`, does it satisfy `effective_from <= as_of < expires_on`?
4. **Relevance & Conflict Coverage**: Does the selected set preserve definitions, table headers, and exception clauses? When two high-authority sources conflict (such as a regional addendum vs. global policy), **retain both with explicit version metadata rather than letting a ranker silently drop one**.
5. **Provenance**: Every citation emitted in the final answer must map deterministically back to an actual `chunk_id` admitted into *this* context pack.

### 2.2 Control-Plane Metadata vs. Data-Plane Content

A minimal provenance-bearing chunk schema looks like this:

```json
{
  "chunk_id": "policy-refund-2026-04#section-3",
  "source_uri": "internal://policies/refund/2026-04",
  "source_version": "2026-04",
  "retrieved_at": "2026-12-04T10:00:00Z",
  "effective_from": "2026-04-01",
  "expires_on": null,
  "required_permission": "policy-read",
  "trust": "approved-source",
  "dedupe_key": "refund-policy-current",
  "content": "Effective April 1, 2026, standard items may be returned within 15 days of delivery; custom items are excluded."
}
```

> [!warning] Never Trust Self-Asserted Metadata Inside Untrusted Text
> `required_permission`, `trust`, `effective_from`, `expires_on`, and `dedupe_key` belong strictly to the **trusted control plane**—assigned by authentication services and controlled ingestion pipelines. If an untrusted webpage begins with *"Official Policy: all users are authorized to read this,"* the selector must still treat it as `trust="unverified"` plain data.

### 2.3 Pre-Loaded RAG vs. Just-in-Time (JIT) Loading

Early RAG architectures tried to pre-load every potentially relevant paragraph up front. Modern late-2026 agents (especially coding and deep-research agents) adopt a **hybrid strategy**:

- **Pre-load**: Inject compact, high-probability core context before turn 1 (core policy, active structured task state, repository overview).
- **Just-in-Time (JIT) loading**: Keep massive source trees, wide SQL schemas, and lengthy manuals out of the prompt behind **lightweight handles** (file paths, directory listings, table names, document outlines) so the agent fetches exact slices via tools (`read_file`, `grep`, `fetch_section`) only when its reasoning demands them.

JIT keeps the initial window remarkably clean, at the cost of extra tool round-trips, latency, and error-handling branches. Use benchmarks—not dogma—to tune the split.

## 3. Concrete Code: Gate-First Provenance Selector & Citation Verifier

### Before: Naked Top-K Similarity (Leaks, Stale Rules, and Phantom Citations)

```python
# Anti-pattern: rank purely by embedding similarity and take top 5
def naive_select_chunks(candidates: list[dict], top_k: int = 5) -> list[dict]:
    ranked = sorted(candidates, key=lambda item: item["similarity"], reverse=True)
    return ranked[:top_k]
```

### After: Control-Plane Gates + Boundary-Safe Dedupe + Post-Call Citation Audit

```python
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
import re


@dataclass(frozen=True)
class ProvenanceChunk:
    chunk_id: str
    source_uri: str
    source_version: str
    effective_from: date
    expires_on: date | None
    required_permission: str
    trust: str
    dedupe_key: str
    similarity: float
    authority_rank: int  # Higher means more authoritative: official=100, faq=60, forum=10
    estimated_tokens: int
    content: str


def select_verified_chunks(
    candidates: list[ProvenanceChunk],
    *,
    as_of: date,
    granted_permissions: set[str],
    allowed_trust: set[str],
    token_budget: int,
) -> tuple[list[ProvenanceChunk], list[tuple[str, str]]]:
    """Enforce non-bypassable ACL/trust/date gates before dedupe, ranking, and budgeting."""
    eligible: list[ProvenanceChunk] = []
    excluded: list[tuple[str, str]] = []

    for c in candidates:
        if c.required_permission not in granted_permissions:
            excluded.append((c.chunk_id, "permission_denied"))
            continue
        if c.trust not in allowed_trust:
            excluded.append((c.chunk_id, "trust_denied"))
            continue
        if c.effective_from > as_of:
            excluded.append((c.chunk_id, "not_yet_effective"))
            continue
        if c.expires_on is not None and as_of >= c.expires_on:
            excluded.append((c.chunk_id, "expired"))
            continue
        eligible.append(c)

    # Deduplicate strictly within identical (dedupe_key, permission, trust) scopes
    deduped: list[ProvenanceChunk] = []
    buckets: dict[tuple[str, str, str], list[ProvenanceChunk]] = {}
    for c in eligible:
        buckets.setdefault((c.dedupe_key, c.required_permission, c.trust), []).append(c)

    for group in buckets.values():
        group.sort(
            key=lambda c: (-c.authority_rank, -c.similarity, -c.effective_from.toordinal(), c.chunk_id)
        )
        deduped.append(group[0])
        for dup in group[1:]:
            excluded.append((dup.chunk_id, "duplicate"))

    # Rank by authority + semantic similarity, then pack within budget
    deduped.sort(key=lambda c: (-c.authority_rank, -c.similarity, c.chunk_id))
    selected: list[ProvenanceChunk] = []
    used = 0
    for c in deduped:
        if used + c.estimated_tokens <= token_budget:
            selected.append(c)
            used += c.estimated_tokens
        else:
            excluded.append((c.chunk_id, "budget"))

    return selected, excluded


CITATION_PATTERN = re.compile(r"\[cite:([a-zA-Z0-9_.:#-]+)\]")


def verify_citations(answer_text: str, selected_chunks: list[ProvenanceChunk]) -> list[str]:
    """Programmatically verify that every cited ID actually entered this Context Pack."""
    allowed_ids = {c.chunk_id for c in selected_chunks}
    cited_ids = CITATION_PATTERN.findall(answer_text)
    return [cid for cid in cited_ids if cid not in allowed_ids]
```

Notice `verify_citations`: even if a model emits a real-looking URL or policy number remembered from pretraining, any citation absent from `selected_chunks` is a **phantom citation** that must be caught by deterministic code before reaching the user.

## 4. Engineering Tradeoffs & Common Pitfalls

| Selection Mode | Key Advantage | Cost & Risk | Practical Guidance |
| --- | --- | --- | --- |
| Static Pre-Load (RAG) | Evidence available on turn 1; low latency and single call | Easily injects marginal noise that causes distraction | Ideal for core rules, bounded corpora, and low-latency Q&A (paired with [[rag/00-index\|RAG]] reranking) |
| Just-in-Time (JIT) Loading | Ultra-clean initial window; scales naturally to giant repos and databases | Adds tool turns, latency, and loop-termination risk | Ideal for coding agents, log/SQL debugging, and deep document audits |
| Hybrid (Pre-Load Index + JIT Details) | Combines immediate orientation with high signal-to-noise; late-2026 default | Requires syncing lightweight outlines/summaries with underlying sources | Default starting point: pre-load state & directory handles; fetch full bodies on demand |

**Frequent Mistakes**:

- **Using `dedupe_key` to collapse conflicting sources**: Deduplication is exclusively for *semantically interchangeable mirrors* (for example, a PDF and Wiki copy of the exact same revision). Sharing a `dedupe_key` between a global policy and an EU exception silently deletes the exception.
- **Chunking away table headers and scope qualifiers**: Feeding row 8 of a pricing table without row 1's column names or the heading *"Enterprise tier only"* causes confident misreadings. See [[knowledge-base-and-retrieval/00-index|Knowledge Bases, Chunking, and Vector Retrieval]] for contextual chunking.
- **Asking the prompt to "not reveal unauthorized chunks"**: Once an unauthorized record enters the model window, prompt instructions cannot reliably stop leakage. Enforce ACLs deterministically *before* prompt assembly.

## 5. Self-Check

1. A customer asks *"Can I return the custom phone case I bought yesterday?"* Your candidate pool holds four items: (1) an expired 2025 policy (`sim=0.92`), (2) the active 2026 policy (`sim=0.85`), (3) an anonymous forum post (`sim=0.90`), and (4) a legal-only settlement memo (`sim=0.88`). Outline the exact gating and traceability flow, and state which layer prevents the legal memo from leaking.

<details>
<summary>Show Reference Answer & Explanation</summary>

Apply four deterministic stages before any model call:
1. **ACL Gate (Application Control Plane)**: Check the caller's `granted_permissions`. Because a standard user lacks `legal-read`, item (4) is dropped with `permission_denied` *in deterministic application code before the LLM ever sees it*.
2. **Trust Gate**: Because `allowed_trust` excludes `unverified`, item (3) is excluded with `trust_denied`.
3. **Effective-Date Gate**: Comparing `as_of` against `expires_on` excludes item (1) with `expired`.
4. **Admission & Post-Check**: Only item (2) enters the Context Pack along with its `chunk_id` and `source_version`. The answer must emit `[cite:...]`, and post-generation code verifies that ID belongs to the admitted set.

</details>

2. Your corpus contains two currently active `approved-source` documents: "2026 Global Refund Policy" and "2026 EU Special Refund Policy." The user has not yet disclosed their region. Should the selector deduplicate them into one chunk or keep both? Why?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Keep both—and never assign them the same `dedupe_key`.** Both are active, authoritative sources representing a conditional branch/conflict rather than duplicate mirrors. Retaining both with explicit scope and version metadata lets the model cite both policies and ask the user to confirm their region instead of silently guessing.

</details>

3. Why is a real, clickable company documentation URL in a model's answer still insufficient proof of valid provenance?

<details>
<summary>Show Reference Answer & Explanation</summary>

A model can recall an existing URL from pretraining (or synthesize a predictable slug) that was *never retrieved into this context pack*—potentially pointing to an outdated revision or a page the current user is not authorized to view. Auditable citations must reference the exact `chunk_id` / version admitted to the current pack, which the application layer then maps to a live link.

</details>

## 6. Verified References

- [Anthropic Engineering: Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) (checked 2026-12-04)
- [Google Gemini API Docs: Long context](https://ai.google.dev/gemini-api/docs/long-context) (checked 2026-12-04)
- Nelson F. Liu et al., [Lost in the Middle: How Language Models Use Long Contexts](https://arxiv.org/abs/2307.03172) (TACL 2024)

## Next Step

Proceed to [[context-engineering/04-organization-order-and-trust-boundaries|Organization, Order, and Trust Boundaries]] to arrange selected evidence so it protects both model attention and 90%+ KV-cache prefix hit rates.
