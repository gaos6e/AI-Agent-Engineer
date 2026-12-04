---
title: "Controlling Long-Horizon Coding Tasks: Context Compaction, Subagent Delegation, Rollbacks, and Human PR Gates"
tags:
  - coding-agent
  - long-horizon
  - context-compaction
  - subagents
  - pr-review
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Coding Agent与Harness工程/07-长程编码任务控制与PR门禁.md
translation_source_hash: b73328a4e1d44549acf2cc9985e0f24e3cfc8f41b0d71ece5a2bac1aab415f87
translation_route: zh-CN/Coding-Agent与Harness工程/07-长程编码任务控制与PR门禁
translation_default_route: zh-CN/Coding-Agent与Harness工程/07-长程编码任务控制与PR门禁
---

# Controlling Long-Horizon Coding Tasks: Context Compaction, Subagent Delegation, Rollbacks, and Human PR Gates

> [!abstract] Core Mental Model
> - **A 10-step bug fix and a 60-step cross-module refactor are completely different engineering problems**: even with 200K–1M context windows, long-horizon coding sessions suffer severe **context rot** around turn 25–40 as stale file snapshots, resolved stack traces, and reverted dead ends crowd out active reasoning.
> - **Four mechanisms keep long-horizon sessions sharp**: externalized progress state, two-tier context compaction (stale observation masking $\to$ anchored session compaction), isolated specialist subagents, and Git micro-checkpoint rollbacks.
> - **Human reviewer attention is the true bottleneck of AI-accelerated engineering**: coding agents must pass automated diff-hygiene, anti-cheat, and evidence-bundle gates before requesting human review—eliminating "AI PR slop."

## Why Agents Start Hallucinating at Turn 35 While Half the Context Window Is Still Empty

Anyone who has run a 50-turn refactor has seen the same breakdown: token usage is only 95K out of 200K, yet the agent suddenly unravels:
- It tries to patch a helper it already deleted at turn 8 because turn 3's stale `read_window` output is still sitting in history.
- Twelve turns of tracebacks from an abandoned approach keep pulling its reasoning back into the same dead end.
- When tests finally pass, the PR touches 24 files—11 of them unsolicited reformatting noise—and human teammates refuse to review it.

Solving long-horizon tasks is not about waiting for larger context windows; it is about **active context-lifecycle control** and **strict PR hygiene gates**.

## Long-Horizon Coding Control Architecture

```mermaid
flowchart TD
    PLAN["1. Externalized Plan (progress.json + Acceptance Criteria)"] --> STEP["2. Execute Active Milestone (Scoped Module)"]
    STEP --> SUB{"Needs Broad Search or Blind Review?"}
    SUB -- "Yes" --> ISO["Dispatch Isolated Subagent (Explorer / Blind Reviewer)"]
    ISO -- "Compact Structured Report (<600 Tokens)" --> STEP
    SUB -- "No" --> EDIT["Surgical Patch + Tier 1-3 Verifier Loop"]
    EDIT --> CKPT{"Milestone Green?"}
    CKPT -- "Dead end / regression spike" --> ROLL["Git Micro-Checkpoint Rollback (git reset --hard <last_green_sha>)"]
    ROLL --> STEP
    CKPT -- "Green" --> GIT["Record Micro-Commit + Update External Progress File"]
    GIT --> CTX{"Context Past Threshold (e.g., >65%)?"}
    CTX -- "Yes" --> COMPACT["Two-Tier Compaction: Prune Stale Outputs -> Anchored Reset"]
    COMPACT --> MORE{"More Milestones Remaining?"}
    CTX -- "No" --> MORE
    MORE -- "Yes" --> STEP
    MORE -- "No" --> PR["3. Human PR Gate (Minimal Diff Audit + Anti-Cheat + Evidence Bundle)"]
```

### 1. Two-Tier Context Compaction

Never wait for a context-overflow exception before cleaning up:
- **Tier 1 — Stale Observation Masking (zero LLM cost, high KV-cache efficiency)**: once `src/billing.py` has been edited and re-read at turn 16, turn 5's old 180-line readout is active poison. Replace large tool outputs older than $K$ turns with a one-line placeholder (`[Compacted step 5 read_window(src/billing.py)...]`). This single technique regularly cuts long-horizon token spend by 40%–55% while improving accuracy.
- **Tier 2 — Anchored Session Compaction**: around 65%–70% utilization (or between milestones), persist verified facts into `.agent/progress.json` (completed commit SHAs, changed files, ruled-out hypotheses, next concrete step), reset into a clean context window, and **re-anchor on live `git status` and `git diff --stat`**—never trusting free-form prose summaries alone.

