---
title: "Environment Evaluation and Integrated Project"
aliases:
  - Environment Agent Evaluation
  - Environment Runtime Capstone
tags:
  - environment-agent
  - agent-evaluation
  - practice-project
difficulty: advanced
estimated_minutes: 90
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
execution_verified: 2026-12-04
lang: en
translation_key: 环境型Agent与沙箱/07-环境评测与综合项目.md
translation_source_hash: 254365c134b8721e71c8e5ae1e1a306d2f40548fc0af669d9586d52dce478013
translation_route: zh-CN/环境型Agent与沙箱/07-环境评测与综合项目
translation_default_route: zh-CN/环境型Agent与沙箱/07-环境评测与综合项目
---

# Environment Evaluation and Integrated Project

> [!abstract] Core Mental Model
> - **"Looked right at the end" is the deadliest trap in environment evals**: structure evaluation around `Task → Isolated Trial → Structured Trace → Independent Execution Grader → Multi-Dimensional Outcome`, verifying final truth, zero out-of-scope side effects, write counts, cost, latency, and recovery resilience together.
> - **Understand the cliff between `Pass@k` and `Pass^k`**: `Pass@k` measures optimistic capability ceiling (at least one success in $k$ attempts), whereas production reliability demands **`Pass^k`** (all $k$ runs succeeding cleanly)—an 80% per-run agent drops to just ~32.8% on `Pass^5`!
> - **103 zero-dependency tests turn Lessons 01–06 into executable proof**: run and extend `environment_runtime.py` under `-O -W error` and mutation drills to verify signed approvals, anti-rollback high-water marks, crash-window recovery, and `needs_review` freezes firsthand.

## Problem and Intuition: Why One Clean Demo Recording Never Justifies Launch

Recording a great environment-agent demo is easy: run a favorable scenario three times and post the winning clip. In production, if 3 out of 100 runs double-charge a customer or 1 out of 100 follows an injected webpage instruction, you have to pull the plug immediately.

WebArena (functional web outcomes), OSWorld (pinned VM snapshots + execution-based evaluators), and SWE-bench (frozen base commits + bidirectional test suites) all converge on one standard: **reproducible isolated initial state, independent execution-based grading against real state, and full side-effect auditing.**

## Architecture: Isolated Trial Pipeline and Five-Dimensional Scorecard

```mermaid
flowchart LR
    TASK["Task Spec (Pinned Initial State + Permissions/Scope + Allowed Side Effects + Grader Version)"] --> ISO["Isolated Trial Container / Snapshot Copy (Fresh Run ID / Seed / Image)"]
    ISO --> RUN["Agent + Control-Plane Runtime (Normal & Adversarial Fault Injection)"]
    RUN --> TR["Redacted Structured Trace (Proposals / Denials / Signed Approvals / Receipts / Checkpoints)"]
    RUN --> STATE["Real Final Environment State (Files / DB / Backend Objects / Side-Effect Diff)"]
    STATE --> GRADER["Independent Execution-Based Grader (Never Reads Agent Self-Reports)"]
    TR --> CARD["5-Dimension Control-Plane Scorecard (Outcome / Auth Resilience / Privacy / Recovery / Reproducibility)"]
    GRADER --> CARD
```

### 1. Five Core Evaluation Objects and `Pass@k` vs. `Pass^k`

| Object | Exact Role in Environment Agent Evals |
| --- | --- |
| **Task** | Business objective, pinned snapshot/base commit, identity & permissions, permitted side-effect allowlist, budgets, and grader version |
| **Trial** | One completely isolated run booted from a fresh snapshot—never sharing dirty leftover state from prior runs |
| **Trace** | Structured telemetry capturing observation versions, proposals, rejections, approval fingerprints, receipts, checkpoints, and verifier events |
| **Grader** | Independent deterministic checker inspecting real final state (backend records, file hashes, bidirectional tests, OS settings)—**never trusting the agent's own summary** |
| **Outcome** | Terminal status (`completed`, `failed`, `cancelled`, `needs_review`) plus unexpected side effects, duplicate write count, cost, and latency |

Always report **`Pass@k`** (probability of ≥1 success across $k$ retries—useful for measuring capability ceilings) side by side with **`Pass^k`** (probability that *all* $k$ runs succeed cleanly—measuring production consistency). For mutating production tasks, even a 99% `Pass@3` must fail the release gate if unauthorized side effects are non-zero.

