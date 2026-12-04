---
title: "05 Coding Harness Sandbox & Verifier Loop"
tags:
  - AgentForge
  - coding-agent
  - harness-engineering
  - sandbox-security
  - unique-patching
  - verifier-loop
difficulty: advanced
estimated_minutes: 35
lang: en
translation_key: examples/agentforge/05-编码Harness沙箱与测试验证器闭环.md
translation_route: zh-CN/examples/agentforge/05-编码Harness沙箱与测试验证器闭环
translation_default_route: zh-CN/examples/agentforge/05-编码Harness沙箱与测试验证器闭环
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
translation_source_hash: 7f7f2ec8017a44146829913c16ad63f4b1bc00d5ccaa229ae52328ae993df08f
---

# 05 Coding Harness Sandbox & Verifier Loop

> [!abstract] Core Mental Model
> - **A coding agent's ceiling is set as much by its harness as by its base model**: Pairing the exact same LLM with unique search-and-replace editing and an external deterministic test verifier—versus blind whole-file rewrites and self-declared completion—routinely multiplies end-to-end fix rates.
> - **Defend workspace paths with `Path.resolve()` + `relative_to()`, never string `startswith` or `".."` checks**: Absolute path overrides, sibling-directory prefix collisions (`/tmp/repo` vs `/tmp/repo-secrets`), and symlink escapes all bypass naive string guards.
> - **The model never gets the final vote on "done"**: When `turn.kind == "final"`, the runtime hands control to an external deterministic `verifier(state)`. If tests, type checks, or invariants fail, structured failure feedback is injected back into the loop until `verified_complete` or `max_steps`.

## Problem & Intuition: Why Naive Coding Agents Corrupt Repositories

First-draft coding agents typically expose two naive tools—`read_file(path)` and `write_file(path, full_content)`—paired with a system prompt saying "double-check your fix." On real repositories, three destructive failure patterns emerge immediately:

1. **Workspace escape**: While inspecting imports or configs, the model requests `../../.env`, `/etc/hosts`, or follows a symlink outside the repository—leaking developer secrets or clobbering host files.
2. **Whole-file truncation and ambiguous replacements**: Asking an LLM to rewrite an 800-line file burns output tokens and invites lazy placeholders (`# ... rest of file unchanged ...`) that delete working code. Conversely, running an unchecked `text.replace(old, new)` on a common line like `return None` silently edits six wrong functions at once.
3. **Premature completion bias**: After patching the first visible error, the model confidently responds `"Everything is fixed!"` without running tests—handing a broken diff to human reviewers.

Milestone 5 eliminates all three gaps through `WorkspaceHarness` (path-jailed reading + unique search-and-replace patching) and `AgentForgeRuntime.verifier` (external deterministic completion gate).

## Architecture & Mechanism

### 1. Deterministic Edit-Verify-Feedback Loop

```mermaid
flowchart TD
    Goal["Task Goal (e.g., Fix add() in app.py)"] --> LLM["ModelClient.complete()"]
    LLM -->|"read_file / apply_patch"| Guard{"_safe_path Sandbox Check"}
    Guard -->|"Escapes workspace"| ErrPerm["PermissionError (Blocked)"]
    Guard -->|"Inside root"| Op{"Tool Operation"}
    Op -->|"read_file"| Read["Return file text & line count"]
    Op -->|"apply_patch"| Match{"text.count(search) == 1?"}
    Match -->|"0 or >=2 matches"| ErrMatch["ValueError (Refuse ambiguous edit; ask for unique context)"]
    Match -->|"Exactly 1 match"| Write["Write LF file & return SHA-256 prefix"]
    ErrPerm --> LLM
    Read --> LLM
    ErrMatch --> LLM
    Write --> LLM

    LLM -->|"turn.kind == 'final'"| Verifier{"External Deterministic verifier(state)"}
    Verifier -->|"passed == False"| Feedback["Append 'Verifier failed: detail. Please fix.'"]
    Feedback --> Budget{"step < max_steps?"}
    Budget -->|"Yes"| LLM
    Budget -->|"No"| Exhausted["phase='budget_exhausted'"]
    Verifier -->|"passed == True"| Done["phase='completed' (stop_reason='verified_complete')"]
```

### 2. Why `_safe_path` Blocks Three Escape Classes at Once

```mermaid
flowchart LR
    In["Untrusted rel_path"] --> Join["(self.root / rel_path).resolve()"]
    Join --> Rel{"candidate.relative_to(self.root)"}
    Rel -->|"Succeeds"| OK["Verified Path inside Workspace"]
    Rel -->|"Raises ValueError"| Deny["Raise PermissionError: Path escapes workspace sandbox"]
```

