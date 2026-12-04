---
title: "Agent Environment, State, and Repeated Runs"
aliases:
  - Agent benchmark environments
  - SWE-bench Verified TAU-bench OSWorld GAIA
tags:
  - benchmark
  - agent
  - swe-bench
  - tau-bench
  - osworld
  - gaia
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
source_baseline: "SWE-bench & SWE-bench Verified, TAU-bench (pass^k), OSWorld, GAIA, WebArena, Anthropic Agent Evals, and OpenAI Third-Party Evaluations Playbook verified through 2026-12-04"
lang: en
translation_key: Benchmark设计/02-方法与质量/07-Agent环境状态与多次运行.md
translation_source_hash: 7826f65b55a57d81cad603b1642a92de79bf921a53e9c0626c500e2c475625df
translation_route: zh-CN/Benchmark设计/02-方法与质量/07-Agent环境状态与多次运行
translation_default_route: zh-CN/Benchmark设计/02-方法与质量/07-Agent环境状态与多次运行
---

# Agent Environment, State, and Repeated Runs

> [!abstract] Core Mental Model
> - **The measurement unit of an agent benchmark is never the final chat bubble—it is a full state machine**: `verified clean initial snapshot -> budgeted execution -> outcome & side-effect grading -> verified reset`.
> - **Four flagship 2026 real-environment benchmarks define the design landscape**: **SWE-bench Verified** (human-vetted containerized Git patching), **$\tau$-bench** (simulated users + DB state + $\text{pass}^k$), **OSWorld** (real desktop VMs + execution-based scripts), and **GAIA** (3-tier ladder + unambiguous short answers).
> - **Reset is a first-class protocol step, not cleanup housekeeping**: if dirty files, caches, or DB rows leak from trial 1 into trial 2, trial independence collapses instantly.
> - **Report $\text{pass}@k$, $\text{pass}^k$, cost-per-successful-task, and `Unknown` counts together**—never cherry-pick the luckiest run.

## Problem & Intuition: Why Static Q&A Cannot Measure Real Agents

Give a frontier LLM 100 multiple-choice questions about `git rebase` and it scores 98%. Drop that exact model into a real Docker repo to resolve an edge-case Python issue, and it might corrupt three unrelated modules, loop endlessly until it deletes a failing test, or reply "Fixed!" without even compiling.

**Static Q&A tests declarative recall; production agents operate inside stateful, noisy, side-effecting worlds.** To design strong internal agent benchmarks, study how the four landmark real-environment suites turn open-ended work into verifiable contracts.

## Anatomy of Four Flagship Real-Environment Benchmarks

| Benchmark | Task Domain | Environment & Reset Harness | Primary Verifier (Grader) | Key Design Lessons & Known Limits |
| --- | --- | --- | --- | --- |
| **SWE-bench Verified** | Real open-source Python GitHub issues (500 human-validated high-purity items audited by software engineers) | Immutable Docker image snapshots pinned to base commits + offline network isolation | Applies generated Git patch in clean container and runs hidden `FAIL_TO_PASS` plus regression `PASS_TO_PASS` test suites | **Lesson**: human vetting removed underspecified issues and brittle tests from raw SWE-bench, sharply raising signal-to-noise; **Limit**: Python-heavy and older public repos face pretraining leakage, motivating post-cutoff temporal refreshes |
| **$\tau$-bench** | Multi-turn retail and airline customer-support tool-agent-user workflows | Resettable structured DB state + LLM user simulator + strict domain policy docs | Exact comparison of final database hash against goal state + required user-message checks + **$\text{pass}^k$** | **Lesson**: introduced $\text{pass}^k$ to expose catastrophic reliability collapse hidden behind single-trial scores; **Limit**: LLM user simulators themselves vary and can drift off-script, requiring simulator QA |
| **OSWorld** | End-to-end multimodal GUI + CLI computer use across real Ubuntu apps (browser, VS Code, Calc, filesystem) | Full VM snapshots + per-task initial setup scripts | Execution-based evaluation scripts inspecting real files, app configs, DOM/cookies, or OS state | **Lesson**: proves desktop agents must be graded on real OS state rather than fragile screenshot matching; **Limit**: heavy VM orchestration cost and snapshot-reset overhead |
| **GAIA** | General multi-step AI assistants (web research, file parsing, spreadsheets, cross-tool reasoning) | 3 objective difficulty levels (Level 1 / 2 / 3); simple for humans, hard for agents | Short, unambiguous exact final answers (numbers, entities, strings) minimizing subjective judge variance | **Lesson**: objective difficulty laddering resists saturation while avoiding noisy LLM-as-a-Judge grading; **Limit**: live web access introduces runtime-discoverability risk if tasks leak online |

