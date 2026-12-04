---
title: "Gateways, Quotas, and Resilience"
tags:
  - llmops
  - ai-gateway
  - resilience
aliases:
  - LLM Gateway
  - AI Gateway
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: LLMOps/02-生产工程/02-网关、配额与弹性.md
translation_source_hash: c1a3dd39122981ec9f60636575278afdee11da396d99ce429ac2a615603cd2d5
translation_route: zh-CN/LLMOps/02-生产工程/02-网关、配额与弹性
translation_default_route: zh-CN/LLMOps/02-生产工程/02-网关、配额与弹性
---

# Gateways, Quotas, and Resilience

> [!abstract] Core Mental Model
> - **An AI Gateway is the single controlled choke point between your apps and every cloud or self-hosted LLM**: it centralizes virtual-key auth, multi-dimensional quotas, circuit breakers, versioned routing, OTel telemetry, and FinOps chargebacks.
> - **Requests-per-minute (RPM) limits alone cannot protect LLM capacity**: one 100K-token batch job consumes as much compute as 200 live customer chats—enforce **RPM + TPM + concurrency + priority lanes + periodic budget circuit breakers**.
> - **Timeouts are a shrinking end-to-end deadline budget, and cancellation must propagate upstream**: if the user disconnected at 12s while the LLM keeps streaming 2,000 unwanted output tokens, you pay full price for garbage.
> - **A retryable LLM API does NOT make an entire agent task retryable**: network timeouts can strike *after* a write tool already mutated external state; blind retries without idempotency keys create duplicate orders or double charges.

## Problem & Intuition: How One Batch Script Knocked Out Live Customer Support

Six teams shared one corporate LLM API key directly inside their microservices. At 10:00 AM Tuesday, an analyst launched a backfill summarization job spawning 80 long-context requests—instantly saturating the account's global TPM quota.

The cascade took seconds:
- Live customer-support agents hit `HTTP 429 Rate Limit Exceeded`;
- An unjittered `while True` retry loop inside the support service ignited a **retry storm**, locking out the entire org for 25 minutes;
- At month-end, Finance received a 3x higher invoice with zero visibility into which team caused it.

Centralizing all calls through a production **AI Gateway** eliminates every link of that failure chain.

## Enterprise AI Gateway & Multi-Tier Resilience Architecture

```mermaid
flowchart LR
    C1["Interactive Support Agent\nPriority P0 (70% Reserved TPM Lane)"] --> GW
    C2["Offline Batch Summarizer\nPriority P2 (Burst Surplus Only)"] --> GW

    subgraph GW["Enterprise AI Gateway"]
        AUTH["1. Virtual Keys & Tenant Chargeback"] --> Q["2. Five-Dim Quotas\nRPM / TPM / Concurrency / Queue / Spend Cap"]
        Q --> RT["3. Versioned Router & Circuit Breaker\nManifest-Pinned Policy + Shrinking Deadline"]
        RT --> TEL["4. OTel GenAI Telemetry & Cost Ledger\nZero secrets, redacted by default"]
    end

    RT -->|"Primary (Healthy)"| P1["Primary Cloud Provider / vLLM Cluster\nPinned Model Snapshot"]
    RT -->|"Circuit Open + Validated"| P2["Validated Fallback Manifest\nSame tool schema & data residency"]
    RT -->|"No Safe Fallback"| DEG["Explicit Functional Degradation\nRead-only RAG / Human handoff"]
```

## Five Orthogonal Quota & Capacity Controls

| Mechanism | What It Caps | What It Protects | Failure Mode Without It |
| --- | --- | --- | --- |
| **RPM** | Requests per minute | Gateway connections & burst load | Blind to 200-token vs. 100K-token disparity |
| **TPM** | Input + estimated output tokens/min | GPU compute & provider quota | One batch job starves live customer chat |
| **Concurrency** | In-flight streaming connections | Worker threads, sockets, KV VRAM | Slow streams exhaust worker pool |
| **Queue Cap** | Max queued requests / max wait time | Fail-fast UX under overload | Unbounded queue buildup causes timeout cascades |
| **Spend Circuit Breaker** | Hourly/daily estimated spend per project | Financial blast radius | Weekend infinite loop burns tens of thousands |

Always enforce **Priority Lanes**: reserve dedicated TPM capacity (e.g., 70%) for live P0 interactive traffic and throttle P2 offline batch jobs first whenever headroom tightens.

## Shrinking Deadline Propagation & Safe Retries

Never hardcode identical `timeout=30s` at every hop. Pass an absolute end-to-end deadline down the call tree and propagate cancellation upstream immediately if the caller disconnects:

```text
End-to-End User Budget: 12.0s
├─ Gateway auth & quota: 0.2s
├─ Retrieval & reranking (RAG): 2.0s
├─ LLM inference (TTFT <= 2.0s, generation <= 7.5s)
├─ External tool call (MCP): 1.5s
└─ Guardrails & network jitter buffer: 0.8s
```

