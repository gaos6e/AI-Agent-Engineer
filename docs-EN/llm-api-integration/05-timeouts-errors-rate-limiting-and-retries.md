---
title: "Timeouts, Errors, Rate Limiting, and Retries"
tags:
  - llm-api
  - retries
  - rate-limits
  - reliability
aliases:
  - LLM API Error Handling
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - RFC 9110 HTTP Semantics (Idempotency and Retry-After)
  - OpenAI API errors, Rate limits, and openai-python SDK retry behavior
  - Anthropic API errors and Rate limits documentation
  - Google Gemini API troubleshooting and Rate limits documentation
lang: en
translation_key: LLM API集成/05-超时、错误、限流与重试.md
translation_source_hash: 210dff0220023c58a5666ea0fd1be3e7c85fccbe9b6240c4a58e1fafbe32367a
translation_route: zh-CN/LLM-API集成/05-超时、错误、限流与重试
translation_default_route: zh-CN/LLM-API集成/05-超时、错误、限流与重试
---

# Timeouts, Errors, Rate Limiting, and Retries

> [!abstract] Core Mental Model
> - **Classify by structured error type before deciding to retry**: two HTTP `429` responses can mean opposite things—a transient RPM/TPM throttle (retry with backoff) versus exhausted billing quota (permanent config failure). Never regex-match prose error messages.
> - **Backoff needs three guards working together**: bounded `max_attempts`, a monotonic `retry_deadline`, and jittered backoff respecting `Retry-After`. Missing jitter causes thundering herds; missing a deadline stalls interactive UX indefinitely.
> - **Proactive rate shaping beats reactive 429 retries**: retry traffic itself often counts against quotas. Smoothing concurrency with a token bucket or gateway queue prevents far more failures than retrying after hitting the wall.
> - **Transport retries ≠ business idempotency**: a timed-out call may have already completed server-side. Keep generation decoupled from external writes, and commit side effects under domain idempotency keys.

## Problem & Intuition: How "Sleep 2 Seconds and Retry" Turns a Blip into an Outage

Picture your agent service handling 200 QPS at 10:00 AM when the upstream provider throttles traffic for five seconds with `429 Too Many Requests`.

If every worker runs a naive `sleep(2)` retry loop, two cascading failures hit at once:
1. **Thundering herd**: all 200 requests that failed at `10:00:00` slam back into the provider at `10:00:02.000` alongside fresh traffic, turning a 5-second wobble into a 15-minute meltdown.
2. **Billing-quota spin loop**: overnight, a staging account hits its spend cap. OpenAI returns HTTP `429` with `error.code = "insufficient_quota"`. Workers that blindly retry every `429` burn socket pools and flood pager alerts for hours without any chance of recovery.

## Architecture & Mechanism: Error Classification Tree and Backoff Math

```mermaid
flowchart TD
    ERR["Exception / Non-200 / Stream Failure"] --> CLS{"Classify by Structured error.code & Type"}
    CLS -- "401/403 / 400 Schema / insufficient_quota / Refusal" --> PERM["PermanentError (Fail Immediately, Zero Retries)"]
    CLS -- "Unknown Exception / New Code / Partial Already Emitted" --> UNK["Fail Closed (Preserve request_id, Do Not Blindly Retry)"]
    CLS -- "Connect Reset / Timeout / Throttle 429 / 502-503-529" --> BUDGET{"attempt < max_attempts AND monotonic < deadline?"}
    BUDGET -- "No" --> EXH["RetryExhaustedError (Attempts or Deadline Exhausted)"]
    BUDGET -- "Yes" --> WAIT["Compute Wait: max(Retry-After, Jittered Backoff)"]
    WAIT --> FIT{"now + wait <= deadline?"}
    FIT -- "No" --> EXH
    FIT -- "Yes" --> SLEEP["Sleep & Issue Next Attempt (Same operation_id)"]
```

### 1. Three-Way Error Taxonomy

| Evidence | Category | Default Action | Preconditions for Automation |
| --- | --- | --- | --- |
| `401/403`, malformed request/schema, context overflow | Permanent | Fail fast, zero retries | Fix credentials, permissions, or input trimming |
| `429` with `insufficient_quota` / billing exhausted | Config-permanent | Fail fast and alert ops/billing | Never burn retry budget; resume only after quota changes |
| `429` rate throttle (RPM/TPM), socket reset, `502/503/529`, pre-partial timeout | Transient candidate | Bounded backoff retry | Within `max_attempts` and `retry_deadline`, zero duplicate side effects |
| Stream disconnect after partial tokens emitted | Ambiguous | Mark partial failed | Resume only via an explicit provider cursor (e.g., Gemini `last_event_id`); otherwise discard partial and start a fresh attempt |
| Unknown error code, unknown terminal, local `TypeError` | Unknown | Fail closed | Capture raw type and `request_id`; update adapter before classifying |

