---
title: "Task Delegation Contracts, Shared State, and Conflict Resolution"
tags:
  - multi-agent
  - delegation-contract
  - shared-state
  - conflict-resolution
  - idempotency
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 多Agent协作与互操作协议/03-任务委派合同共享状态与冲突消解.md
translation_source_hash: 0c54b8868e197ce25a7b6ea23b19af0254920bc808f67dc76d8d02857f634617
translation_route: zh-CN/多Agent协作与互操作协议/03-任务委派合同共享状态与冲突消解
translation_default_route: zh-CN/多Agent协作与互操作协议/03-任务委派合同共享状态与冲突消解
---

# Task Delegation Contracts, Shared State, and Conflict Resolution

> [!abstract] Core Mental Model
> - **A natural-language prompt is not a delegation contract**: telling a subagent "look into Q3 risk and write a brief" invites scope creep, privilege overreach, and unverifiable prose; production delegation specifies explicit goals, capability allowlists, budget slices, output schemas, idempotency keys, and acceptance evidence.
> - **Chat transcripts must never serve as shared authoritative state**: agents coordinate over a versioned state machine (`state_version` + append-only event log), with defensive deep copies isolating stored payloads from in-memory mutation.
> - **When two conflicting results arrive under the same idempotency key, neither "first wins" nor "last wins" is safe**: conflict proves semantic ambiguity—immediately withhold the public result, preserve both payloads with digests, and escalate to `needs_review`.

## Why Informal Multi-Agent Delegation Breaks in Production

Handing a vague verbal instruction to a teammate—"clean up the users table"—without specifying which table, whether hard deletes are allowed, or how to verify completion is a recipe for an outage. In multi-agent systems, informal delegation fails even faster:
- **Scope creep**: a lead agent asks `Researcher` to check vendor compliance without narrowing tools or step limits, and `Researcher` sends an unapproved external email.
- **Silent overwrites (lost updates)**: `Worker A` times out, the coordinator retries on `Worker B` which returns "approve \$1,200," and 30 seconds later `Worker A`'s delayed receipt returns "approve \$1,800." A naive Python `dict` silently overwrites the first decision.
- **Downstream pollution**: an upstream task fails or conflicts, yet a downstream writer reads stale partial data and emails conflicting numbers to a customer.

The cure comes straight from distributed systems engineering: **typed delegation contracts, versioned state transitions, and fail-closed conflict escalation**.

## Delegation Lifecycle and Conflict Escalation State Machine

```mermaid
stateDiagram-v2
    [*] --> pending: "Create delegated task (owner / capability / requires)"
    pending --> running: "Dependencies succeeded and capability verified"
    pending --> blocked: "Any dependency entered failed / denied / blocked / needs_review"
    running --> pending: "transient_error and attempts < max_attempts"
    running --> succeeded: "First valid result accepted (idempotency_key + digest)"
    running --> failed: "permanent_error or retry budget exhausted"
    running --> denied: "Missing capability or policy deny"
    succeeded --> needs_review: "Same idempotency_key delivered conflicting payload digest!"
    needs_review --> [*]: "Withhold public result, preserve both payloads, escalate to human"
```

