---
title: "HTTP, SDKs, and the Request Lifecycle"
tags:
  - llm-api
  - http
  - sdk
  - gateways
aliases:
  - LLM Request Lifecycle
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - RFC 9110 HTTP Semantics
  - OpenAI API errors and official openai-python SDK documentation
  - Anthropic API errors and official anthropic-python SDK documentation
  - Google Gen AI SDK Client reference
  - OpenAI-Compatible Gateways (vLLM, Ollama, LiteLLM)
lang: en
translation_key: LLM API集成/02-HTTP、SDK与请求生命周期.md
translation_source_hash: 708c3cf52a0bd116d0ea1971dc058791f6bdfaf32f2f6c7e35b3b90b96373ae7
translation_route: zh-CN/LLM-API集成/02-HTTP、SDK与请求生命周期
translation_default_route: zh-CN/LLM-API集成/02-HTTP、SDK与请求生命周期
---

# HTTP, SDKs, and the Request Lifecycle

> [!abstract] Core Mental Model
> - **An official SDK is just a typed HTTP client with a connection pool**: it does not turn an LLM call into a local function call. Serialization, TLS handshakes, server inference, SSE framing, and business validation each have distinct failure modes.
> - **Allow exactly one retry owner across the entire call stack**: when SDK retries, application wrappers, reverse proxies, and job queues all retry independently, worst-case upstream traffic is the **product** of every layer's attempt count, not the sum.
> - **Keep server `request_id` and application `operation_id` strictly separate**: `request_id` changes on every HTTP attempt and is for vendor support; `operation_id` stays constant across all attempts for correlation and idempotency.
> - **"OpenAI-compatible" gateways only promise surface syntax, not identical semantics**: when targeting vLLM, Ollama, or proxy gateways, verify wire, SDK-typed, and canonical contracts separately.

## Problem & Intuition: How a "Normal" SDK Call Takes Down Production

Picture a familiar incident: your customer-support agent starts returning 504 gateway timeouts and your API spend spikes 6× in ten minutes, yet your dashboards only show "occasional 429s."

Inspecting the stack reveals three stacked defaults:
1. `openai-python` defaults to `max_retries=2` (up to **3** HTTP attempts per SDK call) with a **10-minute** default timeout—and timeouts themselves are retried.
2. Your application wraps the call in `tenacity` for 3 total attempts (**3** rounds) "just in case of network blips."
3. Your background worker queue (Celery/SQS) retries failed jobs 3 times (**4** rounds total).

During a 30-second upstream wobble, one user message explodes into `3 × 3 × 4 = 36` upstream calls. Meanwhile, streaming consumers that abort on gateway timeout never close the underlying stream context, leaving sockets open and tokens billing in the background. **Without seeing every stage a request actually traverses, cranking up timeouts or retries makes outages worse.**

## Architecture & Mechanism: Seven Stages of a Production LLM Call

A production LLM invocation passes through seven independently observable stages:

1. **Input & budget gate**: validate caller identity, context token budget, and permissions before touching the network.
2. **Adapter mapping & capability check**: translate the provider-agnostic request to target fields; fail closed immediately if a required capability (such as strict JSON Schema or vision) is unsupported.
3. **SDK serialization & transport**: encode JSON, attach auth/version/prompt-cache headers, and send HTTP POST over a reused TLS connection pool.
4. **Server auth, rate limiting & inference**: the provider verifies credentials and quotas, performs KV-cache prefix lookup, and begins autoregressive decoding.
5. **Response framing & SSE decoding**: read complete JSON or parse SSE `event:` / `data:` frames incrementally.
6. **Normalization & business validation**: map the response into a bounded internal terminal state, validate JSON Schema locally, check domain semantics, and enforce tool authorization.
7. **Redacted telemetry & cleanup**: record `operation_id`, `request_id`, usage, and cache hit rate, and deterministically close streams inside `finally`.