### 2. Jittered Exponential Backoff and RFC 9110 `Retry-After`

After failure $n$, the capped exponential base delay is:

$$
\text{cap\_delay}(n) = \min\!\left(D_{\max},\; D_{\text{base}} \cdot 2^{n-1}\right)
$$

To break synchronized herds, production clients apply **Full Jitter** (uniform in $[0,\; \text{cap\_delay}(n)]$) or **Equal Jitter** (uniform in $[\frac{1}{2}\text{cap\_delay}(n),\; \text{cap\_delay}(n)]$). When a valid `Retry-After` header arrives, treat it as a **minimum floor**:

$$
\text{sleep\_seconds} = \max\!\left(\text{jittered\_delay}(n),\; \text{retry\_after}\right)
$$

Always check `monotonic() + sleep_seconds <= deadline` **before** sleeping—if waiting would push past the business deadline, fail immediately instead of wasting seconds on a doomed retry.

RFC 9110 defines two wire formats for `Retry-After`:
- **Delta-seconds**: e.g., `Retry-After: 3`
- **HTTP-date**: e.g., `Retry-After: Fri, 04 Dec 2026 12:05:00 GMT`

Parsers must reject negative or non-finite values, handle malformed strings gracefully, and cap absurdly long durations so a misconfigured proxy sending `Retry-After: 86400` cannot freeze a worker pool.

## Concrete Engineering Practice: Testable Backoff and RFC 9110 `Retry-After` Parser

This Python 3.12+ helper injects `now_utc` and `rng` so every backoff and deadline edge case runs deterministically in under a millisecond with zero real sleeps:

```python
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import math
import random
from typing import Callable


def parse_retry_after(
    header_value: str | None,
    *,
    now_utc: datetime,
    max_allowed_seconds: float = 60.0,
) -> float | None:
    """Parse RFC 9110 delta-seconds or HTTP-date safely with an upper bound."""
    if not header_value:
        return None
    raw = header_value.strip()
    if not raw:
        return None

    # 1) Try delta-seconds first
    try:
        seconds = float(raw)
    except ValueError:
        seconds = None

    if seconds is not None:
        if not math.isfinite(seconds) or seconds < 0:
            return None
        return min(seconds, max_allowed_seconds)

    # 2) Fall back to HTTP-date (RFC 9110)
    try:
        target = parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    if target.tzinfo is None:
        target = target.replace(tzinfo=timezone.utc)
    delta = (target - now_utc).total_seconds()
    if not math.isfinite(delta) or delta <= 0:
        return 0.0
    return min(delta, max_allowed_seconds)


@dataclass(frozen=True, slots=True)
class RetryPolicy:
    max_attempts: int = 3
    base_delay_s: float = 0.5
    max_delay_s: float = 16.0
    retry_deadline_s: float = 20.0

    def next_wait_seconds(
        self,
        *,
        attempt: int,
        elapsed_monotonic_s: float,
        retry_after_s: float | None,
        rng: Callable[[], float] = random.random,
    ) -> float | None:
        """Compute wait duration before next attempt, or None if budget/deadline is exhausted."""
        if attempt >= self.max_attempts:
            return None
        remaining = self.retry_deadline_s - elapsed_monotonic_s
        if remaining <= 0:
            return None

        cap = min(self.max_delay_s, self.base_delay_s * (2 ** (attempt - 1)))
        # Equal jitter spreads load while avoiding immediate zero-delay hammering
        jittered = (cap * 0.5) + (cap * 0.5 * rng())
        wait_s = max(jittered, retry_after_s or 0.0)
        if wait_s >= remaining:
            # Sleeping alone would exceed the business deadline—fail fast
            return None
        return wait_s
```

### Proactive Rate Shaping with Rate-Limit Headers

Major providers expose live quota headroom in response headers:
- OpenAI: `x-ratelimit-remaining-requests`, `x-ratelimit-remaining-tokens`, `x-ratelimit-reset-tokens`
- Anthropic: `anthropic-ratelimit-requests-remaining`, `anthropic-ratelimit-input-tokens-remaining`, `retry-after`
- Google / gateways: standard `Retry-After` and structured quota details

Mature platforms feed these signals into a client or gateway **token bucket / AIMD concurrency limiter**, smoothly queuing traffic once remaining headroom drops below ~15% instead of slamming into 429s at full speed. Always parse headers defensively because header names and presence can evolve.

