---
title: "Logs, Metrics, and Traces"
tags:
  - observability
  - opentelemetry
  - telemetry
aliases:
  - Three Pillars of Observability
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 运行监控与OTel可观测性/01-可观测性基础/01-Logs、Metrics与Traces.md
translation_source_hash: 54e65f0e564f9dda30d73d0257bfdd05facd6006198c4f8dd925530e554d4fd5
translation_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/01-Logs、Metrics与Traces
translation_default_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/01-Logs、Metrics与Traces
---

# Logs, Metrics, and Traces

> [!abstract] Core Mental Model
> - **Metrics reveal aggregate trends, Traces dissect individual agent execution paths, and Logs capture exact point-in-time error details**: bind all three with `trace_id`, `span_id`, and shared Resource attributes.
> - **Agent trace trees look fundamentally different from microservice RPC chains**: one root `invoke_agent` span dynamically fans out into multiple `chat` reasoning turns, `execute_tool` spans, sub-agents, and cross-process MCP server spans.
> - **High-cardinality metric labels are a production self-destruct button**: keep `gen_ai.conversation.id`, `trace_id`, `user_id`, and raw prompts strictly inside restricted Traces/Logs—never inside Prometheus/OTel Metric labels.
> - **You can never compute global p95 by averaging per-instance p95s**: tail latency requires server-side Histogram aggregation with explicit physical units (`_ms`, `_s`) baked into every metric.

## Problem & Intuition: Why "Logging Everything" Still Leaves You Blind at 2 AM

At 2:00 AM an on-call engineer gets paged: *"End-to-end p95 latency for the support agent jumped from 2.4s to 14.8s!"*

They open three disconnected tools and hit three walls:
- The metrics chart shows only a vague global latency spike—and Prometheus times out after 30 seconds because someone stuffed `user_id` into metric labels.
- Logs consist of unstructured text like `ERROR: failed for user 93827`, missing `trace_id` and `release_id`, making it impossible to reconstruct which turn failed.
- Tracing covers only the outer HTTP gateway—leaving all 14 seconds inside the agent loop an opaque black box.

**Observability begins by assigning each telemetry signal the exact job its data shape excels at, anchored around an OTel GenAI span tree.**

## How Logs, Metrics, and OTel GenAI Traces Work Together

```mermaid
flowchart TD
    REQ["User Request Enters Agent Gateway\nMetric: gen_ai.client.operation.duration (Histogram)\nLabels: service / env / gen_ai.provider.name / status"] --> ROOT["Root Span: invoke_agent\ngen_ai.agent.name=order_assistant\ngen_ai.conversation.id=conv-9081"]
    ROOT --> C1["Child Span 1: chat (Planning)\ngen_ai.provider.name=anthropic\ngen_ai.usage.input_tokens=1420\ngen_ai.usage.output_tokens=185"]
    ROOT --> T1["Child Span 2: execute_tool\ngen_ai.tool.name=lookup_order\ngen_ai.tool.call.id=call_01"]
    T1 --> MCP["Downstream Span: MCP Server\nLinked cross-process via W3C traceparent"]
    ROOT --> C2["Child Span 3: chat (Final Answer)\ngen_ai.usage.input_tokens=1890\ngen_ai.usage.output_tokens=210"]

    T1 -.->|"Correlated via trace_id + span_id"| LOG["Structured JSON Log\nevent=tool_timeout / error_type=deadline_exceeded\nRedacted: no PII, no raw prompt"]
    ROOT -.->|"Exemplar / Filter Drilldown"| MET["Metrics Dashboard\nRED / USE / Token Rate"]
```

## Roles and Tradeoffs of the Three Signals

