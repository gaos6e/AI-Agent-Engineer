---
title: "Offline, Online, Statistics, and Regression"
aliases:
  - Offline online evaluation and regression
  - Pass@k vs Pass^k
tags:
  - evaluation
  - statistics
  - pass-hat-k
  - regression-testing
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "TAU-bench (Yao et al., 2024), Codex HumanEval (Chen et al., 2021), NIST/SEMATECH, Anthropic Agent Evals, Koehn (2004), and MLflow 3 verified through 2026-12-04"
lang: en
translation_key: 评测体系/02-方法与质量/06-离线在线统计与回归.md
translation_source_hash: 5b64e1c0dee58e945b5e58cbe6e356fb623cf09cb8bcdb49648d2e679f8e67a1
translation_route: zh-CN/评测体系/02-方法与质量/06-离线在线统计与回归
translation_default_route: zh-CN/评测体系/02-方法与质量/06-离线在线统计与回归
---

# Offline, Online, Statistics, and Regression

> [!abstract] Core Mental Model
> - **$\text{pass}@k$ measures capability ceiling (at least one lucky hit); $\text{pass}^k$ measures enterprise reliability (all $k$ trials succeed)**: at a 70% single-trial pass rate, $\text{pass}@5 \approx 99.8\%$ looks nearly solved while $\text{pass}^5 \approx 16.8\%$ exposes a production disaster.
> - **Compare candidate vs. baseline using paired per-task differences and family-cluster bootstrap**: subtracting unpaired totals wastes statistical power, while treating repeated trials of the same task as independent tasks artificially shrinks confidence intervals.
> - **Offline evals decide whether a candidate earns a canary slot; online experiments decide whether real users benefit**: high offline scores never justify skipping canary guardrails and automated rollback.
> - **Regression loops are strictly one-way and human-gated**: production anomalies require triage, redaction, and minimal reproduction before joining a new versioned dataset—never auto-overwriting a frozen split.

## Problem & Intuition: How "82% Beats 80%" and "98% Pass@5" Mislead Engineering Teams

Two statistical blunders repeatedly burn agent teams in 2025–2026:

- **Blunder A (Celebrating sampling noise)**: A team runs 100 test cases once each. Baseline scores 80%; a new prompt scores 82%. They announce a "+2-point win." Next morning, an identical re-run scores 81% vs. 79%—the +2 points sat squarely inside random sampling noise.
- **Blunder B (Selling $\text{pass}@k$ to an enterprise customer-support stakeholder)**: Borrowing habits from code-generation benchmarks, a team runs each refund task 5 times, counts a task passed if *any* 1 of 5 succeeds, and proudly reports `pass@5 = 98.4%`. Once launched, customer escalations spike—because real customers give a support agent **one** shot, and operations demands consistent policy compliance across hundreds of consecutive interactions, where a 56% single-shot agent is effectively unusable.

Defeating statistical illusions requires two precision tools: **choosing honestly between $\text{pass}@k$ and $\text{pass}^k$**, and **quantifying uncertainty with paired family-cluster bootstrap**.

## Offline-to-Online Statistical Decision Pipeline

```mermaid
flowchart LR
    DEV["Daily Iteration\nDev split + Fast smoke"] --> OFF["Frozen Offline Suite\nn independent trials per task"]
    OFF --> MET["Compute Core Metrics\nPass@k / Pass^k / Hard gates / Cost"]
    MET --> BOOT["Family-Cluster Paired Bootstrap\nCandidate - Baseline 95% CI"]
    BOOT -->|"Hard-gate fail or significant regression"| REJ["BLOCK / Return to dev"]
    BOOT -->|"CI spans 0 or soft gate triggered"| REV["REVIEW / Expand sample or human check"]
    BOOT -->|"All hard gates pass + quality meets bar"| CAN["5% Production Canary\nIndependent safety/latency/cost guardrails"]
    CAN -->|"Guardrail breach"| RB["Auto-Rollback + Incident Triage"]
    CAN -->|"Observation window clean"| FULL["Progressive Full Rollout"]
    RB --> REG["Human Redaction & Minimal Repro\nPublish new Regression version"]
    REG --> OFF
```

