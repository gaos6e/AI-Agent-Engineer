---
title: "Files, JSON, and Input Validation"
tags:
  - AI-Agent-Engineer
  - python
  - json
  - io
aliases:
  - Python File Boundaries
  - Python JSON Validation
difficulty: beginner
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/01-基础与边界/04-文件JSON与输入校验.md
translation_source_hash: e400174eb18f60c050ad60fbfa7c949dcda6003f06cc477761406ad7310f4ae4
translation_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/04-文件JSON与输入校验
translation_default_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/04-文件JSON与输入校验
---

# Files, JSON, and Input Validation

> [!abstract] Core Mental Model
> - **Separate input failures into three distinct layers**: File & resource layer (path containment, size cap, UTF-8 encoding) → JSON syntax layer (broken brackets/quotes) → Business contract layer (root type, key allowlists, enums, strict non-bool ints, uniqueness).
> - **Always pass `encoding="utf-8"` and enforce containment with `pathlib.Path`**: Never rely on OS default encodings, and never trust fragile string prefix checks (`startswith`) to stop `..` or symlink traversal.
> - **Fail closed rather than silently guessing**: Pass `allow_nan=False` when exporting cross-system JSON so Python never emits non-standard `NaN`/`Infinity` literals that crash downstream parsers.

## Problem and Intuition: How "Valid JSON Files" Still Crash Production Services

A script that works smoothly on a developer's Windows laptop often explodes in Linux containers—or gets tripped up by three deceptive edge cases:

1. **Encoding landmine**: Calling `open("data.json")` without `encoding="utf-8"` inherits Windows locale defaults (e.g., CP1252/GBK) and throws `UnicodeDecodeError` the moment UTF-8 text or emojis arrive.
2. **Path traversal exploit**: An agent tool accepts `../../.env` and builds `f"{workspace}/{rel_path}"` via string concatenation—handing host secrets straight to the caller.
3. **Valid-yet-hostile payloads**: A runaway upstream sends a syntactically valid 200 MB JSON blob nested 1,000 levels deep, or sends boolean `true` for an integer `priority` field. Standard `json.loads()` accepts both—causing OOM crashes or silently saving `True` as integer `1`.

## Architecture and Mechanism: Three-Layer Defensive Input Pipeline

```mermaid
flowchart LR
    PATH["External Path / Raw Payload"] --> L1["Layer 1: File & Resource Gate (resolve containment + byte cap + explicit UTF-8)"]
    L1 --> L2["Layer 2: JSON Syntax Parse (json.loads with line/column diagnostics)"]
    L2 --> L3["Layer 3: Business Allowlist (root type + required/unknown keys + non-bool ints + unique IDs)"]
    L3 --> OK["Validated Immutable Internal Objects (Task / Config)"]
    L1 -. "Missing / Traversal / Too large" .-> E1["Stable Error: InputFileError"]
    L2 -. "Malformed JSON" .-> E2["Stable Error: JsonSyntaxError"]
    L3 -. "Missing / Bad enum / Duplicate ID" .-> E3["Stable Error: ContractValidationError"]
```

### 1. Path Containment with `pathlib.Path` (Not String Prefixes)

```python
from pathlib import Path

def safe_resolve_in_workspace(workspace: Path, relative_path: str) -> Path:
    if not relative_path or Path(relative_path).is_absolute():
        raise ValueError("Must supply a non-empty relative path")

    root = workspace.resolve(strict=True)
    target = (root / relative_path).resolve(strict=True)
    try:
        target.relative_to(root)  # Component-wise check; blocks /work-secrets bypassing /work
    except ValueError as exc:
        raise ValueError("Path escapes allowed workspace") from exc
    return target
```

Why is `str(target).startswith(str(root))` broken? If `root` is `/srv/work`, a malicious path resolving to `/srv/work-secrets/key.txt` passes `startswith("/srv/work")`! `Path.relative_to(root)` checks real directory components after `resolve(strict=True)` expands `..` and symlinks.

### 2. Three Subtle Pitfalls in JSON-to-Python Type Mapping

| JSON Type | Python `json.loads` Type | Frequent Production Trap |
| --- | --- | --- |
| `object` | `dict` | Root may be `dict` or `list`; always verify expected root container first |
| `array` | `list` | Cap maximum item count and nesting depth to avoid memory spikes |
| `string` | `str` | Distinguish `""`, whitespace `"   "`, and `null`; avoid silent `.strip()` masking dirty inputs |
| `number` | `int` or `float` | `bool` subclasses `int` (`isinstance(True, int) == True`), so always exclude `bool`; use `Decimal` or integer minor units for money |
| `true` / `false` | `True` / `False` | Must never slip past strict integer checks |
| `null` | `None` | Semantically distinct from an omitted key |

## Engineering Practice: Bounded Loading, Allowlist Checks, and Atomic Deterministic Writes

A reusable Python 3.12+ boundary template combining size caps, three-layer errors, strict JSON serialization, and crash-safe atomic writes:

