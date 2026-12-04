---
title: "Course-Wide Self-Check and Mastery"
tags:
  - AI-Agent-Engineer
  - python
  - self-assessment
aliases:
  - Python Course Self-Check
  - Python Mastery Check
difficulty: intermediate
estimated_minutes: 60
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/04-项目与自测/12-全库自测与掌握检查.md
translation_source_hash: 30b4e14d2a8fa787cf6aaeb0d6912fc763b333fe0b2c7c1a802bf250b35ee66e
translation_route: zh-CN/Python基础/Agent工程路线/04-项目与自测/12-全库自测与掌握检查
translation_default_route: zh-CN/Python基础/Agent工程路线/04-项目与自测/12-全库自测与掌握检查
---

# Course-Wide Self-Check and Mastery

> [!abstract] Core Mental Model
> - **Recognizing vocabulary is not mastery—shipping reproducible, leak-free, boundary-tested code is**: Draft your answers and troubleshooting steps closed-book before expanding the reference explanations.
> - **Async concurrency and tool boundaries are the key differentiators**: Pay sharp attention to Coroutine vs. `Task`, `TaskGroup` vs. `gather`, cooperative yielding, allowlist logging, and trusted context injection.
> - **Prove readiness with two timed drills**: Ship a strict zero-dependency JSON CLI from scratch, then redesign a guarded file-writing agent tool.

## Part 1: Ten Closed-Book Architecture Questions

Close your notes and answer each prompt with **(1) definition, (2) mechanism, and (3) failure counterexample** before expanding the guide:

1. Contrast the responsibilities of the Python interpreter, `.venv`, `pip`, `pyproject.toml`, and a lockfile (`uv.lock`).
2. Why can't static type hints replace runtime validation, and what nested-mutation trap remains even on `@dataclass(frozen=True)`?
3. How do "Functional Core, Imperative Shell" and `typing.Protocol` dependency injection jointly improve test speed and maintainability?
4. Why validate external JSON inputs in strict order: path containment → byte cap → explicit UTF-8 → JSON syntax → key allowlist & non-bool ints → uniqueness?
5. Which failures are safe to retry automatically? How does per-attempt timeout differ from a total deadline, and why mandate `time.monotonic()`?
6. Why isolate `stdout`, diagnostic `stderr` logs, metrics, and traces? What is the exact containment order when a secret leaks into Git?
7. Why prefer explicit fake injection over global `mock.patch`, and when patching is unavoidable, why patch where the name is looked up?
8. Explain `async def` (coroutine object) vs. `asyncio.create_task()` (`Task`), why `TaskGroup` beats default `gather()`, why `time.sleep()` breaks `asyncio`, and what `asyncio.Event` solves.
9. Why should a CLI's `main(argv)` accept `argv` and return an integer exit code? What "false green" bug does `src/` layout prevent?
10. After an LLM emits 100% JSON-Schema-valid tool arguments, what additional guards must Python execution code still enforce?

<details>
<summary>Show Reference Answers & Explanations (Questions 1–10)</summary>

