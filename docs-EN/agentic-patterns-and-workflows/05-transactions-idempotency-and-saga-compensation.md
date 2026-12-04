---
title: "Transactional Consistency, Idempotency, and the Saga Compensation Pattern"
tags:
  - idempotency
  - saga-pattern
  - transactions
  - crash-recovery
  - reliability
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Agent设计模式与工作流/05-事务一致性幂等与Saga补偿.md
translation_source_hash: 6152ae7a54f05f0926bec16a14469410803d6ce45e5413ef97859bd195eb86fd
translation_route: zh-CN/Agent设计模式与工作流/05-事务一致性幂等与Saga补偿
translation_default_route: zh-CN/Agent设计模式与工作流/05-事务一致性幂等与Saga补偿
---

# Transactional Consistency, Idempotency, and the Saga Compensation Pattern

> [!abstract] Core Mental Model
> - **Distributed agents cannot avoid the commit-before-checkpoint crash window**: an external payment or order API can commit right before a network drop or pod crash leaves your local checkpoint stale; without deterministic idempotency keys, "automatic recovery" turns into double-charging.
> - **An idempotency key is never a fresh random UUID—it must bind instance, step, and canonical intent**: reusing a key with a different dollar amount or target must fail closed (`Conflict`), never silently replay an unrelated receipt.
> - **Long-running agent workflows spanning multiple APIs cannot hold database 2PC locks—they rely on reverse Saga compensations**: compensations themselves are fallible network operations, so they must also be idempotent and explicitly model a `compensation_failed` terminal state for reconciliation.

## The 2 A.M. Double-Charge Post-Mortem

An e-commerce fulfillment agent handled exchange adjustments in three steps: `reserve_inventory -> charge_difference -> send_email`. The team felt confident in its reliability:
1. After each step, the service saved `workflow_state` to PostgreSQL.
2. On network timeouts, an exponential backoff decorator retried up to three times.

Three days after launch, PagerDuty fired at 2 A.M.: a VIP customer was charged \$299 twice. The trace revealed a classic textbook bug:
- On attempt 1, the payment processor charged the card, but an upstream load balancer timed out before relaying the `200 OK` response—the agent saw a `ReadTimeout` (an **`UNKNOWN_RESULT`**).
- Worse, the retry helper generated a fresh `request_id = str(uuid4())` on every attempt.
- Attempt 2 arrived looking like a brand-new order, so the payment processor happily charged the card a second time.

Every stateful agent faces two unavoidable vulnerability windows:
1. **Commit-before-Ack**: the external service committed the write, but the acknowledgement vanished in transit.
2. **Commit-before-Checkpoint**: your agent received the receipt, then OOM-crashed 5 milliseconds before persisting `stage="done"`. On restart, the checkpoint still says `stage="execute"`.

## Three Defenses Working Together: Idempotency, Approval Binding, and LIFO Sagas

Closing duplicate side effects, stale approval replays, and partial-failure debris requires composing three strict contracts:

```mermaid
sequenceDiagram
    participant C as Workflow Coordinator
    participant L as Idempotent Ledger / External API
    participant S as Approval & Checkpoint Store

    C->>L: reserve_inventory(key="wf-7:reserve:v1", intent_hash="h1")
    L-->>C: Committed, but ACK lost in transit (UNKNOWN_RESULT)!
    Note over C: Retry UNKNOWN_RESULT with the EXACT same key and intent_hash
    C->>L: reserve_inventory(key="wf-7:reserve:v1", intent_hash="h1")
    L-->>C: Ledger hit with matching intent -> replay original receipt (commits=1)
    C->>S: Persist checkpoint (state_version=4, status=waiting_approval)

    Note over S: Approval binds payload_fingerprint + state_version + expires_at
    S-->>C: Submit ApprovalGrant(approve)
    C->>L: charge(key="wf-7:charge:v1", intent_hash="h2")
    L-->>C: Charged (push compensation: refund)

    C->>L: notify(key="wf-7:notify:v1", intent_hash="h3")
    L-->>C: PERMANENT failure!

    Note over C,L: Run reverse LIFO Saga compensation (refund first, then release inventory)
    C->>L: refund(key="wf-7:compensate:charge:refund:v1")
    L-->>C: Refunded
    C->>L: release_inventory(key="wf-7:compensate:reserve:release:v1")
    L-->>C: Inventory released
    C->>S: Persist terminal failed_compensated
```

