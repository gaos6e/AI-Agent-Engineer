---
title: "Statistical Inference, Bootstrap CIs, and Agent Eval Significance"
tags:
  - AI-Agent-Engineer
  - statistics
  - bootstrap
  - confidence-interval
  - evaluation
  - ab-testing
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数学与机器学习直觉/06-统计推断、Bootstrap置信区间与Agent评测显著性.md
translation_source_hash: 7f9b0ad1196958d26f2a7411c0d9efd92da82880890ac5e081451cdc9ddaaa89
translation_route: zh-CN/数学与机器学习直觉/06-统计推断、Bootstrap置信区间与Agent评测显著性
translation_default_route: zh-CN/数学与机器学习直觉/06-统计推断、Bootstrap置信区间与Agent评测显著性
---

# Statistical Inference, Bootstrap CIs, and Agent Eval Significance

> [!abstract] Core Mental Model
> - **A point estimate without an uncertainty interval cannot support engineering decisions**: On 12 test cases, Agent B beating Agent A by 3 passes jumps pass rate from 58.3% to 83.3% (an eye-popping "+25 points!"), yet its paired 95% confidence interval still crosses zero—completely consistent with sampling noise.
> - **Paired comparisons have far higher statistical power than unpaired means**: Evaluating Agent A and Agent B on the *exact same tasks* and analyzing per-task differences $d_i = s_{B,i} - s_{A,i}$ cancels out shared task-difficulty variance.
> - **Percentile Bootstrap handles almost any agent metric with zero normality assumptions**: Pass rates, Macro-F1, P95 latency, or cost deltas all work cleanly—provided you resample at the **independent task/cluster level**, never treating 10 repeated trials of the same task as 10 independent tasks.

## Problem & Intuition: Why Agent Teams Constantly Ship Noise as "Breakthroughs"

Listen in on almost any AI product standup and you will hear:
> "Our new system prompt raised accuracy on our 25-case golden eval from 72% to 80% (+8%)! Shipping tonight."

Do the arithmetic: 72% of 25 is 18 passes; 80% is 20 passes—a **2-task swing**. Even when two prompts have identical true capability, a 2-task swing happens easily by chance. Worse, testing 20 prompt variants on the same 30 cases (**multiple comparisons / p-hacking**) virtually guarantees at least one lucky loser looks "+10% better." Three tools break this cycle: **sample-size intuition**, **paired Percentile Bootstrap**, and **cluster-aware resampling**.

## Architecture & Mechanism: Paired Resampling & Sample-Size Rules

### 1. Why Paired Differences Shrink Variance Dramatically

When A and B run on the same frozen task set, easy tasks pass for both and brutal tasks fail for both ($\text{Cov}(A, B) > 0$). Analyzing $d_i = b_i - a_i$ leverages:

$$\text{Var}(\bar{B} - \bar{A}) = \text{Var}(\bar{B}) + \text{Var}(\bar{A}) - 2\,\text{Cov}(\bar{A}, \bar{B})$$

Canceling shared task difficulty routinely cuts confidence interval width in half compared to unpaired tests.

### 2. Paired Percentile Bootstrap Flow (Powering `bootstrap_eval.py`)

```mermaid
flowchart LR
    Pairs["N Paired Scores: (a_1, b_1), ..., (a_N, b_N)"] --> Diff["Per-Task Differences d_i = b_i - a_i"]
    Diff --> Resample["Repeat R = 10,000 Times (Fixed Seed): Sample N Differences with Replacement"]
    Resample --> Means["Compute R Resampled Mean Deltas delta_1*, ..., delta_R*"]
    Means --> Quantile["R7 Linear Quantiles at 2.5% & 97.5% -> [lower, upper]"]
    Quantile --> Decision{"Where Does 0 Sit Relative to the 95% CI?"}
    Decision -->|"lower > 0"| Win["Evidence B > A (Check If Lower Bound Justifies Cost/Latency)"]
    Decision -->|"lower <= 0 <= upper"| Inconclusive["Inconclusive (Does NOT Prove Zero Effect; Collect More Tasks)"]
    Decision -->|"upper < 0"| Regress["Statistically Significant Regression — Block Release!"]
```