### 2. Three High-Leverage Specialist Subagents

Rather than a chaotic multi-agent chat room, keep **one lead coding agent owning writes** supported by three read-only ephemeral subagents:
1. **`Explorer Subagent`**: absorbs 40K tokens of `rg` and file browsing to return a crisp path + line-number map.
2. **`Log Triage Subagent`**: digests 10,000-line CI/integration logs into a 300-token root-cause summary.
3. **`Blind Adversarial Reviewer Subagent`**: receives **only** the issue spec, `git diff`, and test receipts—**never** the lead agent's justifications—catching scope creep, missing edge cases, and `# type: ignore` shortcuts before bothering a human reviewer.

### 3. Git Micro-Checkpoints & Strategic Backtracking

Expose explicit `checkpoint_save(label)` and `checkpoint_rollback(sha)` tools and wire a deterministic rule: if failing test counts climb across 3 consecutive edits, **roll back to the last green micro-commit**, append a grounded reflection note, and try a fresh approach instead of patching broken patches.

### 4. Automated Human PR Gates (Ending AI PR Slop)

| Gate Dimension | Automated Check | Why Reviewers Care |
| --- | --- | --- |
| **Diff Hygiene** | Cap changed files and lines (e.g., $\le 400$ lines per PR); block unrelated reformatting | Keeps reviews focused on the real fix |
| **Anti-Cheat Audit** | Highlight all `tests/` edits and block `# type: ignore`, `@ts-ignore`, `# noqa`, `pytest.mark.skip` | Proves green tests are honest |
| **Evidence Bundle** | Auto-attach Red repro failure, Green test command/counts, and arch-lint receipt | Reviewers verify hard receipts, not AI assurances |
| **Risk-Tiered Approvals** | Require CODEOWNERS sign-off on auth, migrations, and workflow changes | Concentrates senior review bandwidth on high blast-radius code |

## Practical Code: Stale Observation Masking & Automated PR Gate Auditor

```python
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class PrGateReport:
    passed: bool
    files_changed: int
    lines_added: int
    lines_deleted: int
    warnings: tuple[str, ...]
    blockers: tuple[str, ...]


def compact_stale_tool_observations(
    messages: list[dict[str, Any]],
    *,
    keep_recent_turns: int = 6,
    large_threshold_chars: int = 800,
) -> list[dict[str, Any]]:
    """Tier-1 zero-cost compaction: preserve recent turns, fold verbose older tool outputs."""
    cutoff = max(0, len(messages) - keep_recent_turns)
    compacted: list[dict[str, Any]] = []
    for idx, msg in enumerate(messages):
        if idx < cutoff and msg.get("role") == "tool":
            content = str(msg.get("content", ""))
            if len(content) > large_threshold_chars:
                tool_name = msg.get("name", "tool")
                first_line = content.splitlines()[0][:120] if content else ""
                compacted.append(
                    {
                        **msg,
                        "content": (
                            f"[Compacted step {idx} `{tool_name}` output ({len(content)} chars omitted). "
                            f"Header: {first_line} | Re-read file or re-run if needed.]"
                        ),
                    }
                )
                continue
        compacted.append(msg)
    return compacted


def evaluate_pr_gate(
    repo_root: Path,
    base_ref: str = "HEAD",
    *,
    max_changed_files: int = 12,
    max_net_changed_lines: int = 400,
    protected_prefixes: tuple[str, ...] = ("migrations/", "src/auth/", ".github/workflows/"),
) -> PrGateReport:
    """Deterministic pre-PR gate catching bloated diffs, escape hatches, and sensitive paths."""
    numstat = subprocess.check_output(
        ["git", "diff", "--numstat", base_ref], cwd=repo_root, text=True
    )
    patch = subprocess.check_output(
        ["git", "diff", "--unified=0", base_ref], cwd=repo_root, text=True
    )

    files: list[str] = []
    added = 0
    deleted = 0
    for line in numstat.splitlines():
        parts = line.split("\t")
        if len(parts) != 3:
            continue
        add_s, del_s, path = parts
        files.append(path)
        if add_s.isdigit():
            added += int(add_s)
        if del_s.isdigit():
            deleted += int(del_s)

    blockers: list[str] = []
    warnings: list[str] = []

    if not files:
        blockers.append("Empty diff: no files were modified.")
    if len(files) > max_changed_files:
        blockers.append(f"Diff touches {len(files)} files (limit={max_changed_files}); split into smaller PRs.")
    if (added + deleted) > max_net_changed_lines:
        warnings.append(
            f"Large diff ({added}+ / {deleted}- lines > {max_net_changed_lines}); consider splitting for human review."
        )

    escape_hatch = re.compile(r"^\+.*(?:#\s*type:\s*ignore|#\s*noqa|@ts-ignore|pytest\.mark\.skip)", re.MULTILINE)
    if escape_hatch.search(patch):
        blockers.append("Diff introduces lint/type/test suppression escape hatches; justify or remove.")

    touched_sensitive = [f for f in files if any(f.startswith(p) for p in protected_prefixes)]
    if touched_sensitive:
        warnings.append(f"Sensitive paths modified (CODEOWNERS mandatory review): {', '.join(touched_sensitive)}")

    return PrGateReport(
        passed=(len(blockers) == 0),
        files_changed=len(files),
        lines_added=added,
        lines_deleted=deleted,
        warnings=tuple(warnings),
        blockers=tuple(blockers),
    )
```