## Engineering Tradeoffs & Common Pitfalls

| Strategy | What It Solves | Main Limitation | Recommended Role |
| --- | --- | --- | --- |
| **Jittered exponential backoff** | Smooths brief network blips and transient 5xx/429 spikes | Cannot overcome multi-minute regional outages or hard quota caps | Single retry owner for interactive requests (2–3 attempts max) |
| **Client/gateway rate shaping** | Flattens bursts before hitting 429s | Needs shared quota visibility across pods (Redis or central gateway) | Standard for high-throughput batch pipelines and multi-tenant platforms |
| **Circuit breaker + model fallback** | Preserves availability during extended provider outages | Cross-model failover shifts output quality and schema capabilities | Fall back only to models validated against the same eval & capability gates, and flag `fallback_triggered=true` in logs |

**Common Pitfalls**:
- **Computing deadlines with wall-clock `time.time()`**: NTP adjustments can jump wall clocks backward or forward, creating false timeouts or infinite waits. Always measure deadlines with `time.monotonic()`; reserve UTC wall clocks for logs and `HTTP-date` parsing.
- **Ghost side effects on timeout retries**: a client timeout only proves you did not receive the response, not that the server aborted work. Decouple text/plan generation from external mutations and commit writes with domain idempotency keys (see [[tool-calling/06-idempotency-timeouts-and-observability|Idempotency, Timeouts, and Observability]]).
- **Hiding fallback routing in telemetry**: failing over to a secondary model without logging the actual serving model makes sudden quality regressions impossible to diagnose.

## Self-Check Exercises

1. **Why must HTTP `429` with `rate_limit_exceeded` and HTTP `429` with `insufficient_quota` follow completely different code paths?**
   <details><summary>Show Reference Answer & Explanation</summary>
   `rate_limit_exceeded` is a transient RPM/TPM throttle that typically clears after waiting and obeying `Retry-After`. `insufficient_quota` signals an exhausted billing or org budget that will never recover through automatic retries—it is a permanent configuration fault. Retrying it burns sockets, slows failure feedback to users, and generates noisy traffic.
   </details>

2. **Your `retry_deadline_s` is `10.0`. Attempt 1 takes 4 seconds and fails with HTTP `429` and `Retry-After: 8`. What should your retry controller do?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Only 6 seconds remain before the deadline, while the server requested an 8-second wait (`4 + 8 = 12 > 10`). Sleeping 8 seconds guarantees missing the deadline before attempt 2 even starts. The controller should skip sleeping and immediately raise `RetryExhaustedError(reason="retry_deadline_exhausted")` so the caller can degrade or return quickly.
   </details>

3. **Why should retry-policy unit tests inject fake clocks, fake sleepers, and deterministic RNGs rather than calling `time.sleep()`?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Real sleeps slow CI suites and create flaky tests under CPU contention, while unseeded randomness makes edge-case assertions irreproducible. Injected monotonic clocks, sleepers, and RNGs verify deadline edges, exponential caps, and `HTTP-date` timezone math deterministically in milliseconds.
   </details>

4. **Why do local per-pod retries often make throttling worse in a 20-replica microservice deployment, and what architectural component solves it?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Each replica sees only its own failures and remains blind to 19 peers hammering the exact same organization-level TPM/RPM bucket. Uncoordinated retries pin the upstream quota permanently at 429. Introducing a **centralized LLM gateway or Redis-backed distributed token bucket / adaptive concurrency controller** shapes outbound bursts across the whole fleet before calls hit the provider.
   </details>

## Next Step

Continue to [[llm-api-integration/06-usage-observability-and-provider-adapters|Usage, Observability, and Provider Adapters]] to parse prompt-caching usage and headers across providers, emit redacted OTel GenAI traces, and isolate local vLLM/Ollama gateway differences inside clean adapters.

## Verified References

- [RFC 9110: HTTP Semantics — Idempotent Methods and Retry-After](https://www.rfc-editor.org/rfc/rfc9110)
- [OpenAI: API errors](https://developers.openai.com/api/docs/guides/error-codes) & [Rate limits](https://developers.openai.com/api/docs/guides/rate-limits)
- [Anthropic: API errors](https://platform.claude.com/docs/en/api/errors) & [Rate limits](https://platform.claude.com/docs/en/api/rate-limits)
- [Google: Gemini API Troubleshooting](https://ai.google.dev/gemini-api/docs/troubleshooting) & [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)
- [AWS Builders' Library: Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