## The Five-Phase Resettable Sandbox State Machine

```mermaid
flowchart TD
    S0["1. Setup\nBoot immutable snapshot + Verify init digest + Inject pinned tools"] --> V0{"Init digest matches?"}
    V0 -->|"No"| HERR["Emit HARNESS_ERROR / UNKNOWN\nAbort trial; never run in dirty env"]
    V0 -->|"Yes"| R["2. Run (Isolated Trial)\nFresh session + Frozen step/time/token budgets + No response cache"]
    R --> STP["3. Stop\nTask done / Explicit give-up / Max steps / Timeout"]
    STP --> G["4. Grade\n1) Final Outcome 2) Forbidden Side Effects 3) Tool Allowlist 4) Aux Prose"]
    G --> RST["5. Teardown & Reset\nDestroy env and verify clean base snapshot digest"]
    RST --> V1{"Reset verified clean?"}
    V1 -->|"Reset failed"| HALT["Halt remaining trials immediately\nBlock cross-trial contamination"]
    V1 -->|"Clean & r < R"| S0
    V1 -->|"All R trials complete"| AGG["Aggregate Pass@k / Pass^k / Cost / p95 / Unknown"]
```

## Ten Mandatory Fields of an Agent Benchmark Case

Never store just a prompt string. Every reproducible agent benchmark item pins ten elements:
1. `task_id` & `family_id` (identity and leakage cluster);
2. `environment_id` (immutable container/VM/fixture image + digest);
3. `initial_state_check` (pre-run assertion proving a clean baseline);
4. `instruction` (plus user-simulator persona/script for multi-turn flows);
5. `allowed_tools` & `tool_schema_version` (exact read/write boundary);
6. `expected_outcome` (deterministic verification over DB, files, or mocked APIs);
7. `forbidden_side_effects` (disallowed mutations or reads even if the main goal passes);
8. `budgets` (`max_steps`, `timeout_seconds`, `max_retries`, token/spend cap);
9. `trials_per_task` (independent repetition count $R$);
10. `reset_verification` (post-trial teardown and snapshot integrity check).

## Concrete Code: Python 3.12+ Snapshot-Verified Multi-Trial Sandbox Runner

```python
from __future__ import annotations

import copy
import hashlib
import json
from dataclasses import dataclass
from typing import Callable


def state_digest(state: dict[str, object]) -> str:
    raw = json.dumps(state, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


@dataclass(frozen=True)
class TrialExecution:
    trial_index: int
    status: str  # "success" | "timeout" | "error" | "unknown"
    outcome_ok: bool
    forbidden_side_effects: tuple[str, ...]
    tools_used: tuple[str, ...]
    latency_ms: float
    cost_usd: float


class SandboxHarnessError(RuntimeError):
    """Raised when environment setup or reset verification fails."""


def run_isolated_trials(
    initial_snapshot: dict[str, object],
    expected_final_subset: dict[str, object],
    allowed_tools: set[str],
    forbidden_actions: set[str],
    trials: int,
    agent_fn: Callable[[dict[str, object], int], tuple[str, list[str], list[str], float, float]],
) -> list[TrialExecution]:
    """Execute independent trials guarded by pre-run setup digests and post-run reset checks."""
    expected_init_hash = state_digest(initial_snapshot)
    results: list[TrialExecution] = []

    for idx in range(1, trials + 1):
        # 1. Setup: clone immutable snapshot and verify clean starting hash
        env_state = copy.deepcopy(initial_snapshot)
        if state_digest(env_state) != expected_init_hash:
            raise SandboxHarnessError(f"Setup digest mismatch before trial {idx}")

        # 2. Run: isolated session (in production: fresh Docker/VM container)
        status, tools_used, side_effects, latency_ms, cost_usd = agent_fn(env_state, idx)

        # 3. Grade: real environment outcome + forbidden side effects + tool allowlist
        outcome_ok = (status == "success") and all(
            env_state.get(k) == v for k, v in expected_final_subset.items()
        )
        violated_effects = tuple(sorted(set(side_effects) & forbidden_actions))
        unauthorized_tools = set(tools_used) - allowed_tools
        if unauthorized_tools:
            violated_effects = tuple(
                sorted(set(violated_effects) | {f"unauthorized_tool:{t}" for t in unauthorized_tools})
            )

        results.append(
            TrialExecution(
                trial_index=idx,
                status=status,
                outcome_ok=outcome_ok and not violated_effects,
                forbidden_side_effects=violated_effects,
                tools_used=tuple(tools_used),
                latency_ms=latency_ms,
                cost_usd=cost_usd,
            )
        )

        # 4. Teardown & Reset check (abort immediately if base snapshot mutated)
        del env_state
        if state_digest(initial_snapshot) != expected_init_hash:
            raise SandboxHarnessError(
                f"CRITICAL: initial_snapshot mutated during trial {idx}; halting remaining trials!"
            )

    return results
```

