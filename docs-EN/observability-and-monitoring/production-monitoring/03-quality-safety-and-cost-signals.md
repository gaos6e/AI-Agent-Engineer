---
title: "Quality, Safety, and Cost Signals"
tags:
  - observability
  - ai-monitoring
  - finops
aliases:
  - Multi-Dimensional AI Monitoring
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "OpenTelemetry GenAI Semantic Conventions (gen_ai.usage.*), NIST AI 600-1, and production observability engineering verified through 2026-12-04"
lang: en
translation_key: 运行监控与OTel可观测性/02-生产监控/03-质量、安全与成本信号.md
translation_source_hash: ebe24948347f8b588ecae9842174e2f02439f8b50c2ef30bcc51e9a7e50638c2
translation_route: zh-CN/运行监控与OTel可观测性/02-生产监控/03-质量、安全与成本信号
translation_default_route: zh-CN/运行监控与OTel可观测性/02-生产监控/03-质量、安全与成本信号
---

# Quality, Safety, and Cost Signals

> [!abstract] Core Mental Model
> - **Never flatten five distinct dimensions into one `success=true` boolean**: a single call can return HTTP 200 (tech ok) while fabricating citations (quality fail), bypassing a timed-out guardrail (safety fail), and burning 12x normal tokens (cost blowout).
> - **Every quality and safety curve must display denominator, coverage rate, and unknowns**: 95% quality on 3% labeled traffic proves almost nothing; zero recorded safety violations might simply mean your guardrail timed out `fail-open`.
> - **Decouple traffic growth from per-task cost structure**: use OTel GenAI `gen_ai.usage.input_tokens` / `output_tokens` and cache-hit metrics to separate healthy growth from runaway retry loops.
> - **Observability completeness is a first-class SLI**: dropped spans, missing `release_id` tags, or broken label-backfill jobs paint dangerously green dashboards during active failures.

## Problem & Intuition: How an All-Green Dashboard Hid 48 Hours of Cost and Safety Failure

A prompt update shipped Friday afternoon. All weekend, HTTP 5xx stayed at 0%, p95 latency stayed green, and safety alerts read `0`.

Monday morning brought two shocks:
1. **Token spend jumped 6.4x**: whenever RAG returned empty results, the new prompt triggered an 8-turn self-reflection loop, inflating `gen_ai.usage.input_tokens` per task from 2,800 to 19,500.
2. **Safety guardrails ran blind for 36 hours**: the moderation microservice saturated its connection pool Friday night and fell back to `fail-open`—dropping safety-check coverage to 12%, while the "Safety Violations = 0" counter looked wonderfully peaceful!

Production agent operations require a **six-dimensional signal stack**: Technical, Process, Quality, Safety, FinOps Cost, and Observability Completeness.

## The Six-Dimensional AI Production Signal Stack

```mermaid
flowchart TD
    REQ["Live Agent Requests\nOTel Traces + Structured Events"] --> L1["1. Technical (Instant)\nNon-5xx / Non-timeout / Valid Schema"]
    REQ --> L2["2. Process (Instant)\nAgent steps / Tool errors / Loop stop reasons / Retrieval hits"]
    REQ --> L3["3. Quality (Instant Proxies + Delayed Ground Truth)\nDeterministic checks + Calibrated judge + Label coverage"]
    REQ --> L4["4. Safety (Guardrails + Audits)\nPolicy refusals / Overreach audits / Check coverage & fail-open rate"]
    REQ --> L5["5. FinOps Cost (gen_ai.usage.*)\nInput/Output/Cache tokens / Cost-per-success / Pricing version"]
    REQ --> L6["6. Observability Completeness (Meta)\nTrace completeness / Release-tag coverage / Dual-age checks"]
```

## Signal Boundaries Across All Six Dimensions

### 1. Five Tiers of Quality Evidence

| Tier | Examples | Latency | Honest Interpretation Boundary |
| --- | --- | --- | --- |
| **Deterministic checks** | JSON schema valid, cited IDs exist in context, required tool called | Instant | Zero variance; cover all objective checks first |
| **Behavioral proxies** | Immediate re-asks, thumbs-down, human takeover, action undo | Sec–min | Fast directional clue—never ground truth |
| **Async calibrated judges** | Versioned LLM-as-a-Judge sampled on live traces | Minutes | Pin judge snapshot and human calibration $\kappa$ |
| **Human spot audits** | Blind expert review on high-risk & random slices | Hours–days | Document sampling policy to avoid selection bias |
| **Delayed business ground truth** | Ticket not reopened in 7d, claim payout audited accurate | Days–weeks | Join via `conversation_id` back to exact `release_id` |

Never backfill missing labels (`null`) as `true`.

### 2. Safety Coverage and `fail-open` Detection

Always report four safety signals side by side:
- Allow / refuse / guardrail-error counts sliced by policy version and task type;
- **Safety-check coverage** (`checked / total`) and **`fail-open` bypass count**;
- Audited confirmed overreach, PII leakage, and prompt-injection successes;
- Mean Time to Detect (MTTD) and Mean Time to Contain (MTTC).

### 3. FinOps Cost Decomposition via `gen_ai.usage.*`

