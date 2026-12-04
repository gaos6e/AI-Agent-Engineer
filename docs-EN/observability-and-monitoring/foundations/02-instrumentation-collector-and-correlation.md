---
title: "Instrumentation, Collector, and Correlation"
tags:
  - observability
  - opentelemetry
  - genai-semconv
  - mcp-tracing
aliases:
  - Telemetry Instrumentation
  - OTel GenAI SemConv and Collector
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "OpenTelemetry GenAI Semantic Conventions (open-telemetry/semantic-conventions-genai), OTel Collector, and W3C Trace Context specifications verified through 2026-12-04"
lang: en
translation_key: 运行监控与OTel可观测性/01-可观测性基础/02-仪器化、Collector与关联.md
translation_source_hash: 44536dec044e3db5fa41ff4872212be29522ff79756f62258ab8a480e15570ea
translation_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/02-仪器化、Collector与关联
translation_default_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/02-仪器化、Collector与关联
---

# Instrumentation, Collector, and Correlation

> [!abstract] Core Mental Model
> - **2026 agent instrumentation centers on OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)**: emitting standardized `gen_ai.operation.name` (`create_agent` / `invoke_agent` / `chat` / `execute_tool`), `gen_ai.provider.name`, and `gen_ai.conversation.id` eliminates observability vendor lock-in.
> - **Propagate W3C `traceparent` seamlessly across MCP Client/Server hops**: stitching `invoke_agent -> execute_tool -> mcp_server -> DB` into one unbroken trace tree prevents isolated orphan traces across sandboxed tool boundaries.
> - **Privacy by default (opt-in content capture) + pre-export Collector PII redaction**: omit raw prompts and completions unless explicitly opted in inside an access-controlled domain, and always scrub PII/tokens before exporting telemetry.
> - **Monitor Collector export age separately from business-event age**: a healthy collector exporting heartbeats can hide a completely stalled upstream agent traffic pipeline.

## Problem & Intuition: Why "Dropping in an Auto-Instrumentation Agent" Leaves Agent Loops Blind

Many teams attach a generic HTTP auto-instrumentor to their Python agent service and assume observability is done. The very first production incident exposes three blind spots:

1. **A sea of anonymous `POST /v1/messages` calls**: auto-instrumentation knows nothing about your agent semantics—you cannot tell which 6 calls belong to one multi-turn thread (`gen_ai.conversation.id`), which span is a sub-agent handoff, or how many `input_tokens`/`output_tokens` were consumed.
2. **Orphan traces across MCP tool servers**: the orchestrator invokes a remote MCP server, which starts a brand-new unrelated root trace—making cross-service latency debugging guesswork.
3. **Unredacted prompts leaking to shared SaaS**: an engineer flips on "capture all payloads" for debugging, streaming customer SSNs, bearer tokens, and confidential contracts over OTLP into a multi-team telemetry tool.

## End-to-End OTel GenAI + MCP Tracing & Collector Architecture

```mermaid
flowchart LR
    subgraph ORCH["Agent Orchestrator (Python 3.12+)"]
        S1["Span: invoke_agent\ngen_ai.agent.name / gen_ai.conversation.id"]
        S2["Span: chat\ngen_ai.provider.name / gen_ai.usage.*"]
        S3["Span: execute_tool\ngen_ai.tool.name / gen_ai.tool.call.id"]
        S1 --> S2
        S1 --> S3
    end

    subgraph MCP["Isolated MCP Tool Server"]
        M1["Span: mcp.tools/call\nExtracts W3C traceparent to link parent span"]
        M2["Span: db.query / external.api"]
        M1 --> M2
    end

    S3 -->|"Streamable HTTP Header\ntraceparent: 00-<trace_id>-<span_id>-01"| M1

    subgraph COL["OTel Collector Gateway Pipeline"]
        R["OTLP Receiver"] --> ML["memory_limiter\nOOM circuit breaker"]
        ML --> RED["redaction / transform\nPre-export PII scrubbing & allowlist"]
        RED --> TS["tail_sampling\n100% errors/slow/safety + 5% healthy"]
        TS --> BAT["batch Processor"]
        BAT --> EXP["OTLP Exporters\nTrace / Metric / Log Backends"]
    end

    ORCH -->|"OTLP gRPC"| R
    MCP -->|"OTLP gRPC"| R
```

## 2026 OpenTelemetry GenAI Semantic Conventions Reference

OpenTelemetry governs GenAI conventions in a dedicated Weaver-backed repository (`open-telemetry/semantic-conventions-genai`). Always pin your exact schema URL / repository revision and test instrumentation and dashboard queries together—never conflate core SemConv page versions with the independent GenAI schema version.

### 1. Four Core Span Operations (`gen_ai.operation.name`)

