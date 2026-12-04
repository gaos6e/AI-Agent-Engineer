---
title: "Timeouts, Backoff Retries, Circuit Breakers, and Idempotency"
tags:
  - AI-Agent-Engineer
  - reliability
  - retry
  - circuit-breaker
  - idempotency
  - timeouts
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: API与系统工程/03-超时、退避重试、熔断与幂等设计.md
translation_source_hash: dd642d27b5f5854abf63e06a45604e4e4ce1cbfb350c78ff2a7e8845e824d0ce
translation_route: zh-CN/API与系统工程/03-超时、退避重试、熔断与幂等设计
translation_default_route: zh-CN/API与系统工程/03-超时、退避重试、熔断与幂等设计
---

# Timeouts, Backoff Retries, Circuit Breakers, and Idempotency

> [!abstract] Core Mental Model
> - **Retries without a total deadline manufacture slow outages**: Setting a per-call `timeout=10` across 5 retries plus backoff silently stalls a worker for 70 seconds—long after the user closed the browser.
> - **Backoff without jitter triggers thundering herds**: When a rate-limited LLM provider or vector store recovers after 5 seconds, 1,000 workers sleeping on identical `2^n` schedules slam it on the exact same millisecond and knock it right back offline.
> - **Never auto-retry non-idempotent writes without a server contract**: A network timeout only means "no receipt arrived," *not* "the server did nothing." Replaying a `POST` write is safe only when the server enforces `Idempotency-Key` + payload-fingerprint matching.

## Problem & Intuition: How a Well-Meaning Retry Loop Causes an Outage

Almost every engineer has written a resilience helper like this before their first production incident:

```python
import time
import requests

# Classic outage recipe: four landmines stacked together
def create_invoice_naive(url: str, payload: dict) -> dict:
    for attempt in range(5):
        try:
            # Mine 1: no split connect/read timeout, no total deadline
            resp = requests.post(url, json=payload)
            if resp.status_code == 200:
                return resp.json()
        except Exception:
            pass
        # Mine 2: deterministic 2**attempt sleep -> synchronized thundering herd
        # Mine 3: retries permanent 400/401/403 client errors
        # Mine 4: retries non-idempotent POST /invoices -> triple billing!
        time.sleep(2 ** attempt)
    raise RuntimeError("failed")
```

The moment billing or your LLM gateway hits an 8-second tail-latency spike, a textbook cascading failure unfolds:
1. Attempt 1 times out on the client, even though the server committed the invoice at second 9.
2. Blind retries fire in lockstep (`1s, 2s, 4s, 8s`), producing **duplicate charges**.
3. Five hundred concurrent workers tie up threads and amplify traffic 5x against an already stressed dependency—a full-blown **Retry Storm**.

## Architecture & Mechanism: Four Interlocking Resilience Gears

Production HTTP resilience combines four cooperating mechanisms: **split timeouts + total deadline, jittered backoff with `Retry-After`, a three-state circuit breaker, and two-sided idempotency contracts**.

```mermaid
stateDiagram-v2
    [*] --> Closed: Normal Traffic Allowed
    Closed --> Open: Consecutive Failures or Error Rate Exceeds Threshold
    Open --> HalfOpen: Cooldown Window Expires
    Open --> Open: Fail Fast During Cooldown (Protect Upstream)
    HalfOpen --> Closed: Probe Calls Succeed
    HalfOpen --> Open: Any Probe Fails (Reset Cooldown)
```

### 1. The Timeout Triad: Connect, Read, and Total Deadline

- **Connect Timeout (1–3 s)**: Bounds TCP + TLS handshakes. Healthy networks establish connections in milliseconds; a stalled connect signals a dead route or blackholed host.
- **Read Timeout (endpoint-specific)**: 5–15 s for fast JSON tools; 30–120 s for non-streaming reasoning calls; for SSE streams, it bounds the **maximum idle gap between consecutive chunks** (so a healthy 2-minute stream succeeds while a stalled stream aborts after 15 s of silence).
- **Total Deadline (anchored on `time.monotonic()`)**: Hard ceiling covering *all* attempts and backoff sleeps combined. Before sleeping before the next retry, check `remaining = deadline - clock()`; if `delay >= remaining`, abort immediately instead of sleeping past the deadline.

### 2. Full Jitter Backoff and Capped `Retry-After`

AWS's classic simulation study (*Exponential Backoff and Jitter*) demonstrated that **Full Jitter** minimizes contention and completion time under overload:

$$\text{delay}_k = \text{Uniform}\!\left(0,\ \min(\text{cap},\ \text{base} \cdot 2^{k-1})\right)$$

When a `429` or `503` includes `Retry-After` (delay-seconds or RFC 9110 HTTP-date), honor it—up to a strict cap (`max_retry_after` and remaining deadline). If an upstream demands `Retry-After: 120` while your interactive budget is 15 seconds, fail fast with `ApiHttpError(..., retry_after=120)` so an outer async scheduler can defer cleanly, exactly as [[api-and-systems-engineering/examples/reliable_client.py|reliable_client.py]] handles `/retry-later`.