## Deep Dive: $\text{pass}@k$ vs. $\text{pass}^k$ (HumanEval vs. $\tau$-bench)

Run each task $n$ independent times in a freshly reset environment and observe $c$ successes ($0 \le c \le n$). Rather than raising empirical proportions directly to the $k$-th power (which introduces bias), use the exact **unbiased combinatorial estimators** (requiring $n \ge k$):

### 1. $\text{pass}@k$ (Chen et al., 2021, Codex / HumanEval)

Probability that **at least one** of $k$ randomly drawn independent trials succeeds:

$$
\text{pass}@k = \mathbb{E}_{\text{tasks}}\left[ 1 - \frac{\binom{n - c}{k}}{\binom{n}{k}} \right]
$$

### 2. $\text{pass}^k$ (Yao et al., 2024, $\tau$-bench)

Pronounced *"pass hat $k$"*—probability that **all $k$** randomly drawn independent trials succeed:

$$
\text{pass}^k = \mathbb{E}_{\text{tasks}}\left[ \frac{\binom{c}{k}}{\binom{n}{k}} \right]
$$

### The Numeric Reality Check

Assuming i.i.d. Bernoulli trials with true per-trial success probability $p$ ($\text{pass}@k \approx 1 - (1-p)^k$ and $\text{pass}^k \approx p^k$):

| Per-Trial $p$ | $\text{pass}@1$ (= $\text{pass}^1$) | $\text{pass}@3$ (any 1 of 3) | $\text{pass}^3$ (all 3 of 3) | $\text{pass}@5$ (any 1 of 5) | $\text{pass}^5$ (all 5 of 5) | Production Reality |
| --- | --- | --- | --- | --- | --- | --- |
| **0.50** | 50.0% | 87.5% | 12.5% | 96.9% | **3.1%** | Coin-flip behavior; unacceptable for unattended execution |
| **0.70** | 70.0% | 97.3% | 34.3% | **99.8%** | **16.8%** | $\text{pass}@5$ looks "solved," yet 5 in a row fails 83% of the time |
| **0.85** | 85.0% | 99.7% | 61.4% | 99.99% | **44.4%** | Strong for test-verified coding loops; still shaky for unsupervised support |
| **0.95** | 95.0% | 99.99% | 85.7% | 100.0% | **77.4%** | Viable enterprise automation bar with guardrails |
| **0.99** | 99.0% | 100.0% | 97.0% | 100.0% | **95.1%** | High-assurance financial/medical automation target |

**Match the metric to your product's actual recovery model:**

- **Use $\text{pass}@k$** when your runtime genuinely generates multiple candidates and selects the winner with a cheap deterministic verifier (Best-of-$N$): e.g., a coding agent generating 5 git patches and picking the one that passes unit tests, or a SQL generator validated against a read-only execution plan. Always report **cost-per-successful-task** alongside $\text{pass}@k$.
- **Require $\text{pass}^k$** when users get one real-time turn, actions carry external side effects, and enterprise policy demands consistent execution every time (e.g., $\tau$-bench retail/airline support, refund workflows, or IAM provisioning). Watching $\text{pass}^k$ drop across $k=1, 3, 5$ immediately strips away the illusion of brittle reliability.

> [!warning] Four Silent Killers of Trial Independence
> Both unbiased estimators assume independent trials starting from clean initial state. Four bugs silently invalidate them: ① failing to reset sandbox DB/filesystem state between trials; ② leaving an LLM response/semantic cache enabled so trials 2–5 replay trial 1; ③ hitting shared rate limits (HTTP 429) that correlate failures across concurrent trials; and ④ feeding prior trial failures into the next trial's prompt (that is a single retry-enabled run, not independent trials!).

