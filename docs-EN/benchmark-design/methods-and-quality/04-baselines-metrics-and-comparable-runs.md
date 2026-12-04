---
title: "Baselines, Metrics, and Comparable Runs"
aliases:
  - Comparable benchmark runs
  - Baselines metrics and protocol
tags:
  - benchmark
  - metrics
  - comparability
difficulty: advanced
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Benchmark设计/02-方法与质量/04-基线指标与可比运行.md
translation_source_hash: 2c73d47f4ef62417062b3b12426c818478f9b63bf47ec35bab8463d602270e5d
translation_route: zh-CN/Benchmark设计/02-方法与质量/04-基线指标与可比运行
translation_default_route: zh-CN/Benchmark设计/02-方法与质量/04-基线指标与可比运行
---

# Baselines, Metrics, and Comparable Runs

> [!abstract] Core Mental Model
> - **Absolute scores without strong baselines carry no decision signal**: include both a cheap floor baseline (simple rule or small model) and your current production baseline so gains can be judged against real cost and complexity.
> - **When protocols diverge, return `INCOMPARABLE` immediately—never rank first and bury the mismatch in a footnote**: one extra step, retry, or tool permission invalidates head-to-head ranking.
> - **Separate `Missing` (contract error), `Timeout/Error` (scored failure in the denominator), and `Unknown` (explicitly audited indeterminate state)**: never silently drop hard items from the denominator.
> - **`temperature=0` does not guarantee bit-exact determinism**: MoE dynamic batching, GPU floating-point reduction order, backend updates, and tool jitter still induce variance across runs.

## Problem & Intuition: How One Extra Retry Invalidates an Entire Leaderboard

An engineering group benchmarked three coding agents side by side:
- System A ran with `max_steps=8, timeout=30s` and scored 72%.
- System B quietly configured `max_steps=15, timeout=90s` with 2 automatic retries and scored 80%.
- System C timed out on 12 hard issues; a helper script silently ran `dropna()` on empty outputs and reported 84% over the 88 easy survivors—crowning System C "winner"!

Comparing a calculator against mental math while deleting missed problems is surprisingly common in ad-hoc benchmarks. Credible comparisons enforce **protocol parity and denominator contracts in code** before computing a single metric.

## Protocol Parity & Comparability Gate Flow

```mermaid
flowchart TD
    SPEC["Frozen Benchmark Spec\nEnv / Tools / Reset / Max Steps / Timeout / Trials"] --> CMP{"Verify Field-by-Field Parity\nBaseline & Candidate == Spec?"}
    CMP -->|"Any budget/tool/env mismatch"| INC["Return INCOMPARABLE\nRefuse head-to-head ranking! Route to Open Division"]
    CMP -->|"Strict parity confirmed"| COV{"Coverage Completeness Check\nAll Frozen Test IDs x Trial Count present?"}
    COV -->|"Any missing case or trial"| ERR["Contract Error (Exit Code 2)\nReject entire bundle; never shrink denominator"]
    COV -->|"100% coverage"| RUN["Apply Frozen Denominator Rules\nTimeout/Error -> fail; Unknown -> explicit count"]
    RUN --> OUT["Publish Multi-Dim Results\nPrimary + Hard Gates + Macro/Micro + Cost/Latency"]
```

## Anchor Every Benchmark with Two Baselines

1. **Floor Baseline**: a simple rule, majority-class baseline, or single-shot small model. It acts as a sanity check—if a complex multi-agent harness beats a regex rule by only 3 points, either the tasks are trivial or the system is over-engineered.
2. **Production / Strong Reference Baseline**: your current live system or a widely reproduced open reference. Candidates must justify their added latency, risk, and token spend relative to what you already ship.

## Micro (Weighted) vs. Macro Averages

Consider two slices:
- Stratum A (routine lookups, 90 items): 90% accuracy (81/90).
- Stratum B (high-risk disputes, 10 items): 20% accuracy (2/10).

- **Micro (sample-weighted)**: $(81 + 2)/100 = 83\%$—dominated by Stratum A.
- **Macro (unweighted mean of strata)**: $(90\% + 20\%)/2 = 55\%$—forces every stratum to carry equal diagnostic weight, instantly surfacing Stratum B's collapse.

Report both alongside exact per-stratum counts $n_s$.

## Handling `Missing`, `Timeout/Error`, and `Unknown` Without Cheating

| Anomaly | True Meaning | Correct Handling | Strictly Forbidden |
| --- | --- | --- | --- |
| **`Missing`** | Result bundle omits one or more frozen tasks or trials | **Reject the entire bundle as a Contract Error (Exit Code 2)** | Running `dropna()` and averaging easier survivors |
| **`Timeout` / `Error`** | System exceeded frozen time/step limits or crashed | **Keep in denominator as `fail` (0)** and report timeout/error rate separately | Filtering out timed-out tasks |
| **`Unknown`** | Record exists, but grader failed to inspect state or judge abstained | **Never drop**; report `unknown_count` and apply conservative frozen gate rule (fail or `REVIEW`) | Quietly counting as pass or deleting |

