---
title: "Usage, Observability, and Provider Adapters"
tags:
  - llm-api
  - observability
  - adapter
  - prompt-caching
  - opentelemetry
aliases:
  - LLM API Observability
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - OpenTelemetry GenAI Semantic Conventions
  - OpenAI Responses API usage and Prompt Caching documentation
  - Anthropic Messages API usage, Prompt Caching, and data-retention documentation
  - Gemini Interactions v1 usage schema, Context Caching, and retention documentation
  - Ollama and vLLM OpenAI-compatible server telemetry documentation
lang: en
translation_key: LLM API集成/06-用量、可观测性与供应商适配.md
translation_source_hash: 54efc185077675b9aa73ca9e5346b36857041d998c869dc5f3262a7f1c963f0d
translation_route: zh-CN/LLM-API集成/06-用量、可观测性与供应商适配
translation_default_route: zh-CN/LLM-API集成/06-用量、可观测性与供应商适配
---

# Usage, Observability, and Provider Adapters

> [!abstract] Core Mental Model
> - **Store raw `usage` first, then derive normalized metrics**: providers define input tokens, prompt-cache reads/writes, and reasoning tokens differently. Keep unreported fields as `None / unknown`—never coerce missing values to `0`.
> - **Prompt-cache hit rate is the #1 cost lever for 2026 agents**: 70%–90% of input tokens across multi-turn tool loops are repeated prefixes. Tracking cache hits and cache writes directly is the only way to catch accidental prefix invalidation early.
> - **Provider storage, product retention, your own logs, and durable business state are four distinct layers**: setting `store=false` does not equal zero end-to-end retention when your reverse proxy, APM, queues, and debug logs still capture raw payloads.
> - **Good adapters fail loudly rather than faking compatibility**: reject missing required capabilities with `unsupported_capability` and keep every vendor quirk trapped inside the adapter boundary.

## Problem & Intuition: Why Your Bill Doubled While QPS Stayed Flat

Two months after launching an agent in production, teams often face a shock invoice: daily QPS barely moved, yet monthly spend jumped 110% and P95 latency crept from 1.8 s to 4.2 s.

Digging into logs exposes three classic telemetry blind spots:
1. **Missing cache metrics coerced to `0`**: dashboards showed `cached_tokens = 0` for weeks. Everyone assumed "the gateway does not emit it," when in reality a deploy moved a dynamic user field ahead of the system prompt—crashing prompt-cache hit rate from 82% to 0%.
2. **Invisible `reasoning_tokens`**: upgrading a ticket classifier to a reasoning model kept visible JSON output at 40 tokens while internal thinking consumed 1,800 billed output tokens—completely missed by logs counting `len(output_text)`.
3. **Mixing incompatible provider formulas**: OpenAI's `input_tokens` **includes** `cached_tokens`, whereas Anthropic's `input_tokens` counts **only uncached input** (total input requires adding `cache_creation_input_tokens` and `cache_read_input_tokens`). Summing `input_tokens` blindly under-counted Anthropic spend by 5×.

## Architecture & Mechanism: Adapter Boundary and Prompt-Caching Attribution

```mermaid
flowchart LR
    REQ["ApplicationRequest (operation_id / required_capabilities)"] --> GATE{"Capability Matrix Check"}
    GATE -- "Missing required" --> REJ["Fail Closed: unsupported_capability"]
    GATE -- "Supported" --> ADP["Provider Adapter (OpenAI / Anthropic / Gemini / vLLM-Ollama)"]
    ADP --> WIRE["Official SDK / HTTP Call"]
    WIRE --> RAW["Persist Raw usage + Response Headers (ratelimit / request_id)"]
    RAW --> NORM["NormalizedUsage (Distinguish 0 vs None/unknown)"]
    NORM --> OTEL["OTel GenAI Span + Low-Cardinality Metrics + Allowlist Logs"]
    NORM --> FIN["Versioned Cost Estimation & Cache-Hit Alerts"]
```

### 1. Prompt-Caching Usage & Header Semantics Across Backends (Dec 2026 Baseline)

Keep this reference table pinned next to your adapter code to prevent accounting bugs:

| Backend / API Family | Raw Input / Output Fields | Prompt-Cache Fields | Headers & Accounting Traps |
| --- | --- | --- | --- |
| **OpenAI Responses** | `usage.input_tokens`, `usage.output_tokens`, `usage.output_tokens_details.reasoning_tokens` | `usage.input_tokens_details.cached_tokens` | **`input_tokens` already includes `cached_tokens`**; `output_tokens` already includes `reasoning_tokens`. Capture `x-request-id` and `x-ratelimit-*` headers |
| **Anthropic Messages** | `usage.input_tokens`, `usage.output_tokens` | `usage.cache_creation_input_tokens`, `usage.cache_read_input_tokens` | **`input_tokens` is uncached only**! Total input = `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. Capture `request-id` and `anthropic-ratelimit-*` headers |
| **Gemini Interactions v1** | `usage.total_input_tokens`, `usage.total_output_tokens`, `usage.total_tokens` (optional) | `usage.total_cached_tokens` (`cached_content_token_count` on legacy GenerateContent) | Omitted fields **do not mean zero**; parse per API family without reusing legacy field names |
| **OpenAI-Compatible Gateways (vLLM / Ollama / LiteLLM)** | Usually `prompt_tokens` / `completion_tokens` (`prompt_eval_count` / `eval_count` on native Ollama) | Modern vLLM can emit `prompt_tokens_details.cached_tokens`; many proxies/Ollama omit it | **Never coerce missing `cached_tokens` to `0`**; streaming Chat Completions gateways often require `stream_options={"include_usage": True}` to emit final usage |

### 2. Four-Layer Retention and Data-Governance Matrix

| Dimension | OpenAI Responses | Anthropic Messages | Gemini Interactions v1 | Engineering Action |
| --- | --- | --- | --- | --- |
| **Default server storage** | Responses stored by default (`store: false` opts out); Conversation objects follow separate lifecycle rules | Standard API requests are not persisted as chat history by default, with model/feature/trust-and-safety exceptions; structured schemas may cache briefly | `store=true` by default (configurable retention on paid tiers up to 55 days) | Set `store` explicitly on every request and verify org-level ZDR/DPA terms |
| **Invalid inference** | `store: false` ≠ zero end-to-end retention | ZDR ≠ exempt from legal holds or automated abuse flags | Server retention ≠ durable application ledger | Audit your own reverse proxies, APMs, queues, object stores, and crash dumps separately |

## Concrete Engineering Practice: Usage Normalization and Gateway Capability Gates

The Python 3.12+ code below normalizes heterogeneous provider usage cleanly while preserving the distinction between `0` and `None`, alongside a fail-closed capability adapter for local Ollama/vLLM endpoints:

```python
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping


@dataclass(frozen=True, slots=True)
class NormalizedUsage:
    provider: str
    adapter_version: str
    total_input_tokens: int | None
    uncached_input_tokens: int | None
    cache_read_tokens: int | None
    cache_write_tokens: int | None
    total_output_tokens: int | None
    reasoning_tokens: int | None
    raw_usage: Mapping[str, Any]

    @property
    def cache_hit_ratio(self) -> float | None:
        """Compute cache hit ratio only when both numerator and denominator were reported."""
        if self.total_input_tokens is None or self.cache_read_tokens is None:
            return None
        if self.total_input_tokens == 0:
            return 0.0
        return round(self.cache_read_tokens / self.total_input_tokens, 4)


def normalize_openai_responses_usage(raw: Mapping[str, Any], *, adapter_version: str) -> NormalizedUsage:
    total_in = raw.get("input_tokens")
    in_details = raw.get("input_tokens_details") or {}
    cached = in_details.get("cached_tokens")
    uncached = (total_in - cached) if isinstance(total_in, int) and isinstance(cached, int) else None

    total_out = raw.get("output_tokens")
    out_details = raw.get("output_tokens_details") or {}
    reasoning = out_details.get("reasoning_tokens")

    return NormalizedUsage(
        provider="openai-responses",
        adapter_version=adapter_version,
        total_input_tokens=total_in if isinstance(total_in, int) else None,
        uncached_input_tokens=uncached,
        cache_read_tokens=cached if isinstance(cached, int) else None,
        cache_write_tokens=None,  # OpenAI automatic prefix caching has no separate write-token charge
        total_output_tokens=total_out if isinstance(total_out, int) else None,
        reasoning_tokens=reasoning if isinstance(reasoning, int) else None,
        raw_usage=dict(raw),
    )


