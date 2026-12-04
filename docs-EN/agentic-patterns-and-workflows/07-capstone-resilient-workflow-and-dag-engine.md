---
title: "Capstone Project: Recoverable Task Workflow and DAG Scheduling Engine"
tags:
  - capstone
  - resilient-workflow
  - dag-engine
  - saga-pattern
  - testing
difficulty: advanced
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Agent设计模式与工作流/07-综合实战-可恢复工作流与DAG调度引擎.md
translation_source_hash: d2d212c09b2a9ba9009ea49089cb6352f5006796e7d569a003c7f1fdc5e9702e
translation_route: zh-CN/Agent设计模式与工作流/07-综合实战-可恢复工作流与DAG调度引擎
translation_default_route: zh-CN/Agent设计模式与工作流/07-综合实战-可恢复工作流与DAG调度引擎
---

# Capstone Project: Recoverable Task Workflow and DAG Scheduling Engine

> [!abstract] Core Mental Model
> - **A "resilient workflow" without reproducible fault injection and negative regression tests is slideware**: this capstone deliberately uses zero cloud APIs or external frameworks—just two deterministic Python standard-library engines backed by 131 fast offline unit tests.
> - **Two complementary engines build upward**: `resilient_workflow` nails single-task checkpointing, read-only parallel fan-out, approval fingerprint binding, and post-commit crash recovery; `workflow_engine` adds declarative JSON DAGs, CloudEvents deduplication, approval TTLs, `UNKNOWN_RESULT` replay, and reverse Saga compensation.
> - **Strict interpreter flags (`-B -O -W error`) enforce real discipline**: `-O` verifies no runtime invariant relies on strippable bare `assert` statements, while `-W error` catches deprecations and subtle warnings immediately.

## Project Inventory and Companion Files

All offline reference implementations live inside this course's `examples/` directory and run out of the box with Python 3.12+:

| Engine | File | Engineering Contracts Demonstrated | Verified Tests |
| --- | --- | --- | ---: |
| **Engine A: Recoverable Task Workflow** | [resilient_workflow.py](examples/resilient_workflow/resilient_workflow.py) | Routing, parallel read-only checks, approval fingerprint binding, atomic checkpoint envelopes, `--crash-after-commit` receipt recovery | — |
| **Engine A Regression Suite** | [test_resilient_workflow.py](examples/resilient_workflow/test_resilient_workflow.py) | Tamper detection, duplicate JSON key rejection, CLI exit-code contracts, premature-approval blocking, state invariants | 57 |
| **Engine B: Offline DAG Engine** | [workflow_engine.py](examples/workflow_engine/workflow_engine.py) | CloudEvents 1.0 dedup, DFS cycle detection, topological ready batches, `ApprovalRequest`/`ApprovalGrant` binding, `EffectStore`, LIFO Saga rollback | — |
| **Engine B Declarative Spec** | [workflow.json](examples/workflow_engine/workflow.json) | 5-step order DAG (`validate -> reserve_inventory / risk_check -> charge -> notify`) | — |
| **Engine B Regression Suite** | [test_workflow_engine.py](examples/workflow_engine/test_workflow_engine.py) | Definition fingerprint drift, global attempt budgets, injectable-clock TTL expiry, `UNKNOWN_RESULT` replay, partial compensation failure | 74 |

## Architectural Walkthrough

### Engine A: `resilient_workflow.py` State Machine & Crash Window Recovery

```mermaid
stateDiagram-v2
    [*] --> start
    start --> checks: "route() records selected path"
    checks --> evaluate: "ThreadPoolExecutor fans out input & policy checks"
    evaluate --> failed: "Permanent failure or retry budget exhausted"
    evaluate --> awaiting_approval: "risk == high and all checks passed"
    evaluate --> execute: "risk == low and all checks passed"
    awaiting_approval --> canceled: "decision == reject (bound approval_fingerprint)"
    awaiting_approval --> execute: "decision == approve (fingerprint + revision match)"
    execute --> done: "perform_action() commits or recovers existing receipt"
```

Four implementation details worth studying closely in the source:
1. **Duplicate JSON key rejection (`_reject_duplicate_json_keys`)**: Python's default `json.loads` silently keeps the last key when handed `{"risk": "high", "risk": "low"}`; rejecting duplicates via `object_pairs_hook` eliminates parser-differential bugs.
2. **Approval fingerprint binding (`approval_fingerprint_for`)**: hashes `(action, checks, policy_revision, risk)` together so mutating any check result or action target invalidates the approval on resume.
3. **Explicit CLI exit codes**: `0`=`done`, `1`=`failed`, `2`=`WorkflowError`, `3`=`awaiting_approval`, `4`=`canceled`, `5`=`SimulatedCrash`.
4. **Live post-commit crash simulation**: `perform_action(..., crash_after_commit=True)` intentionally writes `receipt.json` atomically and raises `SimulatedCrash` right before updating `checkpoint.json`. Resuming inspects the existing receipt against the deterministic `action_id` and `action_fingerprint`, logs `action:recovered_existing_receipt`, and finishes cleanly without re-executing the side effect.

