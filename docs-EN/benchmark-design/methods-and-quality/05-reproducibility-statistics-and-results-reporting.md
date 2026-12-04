---
title: "Reproducibility, Statistics, and Results Reporting"
aliases:
  - Reproducible benchmark reporting
  - Benchmark statistics
  - Statistical power
tags:
  - benchmark
  - reproducibility
  - statistical-power
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
source_baseline: "NIST/SEMATECH, MLPerf Inference, Model Cards, Koehn (2004), and OpenAI Third-Party Evaluations Playbook (2026-05) verified through 2026-12-04"
lang: en
translation_key: Benchmark设计/02-方法与质量/05-复现统计与结果报告.md
translation_source_hash: 6bf09c0d28c51d187c238243be9d42fe038d2dad1946451e3684568e0a6a3183
translation_route: zh-CN/Benchmark设计/02-方法与质量/05-复现统计与结果报告
translation_default_route: zh-CN/Benchmark设计/02-方法与质量/05-复现统计与结果报告
---

# Reproducibility, Statistics, and Results Reporting

> [!abstract] Core Mental Model
> - **Compute statistical power *before* authoring tasks**: a 50-task benchmark has binomial sampling noise so wide it literally cannot distinguish a real $\pm 10\%$ difference reliably—wasting months debating noise.
> - **Paired comparisons dramatically cut your Minimum Detectable Effect (MDE)**: running baseline and candidate on the exact same tasks cancels out task-difficulty variance, leaving only discordant items to drive uncertainty.
> - **"It scored 87% on my laptop" is not auditable evidence**: reproducible result bundles freeze the harness, environment image, protocol, raw per-task × per-trial records, and content digests.
> - **Strictly separate pre-registered confirmatory analysis from post-hoc exploratory findings**—never mine 20 slices and publish only the luckiest winner.

## Problem & Intuition: Why a 60-Task Benchmark Cannot Detect a +3% Upgrade

A team painstakingly crafted 60 realistic multi-step agent tasks to evaluate quarterly model upgrades. Baseline scored 75.0% (45/60); the new 40%-more-expensive model scored 78.3% (47/60)—a difference of just 2 tasks.

Executives asked whether the +3.3% lift justified a 40% cost jump. Running the power math settled the debate instantly: at $n=60$, two-sided $\alpha=0.05$, 80% power, and a 15–20% paired discordant rate, the benchmark's **Minimum Detectable Effect (MDE)** is roughly **12–16 percentage points**. Mathematically, a 60-task suite *cannot* reliably distinguish a 3–5% upgrade from coin-flip luck.

Sizing your benchmark with MDE math up front prevents expensive dead ends.

## Reproducible Benchmark Evidence & Statistical Pipeline

```mermaid
flowchart LR
    PWR["1. Pre-Build Power Sizing\nTarget MDE + 80% Power -> Required Independent N"] --> RUN["2. Frozen Protocol Execution\nBaseline & Candidate run same N x R"]
    RUN --> ART["3. Raw Artifact Archive\nSpec + Cases + Harness + Per-Task/Trial outputs"]
    ART --> STAT["4. Paired Statistical Analysis\nd_i = Cand_i - Base_i + Cluster Bootstrap 95% CI"]
    STAT --> VAL["5. Validity Audit\nExposure states + Broken-item sensitivity"]
    VAL --> CARD["6. Benchmark Report Card\nSHA-256 Fingerprint + Slices + Costs + Limits"]
```

## Statistical Power and Minimum Detectable Effect (MDE)

For binary task success at two-sided significance $\alpha=0.05$ ($z_{1-\alpha/2} \approx 1.96$) and 80% power ($z_{1-\beta} \approx 0.84$):

### 1. Unpaired Two-Sample Size (Per Group)

Comparing two unrelated task sets wastes huge variance:

$$
n_{\text{unpaired}} \approx \frac{\left(z_{1-\alpha/2} + z_{1-\beta}\right)^2 \cdot \left[p_1(1-p_1) + p_2(1-p_2)\right]}{\Delta^2}
$$

### 2. Paired Same-Task Size (McNemar / Paired Difference)

When both systems run on the **same independent tasks**, variance depends only on the **discordant rate** $p_{\text{disc}} = p_{01} + p_{10}$ (the fraction of tasks where one passes and the other fails):

$$
n_{\text{paired}} \approx \frac{\left(z_{1-\alpha/2} + z_{1-\beta}\right)^2 \cdot p_{\text{disc}}}{\Delta^2}
$$

Look at the stark engineering numbers ($p \approx 0.75$, $\alpha=0.05$, 80% power, $p_{\text{disc}} = 0.20$):

| Target MDE ($\Delta$) | Unpaired Tasks Needed | Paired Independent Tasks Needed | Practical Meaning |
| --- | --- | --- | --- |
| **$\pm 10\%$** (generational leap) | ~294 | **~157** | Affordable for small internal team benchmarks |
| **$\pm 5\%$** (quarterly model upgrade) | ~1,176 | **~628** | Mid-sized flagship tier (cf. SWE-bench Verified = 500 tasks) |
| **$\pm 2\%$** (fine-tuning / cost-down swap) | ~7,350 | **~3,925** | Requires automated code verifiers; infeasible by hand |

> [!tip] Why SWE-bench Verified chose 500 tasks
> Power math explains the economics of real-world benchmarks: 500 high-purity executable tasks puts paired MDE near 4–6% at feasible container compute cost. Conversely, a 50-task suite can only separate systems differing by ~15%+—ranking 78% vs. 81% on 50 items is pure noise sorting.

## Concrete Code: Python 3.12+ Power & MDE Sizing Calculator

```python
from __future__ import annotations

import math
from statistics import NormalDist


def required_paired_tasks(
    mde: float,
    discordant_rate: float = 0.20,
    alpha: float = 0.05,
    power: float = 0.80,
) -> int:
    """Minimum independent paired tasks needed to detect `mde` at target power."""
    if not (0 < mde < 1) or not (0 < discordant_rate <= 1):
        raise ValueError("mde and discordant_rate must lie in (0, 1]")
    nd = NormalDist()
    z_alpha = nd.inv_cdf(1.0 - alpha / 2.0)
    z_beta = nd.inv_cdf(power)
    n = ((z_alpha + z_beta) ** 2) * discordant_rate / (mde ** 2)
    return math.ceil(n)


def detectable_mde_given_n(
    n_tasks: int,
    discordant_rate: float = 0.20,
    alpha: float = 0.05,
    power: float = 0.80,
) -> float:
    """Given N independent tasks, return the smallest paired delta detectable at target power."""
    if n_tasks <= 0:
        raise ValueError("n_tasks must be positive")
    nd = NormalDist()
    z_alpha = nd.inv_cdf(1.0 - alpha / 2.0)
    z_beta = nd.inv_cdf(power)
    return round((z_alpha + z_beta) * math.sqrt(discordant_rate / n_tasks), 4)


if __name__ == "__main__":
    for delta in (0.10, 0.05, 0.03):
        print(f"Target MDE={delta:.0%} -> need ~{required_paired_tasks(delta)} independent tasks")
    for n in (50, 150, 500):
        print(f"With N={n} tasks -> reliable MDE is ~{detectable_mde_given_n(n):.1%}")
```

Print `detectable_mde_given_n(len(tasks))` right at the top of every Benchmark Report Card so readers immediately understand the instrument's resolution limit.

## Minimal Auditable Benchmark Report Card Checklist

