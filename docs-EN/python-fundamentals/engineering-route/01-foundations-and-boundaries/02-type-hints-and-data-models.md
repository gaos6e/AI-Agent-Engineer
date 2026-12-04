---
title: "Type Hints and Data Models"
tags:
  - AI-Agent-Engineer
  - python
  - typing
aliases:
  - Python Type Hints
  - Dataclass Primer
difficulty: beginner
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/01-基础与边界/02-类型提示与数据模型.md
translation_source_hash: 75870d1073e2312d666dc71868496a53236453e8e259e420a73a3b51fd81b544
translation_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/02-类型提示与数据模型
translation_default_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/02-类型提示与数据模型
---

# Type Hints and Data Models

> [!abstract] Core Mental Model
> - **Type hints are static contracts for IDEs, type checkers, and humans—Python does not enforce them at runtime**: Annotating `query: str` will not stop an incoming JSON payload or LLM tool call from passing integer `123` deep into your code.
> - **Parse once at the boundary, trust everywhere inside ("Parse, don't validate")**: Convert untrusted `object` / `dict` inputs into immutable `dataclass` (or Pydantic) objects at entry so core logic drops endless `d.get("x", {}).get("y")` boilerplate.
> - **`frozen=True` blocks attribute reassignment only—not mutating nested containers**: Use `tuple` and `frozenset` rather than `list` or `dict` inside immutable domain value objects.

## Problem and Intuition: Why Raw-Dict Agent Code Breaks Constantly Under Change

Rapid prototypes commonly pass unvalidated dictionaries across an entire service:

```python
# Fragile pattern: unvalidated dicts hide typos and type drift until runtime crashes
def dispatch_tool(payload: dict) -> dict:
    limit = payload.get("max_results", 5)  # What if the LLM passed "5" or None?
    return {"query": payload["qury"].strip(), "limit": limit + 1}  # Silent typo: qury!
```

Once that dictionary flows across five modules—and receives probabilistic LLM tool-call arguments—three bugs surface fast:
1. Key typos (`qury` vs. `query`) show zero warnings in your editor;
2. Nobody knows whether a field can be omitted, `None`, or `""`;
3. Some helper mutates `payload["status"] = "done"` in place, silently corrupting retry state upstream.

The remedy is crisp: **separate untrusted external shapes cleanly from strongly typed, immutable internal domain objects.**

## Architecture and Mechanism: Boundary Parsing Flow and Type Modeling Choices

```mermaid
flowchart LR
    RAW["Untrusted External Payload (HTTP JSON / File / LLM Tool Args typed as object)"] --> PARSE["Boundary Parser (Runtime type + enum + range checks via parser or Pydantic)"]
    PARSE -->|"Invalid"| ERR["Raise Structured ValidationError (Exact field path)"]
    PARSE -->|"Valid"| DOM["Immutable Domain Object (@dataclass(frozen=True, slots=True))"]
    DOM --> CORE["Pure Core Logic (100% static type trust; zero redundant guards)"]
    CORE --> SER["Explicit Serialization (Deterministic JSON / CLI / API output)"]
```

### 1. Five Essential Modern Python 3.12+ Type Patterns

```python
from collections.abc import Sequence

def find_title(task_id: str) -> str | None: ...              # Explicit nullable union; None != ""
def summarize(items: Sequence[str]) -> dict[str, int]: ...   # Accept read-only Sequence on inputs
def choose(value: str, allowed: frozenset[str]) -> str: ...  # Immutable set for allowlists
def pair() -> tuple[str, int]: ...                           # Fixed-length heterogeneous tuple
def render(lines: list[str], *, compact: bool = False) -> str: ...  # Keyword-only flags after *
```

Avoid scattering `Any` everywhere just to silence `mypy` or `pyright`—`Any` turns type checking completely off. Annotate truly untrusted boundary inputs as **`object`**, forcing explicit `isinstance(...)` narrowing before touching any field.

### 2. Choosing Between `dict`, `TypedDict`, `dataclass`, and Pydantic

| Representation | Runtime Validation? | Immutable? | Best Fit |
| --- | --- | --- | --- |
| **`dict[str, object]`** | No | No | Raw output directly from `json.loads()` at the outermost edge |
| **`TypedDict`** | No (static only) | No | Framework APIs requiring plain dicts with fixed key sets (e.g., graph state dicts) |
| **`@dataclass(frozen=True, slots=True)`** | No (validate at entry) | Top-level immutable | Zero-dependency standard-library domain models, configs, and result envelopes |
| **Pydantic `BaseModel`** | **Yes (automatic)** | Configurable `frozen=True` | Production APIs, structured LLM outputs, and tool schemas (auto-exports JSON Schema) |

> [!note] Python 3.14 Deferred Annotation Evaluation
> Python 3.14 evaluates annotations lazily by default (PEP 649). Everyday code rarely notices, but libraries reflecting annotations at runtime should prefer `typing.get_type_hints()` (or consult `annotationlib`) rather than reading raw `__annotations__` directly.

## Engineering Practice: Why You Must Never Unpack Untrusted JSON with `Task(**raw)`

Compare naive dict unpacking against explicit runtime parsing in standard-library Python 3.12+:

```python
from dataclasses import dataclass
from typing import Literal

Status = Literal["pending", "running", "done", "failed"]
ALLOWED_STATUSES: frozenset[str] = frozenset({"pending", "running", "done", "failed"})


@dataclass(frozen=True, slots=True)
class Task:
    task_id: str
    title: str
    status: Status
    tags: tuple[str, ...] = ()  # tuple instead of list prevents in-place mutation


class TaskValidationError(ValueError):
    pass


# Bad pattern: blindly unpacking external JSON
def naive_parse_task(raw: dict) -> Task:
    # Bug: raw["status"] = "HACKED" or raw["task_id"] = 999 succeeds without error!
    return Task(**raw)


# Production pattern: accept object, narrow explicitly, enforce allowlists and immutability
def parse_task(value: object) -> Task:
    if not isinstance(value, dict):
        raise TaskValidationError("task must be a JSON object")

    allowed_keys = {"task_id", "title", "status", "tags"}
    unknown = set(value) - allowed_keys
    if unknown:
        raise TaskValidationError(f"unknown fields: {sorted(unknown)}")

    task_id = value.get("task_id")
    title = value.get("title")
    status = value.get("status")
    raw_tags = value.get("tags", [])

    if not isinstance(task_id, str) or not task_id or task_id != task_id.strip():
        raise TaskValidationError("task_id must be a non-empty string without outer whitespace")
    if not isinstance(title, str) or not title or title != title.strip():
        raise TaskValidationError("title must be a non-empty string without outer whitespace")
    if not isinstance(status, str) or status not in ALLOWED_STATUSES:
        raise TaskValidationError(f"invalid status: {status!r}")
    if not isinstance(raw_tags, list) or not all(isinstance(t, str) and t.strip() for t in raw_tags):
        raise TaskValidationError("tags must be a list of non-empty strings")

    return Task(
        task_id=task_id,
        title=title,
        status=status,  # type: ignore[arg-type]  # Verified against ALLOWED_STATUSES above
        tags=tuple(raw_tags),
    )
```

Notice the critical trap in `naive_parse_task`: even with `status: Literal["pending", "running", "done", "failed"]`, calling `Task(**{"task_id": 123, "title": "", "status": "deleted_all"})` succeeds **without raising a single exception**. Static typing protects development time; runtime parsing protects production boundaries.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Operational Fallout | Better Engineering Practice |
| --- | --- | --- |
| "Annotations auto-reject wrong types at runtime" | Dirty data slips silently into DB writes or prompt templates | Parse every external boundary explicitly (custom parser or Pydantic) |
| "Just type every payload `dict[str, Any]`" | Disables static checking and makes field renames error-prone | Type raw edge as `object` and convert immediately into immutable models |
| "`frozen=True` guarantees full immutability" | Nested `list` or `dict` fields can still be mutated via `.append()` | Store collections inside frozen models as `tuple` or `frozenset` |
| "Conflate missing keys, `None`, and `""`" | Cannot distinguish "omitted (keep current)" from "explicitly cleared" | Document and test all three states explicitly in your contract |

## Practice and Self-Check

Hands-on drill: Design the external JSON input shape and internal immutable `SearchRequest` dataclass for a read-only `search_notes(query, limit, tags)` tool. Define exact semantics for omitted `tags`, `[]`, and `null`, and write the runtime validation checks.

1. Given `def create_budget(limit: int) -> None:`, will Python raise a `TypeError` at runtime if JSON supplies `"100"` or `True`? What does `isinstance(True, int)` evaluate to?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **No automatic error**: Python ignores parameter annotations at runtime, so `"100"` enters the function unchecked.
- **Classic Python trap**: `bool` subclasses `int`, so `isinstance(True, int)` returns **`True`**! Always guard strict integer fields (like `limit` or `priority`) with `isinstance(x, int) and not isinstance(x, bool)`.
</details>

2. What engineering distinction separates `None` from `""` in a `str | None` contract?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `None` (JSON `null`) denotes "unknown / absent / unspecified," whereas `""` denotes an explicitly provided zero-length string.
- Mixing them up in extraction or update APIs corrupts missing deadlines into empty strings or wipes existing values on partial updates.
</details>

3. Why shouldn't you unpack untrusted external JSON straight into `Task(**payload)`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Direct unpacking throws unhelpful Python `TypeError`s only for missing/extra keyword names while silently accepting invalid field types, out-of-enum statuses, blank strings, or booleans masquerading as integers—leaving callers (or self-correcting LLMs) without actionable error details.
</details>

4. After marking a `dataclass` with `frozen=True`, can someone still mutate an internal `items: list[str]` field? How do you make it truly immutable?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Yes!** `frozen=True` prevents rebinding `obj.items = ...`, yet `obj.items.append("x")` still mutates the underlying list in place.
- Use `tuple[str, ...]` (and `frozenset` for sets) so the entire value object is genuinely immutable.
</details>

## Next Steps and Related Courses

- Go deeper into Pydantic v2, JSON Schema 2020-12, and core data structures in [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]].
- Continue to [[python-fundamentals/engineering-route/01-foundations-and-boundaries/03-functions-modules-and-dependency-injection|03 Functions, Modules, and Dependency Injection]] to place these models inside clean, testable interfaces.

## References

- [Python `typing` Documentation](https://docs.python.org/3/library/typing.html)
- [Python `dataclasses` Documentation](https://docs.python.org/3/library/dataclasses.html)
- [Python Typing Specification](https://typing.python.org/en/latest/spec/)
- [Python 3.14 Annotations Best Practices](https://docs.python.org/3/howto/annotations.html)
