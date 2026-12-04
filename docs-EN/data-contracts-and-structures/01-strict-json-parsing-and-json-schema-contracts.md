---
title: "Strict JSON Parsing and JSON Schema Contracts"
tags:
  - AI-Agent-Engineer
  - json
  - json-schema
  - data-contracts
  - rfc-8259
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据契约与数据结构/01-JSON严格解析与JSON-Schema数据契约.md
translation_source_hash: c735f7e1919226094a4abc7ad3835b8fa2339f923a09df85959e6f24efbb80a3
translation_route: zh-CN/数据契约与数据结构/01-JSON严格解析与JSON-Schema数据契约
translation_default_route: zh-CN/数据契约与数据结构/01-JSON严格解析与JSON-Schema数据契约
---

# Strict JSON Parsing and JSON Schema Contracts

> [!abstract] Core Mental Model
> - **Default `json.loads()` is not a security boundary**: For historical compatibility, Python's standard decoder accepts `NaN`/`Infinity`, silently overwrites duplicate object keys, and enforces no explicit payload or depth quotas. Putting it naked in front of LLM or external inputs invites silent corruption and parsing DoS.
> - **Separate contracts into three validation layers**: Layer 1 enforces strict syntax and resource limits, Layer 2 validates declarative structure via JSON Schema Draft 2020-12, and Layer 3 enforces cross-field domain invariants.
> - **Error messages are part of the security boundary**: Emit stable error codes and RFC 6901 JSON Pointers (such as `/tools/0/requires_approval`) to logs and model self-repair prompts—never echo raw untrusted payloads that may contain secrets or PII.

## Why Naive `json.loads()` Keeps Breaking Production Agents

Imagine building an enterprise ticket-triage agent. The model returns a tool-call payload and you write the line every Python developer writes by muscle memory:

```python
payload = json.loads(model_output)
```

It sails through unit tests—and then fails in five subtle ways once real traffic hits:

1. **Duplicate key smuggling**: A model—or a prompt-injected document steering the model—emits `{"tool": "read_doc", "requires_approval": true, "requires_approval": false}`. RFC 8259 recommends unique keys without mandating rejection, so Go, Java, Rust, and Python disagree on whether the first or last key wins. If an API gateway inspects the first key and approves the call while a Python worker overwrites it with the last key, your authorization gate evaporates.
2. **Non-standard numeric literals**: Python's `json.loads('{"score": NaN}')` happily returns `float('nan')`. The instant you serialize that object to PostgreSQL `jsonb`, a JavaScript browser client, or a Go microservice, everything crashes—because RFC 8259 forbids `NaN`, `Infinity`, and `-Infinity`.
3. **Resource-exhaustion payloads (Parsing DoS)**: A misbehaving webhook or retrieval snippet hands your parser a 50 MB single-line document, 2,000 levels of nested arrays `[[[[...]]]]`, or a 100,000-digit integer (even with Python 3.11+'s default 4,300-digit `int_max_str_digits` guard, you still want explicit, consistent boundary quotas).
4. **The "integer" semantic gap between JSON Schema and Python**: In JSON Schema, `1.0` is mathematically whole, so it satisfies `"type": "integer"`. Yet many config files, version numbers, and downstream strongly typed deserializers (like Rust `serde` expecting `u32`) require a **lexical integer** (`1`, not `1.0`).
5. **One bad line poisoning an entire JSONL batch**: Evaluation logs, tool traces, and fine-tuning corpora almost always use JSON Lines (`.jsonl`). Reading the whole file at once means a truncated record on line 842 kills the entire batch without isolating which line failed or why.

## The Three-Layer Contract Defense

Mixing parsing checks, schema structure, and business policy in one sprawling `if/else` block creates unmaintainable glue code. Production boundaries separate validation into three crisp stages, each answering one question:

```mermaid
flowchart LR
    Raw["Untrusted Bytes / LLM Output"] --> L1["Layer 1: Strict Parsing & Resource Limits"]
    L1 -->|"BOM / Duplicate Key / NaN / Limit"| E1["JsonDataError (Redacted Code + Line/Col)"]
    L1 -->|"Clean Python Value"| L2["Layer 2: JSON Schema Draft 2020-12"]
    L2 -->|"Missing / Bad Type / Unknown Key"| E2["ContractError (schema_validation + JSON Pointer)"]
    L2 -->|"Structurally Valid Object"| L3["Layer 3: Domain Invariants & Policy"]
    L3 -->|"Non-Lexical Int / Unapproved Write / Dup ID"| E3["ContractError (Domain Code + JSON Pointer)"]
    L3 -->|"Trusted Contract Data"| Exec["Executor / Approval Queue / Storage"]
```

Each layer has a clear job—and an equally clear boundary of what it should *not* do:

| Layer | What It Catches | What It Should Not Handle | Typical Tooling |
| --- | --- | --- | --- |
| Layer 1: Strict Parsing | Valid UTF-8, forbidden BOM, max byte size, nesting depth, duplicate keys, `NaN`/`Infinity`, unpaired UTF-16 surrogates | Business semantics or cross-field rules | Hardened wrapper around `json.loads` (see [[data-contracts-and-structures/examples/json_contracts/strict_json.py\|strict_json.py]]) |
| Layer 2: JSON Schema | Required fields, types, enums, numeric ranges, bounded regex patterns, `additionalProperties: false`, conditional branches (`if/then`) | Database uniqueness, live ACL lookups, lexical `1` vs `1.0` | `jsonschema` (`Draft202012Validator`) |
| Layer 3: Domain Invariants | Uniqueness across array items (e.g., unique tool names), safety-policy coupling (`mode == "write"` requires `requires_approval is True`), idempotency dedup | Re-implementing basic field presence or primitive type checks | Domain validator functions / policy engine |

## Practice: Before vs. After Strict Parsing and Layered Validation

Start with the naive boundary code commonly seen in early prototypes (Before):

```python
import json

# Before: untrusted outputs walk right through this boundary
def parse_tool_payload_naive(raw_text: str) -> dict:
    data = json.loads(raw_text)  # allows NaN, silent duplicate-key overwrite, unbounded size/depth
    if data.get("tool") == "send_email":
        # If the model passes requires_approval="false" or injects unknown keys, nothing notices
        return data
    return data
```

Now compare that with a production-grade Layer 1 parser (After), matching the exact architecture in [[data-contracts-and-structures/examples/json_contracts/strict_json.py|strict_json.py]] and [[data-contracts-and-structures/examples/json_contracts/validate_agent_config.py|validate_agent_config.py]]:

```python
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class JsonLimits:
    max_document_bytes: int = 65_536
    max_depth: int = 24
    max_container_items: int = 1_000
    max_total_values: int = 10_000
    max_string_chars: int = 16_384
    max_number_chars: int = 100


class JsonDataError(ValueError):
    """Redacted parse error: emits stable code and location, never raw payload text."""

    def __init__(self, code: str, message: str, *, line: int | None = None, column: int | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.line = line
        self.column = column


def _reject_constant(_: str) -> None:
    raise JsonDataError("non_finite_number", "forbidden non-standard numeric literal")


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in obj:
            raise JsonDataError("duplicate_key", "object contains duplicate member name")
        obj[key] = value
    return obj


def _parse_int(token: str, max_chars: int) -> int:
    digits = token[1:] if token.startswith("-") else token
    if len(digits) > max_chars:
        raise JsonDataError("number_too_long", "integer token exceeds limit")
    return int(token)


def _parse_float(token: str, max_chars: int) -> float:
    if len(token) > max_chars:
        raise JsonDataError("number_too_long", "float token exceeds limit")
    val = float(token)
    if not math.isfinite(val):
        raise JsonDataError("non_finite_number", "float overflows to infinity")
    return val


def _validate_tree(value: Any, limits: JsonLimits) -> None:
    """Walk the decoded structure iteratively so extreme nesting never blows Python's call stack."""
    stack: list[tuple[Any, int]] = [(value, 1)]
    total = 0
    while stack:
        current, depth = stack.pop()
        total += 1
        if total > limits.max_total_values:
            raise JsonDataError("resource_limit", "too many JSON values")
        if depth > limits.max_depth:
            raise JsonDataError("resource_limit", "nesting depth exceeds limit")

        if isinstance(current, str):
            if len(current) > limits.max_string_chars:
                raise JsonDataError("resource_limit", "string length exceeds limit")
            if any(0xD800 <= ord(ch) <= 0xDFFF for ch in current):
                raise JsonDataError("invalid_unicode", "unpaired UTF-16 surrogate")
        elif isinstance(current, list):
            if len(current) > limits.max_container_items:
                raise JsonDataError("resource_limit", "array exceeds item limit")
            stack.extend((item, depth + 1) for item in current)
        elif isinstance(current, dict):
            if len(current) > limits.max_container_items:
                raise JsonDataError("resource_limit", "object exceeds member limit")
            for k, v in current.items():
                if len(k) > limits.max_string_chars:
                    raise JsonDataError("resource_limit", "object key exceeds length limit")
                stack.append((v, depth + 1))


def loads_strict(text: str, *, limits: JsonLimits = JsonLimits()) -> Any:
    encoded = text.encode("utf-8", errors="strict")
    if len(encoded) > limits.max_document_bytes:
        raise JsonDataError("resource_limit", "document exceeds byte limit")
    if encoded.startswith(b"\xef\xbb\xbf"):
        raise JsonDataError("bom_forbidden", "UTF-8 BOM is forbidden")

    try:
        parsed = json.loads(
            text,
            object_pairs_hook=_unique_object,
            parse_constant=_reject_constant,
            parse_int=lambda tok: _parse_int(tok, limits.max_number_chars),
            parse_float=lambda tok: _parse_float(tok, limits.max_number_chars),
        )
    except json.JSONDecodeError as err:
        raise JsonDataError("invalid_json", "invalid JSON syntax", line=err.lineno, column=err.colno) from err
    except RecursionError as err:
        raise JsonDataError("resource_limit", "nesting exceeds parser limit") from err

    _validate_tree(parsed, limits)
    return parsed
```

Notice three battle-tested details hidden in those 70 lines:

1. **Explicit stack instead of recursion**: An attacker can overflow Python's recursion limit with 1,500 nested brackets. Catching `RecursionError` from the C decoder and validating depth iteratively with an explicit stack ensures every pathological input normalizes cleanly into `JsonDataError("resource_limit")`.
2. **Checking `math.isfinite` even after banning `Infinity`**: Even if you reject the literal `Infinity`, standard JSON allows `1e500`, which silently overflows IEEE 754 `float64` into `inf`. Guarding `_parse_float` closes that loophole.
3. **Rejecting unpaired surrogates (`0xD800`–`0xDFFF`)**: JSON strings can legally encode a lone UTF-16 surrogate like `\uD800`. Python keeps it in memory without complaint—until the moment you encode to UTF-8 for disk, HTTP, or PostgreSQL and crash unexpectedly.

### Designing a Tight JSON Schema Draft 2020-12 Contract

At Layer 2, the difference between a toy schema and a production schema comes down to four keywords: explicit `$schema`, `additionalProperties: false`, explicit `required`, and bounded constraints (`minLength`/`maxLength`/`minimum`/`maximum`/`pattern`). Here is a tool-call suggestion schema aligned with [[data-contracts-and-structures/examples/json_contracts/tool_call.schema.json|tool_call.schema.json]]:

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "ToolCallSuggestion",
  "type": "object",
  "additionalProperties": false,
  "required": ["request_id", "tool", "arguments"],
  "properties": {
    "request_id": {
      "type": "string",
      "pattern": "^req-[0-9]{4}$"
    },
    "tool": {
      "type": "string",
      "enum": ["search_notes", "send_email"]
    },
    "arguments": {
      "type": "object"
    }
  },
  "allOf": [
    {
      "if": {
        "properties": { "tool": { "const": "search_notes" } }
      },
      "then": {
        "properties": {
          "arguments": {
            "type": "object",
            "additionalProperties": false,
            "required": ["query"],
            "properties": {
              "query": { "type": "string", "minLength": 1, "maxLength": 200 },
              "top_k": { "type": "integer", "minimum": 1, "maximum": 20 }
            }
          }
        }
      }
    }
  ]
}
```

> [!tip] Sort Validation Errors and Emit RFC 6901 JSON Pointers
> `Draft202012Validator.iter_errors(instance)` can yield multiple failures in an order that varies across keywords. Sorting errors deterministically by `(absolute_path, validator)`—just like [[data-contracts-and-structures/examples/json_contracts/validate_agent_config.py|validate_agent_config.py]] does—and formatting paths as RFC 6901 JSON Pointers (escaping `~` as `~0` and `/` as `~1`) keeps automated tests, telemetry aggregation, and LLM repair feedback 100% deterministic.

### Run the Offline Example Suite

Try out the strict JSON parser and contract validators locally right now:

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/en/data-contracts-and-structures/examples/json_contracts"
python3 -m unittest test_strict_json.py -v
python3 demo.py
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\en\data-contracts-and-structures\examples\json_contracts"
python -m unittest test_strict_json.py -v
python demo.py
```