## Concrete Code: Python 3.12+ Protocol Parity Guard (`INCOMPARABLE` First)

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class RunProtocol:
    environment_id: str
    tool_set_version: str
    reset_policy: str
    max_steps: int
    timeout_seconds: int
    max_retries: int
    trials_per_task: int


def check_protocol_comparability(
    frozen_spec: RunProtocol,
    baseline_run: RunProtocol,
    candidate_run: RunProtocol,
) -> tuple[bool, list[str]]:
    """Mark INCOMPARABLE immediately if any critical protocol field diverges from the frozen spec."""
    mismatches: list[str] = []
    fields = (
        "environment_id",
        "tool_set_version",
        "reset_policy",
        "max_steps",
        "timeout_seconds",
        "max_retries",
        "trials_per_task",
    )
    for field_name in fields:
        spec_val = getattr(frozen_spec, field_name)
        base_val = getattr(baseline_run, field_name)
        cand_val = getattr(candidate_run, field_name)
        if base_val != spec_val:
            mismatches.append(f"baseline.{field_name}={base_val!r} != spec.{field_name}={spec_val!r}")
        if cand_val != spec_val:
            mismatches.append(f"candidate.{field_name}={cand_val!r} != spec.{field_name}={spec_val!r}")

    return len(mismatches) == 0, mismatches
```

When architectural differences genuinely require different tools or budgets (e.g., single-turn RAG vs. autonomous multi-turn research agent), adopt **MLPerf's Closed Division (strict parity) vs. Open Division (full-system utility-cost Pareto comparison)** rather than stuffing unequal runs onto one leaderboard.

## Why `temperature=0` Still Produces Run-to-Run Variance

Even at `temperature=0`, 2026 inference stacks exhibit non-determinism from four sources:
1. **Dynamic batching on sparse MoE clusters**: varying batch membership alters expert routing and floating-point reduction order, flipping near-tie tokens;
2. **Silent serving-stack updates**: quantized kernel or attention changes alter logit distributions without renaming model IDs;
3. **External tool and network jitter**: transient timeouts, async race conditions, or clock-dependent outputs;
4. **Multi-turn compounding**: a single minor token shift on turn 1 can branch into a completely different tool trajectory by turn 4.

Always run multiple isolated trials under your frozen protocol even when `temperature=0`.

## Self-Check

1. **A candidate beats baseline by +6%, but logs show it raised `max_steps` from 8 to 12 and doubled token spend. Can you rank it above baseline and credit "stronger model reasoning"?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** First, changing `max_steps` violates frozen protocol parity, making the comparison **`INCOMPARABLE`** in a Closed Division. Second, even in an Open system-utility track, you cannot attribute the gain to model reasoning alone—you must present it honestly as a "+6% full-system gain purchased with +50% step budget and 2x token cost" on a quality-cost Pareto view.
   </details>

2. **Why must 2 missing cases reject the whole submission with a Contract Error (exit code 2), whereas 2 timed-out cases remain in the denominator as scored failures?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **Missing records break submission integrity**—allowing partial submissions lets anyone cherry-pick easy items by omitting hard ones. **Timeouts are real system behavior under frozen constraints**—an agent that exceeds the 30-second SLO fails live users, so keeping timeouts in the denominator as 0s measures true constrained reliability while exposing timeout rate separately.
   </details>

3. **Does setting `temperature=0` eliminate the need for multi-trial runs on multi-turn tool-using agents?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** Dynamic GPU/MoE batching, floating-point non-associativity, inference-engine updates, and tool timing jitter still introduce run-to-run variability at `temperature=0`, and multi-turn loops amplify tiny early differences into divergent trajectories. Multi-trial protocols remain essential.
   </details>

## Summary & Next Step

Protocol parity guarantees fair comparisons—but fairness still fails if your sample size lacks the power to distinguish real gains from noise. Next, we dive into **statistical power, Minimum Detectable Effect (MDE) sizing, and reproducible benchmark report cards**. Continue to [[benchmark-design/methods-and-quality/05-reproducibility-statistics-and-results-reporting|Reproducibility, Statistics, and Results Reporting]].

## Verified References

- [MLPerf Inference Rules (Closed vs. Open Divisions)](https://github.com/mlcommons/inference_policies/blob/master/inference_rules.adoc) (verified 2026-12-04)
- [Liang et al. (2022): Holistic Evaluation of Language Models (HELM)](https://openreview.net/forum?id=iO4LZibEqW) (official repo in maintenance mode since 2026-06-01)
- [NIST AI RMF 1.0 Core: Measure](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) (verified 2026-12-04)
- [OpenAI: A shared playbook for trustworthy third-party evaluations](https://openai.com/index/trustworthy-third-party-evaluations-foundations/) (verified 2026-12-04)
