---
title: "Project: Reliable Task Queue"
tags:
  - AI-Agent-Engineer
  - python
  - project
aliases:
  - Reliable Task Queue Project
  - Python Agent Engineering Capstone
difficulty: beginner
estimated_minutes: 90
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/04-项目与自测/11-项目-可靠任务队列.md
translation_source_hash: f3630b30d13be879a3d6b87af5a15fefeb01343a8d92d9ad5700e9e948d64caf
translation_route: zh-CN/Python基础/Agent工程路线/04-项目与自测/11-项目-可靠任务队列
translation_default_route: zh-CN/Python基础/Agent工程路线/04-项目与自测/11-项目-可靠任务队列
---

# Project: Reliable Task Queue

> [!abstract] Core Mental Model
> - **Prove deterministic engineering discipline before calling a single LLM**: Using only the Python standard library offline, demonstrate strict JSON boundary parsing, functional-core vs. I/O separation, stable CLI exit codes, and thorough boundary unit tests.
> - **Explicit failure beats silent guessing**: Missing keys, unknown keys, outer whitespace, duplicate IDs, oversized files, and colliding `--output` paths must fail closed with exact array indexes.
> - **Know your project's boundaries honestly**: This offline CLI nails input validation and deterministic reporting—it is not a persistent distributed job broker, and explicitly stating what remains out of scope is core engineering rigor.

## Project Objective and Architecture

Build and test a **100% offline, zero-dependency, secret-free** JSON task validator and summary CLI: load a task list from UTF-8 JSON, reject invalid records cleanly, aggregate status counts deterministically, and emit JSON without mutating the input file.

```mermaid
flowchart LR
    IN["External JSON File (Max 1,000,000 bytes)"] --> L1["load_tasks(): size cap + UTF-8 + syntax + list root + unique IDs"]
    L1 --> L2["parse_task(): strict key allowlist + no outer whitespace + enum -> immutable Task"]
    L2 --> CORE["summarize(tasks): pure computation (sorted status counts + original unfinished order)"]
    CORE --> OUT{"--output supplied?"}
    OUT -->|"No"| STDOUT["Pure deterministic JSON to stdout, exit 0"]
    OUT -->|"Yes"| CHK["Same-file overwrite guard -> write_report(), exit 0"]
    L1 -. "TaskValidationError" .-> ERR2["Error message to stderr, exit 2"]
    CHK -. "Same-file clash / OSError" .-> ERR1["Execution error to stderr, exit 1"]
```

Implement your own version from scratch in a blank scratch folder first, then compare against the companion reference files and 23 unit tests:
- Implementation: [[python-fundamentals/engineering-route/04-project-and-self-assessment/examples/task_queue.py|task_queue.py]]
- Sample data: [[python-fundamentals/engineering-route/04-project-and-self-assessment/examples/tasks.json|tasks.json]]
- 23 unit tests: [[python-fundamentals/engineering-route/04-project-and-self-assessment/examples/test_task_queue.py|test_task_queue.py]]

The reference stays in a single file so boundaries remain effortless to read; when growing a multi-module service, refactor into `src/` layout per [[python-fundamentals/engineering-route/03-concurrency-and-delivery/09-project-layout-cli-and-reproducible-runs|09 Project Layout, CLI, and Reproducible Runs]].

## Input, Output, and Failure Contracts

### 1. Input Contract (Strict Allowlist, Zero Silent Coercion)

- Root must be a JSON array; file size capped at **1,000,000 bytes**;
- Every item must contain **only** three required string fields (reject both missing and extra keys):
  - `id`: non-empty string with zero leading/trailing whitespace, unique across the file;
  - `title`: non-empty string with zero leading/trailing whitespace;
  - `status`: strictly one of `{"pending", "running", "done", "failed"}`;
- Never silently `.strip()` or coerce types—raise `TaskValidationError` citing the failing array index.

### 2. Deterministic Output Contract

```json
{
  "by_status": {
    "done": 1,
    "pending": 2
  },
  "total": 3,
  "unfinished_ids": [
    "task-002",
    "task-003"
  ]
}
```

- `by_status` keys sorted lexicographically;
- `unfinished_ids` preserves the exact input order of all tasks whose status is not `"done"`;
- When `--output` is passed, refuse to overwrite if `--output` resolves to the same file as the input.

### 3. CLI Exit Code Contract

| Scenario | `stdout` | `stderr` | Exit Code |
| --- | --- | --- | ---: |
| Success without `--output` | Pure deterministic JSON | Empty | `0` |
| Success with `--output` | Empty (written to file) | Empty | `0` |
| File/encoding/JSON/contract error (`TaskValidationError`) | Empty | Clean message (no raw traceback) | `2` |
| Output path clash or write failure (execution fault) | Empty | Execution error message | `1` |

## Seven-Step Build Plan

