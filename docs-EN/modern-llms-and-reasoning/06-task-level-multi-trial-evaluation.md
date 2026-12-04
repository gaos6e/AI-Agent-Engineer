---
title: "Task-Level Multi-Trial Evaluation"
tags:
  - AI-Agent-Engineer
  - llm
  - evaluation
  - trials
aliases:
  - Model Candidate Evaluation Protocol
difficulty: intermediate
estimated_minutes: 55
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 现代LLM与推理模型/06-任务级多Trial评测.md
translation_source_hash: d23742a12563161dd234782f287d9381eb05aee3a75b699fd217c0cb668e4efd
translation_route: zh-CN/现代LLM与推理模型/06-任务级多Trial评测
translation_default_route: zh-CN/现代LLM与推理模型/06-任务级多Trial评测
---

# Task-Level Multi-Trial Evaluation

> [!abstract] Core Mental Model
> - **Never confuse "20 distinct cases run once" with "each case repeated across 3 independent trials"**: Case count measures distribution breadth; repeated unique `trial_id` runs per `case_id` measure **per-task stability and tail variance**.
> - **Measure both `Pass@k` and `Pass^k` on agentic workloads**: `Pass@k` reflects capability ceiling ("at least one win in $k$ tries"), whereas production customer-facing agents live or die by **`Pass^k` (succeeding consistently across all $k$ tries)**.
> - **Retain every timeout and parse failure—and stay honest about small-sample quantiles**: With only 6 teaching trials per candidate, nearest-rank `p95` is literally the sample max, never a statistically stable SLA proof.

## Problem and Intuition: Why an "85% Accurate Agent" Feels Unreliable to Users Four Times Out of Ten

Imagine comparing two candidate agent models:
- **Model A** clears single-shot tasks 85% of the time—sounds strong on paper! Yet when users rely on it across 3 back-to-back routine runs (`Pass^3`), $0.85^3 = 61.4\%$! Users immediately complain that "the bot breaks nearly 40% of the time."
- Worse still, if an engineer manually re-runs a timed-out test case and overwrites the failed record—or runs 30 distinct cases once and claims "$n=30$ low variance"—the final benchmark report conceals severe production flakiness.

Multi-trial protocols do not pretend stochasticity vanishes; they **surface variance, tail latency, thinking-token spread, and exact failure categories in broad daylight**.

## Architecture and Mechanism: Five-Entity Audit Lineage and `Pass@k` vs. `Pass^k`

```mermaid
flowchart LR
    T["Task (Capability contract & success rubric)"] --> C["Case (Frozen input + initial state, unique case_id)"]
    C -->|"Repeat k times per candidate"| TR["Trial (One independent run, globally unique trial_id)"]
    TR --> TRC["Trace (Pinned snapshot + thinking/visible tokens + tool steps + latency + retries)"]
    TRC --> OUT["Outcome (Deterministic grader / calibrated rubric verdict + failure category)"]
```

### 1. Five Distinct Evaluation Entities

| Entity | Engineering Meaning | Uniqueness Constraint |
| --- | --- | --- |
| **`task`** | Business goal, success definition, and risk slices | Versioned contract ID |
| **`case`** | Frozen input payload, initial environment state, expected evidence | Unique `case_id` per dataset |
| **`trial`** | One independent execution of one candidate on one `case` | **Globally unique `trial_id`** (each `case_id` has multiple `trial_id`s) |
| **`trace`** | Returned model string, thinking tokens, tool calls, timeouts, latency | 1:1 bound to `trial_id` |
| **`outcome`** | Verifier/rubric pass verdict and structured failure label | Recomputable & auditable |

### 2. `Pass@k` vs. `Pass^k`: Capability Ceiling vs. Production Consistency

Given $k$ independent trials on the same case with single-trial success rate $p$:

