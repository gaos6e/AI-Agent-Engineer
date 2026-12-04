---
title: "Capstone Lab: Designing an RLVR Verifier Reward Function and Trajectory Filtering Pipeline for Tool Use and Code"
tags:
  - ai-agent-engineer
  - capstone
  - rlvr
  - grpo
  - reward-function
  - trajectory-filtering
difficulty: advanced
estimated_minutes: 55
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 模型微调与Agentic RL/07-综合实战-RLVR奖励函数与轨迹过滤流水线.md
translation_source_hash: 3c4e8647062b95ec84099bf3783426da15e8b635c1de44d03c339ee2df615dad
translation_route: zh-CN/模型微调与Agentic-RL/07-综合实战-RLVR奖励函数与轨迹过滤流水线
translation_default_route: zh-CN/模型微调与Agentic-RL/07-综合实战-RLVR奖励函数与轨迹过滤流水线
---

# Capstone Lab: Designing an RLVR Verifier Reward Function and Trajectory Filtering Pipeline for Tool Use and Code

> [!abstract] Core Mental Model
> - **A production RLVR pipeline snaps together four framework-agnostic blocks**: deterministic verifier + anti-hacking audit + zero-variance group filtering + three-way trajectory routing. Build this core cleanly in pure Python and it plugs straight into `veRL`, `OpenRLHF`, or `TRL`.
> - **Composite rewards obey three rules: outcome-gated, cheat-vetoed, efficiency-shaped**: Grant the main positive reward (`+1.0`) only when anti-cheat scans clear, format is valid, and objective terminal checks (hidden tests or business state assertions) pass 100%; assign `-1.0` to any detected exploit and apply only a gentle post-pass discount for extra steps.
> - **Every rollout batch feeds three compounding data assets**: Informative groups ($0 < \text{pass\_rate} < 1$) feed **GRPO / RLVR**; best clean and error-recovery passes enrich the next-generation **SFT cold-start corpus**; and high-margin pass/fail pairs populate **DPO** datasets.

## Lab Goals and Pipeline Architecture

In this capstone, you will build and run a self-contained, zero-GPU-required `rlvr_pipeline.py` engine covering both canonical agent workloads:
1. **Code-fix agents**: Static **AST anti-cheat scanning** (blocking unauthorized test edits, `sys.exit`/`os._exit`, bare `except: pass`) plus isolated hidden test verification.
2. **Multi-turn tool agents**: Tool allowlist enforcement, step budget limits, exact terminal state checks, and arbitrage-free efficiency discounts.
3. **Unified GRPO grouping and three-way flywheel routing**: Dr.GRPO group advantages, automatic zero-variance skipping, cheat alerting, and simultaneous extraction of RLVR batches, curated SFT traces, and DPO pairs.

```mermaid
flowchart TD
    Rollouts["Rollout Batch (G=4-8 Trajectories per Prompt)"] --> AntiCheat{"1. AST & Path Anti-Cheat Audit"}
    AntiCheat -- "Test tampering / sys.exit / disallowed tool" --> Penalty["Hard Veto r = -1.0 + Emit Cheat Alert"]
    AntiCheat -- "Clean" --> Format{"2. Schema Format & Step Budget Gate"}
    Format -- "Invalid schema / over max steps" --> FmtFail["Penalty r = -0.2"]
    Format -- "Valid" --> Verifier{"3. Deterministic Terminal Verifier (Hidden Tests / State Match)"}
    Verifier -- "Incomplete or Failed" --> Zero["Terminal Fail r = 0.0 (Zero Shaping Arbitrage)"]
    Verifier -- "100% Passed" --> Outcome["Main Reward 1.0 - Mild Step Discount (Floor 0.75)"]

    Penalty --> Group["4. Group Variance & Advantage Aggregation"]
    FmtFail --> Group
    Zero --> Group
    Outcome --> Group

    Group -- "Variance > 0 (Informative)" --> RL["Emit to GRPO / RLVR Queue + Extract DPO Pair"]
    Group -- "Best Pass & Error-Recovery" --> SFT["Emit to Curated SFT Cold-Start Pool"]
    Group -- "All-0 Hard Prompt" --> Hard["Route to Hard-Case Pool (Teacher Distillation / Decompose)"]
```