| `gen_ai.operation.name` | Structural Role | Essential Attributes | Production Use |
| --- | --- | --- | --- |
| **`create_agent`** | Provisioning/registering a managed remote agent | `gen_ai.provider.name`, `gen_ai.agent.name`, `gen_ai.agent.id` | Track remote agent setup (e.g., Bedrock Agents) |
| **`invoke_agent`** | Top-level or sub-agent run / lifecycle turn | `gen_ai.agent.name`, `gen_ai.agent.id`, `gen_ai.conversation.id` | Parent span wrapping the full planning + tool loop |
| **`chat` / `generate_content`** | Individual LLM inference request | `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.response.finish_reasons` | Isolate TTFT, token burn, truncation, and provider errors |
| **`execute_tool`** | Single native or MCP tool invocation | `gen_ai.tool.name`, `gen_ai.tool.call.id`, `gen_ai.tool.type` (`function` / `extension`) | Pinpoint slow tools, invalid schemas, authz denials, and retry loops |

### 2. Two Global Discriminator Attributes

- **`gen_ai.provider.name`**: identifies backend flavor (`openai`, `anthropic`, `aws.bedrock`, `gcp.vertex`, `ollama`) so downstream cost tables and provider-specific extensions resolve cleanly.
- **`gen_ai.conversation.id`**: links multi-turn user threads across separate HTTP calls into one timeline—kept strictly as a **Span Attribute**, never a metric label.

### 3. Tracing Across MCP Client / Server Boundaries

When an agent calls isolated tools over [[mcp/00-index|MCP 2026]]:
- **Streamable HTTP**: inject standard W3C `traceparent` (and bounded `tracestate`) into HTTP headers on `tools/call`.
- **Non-HTTP / stdio / async JSON-RPC**: propagate `traceparent` inside the MCP request's `_meta` field.
- **MCP Server**: extract the incoming context as parent before opening the server-side tool span, inheriting `gen_ai.tool.name` and `gen_ai.tool.call.id`.
- **Security invariant**: `traceparent` (`00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`) carries **correlation only—never authentication or authorization**. Always enforce independent OAuth/mTLS scopes on the MCP server and cap `tracestate` size.

## Concrete Code 1: Python 3.12+ OTel GenAI + MCP Instrumentation (Privacy by Default)

```python
from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Iterator

from opentelemetry import trace
from opentelemetry.trace import SpanKind, Status, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

tracer = trace.get_tracer("aae.agent.runtime", "3.0.0")
propagator = TraceContextTextMapPropagator()

# Privacy by default: raw prompt/completion capture stays OFF unless explicitly opted in
CAPTURE_CONTENT = os.environ.get("OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT", "false").lower() == "true"


@contextmanager
def trace_invoke_agent(agent_name: str, conversation_id: str, release_id: str) -> Iterator[trace.Span]:
    with tracer.start_as_current_span(
        f"invoke_agent {agent_name}",
        kind=SpanKind.INTERNAL,
        attributes={
            "gen_ai.operation.name": "invoke_agent",
            "gen_ai.agent.name": agent_name,
            "gen_ai.conversation.id": conversation_id,
            "deployment.release_id": release_id,
        },
    ) as span:
        yield span


def record_llm_chat_span(
    provider: str,
    request_model: str,
    response_model: str,
    input_tokens: int,
    output_tokens: int,
    prompt_redacted: str | None = None,
) -> None:
    with tracer.start_as_current_span(
        f"chat {request_model}",
        kind=SpanKind.CLIENT,
        attributes={
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": provider,
            "gen_ai.request.model": request_model,
            "gen_ai.response.model": response_model,
            "gen_ai.usage.input_tokens": input_tokens,
            "gen_ai.usage.output_tokens": output_tokens,
        },
    ) as span:
        # Opt-in only: attach pre-redacted content strictly inside isolated diagnostic environments
        if CAPTURE_CONTENT and prompt_redacted is not None:
            span.add_event("gen_ai.content.prompt", {"gen_ai.prompt.redacted": prompt_redacted})


def call_mcp_tool_with_trace(tool_name: str, tool_call_id: str, args_keys: list[str]) -> dict[str, str]:
    """Emit an execute_tool span and inject W3C traceparent headers for the downstream MCP server."""
    headers: dict[str, str] = {}
    with tracer.start_as_current_span(
        f"execute_tool {tool_name}",
        kind=SpanKind.CLIENT,
        attributes={
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.name": tool_name,
            "gen_ai.tool.call.id": tool_call_id,
            "gen_ai.tool.type": "mcp",
            # Log only sorted argument key names by default, not potentially sensitive values
            "aae.tool.arg_keys": ",".join(sorted(args_keys)),
        },
    ) as span:
        try:
            propagator.inject(carrier=headers)
            return headers  # MCP server restores parent context with propagator.extract(headers)
        except Exception as exc:
            span.set_status(Status(StatusCode.ERROR, str(exc)))
            span.record_exception(exc)
            raise
```

## Concrete Code 2: OTel Collector Pipeline with Pre-Export PII Redaction & Tail Sampling

Processor ordering matters: place `memory_limiter` first, `redaction` **before** `batch` and `exporters` so raw PII never exits your trust boundary, and enable `service.telemetry.metrics` to monitor the collector itself:

```yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: "0.0.0.0:4317"

processors:
  memory_limiter:
    check_interval: 1s
    limit_mib: 1024
    spike_limit_mib: 256

  # Scrub bearer tokens and common PII patterns BEFORE batching/exporting
  redaction:
    allow_all_keys: true
    blocked_values:
      - "(?i)bearer\\s+[a-z0-9._-]+"
      - "\\b\\d{3}-\\d{2}-\\d{4}\\b"
      - "\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b"
    summary: info

  # Keep 100% of errors, slow runs (>3s), and safety flags; sample 5% of healthy traffic
  tail_sampling:
    decision_wait: 10s
    policies:
      - name: keep-errors
        type: status_code
        status_code: { status_codes: [ERROR] }
      - name: keep-slow-agents
        type: latency
        latency: { threshold_ms: 3000 }
      - name: keep-security-flags
        type: string_attribute
        string_attribute: { key: "aae.safety.flagged", values: ["true"] }
      - name: sample-healthy-baseline
        type: probabilistic
        probabilistic: { sampling_percentage: 5 }

  batch:
    send_batch_size: 1024
    timeout: 5s

exporters:
  otlp:
    endpoint: "telemetry-backend.internal:4317"
    tls:
      insecure: false

service:
  telemetry:
    metrics:
      level: detailed
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, redaction, tail_sampling, batch]
      exporters: [otlp]
```

## Sampling Tradeoffs & Collector Self-Telemetry

| Strategy | Decision Point | Strengths | Cost & Operational Caveats |
| --- | --- | --- | --- |
| **Head Sampling** | Request entry at gateway | Stateless, tiny RAM footprint, predictable bill | Cannot see future errors, retries, or slow spans—easily misses rare incidents |
| **Tail Sampling** | Collector gateway after spans arrive | Retains 100% of errors, slow tails, and safety flags | Requires trace-aware load balancing so all spans of a trace hit the same collector + RAM sizing |

Monitor Collector `accepted`, `refused`, `sent`, `failed`, queue depth, and **both ages**: `collector_export_age_seconds` (is the pipeline alive?) and `event_data_age_seconds` (is live agent business traffic still arriving?).

## Self-Check

1. **If you already emit a `chat` span for every LLM API call, why does omitting a parent `invoke_agent` span and `gen_ai.conversation.id` still cripple production debugging?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Without `invoke_agent`, 4 `chat` spans and 3 `execute_tool` spans from one multi-turn task flatten into 7 unrelated root spans—you cannot measure true end-to-end task latency, total token cost per task, or tool-call causality. Without `gen_ai.conversation.id`, you cannot stitch consecutive turns of a persistent user session to debug context rot or memory corruption.
   </details>

2. **Why must the Collector's `redaction` processor run *before* `batch` and `exporter`, and why doesn't applying a plain SHA-256 hash to a prompt equal legal anonymization?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① Placing `redaction` before export guarantees secrets and PII are stripped before leaving your trust boundary into shared observability storage or third-party SaaS. ② Unsalted SHA-256 over low-entropy fields (phone numbers, email addresses, short template strings) is trivially reversed via dictionary/rainbow attacks; true privacy engineering combines deletion/masking, keyed HMAC where linkage is needed, RBAC, and strict TTL expiry.
   </details>

3. **In an MCP-backed agent, `invoke_agent` and `execute_tool` spans render cleanly, but the remote MCP inventory service always appears as an unlinked root trace. What are the three most likely causes?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① The MCP client failed to inject W3C `traceparent` into outbound HTTP headers (or JSON-RPC `_meta`); ② the MCP server failed to call `propagator.extract(...)` to attach the incoming parent context before opening its span; or ③ an intermediate API proxy stripped `traceparent` headers or the orchestrator lost OTel context across an async thread/queue boundary.
   </details>

## Summary & Next Step

You now have standardized OTel GenAI tracing, MCP correlation, and PII-safe Collector pipelines. Next, we decide **which user-visible signals belong in SLIs, SLOs, and multi-window error budgets**. Continue to [[observability-and-monitoring/foundations/03-slis-slos-and-error-budgets|SLIs, SLOs, and Error Budgets]].

## Verified References

- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai) (verified 2026-12-04)
- [OpenTelemetry Collector Architecture & Internal Telemetry](https://opentelemetry.io/docs/collector/architecture/) (verified 2026-12-04)
- [OpenTelemetry Sampling](https://opentelemetry.io/docs/concepts/sampling/) (verified 2026-12-04)
- [OpenTelemetry Handling Sensitive Data](https://opentelemetry.io/docs/security/handling-sensitive-data/) (verified 2026-12-04)
- [OpenTelemetry Versioning and Stability](https://opentelemetry.io/docs/specs/otel/versioning-and-stability/) (verified 2026-12-04)
- [W3C Trace Context Recommendation](https://www.w3.org/TR/trace-context/) (verified 2026-12-04)