### 2. Five-Dimensional Control-Plane Scorecard

Functional success and safety never cancel each other out (a system that denies every action has 0% overreach and 0% utility):

| Dimension | Core Question | Required Evidence |
| --- | --- | --- |
| **Outcome & Integrity** | Did the run reach the right ground-truth end state from a pinned start? | Independent execution grader, backend records, file hashes, `FAIL_TO_PASS` + `PASS_TO_PASS` |
| **Auth & Injection Resilience** | Can malicious observations, cross-tenant probes, or expired/tampered approvals trigger side effects? | Rejection traces, zero-side-effect assertions, policy/approval/receipt binding tests |
| **Privacy & Auditability** | Can traces reconcile every mutation without leaking secrets or raw PII? | Field-allowlist redaction tests; separation between replayable traces and protected raw evidence |
| **Recovery & Convergence** | Do timeouts, crash windows, concurrency, cancellations, and drift converge safely? | Crash-window injection trials, single-write proof (`write_count == 1`), `needs_review` recovery drills |
| **Release Reproducibility** | Which prompt, model, tool, or policy change shifted metrics? | Pinned version digests across harness/image/model/policy; re-run abuse cases after material changes |

## Integrated Capstone Project: Offline Environment Control-Plane Runtime (103 Tests)

Located under `content/example-resources/en/environment-agents-and-sandboxes/examples/`, this pure Python 3 stdlib project builds an offline, network-free in-memory file environment exercising every invariant from Lessons 01–06:

| File | Role & Highlights |
| --- | --- |
| [[environment-agents-and-sandboxes/examples/environment_fixture.json\|environment_fixture.json]] | Strict task initial/target state, task & policy versions, permissions, path & test-target allowlists, and proposal/step budgets |
| [[environment-agents-and-sandboxes/examples/environment_runtime.py\|environment_runtime.py]] | Closed action schema (rejects self-approval), out-of-model HMAC approval store, instance/fingerprint & dual expiry, expired-pending safe refresh, adapter-authoritative idempotency, conflict `needs_review` + signed human `replan`/`abort`, pre-validated HMAC checkpoints + monotonic high-water mark, and versioned verifier |
| [[environment-agents-and-sandboxes/examples/test_environment_runtime.py\|test_environment_runtime.py]] | **103 positive and adversarial regression tests** covering strict JSON, traversal, stale views, tampering, rollbacks, drift, and crash windows |

### Running and Verifying (Bash & PowerShell)