### Engine B: `workflow_engine.py` 5-Step Order DAG & LIFO Saga Rollback

`workflow.json` declares a five-step fulfillment graph:

```mermaid
flowchart LR
    V["1. validate (pure, max_attempts=1)"] --> R["2a. reserve_inventory (compensate: release_inventory)"]
    V --> K["2b. risk_check (pure, parallel Ready Batch with 2a)"]
    R --> C["3. charge (approval=true, compensate: refund)"]
    K --> C
    C --> N["4. notify (retries TRANSIENT only, irreversible tail)"]
```

Inside `run_demo(definition)`, the engine proves two contrasting end-to-end trajectories:
- **Recovery path**: `EffectStore(unknown_once={"reserve_inventory"})` injects a lost acknowledgement (`UnknownResultError`) -> retries using the deterministic key `f"{instance_id}:reserve_inventory:v1"` and replays the original receipt (`reserve_commits == 1`) -> pauses before `charge` and persists a checksummed checkpoint envelope (`definition_fingerprint` + `sha256`) -> reloads from disk, verifies `ApprovalGrant` against an injected clock, and completes cleanly.
- **Compensation path**: `EffectStore(permanent_failures={"notify"})` fails terminally at the tail -> triggers reverse LIFO compensation (`refund`, then `release_inventory`), each keyed idempotently -> lands in `failed_compensated` with `refund_commits == 1` and `release_commits == 1`.

## Hands-On Walkthrough: Run All 131 Tests and Fault Simulations

Run every command below from the **repository root**—zero third-party installs required.

### Step 1: Run Both Test Suites in Strict Mode (`-B -O -W error`)

```bash
# macOS / Linux (Bash)
python3 -B -O -W error -m unittest discover -s "content/example-resources/en/agentic-patterns-and-workflows/examples/resilient_workflow" -v
python3 -B -O -W error -m unittest discover -s "content/example-resources/en/agentic-patterns-and-workflows/examples/workflow_engine" -v
```

```powershell
# Windows (PowerShell)
python -B -O -W error -m unittest discover -s "content\example-resources\en\agentic-patterns-and-workflows\examples\resilient_workflow" -v
python -B -O -W error -m unittest discover -s "content\example-resources\en\agentic-patterns-and-workflows\examples\workflow_engine" -v
```

Expected output: `Ran 57 tests ... OK` and `Ran 74 tests ... OK` (131 total, zero warnings).

### Step 2: Reproduce Pause -> Post-Commit Crash -> Idempotent Receipt Recovery

```bash
# macOS / Linux (Bash)
WF="content/example-resources/en/agentic-patterns-and-workflows/examples/resilient_workflow/resilient_workflow.py"
TMPDIR_DEMO="$(mktemp -d)"

# Run 1: High-risk path pauses after read-only checks (expect exit code 3)
python3 -B "$WF" --checkpoint "$TMPDIR_DEMO/cp.json" --receipt "$TMPDIR_DEMO/rcpt.json" --task-id "order-42" --risk high --simulate-transient-once
echo "Exit code 1 (expect 3): $?"

# Run 2: Approve execution, but inject a crash right after side-effect commit (expect exit code 5)
python3 -B "$WF" --checkpoint "$TMPDIR_DEMO/cp.json" --receipt "$TMPDIR_DEMO/rcpt.json" --task-id "order-42" --risk high --decision approve --crash-after-commit
echo "Exit code 2 (expect 5): $?"

# Run 3: Resume without re-submitting decision; recovers existing receipt and exits 0
python3 -B "$WF" --checkpoint "$TMPDIR_DEMO/cp.json" --receipt "$TMPDIR_DEMO/rcpt.json" --task-id "order-42" --risk high
echo "Exit code 3 (expect 0): $?"

rm -rf "$TMPDIR_DEMO"
```

```powershell
# Windows (PowerShell)
$WF = "content\example-resources\en\agentic-patterns-and-workflows\examples\resilient_workflow\resilient_workflow.py"
$DemoDir = Join-Path ([System.IO.Path]::GetTempPath()) ("wf-demo-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $DemoDir | Out-Null

# Run 1: High-risk path pauses after read-only checks (expect exit code 3)
python -B $WF --checkpoint "$DemoDir\cp.json" --receipt "$DemoDir\rcpt.json" --task-id "order-42" --risk high --simulate-transient-once
Write-Host "Exit code 1 (expect 3): $LASTEXITCODE"

# Run 2: Approve execution, but inject a crash right after side-effect commit (expect exit code 5)
python -B $WF --checkpoint "$DemoDir\cp.json" --receipt "$DemoDir\rcpt.json" --task-id "order-42" --risk high --decision approve --crash-after-commit
Write-Host "Exit code 2 (expect 5): $LASTEXITCODE"

# Run 3: Resume without re-submitting decision; recovers existing receipt and exits 0
python -B $WF --checkpoint "$DemoDir\cp.json" --receipt "$DemoDir\rcpt.json" --task-id "order-42" --risk high
Write-Host "Exit code 3 (expect 0): $LASTEXITCODE"

Remove-Item -Recurse -Force $DemoDir
```