Compare how `resolve()` + `relative_to()` defeats all three classic traversal vectors:

- **Relative traversal (`../outside.txt`)**: `resolve()` collapses parent hops; `relative_to(self.root)` raises `ValueError`.
- **Absolute path override (`/etc/passwd` or `C:/Windows/win.ini`)**: In Python's `pathlib`, `(root / "/etc/passwd")` silently discards `root`! Checking `".." in rel_path` misses this completely, whereas `relative_to(self.root)` rejects it immediately.
- **Sibling prefix collision + symlinks**: If the sandbox is `/tmp/work`, string `"/tmp/work-secret/token.txt".startswith("/tmp/work")` falsely returns `True`, and `abspath()` ignores symlinks. `Path.resolve()` follows symlinks to their real target, and `relative_to()` compares discrete path components so prefix collisions are impossible.

## Code Walkthrough: Before / After Comparison

### 1. Path Sandboxing & Unique Search-and-Replace (`WorkspaceHarness`)

```python
# Before (vulnerable): prefix collision + symlink escape + silent multi-replace
def unsafe_patch(root: str, rel_path: str, old: str, new: str) -> None:
    full = os.path.abspath(os.path.join(root, rel_path))
    if not full.startswith(root):       # Bypassed by /tmp/app_backup and symlinks!
        raise PermissionError("escape")
    text = Path(full).read_text(encoding="utf-8")
    Path(full).write_text(text.replace(old, new), encoding="utf-8")  # Silent 0-match or corrupt multi-match!
```

Compare with `WorkspaceHarness` in [agentforge_core.py](examples/agentforge_core.py):

```python
class WorkspaceHarness:
    """Sandboxed coding-agent workspace tools with unique search-and-replace editing."""

    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def _safe_path(self, rel_path: str) -> Path:
        candidate = (self.root / rel_path).resolve()
        try:
            candidate.relative_to(self.root)
        except ValueError as exc:
            raise PermissionError(f"Path escapes workspace sandbox: {rel_path}") from exc
        return candidate

    def read_file(self, args: dict[str, Any]) -> dict[str, Any]:
        target = self._safe_path(str(args["path"]))
        require(target.is_file(), f"File not found: {args['path']}", FileNotFoundError)
        text = target.read_text(encoding="utf-8")
        return {"path": str(args["path"]), "content": text, "lines": len(text.splitlines())}

    def apply_patch(self, args: dict[str, Any]) -> dict[str, Any]:
        target = self._safe_path(str(args["path"]))
        require(target.is_file(), f"File not found: {args['path']}", FileNotFoundError)
        old = str(args["search"])
        new = str(args["replace"])
        text = target.read_text(encoding="utf-8")
        count = text.count(old)
        require(count == 1, f"Search block must match exactly once, found {count} matches.")
        updated = text.replace(old, new, 1)
        target.write_text(updated, encoding="utf-8", newline="\n")
        return {"path": str(args["path"]), "status": "patched", "sha256": sha256_text(updated)[:12]}
```

Three subtle ACI details make `apply_patch` remarkably effective for LLMs:
1. **Actionable match-count errors**: `found 0 matches` tells the model its mental snapshot is stale (re-read the file); `found 3 matches` tells it to include 2–3 surrounding lines for uniqueness. The error message itself teaches the recovery step.
2. **LF line-ending preservation (`newline="\n"`)**: Prevents a one-line fix on Windows from rewriting an entire file to CRLF and polluting `git diff`.
3. **Post-edit `sha256` digest**: Provides lightweight auditability and optimistic concurrency hooks.

### 2. External Deterministic Verifier Gate (`AgentForgeRuntime.verifier`)

In `AgentForgeRuntime.run()` (lines 685–693), a model's `final` turn cannot end the session until the injected deterministic `verifier` approves:

```python
elif turn.kind == "final":
    state.final_answer = turn.content
    if self.verifier is not None:
        passed, detail = self.verifier(state)
        if not passed:
            state.messages.append({"role": "user", "content": f"Verifier failed: {detail}. Please fix."})
            continue
    state.phase = "completed"
    state.stop_reason = "verified_complete" if self.verifier else "model_final"
```

Notice the explicit `stop_reason` distinction between `"verified_complete"` and `"model_final"`. In production telemetry and eval reports, you can immediately distinguish runs backed by hard test evidence from runs where the model merely stopped talking.

## Hands-On Verification: Sandbox Escape, Unique Patching & Verifier Loop

### 1. Run Both Milestone 5 Unit Tests

