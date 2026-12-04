---
title: "Capstone Project: Offline Multi-Agent Collaboration Simulation and A2A Contract Validation"
tags:
  - capstone
  - multi-agent
  - a2a
  - simulation
  - contract-testing
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 多Agent协作与互操作协议/08-综合实战-多Agent协作模拟与A2A契约验证.md
translation_source_hash: edd6a4bffec6de400323f429a193c62569e72b1a8ea070d8ea572c79925d91db
translation_route: zh-CN/多Agent协作与互操作协议/08-综合实战-多Agent协作模拟与A2A契约验证
translation_default_route: zh-CN/多Agent协作与互操作协议/08-综合实战-多Agent协作模拟与A2A契约验证
---

# Capstone Project: Offline Multi-Agent Collaboration Simulation and A2A Contract Validation

> [!abstract] Core Mental Model
> - **Stress-test coordination semantics and wire contracts offline before touching live LLMs or networks**: replacing stochastic models with deterministic JSON fixtures lets you validate least-privilege capabilities, global step budgets, idempotency-conflict freezes (`needs_review`), cascading blocks, and A2A v1.0 terminal invariants in under 50 milliseconds.
> - **Two complementary Python standard-library testbeds ship with 76 strict unit tests**: `multi_agent` proves intra-org coordination state machines and conflict escalation; `a2a` enforces cross-org A2A v1.0 Agent Cards, member-based Parts, and 9-state Task snapshot sequences.
> - **Negative fixtures are what protect production**: verifying that legacy v0.3 `kind` fields, duplicate JSON keys, `NaN` numbers, `COMPLETED -> WORKING` regressions, and conflicting duplicate deliveries all fail closed is where real reliability comes from.

## Project File Inventory

Both projects live inside this course's `examples/` folder and require zero third-party packages:

| Project | File | Engineering Responsibilities | Verified Tests |
| --- | --- | --- | ---: |
| **Project A: Multi-Agent Simulator** | [collaboration_simulator.py](examples/multi_agent/collaboration_simulator.py) | Role capability gating, global `step_budget`, explicit `_ALLOWED_TASK_TRANSITIONS`, deterministic scheduling, fixed-point `_block_failed_dependents`, and conflict escalation (`accept_result`) | — |
| **Project A Scenario Fixture** | [scenario.json](examples/multi_agent/scenario.json) | 3-role (`researcher` $\to$ `writer` $\to$ `reviewer`) chain featuring transient error retry recovery on step 1 | — |
| **Project A Regression Suites** | [test_collaboration_simulator.py](examples/multi_agent/test_collaboration_simulator.py) & [test_contract_and_cli.py](examples/multi_agent/test_contract_and_cli.py) | Illegal transition blocking, reverse-order blocking, conflict withholding, no bare `assert` check, CLI exit codes (`0`/`1`/`2`) | 66 |
| **Project B: A2A v1.0 Validator** | [a2a_contract_validator.py](examples/a2a/a2a_contract_validator.py) | Enforces `supportedInterfaces` (HTTPS + core binding + `1.0`), mutually exclusive `text`/`raw`/`url`/`data` Parts, Base64 checks, `TASK_STATE_*`, and terminal immutability | — |
| **Project B Fixtures & Tests** | [a2a_cases.json](examples/a2a/a2a_cases.json) & [test_a2a_contract_validator.py](examples/a2a/test_a2a_contract_validator.py) | 4 built-in positive/negative contract fixtures plus 10 edge-case tests (including duplicate keys & non-standard JSON numbers) | 10 |

## Architecture Deep Dive

### Project A: `CollaborationSimulator` Control Loop

```mermaid
flowchart TD
    LOAD["Strict JSON Load (reject duplicate keys and NaN/Infinity)"] --> INIT["Initialize role capabilities + global step_budget + pending tasks"]
    INIT --> LOOP["Coordinator Scheduling Loop"]
    LOOP --> PROP["1. Fixed-Point Failure Propagation (_block_failed_dependents)"]
    PROP --> CHK{"Terminal / Budget Check"}
    CHK -- "Any task needs_review" --> R_REV["Return status=needs_review"]
    CHK -- "All tasks succeeded" --> R_OK["Return status=succeeded"]
    CHK -- "steps_used >= step_budget" --> R_BUD["Return status=budget_exhausted"]
    CHK -- "Work remaining" --> READY{"Select ready tasks (all requires succeeded)"}
    READY -- "No ready but pending remain" --> R_DEAD["Return status=deadlock"]
    READY -- "Pick deterministic sorted first" --> EXEC["2. Verify owner capability -> run outcome_plan -> record seq/state_version"]
    EXEC --> LOOP
```