```mermaid
sequenceDiagram
    participant App as Application Layer
    participant Adapter as Provider Adapter
    participant SDK as Official SDK / HTTP Pool
    participant API as Provider API / Local Gateway
    App->>Adapter: Internal Request (operation_id + required_capabilities)
    Adapter->>SDK: Mapped Fields + max_retries=0 + Layered Timeouts
    SDK->>API: HTTP POST (Bearer / Version Header / Cache Key)
    API-->>SDK: Headers (request-id / ratelimit) + JSON or SSE Stream
    SDK-->>Adapter: Typed Event / Exception + request_id
    Adapter->>Adapter: Normalized Terminal + Redacted Usage & Cache Metrics
    Adapter-->>App: Bounded Outcome (completed / refused / truncated / failed)
    App->>App: Schema, Domain Semantics, Authz, and Side-Effect Gate
```

Pinpointing the stage immediately dictates the recovery strategy:
- **Stages 1–2** (local JSON serialization bugs, context overflow, unsupported capability): **never retry**—fix the caller.
- **Stages 3–4** (DNS/TLS reset, transient throttle 429, 502/503/529): **retry candidates** handled by the single retry owner under a bounded budget; 401/403 auth errors and 400 malformed requests are never retried.
- **Stage 5** (socket drop after HTTP 200, EOF without terminal event): ambiguous outcome—mark the partial failed and never concatenate a fresh generation onto stale partial text.
- **Stage 6** (model refusal, missing business fields, unauthorized action): HTTP succeeded, so blind transport retries will not help—route to business fallback or human review.

### Keep Three Test Representations Separate

Many teams mock a Python dict and assume they have proved wire protocol safety—only to break on real SSE framing in production. A streaming integration spans three distinct representations:

| Test Layer | Artifact Example | What It Proves | What It Cannot Prove |
| --- | --- | --- | --- |
| **Wire bytes** | Raw HTTP headers + SSE `event:` / `data:` byte chunks | Framing, multi-byte UTF-8 splits, proxy buffering, `ping`, disconnects | Business rules or tool authorization |
| **SDK typed objects** | Events and exceptions decoded by a pinned SDK version | Exact attribute names, exception hierarchy, helper behavior for that SDK | Future server-side schema additions or drift |
| **Application canonical** | Internal events like `response.started` / `response.finished` | Application state machine, budgets, truncation, and error taxonomy | Any specific vendor's wire protocol |

Structure your adapter test pyramid accordingly: **fast offline canonical/projection unit tests + pinned-SDK recorded integration tests + a gated, low-cost live smoke test**.

## Concrete Engineering Practice: Layered Timeouts, Single Retry Ownership, and Stream Cleanup

### Before vs. After: Eliminating Hidden Retries and Stream Leaks

**Before (Anti-pattern: hidden SDK retries + unclosed stream on early exit):**

```python
from openai import OpenAI

# Risky: openai-python defaults to max_retries=2 and timeout=600s
client = OpenAI()

def stream_answer_naive(prompt: str, max_chunks: int = 5) -> str:
    stream = client.responses.create(model="gpt-5.4-mini", input=prompt, stream=True)
    chunks: list[str] = []
    for event in stream:
        if event.type == "response.output_text.delta":
            chunks.append(event.delta)
            if len(chunks) >= max_chunks:
                # Bug: breaking early without closing the stream leaks the socket/pool slot
                break
    return "".join(chunks)
```

**After (Production pattern: explicit retry ownership, 4-part timeouts, and deterministic stream closure):**