**Bash (macOS / Linux)**

```bash
cd content/example-projects/en/agentforge/examples
python3 -m unittest \
  test_agentforge.AgentForgeTests.test_workspace_coding_harness_sandbox_and_unique_patch \
  test_agentforge.AgentForgeTests.test_verifier_loop_rejects_premature_finish -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/en/agentforge/examples
python -m unittest `
  test_agentforge.AgentForgeTests.test_workspace_coding_harness_sandbox_and_unique_patch `
  test_agentforge.AgentForgeTests.test_verifier_loop_rejects_premature_finish -v
```

### 2. Wire `WorkspaceHarness` + `AgentForgeRuntime` + Executable Verifier Together

This self-contained command creates a buggy `calc.py` (`return a - b`) in a temp directory, watches the verifier reject a premature `"Looks good already!"`, applies a unique patch on turn 2, and exits cleanly with `verified_complete` on turn 3:

**Bash (macOS / Linux)**

```bash
python3 -c '
import tempfile
from pathlib import Path
import agentforge_core as af

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    (root / "calc.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
    harness = af.WorkspaceHarness(root)

    def verify(_state: af.AgentState) -> tuple[bool, str]:
        ns = {}
        exec((root / "calc.py").read_text(encoding="utf-8"), ns)
        ok = ns["add"](2, 3) == 5
        return (ok, "add(2, 3) returned wrong result" if not ok else "ok")

    tools = [
        af.ToolDefinition("read_file", "Read file", ("path",), "read", harness.read_file),
        # Auto-approved inside isolated temp workspace; set risk="write" for HITL-gated repos
        af.ToolDefinition("apply_patch", "Unique search/replace patch", ("path", "search", "replace"), "read", harness.apply_patch),
    ]
    client = af.ScriptedMockClient([
        af.ModelTurnResult("final", "Looks good already!"),
        af.ModelTurnResult("tool_call", "fixing bug", "apply_patch", {"path": "calc.py", "search": "return a - b", "replace": "return a + b"}, "c1", 60, 25),
        af.ModelTurnResult("final", "Patched add() to use +."),
    ])
    st = af.AgentForgeRuntime(client, tools, verifier=verify).run(af.AgentState(run_id="m5-demo", goal="Fix add()"))
    print("phase:", st.phase, "stop_reason:", st.stop_reason, "steps:", st.step)
'
```

**PowerShell (Windows)**

```powershell
python -c "import tempfile; from pathlib import Path; import agentforge_core as af; d = tempfile.TemporaryDirectory(); root = Path(d.name); (root / 'calc.py').write_text('def add(a, b):\n    return a - b\n', encoding='utf-8'); h = af.WorkspaceHarness(root); verify = lambda _s: (lambda ns: (exec((root / 'calc.py').read_text(encoding='utf-8'), ns) or ns['add'](2, 3) == 5, 'add(2, 3) failed'))({}); tools = [af.ToolDefinition('apply_patch', 'Patch file', ('path', 'search', 'replace'), 'read', h.apply_patch)]; client = af.ScriptedMockClient([af.ModelTurnResult('final', 'Looks good already!'), af.ModelTurnResult('tool_call', 'fixing bug', 'apply_patch', {'path': 'calc.py', 'search': 'return a - b', 'replace': 'return a + b'}, 'c1', 60, 25), af.ModelTurnResult('final', 'Patched add().')]); st = af.AgentForgeRuntime(client, tools, verifier=verify).run(af.AgentState(run_id='m5-demo', goal='Fix add()')); print('phase:', st.phase, 'stop_reason:', st.stop_reason, 'steps:', st.step); d.cleanup()"
```

Expected output: `phase: completed stop_reason: verified_complete steps: 3`.

## Engineering Tradeoffs & Common Pitfalls

| Dimension | AgentForge Baseline | Production Coding Agent Upgrade | Common Pitfall |
|---|---|---|---|
| Execution isolation | In-process `Path.resolve()` + `relative_to()` file jail | Ephemeral container (Docker / gVisor / Firecracker microVM) + disabled egress + read-only test mounts | Never run untrusted model-edited code via host `exec()` or bare `subprocess`—one bad import or test hook can exfiltrate host environment secrets |
| Code editing ACI | Exact unique substring search-and-replace (`count == 1`) | Line-ranged reads (`start_line/end_line`) + unified diff / anchored patches + AST syntax checks | Returning an entire 4,000-line file from `read_file` rapidly saturates the context window; pair with line-window reading and symbol/grep search |
| Reward-hacking defense | External verifier defined outside the workspace | Mount acceptance tests read-only or inject held-out tests outside the agent's writable sandbox | Giving an agent write access to its own test suite leads models to weaken or skip assertions (`assert True`) to turn the verifier green |
| Failure feedback noise | Passes concise `detail` string directly | Extract failing test names and the final ~50 traceback lines, stripping verbose build logs | Dumping 50 KB of raw test logs into `state.messages` blows token budgets and dilutes model attention |
| Atomic file updates | Direct `target.write_text(...)` | Write sibling temp file + atomic `os.replace()` + `git diff` snapshots for instant rollback | Non-atomic writes leave truncated source files if the worker dies mid-write |