Every shared result bundle should include eight machine-readable sections:
1. **Identity & digest**: `benchmark_id`, `benchmark_version`, and SHA-256 fingerprint over spec + cases + protocol + results (proves byte consistency, not machine trustworthiness or legal provenance);
2. **Complete SUT & harness pin**: model snapshot, prompt hash, container image/deps, tool schemas, reset policy, and seeds;
3. **Effective sample size & power**: total tasks, unique `family_id`s, trials per task, and theoretical MDE;
4. **Paired effect size & uncertainty**: absolute score, paired delta $\bar{d}$, family-cluster bootstrap 95% CI (report effect size and practical cost, never $p$-value alone);
5. **Strata & hard-gate breakdown**: per-slice `(n, pass_rate, CI)`, safety hard-gate counts, `Unknown` and timeout tallies;
6. **Resource footprint**: p50/p95 latency, mean steps, and cost-per-successful-task;
7. **Exposure & adaptation disclosure**: four-state contamination registry, submission count, feedback granularity, and confirmatory vs. exploratory demarcation;
8. **Limitations & sign-off**: non-goals, broken-item sensitivity (raw + adjusted scores), approver, and expiry date.

## Self-Check

1. **Why does running both systems on the *same* 300 paired tasks yield far higher statistical power than running System A on 150 tasks and System B on a separate 150 tasks?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Individual benchmark tasks vary wildly in difficulty (from 99% trivial to 10% brutal). Unpaired evaluation folds that massive inter-task variance directly into sampling error. Paired evaluation computes per-task differences $d_i = \text{Cand}_i - \text{Base}_i$ so every item both systems pass or both fail contributes zero noise—eliminating task-difficulty variance and typically cutting required sample size by more than half.
   </details>

2. **A 40-task agent benchmark shows Candidate 80.0% (32/40) vs. Baseline 75.0% (30/40). How do you use MDE/power math to argue against immediately migrating to a much pricier model?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   At $N=40$, $p_{\text{disc}} \approx 0.20$, and 80% power, paired MDE is $(1.96 + 0.84)\sqrt{0.20/40} \approx 19.8\%$. A 5-point lead (2 flipped tasks) sits deep inside sampling noise with a wide CI crossing zero. Either expand the independent task pool (e.g., to 300–500 tasks) with repeated trials, or report transparently that evidence is inconclusive for a costly migration.
   </details>

3. **If an independent machine verifies a result bundle's `sha256` fingerprint and reproduces the exact summary metrics, does that prove the benchmark predicts live production success?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** Matching fingerprints and re-computed metrics prove **computational reproducibility** (inputs and scoring math did not drift). They say nothing about **external validity**—whether tasks are contaminated, whether sampling matches real users, or whether graders have loopholes. Reproducibility is necessary, never sufficient.
   </details>

## Summary & Next Step

With power sizing and reproducible report cards mastered, we now tackle what happens the moment your benchmark becomes a public or internal leaderboard: **Goodhart's Law, leaderboard gaming, and ceiling saturation**. Continue to [[benchmark-design/methods-and-quality/06-leaderboard-mechanics-anti-gaming-and-maintenance|Leaderboard Mechanics, Anti-Gaming, and Maintenance]].

## Verified References

- [NIST/SEMATECH e-Handbook: Confidence Intervals & Sample Size](https://www.itl.nist.gov/div898/handbook/prc/section1/prc14.htm) (verified 2026-12-04)
- [MLPerf Inference Rules: Reproducibility and Auditing](https://github.com/mlcommons/inference_policies/blob/master/inference_rules.adoc) (verified 2026-12-04)
- [Mitchell et al. (2019): Model Cards for Model Reporting](https://research.google/pubs/model-cards-for-model-reporting/) (verified 2026-12-04)
- [Koehn (2004): Statistical Significance Tests for Machine Translation Evaluation](https://aclanthology.org/W04-3250/) (verified 2026-12-04)
- [OpenAI: A shared playbook for trustworthy third-party evaluations](https://openai.com/index/trustworthy-third-party-evaluations-foundations/) (verified 2026-12-04)
