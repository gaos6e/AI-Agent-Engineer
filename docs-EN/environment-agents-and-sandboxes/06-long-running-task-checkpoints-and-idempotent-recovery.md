---
title: "Long-Running Task Checkpoints and Idempotent Recovery"
aliases:
  - Environment Agent Recovery
  - Checkpoints and Idempotent Recovery
tags:
  - environment-agent
  - checkpoint
  - idempotency
difficulty: advanced
estimated_minutes: 55
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 环境型Agent与沙箱/06-长任务检查点与幂等恢复.md
translation_source_hash: fb35d094661da0ae2d79cea0d5b5993e2ec7418699d8208c2531048203130f69
translation_route: zh-CN/环境型Agent与沙箱/06-长任务检查点与幂等恢复
translation_default_route: zh-CN/环境型Agent与沙箱/06-长任务检查点与幂等恢复
---

# Long-Running Task Checkpoints and Idempotent Recovery

> [!abstract] Core Mental Model
> - **Chat transcripts are never checkpoints**: conversation history cannot prove whether an external write committed, nor does it preserve signed approvals, policy versions, consumed nonces, environment fingerprints, or authoritative receipts—replaying prose causes double writes and corruption.
> - **HMAC proves integrity, not freshness; monotonic high-water marks stop rollbacks, and leases stop split-brain writes**: an attacker or faulty backup can replay an older validly signed checkpoint—defend freshness with an external monotonic generation store and concurrent ownership with leases plus fencing tokens.
> - **Never silently discard a receipt conflict**: when an `idempotency_key` maps to a different `intent_digest` than expected, freeze immediately into `needs_review`, preserve full evidence, and proceed only on a signed human `replan` or `abort` decision.

## Problem and Intuition: The 50-Millisecond Crash Window That Breaks Naive Agents

Long-running environment agents routinely endure Kubernetes pod evictions, browser crashes, flaky network timeouts, and overnight approval pauses.

The nastiest bug hides in a 50-millisecond **Crash Window**:
> `t = 12.01s`: The sandbox adapter commits a write (charging a card or publishing a change) to the external backend.
> `t = 12.04s`: 30 milliseconds before the runtime persists that receipt to its local checkpoint, the container gets OOM-killed.

When a fresh worker restarts from the prior checkpoint (which has no receipt), blindly retrying commits the mutation twice; blindly skipping stalls the workflow forever. Solving this reliably requires combining **pre-write pending intents, adapter-authoritative idempotency reconciliation, HMAC-authenticated checkpoints, external monotonic high-water marks, and a conflict-freeze state machine**.

## Architecture and Core Recovery Mechanics

### 1. Minimum Control-Plane Payload of a Durable Checkpoint

A recoverable checkpoint captures deterministic control state—never just LLM chat messages:

- **Identity & policy fingerprints**: `run_id`, external `task_id/version`, `policy_version`, permission/path/test allowlist digests, explicit `phase`, and `stop_reason`;
- **Budgets & cursors**: consumed `proposal_count`, `step_count`, wall-clock time, and cost tallies;
- **Environment anchors**: `environment_instance_id`, `state_fingerprint`, `adapter_generation`, and last observation version;
- **Pending write & signed evidence**: active `pending_intent` (normalized `intent_digest`, risk, pre-state), full signed approval evidence, and consumed approval/reviewer nonces;
- **Authoritative ledger**: committed `(idempotency_key, intent_digest)` pairs, full external receipt fingerprints (namespace, version, ID, result), and version-matched verifier evidence.

### 2. Four Crash Windows and Deterministic Recovery Actions

| Crash Point | Known Ground Truth | Deterministic Recovery Action |
| --- | --- | --- |
| **Before model proposal** | Prior checkpoint intact and matches env fingerprint | Re-observe live environment and continue planning |
| **After `pending_intent` persisted, before adapter call** | Persisted intent and idempotency key; no external write yet | Re-check approval freshness, then execute once with original `idempotency_key` |
| **After external write committed, before local receipt saved** | Ambiguous window (`OUTCOME_UNKNOWN`) | **Never retry blindly!** Query adapter by `idempotency_key`: matching intent → reconcile & reuse receipt; missing → execute once; different intent → freeze in `needs_review` |
| **After receipt saved, before state transition flushed** | Authoritative commit proof already recorded | Replay deterministic state transition with zero extra side effects |

### 3. Triple Defense: Anti-Tamper, Anti-Rollback, and Anti-Split-Brain