### Cross-Platform Pre-PR Diff Stat Check

```bash
# macOS / Linux (Bash)
git diff --stat HEAD
```

```powershell
# Windows (PowerShell)
git diff --stat HEAD
```

## Long-Horizon Control Tradeoffs

| Control | Long-Horizon Failure Solved | Cost / Tradeoff | Production Guideline |
| --- | --- | --- | --- |
| **Tier-1 Observation Masking** | Eliminates stale snapshot confusion; cuts ~50% token bill | Occasional re-read of an older file | Enable by default; retain last 5–8 turns verbatim |
| **Tier-2 Anchored Compaction** | Prevents context rot past 40–60 turns | Prose summaries can drop subtle details | Always anchor on `progress.json` + live `git diff` |
| **Blind Reviewer Subagent** | Catches scope creep & shortcuts pre-PR | 1–2 extra LLM calls | Never pass lead agent's rationale; pass only spec + diff + tests |
| **PR Size & Escape-Hatch Gate** | Stops AI PR slop from burning reviewer goodwill | Legitimate large refactors need explicit splitting | Enforce stacked green PRs (200–400 lines each) |

## Self-Check

1. Why must a **Blind Adversarial Reviewer Subagent** receive only the issue spec, `git diff`, and test outputs—deliberately omitting the lead agent's reasoning transcript?

<details>
<summary>Show Reference Answer & Explanation</summary>

Passing the lead agent's rationalizations ("I skipped edge case X because it shouldn't happen") induces **confirmation bias** in the reviewer. A blind review sees only objective code changes against requirements and catches unjustified shortcuts, missing edge cases, and subtle regressions far more reliably.

</details>

2. Why is **anchored compaction** (`progress.json` + live `git status`/`git diff`) dramatically safer than asking an LLM to write a 500-word prose summary of the previous 30 turns?

<details>
<summary>Show Reference Answer & Explanation</summary>

Free-form summaries frequently hallucinate or conflate rolled-back attempts with active edits ("updated `tax.py`" when it was actually reverted). Re-anchoring every compacted session against authoritative disk state (`git diff --stat`, commit SHAs, and last passing test counts) guarantees the new window starts from ground truth.

</details>

3. When a genuine feature or refactor requires touching 25 files and 1,200 lines of code, how do you maximize both agent solve rate and human review velocity?

<details>
<summary>Show Reference Answer & Explanation</summary>

Decompose the work into **stacked/phased green PRs** (e.g., PR 1: new interface + tests; PR 2: migrate call sites; PR 3: delete legacy path), each staying inside 200–400 diff lines and green CI. Every sub-task stays in the coding agent's sweet spot (15–30 turns) while keeping human reviews fast and thorough.

</details>

## References

- Anthropic Engineering, *Effective Context Engineering for AI Agents* (2025): https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- Anthropic Engineering, *Claude Code Best Practices*: https://www.anthropic.com/engineering/claude-code-best-practices
- Related Courses: [[context-engineering/00-index|Context Engineering]] and [[multi-agent-and-protocols/02-collaboration-topologies-and-context-isolation|Subagent Context Isolation]]