def normalize_anthropic_messages_usage(raw: Mapping[str, Any], *, adapter_version: str) -> NormalizedUsage:
    uncached = raw.get("input_tokens")
    cache_write = raw.get("cache_creation_input_tokens")
    cache_read = raw.get("cache_read_input_tokens")
    total_out = raw.get("output_tokens")

    if isinstance(uncached, int):
        total_in = uncached + (cache_write if isinstance(cache_write, int) else 0) + (
            cache_read if isinstance(cache_read, int) else 0
        )
    else:
        total_in = None

    return NormalizedUsage(
        provider="anthropic-messages",
        adapter_version=adapter_version,
        total_input_tokens=total_in,
        uncached_input_tokens=uncached if isinstance(uncached, int) else None,
        cache_read_tokens=cache_read if isinstance(cache_read, int) else None,
        cache_write_tokens=cache_write if isinstance(cache_write, int) else None,
        total_output_tokens=total_out if isinstance(total_out, int) else None,
        reasoning_tokens=None,  # Extended thinking tokens bill under output_tokens per vendor docs
        raw_usage=dict(raw),
    )


@dataclass(frozen=True, slots=True)
class OpenAICompatibleGatewayAdapter:
    """Explicit capability gate for local vLLM / Ollama OpenAI-compatible endpoints."""

    name: str
    supported_capabilities: frozenset[str]

    def assert_capabilities(self, required: frozenset[str]) -> None:
        missing = required - self.supported_capabilities
        if missing:
            raise ValueError(
                f"unsupported_capability: adapter={self.name} lacks {sorted(missing)}"
            )


