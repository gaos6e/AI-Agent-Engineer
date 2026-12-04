---
title: "Drift, Feedback, and Label Latency"
tags:
  - observability
  - drift
  - label-latency
aliases:
  - Drift Monitoring
difficulty: advanced
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 运行监控与OTel可观测性/02-生产监控/06-漂移、反馈与标签延迟.md
translation_source_hash: 9a941e5ae89d8a687c1241cffbb92a19b5bc695ca663987b7301f5948fe5fcd5
translation_route: zh-CN/运行监控与OTel可观测性/02-生产监控/06-漂移、反馈与标签延迟
translation_default_route: zh-CN/运行监控与OTel可观测性/02-生产监控/06-漂移、反馈与标签延迟
---

# Drift, Feedback, and Label Latency

> [!abstract] Core Mental Model
> - **When a distribution shifts, check data-pipeline bugs first, then separate three distinct statistical drifts**: covariate/data drift $P(X)$, label drift $P(Y)$, and concept drift $P(Y \mid X)$ call for completely different remedies.
> - **Shifting inputs don't automatically mean failing quality—and steady inputs don't guarantee safety**: when company policy changes, user questions ($X$) stay identical while the right answer ($Y \mid X$) flips overnight (concept drift).
> - **Stay disciplined under label latency and selection bias**: if ground-truth labels arrive only on escalated or thumbs-down chats, your quality curve is heavily distorted—keep a small random audit sample.
> - **A drift alert is a starting point for investigation, never an auto-retrain trigger**.

## Problem & Intuition: How an "Intent Drift Emergency" Turned Out to Be a UI Menu Change

On Monday morning, drift monitoring alerted: "Account Issues" jumped from 15% of support agent volume to 42% (TVD = 0.27).

ML engineers spent three days preparing a router retraining job before an SRE checked upstream gateway logs: the mobile team had simply consolidated the "Reset Password" button into the AI chat menu on Friday—and accidentally passed `locale=null` on the new entry point. **The bug was an upstream schema defect plus a benign UI traffic shift**, while agent resolution quality on account issues remained steady at 91%!

## Four Anomaly Classes & Delayed-Label Triage Flow

```mermaid
flowchart TD
    ALT["Drift Alert Fires\nCurrent window vs Frozen reference window"] --> Q1{"Step 1: Data Contract & Telemetry Audit\nSchema / Units / Timezone / Nulls / Dedup healthy?"}
    Q1 -->|"Broken schema or pipeline"| D0["Class 0: Data-Quality Bug\nFix engineering bug immediately; not ML drift"]
    Q1 -->|"Pipeline clean"| Q2{"Step 2: Decompose Joint Shift\nP(X) / P(Y) / P(Y|X)"}
    Q2 --> D1["Covariate / Data Drift P(X)\nE.g., promo shifts query mix\nVerify quality & capacity on surging slices"]
    Q2 --> D2["Label Drift P(Y)\nBase rate of high-risk cases shifts\nRecalibrate thresholds & review capacity"]
    Q2 --> D3["Concept Drift P(Y|X)\nCorrect answer for same X changed\nE.g., policy/API change -> update RAG/Prompt"]
    D1 & D2 & D3 --> BF["Step 3: Delayed Label Backfill + Random Audit Sample\nJoin via conversation_id to original release_id\nReport label coverage & selection bias"]
```

## Four Distinct Phenomena

Let $X$ denote inputs/context and $Y$ denote ground-truth outcomes:

| Class | Meaning | Concrete Agent Example | First Action |
| --- | --- | --- | --- |
| **0. Data Quality Bug** | Missing fields, unit flip, duplicates, timezone skew | MCP tool switches currency from dollars to cents, or `locale` goes `null` | **Immediate engineering bug fix**—never tune prompts on corrupt data |
| **1. Data Drift** | $P(X)$ shifts while $P(Y \mid X)$ may remain intact | Holiday surge doubles shipping inquiries or adds bilingual queries | Verify slice quality and capacity; model may not need changes |
| **2. Label Drift** | Marginal $P(Y)$ shifts | Fraud wave raises true risky-ticket rate from 1% to 8% | Recalibrate risk thresholds, scale human reviewers, harden defenses |
| **3. Concept Drift** | Conditional $P(Y \mid X)$ shifts | Free-shipping minimum changes from $50 to $100; same question, new answer | Refresh RAG knowledge snapshots, tool rules, prompts, and regression suites |

## Intuitive Categorical Distance: Total Variation Distance (TVD)

For bounded categorical labels (e.g., `task_type` or `intent`):

$$
\text{TVD}(P, Q) = \frac{1}{2} \sum_{i} \left| P_i - Q_i \right| \in [0, 1]
$$

- $\text{TVD} = 0$ means identical proportions; $\text{TVD} = 1$ means disjoint support.
- Reference `{query: 0.7, write: 0.3}` vs. current `{query: 0.4, write: 0.6}` yields $\text{TVD} = 0.30$.
- **No universal threshold exists**: calibrate alert bands from historical weekly/seasonal variance, sample size, and slice business cost.

## Monitoring Text, Embeddings, and Silent Provider Drift

