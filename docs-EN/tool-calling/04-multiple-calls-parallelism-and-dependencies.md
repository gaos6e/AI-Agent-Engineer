---
title: "Multiple Calls, Parallelism, and Dependencies"
tags:
  - AI-Agent-Engineer
  - tool-calling
  - concurrency
  - parallel-tool-calling
aliases:
  - Parallel Tool Calling
  - Multi Tool Calls
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - OpenAI Responses API Parallel Function Calling documentation
  - Anthropic Parallel Tool Use and Handle Tool Calls documentation
  - Google Gemini Parallel and Compositional Function Calling documentation
lang: en
translation_key: Tool Calling/04-多调用、并行与依赖.md
translation_source_hash: c46ddd9518ed0913c8a1915be719dc37589aa6e6165285e5baad78f2e7de1235
translation_route: zh-CN/Tool-Calling/04-多调用、并行与依赖
translation_default_route: zh-CN/Tool-Calling/04-多调用、并行与依赖
---

# Multiple Calls, Parallelism, and Dependencies

> [!abstract] Core Mental Model
> - **A model emitting multiple tool calls in one turn ≠ permission to blindly `asyncio.gather()` everything**: parallel tool calling is only a batched *proposal*. Which calls fan out concurrently, which run serially, and which require unified plan approval must be decided deterministically by the host DAG and resource locks.
> - **Fan out reads under a semaphore; serialize writes by default**: concurrent mutations against the same entity cause lost updates, and unbounded read fan-outs blow downstream pools and rate limits.
> - **Never `zip()` results by array position—correlate strictly by `(response_id, call_id)`**: concurrent completions finish out of order; missing, duplicate, or mismatched call IDs must fail closed.
> - **Cross-service workflows have no free ACID rollback—compensations themselves must be idempotent**: define `all`, `best_effort`, and `first_success` join semantics explicitly alongside partial-success recovery paths.

## Problem & Intuition: Why Blindly Parallelizing Every Batch Corrupts Data

Modern frontier APIs (OpenAI Responses, Anthropic Messages, Gemini Interactions) emit multiple parallel tool calls in a single turn. For **five independent read-only inventory or doc lookups**, bounded parallelism cuts latency from 2 seconds (5 × 400 ms) down to ~450 ms.

Throwing every emitted call blindly into `asyncio.gather()`, however, immediately triggers three classic failures:
1. **Hidden data dependencies**: the model emits `create_order` and `send_order_confirmation(order_id="PENDING_ORDER_ID")` in the same turn—running them simultaneously either crashes or sends junk.
2. **Write races and lost updates**: emitting `apply_coupon(ORD-1, "C10")` and `apply_coupon(ORD-1, "C20")` concurrently lets both read the same balance and overwrite each other.
3. **Unbounded fan-out storms**: a model emitting 40 search calls in one turn saturates DB pools and trips upstream 429s, making tail latency worse than bounded concurrency.

## Architecture & Mechanism: From Batched Proposals to a Controlled DAG

```mermaid
flowchart TD
    BATCH["Model Proposes N Tool Calls in One Turn (Distinct call_ids)"] --> CLASS["Host Authz + Read/Write Classification + Resource Analysis"]
    CLASS --> SPLIT{"All Read-Only & Dependency-Free?"}
    SPLIT -- "Yes (Pure Read Fan-Out)" --> FAN["Bounded Concurrency (Semaphore + Batch Deadline)"]
    SPLIT -- "No (Writes or Dependencies)" --> DAG["Explicit DAG / Per-Resource Serial Queue"]
    DAG --> R1["Batch 1 Parallel Reads: lookup_customer & check_inventory"]
    R1 --> APPR["Unified Plan Preview Approval (Pins Full Write Arg Digests)"]
    APPR --> W1["Serial Write 1: create_order (Idempotency Key + Optimistic Lock)"]
    W1 -- "Success" --> W2["Write 2: send_confirmation"]
    W1 -- "Charge/Reserve Failure" --> COMP["Idempotent Reverse Compensation / Human Ticket"]
    FAN --> JOIN["Return Correlated Results by (response_id, call_id)"]
    W2 --> JOIN
    COMP --> JOIN
```

### 1. Four Join Semantics

| Join Policy | When to Use | Failure Behavior |
| --- | --- | --- |
| **`all`** | Mandatory pre-checks (customer + inventory must both pass before order creation) | Any failure aborts downstream writes while still returning every call's outcome by `call_id` |
| **`best_effort`** | Independent multi-source search or gathering | Return all succeeded items plus explicit structured errors for missing branches |
| **`first_success`** | Racing equivalent read replicas | Cancel remaining tasks once the first valid response arrives and log the winner |
| **`quorum`** | Multi-source cross-verification | Proceed only when a predefined agreement threshold is met; otherwise surface `conflict` |