### 3. Circuit Breaker: Giving a Failing Dependency Room to Recover

If your vector database or external tool server is 100% down, retrying every request 3 times burns worker threads for nothing. A circuit breaker tracks three states:
- **Closed**: Passes traffic and counts upstream failures (transport errors, timeouts, `429`, `5xx`—**never count caller `400`/`404` bugs as upstream failures!**).
- **Open**: Immediately raises `CircuitOpenError` in sub-millisecond time while the upstream recovers.
- **Half-Open**: After cooldown, lets a single probe (or small probe quota) through; success closes the breaker, failure re-opens it immediately.

### 4. True Two-Sided `Idempotency-Key` Contracts

Adding an `Idempotency-Key` header on the client does nothing unless *both* sides obey the contract:
1. **Client side**: Generate the key **once before attempt 1**, persist it alongside the operation intent, and reuse the **exact same key** across retries (never call `uuid4()` inside the retry loop!).
2. **Server side**: Atomically store `(key, payload_hash, response_snapshot)`:
   - Same `key` + **same payload hash** → replay the stored response without re-running side effects.
   - Same `key` + **different payload hash** → reject with `409 Conflict` / `422` (preventing accidental reuse of one key for two different refund amounts).

## Engineering Practice: Resilient Executor with Breaker, Deadline & Full Jitter

```python
from __future__ import annotations

import random
import time
from collections.abc import Callable
from dataclasses import dataclass
from enum import Enum


class BreakerState(Enum):
    CLOSED = "closed"
    OPEN = "open"
    HALF_OPEN = "half_open"


class CircuitOpenError(RuntimeError):
    """Raised when the circuit breaker is open so callers fail fast."""


class CircuitBreaker:
    """Compact, deterministically testable three-state circuit breaker."""

    def __init__(
        self,
        *,
        failure_threshold: int = 5,
        cooldown_seconds: float = 15.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._failure_threshold = failure_threshold
        self._cooldown_seconds = cooldown_seconds
        self._clock = clock
        self._state = BreakerState.CLOSED
        self._consecutive_failures = 0
        self._opened_at = 0.0

    @property
    def state(self) -> BreakerState:
        if self._state is BreakerState.OPEN:
            if self._clock() - self._opened_at >= self._cooldown_seconds:
                self._state = BreakerState.HALF_OPEN
        return self._state

    def before_call(self) -> None:
        if self.state is BreakerState.OPEN:
            raise CircuitOpenError("circuit breaker is OPEN; failing fast")

    def record_success(self) -> None:
        self._consecutive_failures = 0
        self._state = BreakerState.CLOSED

    def record_upstream_failure(self) -> None:
        self._consecutive_failures += 1
        if self._state is BreakerState.HALF_OPEN or self._consecutive_failures >= self._failure_threshold:
            self._state = BreakerState.OPEN
            self._opened_at = self._clock()


@dataclass(frozen=True)
class RetryPolicy:
    max_attempts: int = 3
    total_deadline_seconds: float = 10.0
    base_delay: float = 0.25
    cap_delay: float = 4.0
    max_retry_after: float = 5.0


def compute_full_jitter_delay(
    attempt: int,
    policy: RetryPolicy,
    *,
    retry_after: float | None = None,
    uniform: Callable[[float, float], float] = random.uniform,
) -> float | None:
    """Compute next retry sleep; returns None if Retry-After exceeds the cap."""
    if retry_after is not None:
        if retry_after > policy.max_retry_after:
            return None
        return max(0.0, retry_after)
    exp_cap = min(policy.cap_delay, policy.base_delay * (2 ** (attempt - 1)))
    return uniform(0.0, exp_cap)


def execute_with_resilience(
    op: Callable[[], dict],
    *,
    is_idempotent: bool,
    policy: RetryPolicy,
    breaker: CircuitBreaker,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
) -> dict:
    """Combine total deadline, circuit breaker, idempotency gate, and full-jitter backoff."""
    deadline = clock() + policy.total_deadline_seconds
    attempts_allowed = policy.max_attempts if is_idempotent else 1

    last_error: Exception | None = None
    for attempt in range(1, attempts_allowed + 1):
        breaker.before_call()
        try:
            result = op()
            breaker.record_success()
            return result
        except TimeoutError as exc:
            breaker.record_upstream_failure()
            last_error = exc
            if attempt >= attempts_allowed:
                break
            delay = compute_full_jitter_delay(attempt, policy)
            remaining = deadline - clock()
            if delay is None or delay >= remaining:
                break  # Insufficient deadline budget left — stop immediately
            sleep(delay)
    assert last_error is not None
    raise last_error


if __name__ == "__main__":
    now = [0.0]
    def fake_sleep(dt: float) -> None:
        now[0] += dt

    breaker = CircuitBreaker(failure_threshold=3, cooldown_seconds=10.0, clock=lambda: now[0])
    calls = 0
    def flaky() -> dict:
        nonlocal calls
        calls += 1
        if calls < 3:
            raise TimeoutError("upstream read timeout")
        return {"ok": True, "calls": calls}

    res = execute_with_resilience(
        flaky,
        is_idempotent=True,
        policy=RetryPolicy(max_attempts=4, total_deadline_seconds=5.0),
        breaker=breaker,
        clock=lambda: now[0],
        sleep=fake_sleep,
    )
    print("Recovered:", res, "breaker state:", breaker.state.value)
```