(If `demo.py` reports a missing `jsonschema` package, install `requirements.txt` inside an isolated virtual environment via `python -m pip install -r requirements.txt`.)

## Engineering Tradeoffs and Common Pitfalls

| Design Choice | Best Used For | Hidden Costs & Pitfalls |
| --- | --- | --- |
| `additionalProperties: false` (deny unknown keys) | Agent tool arguments, security configs, mutating commands | Breaks forward compatibility if an upstream API adds fields; pair with an explicit `schema_version` |
| Allow unknown keys (open schema) | Read-only telemetry logs, third-party webhook archival | Silently ignores typos in optional parameters (e.g., `max_token` instead of `max_tokens`), causing invisible behavior drift |
| JSON Schema vs. hand-coded `if` checks | Cross-language contracts (Python/TS/Go) and provider Structured Outputs APIs | Awkward for cross-item invariants (e.g., unique tool names inside an array); delegate those to Layer 3 |
| Streaming JSONL + atomic file replacement (`os.replace`) | Eval logs, tool-call audit trails, offline data pipelines | Requires per-line, total-record, and total-byte caps plus per-line error isolation so one bad row never drops the batch |

**Production debugging lesson: Never treat `bool` as `int`!**
In Python, `bool` subclasses `int`, so `isinstance(True, int)` evaluates to `True`. If a Layer 3 check writes `isinstance(config["max_steps"], int)`, an LLM or malformed payload passing `{"max_steps": true}` slips through as `1`. That is why [[data-contracts-and-structures/examples/json_contracts/validate_agent_config.py|validate_agent_config.py]] and [[data-contracts-and-structures/examples/task_scheduler/task_scheduler.py|task_scheduler.py]] check `type(value) is int` instead of `isinstance(value, int)`.

