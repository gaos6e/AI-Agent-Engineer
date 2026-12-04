---
title: "Capstone: Reliable Task Scheduler and JSON Contract Pipeline"
tags:
  - AI-Agent-Engineer
  - capstone
  - json-schema
  - task-scheduler
  - dag
  - testing
difficulty: beginner
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据契约与数据结构/07-综合实战-高可靠任务调度与JSON契约管道.md
translation_source_hash: e8d8f7a02af01cbb6b2ec266a7a3d8684271eda9c80e7f134a64b0cdcc181d84
translation_route: zh-CN/数据契约与数据结构/07-综合实战-高可靠任务调度与JSON契约管道
translation_default_route: zh-CN/数据契约与数据结构/07-综合实战-高可靠任务调度与JSON契约管道
---

# Capstone: Reliable Task Scheduler and JSON Contract Pipeline

> [!abstract] Core Mental Model
> - **Assemble all six lessons into one offline engineering loop**: Combine strict BOM-free UTF-8/JSON parsing, JSON Schema Draft 2020-12 validation, domain invariants, line-isolated JSONL auditing, and min-heap + Kahn DAG scheduling.
> - **Definition of done is adversarial coverage, not happy-path demos**: Duplicate keys, UTF-8 BOMs, `NaN`/`1e500`, deep nesting, lexical floats (`1.0`), unapproved write tools, self-dependencies, cycles, non-`str` keys, and `bool`-masquerading-as-`int` must all fail cleanly under automated tests without leaking raw payloads.
> - **Decouple validation from execution via a dry-run gate**: This capstone intentionally emits redacted status decisions (`validated_not_executed`, `approval_required`, `rejected`) without executing a single tool—proving your contract layer stays cleanly isolated from side effects.

## Scenario and End-to-End Architecture

Imagine standing up the foundational data layer for your team's first production agent. You need to deliver two independently testable offline components:

1. **JSON Contract Pipeline (`json_contracts`)**:
   - Load and validate an agent configuration across three layers ([[data-contracts-and-structures/examples/json_contracts/agent_config.json|agent_config.json]] against [[data-contracts-and-structures/examples/json_contracts/agent_config.schema.json|agent_config.schema.json]]).
   - Stream-scan a batch of LLM-emitted JSONL tool suggestions ([[data-contracts-and-structures/examples/json_contracts/tool_calls.jsonl|tool_calls.jsonl]] against [[data-contracts-and-structures/examples/json_contracts/tool_call.schema.json|tool_call.schema.json]]), isolating malformed lines, schema violations, unknown tools, and duplicate `request_id`s, classifying valid items under policy, and writing the redacted audit report atomically.
2. **Dependency-Aware Task Scheduler (`task_scheduler`)**:
   - Accept tasks carrying `id`, `priority`, and `depends_on`; reject missing/unknown fields, duplicate keys, `bool` disguised as `int`, leading/trailing whitespace, self-dependencies, missing predecessors, and dependency cycles; emit a 100% deterministic execution sequence via min-heap + Kahn topological sort.

```mermaid
flowchart TB
    subgraph PipeA["Suite A: JSON Contract & Audit Pipeline"]
        Cfg["agent_config.json"] --> Strict1["strict_json.load_json_file"]
        Strict1 --> ValCfg["validate_agent_config (Draft 2020-12 + Lexical Int + Write Policy)"]
        JSONL["tool_calls.jsonl"] --> Scan["strict_json.scan_json_lines (Per-Line Isolation)"]
        Scan --> ValTool["validate_tool_calls (Schema + Allowlist + Idempotency)"]
        ValTool --> Atomic["write_json_lines_atomic (Temp File + os.replace)"]
    end

    subgraph PipeB["Suite B: Deterministic DAG Task Scheduler"]
        Tasks["Task List (id / priority / depends_on)"] --> Parse["parse_task (Exact Types + Closed Key Set)"]
        Parse --> Graph["Adjacency Lists + In-Degree Counts"]
        Graph --> Heap["Min-Heap (priority, task_id) + Kahn Sort"]
        Heap -->|"All Popped"| Order["Deterministic Execution Order"]
        Heap -->|"Unvisited > 0"| Cycle["ScheduleInputError (Exact Blocked Node List)"]
    end
```

## Offline Asset Inventory and Code Walkthrough

Everything runs 100% offline with zero external API keys:

| Suite | File | Role & Key Details |
| --- | --- | --- |
| `json_contracts` | [[data-contracts-and-structures/examples/json_contracts/strict_json.py\|strict_json.py]] | `JsonLimits`, `loads_strict`, iterative `_validate_tree`, `scan_json_lines`, `write_json_lines_atomic` |
| `json_contracts` | [[data-contracts-and-structures/examples/json_contracts/validate_agent_config.py\|validate_agent_config.py]] | `ContractError`, RFC 6901 `json_pointer`, lexical integer enforcement, mandatory `requires_approval is True` on write tools |
| `json_contracts` | [[data-contracts-and-structures/examples/json_contracts/validate_tool_calls.py\|validate_tool_calls.py]] | `TRUSTED_TOOL_POLICY`, redacted reports, per-line error isolation, `seen_request_ids` deduplication |
| `json_contracts` | [[data-contracts-and-structures/examples/json_contracts/demo.py\|demo.py]] | Full dry-run pipeline: config check → JSONL classification → atomic temp-dir write & round-trip read |
| `json_contracts` | [[data-contracts-and-structures/examples/json_contracts/test_strict_json.py\|test_strict_json.py]], [[data-contracts-and-structures/examples/json_contracts/test_agent_pipeline.py\|test_agent_pipeline.py]] | Regression suites covering BOMs, duplicate keys, lone surrogates, `1e500`, byte/depth caps, write-policy bypasses, and duplicate IDs |
| `task_scheduler` | [[data-contracts-and-structures/examples/task_scheduler/task_scheduler.py\|task_scheduler.py]] | Zero external dependencies, exact `type(x) is int` guard against `bool`, min-heap + Kahn cycle diagnostics |
| `task_scheduler` | [[data-contracts-and-structures/examples/task_scheduler/test_task_scheduler.py\|test_task_scheduler.py]] | Unit tests for empty sets, duplicates, self-loops, diamond DAGs, tie-breaking, and multi-cycle blocking |

### Code Walkthrough Highlights: Two Subtle Defenses Worth Studying

1. **Why `validate_tool_calls.py` filters `request_id` with `_safe_request_id` before logging**:
   Inspect [[data-contracts-and-structures/examples/json_contracts/validate_tool_calls.py|validate_tool_calls.py]] lines 23–29. Even when a JSONL line fails schema validation, operators want the `request_id` on the rejection entry for correlation. Rather than echoing `record.get("request_id")` blindly, `_safe_request_id` checks `REQUEST_ID.fullmatch(value)` (`^req-[0-9]{4}$`), blocking an attacker from injecting 10 KB of junk or newline log-forging characters into audit reports.
2. **Why `task_scheduler.py` rejects arbitrary iterators and weird `Mapping` implementations**:
   Inspect [[data-contracts-and-structures/examples/task_scheduler/task_scheduler.py|task_scheduler.py]] lines 32–55. Instead of blindly trusting callers to pass a clean `list[dict]`, it rejects single-use generators (`type(values) not in (list, tuple)`), custom mappings that yield duplicate or non-`str` keys, and `priority=True` (`bool` subclassing `int`), normalizing every contract violation into `ScheduleInputError`.

## Step-by-Step Lab Instructions

### Step 1: Set Up an Isolated Environment and Run Both Test Suites

**Bash (macOS / Linux):**

```bash
# 1. Run the stdlib-only task_scheduler demo and unit tests
cd "content/example-resources/en/data-contracts-and-structures/examples/task_scheduler"
python3 task_scheduler.py
python3 -m unittest test_task_scheduler.py -v

# 2. Create a venv for json_contracts and install jsonschema
cd "../json_contracts"
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt

# 3. Run strict JSON & pipeline unit tests plus the end-to-end demo
python3 -m unittest test_strict_json.py test_agent_pipeline.py -v
python3 demo.py
```

**PowerShell (Windows):**

```powershell
# 1. Run the stdlib-only task_scheduler demo and unit tests
Set-Location "content\example-resources\en\data-contracts-and-structures\examples\task_scheduler"
python task_scheduler.py
python -m unittest test_task_scheduler.py -v

# 2. Create a venv for json_contracts and install jsonschema
Set-Location "..\json_contracts"
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt

# 3. Run strict JSON & pipeline unit tests plus the end-to-end demo
python -m unittest test_strict_json.py test_agent_pipeline.py -v
python demo.py
```

Expected verification signals:
- `task_scheduler.py` prints `execution order: extract -> validate -> summarize -> review`, and all unit tests pass.
- `demo.py` validates `agent_config.json`, classifies every row in `tool_calls.jsonl` (valid, approval-required, and rejected lines), atomically writes and re-reads the report inside a temporary directory, and prints `no tools executed`.

### Step 2: Bridge Both Suites into a Unified Workflow-Plan Validator

In real agents, an LLM-generated workflow plan stored as JSON needs **both** layers: strict bounded JSON decoding first, then closed-envelope + DAG cycle validation via `task_scheduler.schedule()`. Here is a compact composition pattern you can experiment with in a scratch copy:

```python
from __future__ import annotations

from pathlib import Path
from strict_json import JsonDataError, JsonLimits, load_json_file
from task_scheduler import ScheduleInputError, schedule


def validate_and_plan_workflow(plan_path: Path) -> list[str]:
    """Combine Layer-1 bounded JSON parsing with Layer-3 DAG topological scheduling."""
    limits = JsonLimits(
        max_document_bytes=32_768,
        max_depth=8,
        max_container_items=200,
        max_total_values=2_000,
    )
    try:
        raw_plan = load_json_file(plan_path, limits=limits)
    except JsonDataError as err:
        raise RuntimeError(f"plan_parse_failed:{err.code}") from err

    if type(raw_plan) is not dict or "tasks" not in raw_plan:
        raise RuntimeError("plan_contract_failed:missing_tasks_root")

    allowed_root = {"plan_version", "tasks"}
    if set(raw_plan.keys()) != allowed_root or type(raw_plan["plan_version"]) is not int:
        raise RuntimeError("plan_contract_failed:invalid_root_envelope")

    try:
        return schedule(raw_plan["tasks"])
    except ScheduleInputError as err:
        raise RuntimeError(f"plan_dag_failed:{err}") from err
```