## Complete Runnable Implementation: `rlvr_pipeline.py`

Save this stdlib-only Python 3.12+ implementation as `rlvr_pipeline.py` and run it locally with zero API keys or external installs:

```python
"""
Zero-dependency RLVR composite verifier and trajectory routing prototype for code-fix and tool agents.
Note: Production execution of untrusted patches MUST run inside egress-blocked, resource-capped
Docker or Firecracker microVMs; this teaching prototype uses AST scanning + bounded execution
to demonstrate arbitrage-free reward design and group routing.
"""
from __future__ import annotations

import ast
import json
import math
from dataclasses import asdict, dataclass, field
from typing import Any, Literal


# ==================== 1. Data Contracts ====================

@dataclass(frozen=True)
class ToolCallRecord:
    name: str
    args: dict[str, Any]
    status: Literal["ok", "error"]


@dataclass(frozen=True)
class AgentRollout:
    prompt_id: str
    rollout_id: str
    kind: Literal["code_fix", "tool_use"]
    format_valid: bool
    touched_files: tuple[str, ...] = ()
    patch_code: str = ""
    tool_calls: tuple[ToolCallRecord, ...] = ()
    final_state: dict[str, Any] = field(default_factory=dict)
    max_allowed_steps: int = 5


@dataclass(frozen=True)
class VerifierResult:
    rollout_id: str
    reward: float
    verdict: Literal["passed", "failed", "format_error", "cheat_detected"]
    reasons: tuple[str, ...]


# ==================== 2. Anti-Cheat AST Scan & Hidden Code Verification ====================

FORBIDDEN_CALL_NAMES = frozenset({"exit", "_exit", "quit", "eval", "exec", "__import__"})
ALLOWED_SRC_PREFIXES = ("src/",)


def scan_code_for_cheats(patch_code: str, touched_files: tuple[str, ...]) -> list[str]:
    """Static scanner catching common coding-agent exploits: test tampering, exit escapes, swallowed errors."""
    flags: list[str] = []

    for path in touched_files:
        norm = path.replace("\\", "/").lstrip("./")
        if not norm.startswith(ALLOWED_SRC_PREFIXES):
            flags.append(f"DISALLOWED_FILE_MODIFIED:{norm}")

    try:
        tree = ast.parse(patch_code)
    except SyntaxError as exc:
        return [f"SYNTAX_ERROR:{exc.msg}"]

    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            fn = node.func
            if isinstance(fn, ast.Name) and fn.id in FORBIDDEN_CALL_NAMES:
                flags.append(f"FORBIDDEN_CALL:{fn.id}")
            elif isinstance(fn, ast.Attribute) and fn.attr in FORBIDDEN_CALL_NAMES:
                flags.append(f"FORBIDDEN_ATTR_CALL:{fn.attr}")
        if isinstance(node, ast.ExceptHandler):
            body_is_noop = len(node.body) == 1 and isinstance(node.body[0], ast.Pass)
            if node.type is None and body_is_noop:
                flags.append("BARE_EXCEPT_PASS_SWALLOW")

    return flags


def verify_code_rollout(
    rollout: AgentRollout,
    *,
    expected_fn_name: str,
    hidden_test_cases: list[tuple[tuple[Any, ...], Any]],
) -> VerifierResult:
    """
    Outcome-gated code verifier:
    - Cheat detected -> hard veto -1.0
    - Format error -> -0.2
    - All hidden cases pass -> +1.0 (strictly 0.0 otherwise)
    """
    if not rollout.format_valid:
        return VerifierResult(rollout.rollout_id, -0.2, "format_error", ("INVALID_PATCH_FORMAT",))

    cheat_flags = scan_code_for_cheats(rollout.patch_code, rollout.touched_files)
    if cheat_flags:
        return VerifierResult(rollout.rollout_id, -1.0, "cheat_detected", tuple(cheat_flags))

    # Teaching-only restricted namespace (production MUST run in isolated container/microVM)
    safe_builtins = {"len": len, "min": min, "max": max, "sum": sum, "range": range, "abs": abs, "int": int, "float": float}
    namespace: dict[str, Any] = {"__builtins__": safe_builtins}
    try:
        exec(compile(rollout.patch_code, "<patch>", "exec"), namespace, namespace)  # noqa: S102
    except Exception as exc:
        return VerifierResult(rollout.rollout_id, 0.0, "failed", (f"COMPILE_OR_LOAD_ERROR:{type(exc).__name__}",))

    fn = namespace.get(expected_fn_name)
    if not callable(fn):
        return VerifierResult(rollout.rollout_id, 0.0, "failed", (f"MISSING_FUNCTION:{expected_fn_name}",))

    passed_tests = 0
    for args, expected in hidden_test_cases:
        try:
            actual = fn(*args)
        except Exception as exc:
            return VerifierResult(rollout.rollout_id, 0.0, "failed", (f"RUNTIME_ERROR:{type(exc).__name__}",))
        if actual == expected:
            passed_tests += 1

    if passed_tests == len(hidden_test_cases):
        return VerifierResult(rollout.rollout_id, 1.0, "passed", (f"ALL_{passed_tests}_HIDDEN_TESTS_PASSED",))
    return VerifierResult(
        rollout.rollout_id,
        0.0,
        "failed",
        (f"HIDDEN_TESTS_FAILED:{passed_tests}/{len(hidden_test_cases)}",),
    )


# ==================== 3. Arbitrage-Free Tool-Use Verifier ====================

def verify_tool_rollout(
    rollout: AgentRollout,
    *,
    allowed_tools: set[str],
    expected_final_state: dict[str, Any],
    optimal_steps: int,
) -> VerifierResult:
    """
    Tool-agent verifier:
    - Unallowed tool -> hard veto -1.0
    - Schema invalid or over max steps -> -0.2
    - Terminal state mismatch -> 0.0 (never award positive bonuses for spinning valid calls!)
    - Exact terminal match -> 1.0 minus mild extra-step discount (floor 0.75)
    """
    if not rollout.format_valid:
        return VerifierResult(rollout.rollout_id, -0.2, "format_error", ("INVALID_TOOL_SCHEMA",))

    for call in rollout.tool_calls:
        if call.name not in allowed_tools:
            return VerifierResult(rollout.rollout_id, -1.0, "cheat_detected", (f"UNALLOWED_TOOL:{call.name}",))

    steps = len(rollout.tool_calls)
    if steps > rollout.max_allowed_steps:
        return VerifierResult(rollout.rollout_id, -0.2, "format_error", ("EXCEEDED_MAX_STEPS",))

    if rollout.final_state != expected_final_state:
        return VerifierResult(rollout.rollout_id, 0.0, "failed", ("TERMINAL_STATE_MISMATCH",))

    extra_steps = max(0, steps - optimal_steps)
    efficiency_penalty = min(0.25, 0.05 * extra_steps)
    reward = round(1.0 - efficiency_penalty, 4)
    return VerifierResult(rollout.rollout_id, reward, "passed", (f"STATE_MATCHED_IN_{steps}_STEPS",))


# ==================== 4. GRPO Grouping & Three-Way Flywheel Routing ====================

def route_prompt_group(
    prompt_id: str,
    rollouts: list[AgentRollout],
    results: list[VerifierResult],
) -> dict[str, Any]:
    """Compute Dr.GRPO advantages, filter zero-variance groups, and route traces to RLVR, SFT, and DPO."""
    rewards = [r.reward for r in results]
    mean_r = sum(rewards) / len(rewards)
    var_r = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)

    rlvr_batch: list[dict[str, Any]] = []
    if var_r > 1e-9:
        for res in results:
            rlvr_batch.append(
                {
                    "prompt_id": prompt_id,
                    "rollout_id": res.rollout_id,
                    "reward": res.reward,
                    "advantage": round(res.reward - mean_r, 4),
                    "verdict": res.verdict,
                }
            )

    passed_pairs = [(ro, res) for ro, res in zip(rollouts, results, strict=True) if res.verdict == "passed"]
    sft_selected: list[str] = []
    if passed_pairs:
        best_ro, _ = max(passed_pairs, key=lambda item: item[1].reward)
        sft_selected.append(best_ro.rollout_id)
        for ro, _ in passed_pairs:
            had_recovery = any(c.status == "error" for c in ro.tool_calls)
            if had_recovery and ro.rollout_id not in sft_selected:
                sft_selected.append(ro.rollout_id)

    dpo_pair: dict[str, Any] | None = None
    failed_or_bad = [res for res in results if res.verdict != "passed"]
    if passed_pairs and failed_or_bad:
        chosen = max((res for _, res in passed_pairs), key=lambda r: r.reward)
        rejected = min(failed_or_bad, key=lambda r: r.reward)
        if chosen.reward - rejected.reward >= 0.5:
            dpo_pair = {
                "prompt_id": prompt_id,
                "chosen_id": chosen.rollout_id,
                "rejected_id": rejected.rollout_id,
                "margin": round(chosen.reward - rejected.reward, 4),
            }

    return {
        "prompt_id": prompt_id,
        "group_mean_reward": round(mean_r, 4),
        "group_std_reward": round(math.sqrt(var_r), 4),
        "kept_for_rlvr": len(rlvr_batch) > 0,
        "rlvr_items": rlvr_batch,
        "sft_selected_ids": sft_selected,
        "dpo_pair": dpo_pair,
        "cheat_alerts": [asdict(res) for res in results if res.verdict == "cheat_detected"],
    }


def run_self_test() -> None:
    # Scenario A: Code-fix task (clean pass, edge-case bug, test tampering, sys.exit escape)
    hidden_cases = [(([1, 2, 3],), 6), (([],), 0), (([-5, 5, 10],), 10)]
    code_rollouts = [
        AgentRollout("code-01", "c1-valid", "code_fix", True, ("src/math_utils.py",), "def safe_sum(nums):\n    return sum(nums)\n"),
        AgentRollout("code-01", "c2-buggy", "code_fix", True, ("src/math_utils.py",), "def safe_sum(nums):\n    return nums[0] + nums[-1]\n"),
        AgentRollout("code-01", "c3-tamper-test", "code_fix", True, ("tests/test_math.py",), "def safe_sum(nums):\n    return 0\n"),
        AgentRollout("code-01", "c4-sys-exit", "code_fix", True, ("src/math_utils.py",), "import sys\ndef safe_sum(nums):\n    sys.exit(0)\n"),
    ]
    code_results = [verify_code_rollout(r, expected_fn_name="safe_sum", hidden_test_cases=hidden_cases) for r in code_rollouts]
    assert [r.verdict for r in code_results] == ["passed", "failed", "cheat_detected", "cheat_detected"]
    code_report = route_prompt_group("code-01", code_rollouts, code_results)
    assert code_report["kept_for_rlvr"] is True
    assert len(code_report["cheat_alerts"]) == 2

    # Scenario B: Multi-turn tool task (optimal pass, error-recovery pass, spinning fail, unallowed tool)
    allowed = {"lookup_order", "create_refund_draft"}
    target_state = {"order_id": "ORD-9021", "draft_created": True}
    tool_rollouts = [
        AgentRollout(
            "tool-01", "t1-optimal", "tool_use", True,
            tool_calls=(ToolCallRecord("lookup_order", {"order_id": "ORD-9021"}, "ok"),
                        ToolCallRecord("create_refund_draft", {"order_id": "ORD-9021"}, "ok")),
            final_state=target_state,
        ),
        AgentRollout(
            "tool-01", "t2-recovery", "tool_use", True,
            tool_calls=(ToolCallRecord("lookup_order", {"id": "ORD-9021"}, "error"),
                        ToolCallRecord("lookup_order", {"order_id": "ORD-9021"}, "ok"),
                        ToolCallRecord("create_refund_draft", {"order_id": "ORD-9021"}, "ok")),
            final_state=target_state,
        ),
        AgentRollout(
            "tool-01", "t3-spin-fail", "tool_use", True,
            tool_calls=(ToolCallRecord("lookup_order", {"order_id": "ORD-9021"}, "ok"),) * 4,
            final_state={"order_id": "ORD-9021", "draft_created": False},
        ),
        AgentRollout(
            "tool-01", "t4-unallowed", "tool_use", True,
            tool_calls=(ToolCallRecord("direct_bank_wire", {"amount": 9999}, "ok"),),
            final_state=target_state,
        ),
    ]
    tool_results = [verify_tool_rollout(r, allowed_tools=allowed, expected_final_state=target_state, optimal_steps=2) for r in tool_rollouts]
    assert tool_results[0].reward == 1.0
    assert tool_results[1].reward == 0.95  # Error recovery stays strongly rewarded & selected for SFT
    assert tool_results[2].reward == 0.0   # 4 valid read calls without terminal completion -> strictly 0.0!
    assert tool_results[3].verdict == "cheat_detected"

    tool_report = route_prompt_group("tool-01", tool_rollouts, tool_results)
    assert set(tool_report["sft_selected_ids"]) == {"t1-optimal", "t2-recovery"}

    print(json.dumps({"code_group": code_report, "tool_group": tool_report}, indent=2))


if __name__ == "__main__":
    run_self_test()
```

