---
title: "Git Workflows: Branches, Diffs, Patches, and Coding Agent Worktrees"
tags:
  - AI-Agent-Engineer
  - git
  - worktree
  - diff
  - patch
  - coding-agent
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: API与系统工程/04-Git工程流-分支、Diff、Patch与Coding-Agent-Worktree隔离.md
translation_source_hash: 2f6d3e2713f42e0e0e76cd64f07cecbc8defd81cb534cf7a9b18db801ff9dbb0
translation_route: zh-CN/API与系统工程/04-Git工程流-分支、Diff、Patch与Coding-Agent-Worktree隔离
translation_default_route: zh-CN/API与系统工程/04-Git工程流-分支、Diff、Patch与Coding-Agent-Worktree隔离
---

# Git Workflows: Branches, Diffs, Patches, and Coding Agent Worktrees

> [!abstract] Core Mental Model
> - **Git is not just human collaboration tooling—it is a transactional filesystem and rollback engine for coding agents**: Without clean commit anchors and branch isolation, one hallucinated edit or stray reset wipes out hours of local work.
> - **Unified Diffs / Patches are high-signal edit protocols**: Asking an LLM to rewrite an entire 600-line file wastes output tokens and risks silent code deletion; anchored diffs verified with `git apply --check` validate minimal edits atomically before touching disk.
> - **`git worktree` is the production standard for concurrent coding agents**: Worktrees share one `.git` object store (near-zero disk bloat, instant creation) while giving each agent an isolated working tree, index, and branch—eliminating `.git/index.lock` collisions.

## Problem & Intuition: Why Coding Agents Must Never Edit Your Main Checkout Directly

Point an autonomous coding agent—or three parallel sub-agents—directly at your active development checkout, and four failures show up immediately:

1. **Uncommitted human work swept up or wiped out**: You have half-finished edits in `auth.py`. An agent runs `git add -A` or `git checkout -- .` in the same directory and silently bundles or erases your morning's work.
2. **Parallel sub-agents colliding on one working tree**: Agent A works on `issue-101` while Agent B works on `issue-102`. Sharing a directory and `.git/index` means branch switches corrupt the other agent's tests and trigger `fatal: Unable to create '.git/index.lock': File exists`.
3. **Full-file rewrites silently dropping logic**: When prompted to output a full 500-line file, LLMs frequently write `# ... rest of file unchanged ...` around line 320 and truncate real edge-case handlers.
4. **Stray artifacts sneaking into commits**: Without checking `git status --porcelain` and `git diff --stat`, agents accidentally commit 40 MB debug dumps or local `.env` files.

Treating Git as a deterministic state machine solves all four cleanly.

## Architecture & Mechanism: Shared Object Store + Worktree Isolation + Atomic Patching

```mermaid
flowchart TB
    MainRepo["Main Repo (.git Shared Object Store, Human on main/dev)"] --> WT1["Worktree A (../wt-issue-101, Branch agent/issue-101)"]
    MainRepo --> WT2["Worktree B (../wt-issue-102, Branch agent/issue-102)"]

    WT1 --> Apply1["1. Generate Patch -> git apply --check"]
    Apply1 --> Test1["2. Run Unit Tests Inside Isolated Worktree"]
    Test1 -->|"Tests Pass"| Diff1["3. Inspect git diff --stat & Open PR"]
    Test1 -->|"Fail / Budget Hit"| Clean1["4. git worktree remove --force (Clean Teardown)"]
```

### Three Core Mechanics to Master

1. **Git's three trees (Working Tree → Staging Index → Commit `HEAD`)**:
   - Anchor every agent run to an immutable commit SHA (`git rev-parse HEAD`), never a floating branch name.
   - Once the agent finishes inside its worktree, `git diff <base_sha>` gives the exact, auditable delta of every line added, modified, or deleted.
2. **Unified Diffs and `git apply` strictness**:
   - Unified diffs pair file headers (`--- a/path`, `+++ b/path`) with hunks (`@@ -old_start,old_len +new_start,new_len @@`) plus 3 surrounding context lines.
   - **Key empirical fact**: LLMs excel at reproducing exact surrounding context lines, yet frequently miscount hunk line numbers! That is why production harnesses (see [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]) either use exact Search/Replace anchors or pass `git apply --recount --check` so line counts are recalculated while surrounding context still matches strictly.