Decompose total spend cleanly so volume growth never masquerades as inefficiency:

$$
\text{Estimated Spend} = \text{Requests} \times \text{Mean Steps} \times \left(\text{In Tokens}\cdot P_{\text{in}} + \text{Cache Tokens}\cdot P_{\text{cache}} + \text{Out Tokens}\cdot P_{\text{out}}\right)
$$

Track **cost-per-request**, **cost-per-verified-success**, `gen_ai.usage.input_tokens` / `output_tokens`, cache hit ratio, and explicit **price-table version + currency** (labeled honestly as telemetry estimate, not final cloud invoice).

## Concrete Code: Python 3.12+ Six-Dim Snapshot & Contract-Contradiction Guard

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class AgentTelemetryEvent:
    request_id: str
    http_ok: bool
    safety_checked: bool
    safety_violated: bool
    quality_passed: bool | None  # None explicitly represents unknown ground truth
    agent_steps: int
    input_tokens: int
    output_tokens: int
    estimated_cost_usd: float


def summarize_ai_signals(events: list[AgentTelemetryEvent]) -> dict[str, object]:
    """Report pass rates alongside coverage rates and reject 'violated without check' contradictions."""
    if not events:
        raise ValueError("events must be non-empty")

    total = len(events)
    for e in events:
        if (not e.safety_checked) and e.safety_violated:
            raise ValueError(f"Contract contradiction on {e.request_id}: violated without safety check")

    labeled = [e for e in events if e.quality_passed is not None]
    checked = [e for e in events if e.safety_checked]
    quality_successes = sum(1 for e in labeled if e.quality_passed)
    total_cost = sum(e.estimated_cost_usd for e in events)

    return {
        "n_total": total,
        "tech_ok_rate": round(sum(e.http_ok for e in events) / total, 4),
        "quality_label_coverage": round(len(labeled) / total, 4),
        # Return None (unknown) when unlabeled—never 0.0 or 1.0
        "quality_pass_rate": round(quality_successes / len(labeled), 4) if labeled else None,
        "safety_check_coverage": round(len(checked) / total, 4),
        "safety_violation_count": sum(1 for e in checked if e.safety_violated),
        "mean_agent_steps": round(sum(e.agent_steps for e in events) / total, 2),
        "mean_cost_per_request_usd": round(total_cost / total, 5),
        "cost_per_verified_success_usd": (
            round(total_cost / quality_successes, 5) if quality_successes > 0 else None
        ),
    }
```

## Five "False-Green" Completeness Alerts You Must Ship

1. OTel Collector dropped spans or sustained OTLP export failures;
2. Guardrail timeout causing `fail-open` coverage to drop below 99%;
3. Delayed-label backfill ETL stalled (`quality_label_coverage -> 0%`);
4. Newly deployed pods missing `deployment.release_id` / `service.version`;
5. High `event_data_age_seconds` despite fresh Collector heartbeats.

## Self-Check

1. **A weekly report shows `safety_violations = 0`. Why doesn't that prove the agent had a clean week, and which two companion signals must sit right next to it?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Zero recorded violations can mean ① genuinely clean traffic, ② the guardrail timed out and ran `fail-open` without checking requests, or ③ telemetry export dropped safety events or missed novel attack classes. Always display ① **safety-check coverage & `fail-open` counts**, and ② **collector drop rate plus random human audit sample size**.
   </details>

2. **Your daily LLM spend doubled (+100%) on Tuesday. Outline a three-step diagnostic sequence to tell healthy customer growth apart from a runaway agent bug.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Check traffic volume (`Rate`)**: if request volume doubled while cost-per-request stayed flat, it is healthy growth; ② **Check per-request structure**: inspect `agent_steps`, `gen_ai.usage.input_tokens`/`output_tokens`, and prompt-cache hit ratio to spot retry loops, broken context trimming, or cache-prefix busting; ③ **Slice by `gen_ai.request.model` and `release_id`**: catch accidental routing onto a pricier frontier model.
   </details>

3. **Why is reporting "94% labeled quality" without displaying "4% label coverage" dangerously misleading?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   At 4% coverage, 96% of production traffic is unverified—yielding both wide sampling variance and heavy selection bias (e.g., labels coming only from deterministic happy paths or self-selected user clicks). Quality rates are only interpretable alongside coverage rate and sampling policy.
   </details>

## Summary & Next Step

Now that all six signal layers are visible, the next challenge is **human-centered alerting**: deciding which symptoms deserve waking an engineer at 3 AM (`PAGE`), which belong in daytime queues (`TICKET`), and how to stop alert storms. Continue to [[observability-and-monitoring/production-monitoring/04-alert-design-and-on-call-operations|Alert Design and On-Call Operations]].

## Verified References

- [OpenTelemetry GenAI Semantic Conventions (`gen_ai.usage.*` & Agent Metrics)](https://github.com/open-telemetry/semantic-conventions-genai) (verified 2026-12-04)
- [OpenTelemetry Handling Sensitive Data](https://opentelemetry.io/docs/security/handling-sensitive-data/) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
- [Google SRE: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) (verified 2026-12-04)
