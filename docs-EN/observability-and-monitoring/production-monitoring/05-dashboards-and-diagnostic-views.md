---
title: "Dashboards and Diagnostic Views"
tags:
  - observability
  - dashboard
  - opentelemetry
aliases:
  - AI Runtime Dashboards
difficulty: intermediate
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 运行监控与OTel可观测性/02-生产监控/05-Dashboard与诊断视图.md
translation_source_hash: 3771b0ceb368f8e33ccd9ed5dc2f3e0e36dcbd9e70aff04f7e766b24da7b591b
translation_route: zh-CN/运行监控与OTel可观测性/02-生产监控/05-Dashboard与诊断视图
translation_default_route: zh-CN/运行监控与OTel可观测性/02-生产监控/05-Dashboard与诊断视图
---

# Dashboards and Diagnostic Views

> [!abstract] Core Mental Model
> - **A great dashboard is a 5-minute diagnostic funnel, not a 40-panel wall of vanity charts**: pick one audience (on-call incident triage vs. weekly product/FinOps review) and layer strictly from `User Impact -> Scope Slice -> RED/USE/GenAI Diagnostics -> Single Trace`.
> - **Never plot missing data (`No Data`) as `0`**: on safety and error panels, "0 violations" means healthy, whereas "collector stalled" means flying blind—render gaps explicitly with bold `STALE / NO DATA` badges.
> - **Overlay release and definition-change annotations on every timeline**: prompt edits, model swaps, tool deploys, and SLI definition changes provide correlation clues—while remembering correlation never proves causation alone.
> - **Preserve distributions, denominators, and coverage**: plot p50/p95/p99 instead of means, show `numerator / denominator`, pair quality/safety with coverage, and ban misleading dual Y-axes.

## Problem & Intuition: Why a 40-Chart Wall Fails During a Live Outage

Too many dashboards mash every metric onto one crowded page: dual Y-axes fabricating visual correlation between traffic and errors, a single mean-latency line hiding 15-second tails, and a flat `0` safety line courtesy of `fill(0)` hiding a dead collector for four hours.

An incident dashboard should work like an ER monitor: **confirm patient vitals (SLIs & safety) in 5 seconds, isolate the sick cohort (release/provider/task) in 30 seconds, inspect internal RED/USE/GenAI vitals in 2 minutes, and jump straight into filtered OTel traces carrying the exact window and slice filters.**

## Four-Tier Overview-to-Evidence Diagnostic Architecture

```mermaid
flowchart TD
    HDR["Dashboard Header Contract\nAudience / Owner / Timezone / SLI Version / Data Freshness / Runbook"] --> L1
    L1["Tier 1: User Impact Overview\nAvailability & Latency SLIs / Burn Rate / Safety Hard Gates / Quality + Coverage / Completeness"] --> L2
    L2["Tier 2: Low-Cardinality Scope Breakdown\nenv / canary_cohort / release / gen_ai.provider.name / task_type + Deploy Annotations"] --> L3
    L3["Tier 3: System & GenAI Diagnostics\nRED (Gateway/RAG/LLM/Tools) + USE (Queues/Pools) + Tokens/Cache/Steps + Collector Self-Health"] --> L4
    L4["Tier 4: Single-Request Drilldown (Auto-Pass Time & Filters)\nFiltered Slow/Error OTel Traces -> invoke_agent/execute_tool Spans -> Redacted JSON Logs"]
```

## What Belongs in Each Tier (and What Never Does)

| Tier | Primary Panels | Mandatory Metadata | Strict Anti-Pattern |
| --- | --- | --- | --- |
| **1. User Impact** | Availability SLI, TTFT & E2E p50/p95/p99, dual-window burn rate, safety violations, labeled quality, cost-per-success | **Label coverage, safety-check coverage, business-event age, collector export age** | Plotting `No Data` as `0`; showing mean latency only |
| **2. Scope Slice** | `canary_cohort` (canary vs. baseline), `gen_ai.provider.name`, `gen_ai.request.model`, `task_type`, `status` | Vertical **release & SLI-version annotations** | Putting `user_id` or `trace_id` in metric dropdowns |
| **3. Diagnostics** | RED per stage (RAG/LLM/MCP tools); USE per pool/queue; `gen_ai.usage.*`, cache hit rate, agent steps, loop stops | Explicit **pricing-table version** & estimate caveat | Dual Y-axes with independent scales |
| **4. Trace Drilldown** | Exemplars / pass-through links into filtered OTel traces, span trees, and correlated JSON logs | Auto-passes `start`/`end`/`release`/`status=ERROR` | Displaying raw unredacted prompts on team-wide boards |