```python
from __future__ import annotations
import json
import os
import tempfile
from pathlib import Path

MAX_FILE_BYTES = 1_000_000  # 1 MB cap checked BEFORE reading into memory
REQUIRED_KEYS = frozenset({"id", "title", "status"})
ALLOWED_STATUSES = frozenset({"pending", "running", "done", "failed"})


class InputContractError(ValueError):
    """Raised when file bounds, JSON syntax, or business contracts fail."""


def load_json_bounded(path: Path, *, max_bytes: int = MAX_FILE_BYTES) -> object:
    try:
        size = path.stat().st_size
    except FileNotFoundError as exc:
        raise InputContractError(f"Input file not found: {path.name}") from exc

    if size > max_bytes:
        raise InputContractError(f"File too large: {size} bytes exceeds limit {max_bytes}")

    try:
        raw_text = path.read_text(encoding="utf-8")
    except UnicodeDecodeError as exc:
        raise InputContractError("File is not valid UTF-8 text") from exc

    try:
        return json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise InputContractError(
            f"Malformed JSON at line={exc.lineno}, column={exc.colno}"
        ) from exc


def write_json_atomic(payload: object, destination: Path) -> None:
    """Serialize strictly (no NaN) and atomically replace via a same-directory temp file."""
    rendered = json.dumps(
        payload,
        ensure_ascii=False,
        indent=2,
        sort_keys=True,
        allow_nan=False,
    ) + "\n"

    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w",
        encoding="utf-8",
        dir=destination.parent,
        prefix=".tmp_",
        delete=False,
        newline="\n",
    ) as tmp:
        tmp.write(rendered)
        tmp.flush()
        os.fsync(tmp.fileno())
        tmp_path = Path(tmp.name)

    os.replace(tmp_path, destination)
```

Notice four production details baked into those 40 lines:
1. **`stat().st_size` before `read_text()`**: blocks oversized payloads before they consume RAM;
2. **`allow_nan=False`**: RFC 8259 forbids `NaN` and `Infinity`, yet Python permits them by default—turning it off stops non-standard values from breaking JS/Go/Rust consumers;
3. **`sort_keys=True` + trailing `\n`**: guarantees byte-identical deterministic outputs across platforms for clean snapshot testing;
4. **Same-directory temp file + `os.replace()`**: prevents torn, half-written files if the process crashes mid-write.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Hidden Risk | Engineering Fix |
| --- | --- | --- |
| "Silently ignore all unknown JSON keys" | A typo like `dead_line` instead of `deadline` drops critical data silently | Enforce strict allowlists on writes/tools; explicitly document open-schema rules only where forward compatibility is required |
| "Call `json.dump()` three times to the same file" | Produces invalid `{...}{...}{...}` that crashes `json.load()` | Wrap records in one JSON array or use JSON Lines (`.jsonl`, one object per line) |
| "Auto-coerce string `"3"` to integer `3`" | Hides upstream data corruption and LLM schema drift | Reject type mismatches loudly unless explicit coercion is documented and audited |
| "Echo raw file contents in exception messages" | Leaks sensitive fields and absolute host paths to callers | Report only safe error classes, item indexes, and line/column numbers |

## Practice and Self-Check

Hands-on drill: Write 6 unit tests for your JSON loader covering an empty file, invalid UTF-8 bytes, malformed JSON, object root instead of array, an unexpected key, and a file 1 byte past `MAX_FILE_BYTES`, asserting that error messages stay safe and clear.

1. Why separate file errors, JSON syntax errors, and business contract errors instead of catching `Exception` and returning an empty list?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Each layer has a different owner and fix: file errors point to path/permissions/disk; JSON syntax errors point to truncated transfers or broken serialization; business errors point to bad upstream schemas or LLM output drift.
- Swallowing them into `[]` disguises hard failures as "no items today," causing silent production corruption.
</details>

2. Why is `str(target).startswith(str(root))` vulnerable to path-traversal bypasses?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Two flaws: (1) unnormalized `..` or symlinks can escape outside `root`; (2) even after `resolve()`, sibling-directory prefixes bypass string matching—if `root` is `/app/data`, `/app/data_private/secret.txt` still satisfies `startswith("/app/data")`.
- Always `resolve(strict=True)` both paths and validate containment with `target.relative_to(root)`.
</details>

3. What cross-language breakage happens if you leave `allow_nan=True` (Python's default) in `json.dumps()`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Floating-point `NaN` or `Infinity` values serialize as bare `NaN` / `Infinity` tokens, which violate RFC 8259 and immediately crash JavaScript `JSON.parse()`, Go, Rust, and strict JSON validators. Always pass `allow_nan=False` at system boundaries.
</details>

4. Why does calling `json.dump(obj, fp)` multiple times on one open file break JSON parsing, and what format should you use for streaming append-only event logs?
<details>
<summary>Show Reference Answer & Explanation</summary>

- A standard JSON document permits only a single top-level value; concatenated `{...}{...}` objects fail `json.load()`.
- Use **JSON Lines (`.jsonl` / NDJSON)**—one compact JSON object per newline—supporting append-only writes and low-memory line-by-line streaming reads.
</details>

## Next Steps and Related Courses

- Master JSON Schema 2020-12, Pydantic v2, and large-scale document parsing in [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]] and [[data-and-document-engineering/00-index|Data Engineering and Document Parsing]].
- Continue to [[python-fundamentals/engineering-route/02-reliability-and-testing/05-exceptions-timeouts-retries-and-resource-management|05 Exceptions, Timeouts, Retries, and Resource Management]] to engineer deadlines, idempotent retries, and clean resource teardown.

## References

- [Python `pathlib` Documentation](https://docs.python.org/3/library/pathlib.html)
- [Python `json` Documentation (`allow_nan` semantics)](https://docs.python.org/3/library/json.html)
- [RFC 8259: The JavaScript Object Notation (JSON) Data Interchange Format](https://datatracker.ietf.org/doc/html/rfc8259)
- [OWASP: Path Traversal](https://owasp.org/www-community/attacks/Path_Traversal)