1. **Five env objects**: Interpreter executes bytecode; `.venv` isolates `site-packages`; `pip` installs distributions into the active env; `pyproject.toml` holds human-maintained direct deps & metadata; lockfiles pin the exact cross-platform direct + transitive graph and hashes.
2. **Typing & frozen trap**: Python ignores type hints at runtime, letting dirty JSON pass unchecked; `frozen=True` blocks attribute rebinding only, leaving nested `list`/`dict` mutable via `.append()`—use `tuple`/`frozenset` for true immutability.
3. **Functional core + DI**: Zero-I/O pure core allows instant boundary testing; injecting collaborators via narrow `Protocol`s or callables lets tests supply tiny fakes without heavy DI frameworks or brittle patches.
4. **Layered validation**: Failing early blocks OOM (`stat().st_size` before reading), path escapes (`resolve` + `relative_to`), cross-OS mojibake (explicit `utf-8`), booleans posing as ints (exclude `bool`), and corrupt state.
5. **Retries & monotonic clock**: Retry only explicitly transient, idempotent (or idempotency-keyed), uncancelled calls within remaining total deadline; total deadlines cap full end-to-end wait across retries and backoff; `time.monotonic()` never jumps backward on NTP syncs.
6. **Observability & secret leaks**: Mixing diagnostics into `stdout` breaks JSON pipelines and leaks secrets; log only allowlisted diagnostic fields. If a key enters Git, **revoke and rotate immediately**, audit usage logs, then clean history and add `.gitignore` + secret scanners.
7. **Patch target**: Injected fakes couple only to public interfaces; `from a import b` creates a local binding in the importing module, so `patch` must target where the tested module looks up the name (`patch("tested_mod.b", autospec=True)`).
8. **`asyncio` four pillars**: Calling `async def` creates an idle coroutine object; `create_task()` schedules it onto the event loop immediately as a controllable `Task` (`.cancel()`, `.done()`, `.result()`); `TaskGroup` auto-cancels all siblings on failure (whereas default `gather()` leaks running siblings); `time.sleep()` freezes the single-threaded loop instead of cooperatively yielding via `await asyncio.sleep()`; `asyncio.Event` provides zero-polling readiness/stop broadcasts across coroutines.
9. **CLI & `src/` layout**: Injectable `argv` + integer return enables fast in-process testing without killing runners; `src/` prevents accidental root imports of unpacked source, testing the real installed package layout.
10. **Post-schema tool guards**: Host-injected `TrustedToolContext` (hiding `workspace`/`tenant_id`), object-level ACL checks, business invariants & resource size caps, HITL approvals on writes, idempotency keys, timeouts, and redacted `ToolResult` envelopes.
</details>

## Part 2: Two Timed Hands-On Drills

### Drill A: 90-Minute Strict JSON CLI (Zero External Dependencies)

From an empty scratch folder, implement and verify:
- Input: UTF-8 JSON array, max 256 KiB; every record has exact keys `id` (unique, non-empty, no outer whitespace), `text` (1–500 Unicode chars), `priority` (integer 1–5, **strictly rejecting `True`/`False`**);
- Output deterministic JSON sorted by `priority` descending then `id` ascending to `stdout`; contract errors go to `stderr` with exit code `2`;
- Include ≥ 10 unit tests covering empty file, oversized file, bad UTF-8, booleans masquerading as ints, duplicate IDs, and byte-identical repeated runs.

Run tests and verify zero leftover `__pycache__` folders:

```bash
# macOS / Linux (Bash)
python3 -B -m unittest discover -s tests -p "test_*.py" -v
find . -type d -name "__pycache__"
```

```powershell
# Windows (PowerShell 7)
python -B -m unittest discover -s .\tests -p "test_*.py" -v
Get-ChildItem -Recurse -Directory -Filter "__pycache__"
```

### Drill B: Secure Redesign of a File-Writing Agent Tool `save_note(relative_path, text)`

Without connecting any live LLM, write a Python 3.12+ guarded implementation enforcing:
1. `workspace`, `caller_id`, and overwrite permission injected strictly via `TrustedToolContext`; model supplies only `relative_path` and `text`;
2. Restricted extensions (`.md`/`.txt`), byte cap, and `resolve` + `relative_to` containment;
3. Default `denied` when target file already exists unless explicit overwrite approval is injected;
4. Crash-safe atomic write via same-directory temp file + `os.replace()`;
5. Stable `ToolResult` with `operation_id` (zero host paths leaked), verified inside `TemporaryDirectory`.

## Part 3: Production Debugging & Anti-Pattern Triage

Work through each diagnostic scenario before expanding the reference guide:

1. **Incident 1**: A teammate runs `pip install httpx` successfully, yet running their script raises `ModuleNotFoundError: No module named 'httpx'`. List four prioritized read-only checks.
<details>
<summary>Show Diagnostic Checklist</summary>