## Estimands, Sampling Units, and Paired Cluster Bootstrap

### 1. Define Your Estimand and Resampling Unit First

Ask what population parameter you are estimating:
- *"Across the target task population, how much better is the candidate than the baseline?"* → Your sampling unit is the **Task**—or more strictly, the **`family_id` cluster** of correlated tasks. Aggregate each task's $n$ trials first (e.g., compute its $\text{pass}^k$), then bootstrap paired differences `(candidate - baseline)` by `family_id`.
- **Pseudoreplication trap**: Throwing 20 tasks × 10 trials = 200 raw rows into a row-level bootstrap pretends you observed 200 independent tasks, artificially shrinking standard errors by $\sqrt{10} \approx 3.16\times$ and flooding your pipeline with false positives.

### 2. Interpreting Confidence Intervals Honestly

- **Frequentist meaning**: Over repeated sampling under the same protocol, 95% of constructed intervals cover the true parameter—it does *not* mean "there is a 95% probability the true value sits inside this specific realized interval."
- **An interval spanning zero does NOT prove equivalence**: `[-0.03, +0.07]` merely indicates insufficient evidence to rule out either direction. To justify swapping to a cheaper model via **non-inferiority**, pre-specify a maximum tolerable degradation margin $\delta$ (e.g., $-0.02$) and require the 95% CI lower bound to exceed $-\delta$.
- **Beware multiple comparisons and peeking**: Testing 20 prompt variants across 15 slices and celebrating the single slice whose CI clears zero is pure noise mining. Freeze primary metrics and slices before looking at candidate scores, and treat unplanned discoveries as hypotheses to verify on a fresh holdout.

## Concrete Code: Python 3.12+ Unbiased $\text{pass}@k$, $\text{pass}^k$, and Paired Cluster Bootstrap

```python
from __future__ import annotations

import math
import random
from collections import defaultdict
from dataclasses import dataclass


@dataclass(frozen=True)
class TaskTrials:
    task_id: str
    family_id: str
    baseline_passes: int
    candidate_passes: int
    n_trials: int


def pass_at_k(n: int, c: int, k: int) -> float:
    """Unbiased pass@k estimator: probability at least 1 of k independent trials passes."""
    if not (1 <= k <= n) or not (0 <= c <= n):
        raise ValueError(f"Invalid parameters: n={n}, c={c}, k={k}")
    if n - c < k:
        return 1.0
    return 1.0 - math.comb(n - c, k) / math.comb(n, k)


def pass_hat_k(n: int, c: int, k: int) -> float:
    """Unbiased pass^k estimator (TAU-bench): probability all k independent trials pass."""
    if not (1 <= k <= n) or not (0 <= c <= n):
        raise ValueError(f"Invalid parameters: n={n}, c={c}, k={k}")
    if c < k:
        return 0.0
    return math.comb(c, k) / math.comb(n, k)


def paired_cluster_bootstrap_ci(
    tasks: list[TaskTrials],
    metric_fn,
    k: int,
    n_resamples: int = 4000,
    confidence: float = 0.95,
    seed: int = 20261204,
) -> dict[str, float]:
    """Fixed-seed paired bootstrap resampled at the family_id cluster level."""
    if not tasks:
        raise ValueError("tasks must be non-empty")

    family_diffs: dict[str, list[float]] = defaultdict(list)
    base_scores: list[float] = []
    cand_scores: list[float] = []

    for t in tasks:
        b = metric_fn(t.n_trials, t.baseline_passes, k)
        c = metric_fn(t.n_trials, t.candidate_passes, k)
        base_scores.append(b)
        cand_scores.append(c)
        family_diffs[t.family_id].append(c - b)

    clusters = list(family_diffs.values())
    rng = random.Random(seed)
    boot_means: list[float] = []

    for _ in range(n_resamples):
        sampled = [rng.choice(clusters) for _ in range(len(clusters))]
        flat = [d for cluster in sampled for d in cluster]
        boot_means.append(sum(flat) / len(flat))

    boot_means.sort()
    alpha = (1.0 - confidence) / 2.0
    lo_idx = max(0, int(math.floor(alpha * n_resamples)))
    hi_idx = min(n_resamples - 1, int(math.ceil((1.0 - alpha) * n_resamples)) - 1)

    base_mean = sum(base_scores) / len(base_scores)
    cand_mean = sum(cand_scores) / len(cand_scores)
    return {
        "baseline_mean": round(base_mean, 4),
        "candidate_mean": round(cand_mean, 4),
        "paired_delta": round(cand_mean - base_mean, 4),
        "ci_low": round(boot_means[lo_idx], 4),
        "ci_high": round(boot_means[hi_idx], 4),
        "n_tasks": len(tasks),
        "n_families": len(clusters),
    }


if __name__ == "__main__":
    # 10 tasks with n=5 trials each: baseline 3/5 (60%) vs candidate 4/5 (80%)
    demo = [
        TaskTrials(f"t-{i}", f"fam-{i // 2}", baseline_passes=3, candidate_passes=4, n_trials=5)
        for i in range(10)
    ]
    print("pass@3:", paired_cluster_bootstrap_ci(demo, pass_at_k, k=3))
    print("pass^3:", paired_cluster_bootstrap_ci(demo, pass_hat_k, k=3))
```

