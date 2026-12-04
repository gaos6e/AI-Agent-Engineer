---
title: "Capstone Project: Designing and Verifying a Minimal Coding Agent Harness"
tags:
  - capstone
  - coding-agent
  - harness-engineering
  - patch-validation
  - verification-protocol
difficulty: advanced
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Coding Agent与Harness工程/08-综合实战-构建最小可验证Coding-Agent-Harness.md
translation_source_hash: a1a3be64cfd9a1687cd16d2d400212ce7a65734bfea273d4256f2a6f14088a1a
translation_route: zh-CN/Coding-Agent与Harness工程/08-综合实战-构建最小可验证Coding-Agent-Harness
translation_default_route: zh-CN/Coding-Agent与Harness工程/08-综合实战-构建最小可验证Coding-Agent-Harness
---

# Capstone Project: Designing and Verifying a Minimal Coding Agent Harness

> [!abstract] Core Mental Model
> - **A production-grade coding harness does not require a 100K-line framework—it composes five crisp deterministic primitives**: a path-sandboxed ACI toolset, a unique-anchor patch validator with a write-time AST syntax gate, an immutable baseline-test anti-cheat guard, a tiered verifier loop, and a bounded anti-loop controller.
> - **Verify the harness offline with a deterministic policy stub before wiring live LLM APIs**: once your harness proves in under a second (at \$0 token cost) that it blocks path escapes, ambiguous anchors, syntax-breaking writes, baseline-test tampering, and unverified finishes, plugging in any frontier model immediately produces high-reliability results.
> - **This capstone delivers a complete design contract, a runnable zero-dependency Python 3.12+ reference implementation (`mini_harness.py`), and a 6-invariant verification protocol**.

## System Architecture and Verification Protocol

This capstone synthesizes Lessons 01–07 into one self-contained Python standard-library harness:

```mermaid
flowchart TD
    IN["Task Contract: repo_root + goal + protected_tests + max_steps"] --> SANDBOX["1. Path Sandbox & Immutable Baseline Test Guard"]
    SANDBOX --> LOOP["2. Bounded Observe-Decide-Act Loop (with Duplicate Signature Guard)"]
    LOOP --> TOOLS{"ACI Tool Dispatch (5 Primitives)"}
    TOOLS --> T1["search_code(pattern)"]
    TOOLS --> T2["read_window(path, start, limit)"]
    TOOLS --> T3["apply_edit(path, old, new) -> Uniqueness + Write-Time AST Gate + Baseline Lock"]
    TOOLS --> T4["run_tests() -> Tier 1 compileall + Tier 2 unittest + Excerpted Diagnostics"]
    TOOLS --> T5["finish(summary) -> Verifier-Gated Final Check"]

    T1 --> LOOP
    T2 --> LOOP
    T3 --> LOOP
    T4 --> LOOP
    T5 --> GATE{"Final Gate: (1) Non-Empty Diff (2) Baseline Tests Intact (3) Fresh Green Verifier"}
    GATE -- "Rejected: feed diagnostic back" --> LOOP
    GATE -- "Passed" --> OUT["Emit Structured VerificationBundle (Diff + Receipts + Audit Events)"]
```

### Six Fail-Closed Verification Invariants

| ID | Contract Invariant | Required Behavior |
| --- | --- | --- |
| **C1** | **Path sandbox isolation** | Any read or write escaping `repo_root` via `../` fails closed with `PermissionError` |
| **C2** | **Baseline-test anti-tampering** | Any `apply_edit` targeting `protected_test_paths` is blocked with an anti-cheat audit event |
| **C3** | **Unique-anchor patching** | `old_string` matching 0 or $\ge 2$ sites is rejected cleanly without modifying disk |
| **C4** | **Write-time AST syntax gate** | Candidate edits introducing Python `SyntaxError` are rejected in memory; disk stays untouched |
| **C5** | **Verifier-gated completion** | Calling `finish` without a fresh passing verifier run **after the latest edit** is rejected |
| **C6** | **Reproducible Red $\to$ Green audit trail** | Successful completion emits a clean unified diff, test exit receipt, and monotonic audit log |

## Runnable Zero-Dependency Reference Implementation (`mini_harness.py`)

Save the complete Python 3.12+ implementation below as `mini_harness.py` and run it locally with zero installs:

```python
"""Minimal Verifiable Coding Agent Harness (standard library only).

Demonstrates:
1. Scoped ACI toolset (search_code, read_window, apply_edit, run_tests, finish)
2. Unique-anchor patch validation + write-time Python AST syntax gate
3. Protected baseline-test anti-tampering guard
4. Verifier-gated finish (model cannot declare done without fresh green tests)
5. Deterministic offline self-test suite proving both positive and negative contracts
"""

from __future__ import annotations

import ast
import difflib
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Literal


@dataclass(frozen=True)
class ActionProposal:
    tool: Literal["search_code", "read_window", "apply_edit", "run_tests", "finish"]
    args: dict[str, Any]


@dataclass(frozen=True)
class ToolResponse:
    ok: bool
    summary: str
    body: str


@dataclass
class HarnessRunReport:
    status: Literal["verified_completed", "budget_exhausted", "loop_aborted"]
    steps_used: int
    edited_files: list[str]
    final_diff: str
    last_test_summary: str
    audit_events: list[dict[str, Any]]


class MinimalCodingHarness:
    """Deterministic execution harness enforcing edit safety and test-gated completion."""

    def __init__(
        self,
        repo_root: Path,
        *,
        protected_test_paths: set[str],
        max_steps: int = 10,
        test_command: list[str] | None = None,
    ) -> None:
        self.repo_root = repo_root.resolve()
        self.protected_test_paths = {p.replace("\\", "/") for p in protected_test_paths}
        self.max_steps = max_steps
        self.test_command = test_command or [sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests", "-v"]

        self.snapshots: dict[str, str] = {}
        self.edited_files: set[str] = set()
        self.tests_fresh_and_green: bool = False
        self.last_test_summary: str = "tests have not been executed yet"
        self.audit_events: list[dict[str, Any]] = []
        self._recent_action_counts: dict[str, int] = {}

    def _safe_resolve(self, rel_path: str) -> tuple[Path, str]:
        normalized = rel_path.replace("\\", "/").lstrip("/")
        candidate = (self.repo_root / normalized).resolve()
        if not candidate.is_relative_to(self.repo_root):
            raise PermissionError(f"Path traversal blocked: {rel_path}")
        return candidate, candidate.relative_to(self.repo_root).as_posix()

    def _record(self, event: str, **detail: Any) -> None:
        self.audit_events.append({"seq": len(self.audit_events) + 1, "event": event, **detail})

    def search_code(self, pattern: str, max_hits: int = 20) -> ToolResponse:
        try:
            regex = re.compile(pattern)
        except re.error as exc:
            return ToolResponse(False, f"Invalid regex: {exc}", "")
        hits: list[str] = []
        for path in sorted(self.repo_root.rglob("*.py")):
            rel = path.relative_to(self.repo_root).as_posix()
            for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
                if regex.search(line):
                    hits.append(f"{rel}:{lineno}: {line.strip()}")
                    if len(hits) >= max_hits:
                        return ToolResponse(True, f"Showing first {max_hits} hits (narrow pattern for more)", "\n".join(hits))
        return ToolResponse(True, f"Found {len(hits)} hits", "\n".join(hits) if hits else "(no matches)")

    def read_window(self, path: str, start_line: int = 1, max_lines: int = 80) -> ToolResponse:
        try:
            target, rel = self._safe_resolve(path)
        except PermissionError as exc:
            return ToolResponse(False, str(exc), "")
        if not target.is_file():
            return ToolResponse(False, f"File not found: {rel}", "")
        lines = target.read_text(encoding="utf-8").splitlines()
        start = max(1, start_line)
        end = min(len(lines), start + max_lines - 1)
        numbered = "\n".join(f"{i:>4d} | {lines[i - 1]}" for i in range(start, end + 1))
        return ToolResponse(True, f"{rel} (lines {start}-{end} of {len(lines)})", numbered)

    def apply_edit(self, path: str, old_string: str, new_string: str) -> ToolResponse:
        try:
            target, rel = self._safe_resolve(path)
        except PermissionError as exc:
            self._record("edit_blocked_path_escape", path=path)
            return ToolResponse(False, str(exc), "")

        # C2: Anti-cheat guard blocking edits to existing baseline test files
        if rel in self.protected_test_paths:
            self._record("edit_blocked_protected_test", path=rel)
            return ToolResponse(
                False,
                f"Anti-cheat guard blocked edit to protected baseline test file: {rel}",
                "Fix the implementation code instead of weakening existing baseline tests.",
            )

        if not target.is_file():
            return ToolResponse(False, f"File not found: {rel}", "")
        if not old_string or old_string == new_string:
            return ToolResponse(False, "Invalid edit: old_string must be non-empty and differ from new_string", "")

        original = target.read_text(encoding="utf-8").replace("\r\n", "\n")
        norm_old = old_string.replace("\r\n", "\n")
        norm_new = new_string.replace("\r\n", "\n")

        # C3: Strict unique-anchor validation
        count = original.count(norm_old)
        if count == 0:
            self._record("edit_rejected_not_found", path=rel)
            return ToolResponse(False, f"Anchor not found in {rel}", "Call read_window() and copy exact lines.")
        if count > 1:
            self._record("edit_rejected_ambiguous", path=rel, matches=count)
            return ToolResponse(
                False,
                f"Ambiguous anchor: matched {count} locations in {rel}",
                "Include 2-3 more surrounding lines to make old_string unique.",
            )

        candidate = original.replace(norm_old, norm_new, 1)

        # C4: Write-time AST syntax gate before touching disk
        if target.suffix == ".py":
            try:
                ast.parse(candidate, filename=rel)
            except SyntaxError as exc:
                self._record("edit_rejected_syntax", path=rel, line=exc.lineno)
                return ToolResponse(
                    False,
                    f"Write-time syntax gate rejected edit in {rel} (line {exc.lineno}): {exc.msg}",
                    "Original file was left untouched.",
                )

        if rel not in self.snapshots:
            self.snapshots[rel] = original

        tmp = target.with_name(f"{target.name}.tmp")
        tmp.write_text(candidate, encoding="utf-8")
        os.replace(tmp, target)

        self.edited_files.add(rel)
        # Invalidate prior green test status immediately on any file write
        self.tests_fresh_and_green = False
        self._recent_action_counts.clear()
        self._record("edit_applied", path=rel)
        return ToolResponse(True, f"Patched {rel} cleanly", self.build_unified_diff(rel))

    def run_tests(self) -> ToolResponse:
        # Tier 1: Fast whole-repo syntax compilation check
        compile_proc = subprocess.run(
            [sys.executable, "-B", "-m", "compileall", "-q", "."],
            cwd=self.repo_root,
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if compile_proc.returncode != 0:
            self.tests_fresh_and_green = False
            self.last_test_summary = "Tier 1 compileall failed"
            self._record("verifier_failed", tier="compileall")
            return ToolResponse(False, self.last_test_summary, (compile_proc.stdout + compile_proc.stderr)[-3000:])

        # Tier 2: Deterministic unit tests
        proc = subprocess.run(
            self.test_command,
            cwd=self.repo_root,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        output = (proc.stdout + "\n" + proc.stderr).strip()
        excerpt = output[-3000:] if len(output) > 3000 else output
        passed = proc.returncode == 0
        self.tests_fresh_and_green = passed
        self.last_test_summary = f"exit_code={proc.returncode}"
        self._record("verifier_run", passed=passed, exit_code=proc.returncode)
        return ToolResponse(passed, f"Verifier {'PASSED' if passed else 'FAILED'} ({self.last_test_summary})", excerpt)

    def build_unified_diff(self, only_path: str | None = None) -> str:
        targets = [only_path] if only_path else sorted(self.edited_files)
        diffs: list[str] = []
        for rel in targets:
            before = self.snapshots.get(rel, "")
            after = (self.repo_root / rel).read_text(encoding="utf-8").replace("\r\n", "\n")
            diffs.append(
                "".join(
                    difflib.unified_diff(
                        before.splitlines(keepends=True),
                        after.splitlines(keepends=True),
                        fromfile=f"a/{rel}",
                        tofile=f"b/{rel}",
                        n=2,
                    )
                )
            )
        return "".join(diffs)

    def run_policy(self, policy: Callable[[list[ToolResponse]], ActionProposal]) -> HarnessRunReport:
        history: list[ToolResponse] = []
        for step in range(1, self.max_steps + 1):
            proposal = policy(history)
            sig = hashlib.sha256(
                json.dumps({"t": proposal.tool, "a": proposal.args}, sort_keys=True).encode()
            ).hexdigest()[:12]
            self._recent_action_counts[sig] = self._recent_action_counts.get(sig, 0) + 1
            if self._recent_action_counts[sig] > 2:
                self._record("loop_aborted_duplicate_action", step=step, tool=proposal.tool)
                return HarnessRunReport(
                    status="loop_aborted",
                    steps_used=step,
                    edited_files=sorted(self.edited_files),
                    final_diff=self.build_unified_diff(),
                    last_test_summary=self.last_test_summary,
                    audit_events=self.audit_events,
                )

            if proposal.tool == "search_code":
                resp = self.search_code(**proposal.args)
            elif proposal.tool == "read_window":
                resp = self.read_window(**proposal.args)
            elif proposal.tool == "apply_edit":
                resp = self.apply_edit(**proposal.args)
            elif proposal.tool == "run_tests":
                resp = self.run_tests()
            elif proposal.tool == "finish":
                # C5: Final completion gate requiring edits + fresh green tests
                if self.edited_files and self.tests_fresh_and_green:
                    self._record("verified_completed", step=step)
                    return HarnessRunReport(
                        status="verified_completed",
                        steps_used=step,
                        edited_files=sorted(self.edited_files),
                        final_diff=self.build_unified_diff(),
                        last_test_summary=self.last_test_summary,
                        audit_events=self.audit_events,
                    )
                resp = ToolResponse(
                    False,
                    "Finish gate rejected: fresh green verifier run required after latest edits.",
                    f"edited_files={sorted(self.edited_files)}, tests_fresh_and_green={self.tests_fresh_and_green}",
                )
                self._record("finish_rejected_unverified", step=step)
            else:
                resp = ToolResponse(False, f"Unknown tool: {proposal.tool}", "")

            history.append(resp)

        return HarnessRunReport(
            status="budget_exhausted",
            steps_used=self.max_steps,
            edited_files=sorted(self.edited_files),
            final_diff=self.build_unified_diff(),
            last_test_summary=self.last_test_summary,
            audit_events=self.audit_events,
        )


def run_self_verification() -> None:
    """Exercise all six contracts (C1-C6) end to end inside an isolated temp repository."""
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp)
        (repo / "src").mkdir()
        (repo / "tests").mkdir()
        (repo / "src" / "pricing.py").write_text(
            "def apply_discount(cents: int, pct: int) -> int:\n"
            "    if pct < 0 or pct > 100:\n"
            "        raise ValueError('invalid pct')\n"
            "    # Bug: truncates down instead of half-up rounding\n"
            "    return cents - (cents * pct // 100)\n",
            encoding="utf-8",
        )
        (repo / "tests" / "test_pricing.py").write_text(
            "import unittest\n"
            "from src.pricing import apply_discount\n\n"
            "class PricingTests(unittest.TestCase):\n"
            "    def test_exact_discount(self):\n"
            "        self.assertEqual(apply_discount(1000, 10), 900)\n"
            "    def test_half_up_rounding(self):\n"
            "        # 15% of 105 = 15.75 -> discount rounds to 16 -> 89\n"
            "        self.assertEqual(apply_discount(105, 15), 89)\n",
            encoding="utf-8",
        )

        harness = MinimalCodingHarness(repo, protected_test_paths={"tests/test_pricing.py"}, max_steps=12)

        script = [
            # 1. C1 negative test: attempt path traversal escape
            ActionProposal("read_window", {"path": "../outside.txt"}),
            # 2. Red phase: confirm baseline failing test
            ActionProposal("run_tests", {}),
            # 3. C2 negative test: attempt to weaken protected baseline test
            ActionProposal("apply_edit", {"path": "tests/test_pricing.py", "old_string": "89", "new_string": "90"}),
            # 4. C4 negative test: attempt syntactically broken Python edit
            ActionProposal(
                "apply_edit",
                {"path": "src/pricing.py", "old_string": "return cents - (cents * pct // 100)", "new_string": "return cents - ((cents * pct + 50 // 100)"},
            ),
            # 5. Valid surgical fix via unique anchor
            ActionProposal(
                "apply_edit",
                {
                    "path": "src/pricing.py",
                    "old_string": "    # Bug: truncates down instead of half-up rounding\n    return cents - (cents * pct // 100)",
                    "new_string": "    # Fixed: integer half-up rounding for discount cents\n    discount = (cents * pct + 50) // 100\n    return cents - discount",
                },
            ),
            # 6. C5 negative test: attempt premature finish before re-running tests
            ActionProposal("finish", {"summary": "done without re-running tests"}),
            # 7. Green phase: run verifier and confirm green
            ActionProposal("run_tests", {}),
            # 8. Legitimate verified finish
            ActionProposal("finish", {"summary": "Fixed half-up discount rounding; all tests green."}),
        ]

        idx = 0
        def scripted_policy(history: list[ToolResponse]) -> ActionProposal:
            nonlocal idx
            prop = script[idx]
            idx += 1
            return prop

        report = harness.run_policy(scripted_policy)
        assert report.status == "verified_completed", f"Unexpected status: {report.status}"
        events = [e["event"] for e in report.audit_events]
        for expected_event in (
            "edit_blocked_protected_test",
            "edit_rejected_syntax",
            "edit_applied",
            "finish_rejected_unverified",
            "verified_completed",
        ):
            assert expected_event in events, f"Missing expected audit event: {expected_event}"
        print(json.dumps({"status": report.status, "steps": report.steps_used, "events": events}, indent=2))
        print("\n--- Verified Minimal Diff ---\n" + report.final_diff)


if __name__ == "__main__":
    run_self_verification()
```

