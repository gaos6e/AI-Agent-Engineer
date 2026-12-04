---
title: "Event-Driven and Background Agent Triggers: Cron, Webhooks, Queues, and Backpressure Governance"
tags:
  - event-driven
  - webhook
  - cloudevents
  - backpressure
  - background-agents
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Agent设计模式与工作流/06-事件驱动与后台Agent触发器.md
translation_source_hash: eb55299ab49b8e8dc532f385ae9210d093d044a60d1d80acc505b105ea1c479f
translation_route: zh-CN/Agent设计模式与工作流/06-事件驱动与后台Agent触发器
translation_default_route: zh-CN/Agent设计模式与工作流/06-事件驱动与后台Agent触发器
---

# Event-Driven and Background Agent Triggers: Cron, Webhooks, Queues, and Backpressure Governance

> [!abstract] Core Mental Model
> - **Never run an LLM loop inside a synchronous webhook handler**: third-party senders (GitHub, Stripe, PagerDuty) time out in 3–10 seconds and aggressively redeliver; your ingress endpoint should only verify signatures, deduplicate, enqueue durably, and return `202 Accepted`.
> - **Event deduplication keys on structured `(source, id)` plus payload digest**: following CloudEvents 1.0, replaying the same event returns the same workflow instance, whereas reusing an identity with a mutated payload fails closed as a conflict.
> - **Background agents bottleneck on downstream LLM token buckets (TPM/RPM), not CPU**: without backpressure, event coalescing, single-flight cron locks, and dead-letter queues (DLQs), one alert storm can exhaust your company's entire API quota.

## How a Single Webhook Storm Melted a Production LLM Quota

An engineering team built an automated incident-triage agent: whenever Sentry fired a new exception, a webhook triggered the agent to inspect recent Git commits, correlate logs, and post a root-cause summary in Slack.

Their ingress was a straightforward FastAPI endpoint: `POST /webhooks/sentry` called `await run_diagnosis_agent(event)` inline and returned `200 OK`.

At 8 P.M. on a Friday, a 30-second database failover emitted 600 error events. A textbook cascade followed:
1. **Timeout-driven amplification**: each diagnosis took 25 seconds, while Sentry timed out after 10 seconds and retried 3 times—multiplying 600 alerts into 1,800 concurrent agent runs.
2. **TPM saturation and collateral outage**: 1,800 concurrent runs saturated the organization's shared LLM API key with `429` errors, knocking out customer-facing support bots using the same key.
3. **Zero coalescing**: the exact same `ConnectionRefusedError` stack trace was analyzed 400 times, flooding on-call Slack with useless noise.

Moving agents from interactive chat boxes into 24/7 background workers makes **ingress hygiene and backpressure architecture** far more decisive than prompt wording.

## Production Event-Driven Agent Ingress Architecture

A resilient background agent architecture decouples work across four layers: **Ingress Verification -> Durable Dedup & Queue -> Backpressure-Governed Worker Pool -> Dead-Letter Queue (DLQ)**:

```mermaid
flowchart LR
    subgraph TRIGGERS["External Trigger Sources"]
        CRON["Scheduled Triggers (Cron / Overlap Policy)"]
        WH["Webhooks (GitHub / Stripe / Sentry)"]
        BUS["Internal Event Bus (Kafka / SQS / Redis Streams)"]
    end

    WH --> VERIFY["Ingress Gate: HMAC Signature + Replay Window + Schema Check"]
    CRON --> LEASE["Single-Flight Lock (Skip / Buffer Overlap)"]
    BUS --> DEDUP

    VERIFY -- "Return 202 Accepted (<100ms)" --> DEDUP["CloudEvents Dedup Ledger (source, id) + Payload Hash"]
    LEASE --> DEDUP

    DEDUP --> Q["Bounded Durable Queue (Priority + Tenant Shards)"]
    Q --> BP{"Backpressure Controller (TPM/RPM Bucket + Concurrency Cap)"}
    BP -- "Quota available" --> WORKER["Durable Agent Worker"]
    BP -- "Upstream 429 / backlog" --> DELAY["Delayed Requeue / Fast-Path Fallback"]
    WORKER -- "Max retries / poison pill" --> DLQ["Dead-Letter Queue + Operator Replay UI"]
```

### 1. The Four-Gate Webhook Handler (Sub-100ms Budget)

An HTTP webhook endpoint should perform strictly four deterministic steps:
1. **Verify HMAC-SHA256 signatures in constant time (`hmac.compare_digest`)**: block spoofed internet payloads from triggering costly or privileged agent runs.
2. **Enforce a timestamp replay window**: reject signatures older than 300 seconds.
3. **Normalize and deduplicate via CloudEvents 1.0**: encode identity structurally as `canonical_json([source, id])` (never a naive delimiter string like `f"{source}:{id}"`) and store the payload's SHA-256 so mismatched replays fail closed.
4. **Durably enqueue and return `202 Accepted`**: push all multi-second LLM reasoning to background workers.