Four implementation patterns to examine in [collaboration_simulator.py](examples/multi_agent/collaboration_simulator.py):
1. **Fixed-point dependent blocking**: task fixtures do not need to be topologically sorted; `_block_failed_dependents` iterates until convergence so a failed upstream task never causes a transitive descendant to be misclassified as a cycle deadlock.
2. **Explicit transition table (`_ALLOWED_TASK_TRANSITIONS`)**: the **only** permitted exit out of `succeeded` is `succeeded -> needs_review`, reserved strictly for idempotency-key payload conflicts.
3. **Defensive deep copying & trust separation**: `accept_result` deep-copies payloads on ingress and egress; on conflict it clears `task["result"] = None`, flips `task["result_trust"] = "conflicted"`, and stores both payloads plus digests in `result_conflicts`.
4. **Three-way CLI exit codes**: `0` for `succeeded`, `1` for workflow-level non-success (`failed`, `budget_exhausted`, `needs_review`, `deadlock`), `2` for malformed fixtures (`ScenarioError`).

### Project B: The Four Built-In Fixtures in `a2a_cases.json`

```mermaid
flowchart LR
    CASES["a2a_cases.json (4 Contract Fixtures)"] --> C1["1. valid-v1-contract (baseline: HTTP+JSON, v1.0, tenant, data Part)"]
    CASES --> C2["2. reject-v03-shape (rejects legacy top-level url, lowercase completed, kind)"]
    CASES --> C3["3. reject-terminal-regression (rejects COMPLETED -> WORKING regression)"]
    CASES --> C4["4. reject-ambiguous-part (rejects Part containing both text and data)"]
```

## Hands-On Walkthrough: Run Both Validators and All 76 Tests

Run all commands below from the **repository root**.

### Step 1: Run All 76 Unit Tests in Strict Mode (`-B -O -W error`)

```bash
# macOS / Linux (Bash)
python3 -B -O -W error -m unittest discover -s "content/example-resources/en/multi-agent-and-protocols/examples/multi_agent" -v
python3 -B -O -W error -m unittest discover -s "content/example-resources/en/multi-agent-and-protocols/examples/a2a" -v
```

```powershell
# Windows (PowerShell)
python -B -O -W error -m unittest discover -s "content\example-resources\en\multi-agent-and-protocols\examples\multi_agent" -v
python -B -O -W error -m unittest discover -s "content\example-resources\en\multi-agent-and-protocols\examples\a2a" -v
```

Expected results: `Ran 66 tests ... OK` (including `test_49_production_code_has_no_assert_statement`) and `Ran 10 tests ... OK`.

### Step 2: Execute the Multi-Agent Simulator CLI

```bash
# macOS / Linux (Bash)
python3 -B "content/example-resources/en/multi-agent-and-protocols/examples/multi_agent/collaboration_simulator.py" \
  "content/example-resources/en/multi-agent-and-protocols/examples/multi_agent/scenario.json"
```

```powershell
# Windows (PowerShell)
python -B "content\example-resources\en\multi-agent-and-protocols\examples\multi_agent\collaboration_simulator.py" `
  "content\example-resources\en\multi-agent-and-protocols\examples\multi_agent\scenario.json"
```

Inspect the JSON report: `"status": "succeeded"`, `"steps_used": 4` (because `collect` hits `transient_error` once and recovers on attempt 2, within `step_budget: 8`), and every event carries monotonic `seq` and per-task `state_version`.

### Step 3: Execute the A2A v1.0 Contract Validator CLI

```bash
# macOS / Linux (Bash)
python3 -B "content/example-resources/en/multi-agent-and-protocols/examples/a2a/a2a_contract_validator.py" \
  --cases "content/example-resources/en/multi-agent-and-protocols/examples/a2a/a2a_cases.json"
