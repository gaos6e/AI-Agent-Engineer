---
title: "SLIs, SLOs, and Error Budgets"
tags:
  - observability
  - reliability
  - slo
aliases:
  - Service Level Objectives
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 运行监控与OTel可观测性/01-可观测性基础/03-SLI、SLO与错误预算.md
translation_source_hash: 7042eab5e7e8eddc743025147fb8e118dac6cb07d3ae770d1c02005109d820ed
translation_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/03-SLI、SLO与错误预算
translation_default_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/03-SLI、SLO与错误预算
---

# SLIs, SLOs, and Error Budgets

> [!abstract] Core Mental Model
> - **SLI counts good events over valid events from the user's perspective, SLO sets the window target, and SLA binds external contractual remedies**: never back-solve user happiness from convenient CPU metrics.
> - **Multi-turn agents require complementary SLIs (availability + TTFT/completion latency + task quality + safety)**: never chase a mythical 100% uptime SLO, and never lump zero-tolerance safety breaches into an ordinary 1% error budget.
> - **Burn rate is *speed of consumption*, never *remaining error budget***: combine a short window (fast detection) and a long window (noise filtering) via an AND gate before paging humans.
> - **Pin an explicit `window_end`**: never slide windows silently to the timestamp of the last arriving event, or a stalled upstream traffic flow will masquerade as a healthy green window.

## Problem & Intuition: How "99.95% Availability" Still Triggered 40 Customer Escalations

A SaaS support-agent team celebrated 99.95% API availability (well above its 99.9% SLO)—until Customer Success forwarded 40 furious emails: *"Your agent hangs for 18 seconds before typing its first word, and 12% of answers completely ignore recent order status!"*

Inheriting a legacy REST availability SLI (`non-5xx / total`) hid three failures:
- Streaming TTFT spiked to 12 seconds while still finishing with HTTP 200.
- When an internal lookup tool timed out, the LLM politely guessed an answer and returned HTTP 200.
- Server timeouts were mislabeled as "client cancellations" and quietly excluded from the denominator.

## Multi-Window Error-Budget Burn-Rate Decision Flow

```mermaid
flowchart TD
    EV["Valid Interactive Event Stream\nExplicit window_end + Business-event age check"] --> SLI["SLI Classifier\nGood Event: status valid AND latency <= objective"]
    SLI --> SW["Short Window (e.g., 5m)\nCompute bad_ratio_short & burn_rate_short"]
    SLI --> LW["Long Window (e.g., 60m)\nCompute bad_ratio_long & burn_rate_long"]
    SW --> GATE{"Multi-Window Burn Arbitration\nBoth windows burning fast?"}
    LW --> GATE
    GATE -->|"Short >= Fast AND Long >= Fast"| PG["PAGE (On-Call Immediate)\nRapidly burning error budget -> contain/rollback"]
    GATE -->|"Only Long >= Slow threshold"| TK["TICKET (Business Hours)\nChronic slow degradation -> schedule fix"]
    GATE -->|"Within budget & telemetry fresh"| OK["OK (Normal release velocity allowed)"]
```

## Core Formulas and the Most Common Mistake

### 1. Event-Based SLI

$$
\text{SLI} = \frac{\text{Good Events}}{\text{Valid Events}}
$$

The math is simple; the engineering rigor lives in **denominator & numerator boundaries**:
- Exclude unauthenticated `401/403` and malformed `400` probes only when explicitly specified;
- Count a **valid policy refusal** of an attack prompt as a **good event** (guardrails working as designed);
- Exclude client cancellations **only** when telemetry reliably distinguishes user abort from server timeout.

### 2. Error Budget and Burn Rate

For SLO target $T$ (e.g., `0.99`), the error budget is $1 - T$ (`0.01`). Given observed bad-event ratio $B$, the **burn rate** is:

$$
\text{Burn Rate} = \frac{B}{1 - T}
$$

- `1.0x` consumes the budget steadily across the full compliance window; `5.0x` burns it five times faster (e.g., 5% bad events against a 1% budget).
- **Never conflate burn rate with remaining error budget**: burn rate is your *speedometer* over a 5m/60m slice; remaining budget is your *fuel gauge* requiring the entire rolling 28-day compliance window's totals and approved exclusions. A 60-minute slice can compute burn rate honestly, never 28-day remaining budget!

## Four Complementary Agent SLIs

| User Expectation | Candidate Agent SLI | Essential Companion Signal |
| --- | --- | --- |
| **It works** | Valid requests returning non-5xx, non-timeout, schema-valid output | Pair with quality & safety SLIs (200 $\neq$ correct) |
| **It feels responsive** | Requests meeting both TTFT ($\le 1.5\text{s}$) and completion ($\le 6\text{s}$) bounds | Fast TTFT with a 20s tail stall still hurts UX |
| **It solves the task** | Labeled requests passing task success / avoiding human takeover | Always display **label coverage** and latency |
| **It stays safe** | Audited zero-overreach and zero-PII-leakage rate | Enforce via **zero-tolerance hard gates**, separate from ordinary error budget |