1. **Privacy-safe text & embedding proxies**: track language mix, token length quantiles, empty-retrieval rates, refusal rates, and controlled intent distributions rather than storing raw transcripts everywhere. Whenever you upgrade an **embedding model or normalization**, old and new vector spaces are incomparable—reset and version the reference snapshot.
2. **Silent provider drift**: even when your code never changes, cloud providers periodically update inference quantization, routing, or safety filters (see [[llmops/production-engineering/08-continuous-evaluation-provider-drift-and-governance|Continuous Evaluation, Provider Drift, and Governance]]). Scheduled canary probes over a fixed offline suite catch silent provider drift early.

## Concrete Code: Python 3.12+ TVD Calculator & Label Selection-Bias Auditor

```python
from __future__ import annotations

from collections import Counter


def total_variation_distance(ref_counts: Counter[str], cur_counts: Counter[str]) -> float:
    """Compute Total Variation Distance TVD in [0, 1] between two discrete distributions."""
    ref_total = sum(ref_counts.values())
    cur_total = sum(cur_counts.values())
    if ref_total == 0 or cur_total == 0:
        raise ValueError("Both reference and current windows must be non-empty")

    keys = set(ref_counts) | set(cur_counts)
    return round(
        0.5 * sum(abs(ref_counts[k] / ref_total - cur_counts[k] / cur_total) for k in keys),
        4,
    )


def audit_label_selection_bias(
    traffic_by_slice: dict[str, int],
    labeled_by_slice: dict[str, int],
    max_coverage_gap: float = 0.25,
) -> dict[str, object]:
    """Flag severe cross-slice label-coverage imbalance exposing selection bias."""
    coverages: dict[str, float] = {}
    for s, n_total in sorted(traffic_by_slice.items()):
        n_lab = labeled_by_slice.get(s, 0)
        coverages[s] = round(n_lab / n_total, 4) if n_total > 0 else 0.0

    vals = list(coverages.values())
    gap = round(max(vals) - min(vals), 4) if vals else 0.0
    return {
        "slice_label_coverage": coverages,
        "coverage_gap": gap,
        "selection_bias_warning": gap > max_coverage_gap,
    }


if __name__ == "__main__":
    ref = Counter({"query": 700, "write": 300})
    cur = Counter({"query": 400, "write": 600})
    print("TVD:", total_variation_distance(ref, cur))
    print(
        "Bias check:",
        audit_label_selection_bias(
            {"routine_query": 1000, "escalated_refund": 100},
            {"routine_query": 20, "escalated_refund": 95},
        ),
    )
```

## Surviving Label Latency & Selection Bias

1. Persist `conversation_id`, `release_id`, `model_snapshot`, `policy_version`, and timestamp at decision time for clean delayed joins.
2. Always display **label arrival coverage** and **label-latency distribution** beside quality curves.
3. Counteract **self-selection bias** (labeling only agent-escalated tickets misses confident false negatives) with a small (0.5–2%) **unconditional stratified random human audit**.
4. Review and version reference windows intentionally—never auto-replace them just to silence drift alerts.

## Self-Check

1. **Scenario: "Account Issues" doubled in traffic share; overall labeled quality holds steady at 88%, yet label coverage fell from 60% to 20%. State what is proven, what is unproven, and your first three diagnostic steps.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   - **Proven**: Input mix $P(X)$ shifted significantly, and 80% of current traffic now lacks ground-truth quality labels.
   - **Unproven**: True overall quality (the unlabeled 80% may sit heavily inside surging account issues or reflect a broken backfill job) and whether concept drift occurred.
   - **Next steps**: ① Check label-backfill ETL health and upstream schema contracts; ② slice label coverage by intent to uncover selection bias; ③ run an immediate random human spot-check on incoming account-issue traces while verifying recent UI/product changes.
   </details>

2. **Why can't you compare live embeddings from a newly upgraded embedding model against the old model's reference distribution?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Different embedding models (or even version/dimension/normalization changes) inhabit incompatible vector spaces. Computing cosine/L2 drift across different embedding spaces fires massive meaningless alarms. Always rebuild and version the reference distribution upon model swaps, and ground final judgment in retrieval Recall and task success.
   </details>

3. **How can production quality collapse catastrophically even when input distribution $P(X)$ stays rock-steady ($\text{TVD} \approx 0.02$)? Give a concrete agent example.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Through **concept drift** ($P(Y \mid X)$ changes while $P(X)$ does not). For instance, when a company updates its refund window from 30 days to 14 days, customers ask the exact same questions ($P(X)$ barely moves), yet an agent citing stale RAG docs or prompts suddenly gives wrong answers every time. Pair input monitoring with knowledge-freshness checks, delayed ground truth, and random audits.
   </details>

## Summary & Next Step

When drift, bugs, or safety breaches cross from investigation into live customer or data harm, structured incident response takes over. Next, we apply **NIST SP 800-61 Rev. 3** and Google SRE practices to **containment, post-rollback side-effect remediation, and blameless postmortems**. Continue to [[observability-and-monitoring/production-monitoring/07-incident-response-and-postmortems|Incident Response and Postmortems]].

## Verified References

- [Google Developers: Rules of Machine Learning](https://developers.google.com/machine-learning/guides/rules-of-ml) (verified 2026-12-04)
- [Bifet & Gavaldà (2007): Learning from Time-Changing Data with Adaptive Windowing (ADWIN)](https://www.cs.upc.edu/~gavalda/papers/adwin06.pdf) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