| Signal | Data Shape | Best Question Answered | Classic Production Trap |
| --- | --- | --- | --- |
| **Structured Logs** | Discrete timestamped JSON events | *"What exact error code did `lookup_order` return on turn 3, and under which policy version?"* | Unstructured prose; accidentally logging API keys, auth headers, or raw user PII |
| **Metrics** | Time-aggregated Counter / Gauge / Histogram series | *"How are error rate, p95 latency, token burn rate, and queue depth trending?"* | Injecting `trace_id`/`user_id`/`sha256` into labels (**cardinality explosion**); averaging per-pod p95s |
| **Traces** | Parent-child span trees with exact start/end durations | *"Where did 14 seconds go—retrieval, LLM inference, slow MCP tool, or a 4-turn retry loop?"* | Broken async/MCP context propagation; misreading an unsampled trace as "never happened" |

## Before / After: From Unsearchable Free Text to OTel-Correlated Structured JSON

### Before: Unqueryable, Unitless, Leaky Free Text

```text
2026-12-04 08:30:10 ERROR something went wrong calling order tool for user 93827 (took 4)
```

Missing timezone, missing `trace_id`, missing `release_id`, unitless duration (`4` ms? seconds?), and raw user ID exposed.

### After: Correlated Structured JSON with Explicit Units and OTel GenAI Attributes

```json
{
  "timestamp": "2026-12-04T08:30:10.412Z",
  "severity": "ERROR",
  "service.name": "agent-gateway",
  "deployment.environment.name": "production",
  "service.version": "agent-2026.12.04.1",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
  "span_id": "00f067aa0ba902b7",
  "gen_ai.operation.name": "execute_tool",
  "gen_ai.provider.name": "openai",
  "gen_ai.tool.name": "lookup_order",
  "gen_ai.tool.call.id": "call_991a",
  "event.name": "tool_timeout",
  "error.type": "deadline_exceeded",
  "duration_ms": 4000
}
```

## Metric Primitives, RED/USE, and Tail-Latency Math

1. **Three core metric types**:
   - **Counter** (monotonic): request counts, error counts, `gen_ai.usage.input_tokens`/`output_tokens`, tool failures—queried via `rate()` or `increase()`.
   - **Gauge** (up/down point value): in-flight requests, collector queue depth, RAG snapshot age.
   - **Histogram** (distribution): TTFT, end-to-end `gen_ai.client.operation.duration`, tokens-per-turn. **Design bucket boundaries around LLM/agent latency scales** (e.g., `[0.25, 0.5, 1.0, 2.0, 3.5, 5.0, 10.0, 30.0]` seconds—never default microservice millisecond buckets).
2. **Why averaging per-instance p95s is mathematically wrong**:
   - If Pod A serves 990 requests at 100ms and Pod B serves 10 requests at 9,000ms, the average of their p95s is `4,550ms`, whereas the true global p95 across all 1,000 requests is `100ms`. Always aggregate Histograms server-side (Prometheus classic histograms aggregate cleanly, and Native Histograms avoid manual bucket tuning where supported; client-side Summaries cannot be aggregated across instances).
3. **Diagnostic checklists**:
   - **RED** (services): Rate, Errors, Duration;
   - **USE** (resources): Utilization, Saturation, Errors;
   - **Four Golden Signals** (Google SRE): Latency, Traffic, Errors, Saturation.

## Concrete Code: Guarding Metric Cardinality and Computing True Global p95

```python
from __future__ import annotations

import math

ALLOWED_METRIC_LABELS = frozenset(
    {
        "service.name",
        "deployment.environment.name",
        "canary_cohort",
        "gen_ai.provider.name",
        "gen_ai.operation.name",
        "gen_ai.request.model",
        "task_type",
        "status",
    }
)


def validate_metric_labels(labels: dict[str, str]) -> None:
    """Block high-cardinality labels (trace_id, user_id, conversation_id, sha256) at instrumentation time."""
    forbidden = sorted(set(labels) - ALLOWED_METRIC_LABELS)
    if forbidden:
        raise ValueError(
            f"High-cardinality or unapproved metric labels blocked: {forbidden}. "
            "Move per-request/session identifiers to Trace Span attributes or structured Logs."
        )


def exact_pooled_p95(instance_latencies: list[list[float]]) -> tuple[float, float]:
    """Contrast wrong averaging of per-instance p95s against true pooled global p95."""
    def p95(vals: list[float]) -> float:
        s = sorted(vals)
        return s[max(0, math.ceil(0.95 * len(s)) - 1)]

    wrong_avg_of_p95 = sum(p95(inst) for inst in instance_latencies) / len(instance_latencies)
    pooled = [v for inst in instance_latencies for v in inst]
    true_global_p95 = p95(pooled)
    return round(wrong_avg_of_p95, 2), round(true_global_p95, 2)


if __name__ == "__main__":
    wrong, right = exact_pooled_p95([[100.0] * 990, [9000.0] * 10])
    print(f"Wrong avg-of-p95: {wrong} ms vs True global p95: {right} ms")
```

