---
title: "Caching, Latency, and Cost"
tags:
  - llmops
  - finops
  - caching
  - performance
aliases:
  - LLM Caching and Cost Optimization
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: LLMOps/02-生产工程/03-缓存、延迟与成本.md
translation_source_hash: 2bad1610b394ae2fd83563b9e5b21521e308d6041bfa6cd5adb55899fbfc19fd
translation_route: zh-CN/LLMOps/02-生产工程/03-缓存、延迟与成本
translation_default_route: zh-CN/LLMOps/02-生产工程/03-缓存、延迟与成本
---

# Caching, Latency, and Cost

> [!abstract] Core Mental Model
> - **Measure with OTel traces before optimizing**: if 6 of 8 seconds live inside a slow tool or retry loop, trimming 30% of your prompt buys almost nothing.
> - **The three cache tiers have radically different risk profiles**: **KV prefix caching** (reuses prefill attention states, never final answers) is the safest default; **exact response caching** must hash tenant, ACLs, release, and RAG snapshot into the key; **semantic caching** treats cosine similarity as business equivalence and is hazardous for stateful or multi-permission agents.
> - **One dynamic timestamp at the top of your system prompt (`Current time: 14:32:07`) destroys 100% of KV prefix cache hits**: always keep immutable instructions and sorted tool schemas at the top, and push dynamic variables to the tail.
> - **Judge FinOps strictly by Cost-per-Successful-Task**: switching to a cheaper model that triggers extra retries or human escalations cuts unit API price while inflating real end-to-end cost.

## Problem & Intuition: How a "65% Cache Hit Rate" Triggered an Emergency Shutdown

An enterprise knowledge-QA team enabled semantic caching: whenever a new query's embedding scored $> 0.90$ cosine similarity against a cached question, the gateway returned the stored answer in 40ms, cutting token bills by 60%.

Within 48 hours, two incidents forced an immediate shutdown:
1. **Cross-tenant / cross-role data leak**: the CFO asked about executive compensation revisions; five minutes later, an intern asked a similar question—and because the cache lacked `tenant_id` and `acl_roles` partitioning, the semantic cache served confidential executive data in 40ms!
2. **High similarity, opposite policy**: *"How do I cancel an **unshipped** order for free?"* and *"How do I cancel a **shipped** order for free?"* scored 0.94 cosine similarity—handing shipped-order customers a false promise of free instant cancellation.

Done right, caching transforms unit economics; done carelessly, it simply delivers wrong or leaked answers faster.

## Three-Tier Caching & FinOps Architecture

```mermaid
flowchart TD
    REQ["Agent Request\ntenant_id / acl_scope / release_id / rag_snapshot"] --> C1{"Layer 1: Exact Response Cache\nKey = hash(tenant+ACLs+norm_input+release+RAG+guardrail)"}
    C1 -->|"Exact hit"| RET1["Millisecond reply\nStill passes output policy check"]
    C1 -->|"Miss"| C2{"Layer 2: Semantic Cache (Public Low-Risk FAQ Only)\nPartitioned by tenant+ACLs+release+RAG\nStrict threshold + negation/state guard"}
    C2 -->|"Safe hit"| RET2["Low-latency reply"]
    C2 -->|"Bypassed / Miss"| KV["Layer 3: Provider / Self-Hosted KV Prefix Cache\nStatic Prefix First: System Prompt + Sorted Tools + Examples\nDynamic Tail Last: Timestamp + RAG Chunks + User Turn"]
    KV --> LLM["LLM Inference\nSkips prefix prefill; 50-90% prefix cost discount"]
    LLM --> LED["FinOps Cost Ledger\nInput / Cache Read / Cache Write / Output / Steps / Cost-per-Success"]
```

## Comparing All Three Cache Tiers

| Cache Tier | What Is Reused | Latency & Spend Gain | Primary Safety / Accuracy Risk | Ideal Use Case |
| --- | --- | --- | --- | --- |
| **1. KV Prefix Caching** | Transformer prefill KV attention states (**not** final answers) | Cuts TTFT and long-prefix input spend by 50–90% | Zero cross-query semantic confusion (in multi-tenant self-hosted vLLM/SGLang, still guard against timing side-channels) | **Default #1 optimization for all multi-turn & tool-heavy agents** (see [[context-engineering/06-trimming-summarization-compression-and-caching\|Context Engineering]]) |
| **2. Exact Response Cache** | Exact normalized request -> stored final reply | Millisecond reply, 100% compute saved | Omitting `tenant_id`, `acl_roles`, `release_id`, `rag_snapshot`, or `policy_version` causes **data leaks or stale policies** | High-frequency read-only lookups & policy FAQs |
| **3. Semantic Cache** | Nearest-neighbor embedding -> previous reply | Higher hit rate than exact match | Confuses one-word polarity flips (*shipped* vs. *unshipped*, *allowed* vs. *prohibited*); severe ACL-leak risk | **Public, stateless, low-risk FAQs only**; avoid on stateful tool agents |

## Four Silent Killers of KV Prefix Cache Hit Rate

1. **Dynamic per-second timestamps at the top of the System Prompt** (`2026-12-04 14:32:07`) → busts every prefix after token 5. Pin date only, or move live timestamps to the tail user message.
2. **Unsorted or dynamically shifting `tools` arrays** → tool definitions sit near the prefix start; sort tool schemas deterministically by name.
3. **Mutating early conversation turns mid-session** → breaks multi-turn prefix continuity.
4. **Ignoring provider minimum prefix lengths & cache-write premiums** → verify net ROI under real traffic TTLs rather than hardcoding stale doc numbers.

