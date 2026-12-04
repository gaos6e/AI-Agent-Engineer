---
title: "Structured Output and Streaming Responses"
tags:
  - llm-api
  - streaming
  - structured-output
  - sse
aliases:
  - LLM Streaming Responses
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - OpenAI Structured Outputs and streaming Responses documentation
  - Anthropic Structured outputs, Streaming Messages, and API errors documentation
  - Gemini Interactions v1 reference, structured output, and streaming documentation
  - vLLM / SGLang structured decoding documentation
  - WHATWG Server-Sent Events standard
lang: en
translation_key: LLM API集成/04-结构化输出与流式响应.md
translation_source_hash: 487295f442a9ca40f96ef99e69fcb8671538222b168b2bd9f4cbf9cbb489e150
translation_route: zh-CN/LLM-API集成/04-结构化输出与流式响应
translation_default_route: zh-CN/LLM-API集成/04-结构化输出与流式响应
---

# Structured Output and Streaming Responses

> [!abstract] Core Mental Model
> - **"Valid JSON" is only gate two of five**: parseable syntax -> schema compliance -> completed (non-refused, non-truncated) terminal -> domain semantics -> authorization. Skipping any gate leaks bugs straight into production.
> - **HTTP 200 and a first token never prove completion**: an SSE stream can return `200 OK`, emit fifty tokens, and then hit an in-stream `error`, `max_tokens` truncation, or silent disconnect. Never persist answers or execute tools before a valid provider terminal passes local validation.
> - **Stream assembly must be resource-bounded**: enforce hard caps on event count, cumulative text/argument length, and JSON depth; otherwise a runaway stream or pathological chunk pattern will OOM your worker.
> - **Never stitch a retry onto an aborted partial**: re-sending the request starts a fresh sample; concatenating half of attempt 1 with attempt 2 corrupts prose and JSON alike.

## Problem & Intuition: Why "Streaming + JSON" Is a Magnet for Production Bugs

Almost every team shipping a streaming agent UI runs into these two incidents:

1. **Half-streamed tool arguments blow up downstream services**: to cut perceived latency, a team turns on `stream=True` with fine-grained tool streaming. Their consumer tries calling `json.loads()` mid-stream—or executes whatever partial buffer was collected when an upstream overload kills the socket before `response.completed`—writing incomplete records into production.
2. **Structured outputs crash on refusals and truncation**: a team turns on Structured Outputs assuming "the model always returns my Pydantic type." On week one, a policy-triggering prompt yields a `refusal` block instead of JSON, and an unusually long ticket hits `max_output_tokens`, crashing the parser with an unhandled `JSONDecodeError`.

## Architecture & Mechanism: Bounded SSE State Machine and Five-Gate Validation

Treat stream consumption and structured parsing as a **strict finite state machine**, never an unbounded string-append loop:

```mermaid
stateDiagram-v2
    [*] --> INIT
    INIT --> STARTED : "start/created event received"
    STARTED --> STREAMING : "first delta (count & size checked)"
    STREAMING --> STREAMING : "accumulate deltas (enforce caps)"
    STREAMING --> COMPLETED : "valid terminal + schema & semantic pass"
    STREAMING --> REFUSED : "policy/safety refusal (distinct state)"
    STREAMING --> TRUNCATED : "max_tokens hit (never treat as complete)"
    STREAMING --> LIMIT_EXCEEDED : "event/char/depth cap hit (close stream)"
    STREAMING --> FAILED : "in-stream error / EOF / unknown breaking event"
    STARTED --> FAILED : "error or EOF before deltas"
    COMPLETED --> [*]
    REFUSED --> [*]
    TRUNCATED --> [*]
    LIMIT_EXCEEDED --> [*]
    FAILED --> [*]
```

### 1. The Five-Gate Structured Output Pipeline