3. **How `git worktree` isolates state without full cloning**:
   - `git worktree add -b agent/fix-42 ../wt-fix-42 HEAD` creates a separate checkout directory with its own private `HEAD` and `index` under `.git/worktrees/wt-fix-42/`, sharing all immutable commit/blob objects.
   - Unlike `git clone` (slow and gigabytes heavy on monorepos), worktrees spin up in milliseconds—and Git itself forbids checking out the same branch in two worktrees simultaneously.

## Engineering Practice: Cross-Platform Worktree Flow & Safe Python Manager

### CLI Workflow: Create, Dry-Run Patch, Inspect, and Clean Up

**Bash (macOS / Linux):**

```bash
# 1. Create an isolated worktree & branch pinned to a commit SHA
BASE_SHA=$(git rev-parse HEAD)
git worktree add -b agent/fix-42 ../wt-fix-42 "$BASE_SHA"

# 2. Dry-run verify the patch before modifying disk, then apply
git -C ../wt-fix-42 apply --check --recount /tmp/fix-42.patch
git -C ../wt-fix-42 apply --recount /tmp/fix-42.patch

# 3. Inspect exact scope of changes
git -C ../wt-fix-42 status --short
git -C ../wt-fix-42 diff --stat

# 4. Tear down cleanly when finished
git worktree remove ../wt-fix-42
git branch -d agent/fix-42
```

**PowerShell (Windows):**

```powershell
# 1. Create an isolated worktree & branch pinned to a commit SHA
$BaseSha = git rev-parse HEAD
git worktree add -b agent/fix-42 ..\wt-fix-42 $BaseSha

# 2. Dry-run verify the patch before modifying disk, then apply
git -C ..\wt-fix-42 apply --check --recount .\fix-42.patch
git -C ..\wt-fix-42 apply --recount .\fix-42.patch

# 3. Inspect exact scope of changes
git -C ..\wt-fix-42 status --short
git -C ..\wt-fix-42 diff --stat

# 4. Tear down cleanly
git worktree remove ..\wt-fix-42
git branch -d agent/fix-42
```

### Python 3.12+ Context Manager for Leak-Free Worktree Isolation

Never build Git shell commands with `shell=True` (classic command-injection hazard). Always pass explicit argv lists to `subprocess.run`, validate identifiers against flag injection, and clean up inside `finally`:

```python
from __future__ import annotations

import re
import subprocess
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

SAFE_TASK_ID = re.compile(r"\A[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}\Z")


def _run_git(repo_root: Path, *args: str, input_text: str | None = None, timeout: float = 15.0) -> str:
    """Invoke git safely without shell=True, with an explicit timeout and captured stderr."""
    proc = subprocess.run(
        ["git", "-C", str(repo_root), *args],
        input=input_text,
        text=True,
        capture_output=True,
        timeout=timeout,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed ({proc.returncode}): {proc.stderr.strip()}")
    return proc.stdout.strip()


@contextmanager
def isolated_agent_worktree(repo_root: Path, task_id: str, *, base_ref: str = "HEAD") -> Iterator[Path]:
    """Provision a temporary isolated git worktree and guarantee cleanup on exit."""
    if not SAFE_TASK_ID.fullmatch(task_id):
        raise ValueError("task_id contains unsafe characters")
    if base_ref.startswith("-"):
        raise ValueError("base_ref must not start with '-' (argument injection guard)")

    base_sha = _run_git(repo_root, "rev-parse", "--verify", f"{base_ref}^{{commit}}")
    branch_name = f"agent/{task_id}"

    with tempfile.TemporaryDirectory(prefix=f"wt-{task_id}-") as tmp_dir:
        wt_path = Path(tmp_dir) / "workspace"
        _run_git(repo_root, "worktree", "add", "-b", branch_name, str(wt_path), base_sha)
        try:
            yield wt_path
        finally:
            subprocess.run(
                ["git", "-C", str(repo_root), "worktree", "remove", "--force", str(wt_path)],
                capture_output=True,
                text=True,
                timeout=15.0,
                check=False,
            )
            subprocess.run(
                ["git", "-C", str(repo_root), "worktree", "prune"],
                capture_output=True,
                text=True,
                timeout=15.0,
                check=False,
            )


def apply_patch_safely(worktree_path: Path, patch_text: str) -> str:
    """Dry-run verify patch application first, then apply and return diff --stat."""
    _run_git(worktree_path, "apply", "--check", "--recount", "-", input_text=patch_text)
    _run_git(worktree_path, "apply", "--recount", "-", input_text=patch_text)
    return _run_git(worktree_path, "diff", "--stat")
```