### 3. Back-of-the-Envelope Sample Size Guide

For binary pass/fail near $p \approx 0.7$, single-task standard deviation is $\sqrt{p(1-p)} \approx 0.46$, giving a rough single-system 95% half-width of $1.96 \times 0.46 / \sqrt{N}$:

| Independent Eval Tasks $N$ | Single-System 95% Half-Width | What Decisions Can It Support? |
| --- | --- | --- |
| $N = 12$ | $\pm 26\%$ | Smoke checks for hard crashes only—never claim a +10% win! |
| $N = 50$ | $\pm 13\%$ | Catches catastrophic regressions (-25%), blind to 5% tweaks |
| $N = 200$ | $\pm 6.4\%$ | With pairing, reliably detects real gains $\ge 8\%$ |
| $N = 1000$ | $\pm 2.8\%$ | Separates fine-grained 3%–5% prompt/model iterations |

**Never commit pseudoreplication!** Running 10 stochastic trials on 12 tasks generates 120 traces, but your independent task count is still **$N = 12$, not $120$**. Repeated trials reduce *within-task generation variance* (turning coarse `{0, 1}` scores into smoother averages like `0.7`), yet resampling must stay strictly at the **task/cluster level** (see [[evaluation-framework/00-index|Agent Evaluation Framework]]).

## Engineering Practice: Run `bootstrap_eval.py` & Cluster-Aware Multi-Trial Bootstrap

Run the course's offline [[math-and-ml-intuition/examples/bootstrap_eval/bootstrap_eval.py|bootstrap_eval.py]] suite directly:

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/en/math-and-ml-intuition/examples/bootstrap_eval"
python3 bootstrap_eval.py
python3 -m unittest test_bootstrap_eval.py -v
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\en\math-and-ml-intuition\examples\bootstrap_eval"
python bootstrap_eval.py
python -m unittest test_bootstrap_eval.py -v
```

Inspect the result carefully: even with a seemingly massive `+0.250` point-estimate jump (`0.833` vs. `0.583`), the 95% paired CI lands around **`[-0.083, +0.583]`**—crossing zero because 12 tasks (including one regression `(1, 0)`) simply do not provide enough statistical evidence!

### Extending to Multi-Trial Evals: Task-Level Cluster Bootstrap

```python
from __future__ import annotations

from dataclasses import dataclass
from random import Random
from statistics import fmean


@dataclass(frozen=True)
class TaskTrials:
    task_id: str
    a_trials: tuple[float, ...]  # Multiple trials for Agent A on the same task
    b_trials: tuple[float, ...]  # Multiple trials for Agent B on the same task


def cluster_paired_bootstrap(
    tasks: list[TaskTrials],
    *,
    repeats: int = 10_000,
    seed: int = 20261204,
) -> tuple[float, float, float]:
    """Cluster-level paired bootstrap: average trials per task first, then resample tasks."""
    if not tasks:
        raise ValueError("tasks must not be empty")
    # Independent sampling unit is the TASK, never an individual trial!
    task_diffs = [fmean(t.b_trials) - fmean(t.a_trials) for t in tasks]
    rng = Random(seed)
    n = len(task_diffs)
    estimates = sorted(
        fmean(task_diffs[rng.randrange(n)] for _ in range(n))
        for _ in range(repeats)
    )
    point = fmean(task_diffs)
    lower = estimates[int(0.025 * (repeats - 1))]
    upper = estimates[int(0.975 * (repeats - 1))]
    return point, lower, upper


if __name__ == "__main__":
    # 20 tasks x 5 trials each (100 traces, yet N_independent == 20!)
    sample_tasks = [
        TaskTrials(f"t-{i:02d}", (1, 0, 1, 0, 1), (1, 1, 1, 0, 1)) if i % 2 == 0
        else TaskTrials(f"t-{i:02d}", (0, 0, 1, 0, 0), (1, 0, 1, 1, 0))
        for i in range(20)
    ]
    diff, lo, hi = cluster_paired_bootstrap(sample_tasks)
    print(f"B - A = {diff:+.3f}, 95% cluster-bootstrap CI = [{lo:+.3f}, {hi:+.3f}]")