## Six-Step Alert-to-Root-Cause Drilldown

1. **Metric alert**: `gen_ai.client.operation.duration` p95 spikes on `canary_cohort=canary`;
2. **Slice isolation**: group by `gen_ai.provider.name`, `gen_ai.request.model`, and `task_type`;
3. **Exemplar jump**: open slow traces ($>5\text{s}$) inside that exact time window;
4. **Span tree inspection**: compare `invoke_agent`, `chat`, `execute_tool`, and downstream MCP spans to pinpoint whether time went to TTFT, tool timeout, or retry loops;
5. **Log correlation**: fetch structured JSON `ERROR` logs matching `trace_id` for exact error codes;
6. **Falsifiable hypothesis**: verify against the release diff rather than jumping to conclusions from a single CPU graph.

## Self-Check

1. **Why do Metrics excel at spotting system-wide latency regressions yet fail to diagnose *why* one multi-turn agent call took 12 seconds?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Metrics intentionally discard per-request causal trees to aggregate cheaply over time. A metric tells you p95 jumped to 12s; only a distributed Trace shows whether those 12 seconds went into one slow `chat` turn, three sequential MCP `execute_tool` hops, or a 4-turn error-retry loop.
   </details>

2. **What happens in production if an engineer adds `gen_ai.conversation.id` as a Prometheus label on `gen_ai.client.token.usage`? Where does it belong instead?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   It triggers **cardinality explosion**: every new multi-turn conversation allocates brand-new active time series in Prometheus, exhausting RAM, slowing queries to timeouts, exploding storage bills, and potentially OOM-killing monitoring. Unbounded session/request IDs (`gen_ai.conversation.id`, `trace_id`, `gen_ai.tool.call.id`) belong on **Trace Span Attributes** or **Structured Logs**, never metric labels.
   </details>

3. **Under 10% head sampling, searching for customer order `A-102` returns zero traces. Does this prove the customer's request never reached your agent?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** At 10% head sampling, 90% of normal requests are intentionally discarded at the gateway—and collector drops or broken propagation can also create blind spots. Confirming whether a request occurred requires unsampled edge access logs or business audit records, paired with monitoring of sampling and drop rates.
   </details>

## Summary & Next Step

Now that you know how Logs, Metrics, and OTel GenAI Traces complement one another without blowing up cardinality, let's build the real 2026 instrumentation layer: **OpenTelemetry GenAI semantic conventions, cross-process MCP tracing via W3C `traceparent`, and PII-redacting Collector pipelines**. Continue to [[observability-and-monitoring/foundations/02-instrumentation-collector-and-correlation|Instrumentation, Collector, and Correlation]].

## Verified References

- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai) (verified 2026-12-04)
- [OpenTelemetry Logs, Metrics & Traces Concepts](https://opentelemetry.io/docs/concepts/signals/) (verified 2026-12-04)
- [Prometheus Histograms and Summaries](https://prometheus.io/docs/practices/histograms/) (verified 2026-12-04)
- [Tom Wilkie: The RED Method](https://grafana.com/blog/2018/08/02/the-red-method-how-to-instrument-your-services/) (verified 2026-12-04)
- [Brendan Gregg: The USE Method](https://www.brendangregg.com/usemethod.html) (verified 2026-12-04)
- [W3C Trace Context](https://www.w3.org/TR/trace-context/) (verified 2026-12-04)
