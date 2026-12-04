---
title: "Evaluation Data Visualization and Error Attribution: Slice Heatmaps, Failure Clustering, and Trend Diagnostics"
tags:
  - AI-Agent-Engineer
  - evaluation
  - data-visualization
  - error-analysis
  - statistics
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 合成数据与数据飞轮/04-评测数据可视化与错误归因分析.md
translation_source_hash: d8f62134f9ecaacf4264a8c0756653ff10bdd9a0a1a7af3819183355a957b0b4
translation_route: zh-CN/合成数据与数据飞轮/04-评测数据可视化与错误归因分析
translation_default_route: zh-CN/合成数据与数据飞轮/04-评测数据可视化与错误归因分析
---

# Evaluation Data Visualization and Error Attribution: Slice Heatmaps, Failure Clustering, and Trend Diagnostics

> [!abstract] Core Mental Model
> - **Shipping because "v3 beat v2 by +4% overall!" is one of the costliest blind spots in agent engineering**: without confidence intervals, explicit timeout callouts, P95 latency, cost-quality Pareto frontiers, and slice confusion matrices, a single headline score routinely hides regressions.
> - **Four statistical panels form your evaluation diagnostic baseline**: **95% Wilson score intervals** distinguish signal from noise; **P50/P95 latency paired with timeout rates** prevents survivor bias; **routing confusion matrices and slice heatmaps** isolate exact error boundaries; and **cost-quality Pareto frontiers** flag strictly dominated builds.
> - **Cluster root causes before touching prompts or models**: reading three random failures and tweaking instructions causes whack-a-mole regressions. Running **Open Coding → Axial Taxonomy → Frequency × Severity ranking** usually recovers 70% of lost accuracy by fixing the top two clusters.
> - **Accessible, honest charts beat flashy dashboards**: anchor axes honestly, use colorblind-safe palettes (Okabe-Ito) paired with distinct markers, cap visual clutter at 2–5 versions per figure, and emit plain-text alt summaries alongside PNG/SVG artifacts.

## 1. Problem and Intuition: The Hidden Trap Inside an "+4% Success Rate" Release Report

Examine the exact baseline metrics from Lesson 06's [[synthetic-data-and-flywheel/examples/eval_dashboard/sample_agent_eval.json|sample_agent_eval.json]] (200 tasks per version):

| Version | Successes / Total (Rate) | Timeouts (Rate) | Completed P50 Latency | Completed P95 Latency | Mean Cost |
| --- | --- | --- | --- | --- | --- |
| `v1` | 148 / 200 (74.0%) | 8 (4.0%) | 1,100ms | 4,200ms | \$0.022 |
| `v2` | 162 / 200 (81.0%) | 5 (2.5%) | 1,250ms | 3,900ms | \$0.034 |
| `v3` | 170 / 200 (85.0%) | **10 (5.0%)** | 1,180ms | **4,600ms** | \$0.031 |

On a slide deck, *"v3 hits 85% (+4%) and costs less than v2!"* looks like an instant ship. Lay out the four diagnostic views, however, and three urgent warnings pop straight off the page:

1. **Overlapping statistical uncertainty**: At $n = 200$, `v2`'s 95% Wilson interval is `[75.0%, 85.8%]` and `v3`'s is `[79.4%, 89.3%]`—substantial overlap. You need paired significance checks (McNemar's test) or larger slices before celebrating.
2. **Doubled timeouts and degraded tail latency**: Even though `v3` **strictly dominates `v2` on cost vs. success** (cheaper *and* higher pass rate), `v3` **doubled timeouts from 2.5% to 5.0%** and pushed completed **P95 latency up by 700ms (3,900ms → 4,600ms)**. Plotting latency without surfacing timeouts invites classic survivor bias (dropped timeouts disappear from latency bars).
3. **Actionable routing hot spot**: Inspecting `v3`'s 3×3 routing confusion matrix exposes **8 `technical` tickets misrouted to `refund`**—a focused boundary defect far easier to fix cleanly than rewriting the whole system prompt.

## 2. Architecture and Mechanism: Four Diagnostic Panels & Systematic Error Attribution

```mermaid
flowchart TB
    Traces["Batch Evaluation Traces (version / slice / latency / cost / route / grader)"] --> Stats["1. Statistical Aggregation Layer"]
    Stats --> P1["Panel A: Success Rate + 95% Wilson CI (No Blind Point Estimates)"]
    Stats --> P2["Panel B: P50/P95 Latency + Explicit Timeout Rate (No Survivor Bias)"]
    Stats --> P3["Panel C: Routing Confusion Matrix / Slice Heatmap (Pinpoint Weak Cells)"]
    Stats --> P4["Panel D: Cost-Quality Pareto Frontier (Drop Strictly Dominated Builds)"]

    Traces --> FailPool["2. Failure Isolation (Failed & Timed-Out Traces)"]
    FailPool --> OpenCode["Open Coding: Manually Inspect 30-50 Traces for First Divergence"]
    OpenCode --> Axial["Axial Taxonomy: Routing / Retrieval / Tool Schema / Policy Refusal / Timeout"]
    Axial --> Rank["Priority Ranking: Frequency x Business Severity -> Top-2 Engineering Fixes"]
```

### 1. Why Wilson Score Intervals Beat Naive Wald Intervals

Standard textbook Wald intervals ($\hat{p} \pm z\sqrt{\hat{p}(1-\hat{p})/n}$) collapse badly in agent evals: if a critical 30-case safety slice scores 30/30 (`100%`), Wald returns zero width (`[100%, 100%]`), creating false certainty—and near 0% or 100% it can even overshoot `[0, 1]`.

The **Wilson Score Interval** (implemented in Lesson 06's [[synthetic-data-and-flywheel/examples/eval_dashboard/agent_eval_dashboard.py|agent_eval_dashboard.py]]) fixes both flaws cleanly. For observed proportion $\hat{p} = k / n$ and $z = 1.96$ (95% confidence):

$$
\text{CI}_{\text{Wilson}} = \frac{\hat{p} + \frac{z^2}{2n} \pm z \sqrt{\frac{\hat{p}(1-\hat{p})}{n} + \frac{z^2}{4n^2}}}{1 + \frac{z^2}{n}}
$$

On 30/30 passes, Wilson immediately reveals a lower bound of **88.6%**—reminding engineers that true failure rates could still exceed 11% unless sample size expands.

### 2. Cost-Quality Pareto Frontier

Version $A$ **strictly dominates** Version $B$ if $A$ has equal-or-lower cost, equal-or-higher success rate, and is strictly better on at least one axis. Plotting the non-dominated **Pareto Frontier** instantly trims wasted candidates—while checking Panel B ensures you don't accidentally pick a Pareto-cost winner that blows your P95 latency or timeout SLO.

### 3. Open Coding → Axial Coding → Slice Heatmap Attribution

Never jump straight to automated prompt rewriting when scores dip:
1. **Open Coding**: Hand-read 30–50 failed traces end-to-end and note the **first step where execution diverged** from expected behavior.
2. **Axial Taxonomy**: Group those freeform notes into 5–7 mutually exclusive root-cause buckets (`retrieval_miss`, `misrouted_intent`, `tool_arg_format`, `unauthorized_write_leak`, `timeout`).
3. **Cross-tabulate `slice × root_cause` weighted by severity**: Typically 2 cells account for the bulk of business risk—letting engineers make surgical, verifiable fixes.

## 3. Concrete Code and Engineering Practice: Wilson CI, Pareto Check & Failure Ranking

### Before: Printing a Single Blended Mean

```python
# Anti-pattern: hides overlapping uncertainty, doubled timeouts, and slice regressions
def naive_compare(v2_ok: int, v3_ok: int, n: int) -> None:
    print(f"v2={v2_ok/n:.1%}, v3={v3_ok/n:.1%} -> SHIP v3!")
```

### After: Deterministic Statistical Summary + Pareto Frontier + Ranked Attribution Backlog (Python 3.12+)

```python
from __future__ import annotations

import math
from collections import Counter, defaultdict
from dataclasses import dataclass

Z_95 = 1.959963984540054


@dataclass(frozen=True)
class VersionSummary:
    name: str
    success_count: int
    task_count: int
    timeout_count: int
    p95_latency_ms: float
    mean_cost_usd: float

    @property
    def success_rate(self) -> float:
        return self.success_count / self.task_count

    @property
    def timeout_rate(self) -> float:
        return self.timeout_count / self.task_count


def wilson_ci_95(successes: int, total: int) -> tuple[float, float]:
    """Compute a two-sided 95% Wilson score interval reliable near 0% and 100%."""
    p = successes / total
    z2 = Z_95 * Z_95
    denom = 1.0 + z2 / total
    center = (p + z2 / (2.0 * total)) / denom
    half = Z_95 * math.sqrt(p * (1.0 - p) / total + z2 / (4.0 * total * total)) / denom
    return max(0.0, center - half), min(1.0, center + half)


def pareto_frontier_cost_quality(versions: list[VersionSummary]) -> list[str]:
    """Return versions not strictly dominated on lower cost and higher success rate."""
    frontier: list[str] = []
    for cur in versions:
        dominated = any(
            other is not cur
            and other.mean_cost_usd <= cur.mean_cost_usd
            and other.success_rate >= cur.success_rate
            and (other.mean_cost_usd < cur.mean_cost_usd or other.success_rate > cur.success_rate)
            for other in versions
        )
        if not dominated:
            frontier.append(cur.name)
    return frontier


def build_failure_attribution_table(
    failed_traces: list[dict[str, str]],
    severity_weights: dict[str, int],
) -> list[dict[str, object]]:
    """Cross-tabulate (slice, root_cause) failures ranked by frequency x severity."""
    counts = Counter((t["slice"], t["root_cause"]) for t in failed_traces)
    by_cause: defaultdict[str, int] = defaultdict(int)
    rows: list[dict[str, object]] = []
    for (slc, cause), cnt in counts.items():
        by_cause[cause] += cnt
        sev = severity_weights.get(cause, 1)
        rows.append(
            {
                "slice": slc,
                "root_cause": cause,
                "count": cnt,
                "severity": sev,
                "priority_score": cnt * sev,
            }
        )
    rows.sort(key=lambda r: (-int(r["priority_score"]), -int(r["count"]), str(r["slice"])))
    return rows


if __name__ == "__main__":
    versions = [
        VersionSummary("v1", 148, 200, 8, 4200, 0.022),
        VersionSummary("v2", 162, 200, 5, 3900, 0.034),
        VersionSummary("v3", 170, 200, 10, 4600, 0.031),
    ]
    print("=== Version Comparison (Wilson 95% CI + SLO Guardrails) ===")
    for v in versions:
        lo, hi = wilson_ci_95(v.success_count, v.task_count)
        print(
            f"{v.name}: success={v.success_rate:.1%} [95% CI {lo:.1%}..{hi:.1%}] | "
            f"timeout={v.timeout_rate:.1%} | P95={v.p95_latency_ms:.0f}ms | cost=${v.mean_cost_usd:.3f}"
        )
    print("Cost-Quality Pareto Frontier:", pareto_frontier_cost_quality(versions))

    failed_traces = (
        [{"slice": "technical", "root_cause": "misrouted_to_refund"}] * 8
        + [{"slice": "refund", "root_cause": "misrouted_to_technical"}] * 5
        + [{"slice": "account", "root_cause": "tool_timeout"}] * 6
        + [{"slice": "write_guard", "root_cause": "unauthorized_write_leak"}] * 2
    )
    weights = {
        "unauthorized_write_leak": 10,
        "misrouted_to_refund": 3,
        "tool_timeout": 2,
        "misrouted_to_technical": 2,
    }
    print("\n=== Ranked Error Attribution Backlog ===")
    for item in build_failure_attribution_table(failed_traces, weights):
        print(item)
```

Save as `eval_attribution_demo.py` and run locally:

```bash
# macOS / Linux (Bash)
python3 eval_attribution_demo.py
```

```powershell
# Windows (PowerShell)
python .\eval_attribution_demo.py
```

Notice how `misrouted_to_refund` (score 24) and `unauthorized_write_leak` (just 2 occurrences, yet severity-weighted to score 20) immediately surface at the top of the engineering queue.

## 4. Engineering Tradeoffs and Common Pitfalls

| Visualization / Attribution Practice | Anti-Pattern | Production Standard |
| --- | --- | --- |
| **Success rate comparison** | Truncated Y-axis (70%–90%) exaggerating minor deltas | Full `0%–100%` scale with **95% Wilson intervals** and explicit `n` |
| **Latency diagnostics** | Mean latency only, silently dropping timed-out runs | **P50 & P95 spans** paired explicitly with **`timeout_rate`** per version |
| **Color & accessibility** | Red/green encoding only (unreadable for colorblind reviewers) | **Okabe-Ito palette** + distinct marker shapes + machine-readable alt text |
| **Comparison density** | Cramming 15 runs onto one unreadable spaghetti chart | Hard cap of **2–5 versions per panel** (matching `agent_eval_dashboard.py`) |
| **Error attribution** | Letting an LLM auto-summarize 500 errors without reading traces | Engineer performs **30–50 trace open coding** first to anchor axial taxonomy |

### Three Common Statistical Traps

1. **Treating overlapping marginal CIs as proof of "no difference" on paired evals**: When `v2` and `v3` run on the *exact same 200 items*, paired **McNemar's test** has far more statistical power than comparing marginal Wilson bars alone. Use Wilson panels for fast triage and paired tests for release gates.
2. **Missing slice whack-a-mole**: A flat 85% headline average easily conceals a +6% gain on `technical` canceling out a -6% crash on `account`. Always render per-slice delta heatmaps before release.
3. **Blaming downstream symptoms instead of first divergence**: If step 1 retrieves the wrong policy chunk and step 3 fails tool validation, tagging the failure as `tool_error` sends engineers fixing the wrong layer. Always tag by the **First Divergence Principle**.

## 5. Self-Check Questions

### Question 1: A critical safety slice has 25 synthetic cases and scores 25/25 (100%). Why does zero observed failures NOT prove the real failure rate is under 1%? Explain via Wilson interval intuition.

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
For $k=25, n=25$, the lower bound of the 95% Wilson score interval is approximately $\frac{25}{25 + 1.96^2} \approx 86.7\%$. That means a true failure rate as high as **13.3%** remains statistically compatible with seeing 25/25 passes! To establish <1% error at 95% confidence under zero failures, you need roughly 300–380 independent cases (the classic Rule of Three: $3/n < 0.01 \Rightarrow n \ge 300$).

</details>

### Question 2: Looking at the `v1 / v2 / v3` metrics above, `v3` strictly dominates `v2` on the cost-vs-success Pareto frontier. Why might an SRE still block rolling `v3` straight to 100% traffic?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Cost-vs-success ignores reliability SLOs: `v3` **doubled timeouts from 2.5% to 5.0%** and pushed completed **P95 latency from 3,900ms to 4,600ms**. Under production concurrency, doubled timeouts degrade UX and risk triggering retry storms against downstream services. The SRE should attribute and fix the root cause of `v3`'s tail timeouts before full rollout.

</details>

### Question 3: What is the "First Divergence Principle" in multi-step agent error attribution, and why does ignoring it waste engineering cycles?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Multi-step agent failures cascade like dominoes: a bad retrieval or routing decision at step 1 causes missing tool parameters at step 2 and a hallucinated final answer at step 3. Attributing every trace strictly to the **earliest step where behavior deviated from expected trajectory** stops engineers from patching downstream prompts when the real bug lives upstream in retrieval or routing.

</details>

## References

- Wilson, E. B. (1927), *Probable inference, the law of succession, and statistical inference*, Journal of the American Statistical Association
- [Okabe & Ito: Color Universal Design (Colorblind-Safe Palette)](https://jfly.uni-koeln.de/color/)
- [Hamel Husain: Your AI Product Needs Evals — Error Analysis & Axial Coding](https://hamel.dev/blog/posts/evals/)
- [[synthetic-data-and-flywheel/examples/eval_dashboard/agent_eval_dashboard.py|Course Four-Panel Dashboard Implementation (agent_eval_dashboard.py)]]