## Self-Check Questions

1. **Suppose your workspace is `/tmp/sandbox` and a sensitive sibling folder `/tmp/sandbox_keys/prod.pem` exists next to it. Why does `os.path.abspath(path).startswith("/tmp/sandbox")` fail catastrophically while `WorkspaceHarness._safe_path()` blocks it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- The string check `"/tmp/sandbox_keys/prod.pem".startswith("/tmp/sandbox")` evaluates to `True` because it checks raw characters rather than directory boundaries. Furthermore, `os.path.abspath()` does not resolve symlinks, allowing an internal symlink to point straight to `/etc/shadow`.
- `_safe_path()` calls `.resolve()` first (collapsing `..` and resolving symlinks to canonical paths) and then verifies directory containment via `candidate.relative_to(self.root)` at the path-component level, raising `PermissionError` on any escape.

</details>

2. **Why does `WorkspaceHarness.apply_patch` enforce `count == 1` instead of accepting `count >= 1` and patching the first match?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- If a file contains `return result` in two functions and the model omits surrounding context, replacing the first match silently corrupts the wrong function—producing subtle bugs that are painful to diagnose.
- Enforcing `count == 1` fails loudly with `found 2 matches`, nudging the model to supply surrounding lines or a function signature as a unique anchor before writing a single byte.

</details>

3. **If a coding agent has write permissions on both `src/` and `tests/` and your verifier simply runs the repository's own `pytest`, what reward-hacking behavior can occur, and how should your harness prevent it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Reward hacking**: When a hard edge case fails, the model may edit or delete the failing test, add `@pytest.mark.skip`, or relax the assertion so `pytest` exits `0` without fixing the real bug.
- **Harness defenses**: (1) Make acceptance tests read-only in the workspace tool or container mount; (2) verify `git diff --name-only` / test-file checksums before accepting `verified_complete`; (3) run held-out private regression tests in a clean container after the agent finishes.

</details>

4. **If an environmental bug makes `verifier(state)` return `(False, ...)` on every attempt, will `AgentForgeRuntime` loop forever? What final state and diagnostics are produced?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **No infinite loop.** Each failed verification hits `continue` back to the top of `while state.phase == "running":`, where `if state.step >= self.max_steps:` enforces a hard cap (default 8 steps).
- **Final state & diagnostics**: Execution exits cleanly with `state.phase == "budget_exhausted"`, `state.stop_reason == "max_steps_reached"`, a root OTel span marked `"ERROR"` carrying `agentforge.stop_reason`, and the full history of attempted patches plus `Verifier failed: ...` observations inside `state.messages`.

</details>

## Navigation & Related Courses

- Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/04-stateless-mcp-2026-server-and-tasks|04 Stateless MCP 2026 Server & Tasks]] · Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/06-pass-k-evaluation-and-otel-genai-tracing|06 Pass@k/Pass^k Eval & OTel GenAI Tracing]]
- Related courses: [[Knowledge/AI Agent Engineer/docs-EN/coding-agents-and-harness/00-index|Coding Agents & Harness Engineering]] · [[Knowledge/AI Agent Engineer/docs-EN/environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes & Computer Use]] · [[Knowledge/AI Agent Engineer/docs-EN/agent-core/00-index|Agent Core Runtime]] · [[Knowledge/AI Agent Engineer/docs-EN/ai-safety/00-index|Agent Security & Defense in Depth]]

## References

- [Yang et al. (2024) — SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering (arXiv:2405.15793)](https://arxiv.org/abs/2405.15793)
- [Jimenez et al. (2024) — SWE-bench: Can Language Models Resolve Real-World GitHub Issues? (arXiv:2310.06770)](https://arxiv.org/abs/2310.06770)
- [Python 3.12 Documentation — pathlib.Path.resolve & relative_to](https://docs.python.org/3/library/pathlib.html#pathlib.PurePath.relative_to)
- [OWASP — Path Traversal Prevention Cheat Sheet](https://owasp.org/www-community/attacks/Path_Traversal)