```python
from __future__ import annotations

import asyncio
import time
import httpx
from openai import APIConnectionError, APIStatusError, AsyncOpenAI


def build_controlled_client(api_key: str, base_url: str | None = None) -> AsyncOpenAI:
    """Disable hidden SDK retries and set explicit connect/read/write/pool timeouts."""
    return AsyncOpenAI(
        api_key=api_key,
        base_url=base_url,
        max_retries=0,  # Disable implicit SDK retries; application layer owns the budget
        timeout=httpx.Timeout(
            connect=5.0,   # Max wait for TCP/TLS handshake
            read=25.0,     # Max idle gap between consecutive SSE chunks
            write=10.0,    # Max wait to flush large prompt bodies
            pool=5.0,      # Max wait to acquire an idle socket from the pool
        ),
    )


async def stream_with_deadline(
    client: AsyncOpenAI,
    *,
    model: str,
    prompt: str,
    operation_id: str,
    business_deadline_s: float = 30.0,
) -> tuple[str, str | None]:
    """Bound end-to-end latency with a monotonic deadline and close streams on any exit."""
    deadline = time.monotonic() + business_deadline_s
    parts: list[str] = []
    completed = False
    server_request_id: str | None = None

    try:
        remaining = max(0.1, deadline - time.monotonic())
        async with asyncio.timeout(remaining):
            async with client.responses.stream(
                model=model,
                input=prompt,
                extra_headers={"X-Operation-Id": operation_id},
            ) as stream:
                async for event in stream:
                    if event.type == "response.output_text.delta":
                        parts.append(event.delta)
                    elif event.type == "response.completed":
                        completed = True
                        final_resp = await stream.get_final_response()
                        server_request_id = getattr(final_resp, "_request_id", None)
                    elif event.type in {"response.failed", "error"}:
                        raise RuntimeError(f"In-stream error for op={operation_id}: {event.type}")
    except TimeoutError as exc:
        raise TimeoutError(f"Business deadline exceeded for op={operation_id}") from exc
    except APIStatusError as exc:
        # Preserve structured HTTP status and vendor request_id; never regex error prose
        raise RuntimeError(
            f"Provider HTTP {exc.status_code} (request_id={exc.request_id}, op={operation_id})"
        ) from exc
    except APIConnectionError as exc:
        raise RuntimeError(f"Transport failure for op={operation_id}") from exc

    if not completed:
        raise RuntimeError(f"Stream ended before terminal completion (op={operation_id})")
    return "".join(parts), server_request_id
```

### Response Metadata and the Dual-ID Rule

Capture structured response metadata on both successes and failures:
- **`operation_id`** (application-generated): identifies one business intent and stays **constant across every retry attempt**, anchoring tracing and local deduplication.
- **`request_id`** (provider-generated, e.g., `openai-python`'s `_request_id` or `APIStatusError.request_id`, Anthropic's `request-id` header): changes on every HTTP attempt and exists for vendor support debugging—**never use it as a business idempotency key**.
- **Structured status & raw types**: store HTTP status, structured `error.code/type`, finish/stop reason, and raw `usage` rather than parsing human-readable error strings that change without notice.

## Engineering Tradeoffs & Common Pitfalls

| Integration Approach | Core Strengths | Key Costs & Risks | Best Fit |
| --- | --- | --- | --- |
| **Official Python SDK** (`openai` / `anthropic` / `google-genai`) | Full typing, maintained auth/streaming/pooling, fastest feature support | Must pin versions and override default retries & long default timeouts | Most direct cloud-provider production workloads |
| **Raw HTTP (`httpx`)** | Zero SDK magic; total control over wire bytes and proxy headers | You own SSE framing, version headers, error parsing, and upgrade drift | Protocol learning, ultra-thin edge runtimes, or unexposed beta endpoints |
| **OpenAI-Compatible Gateway** (vLLM / Ollama / LiteLLM / internal proxy) | Centralized routing, quotas, spend governance, easy local model swap | Many gateways target legacy Chat Completions and diverge on Responses API, strict schemas, reasoning items, or cache usage | Multi-team governance, local dev, or self-hosted inference engines |

**Common Pitfalls**:
- **Equating `/v1/chat/completions` compatibility with Responses API parity**: as of late 2026, many open-source gateways and local servers still differ significantly from OpenAI's native `/v1/responses` semantics (`previous_response_id`, hosted tools, strict schema normalization). Maintain an explicit capability matrix per gateway target.
- **Confusing socket `read` timeout with total call deadline**: during streaming, `httpx`'s `read` timeout measures only the **idle gap between chunks**. A stream dripping one token every two seconds satisfies `read=15s` for ten straight minutes—always enforce an outer `asyncio.timeout` business deadline.
- **Relying on interpreter shutdown to close sockets**: long-lived servers and cancelled async tasks do not trigger process exit; omitting `async with` or `try/finally: await client.close()` steadily leaks descriptors under load.