# Example: local Ollama Chat Completions endpoint does not advertise native Responses state handles
ollama_local_adapter = OpenAICompatibleGatewayAdapter(
    name="ollama-local-chat",
    supported_capabilities=frozenset({"streaming", "structured_final"}),
)
```

### Allowlist Telemetry: Separating Traces, Logs, and Metrics

| Signal | What Belongs (Allowlist) | What Never Belongs |
| --- | --- | --- |
| **Traces / Spans** (pinned OTel GenAI semconv) | `operation_id`, `request_id`, requested vs. actual `model`, `adapter_version`, TTFT, total latency, attempts, `NormalizedUsage`, error category | Raw prompts, user PII, sensitive tool payloads, auth headers |
| **Structured Logs** | Discrete state transitions, failing schema field names, rate-limit header snapshots, `fallback_triggered` | Full raw request/response JSON (restrict to access-controlled audit channels with explicit retention) |
| **Prometheus / OTel Metrics** | Low-cardinality labels: `provider`, `model_profile`, `status`, `error_category`, latency percentiles (P50/P95/P99), `cache_hit_ratio` | High-cardinality IDs (`request_id`, `user_id`, `operation_id` will blow up time-series cardinality) |

> [!note] Pin Your OTel GenAI Semantic Convention Version
> OpenTelemetry's GenAI attribute registry (`gen_ai.usage.input_tokens`, `gen_ai.response.model`, etc.) still mixes `development` and `deprecated` attributes. Pin the exact convention version in your telemetry wrapper and run dashboard/alert migration tests before upgrading.

## Engineering Tradeoffs & Common Pitfalls

| Comparison Strategy | Looking Only at Mean Latency + Token List Price | Fixed-Task Scorecard Evaluation |
| --- | --- | --- |
| **Signal fidelity** | Misleading (hides retries, schema failure rates, cache misses, and reasoning-token inflation) | Captures pass rate, P95 latency, effective cost per solved task (including retries & thinking tokens), and refusal rate |
| **Migration risk** | Silent quality regression after switching models | Safe progression via offline regression suite -> shadow traffic -> small canary rollout |

**Common Pitfalls**:
- **Turning `None` into `0`**: when a gateway omits streaming `usage`, coercing `None` to `0` makes dashboards report free requests and 0% caching instead of raising a missing-telemetry alert.
- **Watching averages instead of P95/P99**: an agent turn chaining 6 sequential LLM calls turns a 1.2 s mean with a 9 s P95 into frequent 20+ second stalls for real users.
- **Putting `request_id` into metric labels**: unbounded label cardinality can crash Prometheus or explode observability bills within hours. Keep `request_id` in trace spans and structured logs only.

## Self-Check Exercises

1. **An Anthropic Messages call returns `usage: {"input_tokens": 500, "cache_creation_input_tokens": 2000, "cache_read_input_tokens": 7500, "output_tokens": 300}`. What are the total input tokens and cache-read hit ratio? What breaks if you apply OpenAI's formula?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Under Anthropic's accounting, `input_tokens` counts only uncached tokens:
   - **Total input tokens** = `500 + 2000 + 7500 = 10,000`.
   - **Cache-read hit ratio** = `7500 / 10000 = 75%` (with 20% cache creation writes and 5% uncached delta).
   Applying OpenAI's formula (treating `input_tokens = 500` as total input) produces an impossible `1500%` cache hit ratio and drastically underestimates actual input spend.
   </details>

2. **You migrate a batch extraction job from a $3/M-input standard model to a $1.50/M-input reasoning model, yet monthly spend rises. What are the three most likely causes?**
   <details><summary>Show Reference Answer & Explanation</summary>
   First, reasoning models emit hidden `reasoning_tokens` billed at much higher output-token rates. Second, if first-pass schema validity drops, application repair retries multiply total calls. Third, prompt-cache hit rates may have dropped on the new model or route, pushing previously discounted prefixes back to full price. Always compare **effective cost per successfully completed task**, not headline token list prices.
   </details>

3. **During a compliance review, someone claims: "We set `store=false` on every OpenAI Responses request, so our system has absolute Zero Data Retention." Identify two critical flaws in that claim.**
   <details><summary>Show Reference Answer & Explanation</summary>
   First, on the vendor side, `store=false` controls Response object persistence—it does not substitute for an enterprise ZDR/DPA agreement or override statutory legal holds and automated trust-and-safety abuse flags. Second, on your own infrastructure, reverse proxies, APM exception capture, dead-letter queues, SDK debug logs, object stores, and crash dumps frequently persist raw prompts and tool outputs. You need an end-to-end data-flow inventory covering every hop.
   </details>

4. **When routing to a local Ollama or vLLM OpenAI-compatible gateway, why should your adapter both set `stream_options={"include_usage": True}` and leave missing `cached_tokens` as `None` instead of `0`?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Many OpenAI-compatible streaming Chat Completions servers omit the final usage frame unless `stream_options={"include_usage": True}` is explicitly requested. Even then, gateways may not report prefix-cache tokens; keeping missing fields as `None` distinguishes "telemetry unavailable" from "0% cache hit," preventing false optimization alarms.
   </details>

## Next Step

Run and dissect the 22 offline tests in [[llm-api-integration/07-project-reliable-client-and-self-tests|Project: Reliable Client Core and Self-Tests]], then move to [[llm-api-integration/08-project-provider-contract-tests|Project: Three-Provider Contract Tests]] to turn your capability matrix into real streaming parsers and continuation builders.

## Verified References

- [OpenTelemetry: GenAI Semantic Conventions Registry](https://opentelemetry.io/docs/specs/semconv/registry/attributes/gen-ai/)
- [OpenAI: Prompt Caching](https://developers.openai.com/api/docs/guides/prompt-caching) & [Conversation state](https://developers.openai.com/api/docs/guides/conversation-state)
- [Anthropic: Messages API Reference](https://platform.claude.com/docs/en/api/messages) & [Prompt Caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [Anthropic: API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)
- [Google: Gemini Interactions API v1 reference](https://ai.google.dev/api/interactions-api-v1) & [Gemini Context Caching](https://ai.google.dev/gemini-api/docs/caching)