1. Compare `python -c "import sys; print(sys.executable)"` against the path printed at the end of `python -m pip --version` to catch mismatched interpreters;
2. Verify distribution name vs. import name (`PyYAML` → `yaml`, `pillow` → `PIL`);
3. Check the current working directory and `sys.path` for shadowing local files (e.g., a scratch `httpx.py` or `json.py`);
4. Confirm the IDE or shell is not activating an older `.venv` or global Python.
</details>

2. **Incident 2**: An async service invoking 10 tools concurrently suffers sporadic 15-second full stalls under load. How do you diagnose root cause instead of blindly cranking up concurrency?
<details>
<summary>Show Diagnostic Plan</summary>

- **Prime suspect**: A blocking synchronous call (`time.sleep()`, sync HTTP/DB SDK, or heavy CPU parsing) sneaking onto the single-threaded event loop;
- **Investigation order**: (1) Enable `PYTHONASYNCIODEBUG=1` so `asyncio` logs every callback blocking longer than 100 ms; (2) Audit underlying clients for missing timeouts or swallowed `CancelledError`; (3) Check for `asyncio.Lock` held across slow I/O causing deadlocks; (4) Verify `Semaphore` limits aren't starving downstream connection pools.
</details>

3. **Counterexample Audit**: Spot the exact flaw in each of these five common engineering claims:
   - A. "Our whole codebase has full type annotations, so JSON inputs are safe."
   - B. "Retrying every HTTP 5xx three times is a good default."
   - C. "Switching to `asyncio` will speed up our pure-Python image processor 4x."
   - D. "Writing strict tool descriptions removes the need for authorization code."
   - E. "Adding `asyncio.Semaphore(10)` caps downstream traffic to 10 QPS."
<details>
<summary>Show Point-by-Point Corrections</summary>

- **A (False)**: Python ignores type annotations at runtime; explicit boundary validation (parser or Pydantic) is mandatory.
- **B (False)**: Non-idempotent writes can duplicate after HTTP 504 timeouts without an `Idempotency-Key`, and permanent 5xx codes like 501 should never retry.
- **C (False)**: `asyncio` handles single-thread I/O concurrency, not CPU parallelism—CPU loops block the event loop. Use multiprocessing or native extensions.
- **D (False)**: Tool descriptions are untrusted natural-language guidance bypassable via prompt injection; permissions must live in deterministic code.
- **E (False)**: `Semaphore(10)` caps *simultaneous in-flight* calls—at 100 ms per request, concurrency 10 drives **100 QPS**. Pair semaphores with token-bucket rate limiters.
</details>

## Final Mastery Checklist

- [ ] Troubleshoot interpreters and rebuild reproducible `venv` / `uv` environments on macOS/Linux and Windows.
- [ ] Separate untrusted JSON edges from strongly typed, immutable `dataclass` models.
- [ ] Enforce bounded file reads, path containment, `allow_nan=False`, and atomic file writes.
- [ ] Build total-deadline idempotent retries, allowlist-redacted logs, and zero-sleep unit tests.
- [ ] Explain coroutines vs. `Task`, `TaskGroup` vs. `gather`, cooperative yielding, `asyncio.Event`, and `Semaphore`.
- [ ] Completed [[python-fundamentals/engineering-route/04-project-and-self-assessment/11-project-reliable-task-queue|11 Project: Reliable Task Queue]] with all 23 tests passing.

## Next Steps on Your Track

- **Data Contracts & Complexity**: [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]].
- **HTTP, SSE Streaming, Git & Systems**: [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]].
- **Multi-Provider LLM Integration**: [[llm-api-integration/00-index|LLM API Integration]].
- **Tool Calling & Agent Core**: [[tool-calling/00-index|Tool Calling and ACI Tool Design]], [[agent-core/00-index|Agent Core Runtime]].
- Return to index: [[python-fundamentals/00-index|Python Foundations for Agent Engineering]].

## References

- [Official Python Documentation (3.12 / 3.13 / 3.14)](https://docs.python.org/3/)
- [Python `asyncio` Debug Mode (`PYTHONASYNCIODEBUG`)](https://docs.python.org/3/library/asyncio-dev.html#debug-mode)
- [Astral `uv` Documentation](https://docs.astral.sh/uv/)
