---
title: "Durable Execution and DAG Orchestration: Temporal, State Machines, and Crash Recovery"
tags:
  - durable-execution
  - temporal
  - dag
  - state-machine
  - crash-recovery
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Agent设计模式与工作流/04-持久执行与DAG编排.md
translation_source_hash: 8dde0e8d86f31563ba3c0330f04f933181bcec694c8aa3d951ce112a9e471674
translation_route: zh-CN/Agent设计模式与工作流/04-持久执行与DAG编排
translation_default_route: zh-CN/Agent设计模式与工作流/04-持久执行与DAG编排
---

# Durable Execution and DAG Orchestration: Temporal, State Machines, and Crash Recovery

> [!abstract] Core Mental Model
> - **In-memory Python coroutines are fragile**: long-running agent tasks routinely span minutes of tool calls or days waiting on human approvals; a single rolling Kubernetes deploy, OOM kill, or network blip erases an in-memory loop.
> - **Durable execution turns program progress into an immutable event log**: whether you build an explicit checkpointed state machine or adopt Temporal/Restate, the core principle is isolating side effects in activities and replaying history to resume at the exact pre-crash line.
> - **DAG orchestration makes dependencies and concurrency auditable data**: validate acyclicity before execution starts, then advance in topological ready batches rather than tangling ad-hoc `await` chains.

## Why `async def run_agent()` Breaks in Real Deployments

Trace a realistic enterprise research-and-publish workflow:
1. Minute 0: fan out five parallel filing analyses (spending \$0.80 in tokens).
2. Minute 2: draft the summary and send an approval card to Legal in Slack.
3. Hour 4: a routine cluster upgrade sends `SIGTERM` to the pod holding your suspended coroutine.
4. Hour 5: Legal clicks "Approve."

If your orchestration lives purely in RAM via `await wait_for_approval()`, two disasters compete: either the approval webhook hits a 404 because no process remembers the coroutine, or the system restarts from scratch—burning another \$0.80 and generating a **different** draft from the one Legal actually approved.

That is why serious 2026 agent platforms converge on two foundations: **Durable Execution** and **Explicit Checkpointed DAG State Machines**.

## Two Durable Execution Architectures: Event Replay vs. Checkpointed State Machines

```mermaid
sequenceDiagram
    participant W as Worker Process
    participant H as Durable Event History
    participant A as Activity (LLM / External API)

    Note over W,H: First execution (before crash)
    W->>A: Execute Activity 1 (LLM draft generation)
    A-->>W: Return Draft D1
    W->>H: Append Activity1Completed(D1)
    W->>H: Append WaitingForSignal(approval)
    Note over W: Pod evicted / OOM crash!

    Note over W,H: 4 hours later, approval arrives on a new Worker
    H-->>W: Replay event history
    Note over W: Skip live call to A; inject cached D1 from history!
    H-->>W: Deliver Signal(approved)
    W->>A: Execute Activity 2 (publish exact Draft D1)
    A-->>W: Return publish receipt
    W->>H: Append WorkflowCompleted
```

### Approach A: Code-as-Workflow Deterministic Replay (Temporal / Restate)

In durable execution engines like Temporal, you write workflows as ordinary async code while strictly enforcing a two-world boundary:
- **Workflow code (deterministic orchestration)**: **never** perform direct network I/O, read `datetime.now()`, generate raw randomness, or call an LLM directly. Every non-deterministic input flows through engine-managed primitives (`workflow.now()`) or activities.
- **Activity code (side-effect boundary)**: actual LLM calls, database writes, and third-party APIs live here, and their inputs and outputs are persisted into the Event History.

When a worker dies and another machine takes over, the engine replays the workflow function from line 1. Whenever it reaches an already-completed activity, **it skips the live API call** and returns the recorded result from history—fast-forwarding straight to the exact pre-crash statement.

> [!warning] The #1 Pitfall of Replay Engines: Non-Determinism Errors
> If you deploy updated code that reorders `activity_a` and `activity_b` while live workflows are paused on approval, or branch on unrecorded randomness (`if random.random() > 0.5:`), the replayed command sequence diverges from the persisted event log and triggers a `NonDeterminismError`. Production deployments must use **workflow versioning / patching** or pin in-flight executions to their original definition version.

### Approach B: Declarative DAG + Explicit Checkpoint Envelopes