1. Define frozen `Task` dataclass (`frozen=True, slots=True`) and `TaskValidationError`;
2. Write pure `parse_task(value: object, index: int) -> Task`;
3. Write `load_tasks(path: Path) -> list[Task]` checking size cap → UTF-8 → JSON → root list → per-item parse & unique IDs;
4. Write pure `summarize(tasks: Sequence[Task]) -> dict[str, object]`;
5. Write `write_report(report, path)` with same-file overwrite protection;
6. Write injectable `main(argv: list[str] | None = None) -> int`;
7. Start with one happy-path test, then add every failure matrix row red-first before implementing.

## Running the CLI and All 23 Offline Tests (Bash + PowerShell)

Run directly from the repository root (`-B` avoids leaving `__pycache__` behind):

### macOS / Linux (Bash)

```bash
# 1. Print deterministic JSON summary to stdout
python3 -B "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/task_queue.py" \
  "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/tasks.json"

# 2. Test writing to a temp output file
python3 -B "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/task_queue.py" \
  "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/tasks.json" \
  --output "/tmp/task-report.json"

# 3. Execute all 23 companion unit tests
python3 -B -m unittest discover \
  -s "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples" \
  -p "test_*.py" -v
```

### Windows (PowerShell 7)

```powershell
# 1. Print deterministic JSON summary to stdout
python -B "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/task_queue.py" `
  "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/tasks.json"

# 2. Test writing to a temp output file
python -B "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/task_queue.py" `
  "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/tasks.json" `
  --output "$env:TEMP\task-report.json"

# 3. Execute all 23 companion unit tests
python -B -m unittest discover `
  -s "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples" `
  -p "test_*.py" -v
```

## Acceptance Matrix and Optional Extensions

| Dimension | Minimum Required Verification |
| --- | --- |
| **Happy Path** | Empty array `[]`, standard tasks, multilingual UTF-8 titles, sorted `by_status` |
| **Field Contract** | Missing keys, unknown keys, blank or outer-whitespace strings, bad enum, wrong types |
| **File & Encoding** | Missing file, invalid UTF-8, broken JSON, non-array root, > 1,000,000 bytes |
| **Collections & Order** | Duplicate `id` rejection, `unfinished_ids` preserves original input order |
| **Output Safety** | Same-file `--output` rejected; repeated runs yield byte-identical JSON |
| **CLI Exit Codes** | `0` success, `2` input contract error, `1` write/clash error; empty `stdout` on failure |

Optional stretch goals (on a scratch copy without breaking determinism):
1. Add deadline-bounded transient retry with injectable clock & sleep;
2. Add `--verbose` emitting allowlist-sanitized logs to `stderr` while keeping `stdout` pure JSON;
3. Add `asyncio.TaskGroup` + `Semaphore` bounded concurrency + `asyncio.timeout()` cancellation for read-only enrichment.

## Project Debrief Self-Check

1. Why separate input contract failures (exit code `2`) from write/same-file execution failures (exit code `1`)?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Automated callers and agent loops react very differently to the two classes:
- Exit `2` indicates **invalid caller data**—retrying will never succeed until the input payload or CLI arguments are fixed;
- Exit `1` indicates **runtime/environment failure** (disk full, permission denied, output path clashing with input)—pointing operators to environment or file-path remediation.
</details>

2. Why reject `" task-001 "` loudly instead of quietly calling `.strip()` to fix it?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Silent `.strip()` hides upstream serialization bugs and risks silent key collisions (e.g., `"task-001"` vs. `" task-001 "` collapsing unexpectedly). Failing loudly at the boundary surfaces broken producers immediately and keeps contracts auditable.
</details>

3. Name at least three production capabilities still missing if you wanted to expose this script as a multi-tenant Agent tool.
<details>
<summary>Show Reference Answer & Explanation</summary>

- (1) **Workspace path containment and caller ACL checks** blocking arbitrary host-path reads;
- (2) **Atomic temp-file replacement and concurrent write locking** preventing torn output files;
- (3) **Bounded async concurrency, persistent distributed queue state, and structured OTel telemetry**.
</details>

## Next Steps and Related Courses

- Finish with the comprehensive closed-book check in [[python-fundamentals/engineering-route/04-project-and-self-assessment/12-course-wide-self-check-and-mastery|12 Course-Wide Self-Check and Mastery]].
- Return to course index: [[python-fundamentals/00-index|Python Foundations for Agent Engineering]].

## References

- [Python `json` Documentation](https://docs.python.org/3/library/json.html)
- [Python `dataclasses` Documentation](https://docs.python.org/3/library/dataclasses.html)
- [Python `pathlib` Documentation](https://docs.python.org/3/library/pathlib.html)
- [Python `unittest` Documentation](https://docs.python.org/3/library/unittest.html)