Notice the subtle security check `if base_ref.startswith("-"): raise ValueError(...)`! Allowing user- or model-supplied refs starting with `-` invites **Git Argument Injection** (such as passing `--upload-pack=...`). Always reject leading dashes on refs and separate paths with `--`.

## Engineering Tradeoffs and Common Pitfalls

| Code-Editing Strategy | Strengths | Tradeoffs & Boundaries |
| --- | --- | --- |
| Full-file rewrite | Simplest tool contract | Heavy output token cost; files >200 lines suffer frequent silent truncation/omissions |
| Unified Diff + `git apply` | Standard, atomic multi-file `--check` verification | LLMs often miscalculate hunk line counts (pair with `--recount` or fuzzy context tools) |
| Exact Search/Replace blocks | Zero line-counting errors, highest reliability | Must reject ambiguous matches (require *exact* match count == 1) |
| `git worktree` vs. `git clone` | Instant creation, ~95% disk savings via shared objects | Shares `.git/config` and hooks—**filesystem state isolation only, NOT a security sandbox!** |

**Critical security warning: `git worktree` isolates file state, NOT OS permissions!**
Tests executed inside a worktree still run with the host user's OS privileges and can read `$HOME/.ssh` or tamper with `.git/hooks`. Whenever an agent runs untrusted tests or commands, mount the worktree inside a locked-down, non-root container sandbox (covered in Lesson 6).

## Self-Check

1. **Why is an exact Search/Replace block (requiring match count == 1) or `git apply --check` far safer than full-file rewrites, and what should your tool do if a Search block matches 2 places?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Full-file rewrites over ~150–200 lines burn output tokens and frequently drop existing logic via truncation or `# ... unchanged ...` placeholders. Anchored patches modify only targeted spans and validate atomically before touching disk. If a Search block matches 2 locations, the tool must **reject the edit with a clear diagnostic** (listing both line numbers and asking the agent to include 3 more lines of unique context)—never silently patch only the first match or replace both.

</details>

2. **You dispatch 4 sub-agents concurrently to fix 4 independent bugs in one repository. Why does `git worktree` succeed while running `git stash` / `git checkout` inside one shared directory fails catastrophically?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A single checkout has one working directory, one `HEAD`, and one `.git/index` lockfile. Concurrent sub-agents switching branches mutate files out from under each other's running test suites and crash on `.git/index.lock` contention. `git worktree` shares the immutable object database while giving each sub-agent its own working directory, branch, and staging index for clean parallel execution.

</details>

3. **Before committing an agent's passing fix in a worktree, why should you block `git add -A` and enforce explicit staging checks instead?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`git add -A` blindly sweeps in untracked temporary databases, debug logs, accidental local secret files (`.env.local`), or huge build caches created during test runs. Instead, inspect `git status --porcelain` and `git diff --stat` against allowed paths, file-size caps, and secret scanners, then explicitly run `git add -- <approved_files>`.

</details>

## References

- [Git Official Documentation — `git-worktree`](https://git-scm.com/docs/git-worktree) — Worktree lifecycle, branch exclusivity, and pruning.
- [Git Official Documentation — `git-apply`](https://git-scm.com/docs/git-apply) — `--check`, `--recount`, and `--3way` patch verification flags.
- [Git Official Documentation — `git-diff`](https://git-scm.com/docs/git-diff) — Unified diff format and machine-readable `--stat`/`--numstat` outputs.
- Next in depth: [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]].