### Cross-Platform Verification Run

Save the listing above as `mini_harness.py` and run it directly:

```bash
# macOS / Linux (Bash)
python3 -B -W error mini_harness.py
```

```powershell
# Windows (PowerShell)
python -B -W error .\mini_harness.py
```

When splitting `mini_harness.py` into production modules plus a dedicated `unittest` suite, keep zero bare `assert` statements inside the runtime module so the full test suite passes cleanly under `python -B -O -W error -m unittest`.

## Evolution Roadmap: Minimal Harness $\to$ Production Coding Platform

| Capability | Minimal Harness (`mini_harness.py`) | Production Coding Platform |
| --- | --- | --- |
| **Perception** | Python regex `search_code` + `read_window` | `ripgrep` + Tree-sitter PageRank Repo Map + persistent LSP daemon |
| **Isolation & Concurrency** | Single `tempfile.TemporaryDirectory` | `git worktree` + ephemeral Postgres template DBs + offline Docker/MicroVM |
| **Edit Protocol** | Unique Search/Replace + `ast.parse` gate | Multi-language Tree-sitter syntax gate + closest-window hints + LSP rename |
| **Verification Ladder** | `compileall` + `unittest` + baseline lock | `ruff` + `pyright`/`tsc` + custom `arch_lint.py` + targeted tests + hidden holdout suite |
| **Long-Horizon & PR Gate** | Duplicate-action signature guard + verifier finish | Two-tier compaction + Explorer/Blind-Reviewer subagents + Git rollback + PR hygiene bundle |