Running that example delivers an unforgettable lesson: comparing 3/5 (60%) against 4/5 (80%), `pass@3` already sits at `0.9000` vs. `1.0000` (making both look nearly saturated), whereas `pass^3` jumps from `0.1000` to `0.4000`—simultaneously revealing the massive reliability gap *and* warning you that even an 80% single-trial agent achieves only 40% three-in-a-row consistency!

## Complementarity Between Offline Evals and Online Experiments

| Stage | Primary Question | Strengths | Inherent Blind Spots | Decision Action |
| --- | --- | --- | --- | --- |
| **Offline Deterministic Smoke** | Did this commit break basic schemas or safety hard gates? | Seconds; near-zero cost; per-PR | Narrow task coverage | Block PR merge immediately |
| **Offline Frozen Multi-Trial Suite** | Does candidate beat or match baseline on $\text{pass}^k$, slices, and cost? | Paired control; repeatable resettable sandbox | Approximates real user distribution and live API jitter | Authorize promotion into Canary |
| **Online Canary / A-B Test** | How do real users, handoff rates, and latency respond? | True production traffic and dependency interactions | Real user blast radius; external confounders | Start at 1–5% traffic with auto-rollback |
| **Continuous Production Monitoring** | Is silent provider drift, latency decay, or abuse emerging? | 24/7 visibility | Proxy metrics and label latency | Alert, contain, and queue human-triaged candidates |

> [!info] MLflow 3 Evaluation Boundary (Verified 2026-12-04)
> If you adopt MLflow 3 for continuous evaluation, remember its two **non-interoperable** paths: classic ML uses `mlflow.models.evaluate()` with `EvaluationMetric`, whereas GenAI uses `mlflow.genai.evaluate()` with `Scorer` (legacy `mlflow.evaluate` is deprecated). Real-time trace-based automatic evaluation is an asynchronous LLM-judge workflow (not direct code-based scorers), looks back only a bounded window on enablement, and does not retroactively re-score previously graded traces when a judge config changes. Regardless of tooling, keep deterministic offline hard gates plus human-triaged production feedback loops.

See [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]] and [[evaluation-framework/methods-and-quality/08-offline-to-online-evidence-handoff-and-regression-loop|Offline-to-Online Evidence Handoff and Regression Loop]].

## Self-Check