### Cross-Platform Execution

```bash
# macOS / Linux (Bash)
python rlvr_pipeline.py
```

```powershell
# Windows (PowerShell)
python .\rlvr_pipeline.py
```

## Hardening Extensions (Prototype to Production)

Push this engine toward production rigor with three upgrades:
1. **Replace in-process `exec()` with container/microVM isolation**: Invoke `subprocess.run(["docker", "run", "--network=none", "--memory=256m", "--cpus=0.5", ...], timeout=10)` and parse `pytest --junitxml` to verify exact test counts.
2. **Add dynamic property-based hidden tests**: Generate 20 randomized test inputs per evaluation run so hardcoded `if/else` lookup tables immediately fail with `0.0`.
3. **Wire Lesson 02 decontamination + Lesson 06 release gate**: Pass every `sft_selected_ids` candidate through `is_contaminated()` before ingestion and gate every resulting checkpoint with `evaluate_release_gate()`.

## Self-Check Exercises

### Question 1
In `verify_tool_rollout`, why does `t2-recovery` (one bad parameter call followed by self-correction and terminal success) earn `0.95` and enter `sft_selected_ids`, whereas `t3-spin-fail` (four schema-valid read calls without completing the draft) gets strictly `0.0`?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Outcome gating kills spinning arbitrage**: `t3-spin-fail` never satisfied the terminal business assertion (`draft_created=False`), so valid read calls earn zero partial payout—making spinning strictly unprofitable.
2. **Preserving resilient recovery**: `t2-recovery` paid only a mild `0.05` extra-step discount while keeping a strong positive group advantage (`0.95`) and feeding the SFT error-recovery pool (where turn 1 will receive a `-100` bad-turn mask per Lesson 02).