- **$\text{Pass@}k = 1 - (1 - p)^k$**: Probability of **at least one success** across $k$ attempts. Fits workflows guarded by objective verifiers (e.g., Coding Agents generating multiple patches and shipping the one that passes `pytest`).
- **$\text{Pass}^k = p^k$**: Probability of **succeeding every single time** across $k$ attempts. As highlighted by $\tau$-bench, this captures **user-facing operational dependability**. At $p = 0.80$:
  - $\text{Pass@}3 = 1 - 0.2^3 = 99.2\%$ (looks effortless!)
  - $\text{Pass}^3 = 0.8^3 = 51.2\%$ (coin-flip reliability in production!)

Running only 1 trial per case hides the crucial difference between Model X (100% consistent on 80% of cases, consistently failing 20% easily diagnosable hard cases) and Model Y (flaky 80/20 randomness across every single case).

## Engineering Practice: Six Protocol Rules and Distortion-Free Aggregation

### Six Disciplines Before Launching Multi-Trial Runs

1. **Warm up first**: Run 2–3 unscored warm-up calls per candidate so TCP/TLS handshakes and realistic cache state don't skew timing;
2. **Interleave and randomize order**: Avoid running Candidate A during off-peak morning traffic and Candidate B during peak afternoon congestion;
3. **Verify both `case_count` and `min_trials_per_case`**: Every candidate must cover the **exact same `case_id` set** with at least $k$ trials per case ($k \ge 3$, or 5–10 for high-stakes tasks);
4. **Never drop ugly failures**: Keep every timeout, HTTP 429, false safety refusal, and JSON parse failure in the trial log with explicit failure categories;
5. **Sum true total unit cost**: Include uncached input, cached input discount, output-priced `reasoning_tokens`, and visible output tokens;
6. **Report small-sample quantiles honestly**: With $n=6$ trials in a teaching fixture, nearest-rank `p95` equals the sample max—describe it strictly as observed run data, never a production SLA. Production latency gates require larger stratified load runs with bootstrap confidence intervals.

This Python 3.12+ aggregator enforces globally unique `trial_id`s, verifies per-case repeat minimums, and computes both mean pass rate and all-trials-pass consistency:

```python
from __future__ import annotations
import math
from collections import Counter, defaultdict
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class TrialRecord:
    trial_id: str
    case_id: str
    passed: bool
    failure_category: str  # "none", "schema_error", "tool_error", "timeout", "refusal"
    latency_ms: int
    cost_usd: float


def aggregate_candidate_trials(
    trials: list[TrialRecord],
    *,
    required_min_trials_per_case: int = 3,
) -> dict[str, object]:
    if not trials:
        raise ValueError("trials must not be empty")

    # 1. Enforce globally unique trial_id so duplicate imports never skew statistics
    ids = [t.trial_id for t in trials]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate trial_id detected")

    # 2. Verify repeat depth per case_id rather than mistaking total cases for repeats
    by_case: dict[str, list[TrialRecord]] = defaultdict(list)
    for t in trials:
        by_case[t.case_id].append(t)

    min_per_case = min(len(group) for group in by_case.values())
    if min_per_case < required_min_trials_per_case:
        raise ValueError(
            f"insufficient repeats: min_trials_per_case={min_per_case} < {required_min_trials_per_case}"
        )

    # 3. Compute both overall mean and all-trials-pass case rate (Pass^k stability signal)
    mean_pass = sum(t.passed for t in trials) / len(trials)
    all_pass_cases = sum(1 for grp in by_case.values() if all(t.passed for t in grp)) / len(by_case)

    latencies = sorted(t.latency_ms for t in trials)
    # Nearest-rank p95 (must be clearly labeled descriptive-only on small sample counts)
    p95_idx = max(0, math.ceil(0.95 * len(latencies)) - 1)
    failures = Counter(t.failure_category for t in trials if not t.passed)

    return {
        "trial_count": len(trials),
        "case_count": len(by_case),
        "min_trials_per_case": min_per_case,
        "mean_pass_rate": round(mean_pass, 4),
        "all_trials_pass_case_rate": round(all_pass_cases, 4),
        "p95_latency_ms": latencies[p95_idx],
        "avg_cost_usd": round(sum(t.cost_usd for t in trials) / len(trials), 6),
        "failure_breakdown": dict(sorted(failures.items())),
    }
```

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Statistical Distortion | Better Engineering Practice |
| --- | --- | --- |
| "Run 30 cases once and claim 30 trials of variance data" | Completely hides per-case flakiness and `Pass^k` collapse | Enforce `min_trials_per_case >= 3` on every case in the suite |
| "Delete timed-out or falsely refused runs as 'non-model outliers'" | Artificially inflates reliability & cuts reported P95 latency for unstable hosts | Keep 100% of trials and report `failure_breakdown` transparently |
| "Tweak cases, thresholds, or weights after peeking at scores" | Post-hoc p-hacking destroys audit integrity | Bump the evaluation protocol version and re-run cleanly whenever criteria change |
| "Declare P95 < 2s SLA off 6 trials" | Huge quantile uncertainty; collapses under real peak traffic | Separate quick dev screening from stratified load benchmarks with confidence intervals |

