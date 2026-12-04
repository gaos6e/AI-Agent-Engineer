---
title: "Pareto Trade-Offs and Sensitivity Analysis"
tags:
  - AI-Agent-Engineer
  - llm
  - pareto
  - model-routing
  - decision-analysis
aliases:
  - Multi-Objective Model Selection
  - Cascade Model Routing and Pareto Tradeoffs
difficulty: intermediate
estimated_minutes: 60
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 现代LLM与推理模型/07-Pareto权衡与敏感性分析.md
translation_source_hash: 917ca67e9add22b6a2abfe68a6e78797bff6bf340697505330997e99d341eb94
translation_route: zh-CN/现代LLM与推理模型/07-Pareto权衡与敏感性分析
translation_default_route: zh-CN/现代LLM与推理模型/07-Pareto权衡与敏感性分析
---

# Pareto Trade-Offs and Sensitivity Analysis

> [!abstract] Core Mental Model
> - **Prune dominated candidates first, then decide explicitly on the Pareto frontier**: Whenever Candidate A matches or beats Candidate B across quality, P95 latency, and unit cost—and strictly wins on at least one—eliminate B immediately so decision makers focus only on genuine tradeoffs.
> - **Never normalize with dynamic pool-dependent Min-Max; anchor utilities to fixed budget gates (Headroom Utility)**: Dynamic Min-Max triggers **Rank Reversal**—adding one terrible model to the spreadsheet can mysteriously flip #1 and #2!
> - **Cascade and Model Routing leapfrog every single standalone model on the Cost-Quality Pareto frontier**: Handling ~80% of routine requests with a compact fast model and escalating only the ~20% hard or failed-verification cases to a frontier reasoning model often achieves near-flagship accuracy at a fraction of the bill.

## Problem and Intuition: Why One Standalone Frontier Model Almost Always Loses to a Two-Tier Cascade

After filtering hard gates and running multi-trial benchmarks, teams typically face 3–4 eligible finalists:
- **Candidate Alpha (Frontier Reasoning)**: 92% success, 6.8 s P95 latency, `0.045 USD`/task;
- **Candidate Beta (Mid-Tier Generalist)**: 86% success, 2.4 s P95 latency, `0.012 USD`/task;
- **Candidate Gamma (Compact Fast)**: 78% success, 0.9 s P95 latency, `0.002 USD`/task;
- **Candidate Delta (Legacy Heavy)**: 82% success, 5.5 s P95 latency, `0.030 USD`/task.

Two striking insights jump straight off the table:
1. **Delta is strictly dominated by Beta**: Beta wins on accuracy (86% > 82%), speed (2.4 s < 5.5 s), *and* price (`0.012 USD` < `0.030 USD`). No rational weight choice ever picks Delta—prune it immediately!
2. **Alpha, Beta, and Gamma form the standalone Pareto frontier**—yet what if leadership needs 90%+ accuracy while staying near a `0.012 USD`/task budget? No standalone model hits that point; breaking through requires **Cascade / Model Routing**!

## Architecture and Mechanism 1: Pareto Pruning, Rank-Safe Headroom Utility, and Declared Weight Sensitivity

### 1. Budget-Anchored Headroom Utility (Zero Rank Reversal)

Quality climbs upward while latency and cost improve downward. **Never** normalize using pool-dependent `(x - min) / (max - min)`: inserting or removing a slow/expensive outlier reshapes the scale and can arbitrarily swap top-ranked candidates!

Instead, anchor every downward metric to its fixed pre-committed hard gate—and always display raw physical units alongside utility:

$$\text{latency\_headroom} = \max\left(0,\; 1 - \frac{\text{p95\_ms}}{\text{latency\_gate\_ms}}\right), \qquad \text{cost\_headroom} = \max\left(0,\; 1 - \frac{\text{avg\_cost}}{\text{cost\_gate}}\right)$$

Because the denominator is a fixed business budget cap, every candidate's score is **completely invariant to adding or dropping other models**.

### 2. Three Pre-Registered Weight Scenarios (Sensitivity Analysis)

Weighted composite scores are decision aids, never natural law. Pre-register three contrasting weight profiles *before* viewing results:
- **Baseline (Balanced)**: Quality 0.55 / Latency 0.20 / Cost 0.25;
- **Quality-First**: Quality 0.75 / Latency 0.10 / Cost 0.15;
- **Efficiency-First**: Quality 0.35 / Latency 0.30 / Cost 0.35.