### 1. Three-Way Error Semantics: Never Write `except Exception: retry()`

Retries must be governed by **structured error semantics**, never substring matching on error messages:

| Error Class | Concrete Examples | Safe to Auto-Retry? | Required Action |
| --- | --- | --- | --- |
| **`TRANSIENT`** (definitely not committed) | Connection refused, HTTP `429`, HTTP `503` | Yes (exponential backoff + jitter) | Retry within step and global budgets |
| **`UNKNOWN_RESULT`** (outcome ambiguous) | Write `ReadTimeout`, TCP reset, gateway `504` | **Only with a deterministic idempotency key or status-lookup API** | **Reuse the identical key or reconcile state**; never mint a new key |
| **`PERMANENT`** (policy or business failure) | HTTP `400/401/403`, insufficient funds, schema violation, policy deny | **Never** | Transition directly to failure and trigger Saga compensation |

### 2. Idempotency Key + Intent Digest

Passing an `Idempotency-Key` header alone is not enough—you also need **intent conflict detection**. Suppose call 1 uses `key="wf-001:charge:v1"` to charge \$100, and due to a bug or race condition call 2 reuses the same key to charge \$900. Silently returning the \$100 receipt corrupts accounting.

A sound idempotency ledger obeys two rules:
1. **Derive the key deterministically**: `f"{instance_id}:{step_name}:{intent_version}"` (never `uuid4()` or timestamps).
2. **Compare the canonical intent hash** (`sort_keys=True` JSON + SHA-256): matching key + matching digest safely replays the stored receipt; matching key + mismatched digest **fails closed** with a conflict error.

### 3. Approval Binding Against TOCTOU Attacks

Human-in-the-loop workflows are vulnerable to **TOCTOU (Time-of-Check to Time-of-Use)** drift: a reviewer approves a \$5,000 payout to Vendor A, the workflow sits paused for two hours, upstream data changes to a \$50,000 payout to Vendor B, and a naive callback simply posts `approved=True`.

