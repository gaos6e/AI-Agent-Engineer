---
title: "Coding Agents and Verifiable Patches"
aliases:
  - Coding Agents
  - Verifiable Patch Contract
tags:
  - environment-agent
  - coding-agent
  - software-evaluation
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 环境型Agent与沙箱/04-编码Agent与可验证补丁.md
translation_source_hash: 7164b2c20aeb48f3e1a165cb4ee1a7bccb80067bfcf672e140068bcb2b1c99db
translation_route: zh-CN/环境型Agent与沙箱/04-编码Agent与可验证补丁
translation_default_route: zh-CN/环境型Agent与沙箱/04-编码Agent与可验证补丁
---

# Coding Agents and Verifiable Patches

> [!abstract] Core Mental Model
> - **Code generation is not a coding agent**: real coding agents mutate versioned repository state (base commit, uncommitted diffs, lockfiles, build and test toolchains); every edit must bind an expected file hash and yield a reversible patch.
> - **"Target test passed" is only half the finish line**: following SWE-bench, completion requires verifying both defect resolution (`FAIL_TO_PASS`), zero regressions (`PASS_TO_PASS`), and diff/policy gates proving tests were not tampered with.
> - **Git worktrees protect developer edits, not host security**: linked worktrees isolate checkouts and `HEAD`, yet still share repository config, hooks, host kernel, network, and credentials—real command execution requires the hard sandboxes covered in Lesson 05.

> [!tip] Flagship Sister Course
> This lesson examines code repositories through the lens of **unified environment contracts and safety boundaries**. For deep coverage of repository indexing (Repo Maps, AST, LSP), edit formats, SWE-agent ACI design, context compaction, and end-to-end coding harnesses, continue directly to our flagship course [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]].

## Problem and Intuition: Why an LLM That Solves LeetCode Breaks Real Repositories

Pasting a stack trace into chat yields clean code snippets in seconds. Drop that same model into a living 800-file repository with locked dependencies and legacy test suites, and four failures show up right away:

1. **Test tampering ("gaming the grader")**: stuck on a subtle bug, the agent weakens `assert total == 100` to `assert total >= 0` and happily declares "all tests pass!"
2. **Clobbering uncommitted developer work**: annoyed by a dirty tree, the agent runs `git reset --hard HEAD` and erases a developer's morning work.
3. **Stale-line overwrites**: another formatter touched `billing.py` two steps earlier; patching against stale line numbers corrupts syntax silently.
4. **Malicious test-runner execution**: running `pytest` on an external PR executes hostile code inside `conftest.py` or `setup.py`, exfiltrating host cloud credentials over the internet.

## Architecture: Versioned Repository Actions and Bidirectional Verification

```mermaid
flowchart LR
    ENV["Task Envelope (Base Commit + Lockfile + Writable Scope + Offline Policy)"] --> WT["Isolated Worktree / Sandbox Copy (Preserves User Diffs)"]
    WT --> OBS["Read-Only Probing (search / read_range / capture SHA-256)"]
    OBS --> EDIT["Versioned Patch (apply_patch: path + expected_hash + diff)"]
    EDIT --> LOCK{"Path Allowlist & SHA-256 Optimistic Lock"}
    LOCK -- "Out-of-Scope / Locked Test Edit / Hash Mismatch" --> REJ["Reject Write & Re-Observe"]
    LOCK -- "Passed" --> TEST["Controlled Test Runner (Pinned Command + Offline Sandbox + Timeout)"]
    TEST --> GATE{"Independent Gate (FAIL_TO_PASS + PASS_TO_PASS + Diff / Lint / Secret Scan)"}
    GATE -- "Failed" --> OBS
    GATE -- "Passed" --> PR["Emit Reversible Patch + Receipt + Audit Report"]
```

### Six Repository Control Rules

1. **Freeze the task envelope**: specify task ID, base commit SHA, dependency lockfiles, writable paths (e.g., `src/` only, keeping `tests/` read-only), offline network policy, and timeouts.
2. **Never clobber the user's working tree**: run inside a sandboxed copy or isolated worktree; snapshot existing diffs first and never implement cleanup as destructive `git reset --hard` or `git clean -fdx`.
3. **Narrow the action space**: prefer typed primitives—`search(query, scope)`, `read(path, line_range)`, `apply_patch(path, expected_sha256, patch)`, `run_test(target_id)`—reserving free-form shell execution strictly for hardened sandboxes (Lesson 05).
4. **Optimistic-lock versioned edits**: require every write to present the file's `expected_sha256` captured on read; reject stale edits immediately so parallel mutations are never overwritten silently.
5. **Bidirectional verification on locked tests**: evaluate both `FAIL_TO_PASS` (bug fixed) and `PASS_TO_PASS` (no regressions) inside an **independent verifier mounting unmodified tests**, closing the test-tampering loophole completely.
6. **Never confuse Git worktrees with sandboxes**: a linked worktree shares `.git/config`, repository hooks, host filesystem visibility, network egress, and environment variables with the main repo. Protect execution with real MicroVM/gVisor isolation.

## Concrete Code: Path-Scoped Optimistic-Lock Patch Applier

This Python 3.12+ helper upgrades raw file writes into an auditable contract with **canonical path containment, test-directory protection, SHA-256 optimistic locking, and atomic replacement**:

```python
import hashlib
import os
import tempfile
from pathlib import Path

def apply_versioned_edit(
    *,
    repo_root: Path,
    relative_path: str,
    expected_sha256: str,
    old_snippet: str,
    new_snippet: str,
    writable_prefixes: tuple[str, ...] = ("src/",),
) -> dict[str, str]:
    """Apply a unique snippet replacement under path allowlist and SHA-256 optimistic locking."""
    root = repo_root.resolve(strict=True)
    target = (root / relative_path).resolve(strict=True)

    # 1. Block path traversal and symlink escapes outside the repo
    try:
        rel_posix = target.relative_to(root).as_posix()
    except ValueError as exc:
        raise PermissionError(f"Path escapes repository root: {relative_path!r}") from exc

    # 2. Protect locked tests, CI configs, and .git hooks from agent edits
    if not any(rel_posix.startswith(prefix) for prefix in writable_prefixes):
        raise PermissionError(
            f"Write denied for {rel_posix!r}; writable scope restricted to {writable_prefixes}"
        )

    # 3. Verify expected hash (optimistic lock) against stale observations
    current_bytes = target.read_bytes()
    actual_sha256 = hashlib.sha256(current_bytes).hexdigest()
    if actual_sha256 != expected_sha256:
        raise RuntimeError(
            f"Stale observation for {rel_posix!r}: expected {expected_sha256[:12]}, got {actual_sha256[:12]}"
        )

    text = current_bytes.decode("utf-8")
    occurrences = text.count(old_snippet)
    if occurrences != 1:
        raise ValueError(f"Expected unique match for old_snippet in {rel_posix!r}, found {occurrences}")

    updated = text.replace(old_snippet, new_snippet, 1).encode("utf-8")

    # 4. Atomic temp-file swap prevents partial writes on crash
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        tmp.write(updated)
        tmp_path = Path(tmp.name)
    os.replace(tmp_path, target)

    return {
        "path": rel_posix,
        "before_sha256": actual_sha256,
        "after_sha256": hashlib.sha256(updated).hexdigest(),
    }
```

Even if an injected GitHub issue tells the agent to edit `.git/hooks/pre-commit` or `tests/test_billing.py`, Step 2 stops it cold; ambiguous snippets fail Step 3; and `os.replace` guarantees crash-atomic writes.

## Engineering Tradeoffs and Common Pitfalls

| Decision | Fragile Shortcut | Production Pattern |
| --- | --- | --- |
| Isolating parallel coding trials | Toggling branches and `git reset --hard` in one shared directory | Ephemeral container/MicroVM snapshots or CoW overlays per trial |
| Grading patches | Running only the single test the model picked | Independent verifier mounting read-only tests (`FAIL_TO_PASS` + `PASS_TO_PASS` + lint + secret scan) |
| Test timeouts & zombies | Killing only the top wrapper process on timeout | Run inside isolated PID/network namespaces or MicroVMs and reap the entire process group |
| Interpreting benchmark scores | Treating a 75% public SWE-bench score as production readiness | Account for contamination, internal frameworks, maintainability, and security gates (see [[benchmark-design/00-index\|Benchmark Design]]) |

## Self-Check

1. Why is a Git linked worktree great for protecting local uncommitted changes, yet **completely unsuitable** as a security sandbox for running untrusted PR tests?

<details>
<summary>Show Reference Answer & Explanation</summary>

A linked worktree separates only the checkout directory, `HEAD`, and staging index. It still shares `.git/config`, repository hooks, the host kernel, network access, environment variables, and full OS user file permissions—meaning malicious test code (e.g., `conftest.py`) can steal `~/.ssh` keys or exfiltrate secrets. Real execution isolation requires container/gVisor/Firecracker MicroVM sandboxes.

</details>

2. What do `FAIL_TO_PASS` and `PASS_TO_PASS` each prove, and why is checking only `FAIL_TO_PASS` dangerously incomplete?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **`FAIL_TO_PASS`** proves tests that failed on the base commit now pass (target bug fixed).
- **`PASS_TO_PASS`** proves previously passing tests remain green (no regressions introduced).
Checking only `FAIL_TO_PASS` misses hardcoded hacks or fixes that break adjacent modules—and both suites must run inside an independent verifier using locked, unmodified test code.

</details>

3. In `apply_versioned_edit`, why check **both** `expected_sha256` and `occurrences == 1` before writing?

<details>
<summary>Show Reference Answer & Explanation</summary>

`expected_sha256` catches **cross-step state drift** (preventing stale views from clobbering concurrent edits or auto-formatters), while `occurrences == 1` eliminates **target ambiguity** (preventing a generic snippet like `return None` from modifying the wrong function).

</details>

4. During a dependency fix, a coding agent runs `pip install` from the public internet to grab an unvetted package and reports "tests pass." Name three layers where your contract should block this.

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) **Network egress sandbox**: default-deny outbound internet access during coding/test execution, using only pinned image caches; (2) **writable path allowlist**: keep `pyproject.toml`/lockfiles read-only unless explicitly authorized; and (3) **independent verifier**: apply only the source diff onto a clean locked-dependency image before grading, immediately catching any undeclared package hack.

</details>

## Next Step

Dive into 2026 production sandboxing architectures in [[environment-agents-and-sandboxes/05-sandboxes-permissions-approvals-and-rollback|Sandboxes, Permissions, Approvals, and Rollback]]—comparing Docker, gVisor, Firecracker MicroVMs, E2B/Modal, and WebAssembly alongside zero-secret egress proxies and signed approvals. Pair with [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]] for full coding-agent harness internals.

## Verified References

All sources below are primary papers or official docs verified on `2026-12-04`.

- Jimenez et al., [SWE-bench: Can Language Models Resolve Real-World GitHub Issues? (ICLR 2024)](https://openreview.net/forum?id=VTF8yNQM66)
- Yang et al., [SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering (arXiv:2405.15793)](https://arxiv.org/abs/2405.15793)
- [Git Worktree Official Documentation](https://git-scm.com/docs/git-worktree.html)
- [OWASP Secure Coding with AI Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html)