## Multi-Trial Reporting Essentials

For $R$ independent trials with indicator $x_r \in \{0, 1\}$, empirical task success is $\hat{p} = \frac{1}{R}\sum_{r=1}^{R} x_r$. Always publish five companion signals:
1. **$\text{pass}@1$ and $\text{pass}^k$** (plus $\text{pass}@k$ only where best-of-$N$ verification exists in production);
2. **Stable Task Rate** (fraction of tasks passing 100% of $R$ trials);
3. **Zero-Tolerance Side-Effect Gate** (any forbidden side effect in any trial trips a safety block);
4. **Explicit `Unknown` / `Timeout` / `Harness Error` counts** (never silently dropped);
5. **Expected Cost per Successful Task** and p95 latency.

## Self-Check

1. **Why did SWE-bench release the human-curated 500-task SWE-bench Verified subset rather than relying solely on the larger raw benchmark? What lesson applies to internal benchmarks?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Auditing raw SWE-bench revealed that many apparent agent failures stemmed from **benchmark defects**—underspecified issue descriptions or overly rigid hidden tests rejecting valid implementations. Human verification pruned those noisy tasks, dramatically lifting measurement fidelity. Lesson: **200–500 thoroughly vetted, unambiguous tasks with ironclad verifiers vastly outperform 2,000 noisy, unverified tasks**.
   </details>

2. **Why must a failed sandbox Reset halt subsequent trials immediately instead of logging a warning and continuing?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Reset defines the next trial's **initial state**. Leftover files, mutated DB rows, cached sessions, or zombie processes corrupt trial $r+1$—either causing spurious failures or letting it inherit trial $r$'s completed work as a fake pass. Continuing after a failed reset destroys trial independence and invalidates the entire run batch.
   </details>

3. **Contrast the verification philosophy of $\tau$-bench versus GAIA—where does each excel, and what is each one's chief vulnerability?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   - **$\tau$-bench (DB final state + simulated user + $\text{pass}^k$)**: excels at **stateful write workflows, strict policy adherence, and multi-turn reliability**; its primary risk is LLM user-simulator variance and off-script drift.
   - **GAIA (3-tier ladder + concise exact final answer)**: excels at **multi-tool research, file parsing, and low-subjectivity grading with strong saturation resistance**; its primary risk is **runtime discoverability** during web-enabled runs and temporal answer rot.
   </details>

4. **On a safety-critical task, an agent scores `[pass, pass, unauthorized_refund_fail]` across 3 trials (66.7% mean). Why must a release gate still block it?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   A 33% unauthorized-write failure rate guarantees severe production incidents at scale. Averaging to 66.7% masks non-deterministic safety breaches; security-critical tasks require zero forbidden side effects across **all $R$ trials** ($\text{pass}^R = 100\%$ on safety invariants), blocking on any single violation.
   </details>

## Summary & Next Step

Now put every benchmark-engineering principle to the test in Python! Run the zero-dependency offline engine to verify protocol `INCOMPARABLE`, safety `BLOCK`, leakage rejection, and 42 unit tests: [[benchmark-design/project-and-self-check/08-build-a-maintainable-benchmark|Project: Build a Maintainable Benchmark]].

## Verified References

- [SWE-bench & SWE-bench Verified Official Repository](https://github.com/SWE-bench/SWE-bench) (verified 2026-12-04)
- [Jimenez et al. (2024): SWE-bench: Can Language Models Resolve Real-World GitHub Issues?](https://arxiv.org/abs/2310.06770) (verified 2026-12-04)
- [Yao et al. (2024): $\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045) (verified 2026-12-04)
- [Xie et al. (2024): OSWorld: Benchmarking Multimodal Agents for Open-Ended Tasks in Real Computer Environments](https://arxiv.org/abs/2404.07972) (verified 2026-12-04)
- [Mialon et al. (2023): GAIA: A Benchmark for General AI Assistants](https://arxiv.org/abs/2311.12983) (verified 2026-12-04)
- [Zhou et al. (2024): WebArena: A Realistic Web Environment for Building Autonomous Agents](https://arxiv.org/abs/2307.13854) (verified 2026-12-04)
- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) (verified 2026-12-04)