If you do not want to operate an external Temporal cluster for a handful of critical pipelines, an **explicit DAG state machine backed by atomic database or file checkpoints** delivers comparable recovery guarantees with zero extra infrastructure (demonstrated directly in Lesson 07's [workflow_engine.py](examples/workflow_engine/workflow_engine.py)).

```mermaid
flowchart TD
    DEF["Declarative DAG Spec (workflow.json)"] --> VALID["Pre-Flight Validation: Field Allowlist + DFS Cycle Check + Fingerprint"]
    VALID --> BATCH["Compute Ready Batch (pending steps whose needs all succeeded)"]
    BATCH --> GATE{"Approval Required?"}
    GATE -- "Yes and not yet granted" --> PAUSE["Persist waiting_approval Envelope (sha256 + definition_fingerprint)"]
    GATE -- "No or approved" --> EXEC["Execute Step (bounded by step and global attempt budgets)"]
    EXEC --> SAVE["Increment state_version + Atomic Checkpoint Persist"]
    SAVE --> DONE{"All Steps Succeeded?"}
    DONE -- "No" --> BATCH
    DONE -- "Yes" --> END["Terminal completed"]
```

Binding `definition_fingerprint` (a SHA-256 hash of the canonical DAG spec) into every checkpoint envelope buys a huge operational safety net: if someone deploys a modified `workflow.json`, resuming an older instance fails closed immediately instead of silently skipping a newly added compliance check.

## Practical Code: Temporal-Style Replay vs. Zero-Dependency DAG Checkpointing

### Example 1: Separating Deterministic Orchestration from Activities (Before / After)

```python
# Before (Anti-pattern): non-deterministic clock & live HTTP inside workflow logic
import datetime
import httpx

async def broken_workflow(order_id: str) -> str:
    # Bug 1: Wall clock changes on every replay.
    ts = datetime.datetime.now().isoformat()
    # Bug 2: Direct network/LLM call re-executes on crash recovery and breaks history replay.
    async with httpx.AsyncClient() as client:
        resp = await client.post("https://api.example.com/summarize", json={"id": order_id, "ts": ts})
    return resp.text
```

```python
# After (Production pattern): deterministic workflow delegating all IO to Activities
from dataclasses import dataclass
from datetime import timedelta
from typing import Any


@dataclass(frozen=True)
class RetryPolicySpec:
    initial_interval: timedelta = timedelta(seconds=2)
    backoff_coefficient: float = 2.0
    maximum_attempts: int = 3
    non_retryable_error_types: tuple[str, ...] = ("PolicyDeniedError", "SchemaValidationError")


class DurableApprovalWorkflow:
    """Deterministic orchestrator: all LLM, DB, and timer work uses durable primitives."""

    def __init__(self) -> None:
        self._decision: str | None = None

    def signal_approval(self, decision: str) -> None:
        self._decision = decision

    async def run(self, ctx: Any, order_id: str) -> dict[str, Any]:
        # 1. Parallel read-only activities; outputs are recorded in Event History
        risk_fut = ctx.execute_activity(
            "run_risk_check",
            order_id,
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicySpec(),
        )
        draft_fut = ctx.execute_activity(
            "generate_llm_brief",
            order_id,
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=RetryPolicySpec(),
        )
        risk, draft = await ctx.gather(risk_fut, draft_fut)

        if not risk["passed"]:
            return {"status": "rejected_auto", "reason": risk["reason"]}

        # 2. Durable pause up to 24 hours with zero worker memory footprint
        approved_in_time = await ctx.wait_condition(
            lambda: self._decision is not None,
            timeout=timedelta(hours=24),
        )
        if not approved_in_time or self._decision != "approve":
            return {"status": "canceled_or_expired"}

        # 3. Idempotent write activity using the exact approved draft
        receipt = await ctx.execute_activity(
            "publish_approved_brief",
            {"order_id": order_id, "draft": draft, "idempotency_key": f"pub:{order_id}:v1"},
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicySpec(),
        )
        return {"status": "completed", "receipt": receipt}
```

### Example 2: Pre-Flight DAG Cycle Detection & Atomic Checkpoint Persistence

When writing a lightweight in-house state machine, two primitives are non-negotiable: **3-color DFS cycle detection** before launch, and **atomic write-and-replace checkpointing** so a mid-write crash never leaves half-written JSON on disk:

```python
import hashlib
import json
import os
from pathlib import Path
from typing import Any


def assert_dag_acyclic(dependencies: dict[str, tuple[str, ...]]) -> None:
    """3-color DFS rejects circular dependencies before any side effect runs."""
    visiting: set[str] = set()  # Gray: active recursion stack
    visited: set[str] = set()   # Black: verified acyclic

    def dfs(node: str) -> None:
        if node in visiting:
            raise ValueError(f"DAG contains a dependency cycle involving '{node}'")
        if node in visited:
            return
        visiting.add(node)
        for dep in dependencies[node]:
            if dep not in dependencies:
                raise ValueError(f"Step '{node}' depends on unknown step '{dep}'")
            dfs(dep)
        visiting.remove(node)
        visited.add(node)

    for step in dependencies:
        dfs(step)


def save_atomic_checkpoint(path: Path, state: dict[str, Any], def_fingerprint: str) -> None:
    """Write temp file + fsync + atomic os.replace to prevent torn JSON checkpoints."""
    canonical = json.dumps(state, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    envelope = {
        "schema_version": 1,
        "definition_fingerprint": def_fingerprint,
        "payload": state,
        "sha256": hashlib.sha256(canonical.encode("utf-8")).hexdigest(),
    }
    tmp = path.with_name(f"{path.name}.tmp")
    path.parent.mkdir(parents=True, exist_ok=True)
    with tmp.open("w", encoding="utf-8") as fh:
        fh.write(json.dumps(envelope, ensure_ascii=False, indent=2) + "\n")
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)
```

### Cross-Platform Ready-Batch Sanity Check

```bash
# macOS / Linux (Bash)
python3 -B -c "
deps = {'validate': (), 'inventory': ('validate',), 'risk': ('validate',), 'charge': ('inventory', 'risk')}
done = {'validate'}
ready = [k for k, v in deps.items() if k not in done and all(d in done for d in v)]
print('Ready parallel batch after validate:', ready)
"
```

```powershell
# Windows (PowerShell)
python -B -c "
deps = {'validate': (), 'inventory': ('validate',), 'risk': ('validate',), 'charge': ('inventory', 'risk')}
done = {'validate'}
ready = [k for k, v in deps.items() if k not in done and all(d in done for d in v)]
print('Ready parallel batch after validate:', ready)
"
```

## Comparing Durable Orchestration Options

| Criterion | Explicit State Machine + PostgreSQL | Durable Execution Engine (Temporal / Restate) | Cloud Queues + Cron (SQS / Celery) |
| --- | --- | --- | --- |
| **Sweet Spot** | 3–15 step crisp DAGs, lean infrastructure footprint | Multi-day sleeps, human-in-the-loop signals, nested sub-workflows at scale | Stateless background jobs, simple single-step async triggers |
| **Key Strength** | Zero extra servers; trivially joins with SQL transactional outbox | Automatic replay, native signals/timers, rich event-history UI, polyglot workers | Mature ecosystem, high throughput, low ops friction |
| **Primary Pitfall** | You own leases, zombie-worker timeouts, and schema migrations | Steeper learning curve; strict replay determinism and versioning discipline | Messy cross-step state stitching; poor native support for multi-hour pauses |
| **Fit for AI Agents** | Excellent for structured workflows + bounded local agent steps | Excellent (2026 agent SDKs ship first-class Temporal integrations) | Ideal as ingress trigger layer, weak as multi-step stateful coordinator |

## Self-Check

1. In Temporal's durable execution model, why is calling an LLM API or `uuid.uuid4()` directly inside a Workflow function forbidden instead of delegating them to an Activity or deterministic workflow primitive?

<details>
<summary>Show Reference Answer & Explanation</summary>

Because durable recovery relies on **deterministic replay** of the workflow code from line 1.

- Calling an LLM directly inside workflow code would trigger a fresh live API call on every crash recovery—wasting money and producing non-deterministic text that diverges from the recorded event history, crashing with a `NonDeterminismError`.
- Calling `uuid.uuid4()` directly generates a brand-new UUID on replay, silently destroying downstream idempotency keys. Always generate IDs via deterministic engine primitives and wrap every LLM or network call inside an Activity whose output is persisted in Event History.

</details>

2. Why does a checkpointed state machine like `workflow_engine.py` validate BOTH the payload `sha256` AND `definition_fingerprint` when resuming from disk?

<details>
<summary>Show Reference Answer & Explanation</summary>

`sha256` proves only that the checkpoint bytes were not corrupted or tampered with—it does **not** guarantee that the currently deployed workflow definition matches the one that wrote the checkpoint.

- Suppose v1.0 paused before `charge` waiting for approval, and v1.1 later splits `risk_check` into `fraud_check` and `kyc_check`. Blindly loading a v1.0 checkpoint into v1.1 either crashes on missing keys or silently skips a new compliance step.
- Checking `definition_fingerprint` enforces **fail-closed compatibility**: older workers drain old-fingerprint instances, or an explicit tested migration routine transforms the state safely.

</details>

3. A DAG has `A -> B`, `A -> C`, and `D` depending on both `B` and `C`. If `B` fails permanently while `C` is still pending, how should the scheduler update `D` and classify the workflow state?

<details>
<summary>Show Reference Answer & Explanation</summary>

The scheduler must run **failure dependency propagation** before checking for deadlocks:

- Because `D` requires `B` and `B` is terminally `failed`, `D` can never become runnable and should transition immediately to `blocked` (recording `dependency_not_successful:B`).
- Depending on policy, `C` is either fast-canceled to save cost or allowed to finish for diagnostic completeness, but the workflow must be classified as `failed` (and trigger Saga compensation for any committed reversible effects in `A`)—never misreported as a dependency `deadlock`.

</details>

## References

- Temporal Documentation, *Core Application — Workflows & Determinism*: https://docs.temporal.io/workflows
- Temporal Engineering Blog, *Durable Execution Meets AI Agents*: https://temporal.io/blog
- Companion Implementation in Lesson 07: [[agentic-patterns-and-workflows/07-capstone-resilient-workflow-and-dag-engine|07-Capstone: Recoverable Workflow and DAG Engine]]