1. **Pre-flight schema verification**: stick to the JSON Schema subset supported by your target provider and validate the schema locally before sending.
2. **Terminal-status gate**: inspect `completed` vs. `refused` vs. `truncated` vs. `error` first; refusals and truncations do not promise schema compliance.
3. **Strict JSON decoding**: reject `NaN`/`Infinity`, duplicate object keys, excessive depth, and oversized payloads.
4. **Local schema re-validation**: even with provider constrained decoding enabled, re-validate locally with Pydantic or JSON Schema (guarding against SDK schema rewrites or gateway downgrades).
5. **Domain semantics & authorization**: a schema-valid payload can still cite a non-existent order, exceed a refund limit, or target another tenant's data.

### 2. Final Structured Answer vs. Tool Arguments Across Providers

Never conflate final structured output with tool-call parameter schemas—every API exposes them as separate contracts:

| API Family / Engine | Final Structured Answer | Tool Argument Schema | Key Divergence & Pitfalls |
| --- | --- | --- | --- |
| **OpenAI Responses** | `text.format` (SDK helper `responses.parse(text_format=...)`) | Function tool `parameters` + `strict` | Omitting `strict` on Responses triggers best-effort server normalization with silent fallback to non-strict; always set `strict: true`, `additionalProperties: false`, and list every property in `required` |
| **Anthropic Messages** | Native `output_config.format` (SDK `messages.parse` is a convenience wrapper) | `input_schema` + optional `strict: true` | SDK helpers may transform your schema; log both the caller schema and the wire schema actually transmitted |
| **Gemini Interactions v1** | `response_format` (for JSON: `type: "text"`, `mime_type: "application/json"`, `schema`) | Function `parameters` | No OpenAI-style `strict` boolean flag; keep Interactions parameter names distinct from legacy GenerateContent |
| **Self-Hosted Engines (vLLM / SGLang)** | OpenAI-compatible `response_format: {"type": "json_schema", ...}` or engine-specific decoding knobs | Depends on model chat template and grammar backend (e.g., XGrammar / Outlines) | First-time grammar compilation adds cold-start latency; parallel tool-call parsing reliability varies heavily by model template |

## Concrete Engineering Practice: Bounded SSE Assembler and Strict JSON Parser

The Python 3.12+ implementation below drops cleanly into an adapter layer, defending against infinite streams, duplicate JSON keys, non-finite numbers, missing terminals, and premature partial execution:

```python
from __future__ import annotations

from dataclasses import dataclass, field
import json
from typing import Any, Iterable, Literal


TerminalStatus = Literal["completed", "refused", "truncated"]


class StreamProtocolError(RuntimeError):
    """Stream failure carrying request_id and bounded partial stats for auditability."""

    def __init__(self, message: str, *, request_id: str | None, partial_chars: int) -> None:
        super().__init__(message)
        self.request_id = request_id
        self.partial_chars = partial_chars


class StreamLimitExceeded(StreamProtocolError):
    """Non-retryable failure triggered when event or buffer bounds are exceeded."""


def strict_json_loads(raw: str, *, max_bytes: int = 256_000) -> dict[str, Any]:
    """Strictly parse a JSON object: bound byte size, reject duplicate keys and NaN/Infinity."""
    if len(raw.encode("utf-8")) > max_bytes:
        raise ValueError(f"JSON payload exceeds {max_bytes} bytes")

    def no_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        obj: dict[str, Any] = {}
        for k, v in pairs:
            if k in obj:
                raise ValueError(f"Duplicate JSON key detected: {k!r}")
            obj[k] = v
        return obj

    def reject_non_finite(token: str) -> Any:
        raise ValueError(f"Non-finite JSON constant not allowed: {token!r}")

    parsed = json.loads(
        raw,
        object_pairs_hook=no_duplicate_keys,
        parse_constant=reject_non_finite,
    )
    if not isinstance(parsed, dict):
        raise ValueError("Expected top-level JSON object")
    return parsed


@dataclass
class BoundedStreamAssembler:
    max_events: int = 4096
    max_text_chars: int = 100_000
    request_id: str | None = None
    event_count: int = 0
    _parts: list[str] = field(default_factory=list)
    _total_chars: int = 0
    _started: bool = False
    _terminal: TerminalStatus | None = None

    def consume(self, events: Iterable[dict[str, Any]]) -> tuple[TerminalStatus, str]:
        for ev in events:
            self.event_count += 1
            if self.event_count > self.max_events:
                raise StreamLimitExceeded(
                    f"Exceeded max_events={self.max_events}",
                    request_id=self.request_id,
                    partial_chars=self._total_chars,
                )

            ev_type = ev.get("type")
            if self._terminal is not None:
                raise StreamProtocolError(
                    f"Unexpected event after terminal state: {ev_type!r}",
                    request_id=self.request_id,
                    partial_chars=self._total_chars,
                )

            if ev_type == "response.started":
                if self._started:
                    raise StreamProtocolError(
                        "Duplicate response.started event",
                        request_id=self.request_id,
                        partial_chars=self._total_chars,
                    )
                self._started = True
                self.request_id = ev.get("request_id")
            elif ev_type == "response.text.delta":
                if not self._started:
                    raise StreamProtocolError(
                        "Delta arrived before response.started",
                        request_id=self.request_id,
                        partial_chars=self._total_chars,
                    )
                delta = ev.get("delta")
                if not isinstance(delta, str):
                    raise StreamProtocolError(
                        "Non-string delta",
                        request_id=self.request_id,
                        partial_chars=self._total_chars,
                    )
                # Pre-append cumulative check catches both one giant delta and many tiny deltas
                if self._total_chars + len(delta) > self.max_text_chars:
                    raise StreamLimitExceeded(
                        f"Exceeded max_text_chars={self.max_text_chars}",
                        request_id=self.request_id,
                        partial_chars=self._total_chars,
                    )
                self._parts.append(delta)
                self._total_chars += len(delta)
            elif ev_type == "response.finished":
                status = ev.get("status")
                if status not in ("completed", "refused", "truncated"):
                    raise StreamProtocolError(
                        f"Unknown terminal status: {status!r}",
                        request_id=self.request_id,
                        partial_chars=self._total_chars,
                    )
                self._terminal = status
            elif ev_type == "response.failed":
                raise StreamProtocolError(
                    f"In-stream error: {ev.get('error_code', 'unknown')}",
                    request_id=self.request_id,
                    partial_chars=self._total_chars,
                )
            else:
                raise StreamProtocolError(
                    f"Unknown canonical event type: {ev_type!r}",
                    request_id=self.request_id,
                    partial_chars=self._total_chars,
                )

        if self._terminal is None:
            raise StreamProtocolError(
                "Stream reached EOF without a terminal event",
                request_id=self.request_id,
                partial_chars=self._total_chars,
            )
        return self._terminal, "".join(self._parts)
```

Notice that `response.started`, `response.text.delta`, `response.finished`, and `response.failed` are **application-level canonical events**, not vendor wire names. In Lesson 08's three-provider contract project, we build separate protocol parsers for OpenAI Responses, Anthropic Messages, and Gemini Interactions v1 that release executable calls only after each provider's authoritative terminal arrives.

## Engineering Tradeoffs & Common Pitfalls

| Dimension | Prompted JSON / Legacy JSON Mode | Native Strict Structured Outputs / Constrained Decoding | Buffered Moderation vs. Real-Time UI Streaming |
| --- | --- | --- | --- |
| **Syntax guarantee** | Only "valid-ish JSON"; keys and types drift frequently | Token-mask decoding enforces schema grammar | Streaming minimizes TTFT; buffering simplifies policy moderation and retraction |
| **Latency & cold start** | Minimal extra overhead | First-time grammar compilation adds cold-start latency | High-risk outputs (finance, health, writes) favor server-side buffering |
| **Semantic & authz guarantee** | None | **Still none** (does not prevent hallucinations, refusals, or unauthorized IDs) | Streaming UIs must visibly mark "Generating..." vs. "Interrupted" states |