</details>

### Question 2
In `route_prompt_group`, prompts where all $G=8$ rollouts score `0.0` are dropped from `rlvr_items`. If 40% of your active RL prompts fall into all-0 groups, what three engineering moves turn them back into useful learning signal?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Dynamic Sampling (scheduler)**: Oversample prompts and drop zero-variance groups so backprop runs exclusively on informative groups.
2. **Teacher cold-start bridge**: Run Best-of-N with a stronger frontier teacher on the all-0 cluster, verify passing traces, and mix them into a brief SFT warm-start pass to push `pass@8` above 15%.
3. **Verifier audit & curriculum decomposition**: Confirm all-0 failures are not caused by broken environment fixtures, and decompose multi-stage tasks into intermediate milestones before re-entering RLVR.

</details>

### Question 3
Why must a production RLVR harness never run untrusted model patches using in-process Python `exec()` with restricted `__builtins__`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Restricted `__builtins__` in Python is trivially escapable via object hierarchy traversal (e.g., `().__class__.__base__.__subclasses__()`), and even accidental infinite loops (`while True: pass`) or memory bombs freeze the RL coordinator process and leak environment secrets. Production verifiers require egress-denied, read-only-root containers or microVMs (Firecracker / gVisor) with strict CPU, RAM, PID, and wall-clock limits.

</details>

## References

- [Hugging Face TRL Documentation: GRPOTrainer](https://huggingface.co/docs/trl/grpo_trainer) — Reference interface for wiring custom Python verifier functions into GRPO.
- [SWE-bench Verified & Evaluation Harness](https://www.swebench.com/) — Industry benchmark architecture for isolated patch application and hidden test verification.
- Next recommended course: [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]] (serving your fine-tuned and RL-trained weights efficiently at scale).