## Practice and Self-Check

Hands-on drill: Run 2 candidate models across 10 core cases with 3 interleaved trials per case (60 total runs). Feed the logs through `aggregate_candidate_trials()` to compare `mean_pass_rate`, `all_trials_pass_case_rate`, `p95_latency_ms`, `avg_cost_usd`, and `failure_breakdown` without deleting a single failed run.

1. Two candidates both average `80%` across 10 cases × 3 trials: Candidate A passes 3/3 on 8 cases and fails 3/3 on 2 cases; Candidate B randomly passes 2–3 times across all 10 cases. How do they differ operationally, and which is easier to engineer around?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Candidate A (`all_trials_pass_case_rate = 80%`)** is rock-solid on routine cases with sharply localized, reproducible failures on 2 specific hard slices—easy to patch via targeted retrieval or deterministic rules.
- **Candidate B (high per-case variance)** flakes unpredictably everywhere, frustrating users and resisting targeted fixes. Tracking per-case repeats and `Pass^k` immediately exposes this difference.
</details>

2. Should a Coding Agent and a Customer Refund Agent prioritize `Pass@k` or `Pass^k` respectively? Explain why.
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Coding Agent → `Pass@k` (balanced with cost)**: compilers and unit tests act as 100% objective verifiers, so generating 3 candidate patches and shipping the verified winner delivers real value.
- **Customer Refund Agent → `Pass^k`**: every response and write hits real customers or ledgers directly—you cannot "try three chaotic answers and keep the good one." High consistent single-attempt dependability is mandatory.
</details>

3. Why must network timeouts during benchmark execution stay inside the dataset instead of being filtered out?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Live users experience provider tail latency, throttling, and timeouts directly. Filtering them out flatters slow or overloaded endpoints and sets production up for timeout cascades. Keep every run and break `timeout` out cleanly in `failure_breakdown`.
</details>

4. With 6 trials per candidate, why can't nearest-rank `p95 = 1800ms` certify a production SLA of "< 2s P95"?
<details>
<summary>Show Reference Answer & Explanation</summary>

- At $n=6$, $\lceil 0.95 \times 6 \rceil = 6$, so `p95` is merely the single largest observed run out of 6—carrying massive statistical uncertainty and missing real concurrent load spikes. Use it only for deterministic script demos; certify SLAs with large stratified load runs and confidence intervals.
</details>

## Next Steps and Related Courses

- Master stratified eval suites, statistical testing, and CI loops in [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]].
- Continue to [[modern-llms-and-reasoning/07-pareto-trade-offs-and-sensitivity-analysis|07 Pareto Trade-Offs and Sensitivity Analysis]] to prune dominated candidates, check weight stability, and break past standalone cost-quality curves using **Cascade / Model Routing**!

## References

- [Stanford CRFM: HELM](https://crfm.stanford.edu/helm/index.html)
- [Yao et al.: tau-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains (`Pass^k`)](https://arxiv.org/abs/2406.12045)
- [Chen et al.: Evaluating Large Language Models Trained on Code (`Pass@k`)](https://arxiv.org/abs/2107.03374)
- [Google AI for Developers: Gemini Model Versions](https://ai.google.dev/gemini-api/docs/models)
- [Anthropic: Claude Model IDs and Versions](https://platform.claude.com/docs/en/about-claude/models/model-ids-and-versions)