**Common Pitfalls**:
- **Faking success in streaming UIs**: when a connection drops at 60% completion, leaving half a paragraph on screen without an error banner misleads users into thinking the answer is complete. Show an explicit interrupted state and a retry button.
- **Confusing "one tool block stopped" with "the turn completed"**: even after `content_block_stop` or `function_call_arguments.done` arrives, the turn is not final until `message_stop` (`stop_reason=tool_use`) or `response.completed` arrives. A later `max_tokens` truncation or in-stream error invalidates the entire turn.
- **Silently ignoring unknown events with `pass`**: providers introduce benign telemetry events (like Anthropic `ping`) as well as semantics-changing blocks (like `fallback` blocks or new hosted steps). Allowlist explicitly understood telemetry events and fail closed on unknown state-bearing types.

## Self-Check Exercises

1. **A streaming request receives HTTP `200 OK`, prints 50 characters, and then encounters an in-stream `error` event or early EOF. Why does checking only the HTTP status code cause severe production bugs?**
   <details><summary>Show Reference Answer & Explanation</summary>
   HTTP response headers (including `200 OK`) are flushed on the wire before the first SSE event is emitted. Once streaming begins, the server cannot retroactively change the HTTP status code if inference fails, hits overload, or trips a safety block—it can only emit an in-stream error event or close the socket. Checking only `status_code == 200` mistakes aborted partials or corrupted JSON for valid completions.
   </details>

2. **Suppose OpenAI Strict Structured Outputs (`strict: true`) is enabled and the response passes Pydantic validation. Name three failure modes that can still occur, proving why local domain validation remains mandatory.**
   <details><summary>Show Reference Answer & Explanation</summary>
   First, **hallucinated values**: an `order_id` can match the string regex while referencing an order that does not exist, or a refund `amount` can be arithmetically wrong. Second, **cross-tenant unauthorized access**: the extracted `order_id` may exist in the database but belong to another customer. Third, **refusals and truncation**: policy refusals (`refusal` blocks) and `max_output_tokens` truncations do not guarantee adherence to your target schema—always gate on terminal status before running business and authorization checks.
   </details>

3. **Why must a bounded stream state machine enforce both `max_events` and cumulative `max_text_chars` instead of just one cap?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Capping only `max_text_chars` leaves the consumer vulnerable to a stream emitting millions of empty deltas (`""`) or heartbeat pings that pin CPU while keeping character count at zero. Capping only `max_events` allows a single 500 MB delta to exhaust memory on event #2. Checking both—and verifying `_total_chars + len(delta) <= max_text_chars` before every append—closes both amplification vectors simultaneously.
   </details>

4. **During parallel tool streaming, what goes wrong if the host immediately executes `function_call #1` as soon as its argument block finishes, before `function_call #2` hits `max_tokens` truncation at the end of the stream?**
   <details><summary>Show Reference Answer & Explanation</summary>
   It creates **partial-commit inconsistency**: tool #1's external side effect (such as charging a card or reserving inventory) has already fired, yet the turn never reached a valid terminal state, so you cannot submit a valid continuation covering both calls. Retrying the turn may trigger tool #1 a second time. Always buffer provisional calls until the provider's turn-level terminal arrives, then commit the batch into your host execution ledger.
   </details>

## Next Step

Continue to [[llm-api-integration/05-timeouts-errors-rate-limiting-and-retries|Timeouts, Errors, Rate Limiting, and Retries]] to build a crisp error classification tree, RFC 9110 `Retry-After` parsing, jittered backoff, and side-effect idempotency boundaries.

## Verified References

- [OpenAI: Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) & [Streaming API responses](https://developers.openai.com/api/docs/guides/streaming-responses)
- [Anthropic: Structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) & [Streaming Messages](https://platform.claude.com/docs/en/build-with-claude/streaming)
- [Google: Gemini Structured output](https://ai.google.dev/gemini-api/docs/structured-output) & [Interactions streaming](https://ai.google.dev/gemini-api/docs/streaming)
- [WHATWG: Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html)