Fix this by binding every approval request to **`instance_id`, `step`, `payload_fingerprint` (hash of the exact pending write intent), `definition_version`, `state_version`, and `expires_at`**—and requiring an exact field-for-field match when `ApprovalGrant` arrives (see Lesson 07's `resilient_workflow.py` and `workflow_engine.py`).

### 4. Reverse Saga Compensation and the Pivot Transaction Boundary

Because cross-service agent workflows cannot hold distributed database locks (2PC), the **Saga pattern** (Garcia-Molina & Salem, 1987) models a long transaction as local steps $T_1, \dots, T_n$ paired with semantic compensating actions $C_1, \dots, C_n$ (business reversals like `refund` or `release_inventory`, not raw row deletes).

Four rules keep agent Sagas predictable:
1. **Strict LIFO reverse order**: compensate only steps that actually committed and declared a compensation handler, in reverse commit order.
2. **Preserve terminal causality**: distinguish `business_rejected_compensated` (human rejected) from `failed_compensated` (technical failure) for metrics and audits.
3. **Compensations must be idempotent too**: key them deterministically as `f"{instance_id}:compensate:{step}:{action}:v1"`.
4. **Respect the Pivot Transaction**: external emails and regulatory filings cannot be unsent. Structure DAGs so irreversible side effects occur **after the pivot** (at the tail), where only retries or async reconciliation remain.

## Practical Code: Intent-Checked Idempotent Ledger & LIFO Saga Runner

```python
import hashlib
import json
from dataclasses import dataclass, field
from typing import Any, Callable


def canonical_digest(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class IdempotencyConflictError(RuntimeError):
    """Raised when an existing idempotency key is reused for a different intent."""


@dataclass(frozen=True)
class LedgerEntry:
    key: str
    action: str
    intent_digest: str
    receipt: dict[str, Any]


@dataclass
class IdempotentLedger:
    entries: dict[str, LedgerEntry] = field(default_factory=dict)

    def execute_once(
        self,
        *,
        key: str,
        action: str,
        intent: dict[str, Any],
        executor: Callable[[dict[str, Any]], dict[str, Any]],
    ) -> tuple[dict[str, Any], bool]:
        digest = canonical_digest(intent)
        existing = self.entries.get(key)
        if existing is not None:
            if existing.action != action or existing.intent_digest != digest:
                raise IdempotencyConflictError(
                    f"Key {key!r} already committed for a different action or intent"
                )
            # Safe replay: return a defensive copy without re-invoking external effects
            return dict(existing.receipt), True

        receipt = executor(intent)
        self.entries[key] = LedgerEntry(key, action, digest, dict(receipt))
        return dict(receipt), False


@dataclass(frozen=True)
class SagaStep:
    name: str
    forward_action: str
    compensate_action: str | None


def run_saga(
    instance_id: str,
    steps: list[SagaStep],
    intent_builder: Callable[[str], dict[str, Any]],
    handlers: dict[str, Callable[[dict[str, Any]], dict[str, Any]]],
    ledger: IdempotentLedger,
) -> dict[str, Any]:
    committed_stack: list[tuple[SagaStep, dict[str, Any]]] = []

    for step in steps:
        intent = intent_builder(step.name)
        fwd_key = f"{instance_id}:{step.name}:v1"
        try:
            ledger.execute_once(
                key=fwd_key,
                action=step.forward_action,
                intent=intent,
                executor=handlers[step.forward_action],
            )
            if step.compensate_action is not None:
                committed_stack.append((step, intent))
        except Exception as exc:
            # Unrecoverable failure -> run idempotent compensations in strict LIFO order
            compensation_log: list[dict[str, str]] = []
            for prev_step, prev_intent in reversed(committed_stack):
                comp_action = prev_step.compensate_action
                assert comp_action is not None
                comp_key = f"{instance_id}:compensate:{prev_step.name}:{comp_action}:v1"
                try:
                    ledger.execute_once(
                        key=comp_key,
                        action=comp_action,
                        intent=prev_intent,
                        executor=handlers[comp_action],
                    )
                    compensation_log.append({"step": prev_step.name, "status": "compensated"})
                except Exception as comp_exc:
                    compensation_log.append(
                        {"step": prev_step.name, "status": f"compensation_failed:{comp_exc}"}
                    )
                    return {
                        "status": "compensation_failed",
                        "failed_step": step.name,
                        "error": str(exc),
                        "compensations": compensation_log,
                    }
            return {
                "status": "failed_compensated",
                "failed_step": step.name,
                "error": str(exc),
                "compensations": compensation_log,
            }

    return {"status": "completed", "compensations": []}
```

### Run the Built-In Offline Saga & Idempotency Demo

You can execute this course's companion `workflow_engine.py` right now to see `UNKNOWN_RESULT` replay and reverse Saga compensation verified end to end:

```bash
# macOS / Linux (Bash)
python3 -B content/example-resources/en/agentic-patterns-and-workflows/examples/workflow_engine/workflow_engine.py
```

```powershell
# Windows (PowerShell)
python -B .\content\example-resources\en\agentic-patterns-and-workflows\examples\workflow_engine\workflow_engine.py
```

## Consistency Strategy Tradeoffs

| Strategy | Consistency Level | Availability & Speed | Best-Fit Workload | Critical Blind Spot |
| --- | --- | --- | --- | --- |
| **At-Most-Once (no retries)** | Weak (silent drops) | Highest | Non-critical telemetry or alerts | Transient blips silently lose business operations |
| **At-Least-Once + Idempotency Ledger (default baseline)** | Effectively-once | High | 95% of payments, tickets, and CRM writes | Omitting `intent_digest` checks or expiring ledger keys too early |
| **Transactional Outbox** | Strong (local DB + queue atomicity) | High | Services needing atomic DB update + event publish | Requires an outbox relay or CDC consumer (e.g., Debezium) |
| **Saga Compensation** | Eventual consistency | High (no cross-service locks) | Multi-service agent flows (inventory, billing, SaaS) | Weak isolation (intermediate states visible); putting irreversible actions too early |
| **2PC (Two-Phase Commit)** | Strong | Very low (blocking locks) | Same-domain XA databases only | Incompatible with external REST and LLM APIs |

> [!warning] Never Oversell a Local Ledger as Distributed "Exactly-Once"
> If a downstream payment provider lacks server-side `Idempotency-Key` deduplication or status-query endpoints, a client-side ledger alone cannot close the window where your pod dies mid-flight. End-to-end safety requires **deterministic client keys + server-side durable deduplication + periodic reconciliation jobs**.

## Self-Check

1. When a payout tool throws a `ReadTimeout`, why is it wrong both to immediately report "transfer failed" to the user AND to retry with a fresh `request_id`?

<details>
<summary>Show Reference Answer & Explanation</summary>

`ReadTimeout` is an **`UNKNOWN_RESULT`**—the transfer may already have settled on the bank's side while the HTTP response dropped in transit.

- Declaring failure immediately causes silent book-vs-bank divergence.
- Retrying with a fresh `request_id` looks like a second transfer and causes a double payout.
- Instead, **retry with the exact same deterministic `idempotency_key` or call the provider's status-lookup endpoint**; if the provider supports neither, pause in a `needs_reconciliation` state for operator verification.

</details>

2. Consider a travel agent workflow: `book_flight -> book_hotel -> send_confirmation_sms`, where flights and hotels are refundable while SMS cannot be unsent. Why must SMS go last—and if the SMS gateway permanently fails, should the Saga cancel the booked flight and hotel?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Why SMS goes last**: sending SMS is irreversible. Putting it before hotel booking risks telling the traveler their trip is confirmed before the hotel reservation fails.
- **Should SMS failure roll back the bookings?**: Usually **no**! This highlights the **Pivot Transaction** principle. Once flight and hotel reservations succeed, the core commercial transaction has crossed its pivot; sending a notification is a retriable post-pivot side effect. A broken SMS gateway should trigger async retries or email fallback rather than canceling the customer's confirmed itinerary.

</details>

3. Why must an `ApprovalGrant` validate `payload_fingerprint` and `state_version` in addition to `instance_id` and `step`?

<details>
<summary>Show Reference Answer & Explanation</summary>

To prevent **TOCTOU drift** and **stale approval replays**:

- `payload_fingerprint` cryptographically proves that the exact parameters the human inspected (recipient, dollar amount, target resource) match what the runtime is about to execute.
- `state_version` guarantees the grant applies only to the current paused snapshot, blocking replays of an old approval token after retries or state transitions.

</details>

## References

- Hector Garcia-Molina & Kenneth Salem, *Sagas* (ACM SIGMOD 1987): https://www.cs.cornell.edu/andru/cs711/2002fa/reading/sagas.pdf
- Stripe Engineering, *Designing Robust and Predictable APIs with Idempotency*: https://stripe.com/blog/idempotency
- Chris Richardson, *Microservices Patterns — Saga & Transactional Outbox*: https://microservices.io/patterns/data/saga.html
- Related Lessons: [[agentic-patterns-and-workflows/04-durable-execution-and-dag-orchestration|04-Durable Execution and DAG Orchestration]] and [[agentic-patterns-and-workflows/07-capstone-resilient-workflow-and-dag-engine|07-Capstone: Recoverable Workflow and DAG Engine]]