## Concrete Code: Tenant/ACL-Isolated Exact Cache Key & Versioned FinOps Ledger

### Before: Leaky, Version-Blind Cache Key

```python
# BAD: shares cached replies across tenants, ACL roles, and stale knowledge snapshots!
def naive_cache_key(user_question: str) -> str:
    return user_question.strip().lower()
```

### After: Isolated Multi-Tenant Key & Pricing-Snapshot Cost Calculator

```python
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass


@dataclass(frozen=True)
class CacheKeyContext:
    tenant_id: str
    acl_roles: tuple[str, ...]
    release_id: str
    rag_index_snapshot: str
    guardrail_policy_version: str
    locale: str
    normalized_input: str


def build_safe_exact_cache_key(ctx: CacheKeyContext) -> str:
    """Bind tenant, ACLs, release, RAG snapshot, and guardrails to block leaks and stale reads."""
    canonical = {
        "tenant_id": ctx.tenant_id,
        "acl_roles": sorted(set(ctx.acl_roles)),
        "release_id": ctx.release_id,
        "rag_index_snapshot": ctx.rag_index_snapshot,
        "guardrail_policy_version": ctx.guardrail_policy_version,
        "locale": ctx.locale.lower(),
        "normalized_input": " ".join(ctx.normalized_input.strip().split()),
    }
    blob = json.dumps(canonical, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return f"exact-cache-v2:{hashlib.sha256(blob).hexdigest()}"


@dataclass(frozen=True)
class PricingSnapshot:
    version: str
    input_per_1m_usd: float
    cache_read_per_1m_usd: float
    cache_write_per_1m_usd: float
    output_per_1m_usd: float


def estimate_turn_cost_usd(
    pricing: PricingSnapshot,
    uncached_input_tokens: int,
    cache_read_tokens: int,
    cache_write_tokens: int,
    output_tokens: int,
) -> float:
    """Calculate estimated turn cost pinned to the pricing snapshot active at execution time."""
    cost = (
        uncached_input_tokens * pricing.input_per_1m_usd
        + cache_read_tokens * pricing.cache_read_per_1m_usd
        + cache_write_tokens * pricing.cache_write_per_1m_usd
        + output_tokens * pricing.output_per_1m_usd
    ) / 1_000_000.0
    return round(cost, 6)
```

## FinOps Optimization Ladder (Highest ROI First)

1. **Eliminate pure waste**: stop retry storms, cap agent turn loops, handle deterministic lookups via SQL/code instead of LLM calls.
2. **Fix KV prefix cache layout**: static instructions + sorted tool schemas up front, dynamic variables at the tail (40–80% input savings with zero quality loss).
3. **Model routing**: send simple classification/extraction to validated smaller models; reserve frontier models for hard multi-step synthesis.
4. **Trim output verbosity**: output tokens cost 3–5x input tokens; pair concise structured formats with streaming (remember: streaming improves TTFT, **not** total completion time).
5. **Async Batch APIs**: move non-interactive nightly summarization/labeling onto discounted batch queues.

Re-verify every optimization on your frozen offline suite to prove **$\text{pass}^k$ held steady while Cost-per-Success dropped**.

## Self-Check

1. **If you tighten a semantic cache threshold from `0.85` to `0.95`, is it now safe to enable on a multi-department HR and finance Q&A agent? Why or why not?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** Even at `0.95`, two severe hazards remain: ① **ACL leakage** if cache entries are not strictly partitioned by `tenant_id` and `acl_roles`; ② **polarity/condition flips** (*"severance under 1 year"* vs. *"severance over 1 year"* easily exceed `0.95` cosine similarity while giving opposite legal policies). Stick to KV prefix caching and strictly keyed exact caches for sensitive or rule-heavy domains.
   </details>

2. **Why do many teams turn on Prompt Caching yet see under 10% hit rates in production? Name the two most common prefix breakers.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① Injecting per-second timestamps, `request_id`s, or varying RAG snippets near the **start** of the system prompt; ② emitting tool schemas in nondeterministic order or adding/removing tools every turn. Keep immutable instructions and canonically sorted tool schemas at the prefix start, and place all dynamic data at the tail.
   </details>

3. **When an LLM provider slashes API pricing by 50% today, why must your FinOps ledger never recompute last month's request costs using today's rate card?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Retroactively applying today's rates breaks reconciliation with last month's real cloud invoices and conflates engineering efficiency gains with external vendor price drops. Every ledger record must bind to the exact `pricing_snapshot` active when the request ran.
   </details>

## Summary & Next Step

With gateways and FinOps caching dialed in, let's lock down how release lineage attaches to live OTel traces without leaking private user data. Continue to [[llmops/production-engineering/04-traces-and-privacy-boundaries|Traces and Privacy Boundaries]].

## Verified References

- [OpenAI Prompt Caching Guide](https://developers.openai.com/api/docs/guides/prompt-caching) (verified 2026-12-04)
- [OpenAI Latency & Cost Optimization Guides](https://developers.openai.com/api/docs/guides/latency-optimization) (verified 2026-12-04)
- [Anthropic Prompt Caching Documentation](https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching) (verified 2026-12-04)