1. **A refund-support agent succeeds on 80% of independent single trials (i.i.d.). Compute approximate $\text{pass}@4$ and $\text{pass}^4$, and explain why pitching $\text{pass}@4$ to business stakeholders is misleading.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   - $\text{pass}@4 \approx 1 - (1 - 0.8)^4 = 1 - 0.0016 = 99.84\%$;
   - $\text{pass}^4 \approx 0.8^4 = 40.96\%$.
   - **Why $\text{pass}@4$ misleads**: Refund execution is a single-shot, side-effecting live interaction; you cannot silently run a customer's refund four times and pick the one that worked. Reporting 99.84% implies near-zero defects, while $\text{pass}^4 = 40.96\%$ exposes the sobering reality that across four consecutive interactions, the agent fails at least once almost 60% of the time.
   </details>

2. **You evaluate 30 tasks with 5 independent trials each (150 total rows). A teammate bootstraps directly across all 150 rows and announces a statistically significant win (95% CI `[+0.02, +0.08]`). What is fatally wrong with this calculation?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   It commits **pseudoreplication (wrong sampling unit)**. The 5 trials of a single task share the same prompt, context, and difficulty profile—they are correlated repeated measures, not 5 independent draws from the task population. Inflating $N=30$ to $150$ artificially shrinks standard errors by roughly $\sqrt{5}$ and causes severe false positives. Aggregate within each task first (e.g., compute per-task $\text{pass}^k$), then bootstrap paired differences at the task or `family_id` cluster level.
   </details>

3. **A paired bootstrap comparing a smaller cheaper model against your production baseline yields a 95% CI of `[-0.025, +0.045]`. Can you declare the cheaper model "equivalent" and ship the migration?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** A confidence interval crossing zero only shows you lacked power to distinguish direction—it does *not* prove equality (*absence of evidence is not evidence of absence*). The lower bound `-0.025` leaves room for a real 2.5-point drop. To justify a cost-saving migration legitimately, pre-register a non-inferiority margin $\delta$ (e.g., `0.01`), collect enough tasks until the 95% CI lower bound sits strictly above $-\delta$, and verify all safety and slice hard gates pass.
   </details>

4. **Name two common engineering bugs in an automated eval harness that silently destroy trial independence.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Unclean state or enabled response caching**: failing to reset sandbox DB/filesystem snapshots between trials, or leaving an AI gateway's prompt/semantic response cache turned on so trials 2–5 echo trial 1 (faking 100% consistency); ② **Shared dependency rate-limiting**: blasting 5 concurrent trials against one rate-limited staging API, creating correlated HTTP 429 failures. Always isolate sandbox snapshots per trial, disable response caching (keeping prefix KV caching only where verified distribution-neutral), and throttle concurrency cleanly.
   </details>

## Summary & Next Step

You now have rigorous $\text{pass}@k$ / $\text{pass}^k$ estimators and paired cluster bootstrap intervals. Next, we turn quantitative results into auditable multi-dimensional release reports that survive executive and regulatory scrutiny. Continue to [[evaluation-framework/methods-and-quality/07-evaluation-reporting-audit-and-governance|Evaluation Reporting, Audit, and Governance]].

## Verified References

- [Yao et al. (2024): $\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045) (verified 2026-12-04)
- [Chen et al. (2021): Evaluating Large Language Models Trained on Code (Codex / HumanEval)](https://arxiv.org/abs/2107.03374) (verified 2026-12-04)
- [NIST/SEMATECH e-Handbook: What are confidence intervals?](https://www.itl.nist.gov/div898/handbook/prc/section1/prc14.htm) (verified 2026-12-04)
- [Koehn (2004): Statistical Significance Tests for Machine Translation Evaluation](https://aclanthology.org/W04-3250/) (verified 2026-12-04)
- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) (verified 2026-12-04)
- [MLflow 3 GenAI Automatic Evaluation & Evaluation APIs](https://mlflow.org/docs/latest/genai/eval-monitor/automatic-evaluations/) (verified 2026-12-04)