### Step 3: Hands-On Extension Challenges

In a local practice branch or scratch copy, implement and unit-test three extensions:

1. **Extension A (Schema + Policy Evolution)**: Add an optional tool field `max_retries` (lexical integer `0..5`) to `agent_config.schema.json` and `validate_agent_config.py`, then enforce a Layer 3 rule: whenever `mode == "write"` and `max_retries > 0`, the tool must also declare `"idempotent": true`—otherwise reject with stable code `unsafe_write_retry`.
2. **Extension B (Pydantic Boundary Parity)**: Re-implement the `Task` boundary model using Pydantic v2 (`extra="forbid", strict=True, frozen=True`) from Lesson 2, and compare its error locations and test coverage against hand-coded `parse_task`.
3. **Extension C (Critical Path Duration)**: Add a positive integer field `duration_ms` (default `1`) to each task in a copy of `task_scheduler.py`, compute the DAG's **critical path duration**, and verify in a unit test that a diamond DAG finishes strictly faster in parallel than the serial sum of durations.

## Engineering Tradeoffs and Common Pitfalls

| Practical Decision | Recommended Baseline | Common Mistake |
| --- | --- | --- |
| Error observability vs. data leakage | Emit stable `code`, `pointer`, `keyword`, and regex-validated `request_id` | Dumping raw `result.value` or full stack traces into JSONL reports |
| Atomic file write vs. `open(path, "w")` | Write to a sibling temp file and swap via `os.replace` | Overwriting in place so a mid-write crash destroys the prior good report |
| Happy-path tests vs. adversarial matrix | Dedicate 60%+ of tests to negative cases (duplicates, limits, cycles, type spoofing) | Shipping with 2 valid fixtures and getting paged on day one |
| Decoupling validation from execution | Keep validators pure and side-effect-free; run side effects in a separate approved executor | Triggering `send_email()` inside validation code and firing real emails during tests |

## Self-Check

1. **In `test_agent_pipeline.py`'s pipeline, suppose line 2 of `tool_calls.jsonl` has duplicate keys `{"request_id":"req-0002","request_id":"req-0003",...}` while line 3 is a completely valid `search_notes` request. What should happen?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`scan_json_lines` parses each physical line independently: line 2 fails Layer 1 with `JsonDataError("duplicate_key")` wrapped in `JsonLineResult(line=2, error=...)`. `process_tool_call_file` records `{"line": 2, "status": "rejected", "code": "duplicate_key"}` without echoing any raw payload, then continues to line 3, which succeeds as `validated_not_executed`. Corrupt records remain strictly isolated.

</details>

2. **Two ready tasks—`{"id": "task_b", "priority": 1, "depends_on": []}` and `{"id": "task_a", "priority": 1, "depends_on": []}`—appear with `task_b` first in the input list. Which runs first under `task_scheduler.schedule()`, and why must we not depend on input list order?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`task_a` runs first because the min-heap orders ready tasks by `(task.priority, task.task_id)`, and `(1, "task_a") < (1, "task_b")`. Relying on input list order makes schedules brittle whenever upstream SQL queries, dictionaries, or LLM planners emit the same graph in a different permutation. A total deterministic key guarantees identical, replayable schedules for identical graphs.

</details>

3. **During a pre-release code review, someone changes `type(config[field]) is not int` inside `validate_agent_config.py` to `not isinstance(config[field], int)`. What concrete boundary regression does that introduce?**

<details>
<summary>Show Reference Answer & Explanation</summary>

In Python, `bool` inherits from `int`, so `isinstance(True, int)` and `isinstance(False, int)` both return `True`. Replacing exact `type(value) is int` with `isinstance(value, int)` weakens Layer 3 defense in depth: if the business validator is ever called standalone or a schema loosens, booleans (`true`/`false`) silently pass as `1`/`0`. Keeping `type(value) is int` rejects both `float` (`1.0`) and `bool` (`True`).

</details>

## References

- [JSON Schema Draft 2020-12 Meta-Schema](https://json-schema.org/draft/2020-12/schema) — Compare locally with [[data-contracts-and-structures/examples/json_contracts/agent_config.schema.json|agent_config.schema.json]] and [[data-contracts-and-structures/examples/json_contracts/tool_call.schema.json|tool_call.schema.json]].
- [Python `unittest` Official Documentation](https://docs.python.org/3/library/unittest.html) — Standard-library test discovery and assertions.
- [Python `os.replace` Atomic Rename Semantics](https://docs.python.org/3/library/os.html#os.replace) — Cross-platform atomic replacement semantics on the same filesystem.
- Next courses: [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]], [[data-and-document-engineering/00-index|Data Engineering and Document Parsing]], and [[tool-calling/00-index|Tool Calling and ACI Tool Design]].