### 2. Provider Parallel-Calling Boundaries (Dec 2026 Baseline)

- **OpenAI Responses**: permits multiple `function_call` items per turn by default; pass `parallel_tool_calls=False` when strict single-step sequencing or approvals are required. Always verify current docs for interactions with built-in tools or fine-tuned models.
- **Anthropic Messages**: may return multiple `tool_use` blocks in one turn; **all matching `tool_result` blocks must appear at the start of the immediately following `user` message**, each bound by `tool_use_id`.
- **Gemini Interactions v1**: supports parallel and compositional calls where each `function_call` step carries an independent `id` matched back via `call_id`.

**Core rule**: provider flags control only whether the model may *propose* multiple calls at once—they never replace host scheduling, concurrency caps, locks, or approvals.

### 3. Unified Plan Approvals and Partial-Success Compensation

Never approve a vague "place order" intent while letting later turns add recipients or mutate amounts. Generate a **unified plan preview bound to exact argument digests**:

```text
Pending Approval Plan (plan_digest=a94f..., TTL 5 min):
1. create_order: item=SKU-A x 2, amount=$200.00
2. apply_coupon: code=C10 (-$10.00)
3. send_confirmation: to=user@example.com
```

Because distributed services lack a single ACID transaction, define four explicit partial-success outcomes up front:
- **Continue (`PARTIAL_SUCCESS`)**: order succeeded while email failed -> keep the order and retry email via a durable outbox;
- **Compensate (Saga)**: order created but payment/reservation failed -> run an **idempotent** `cancel_order` action;
- **Human remediation**: compensation itself failed -> route to dead-letter alerts and an operator ticket;
- **Defer irreversible actions**: put emails, SMS, and external payouts at the very tail of the DAG.

## Concrete Engineering Practice: Bounded Read Fan-Out & Strict Correlation

This Python 3.12+ scheduler combines an `asyncio.Semaphore`, a shared monotonic deadline, strict write serialization, and exact `(response_id, call_id)` completeness checks:

```python
from __future__ import annotations

import asyncio
from dataclasses import dataclass
import time
from typing import Any, Awaitable, Callable


@dataclass(frozen=True, slots=True)
class AuthorizedToolCall:
    response_id: str
    call_id: str
    tool_name: str
    args: dict[str, Any]
    is_read_only: bool
    resource_key: str | None = None


@dataclass(frozen=True, slots=True)
class ToolCallOutcome:
    response_id: str
    call_id: str
    ok: bool
    payload: dict[str, Any]


ToolExecutor = Callable[[AuthorizedToolCall], Awaitable[dict[str, Any]]]


async def execute_tool_batch(
    calls: list[AuthorizedToolCall],
    *,
    executor: ToolExecutor,
    max_read_concurrency: int = 4,
    batch_deadline_s: float = 10.0,
) -> dict[tuple[str, str], ToolCallOutcome]:
    """Fan out read-only calls under a semaphore, serialize writes, and bind every result by ID."""
    deadline = time.monotonic() + batch_deadline_s
    results: dict[tuple[str, str], ToolCallOutcome] = {}

    read_calls = [c for c in calls if c.is_read_only]
    write_calls = [c for c in calls if not c.is_read_only]

    # 1. Bounded parallel execution for independent read-only calls
    sem = asyncio.Semaphore(max_read_concurrency)

    async def run_one(call: AuthorizedToolCall) -> None:
        key = (call.response_id, call.call_id)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            results[key] = ToolCallOutcome(
                call.response_id, call.call_id, False, {"error_code": "BATCH_DEADLINE_EXCEEDED"}
            )
            return
        async with sem:
            try:
                async with asyncio.timeout(max(0.05, deadline - time.monotonic())):
                    data = await executor(call)
                results[key] = ToolCallOutcome(call.response_id, call.call_id, True, data)
            except TimeoutError:
                results[key] = ToolCallOutcome(
                    call.response_id, call.call_id, False, {"error_code": "TOOL_TIMEOUT"}
                )
            except Exception as exc:
                results[key] = ToolCallOutcome(
                    call.response_id, call.call_id, False, {"error_code": type(exc).__name__}
                )

    if read_calls:
        await asyncio.gather(*(run_one(c) for c in read_calls))

    # 2. Strict sequential execution for write calls to prevent concurrent write races
    for call in write_calls:
        await run_one(call)

    # 3. Completeness invariant: every proposed call maps 1:1 to a keyed outcome
    expected_keys = {(c.response_id, c.call_id) for c in calls}
    if set(results.keys()) != expected_keys:
        raise RuntimeError("Result-set correlation invariant violated")
    return results
```