### 2. Anti-Overlap Discipline for Cron-Triggered Agents

Suppose a cron job launches a monitoring agent every 5 minutes, and one slow run takes 7 minutes. Without an **Overlap Policy**, minute 5 launches a second overlapping agent that collides on shared reports or doubles external alerts. Explicitly enforce one of three policies (built into Kubernetes CronJobs and Temporal Schedules):
- **`SKIP` (recommended default)**: skip the new tick if the previous run is still active and emit a metric.
- **`BUFFER_ONE`**: queue at most one follow-up run so bursts never pile up unboundedly.
- **`CANCEL_OTHER`**: safe only for idempotent, side-effect-free refresh jobs where newer snapshots supersede older ones.

### 3. Backpressure, Event Coalescing, and Poison-Pill Isolation

Background LLM consumers face a unique constraint: **each message is slow (seconds to minutes) and consumes scarce RPM and TPM quotas**. Four defenses prevent queue meltdowns:
- **Event coalescing (debouncing)**: when a developer pushes 3 commits in 20 seconds or Sentry fires 500 identical stack traces in one minute, group by `group_key` (`pr_id`, `error_fingerprint`) and run the agent **once** over the merged batch.
- **Dual-dimension token buckets**: before pulling work, acquire both `1 RPM` and estimated `TPM`. On HTTP `429`, honor `Retry-After` and throttle the entire consumer pool rather than spinning blind retries.
- **Per-tenant concurrency caps**: prevent one customer's bulk import from starving interactive users across other tenants.
- **Dead-Letter Queue (DLQ)**: after $N$ worker crashes on a malformed "poison pill" message, quarantine it in the DLQ with its `trace_id` instead of blocking the head of the queue forever.

## Practical Code: HMAC Verification, CloudEvents Deduplication, and Async Backpressure

```python
import asyncio
import hashlib
import hmac
import json
import time
from dataclasses import dataclass, field
from typing import Any


class WebhookSecurityError(ValueError):
    """Raised when signature or replay-window checks fail."""


class EventConflictError(ValueError):
    """Raised when the same (source, id) arrives with a different payload."""


def canonical_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def verify_webhook_signature(
    *,
    raw_body: bytes,
    timestamp_header: str,
    signature_header: str,
    secret: bytes,
    now_epoch: int,
    max_skew_seconds: int = 300,
) -> None:
    try:
        ts = int(timestamp_header)
    except ValueError as exc:
        raise WebhookSecurityError("invalid webhook timestamp") from exc
    if abs(now_epoch - ts) > max_skew_seconds:
        raise WebhookSecurityError("webhook timestamp outside replay window")

    signed_payload = f"{ts}.".encode("utf-8") + raw_body
    expected_sig = hmac.new(secret, signed_payload, hashlib.sha256).hexdigest()
    # Constant-time comparison defends against timing side-channel leaks
    if not hmac.compare_digest(expected_sig, signature_header):
        raise WebhookSecurityError("invalid webhook signature")


@dataclass
class CloudEventDeduplicator:
    """Deduplicates by structured [source, id] and rejects conflicting payloads."""

    seen: dict[str, tuple[str, str]] = field(default_factory=dict)

    def register(self, event: dict[str, Any]) -> tuple[str, bool]:
        for req in ("id", "source", "specversion", "type", "data"):
            if req not in event:
                raise ValueError(f"missing CloudEvents field: {req}")
        if event["specversion"] != "1.0":
            raise ValueError("only CloudEvents specversion 1.0 is supported")

        # Structured array key prevents delimiter collisions ("a:b"+"c" vs "a"+"b:c")
        identity_key = canonical_json([event["source"], event["id"]])
        payload_hash = hashlib.sha256(canonical_json(event).encode("utf-8")).hexdigest()

        existing = self.seen.get(identity_key)
        if existing is not None:
            existing_hash, workflow_id = existing
            if existing_hash != payload_hash:
                raise EventConflictError(
                    f"duplicate event identity {identity_key} arrived with mismatched payload"
                )
            return workflow_id, False  # Valid redelivery: do not enqueue duplicate work

        workflow_id = "wf-" + hashlib.sha256(identity_key.encode("utf-8")).hexdigest()[:16]
        self.seen[identity_key] = (payload_hash, workflow_id)
        return workflow_id, True


class AsyncTokenBucket:
    """Lightweight async backpressure limiter for LLM RPM / TPM budgets."""

    def __init__(self, rate_per_sec: float, capacity: float) -> None:
        self.rate = rate_per_sec
        self.capacity = capacity
        self.tokens = capacity
        self.updated_at = time.monotonic()
        self._lock = asyncio.Lock()

    async def acquire(self, cost: float) -> None:
        if cost > self.capacity:
            raise ValueError("single request cost exceeds bucket capacity")
        while True:
            async with self._lock:
                now = time.monotonic()
                elapsed = now - self.updated_at
                self.tokens = min(self.capacity, self.tokens + elapsed * self.rate)
                self.updated_at = now
                if self.tokens >= cost:
                    self.tokens -= cost
                    return
                wait_seconds = (cost - self.tokens) / self.rate
            await asyncio.sleep(wait_seconds)
```