## Self-Check Exercises

1. **Map each failure to its lifecycle stage and decide whether automatic transport retry is safe: `missing API key`, `TCP connect timeout`, `HTTP 429 rate-limit exceeded`, `HTTP 200 with missing JSON field`, `model refusal`, and `unauthorized DB write tool call`.**
   <details><summary>Show Reference Answer & Explanation</summary>
   - `missing API key`: Stage 1/2 (startup or adapter gate) -> **do not retry**; fix runtime configuration.
   - `TCP connect timeout`: Stage 3 (transport) -> **retry candidate** within backoff and business deadline budgets.
   - `HTTP 429 rate-limit exceeded`: Stage 4 (server throttle) -> **retry candidate** only after structured error fields confirm transient throttling (not quota exhaustion), honoring `Retry-After`.
   - `HTTP 200 with missing JSON field`: Stage 6 (local schema check) -> **do not blindly transport-retry**; check schema support or run a bounded repair turn with validation feedback.
   - `model refusal`: Stage 6 (terminal classification) -> **do not retry**; treat as policy refusal and trigger UX fallback or review.
   - `unauthorized DB write tool call`: Stage 6 (authorization gate) -> **do not retry**; block immediately and emit a security audit record.
   </details>

2. **An application allows 3 total attempts, the SDK keeps `max_retries=2`, and a background queue retries failed jobs 3 times (4 total deliveries). During a sustained 503 outage, what is the worst-case upstream HTTP request count for one job, and how do you fix it?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Worst-case upstream calls multiply across layers: `4 (queue deliveries) × 3 (app attempts) × 3 (SDK initial + 2 retries) = 36 HTTP requests`. Fix it by designating **one retry owner**: set `max_retries=0` on the SDK, let the application adapter own short interactive retries (with a monotonic deadline) OR let the durable queue own multi-minute retries for background jobs without stacking inner retries.
   </details>

3. **Why does `httpx.Timeout(read=15.0)` fail to prevent a streaming LLM request from stalling an HTTP endpoint for three minutes?**
   <details><summary>Show Reference Answer & Explanation</summary>
   In streaming HTTP responses, `read` timeout resets every time any byte arrives—including slow single-token deltas or SSE `ping` keep-alives. A trickle of one token per second stays below `read=15.0` indefinitely. You must pair socket timeouts with an outer end-to-end `asyncio.timeout(business_deadline_s)` and close the stream context when it fires.
   </details>

4. **Why is a provider's `request_id` unsuitable as a business idempotency key?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Providers generate a new `request_id` for each individual HTTP attempt. If attempt 1 times out after reaching the server and attempt 2 retries, the two attempts carry completely different `request_id` values. Your application must generate a stable `operation_id` (plus domain-level idempotency keys for write tools) that spans all attempts of the same business intent.
   </details>

## Next Step

Continue to [[llm-api-integration/03-messages-configuration-and-version-awareness|Messages, Configuration, and Version Awareness]] to build provider-agnostic contracts, master stateful vs. stateless continuations, and structure prompts for high prompt-cache hit rates.

## Verified References

- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110)
- [OpenAI: API errors](https://developers.openai.com/api/docs/guides/error-codes) & [openai-python Retries and timeouts](https://github.com/openai/openai-python)
- [Anthropic: API errors](https://platform.claude.com/docs/en/api/errors) & [Anthropic Python SDK](https://github.com/anthropics/anthropic-sdk-python)
- [Google Gen AI SDK: Client reference](https://googleapis.github.io/python-genai/genai.html)
- [HTTPX: Timeouts](https://www.python-httpx.org/advanced/timeouts/)