Pay special attention to the **`succeeded --> needs_review`** transition (implemented directly in Lesson 08's `collaboration_simulator.py`). Why can an already-succeeded task escalate? Because a delayed receipt sharing the exact same `(task_id, idempotency_key)` with a **different payload digest** proves the underlying intent is ambiguous. Continuing to expose the earlier answer as trustworthy is dangerous—the coordinator must set `result = None`, mark `result_trust = "conflicted"`, retain both payloads for audit, and transition all pending dependents to `blocked`.

### 1. Seven Mandatory Fields of a Delegation Contract

| Field | Engineering Purpose | Failure Mode When Missing |
| --- | --- | --- |
| `task_id` & `idempotency_key` | Uniquely identifies the delegated intent for replay and conflict detection | Retries double-apply or overwrite sibling work |
| `owner` & `required_capability` | Binds least-privilege role enforcement checked by runtime before execution | Read-only researcher invokes a privileged write tool |
| `input_brief` & `artifact_refs` | Scoped structured inputs and read-only references (not raw chat history) | Context bloat and irrelevant-history distraction |
| `output_schema` | Strict Pydantic / JSON Schema contract for deliverables | Free-form prose breaks downstream parsers |
| `budget_slice` | Subtask cap on steps, tokens, and timeout (strict subset of parent budget) | One looping subagent drains the global budget |
| `acceptance_criteria` | Objective completion checks (e.g., $\ge 2$ grounded evidence IDs) | Subagent fabricates "done" without proof |
| `escalation_policy` | Explicit fallback on block, low confidence, or conflict | Silent failure or indefinite hang |

### 2. Three Rules for Authoritative Shared State

1. **Single transition authority**: workers never mutate shared state directly; every change passes through `_transition(task_id, old, new)` checking an explicit transition allowlist and bumping `state_version`.
2. **Separate payload from trust**: track `result_trust: Literal["none", "accepted", "conflicted"]` alongside `result` so downstream consumers can never mistake conflicted or draft artifacts for accepted ground truth.
3. **Defensive deep copies**: `deepcopy` payloads both on write and on read so an in-process worker cannot mutate an already-accepted receipt after the fact.

### 3. Three-Tier Conflict Resolution Ladder

- **Tier 1 — Deterministic Verifier Wins**: when two coding workers propose different patches, run the test suite and benchmark; when two analysts report conflicting totals, prefer the result backed by a verifiable SQL receipt.
- **Tier 2 — Fail-Closed Freeze (`needs_review`)**: when the same idempotency key produces conflicting business decisions or financial figures, **never auto-merge**—withhold public output and escalate with side-by-side evidence.
- **Tier 3 — Conservative Voting / Veto**: appropriate only for subjective assessments or safety checks where no deterministic oracle exists (e.g., 3 security reviewers with a single-veto block rule).

## Practical Code: Typed Delegation Contract & Conflict-Freezing Coordinator

```python
import hashlib
import json
from copy import deepcopy
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, Field


class DelegationContract(BaseModel):
    task_id: str = Field(min_length=1, max_length=64)
    owner_role: str = Field(min_length=1)
    required_capability: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)
    max_steps: int = Field(ge=1, le=20)
    timeout_seconds: float = Field(gt=0.0, le=300.0)
    input_brief: dict[str, Any]
    required_output_keys: tuple[str, ...] = ("summary", "evidence_ids")


def strict_payload_digest(payload: Any) -> str:
    """Canonical SHA-256 digest rejecting non-standard JSON floats (NaN/Infinity)."""
    canonical = json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@dataclass
class TaskRecord:
    contract: DelegationContract
    state: Literal["pending", "running", "succeeded", "needs_review", "denied"] = "pending"
    state_version: int = 0
    result: dict[str, Any] | None = None
    result_trust: Literal["none", "accepted", "conflicted"] = "none"
    conflicts: list[dict[str, Any]] = field(default_factory=list)


class ContractCoordinator:
    def __init__(self, role_capabilities: dict[str, set[str]]) -> None:
        self.role_capabilities = role_capabilities
        self.records: dict[str, TaskRecord] = {}
        self._accepted_by_key: dict[tuple[str, str], tuple[str, dict[str, Any]]] = {}

    def dispatch(self, contract: DelegationContract) -> TaskRecord:
        caps = self.role_capabilities.get(contract.owner_role, set())
        rec = TaskRecord(contract=contract)
        if contract.required_capability not in caps:
            rec.state = "denied"
            rec.state_version += 1
        else:
            rec.state = "running"
            rec.state_version += 1
        self.records[contract.task_id] = rec
        return rec

    def submit_result(self, task_id: str, idempotency_key: str, payload: dict[str, Any]) -> str:
        rec = self.records[task_id]
        missing = [k for k in rec.contract.required_output_keys if k not in payload]
        if missing:
            raise ValueError(f"Task {task_id!r} result missing required keys: {missing}")

        digest = strict_payload_digest(payload)
        scope = (task_id, idempotency_key)

        if scope in self._accepted_by_key:
            prev_digest, prev_payload = self._accepted_by_key[scope]
            if prev_digest == digest:
                return "duplicate_ignored"  # Identical redelivery -> safe no-op

            # Same key + different payload -> withhold public answer and escalate!
            rec.conflicts.append(
                {
                    "idempotency_key": idempotency_key,
                    "accepted_digest": prev_digest,
                    "accepted_payload": deepcopy(prev_payload),
                    "received_digest": digest,
                    "received_payload": deepcopy(payload),
                }
            )
            rec.result = None
            rec.result_trust = "conflicted"
            rec.state = "needs_review"
            rec.state_version += 1
            return "conflict_escalated"

        if rec.state != "running":
            raise ValueError(f"Cannot accept result while task {task_id!r} is {rec.state}")

        self._accepted_by_key[scope] = (digest, deepcopy(payload))
        rec.result = deepcopy(payload)
        rec.result_trust = "accepted"
        rec.state = "succeeded"
        rec.state_version += 1
        return "accepted"
```

### Cross-Platform Verification of Key-Order-Invariant Digests

```bash
# macOS / Linux (Bash)
python3 -B -c "
import hashlib, json
d1 = hashlib.sha256(json.dumps({'b': 2, 'a': 1}, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()
d2 = hashlib.sha256(json.dumps({'a': 1, 'b': 2}, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()
assert d1 == d2
print('Key-order-invariant digest verified:', d1[:16])
"
```

```powershell
# Windows (PowerShell)
python -B -c "
import hashlib, json
d1 = hashlib.sha256(json.dumps({'b': 2, 'a': 1}, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()
d2 = hashlib.sha256(json.dumps({'a': 1, 'b': 2}, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()
assert d1 == d2
print('Key-order-invariant digest verified:', d1[:16])
"
```

## Shared-State Strategy Tradeoffs

| Approach | Best Fit | Advantage | Primary Risk |
| --- | --- | --- | --- |
| **Shared raw chat thread** | Throwaway prototypes only | Zero schema setup | Non-atomic writes, drift, token bloat, untestable |
| **Centralized versioned state machine (Recommended)** | Most production multi-agent systems | Clean audit log, optimistic locking, dependency propagation | Requires disciplined schema and task-granularity design |
| **Append-only evidence pool (CRDT-like)** | Parallel read-only researchers collecting citations | Naturally conflict-free under concurrent appends | Works only for monotonic sets, not mutually exclusive decisions |
| **Silent last-write-wins (Anti-pattern)** | Non-critical UI draft cache | Trivial to code | Causes silent financial or policy corruption under retries |

## Self-Check

1. In `ContractCoordinator`, if `task-1` first receives `{"summary": "ok", "evidence_ids": ["E-1"]}` and later receives `{"evidence_ids": ["E-1"], "summary": "ok"}` under the same idempotency key, should that count as a safe duplicate or a conflict? Why?

<details>
<summary>Show Reference Answer & Explanation</summary>

It must count as a **safe duplicate (`duplicate_ignored`)**.

- Under RFC 8259, JSON object key ordering carries no semantic meaning and frequently varies across polyglot services.
- Canonicalizing with `sort_keys=True, separators=(",", ":"), allow_nan=False` treats key-reordered redeliveries as harmless duplicates while catching every real semantic difference.

</details>

2. When a payload conflict occurs on the same idempotency key, why must the coordinator clear `rec.result = None` and transition to `needs_review` instead of keeping the first result and merely logging a warning?

<details>
<summary>Show Reference Answer & Explanation</summary>

A conflicting receipt proves that **the outcome for that intent is genuinely ambiguous**—arriving first does not make a result authoritative (it could have read a stale replica or suffered a race condition).

- Leaving `rec.result` populated allows downstream agents to act on disputed data, compounding an internal inconsistency into irreversible external actions.
- Clearing `rec.result`, marking `result_trust = "conflicted"`, and storing both payloads side by side blocks downstream propagation while giving human reviewers complete forensic evidence.

</details>

3. Why does `strict_payload_digest` explicitly pass `allow_nan=False`?

<details>
<summary>Show Reference Answer & Explanation</summary>

RFC 8259 forbids `NaN` and `Infinity`, yet Python's default `json.dumps` silently emits them. Allowing non-standard floats breaks strict JSON parsers in Go/TypeScript/PostgreSQL JSONB and introduces inconsistent cross-runtime string spellings that corrupt idempotency digests. Rejecting them at the protocol boundary keeps digests portable and deterministic.

</details>

## References

- RFC 8259, *The JavaScript Object Notation (JSON) Data Interchange Format*: https://datatracker.ietf.org/doc/html/rfc8259
- Companion Implementation: [[multi-agent-and-protocols/08-capstone-multi-agent-simulation-and-a2a-validation|08-Capstone: Offline Multi-Agent Simulation & A2A Validation]]