## Five Ways Charts Quietly Lie

1. **`fill(0)` hiding telemetry outages**: draw explicit gaps and fire `NO DATA / STALE` badges instead of painting `0` across blind windows.
2. **Dual Y-axes**: scaling two unrelated axes lets you make any two curves appear correlated—use vertically stacked panels sharing one X-axis.
3. **Unmarked definition changes**: relaxing a latency SLI from `3s` to `5s` creates an artificial jump from 94% to 99%; mark schema/SLI breakpoints visibly.
4. **Hidden small denominators**: `1 / 4` errors looks like a terrifying 25% crash unless `n=4` sits beside it.
5. **Total spend without unit economics**: pair total spend, cost-per-request, and cost-per-successful-task together.

## Concrete Code: Dashboard-as-Code CI Linter (Python 3.12+)

Enforce dashboard hygiene automatically in CI before misleading charts reach production:

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class DashboardPanelSpec:
    panel_id: str
    title: str
    metric_unit: str           # e.g. "ms", "ratio", "usd", "tokens/s"
    null_value_mode: str       # "null" (gap/no-data) | "zero" (FORBIDDEN for safety/error!)
    shows_denominator_or_n: bool
    paired_coverage_panel: str | None
    category: str              # "sli" | "quality" | "safety" | "cost" | "infra"


def lint_dashboard_panels(panels: list[DashboardPanelSpec]) -> list[str]:
    """Static CI check blocking misleading dashboard configurations."""
    errors: list[str] = []
    for p in panels:
        if not p.metric_unit or p.metric_unit in {"score", "value", "none"}:
            errors.append(f"{p.panel_id}: missing explicit physical unit (got {p.metric_unit!r})")
        if p.category in {"sli", "safety", "quality"} and p.null_value_mode == "zero":
            errors.append(
                f"{p.panel_id}: FORBIDDEN null_value_mode='zero' on {p.category} panel; "
                "must surface data gaps explicitly!"
            )
        if p.category in {"quality", "safety"} and not p.paired_coverage_panel:
            errors.append(
                f"{p.panel_id}: {p.category} panel must pair with a label/check coverage panel"
            )
        if p.category in {"sli", "quality"} and not p.shows_denominator_or_n:
            errors.append(f"{p.panel_id}: rate panel must display denominator or sample count n")
    return errors
```

## Self-Check

1. **Why is configuring `null_value_mode = "zero"` on a safety-violation or error-rate chart a severe operational hazard?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   "Zero violations observed" and "guardrail/collector outage leaving zero data" demand opposite responses—one means safe, the other is a P1 visibility outage. Filling nulls with zero disguises total blindness as a clean green line until customers escalate hours later.
   </details>

2. **Three minutes after a `release-v2.4` annotation appears on the timeline, p95 latency doubles. Why isn't that automatic proof that `v2.4` caused the spike, and how do you confirm causality quickly?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Temporal coincidence is correlation, not proof—an upstream LLM provider blip or traffic surge could have struck simultaneously. Verify immediately on Tier 2 by comparing **`canary_cohort=canary` (`v2.4`) against concurrent `baseline` (`v2.3`)**: if only `v2.4` spiked and its slow OTel traces implicate the changed prompt/tool span, causality is confirmed.
   </details>

3. **Why should an on-call Incident Dashboard stay separate from a weekly Product Quality & FinOps Dashboard?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Their decision horizons differ completely: on-call needs 5-minute burn rates, canary deltas, completeness health, and one-click trace drill-downs to act within 5 minutes; product/FinOps leaders need multi-week delayed-label quality trends, unit ROI, and adoption funnels. Mixing both buries urgent outage vitals and slows MTTR.
   </details>

## Summary & Next Step

Four-tier dashboards turn live outages into five-minute OTel trace investigations. Next, we tackle silent degradation where error rates stay flat while data or business rules shift underneath you—and ground-truth labels arrive days late. Continue to [[observability-and-monitoring/production-monitoring/06-drift-feedback-and-label-latency|Drift, Feedback, and Label Latency]].

## Verified References

- [Google SRE Book: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) (verified 2026-12-04)
- [OpenTelemetry Observability Primer](https://opentelemetry.io/docs/concepts/observability-primer/) (verified 2026-12-04)
- [Prometheus Metric and Label Naming Best Practices](https://prometheus.io/docs/practices/naming/) (verified 2026-12-04)
- [Prometheus Histograms and Summaries](https://prometheus.io/docs/practices/histograms/) (verified 2026-12-04)