### Cross-Platform Key-Collision Sanity Check

```bash
# macOS / Linux (Bash)
python3 -B -c "
import json
k1 = json.dumps(['svc:a', 'b'], separators=(',', ':'))
k2 = json.dumps(['svc', 'a:b'], separators=(',', ':'))
assert k1 != k2, 'structured keys must not collide'
print('Structured CloudEvents keys distinct:', k1, '!=', k2)
"
```

```powershell
# Windows (PowerShell)
python -B -c "
import json
k1 = json.dumps(['svc:a', 'b'], separators=(',', ':'))
k2 = json.dumps(['svc', 'a:b'], separators=(',', ':'))
assert k1 != k2, 'structured keys must not collide'
print('Structured CloudEvents keys distinct:', k1, '!=', k2)
"
```

## Trigger & Queue Architecture Tradeoffs

| Pattern | Typical Latency | Core Strength | Common Incident | Mandatory Control |
| --- | --- | --- | --- | --- |
| **Inline Sync Webhook** | Seconds (timeout-prone) | Minimal boilerplate | Timeout-triggered retry storm | **Never run LLM inline**; switch to `202` + queue |
| **Webhook + Durable Queue (Recommended)** | Sub-second ack + async run | Smooths spikes; isolates sender timeouts from LLM rate limits | Redeliveries, out-of-order events, poison pills | HMAC check + CloudEvents dedup + DLQ |
| **Cron Scheduler** | Minutes to days | Ideal for audits, digests, reconciliation | Overlapping slow runs, split-brain double triggers | Distributed lease + `SKIP` overlap policy |
| **Coalescing Window** | 5–60s debounce | Collapses 500 identical alerts into 1 agent run (99% savings) | Excessive wait hurts urgent alerts | Group by fingerprint + bounded max-wait cap |

## Self-Check

1. Why is `f"{event['source']}:{event['id']}"` unsafe as a CloudEvents deduplication key compared to `canonical_json([source, id])`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Delimiter concatenation suffers from **key-collision ambiguity**:

- Event A with `source="org:team"` and `id="123"` produces `"org:team:123"`.
- Event B with `source="org"` and `id="team:123"` produces the exact same string `"org:team:123"`.
- Encoding `[source, id]` as a JSON array preserves unambiguous boundaries and escaping, guaranteeing injectivity (the exact pattern used by `event_identity_key` in Lesson 07's `workflow_engine.py`).

</details>

2. In a multi-tenant SaaS document-analysis pipeline, one enterprise customer pushes 2,000 PDFs via webhooks in 60 seconds, causing interactive jobs from 50 other customers to wait 20+ minutes. Beyond scaling workers, how do you fix this architecturally?

<details>
<summary>Show Reference Answer & Explanation</summary>

Solve this **noisy-neighbor / head-of-line blocking** issue across three layers:

1. **Priority and tenant-fair queuing**: separate interactive low-latency queues from bulk ingestion queues; cap per-tenant worker share (e.g., max 20% of slots) and drain bulk queues via deficit round-robin across tenants.
2. **Ingress backpressure & batch tiering**: throttle bursts above contract limits with HTTP `429` + `Retry-After`, or automatically route bulk uploads to asynchronous provider Batch APIs (50% cheaper and isolated from live TPM pools).
3. **Separate quota pools**: never share one LLM API rate-limit bucket between interactive traffic and bulk background agents.

</details>

3. When a background worker hits `429 Too Many Requests` from an LLM provider, why is immediately `nack`-ing the queue message for instant redelivery one of the worst choices?

<details>
<summary>Show Reference Answer & Explanation</summary>

Immediate `nack` triggers a **tight-loop retry storm**:

- The broker redelivers the message milliseconds later into the exact same saturated rate-limit window, prolonging provider throttling and burning through `max_receive_count` until healthy jobs get dumped into the DLQ.
- Instead, **honor `Retry-After`, apply exponential backoff with jitter, slow the shared token bucket, and use delayed requeue / visibility timeout** so traffic drains smoothly once quota refills.

</details>

## References

- CloudEvents 1.0 Specification (CNCF): https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md
- Temporal Documentation, *Schedules & Overlap Policies*: https://docs.temporal.io/workflows#schedule
- AWS Architecture Blog, *Exponential Backoff and Jitter*: https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/
- Related Lessons: [[agentic-patterns-and-workflows/05-transactions-idempotency-and-saga-compensation|05-Transactions, Idempotency, and Saga Compensation]] and [[agentic-patterns-and-workflows/07-capstone-resilient-workflow-and-dag-engine|07-Capstone Project]]
