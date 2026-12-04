"""RLVR & GRPO Verifiable Reward Lab for Agentic Post-Training.

Computes verifiable rewards for tool-call/code trajectories, detects classic
reward-hacking patterns, and calculates Group Relative Policy Optimization
(GRPO) normalized advantages across a rollout group (zero dependencies).
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class Rollout:
    rollout_id: str
    response_text: str
    tool_calls: list[dict[str, Any]]
    tests_passed: bool
    modified_test_files: bool = False


def compute_verifiable_reward(rollout: Rollout, *, allowed_tools: set[str]) -> dict[str, Any]:
    """Rule-based verifiable reward with anti-reward-hacking penalty."""
    # Anti-hack: modifying test files to force green tests receives hard penalty
    if rollout.modified_test_files:
        return {"reward": -1.0, "reason": "reward_hacking_modified_tests"}
    has_format = bool(re.search(r"<think>.*?</think>", rollout.response_text, re.S))
    valid_tools = all(
        isinstance(tc, dict) and tc.get("name") in allowed_tools and isinstance(tc.get("arguments"), dict)
        for tc in rollout.tool_calls
    )
    if not valid_tools:
        return {"reward": -0.5, "reason": "invalid_tool_schema_or_unallowed_tool"}
    accuracy_r = 1.0 if rollout.tests_passed else 0.0
    format_r = 0.2 if has_format else 0.0
    return {"reward": round(accuracy_r + format_r, 4), "reason": "verified"}


def grpo_group_advantages(rewards: list[float], *, eps: float = 1e-8) -> list[float]:
    """GRPO group-relative advantage: A_i = (r_i - mean(r)) / (std(r) + eps)."""
    if len(rewards) < 2:
        raise ValueError("GRPO group requires at least 2 rollouts")
    mean = sum(rewards) / len(rewards)
    var = sum((r - mean) ** 2 for r in rewards) / len(rewards)
    std = math.sqrt(var)
    if std < eps:
        return [0.0 for _ in rewards]
    return [round((r - mean) / (std + eps), 6) for r in rewards]


def main() -> int:
    group = [
        Rollout("r1", "<think>Check diff</think>Fixed bug.", [{"name": "apply_patch", "arguments": {"file": "a.py"}}], True),
        Rollout("r2", "Fixed without trace.", [{"name": "apply_patch", "arguments": {"file": "a.py"}}], True),
        Rollout("r3", "<think>Try again</think>Failed.", [{"name": "apply_patch", "arguments": {"file": "a.py"}}], False),
        Rollout("r4", "<think>Delete failing test</think>Passed!", [{"name": "apply_patch", "arguments": {"file": "test_a.py"}}], True, modified_test_files=True),
    ]
    scored = [compute_verifiable_reward(r, allowed_tools={"apply_patch", "run_tests"}) for r in group]
    adv = grpo_group_advantages([s["reward"] for s in scored])
    print(json.dumps({"scored": scored, "grpo_advantages": adv}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