In Lesson 07's `tool_dispatcher.py`, `validate_result_set()` enforces this invariant even further by keying on `(provider_response_id, call_id)` and recomputing operation, principal, contract revision, and `call_binding_sha256`—allowing out-of-order completion while rejecting missing, duplicate, or swapped audit identities.

## Engineering Tradeoffs & Common Pitfalls

| Dimension | Blind `asyncio.gather` Everything | Read Parallelism + Serial Writes | Force Serial (`parallel_tool_calls=False`) |
| --- | --- | --- | --- |
| **Latency** | Looks fast until 429s & tail stalls hit | Fast reads, consistent writes | Slower on multi-lookup turns |
| **Write safety** | Poor (lost updates, out-of-order mutations) | High (paired with `If-Match` / idempotency) | Highest (best for high-risk single-step ops) |
| **Complexity** | Lowest | Moderate (recommended production default) | Low |

**Common Pitfalls**:
- **Positional `zip()` correlation**: concurrent tasks finish out of order; positional pairing silently hands Order A's inventory count back as Order B's result.
- **Uncoordinated per-branch retries**: 10 parallel branches hitting 429 and retrying independently multiply load into a storm—enforce one shared `batch_deadline_s` and concurrency cap.
- **Treating compensation as magic `ROLLBACK`**: cancelling an order or refunding points is itself a network write that can fail or time out, requiring its own idempotency key, reconciliation, and escalation path.

## Self-Check Exercises

1. **When a model proposes two tool calls in the same turn, what five conditions must hold before the host executes them concurrently?**
   <details><summary>Show Reference Answer & Explanation</summary>
   All five must hold: (1) zero data dependency between call A's output and call B's input; (2) no shared-resource write race (ideally both read-only, or disjoint resources with concurrency guards); (3) independent authn/authz and approval clearance for each call; (4) an explicit join failure policy (`all` vs. `best_effort`); and (5) bounded concurrency (`Semaphore`) plus a shared batch deadline protecting downstream quotas.
   </details>

2. **How do `all` and `best_effort` join policies differ in user-visible semantics and downstream flow?**
   <details><summary>Show Reference Answer & Explanation</summary>
   `all` treats every branch as mandatory—if any check fails (e.g., customer lookup or inventory check), downstream writes abort cleanly while returning structured errors per `call_id`. `best_effort` suits independent read sources (e.g., searching three document stores): succeeded results flow forward alongside explicit missing-source errors so the model can answer honestly with declared coverage bounds.
   </details>

3. **Why is cross-service compensation fundamentally different from a database `ROLLBACK`?**
   <details><summary>Show Reference Answer & Explanation</summary>
   A database `ROLLBACK` atomically erases uncommitted changes inside one transaction engine before any outside reader observes them. In cross-service tool calling, earlier steps have already committed externally: irreversible actions (sent emails) cannot be undone, while reversible ones require emitting a *new* offsetting write that can itself fail or time out—demanding idempotency keys and human fallback tickets.
   </details>

4. **What is the boundary between a provider's `parallel_tool_calls` parameter and the host application's concurrency scheduler?**
   <details><summary>Show Reference Answer & Explanation</summary>
   `parallel_tool_calls` governs only whether the model is permitted to *propose* multiple calls in one inference turn. How those proposals actually run—parallel read fan-out, staged DAG batches, serialized writes, or paused awaiting approval—is controlled exclusively by the host scheduler based on resource safety and budgets.
   </details>

5. **Why must human approval for a multi-write flow ("create order + apply coupon + send email") bind a complete plan digest rather than a loose "approve order" toggle?**
   <details><summary>Show Reference Answer & Explanation</summary>
   An unbound intent approval allows later turns—or indirect prompt injections—to alter quantities, stack unauthorized coupons, or redirect confirmation emails to an attacker's address. Binding exact normalized parameters and a plan revision with a TTL ensures executed writes match the exact preview approved by the human.
   </details>

## Next Step

Continue to [[tool-calling/05-results-errors-and-untrusted-data|Results, Errors, and Untrusted Data]] to master `model_result` vs. `protected_audit` dual projections, per-tool output schemas, triple digest binding, and indirect prompt-injection defenses.

## Verified References

- [OpenAI API: Parallel function calling](https://developers.openai.com/api/docs/guides/function-calling#parallel-function-calling)
- [Anthropic: Handle tool calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)
- [Google AI: Function calling with the Gemini API](https://ai.google.dev/gemini-api/docs/function-calling)