1. **HMAC-SHA256 authentication (anti-tamper)**: plain SHA-256 detects random bit rot, not tampering—an attacker simply recomputes the hash. Sign checkpoints with a key held strictly outside the checkpoint payload and verify external scenario/policy fingerprints on load.
2. **External monotonic generation store (anti-rollback)**: **a valid HMAC proves authenticity, not freshness.** An older snapshot still passes HMAC verification! Our lab keeps an external `CheckpointGenerationStore`, strictly validating schema, cross-object invariants, and JSON serializability *before* advancing the high-water mark, and rejecting any recovery whose generation does not match the high-water mark verbatim. Production systems must persist checkpoint blobs and high-water-mark CAS updates atomically.
3. **Concurrent recovery leases + fencing tokens (anti-split-brain)**: an external high-water mark prevents stale snapshot rollbacks, not two simultaneously spawned recovery workers racing on the same task. Adopt [[agent-core/05-long-running-agent-checkpoints-recovery-and-idempotency|Agent Core's lease and fencing model]]: persist `(owner_worker, lease_version, expires_at)` and pass a monotonic fencing token on every checkpoint commit and conditional adapter write so deposed workers get rejected cleanly.

> [!warning] In-Memory Synchronous Stub vs. Async Production Adapters
> In our offline `environment_runtime.py`, the in-memory `Sandbox` is a trusted synchronous stub, so matching post-state + matching adapter receipt suffices to prove the runtime committed the write before expiry. Real async or multi-caller adapters must embed **approval fingerprints, trusted commit timestamps, and business object IDs** inside authoritative receipts and enforce expiry on the adapter side—routing missing or late-timestamp receipts to human review.

### 4. The `needs_review` Conflict-Freeze and Human Reconciliation FSM

If querying the adapter by `idempotency_key` returns an authoritative receipt with a **different `intent_digest`** (key collision, cross-wiring, or parameter drift), never drop the pending intent and keep going! Freeze into **`needs_review`**:

```mermaid
stateDiagram-v2
    [*] --> Running
    Running --> Pending: "Write passes contract gate -> persist pending intent"
    Pending --> Running: "No adapter receipt -> execute once with original key"
    Pending --> Running: "Same key & same intent -> reconcile and reuse receipt"
    Pending --> NeedsReview: "Same key & different intent -> freeze and preserve evidence"
    NeedsReview --> Running: "Trusted reviewer signs replan -> quarantine old key & re-observe"
    NeedsReview --> Failed: "Trusted reviewer signs abort -> seal evidence & terminate safely"
    NeedsReview --> NeedsReview: "Unknown signer / tampered sig / receipt drift -> remain frozen"
```

Two strict invariants guard human reconciliation:
- **`replan` does not "pick a winner"**: it quarantines the conflicting `idempotency_key`, seals pending intent + conflicting receipt fingerprint + signed human decision inside a review case, and returns to `Running` requiring fresh observation and a new idempotency key;
- **TOCTOU re-read before consuming decision**: right before applying a signed `replan` or `abort`, the runtime re-reads the adapter's authoritative receipt—any drift across namespace, version, receipt ID, digest, or result keeps the run frozen.

## Concrete Code: Adapter-Authoritative Reconciliation Guard

This Python 3.12+ reconciler treats the adapter receipt as the sole source of truth and fails closed on any cache/adapter divergence or intent collision:

```python
from dataclasses import dataclass
from typing import Literal

ReconcileOutcome = Literal["execute_fresh", "replay_verified", "freeze_needs_review"]

@dataclass(frozen=True)
class AdapterReceipt:
    namespace: str
    version: int
    receipt_id: str
    idempotency_key: str
    intent_digest: str
    result_digest: str

def reconcile_pending_write(
    *,
    idempotency_key: str,
    expected_intent_digest: str,
    adapter_receipt: AdapterReceipt | None,
    cached_receipt: AdapterReceipt | None,
) -> tuple[ReconcileOutcome, AdapterReceipt | None]:
    """Treat the adapter receipt as authoritative; never let stale cache mask drift or conflict."""
    if adapter_receipt is None:
        if cached_receipt is not None:
            # Severe anomaly: runtime cache claims success while authoritative adapter has no record
            raise RuntimeError("Cache/adapter drift: runtime cache has receipt missing from adapter")
        return "execute_fresh", None

    if cached_receipt is not None and cached_receipt != adapter_receipt:
        # Any field mismatch (namespace/version/id/intent/result) fails closed
        raise RuntimeError("Cache/adapter drift: cached receipt diverges from authoritative adapter receipt")

    if adapter_receipt.idempotency_key != idempotency_key:
        raise RuntimeError("Adapter returned receipt for a mismatched idempotency_key")

    if adapter_receipt.intent_digest != expected_intent_digest:
        # Same key, different intent -> preserve pending intent and freeze in needs_review
        return "freeze_needs_review", adapter_receipt

    return "replay_verified", adapter_receipt
```

If local cache was lost on crash while the adapter holds a matching authoritative receipt, reconciliation rebuilds safely; if the adapter is missing a cached receipt or any field drifted, execution fails closed instead of faking `replayed=True`.

## Engineering Tradeoffs and Common Pitfalls

| Failure Mode | Why It Hurts | Reliable Defense |
| --- | --- | --- |
| Generating fresh random `uuid4()` keys on every retry | Destroys idempotency; every timeout causes duplicate mutations | Derive deterministic keys from `(run_id, step_intent)` and persist with `pending_intent` pre-call |
| Accepting any checkpoint with a valid HMAC | Enables rollback attacks replaying consumed nonces and executed writes | Enforce an external monotonic generation store with atomic CAS |
| Advancing high-water mark before validating state | Corrupt state bricks the last good checkpoint permanently | Validate schema, cross-object invariants, and JSON serializability *before* advancing generation |
| Treating wall-clock-expired approvals as corrupted checkpoints | Locks operators out of audit traces and pending evidence | Authenticate and load expired evidence while keeping execution frozen until a fresh exact approval arrives |

## Self-Check

1. If every checkpoint is already signed with an external-key HMAC-SHA256, why do you still need an external monotonic high-water mark (`CheckpointGenerationStore`)?

<details>
<summary>Show Reference Answer & Explanation</summary>

HMAC guarantees **authenticity and integrity**, not **freshness**. Overwriting disk with a valid checkpoint captured 10 minutes earlier (a rollback attack) still passes HMAC verification and can replay consumed nonces or previously executed writes. Requiring recovered checkpoints to match an external monotonic high-water mark eliminates rollback replays.

</details>

2. During crash recovery, the adapter returns an existing receipt for `idempotency_key="pay-42"`, but its `intent_digest` differs from the pending action's `intent_digest`. Why must the runtime freeze in `needs_review` instead of logging an error, popping the pending action, and continuing?

<details>
<summary>Show Reference Answer & Explanation</summary>

A same-key/different-intent conflict indicates a severe discrepancy (key reuse bug, upstream cross-wiring, parameter drift, or corruption) that automated code cannot safely resolve. Dropping the pending action destroys audit evidence and risks executing follow-up writes on broken state. Freezing in `needs_review` seals all three artifacts until a trusted human reviewer signs `replan` (quarantining the old key) or `abort`.

</details>

3. When recovery loads a pending write whose approval passed its wall-clock deadline (`expires_at_unix_ms`), why should the runtime neither reject the checkpoint as corrupted nor auto-execute the pending write?

<details>
<summary>Show Reference Answer & Explanation</summary>

Wall-clock expiration is a normal operational timeout (e.g., an overnight approval pause), not tampering—operators must be able to inspect the authenticated trace, receipts, and pending intent. Yet executing after expiry violates short-lived approval guarantees because external state may have shifted. Loading historical evidence while freezing execution until a fresh exact approval arrives preserves both auditability and safety.

</details>

4. Why isn't an external monotonic generation store alone enough to prevent duplicate external writes if two recovery workers boot simultaneously? What must production systems add?

<details>
<summary>Show Reference Answer & Explanation</summary>

Both workers can read the same latest generation concurrently and both fire mutating requests against the external adapter before either attempts a CAS checkpoint update—the slower worker's checkpoint fails, but the second side effect already committed! Production deployments add **distributed leases with monotonic fencing tokens** (see [[agent-core/05-long-running-agent-checkpoints-recovery-and-idempotency|Agent Core: Lease and Concurrent Recovery]]) passed directly to conditional adapter writes alongside deterministic idempotency keys.

</details>

## Next Step

Finish the course in [[environment-agents-and-sandboxes/07-environment-evaluation-and-integrated-project|Environment Evaluation and Integrated Project]], mastering `Pass@k` vs. `Pass^k`, five-dimensional control-plane scorecards, and running [[environment-agents-and-sandboxes/examples/environment_runtime.py|environment_runtime.py]] with all 103 regression tests.

## Verified References

All sources below are primary papers or companion lessons verified on `2026-12-04`.

- [[agent-core/05-long-running-agent-checkpoints-recovery-and-idempotency|Agent Core: Long-Running Checkpoints, Recovery, and Idempotency]]
- Xie et al., [OSWorld (arXiv:2404.07972)](https://arxiv.org/abs/2404.07972)
- [SWE-bench Official Evaluation Harness](https://github.com/SWE-bench/SWE-bench)