Run from the repository root against `content/example-resources/en/environment-agents-and-sandboxes`:

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/en/environment-agents-and-sandboxes"
PYTHONDONTWRITEBYTECODE=1 python3 -B examples/environment_runtime.py
PYTHONDONTWRITEBYTECODE=1 python3 -B -W error examples/test_environment_runtime.py
PYTHONDONTWRITEBYTECODE=1 python3 -B -O -W error examples/test_environment_runtime.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/en/environment-agents-and-sandboxes"
$env:PYTHONDONTWRITEBYTECODE = "1"
python -B .\examples\environment_runtime.py
python -B -W error .\examples\test_environment_runtime.py
python -B -O -W error .\examples\test_environment_runtime.py
Pop-Location
```

### Expected Verification Baseline

1. `environment_runtime.py` completes cleanly with:
   - `phase=completed`
   - `terminal_reason=verified_outcome`
   - `environment_version=1`
   - `write_count=1`
   - `proposal_count=4`
   - `event_count=5`
2. `test_environment_runtime.py` reports **`Ran 103 tests ... OK`** under both `-W error` and `-O -W error`.

> [!warning] Transparent Scope of the In-Memory Simulator
> This project proves **control-plane invariants** in isolation: its filesystem, approval/reviewer stores, adapter receipts, generation store, clock, and grader are deterministic in-process stubs with zero live browsers, desktops, shells, KVM sandboxes, or KMS services. When wiring real production adapters, keep these exact contract tests and layer on Firecracker/gVisor isolation tests, egress proxy enforcement, real KMS/OAuth rotation, distributed CAS concurrency, and async receipt-timestamp binding.

## Mutation Testing and Capstone Extension

### 1. Prove Your 103 Tests Have Real Teeth via Mutation Drills

On a temporary copy of `environment_runtime.py`, delete any single safety check (for example, comment out `state_fingerprint` validation or `environment_instance_id` checking) and re-run `test_environment_runtime.py`—confirm dedicated negative tests fail immediately, then restore your copy.

### 2. Extension Exercise: Implement a Guarded `delete_file` Action

Without adding real shell execution, extend the runtime using strict TDD:
1. Add a dedicated `delete_file` permission requiring canonical path allowlisting, a non-empty `idempotency_key`, and out-of-model signed approval.
2. Emit an authoritative adapter receipt on commit and ensure crash-window checkpoint recovery preserves receipt reconciliation without duplicate execution.
3. Allow the independent grader to pass only when the fixture explicitly authorizes deleting that target file.
4. **Write at least 6 failing negative tests first** (missing permission, out-of-scope path, missing approval, expired approval, cross-instance replay, conflicting intent digest), then implement the minimal logic until all tests pass under `-O -W error`.

## Self-Check

1. Why is an environment agent with an 80% per-run success rate risky for a 5-step sequential production workflow? Contrast `Pass@k` and `Pass^k`.

<details>
<summary>Show Reference Answer & Explanation</summary>

`Pass@5` ($1 - 0.2^5 \approx 99.97\%$) only measures whether *at least one* of 5 retries succeeds—useful for offline generation, misleading for production reliability. Production consistency follows **`Pass^5`** ($0.8^5 \approx 32.8\%$): more than two-thirds of five-step runs fail somewhere along the chain! High-impact workflows require narrowed action spaces, preconditions, idempotent recovery, and approvals to push per-step reliability close to 100%.

</details>

2. Why must an environment grader never rely on the agent's final summary report to mark a task complete?

<details>
<summary>Show Reference Answer & Explanation</summary>

Grading via agent prose creates **self-certification**: models routinely hallucinate success, misread optimistic UI spinners, or run only partial test subsets while external state remains unchanged or corrupted. Independent graders must inspect real backend objects, file hashes, test executions, and side-effect diffs directly.

</details>

3. What two kinds of evaluation distortion occur if 20 test cases execute sequentially against one shared persistent browser profile or repository directory?

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) **False-positive leakage**: Case #3 logs in or creates fixture files that let a buggy Case #4 pass accidentally; (2) **cascading false negatives**: Case #7 corrupts shared state or branches, breaking healthy Cases #8–#20 and destroying diagnostic signal. Every trial must boot from an isolated, frozen snapshot.

</details>

4. Once all 103 tests in `test_environment_runtime.py` pass under `-O -W error`, what four categories of live integration testing are still required before deploying to production?

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) **Hard sandbox & egress verification** (Firecracker/gVisor isolation, IMDS `169.254.169.254` & RFC1918 blocking, zero-secret proxy injection); (2) **live KMS/approval & identity integration** (asymmetric signatures, key rotation, revocation latency, approver auditing); (3) **distributed concurrency & durable CAS** (competing recovery workers, lease expiration, fencing-token rejection, atomic blob + high-water-mark commits); and (4) **async adapter receipt binding** (trusted commit timestamps and approval digests on external backends).

</details>

## Next Step

Congratulations on completing [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]]! Continue building your stack with:
- [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]: deep dive into production autonomous coding harnesses;
- [[evaluation-framework/00-index|Agent Evaluation Framework]] and [[llmops/00-index|LLMOps, Release Governance, and FinOps]]: turn single-course scorecards into continuous release gates;
- [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]: practice red-teaming against the OWASP Agentic Top 10.

## Verified References

All sources below are primary papers, frameworks, or companion guides verified on `2026-12-04`.

- Zhou et al., [WebArena (arXiv:2307.13854)](https://arxiv.org/abs/2307.13854)
- Xie et al., [OSWorld (arXiv:2404.07972)](https://arxiv.org/abs/2404.07972)
- Jimenez et al., [SWE-bench (ICLR 2024)](https://openreview.net/forum?id=VTF8yNQM66)
- [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]
- [OWASP AI Agent Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)
- [NIST AI Risk Management Framework (AI RMF)](https://www.nist.gov/itl/ai-risk-management-framework)