```

## Engineering Tradeoffs and Common Pitfalls

| Method | Strengths | Boundaries & Tradeoffs |
| --- | --- | --- |
| Paired Percentile Bootstrap | Distribution-free; handles F1, P95 latency, cost deltas, and multi-trial means effortlessly | Coverage can be slightly narrow for tiny $N < 15$ (grow $N$ or use BCa) |
| Exact McNemar's Test | Exact p-value for paired binary pass/fail on small $N$ | Only applies to binary outcomes; does not yield continuous intervals |
| Unpaired Two-Sample t-test | Familiar textbook default | Ignores pairing correlation (lower power) and struggles on skewed cost/latency tails |

**Three statistical traps to avoid:**
1. **A CI crossing zero is NOT proof of "no difference"**: It means *insufficient evidence at this sample size*.
2. **Statistical significance $\ne$ practical value**: A `+0.4%` win on 10,000 tasks (`95% CI [+0.1%, +0.7%]`) is statistically significant—yet completely irrational to ship if it triples latency and quintuples token cost.
3. **Never reuse your holdout test set for iterative prompt tuning**: Keep a frozen holdout set strictly for release gates, and apply Holm-Bonferroni correction when comparing $M$ candidate prompts on the same validation set.

## Self-Check

1. **In `bootstrap_eval.py`'s 12 tasks, A passes 7 (58.3%) and B passes 10 (83.3%), a `+25%` delta—yet the 95% CI spans `[-0.083, +0.583]`. What happens if someone duplicates those 12 pairs 5 times into 60 rows and reruns bootstrap?**

<details>
<summary>Show Reference Answer & Explanation</summary>

With only 12 tasks (each weighing $8.3\%$) and one regression `(1, 0)`, resampling frequently over-samples the regression and under-samples wins, leaving >2.5% of resampled means below zero. **Duplicating the 12 pairs 5x into 60 rows is classic pseudoreplication**: it adds zero real information while artificially shrinking estimated standard error by $\sqrt{5}$, fabricating a false "statistically significant" CI. Only genuinely new independent tasks shrink true uncertainty.

</details>

2. **You evaluate 30 tasks with 10 stochastic trials each (`temperature=0.7`), producing 300 runs. Should you bootstrap over the 300 runs or cluster-bootstrap over the 30 tasks? Why?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Cluster-bootstrap over the **30 tasks**. The 10 trials on one task share identical prompt text, context, and difficulty—they are correlated, not i.i.d. Resampling 300 flattened runs pretends you have 10x more independent evidence than you actually do, dramatically understating uncertainty and causing false ship decisions.

</details>

3. **A team tests 10 prompt variants against a baseline on one validation set at $\alpha = 0.05$; Variant #7 barely clears zero (`+0.002` lower bound). What should a reviewer require before approving release?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Running 10 unadjusted tests at $\alpha = 0.05$ creates a $1 - 0.95^{10} \approx 40.1\%$ chance of at least one false positive even if every variant is identical to baseline! Require (1) multiple-testing correction (e.g., Holm-Bonferroni tightening the first threshold to $\alpha / 10 = 0.005$), and (2) an independent confirmation run on a **frozen holdout test set** that was never inspected during tuning, alongside cost, latency, and slice checks.

</details>

## References

- Offline code suite: [[math-and-ml-intuition/examples/bootstrap_eval/bootstrap_eval.py|bootstrap_eval.py]] and [[math-and-ml-intuition/examples/bootstrap_eval/test_bootstrap_eval.py|test_bootstrap_eval.py]].
- [An Introduction to the Bootstrap (Efron & Tibshirani, 1993)](https://www.routledge.com/An-Introduction-to-the-Bootstrap/Efron-Tibshirani/p/book/9780412042317) — Foundational text on non-parametric bootstrap inference.
- [Adding Error Bars to Evals: A Statistical Approach to Language Model Evaluations (Miller, Anthropic, 2024)](https://arxiv.org/abs/2411.00640) — Practical guide to paired differences, clustered task correlation, and error bars for LLM evals.
- Next in depth: [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]].