Inspect the final JSON `events` array from Run 3: you will see `approval:approved` preserved from Run 2 followed by `action:recovered_existing_receipt` instead of a duplicate commit.

### Step 3: Validate `workflow.json` and Execute the DAG + Saga Demo

```bash
# macOS / Linux (Bash)
DAG="content/example-resources/en/agentic-patterns-and-workflows/examples/workflow_engine/workflow_engine.py"
python3 -B "$DAG" --validate
python3 -B "$DAG"
```

```powershell
# Windows (PowerShell)
$DAG = "content\example-resources\en\agentic-patterns-and-workflows\examples\workflow_engine\workflow_engine.py"
python -B $DAG --validate
python -B $DAG
```

Verify that the JSON summary reports `"reserve_commits": 1`, `"charge_commits": 1`, `"ready_parallel_batch": true` on the success path, and `"final_status": "failed_compensated"`, `"refund_commits": 1`, `"release_commits": 1` on the failure path.

## Bridging From Teaching Engines to Production Deployment

| Teaching Engine Scope | Production Replacement | Why You Need the Upgrade |
| --- | --- | --- |
| Local JSON checkpoint file | PostgreSQL optimistic locking (`WHERE state_version = ?`) or Temporal | Multi-worker recovery requires distributed atomic compare-and-swap, not single-host `os.replace` |
| In-memory `EffectStore` | Provider-side `Idempotency-Key` + durable reconciliation table | Process memory vanishes on restart; real cross-service safety requires callee persistence |
| Plain SHA-256 envelope digest | KMS/HSM signatures (HMAC/JWS) + RBAC | Checksums detect corruption, not malicious forgery by an actor with write access |
| Sequential iteration over `ready` batch | Bounded `asyncio.Semaphore` pool or worker queue | Real I/O-bound steps must run concurrently to capture wall-clock latency gains |
| Stdout JSON printing | OpenTelemetry spans + DLQ & `compensation_failed` paging | Production debugging demands cross-service `trace_id` correlation and automated alerts |

## Extension Challenges & Self-Check

1. In `resilient_workflow.py`, what happens if a caller passes `--decision approve` on the very first run of a high-risk task to skip the pause step? Why must the engine enforce this restriction?

<details>
<summary>Show Reference Answer & Explanation</summary>

The engine fails closed with `WorkflowError` (exit code `2`) because approval grants are accepted **only against an already-persisted `awaiting_approval` checkpoint**.

- Allowing upfront approval on run 1 would bypass the causal guarantee that read-only `input` and `policy` checks complete first, produce verifiable evidence, and get hashed into `approval_fingerprint` before a human signs off. Pre-signing before evidence exists defeats the entire purpose of an approval gate.

</details>

2. In `workflow_engine.py`, suppose `notify` fails permanently, triggering LIFO Saga rollback of `charge` (`refund`) and `reserve_inventory` (`release_inventory`). If `refund` itself fails permanently mid-rollback, what terminal state does the engine enter—and why must it NOT skip `refund` to release inventory anyway?

<details>
<summary>Show Reference Answer & Explanation</summary>

The engine halts immediately, records `refund` as `"failed"`, and transitions the workflow into **`compensation_failed`**.

- Releasing inventory when the customer's charge was NOT refunded creates a double inconsistency: the customer paid for stock that has now been resold to someone else. Halting in `compensation_failed` preserves exact `CompensationRecord` evidence and idempotency keys so an operator or reconciliation job can resolve the refund safely first.

</details>

3. Design exercise: if you wanted to add a new `audit_log` step to `workflow.json` depending on both `charge` and `notify` (with `compensate: null`), which explicit allowlists and invariants in `workflow_engine.py` would you need to update?

<details>
<summary>Show Reference Answer & Explanation</summary>

Three coordinated updates enforce the engine's fail-closed contract:

1. Add `"audit_log"` to `HANDLERS` in `workflow_engine.py` (otherwise `load_definition` rejects unknown handlers).
2. Decide in `_execute_step` whether `audit_log` is pure or mutates an external audit sink (if external, route it through `self.effects.perform` with a deterministic idempotency key).
3. Add the step entry to `workflow.json` (`needs: ["charge", "notify"]`, `compensate: null`), confirm `max_total_attempts` remains $\ge$ step count, and add corresponding unit tests in `test_workflow_engine.py`.

</details>

## References

- Companion Offline Reference Implementations:
  - [resilient_workflow.py](examples/resilient_workflow/resilient_workflow.py) & [test_resilient_workflow.py](examples/resilient_workflow/test_resilient_workflow.py)
  - [workflow_engine.py](examples/workflow_engine/workflow_engine.py), [workflow.json](examples/workflow_engine/workflow.json) & [test_workflow_engine.py](examples/workflow_engine/test_workflow_engine.py)
- Recommended Next Courses: [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]] and [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]