## Self-Check

1. **Why should an RFC 8259-compliant gateway reject `{"role": "user", "role": "admin"}` outright rather than relying on "last key wins"?**

<details>
<summary>Show Reference Answer & Explanation</summary>

RFC 8259 Section 4 states that object member names SHOULD be unique, but leaves duplicate-key resolution unspecified. Consequently, parsers diverge: Python's `json.loads` and JavaScript's `JSON.parse` pick the last value, some streaming parsers or WAF rules inspect only the first occurrence, and others preserve lists. Whenever two different JSON parsers sit on the same request path (e.g., a Go or Rust gateway in front of a Python agent worker), duplicate keys create a classic parser-differential bypass. Rejecting duplicates at Layer 1 via `object_pairs_hook` is the only cross-language safe policy.

</details>

2. **Suppose your JSON Schema defines `"max_steps": {"type": "integer", "minimum": 1}`. Why does `{"max_steps": 5.0}` still pass `Draft202012Validator`, and where should you block it if lexical integers are mandatory?**

<details>
<summary>Show Reference Answer & Explanation</summary>

JSON Schema validates against a mathematical data model rather than source tokens: any number with a zero fractional part (`5.0`, `1e2`) satisfies `"type": "integer"`. If your config format or downstream strongly typed consumer (such as a Rust or Go integer deserializer) requires a lexical integer token, enforce `type(config["max_steps"]) is int` at Layer 3—because Python's JSON decoder maps `5` to `int` and `5.0` to `float`.

</details>

3. **Why must `JsonDataError` and `ContractError` never interpolate the raw offending JSON string into exception messages, and what should you log instead?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Untrusted payloads and tool arguments frequently contain API keys, OAuth tokens, phone numbers, or sensitive business records. Interpolating raw input into exception messages leaks secrets into centralized logs, alerts, and even model self-repair loops (where untrusted content can amplify prompt injection). Emit only redacted structured diagnostics: a **stable error code** (e.g., `schema_validation`, `duplicate_key`), **location** (line/column or RFC 6901 JSON Pointer like `/tools/1/name`), the **failed schema keyword** (e.g., `additionalProperties`), and a validated `request_id`.

</details>

4. **When processing a 500-line JSONL file of tool suggestions, why isolate errors per line and write reports atomically instead of aborting on line 3?**

<details>
<summary>Show Reference Answer & Explanation</summary>

In offline evaluation, replay, and audit pipelines, one corrupted line should not discard 499 valid records. Per-line error isolation yields a complete status breakdown (`validated_not_executed`, `approval_required`, `rejected`) pinpointing exact bad line numbers. Writing the summary report to a sibling temporary file, flushing/syncing, and atomically swapping it into place with `os.replace` guarantees a mid-write crash can never leave a half-written, corrupted JSONL file on disk.

</details>

## References

- [RFC 8259: The JavaScript Object Notation (JSON) Data Interchange Format](https://datatracker.ietf.org/doc/html/rfc8259) — Core grammar, interoperability limits, and duplicate-key caveats.
- [RFC 6901: JavaScript Object Notation (JSON) Pointer](https://datatracker.ietf.org/doc/html/rfc6901) — Standard path notation for pinpointing JSON values.
- [JSON Schema 2020-12 Core & Validation Specification](https://json-schema.org/draft/2020-12/json-schema-validation) — Modern validation keywords and type semantics.
- [Python `json` Standard Library Documentation](https://docs.python.org/3/library/json.html) — `object_pairs_hook`, `parse_constant`, and non-standard extensions.
- [JSON Lines Format Specification](https://jsonlines.org/) — Line-delimited streaming JSON conventions.