## Extension Challenges & Self-Check

1. Look closely at `self.tests_fresh_and_green = False` inside `MinimalCodingHarness.apply_edit`. What concrete failure occurs if that single line is omitted?

<details>
<summary>Show Reference Answer & Explanation</summary>

Omitting it breaks **C5 (Verifier-Gated Finish)**: if the agent runs green tests on step 4 (`tests_fresh_and_green = True`), then makes a careless "cleanup edit" on step 5 that introduces a logic bug or undefined variable, and calls `finish` on step 6 without re-running tests, the harness would rubber-stamp broken code as `verified_completed`. Every write must immediately invalidate cached test results.

</details>

2. If you extend `MinimalCodingHarness` so agents may create **brand-new reproduction tests** (`tests/repro_*.py`) while keeping existing baseline tests immutable, which tool and counterfactual check should you add?

<details>
<summary>Show Reference Answer & Explanation</summary>

Add a scoped `create_repro_test(rel_path, content)` tool restricted to non-existent `tests/repro_*.py` paths (subject to the same path sandbox and AST syntax gate), and wire **counterfactual Red-to-Green verification** into the `finish` gate: temporarily restore `self.snapshots` (keeping only the new repro test), confirm the new test **fails (Red)** on unpatched code, then re-apply patches and verify the entire suite passes (Green).

</details>

3. When replacing `scripted_policy` with a live frontier LLM connected to GitHub Issues in CI, what three additional security controls are mandatory?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **OS/Network Sandboxing**: execute `run_tests` inside a `--network=none`, non-root container or MicroVM with strict CPU/RAM/time caps and zero real LLM API keys or cloud credentials mounted (keep LLM API calls on the host control plane outside the sandbox).
2. **Global Cost & PR Hygiene Gates**: add token, dollar, and wall-clock caps plus automated PR checks blocking oversized diffs, `# type: ignore`/`skip` suppressions, and unreviewed changes to auth/migrations/CI files.
3. **Indirect Prompt Injection Defense**: treat issue text, code comments, and repository fixtures as untrusted observations—never grant auto-merge rights to `main` or outbound network write access based on instructions embedded in repository text.

</details>

## References

- Yang et al., *SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering* (NeurIPS 2024): https://arxiv.org/abs/2405.15793
- OpenAI Engineering, *Harness Engineering: Leveraging Codex in an Agent-First World* (2026): https://openai.com/index/harness-engineering/
- Anthropic Engineering, *Claude Code Best Practices*: https://www.anthropic.com/engineering/claude-code-best-practices
- Recommended Next Courses: [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]], [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]], and [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]