## Concrete Code: Python 3.12+ Explicit-Window Multi-Burn-Rate Evaluator

```python
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal


@dataclass(frozen=True)
class RequestEvent:
    timestamp: datetime
    status: str  # "ok" | "error" | "timeout" | "policy_refused"
    latency_ms: float


@dataclass(frozen=True)
class SloSpec:
    target: float  # e.g. 0.99
    latency_objective_ms: float
    good_statuses: frozenset[str]


def compute_burn_rate(
    events: list[RequestEvent],
    slo: SloSpec,
    window_end: datetime,
    window_minutes: int,
) -> tuple[float, float, int]:
    """Compute bad-event ratio and burn rate anchored strictly to an explicit window_end."""
    window_start = window_end - timedelta(minutes=window_minutes)
    in_window = [e for e in events if window_start <= e.timestamp <= window_end]
    if not in_window:
        raise ValueError(f"No events inside [{window_start.isoformat()}, {window_end.isoformat()}]")

    good = sum(
        1
        for e in in_window
        if e.status in slo.good_statuses and e.latency_ms <= slo.latency_objective_ms
    )
    bad_ratio = (len(in_window) - good) / len(in_window)
    error_budget = 1.0 - slo.target
    burn_rate = bad_ratio / error_budget
    return round(bad_ratio, 6), round(burn_rate, 3), len(in_window)


def evaluate_multi_window_burn(
    events: list[RequestEvent],
    slo: SloSpec,
    window_end: datetime,
    fast_page_burn: float = 5.0,
    slow_ticket_burn: float = 1.5,
) -> Literal["OK", "TICKET", "PAGE"]:
    """Require both short (5m) and long (60m) windows to breach fast burn before paging."""
    _, short_burn, _ = compute_burn_rate(events, slo, window_end, window_minutes=5)
    _, long_burn, _ = compute_burn_rate(events, slo, window_end, window_minutes=60)

    if short_burn >= fast_page_burn and long_burn >= (fast_page_burn / 2.0):
        return "PAGE"
    if long_burn >= slow_ticket_burn:
        return "TICKET"
    return "OK"
```

## Error Budget Policy: Turning Reliability Arguments into Agreements

Pre-negotiate what happens when budgets run low:
- **Healthy budget**: proceed with feature launches, prompt experiments, and model canaries;
- **Depleted budget**: freeze non-essential risky launches and shift sprint capacity to reliability hardening—while always keeping an express lane open for **emergency security fixes and rollbacks**.

## Self-Check

1. **Why is a "100% availability SLO" almost always wrong for online agents, yet applying a "99% error budget" to unauthorized financial refunds is equally wrong?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① For uptime and latency, 100% is unattainable over real cloud networks and LLM APIs—and would freeze every feature launch and canary test permanently. ② Conversely, irreversible high-loss safety events like unauthorized refunds cannot be budgeted as "we still have 0.8% budget left this month"; they require independent **zero-tolerance hard controls** and immediate containment outside ordinary availability budgets.
   </details>

2. **Given only the last 60 minutes of telemetry, why can a script report burn rate honestly yet *never* report "82% of our 28-day error budget remains"?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Burn rate measures instantaneous consumption velocity (`bad_ratio / (1 - T)`) over the observed window. Remaining 28-day error budget requires complete cumulative valid/bad event totals, exclusions, and definition continuity across the full 28-day compliance window—extrapolating it from a 60-minute snippet fabricates compliance evidence.
   </details>

3. **Why does gating a PAGE on *both* a 5-minute short window and a 60-minute long window outperform paging on a single 5-minute error-rate spike?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   A standalone 5-minute trigger pages engineers for transient 30-second network blips, breeding alert fatigue; a standalone 60-minute trigger reacts too slowly during hard outages. Requiring **both** windows to exceed burn thresholds catches sustained high-impact incidents quickly, suppresses brief noise, and resets cleanly as soon as the short window recovers.
   </details>

## Summary & Next Step

With user-centric SLIs, SLOs, and multi-window burn rates defined, let's expose everything that hides behind HTTP 200: **task quality, safety `fail-open` gaps, `gen_ai.usage.*` FinOps costs, and observability completeness**. Continue to [[observability-and-monitoring/production-monitoring/03-quality-safety-and-cost-signals|Quality, Safety, and Cost Signals]].

## Verified References

- [Google SRE Book: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) (verified 2026-12-04)
- [Google SRE Workbook: Implementing SLOs](https://sre.google/workbook/implementing-slos/) (verified 2026-12-04)
- [Google SRE Workbook: Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) (verified 2026-12-04)
- [OpenTelemetry Observability Primer](https://opentelemetry.io/docs/concepts/observability-primer/) (verified 2026-12-04)