Compare this with [[api-and-systems-engineering/examples/reliable_client.py|reliable_client.py]]: notice how `reliable_client.py` keeps its generic retry loop private (`_request_json`), exposing only endpoint-specific methods (`get_flaky_status`, `create_job(..., idempotency_key=...)`) that explicitly know whether the server enforces idempotency. That encapsulation makes accidental non-idempotent retries structurally impossible.

## Engineering Tradeoffs and Common Pitfalls

| Dimension | Recommended Baseline | Common Anti-Pattern |
| --- | --- | --- |
| Backoff jitter | Full Jitter or Equal Jitter | Fixed `sleep(1)` or deterministic `2**n` causing synchronized retry waves |
| Retry budgets | Per-request total deadline + client-wide retry budget (e.g., max 10%–20% retries) | Stacking retries at every layer—3 layers × 3 attempts multiplies load $3^3 = 27\times$! |
| Breaker failure accounting | Count only transport errors, timeouts, `429`, `5xx` | Counting client `400`/`404` bugs so one broken caller trips the breaker for everyone |
| Timed-out non-idempotent write | Abort retries immediately; reconcile state by unique operation ID | Silently re-sending `POST /charge` and double-billing users |

**Production debugging lesson: Multi-Layer Retry Amplification**
Official LLM SDKs often ship with `max_retries=2` enabled by default. Wrap that SDK in a `tenacity` loop with 3 retries behind a gateway that retries once, and one momentary hiccup triggers $2 \times 4 \times 3 = 24$ upstream calls! **Rule of thumb: own retries in exactly ONE explicit layer (either the HTTP client adapter or the durable workflow orchestrator) and disable implicit retries elsewhere (`max_retries=0`).**

## Self-Check

1. **Your agent gateway sets 3 retries around an LLM SDK that keeps its default `max_retries=2`, sitting behind a reverse proxy configured with 1 automatic retry. In the worst case, how many upstream LLM calls can one user request trigger, and why is that dangerous?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Worst-case amplification is $2 \text{ (proxy)} \times 4 \text{ (gateway initial + 3 retries)} \times 3 \text{ (SDK initial + 2 retries)} = 24$ upstream API calls for a single user request! During even a mild `429` throttle event, 24x traffic multiplication exhausts org-wide RPM/TPM quotas, locks out recovery, pushes tail latency into minutes, and can multiply token bills if timed-out generations actually completed server-side.

</details>

2. **When `POST /jobs` receives `503 Service Unavailable` with `Retry-After: 120`, why does `reliable_client.py` fail fast instead of calling `time.sleep(120)`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Sleeping 120 seconds exceeds `max_retry_after` (30 s default) and ties up a synchronous worker thread and connection-pool slot for two full minutes—rapidly exhausting worker capacity under load. Raising `ApiHttpError(..., retry_after=120)` immediately frees the worker so an outer durable queue or workflow engine can reschedule cleanly 120 seconds later.

</details>

3. **An engineer adds `Idempotency-Key` support to `POST /refunds` by storing `{key: response}` in a Python process-memory dict and checking `if key in seen: return seen[key]`. Name two fatal flaws in that server implementation.**

<details>
<summary>Show Reference Answer & Explanation</summary>

First, **no payload-fingerprint verification**: if a buggy client accidentally reuses an idempotency key for a USD 500 refund after an earlier USD 10 refund, returning the cached USD 10 receipt silently hides the mismatch instead of rejecting with `409 Conflict` / `422`. Second, **in-memory non-atomic storage**: restarts wipe the table, multi-replica deployments never share it, and two concurrent requests with the same key race right past `if key in seen` to double-refund; production servers require an atomic unique constraint (`UNIQUE(tenant_id, idempotency_key)`) in persistent storage.

</details>

## References

- [AWS Architecture Blog: Exponential Backoff And Jitter (Marc Brooker, 2015)](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/) — Comparative simulations of Full, Equal, and Decorrelated Jitter.
- [Google SRE Book — Handling Overload & Addressing Cascading Failures](https://sre.google/sre-book/handling-overload/) — Retry budgets, client throttling, and cascading-failure prevention.
- [IETF Draft: The Idempotency-Key HTTP Header Field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) — Standard semantics for `Idempotency-Key`, payload conflict status codes, and retention.
- [RFC 9110 Section 10.2.3: Retry-After](https://datatracker.ietf.org/doc/html/rfc9110#section-10.2.3) — Exact parsing rules for delay-seconds and HTTP-date values.