```

```powershell
# Windows (PowerShell)
python -B "content\example-resources\en\multi-agent-and-protocols\examples\a2a\a2a_contract_validator.py" `
  --cases "content\example-resources\en\multi-agent-and-protocols\examples\a2a\a2a_cases.json"
```

Expected output:
```text
PASS valid-v1-contract
PASS reject-v03-shape
PASS reject-terminal-regression
PASS reject-ambiguous-part
SUMMARY passed=4 failed=0
```

## Teaching Scope vs. Production Requirements

| Offline Testbed Scope | Production Deployment Layer | Why Both Matter |
| --- | --- | --- |
| Deterministic single-step `ready[0]` loop | Concurrent async worker pool + distributed leases | Deterministic traces make state bugs reproducible; production adds safe concurrency |
| Synthetic `outcome_plan` fixture | Live LLM gateways, MCP tool hosts, A2A HTTP/gRPC clients | Simulators prove control-plane invariants independently of model stochasticity |
| Offline A2A v1.0 data-contract subset | Official A2A SDK + JWS verification + OAuth 2.0 + TCK | This script validates structural baselines, not wire TLS, key rotation, or SSE reconnects |

## Self-Check

1. In `collaboration_simulator.py`, if you lower `step_budget` in `scenario.json` from `8` to `3` (leaving `collect`'s `outcome_plan: ["transient_error", "success"]` unchanged), what will the final `status`, per-task states, and CLI exit code be?

<details>
<summary>Show Reference Answer & Explanation</summary>

- Step 1: `collect` attempt 1 hits `transient_error` and returns to `pending` (`steps_used = 1`).
- Step 2: `collect` attempt 2 succeeds (`steps_used = 2`).
- Step 3: `draft` runs and succeeds (`steps_used = 3`).
- Next iteration: `steps_used >= step_budget` (`3 >= 3`) trips immediately before `review` runs—leaving `review` in `pending`, returning `"status": "budget_exhausted"`, and exiting with code **`1`**.

</details>

2. If you add a negative case to `a2a_cases.json` where `taskSnapshots[0]` has `"id": "task-1", "contextId": "ctx-A"` and `taskSnapshots[1]` has `"id": "task-1", "contextId": "ctx-B"`, what happens—and why must `contextId` remain immutable?

<details>
<summary>Show Reference Answer & Explanation</summary>

`validate_task_snapshots` fails closed with `taskSnapshots[1].contextId changed within one task snapshot sequence`. In A2A, `contextId` scopes the conversation/session boundary; allowing a task's snapshots to jump across contexts enables cross-session replay injection and corrupts tenant/user isolation.

</details>

3. Design exercise: to extend `a2a_contract_validator.py` for enterprise **Signed Agent Cards** and **multi-tenant enforcement**, what three deterministic validation rules would you add first?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **JWS `signatures` validation**: require non-empty `signatures[]`, decode `protected` headers enforcing an asymmetric algorithm allowlist (`ES256`/`RS256`, explicitly forbidding `"alg": "none"`), and verify the JCS-canonicalized card payload against pinned publisher JWKS keys.
2. **Strict `tenant` scoping**: validate that `supportedInterfaces[].tenant` is a well-formed identifier matching the caller's authenticated target tenant.
3. **Bounded `raw` Base64 size**: enforce a strict byte-length cap before calling `base64.b64decode` so oversized fixtures cannot trigger memory-exhaustion DoS.

</details>

## References

- Companion Offline Reference Implementations:
  - [collaboration_simulator.py](examples/multi_agent/collaboration_simulator.py), [scenario.json](examples/multi_agent/scenario.json), [test_collaboration_simulator.py](examples/multi_agent/test_collaboration_simulator.py), & [test_contract_and_cli.py](examples/multi_agent/test_contract_and_cli.py)
  - [a2a_contract_validator.py](examples/a2a/a2a_contract_validator.py), [a2a_cases.json](examples/a2a/a2a_cases.json), & [test_a2a_contract_validator.py](examples/a2a/test_a2a_contract_validator.py)
- Recommended Next Courses: [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]] and [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]