If the top rank flips across scenarios (`winner_stable_across_declared_weights = false`), surface **"preference-sensitive"** prominently and hand raw metrics plus Pareto tradeoffs to product and engineering owners for an explicit sign-off—never pretend there is a single objective winner.

> [!note] Scope of Discrete Scenario Checks
> Testing three declared profiles (matching Lesson 8's `sensitivity_scope: declared_weight_sets_only`) verifies stability only at those three points—not across the entire continuous weight simplex or trial sampling noise. Whenever the gap between #1 and #2 sits inside trial variance, treat them as tied and decide by operational risk and portability.

## Architecture and Mechanism 2: Breaking the Frontier with Cascade & Model Routing

Here is how combining a fast model, a deterministic verifier/confidence gate, and a frontier reasoning escalation path **shifts the achievable Cost-Quality Pareto frontier outward**:

```mermaid
flowchart LR
    REQ["Incoming Task"] --> ROUTE{"1. Lightweight Router / Complexity Gate (Rules or micro-classifier)"}
    ROUTE -->|"Known hard (multi-file refactor / clause conflicts)"| STRONG["Frontier Reasoning Model (Medium/High thinking budget)"]
    ROUTE -->|"Routine path (~80% traffic)"| FAST["Compact Fast Model (Low spend / rapid TTFT)"]
    FAST --> VER{"2. Deterministic Verifier / Evidence & Confidence Gate"}
    VER -->|"Clears all checks (~75% resolved!)"| DONE["Return Immediately (Fast + ultra-low cost)"]
    VER -->|"Failed check / missing evidence / low confidence (~25% escalated)"| STRONG
    STRONG --> VER2["Final Verification & Guardrails"] --> DONE
```

Check the real unit economics using the finalists above:
- Sending 100% traffic to Frontier Reasoning Alpha: **92%** accuracy, **`0.045 USD`/task**;
- Cascade routing (Gamma tries 100%, deterministic verifier/confidence gate escalates the 25% hard cases to Alpha):
  - Expected unit cost: $0.002 + 0.25 \times 0.045 = 0.01325\text{ USD}$ (**70.5% bill reduction!**);
  - Median latency plummets (75% of users finish in 0.9 s!);
  - End-to-end accuracy lands at **90%–91.5%**, handily beating the standalone `0.012 USD` mid-tier Beta (86%)!

**The one strict requirement for cascades**: You need a **cheap, high-recall escalation signal**—unit tests, SQL checks, verbatim evidence offsets, or well-calibrated confidence scores. Without a reliable signal catching when the fast model erred, escalation won't trigger in time.

## Engineering Practice: Python 3.12+ Pareto Frontier and Cascade Economics Simulator

```python
from __future__ import annotations
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class CandidatePoint:
    name: str
    quality: float       # Higher is better [0, 1]
    p95_ms: float        # Lower is better
    avg_cost_usd: float  # Lower is better


def dominates(a: CandidatePoint, b: CandidatePoint) -> bool:
    """A dominates B iff A is at least as good on every metric and strictly better on >= 1."""
    not_worse = (
        a.quality >= b.quality
        and a.p95_ms <= b.p95_ms
        and a.avg_cost_usd <= b.avg_cost_usd
    )
    strictly_better = (
        a.quality > b.quality
        or a.p95_ms < b.p95_ms
        or a.avg_cost_usd < b.avg_cost_usd
    )
    return not_worse and strictly_better


def pareto_frontier(candidates: list[CandidatePoint]) -> list[CandidatePoint]:
    return [
        cand for cand in candidates
        if not any(other.name != cand.name and dominates(other, cand) for other in candidates)
    ]


def simulate_cascade(
    fast: CandidatePoint,
    strong: CandidatePoint,
    *,
    escalation_rate: float,
    cascade_quality: float,
) -> CandidatePoint:
    """Estimate expected unit cost and tail-latency impact of fast -> strong cascade routing."""
    if not 0.0 <= escalation_rate <= 1.0:
        raise ValueError("escalation_rate must be in [0, 1]")
    expected_cost = fast.avg_cost_usd + escalation_rate * strong.avg_cost_usd
    # Whenever >= 5% of calls escalate, P95 latency pays BOTH fast + strong hops serially
    p95_est = (fast.p95_ms + strong.p95_ms) if escalation_rate >= 0.05 else fast.p95_ms
    return CandidatePoint(
        name=f"cascade({fast.name}->{strong.name}@{escalation_rate:.0%})",
        quality=cascade_quality,
        p95_ms=round(p95_est, 1),
        avg_cost_usd=round(expected_cost, 5),
    )
```

Notice the sharp operational insight in `simulate_cascade`: **while cascades slash average latency and total spend dramatically, any escalation rate ≥ 5% means the P95 tail incurs *both* fast-model and strong-model latencies sequentially!** When strict P95 tail latency matters more than average cost, prefer an upfront **direct classifier router** that sends hard queries straight to the strong model on hop one.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Operational Hazard | Better Engineering Practice |
| --- | --- | --- |
| "Normalize metrics with pool Min-Max `(x - min) / (max - min)`" | Adding/removing a weak outlier flips top-candidate ranks (Rank Reversal) | Anchor utility to fixed hard-gate headroom and always report raw units |
| "Score gate-failing models anyway with a 'needs legal review' note" | High scores invite executive pressure to bypass compliance floors | Exclude gate failures completely before computing scores or frontiers |
| "Tweak weights after seeing scores until your favorite model wins" | Turns evaluation into confirmation-bias theater | Lock 3 contrasting weight sets upfront; flag preference sensitivity openly |
| "Deploy cascade routing without measuring verifier false negatives" | Confident fast-model mistakes slip past weak gates and tank end-to-end quality | Anchor escalation on deterministic verifiers or calibrated thresholds and measure miss rates |

## Practice and Self-Check

Hands-on drill: Run `pareto_frontier()` and `simulate_cascade()` on 4 anonymous candidates (including 1 deliberately dominated model) plus 1 cascade candidate, observing how pruning and cascade cost/P95 tradeoffs behave.

1. What mathematical flaw breaks pool-dependent Min-Max normalization in model scorecards, and how does fixed-gate Headroom Utility solve it?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Rank Reversal**: Because `min` and `max` depend on whichever candidates happen to be in the table, adding one absurdly slow/expensive candidate compresses score gaps among good candidates and can reverse #1 and #2 arbitrarily.
- **Headroom Utility** (`max(0, 1 - value / gate)`) normalizes against fixed business limits so every candidate's score is completely independent of unrelated entries.
</details>

2. When does **cascade routing (fast model → verify → escalate to reasoning model)** outperform a single model cleanly, and when is an **upfront direct router** preferable?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Cascade excels** when you have a cheap, reliable post-check (unit tests, SQL execution, verbatim offset verification, calibrated confidence) and 65%–85% of traffic passes on the fast tier.
- **Upfront direct routing wins** when (1) there is no trustworthy automated verifier to detect fast-model errors, or (2) strict P95 latency SLOs cannot tolerate the sequential `fast + strong` latency paid by escalated requests.
</details>

3. If your three declared weight scenarios (Balanced, Quality-First, Efficiency-First) produce different #1 models, is the scorecard broken? What should happen next?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Not broken—that is the scorecard doing its exact job**, honestly exposing a real preference tradeoff!
- Do not rig the weights to manufacture artificial stability; label the decision **"preference-sensitive,"** present the raw metrics, failure slices, and Pareto frontier to product and engineering owners, sign off on the explicit priority (quality vs. cost), and record re-evaluation triggers.
</details>

4. Why must an auditable model decision record list explicit **re-evaluation triggers**? Give three concrete examples.
<details>
<summary>Show Reference Answer & Explanation</summary>

- Frontier pricing, reasoning capabilities, and policies move rapidly—today's Pareto winner can become dominated within six months.
- Concrete triggers: (1) vendor deprecation notice or silent drift alert on the active snapshot; (2) a new release cutting cost ≥ 30% at equal quality or adding step-change reasoning accuracy; (3) live distribution shift dropping a key slice below gate, or an expiring compliance addendum.
</details>

## Next Steps and Related Courses

- Put the entire selection pipeline to the test in [[modern-llms-and-reasoning/08-project-auditable-model-selection-scorecard|08 Project: Auditable Model-Selection Scorecard]], running the offline CLI and all 20 unit tests!

## References

- [Stanford CRFM: HELM: Holistic Evaluation of Language Models](https://crfm.stanford.edu/helm/index.html)
- [Chen et al.: FrugalGPT: How to Use Large Language Models While Reducing Cost and Improving Performance](https://arxiv.org/abs/2305.05176)
- [NIST: Generative Artificial Intelligence Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
- [Mitchell et al.: Model Cards for Model Reporting](https://doi.org/10.1145/3287560.3287596)