Retry rules:
- **Retry with exponential backoff + Full Jitter + hard attempt cap**: `429` (respecting `Retry-After`), `500/502/503/504`, transient socket resets.
- **Never retry**: `400` invalid schema, `401/403` auth errors, `422` validation failures, or safety policy refusals.
- **Side-effect boundary**: stateless `chat` inference is safely retryable; side-effecting agent loops require `idempotency_key` enforcement on every write tool (see [[tool-calling/06-idempotency-timeouts-and-observability|Idempotency, Timeouts, and Observability]]).

## Concrete Code: Python 3.12+ Deadline-Aware Backoff + Circuit Breaker

```python
from __future__ import annotations

import random
import time
from dataclasses import dataclass
from typing import Callable, TypeVar

T = TypeVar("T")
RETRYABLE_STATUS_CODES = frozenset({429, 500, 502, 503, 504})


class GatewayError(RuntimeError):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass
class CircuitBreaker:
    failure_threshold: int = 5
    reset_timeout_s: float = 30.0
    consecutive_failures: int = 0
    opened_at: float | None = None

    def allow_request(self, now: float) -> bool:
        if self.opened_at is None:
            return True
        if now - self.opened_at >= self.reset_timeout_s:
            return True  # Half-open probe
        return False

    def record_success(self) -> None:
        self.consecutive_failures = 0
        self.opened_at = None

    def record_failure(self, now: float) -> None:
        self.consecutive_failures += 1
        if self.consecutive_failures >= self.failure_threshold:
            self.opened_at = now


def call_with_deadline_and_backoff(
    fn: Callable[[float], T],
    total_budget_s: float,
    breaker: CircuitBreaker,
    max_attempts: int = 3,
    base_delay_s: float = 0.25,
) -> T:
    """Enforce shrinking deadline, Full Jitter retries on transient codes only, and circuit breaking."""
    deadline = time.monotonic() + total_budget_s

    for attempt in range(1, max_attempts + 1):
        now = time.monotonic()
        if not breaker.allow_request(now):
            raise GatewayError(503, "Circuit breaker OPEN; route to validated fallback manifest")

        remaining = deadline - now
        if remaining <= 0.1:
            raise GatewayError(504, "Upstream deadline exhausted before attempt")

        try:
            result = fn(remaining)
            breaker.record_success()
            return result
        except GatewayError as exc:
            if exc.status_code not in RETRYABLE_STATUS_CODES:
                raise  # Never retry 400/401/403 or safety policy refusals
            breaker.record_failure(time.monotonic())
            if attempt == max_attempts:
                raise
            cap = base_delay_s * (2 ** (attempt - 1))
            sleep_s = min(random.uniform(0.0, cap), max(0.0, deadline - time.monotonic() - 0.1))
            if sleep_s <= 0:
                raise GatewayError(504, "Insufficient deadline remaining for backoff retry") from exc
            time.sleep(sleep_s)

    raise GatewayError(500, "Unreachable retry loop exit")
```

## Validated Fallbacks Over Ad-Hoc Model Swapping

Before enabling any automatic gateway fallback, verify four prerequisites:
1. Passed the exact same offline regression and critical safety slices;
2. Supports identical Structured Output and Tool Calling schemas;
3. Meets identical data-residency and zero-retention contractual rules;
4. When no validated model fallback exists, **explicit degradation to read-only search or human support** beats silently switching to an untested model.

## Self-Check

1. **Why is rate-limiting only by requests-per-minute (RPM) completely inadequate for protecting an enterprise AI Gateway?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   LLM load and provider quotas scale primarily with **tokens processed (TPM)** and **streaming concurrency duration**, not raw HTTP count. A batch job sending just 2 requests/sec at 60K input tokens each can exhaust the organization's entire TPM quota and KV-cache slots while staying far under RPM limits, starving interactive users. Combine RPM, TPM, concurrency, budget caps, and priority lanes.
   </details>

2. **When a user client times out and disconnects at 10 seconds, why must the AI Gateway immediately cancel the upstream streaming LLM request?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① Output tokens typically cost 3–5x more than input tokens—continuing to stream 2,000 abandoned tokens wastes real money on unused output; ② canceling frees concurrency slots and KV-cache memory immediately so healthy live requests don't queue behind zombie generations.
   </details>

3. **Why doesn't making single LLM API calls retryable mean the whole multi-turn agent request is safe to replay at the gateway?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   A single stateless `chat` call has no external side effects. A multi-turn agent request may have already executed a write tool (creating a ticket, issuing a refund, emailing a customer) before a downstream timeout occurred. Replaying the entire agent call without idempotency keys triggers duplicate mutations.
   </details>

## Summary & Next Step

With AI Gateways taming traffic, quotas, and resilience, we turn directly to latency and unit economics: **KV prefix caching, tenant-isolated exact caches, semantic-cache hazards, and FinOps cost ledgers**. Continue to [[llmops/production-engineering/03-caching-latency-and-cost|Caching, Latency, and Cost]].

## Verified References

- [OpenAI Production Best Practices & Rate Limits](https://developers.openai.com/api/docs/guides/production-best-practices) (verified 2026-12-04)
- [AWS Builders' Library: Timeouts, Retries, and Backoff with Jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) (verified 2026-12-04)
- [OpenAI API Backwards Compatibility](https://developers.openai.com/api/reference/overview#backwards-compatibility) (verified 2026-12-04)
