---
title: "Pydantic and Runtime Boundary Validation"
tags:
  - AI-Agent-Engineer
  - pydantic
  - data-contracts
  - type-safety
  - python
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 数据契约与数据结构/02-Pydantic与运行时边界校验.md
translation_source_hash: 04038ca2cc198ee1d2ac5edd4ee06df06b68d955dd9176d8192c005797e64e1e
translation_route: zh-CN/数据契约与数据结构/02-Pydantic与运行时边界校验
translation_default_route: zh-CN/数据契约与数据结构/02-Pydantic与运行时边界校验
---

# Pydantic and Runtime Boundary Validation

> [!abstract] Core Mental Model
> - **Python type hints vanish at runtime**: Writing `def run(top_k: int)` will not stop an LLM or API caller from passing `"5"` or `None`. Real protection comes from runtime boundary validation (Pydantic v2 backed by Rust's `pydantic-core`).
> - **Lax coercion hides silent bugs**: By default, Pydantic coerces `"false"` into `False`, `1.0` into `1`, and `"123"` into `123`. For billing, authorization, and tool-argument boundaries, explicitly enable `strict=True` and `extra="forbid"`.
> - **One model drives three artifacts**: Runtime deserialization, exported JSON Schema for LLM Structured Outputs APIs, and immutable (`frozen=True`) internal domain objects—eliminating drift between prompt schemas and application code.

## Problem & Intuition: Why Static Type Checkers Cannot Catch LLM Drift

Engineers coming from Java, Go, or TypeScript into Python agent stacks often hit their first painful production bug by assuming `mypy` or `pyright` protects runtime data:

```python
from dataclasses import dataclass

@dataclass
class RefundRequest:
    order_id: str
    amount_cents: int
    approved: bool

# Static type checkers never see the JSON dictionary arriving from an LLM at runtime
raw_from_llm = {"order_id": "ORD-991", "amount_cents": "5000", "approved": "false"}
req = RefundRequest(**raw_from_llm)
if req.approved:  # Non-empty string "false" is Truthy in Python! Money leaves the building!
    issue_refund(req.order_id, req.amount_cents)
```

That exact failure happens repeatedly in production: the non-empty string `"false"` evaluates to `True` in Python, and `dataclass` simply assigns fields without checking types. Even if you hand-write `isinstance` checks everywhere, a second pain point quickly takes over: **you end up maintaining dictionary parsing logic in Python alongside hand-written JSON Schemas in your prompts or tool definitions**. Three weeks later someone renames a field in one place, and the two silently diverge.

**Pydantic v2** (powered by Rust's `pydantic-core`) solves all three concerns in one place: boundary parsing, runtime invariant enforcement, and a single source of truth for JSON Schema.

## Architecture & Mechanism: "Parse, Don't Validate" at the Boundary

Solid agent systems follow the principle **Parse, Don't Validate**: stop untrusted data at the outer boundary and convert it into immutable, strongly typed domain objects. Once data crosses that wall, internal business logic never needs defensive `if data.get("x") is not None:` clutter.

```mermaid
flowchart LR
    Input["Untrusted Input (LLM Output / HTTP Body / Config)"] --> Strict["Layer 1: strict_json / model_validate_json"]
    Strict --> Boundary["Layer 2: Pydantic v2 Boundary Model (extra='forbid', strict=True, frozen=True)"]
    Boundary -->|"ValidationError (Pointer + Stable Code)"| Repair["Redacted Error Summary -> Reject / Bounded Retry"]
    Boundary -->|"Immutable Domain Object"| Core["Internal Core Logic (Zero Defensive dict.get Noise)"]
    Boundary -. "model_json_schema()" .-> LLM["LLM Structured Outputs / Tool Schema"]
```

### Three Pydantic v2 Mechanics That Matter Most for Agents

1. **Lax vs. Strict mode**:
   - Lax mode coerces `"42"` to `42`, `"true"` to `True`, and `3.0` to `3`. Convenient for environment variables or web forms, dangerous at LLM tool boundaries—coercion masks prompt drift when a model starts emitting floats or strings where integers belong.
   - Production default: set `ConfigDict(strict=True)` on boundary models (or use `StrictBool`, `StrictInt`, `StrictStr` on high-risk fields like IDs, amounts, and approval flags).
2. **Discriminated Unions**:
   - Each agent turn chooses one action from a closed set: search notes, send an email, or emit a final answer. A plain union `SearchAction | SendEmailAction | FinalAnswerAction` forces Pydantic to try every branch on failure, producing slow checks and noisy multi-branch error dumps.
   - Wrapping it with `Annotated[SearchAction | SendEmailAction | FinalAnswerAction, Field(discriminator="kind")]` lets `pydantic-core` jump directly to the matching branch in $O(1)$ time, reporting pinpoint field errors and generating cleaner JSON Schema.
3. **`model_validate_json` vs. `json.loads` + `model_validate`**:
   - `model_validate_json(raw_str)` parses JSON text directly inside Rust's `jiter` engine into validated objects—skipping intermediate Python dicts (often 2–5x faster) while strictly distinguishing `"123"` from `123` and gracefully parsing JSON string formats like ISO dates and UUIDs.
   - **Security caveat**: `pydantic-core`'s JSON parser defaults to last-key-wins on duplicate keys and does not enforce custom byte/depth/total-value budgets. For untrusted external webhooks or adversarial tool-call arguments, run Layer 1 (`strict_json.loads_strict`) first, then pass the clean dict into `Model.model_validate(data, strict=True)` for true defense in depth.

## Engineering Practice: Before vs. After

### Before: Fragile Hand-Written Dict Checks + Drifting Schema

```python
# Before: manual checks + separate hand-written schema + silent unknown keys + bool/int confusion
def parse_agent_action_naive(raw: dict) -> dict:
    kind = raw.get("kind")
    if kind == "search":
        q = raw.get("query")
        if not q:
            raise ValueError("missing query")
        # Misses bool passed as top_k, silently drops misspelled optional keys
        return {"kind": "search", "query": q, "top_k": raw.get("top_k", 5)}
    raise ValueError(f"unknown action: {raw}")  # Hazard: leaks raw untrusted payload into logs!
```

### After: Strict Pydantic v2 Discriminated Union + Cross-Field Invariants + Schema Export

```python
from __future__ import annotations

import json
from typing import Annotated, Literal
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    TypeAdapter,
    ValidationError,
    field_validator,
    model_validator,
)


class StrictModel(BaseModel):
    """Shared boundary base class: forbid unknown keys, enforce strict types, stay immutable."""

    model_config = ConfigDict(
        extra="forbid",
        strict=True,
        frozen=True,
        str_strip_whitespace=True,
    )


class SearchToolAction(StrictModel):
    kind: Literal["search_notes"]
    query: str = Field(min_length=1, max_length=200, description="Keyword or question to search")
    top_k: int = Field(default=5, ge=1, le=20, description="Maximum number of chunks to return")


class SendEmailAction(StrictModel):
    kind: Literal["send_email"]
    recipient: str = Field(pattern=r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$")
    subject: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=4_000)
    requires_approval: bool

    @field_validator("recipient")
    @classmethod
    def restrict_corporate_domain(cls, value: str) -> str:
        # Domain allowlist prevents prompt injection from exfiltrating data externally
        if not value.lower().endswith("@example.com"):
            raise ValueError("recipient domain is outside allowlist")
        return value.lower()

    @model_validator(mode="after")
    def enforce_write_approval(self) -> SendEmailAction:
        # Cross-field safety invariant: side-effecting writes require explicit approval
        if not self.requires_approval:
            raise ValueError("send_email must have requires_approval=True")
        return self


class FinalAnswerAction(StrictModel):
    kind: Literal["final_answer"]
    answer: str = Field(min_length=1, max_length=8_000)
    citations: tuple[str, ...] = Field(default=(), max_length=20)


AgentAction = Annotated[
    SearchToolAction | SendEmailAction | FinalAnswerAction,
    Field(discriminator="kind"),
]

ACTION_ADAPTER = TypeAdapter(AgentAction)


def parse_agent_action(raw_payload: dict) -> AgentAction:
    """Converge a Layer-1-parsed dict into an immutable typed agent action."""
    return ACTION_ADAPTER.validate_python(raw_payload)


def format_safe_validation_errors(exc: ValidationError) -> list[dict[str, str]]:
    """Redact validation errors to path + type only; never expose raw input values."""
    safe_errors: list[dict[str, str]] = []
    for err in exc.errors(include_url=False, include_input=False):
        pointer = "/" + "/".join(str(part) for part in err["loc"]) if err["loc"] else ""
        safe_errors.append({
            "pointer": pointer,
            "type": err["type"],
            "msg": err["msg"],
        })
    return safe_errors


if __name__ == "__main__":
    # 1. Single-source JSON Schema exported for LLM Structured Outputs / Tool Calling
    schema = ACTION_ADAPTER.json_schema()
    print("Schema top-level keys:", list(schema.keys()))

    # 2. Valid payload
    ok = parse_agent_action({"kind": "search_notes", "query": "  RAG rerank  ", "top_k": 8})
    print("Parsed:", ok)

    # 3. Catching boundary violations without leaking raw inputs
    bad_payload = {
        "kind": "send_email",
        "recipient": "ops@example.com",
        "subject": "Status",
        "body": "Done",
        "requires_approval": False,
    }
    try:
        parse_agent_action(bad_payload)
    except ValidationError as err:
        print("Redacted errors:", json.dumps(format_safe_validation_errors(err)))
```

Pay close attention to `exc.errors(include_url=False, include_input=False)`. By default, Pydantic attaches the offending raw `input` value to every error entry—meaning a malformed auth header or sensitive message body goes straight into your logs. Passing `include_input=False` closes that leak at the framework level.

### Structured Outputs Schema Compatibility Pitfalls

When engineers pass `MyModel.model_json_schema()` straight into a provider's strict Structured Outputs endpoint (such as OpenAI's `response_format` strict mode), HTTP 400 errors usually trace back to three schema quirks:

1. **Missing `additionalProperties: false`**: Pydantic emits `"additionalProperties": false` only when `extra="forbid"` is configured.
2. **Optional fields with defaults**: Several constrained-decoding engines require *all* properties to appear in `required`, representing optionality via `type: ["string", "null"]` rather than omitted keys.
3. **Unsupported regex or deep recursive `$ref`s**: Constrained decoders typically support a finite-automaton regex subset—no backreferences or lookarounds—and cap recursive schema expansion.

**Local environment setup & verification:**

**Bash (macOS / Linux):**

```bash
python3 -m venv .venv && source .venv/bin/activate
python3 -m pip install "pydantic>=2.9,<3"
python3 -c "import pydantic; print(pydantic.__version__)"
```

**PowerShell (Windows):**

```powershell
python -m venv .venv; .\.venv\Scripts\Activate.ps1
python -m pip install "pydantic>=2.9,<3"
python -c "import pydantic; print(pydantic.__version__)"
```

> [!info] Volatile Ecosystem Boundary
> Behavior in this lesson is verified against Pydantic v2 (`>=2.9`) as of 2026-12-04. Provider-specific JSON Schema subsets for Structured Outputs evolve quickly; always verify current limits against official provider documentation and run contract probes as covered in [[llm-api-integration/00-index|LLM API Integration]].

## Engineering Tradeoffs and Common Pitfalls

| Dimension | `dataclass` (stdlib) | `TypedDict` | Pydantic v2 `BaseModel` |
| --- | --- | --- | --- |
| Runtime validation | None (assignment only) | None (static hints only) | Full Rust validation engine |
| JSON Schema export | Requires third-party library | Requires `TypeAdapter` wrapper | Built-in `.model_json_schema()` |
| Construction overhead | Negligible | Zero (plain `dict`) | Low (microseconds), still avoid millions/sec inside tight loops |
| Best placement | Trusted internal module calls | Lightweight internal dict hints | **Every external, LLM, config, and RPC boundary** |

**Three common pitfalls in production:**

1. **Doing network I/O or database queries inside `@model_validator`**: Validators must remain **pure, deterministic, and side-effect-free**. Putting database queries or remote ACL lookups inside Pydantic validators introduces unpredictable timeouts during deserialization and destroys unit-test isolation. Run external policy checks in the service layer *after* parsing succeeds.
2. **Misunderstanding `strict=True` with `str_strip_whitespace=True`**: In Pydantic v2, whitespace stripping still runs on strings after confirming the value is already a `str`, while `" 42 "` passed to an `int` field is cleanly rejected instead of stripped and coerced—exactly what a tight boundary should do.
3. **Feeding raw `str(ValidationError)` back into an LLM**: Full stringified errors include documentation URLs, internal class names, and raw user input—wasting tokens and risking secret reflection or prompt-injection amplification. Always send a compact redacted JSON list (`pointer`, `type`, `msg`) and cap self-repair loops to 1–2 retries.

## Self-Check

1. **Why is `ConfigDict(extra="forbid", strict=True, frozen=True)` the baseline triad for agent boundary models? What exact failure mode opens up if you drop each one?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- Without `extra="forbid"`: Misspelled optional arguments (e.g., `max_result` instead of `max_results`) or injected extra fields are silently discarded, causing hidden drift; exported JSON Schemas also omit `additionalProperties: false`, breaking strict Structured Outputs endpoints.
- Without `strict=True`: Default lax coercion turns `"false"` into `False`, `1.0` into `1`, or `True` into `1`, masking prompt/model format regressions until subtle billing or authorization bugs occur.
- Without `frozen=True`: Downstream code can mutate a validated object (such as flipping `requires_approval` to `False`), breaking the guarantee that every validated instance satisfies all model invariants.

</details>

2. **When should you use `Annotated[A | B | C, Field(discriminator="kind")]` instead of a plain union `A | B | C`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Whenever a boundary payload represents one mutually exclusive action, tool call, or event variant (agent next action, MCP frame, workflow step result), prefer a discriminated union keyed on a `Literal` field. Plain unions attempt every member sequentially—scaling poorly and dumping misleading errors from unrelated branches when validation fails—whereas a discriminated union routes directly to the matching branch in $O(1)$ and yields pinpoint field errors.

</details>

3. **If `Model.model_validate_json()` parses JSON directly in Rust, why do high-security agent boundaries still run Layer 1 (`strict_json.loads_strict()`) first?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Pydantic v2's default JSON parser optimizes for throughput and broad compatibility: it resolves duplicate keys via last-key-wins, does not reject UTF-8 BOMs, and does not enforce fine-grained byte, nesting-depth, container-size, and total-value budgets out of the box. Running `strict_json.loads_strict()` first blocks parser-differential duplicate keys, non-finite numbers, and parsing-DoS bombs before Pydantic enforces strict Python typing and domain invariants.

</details>

## References

- [Pydantic v2 Official Documentation — Strict Mode](https://docs.pydantic.dev/latest/concepts/strict_mode/) — Exact coercion and strictness rules across Python and JSON inputs.
- [Pydantic v2 Official Documentation — Unions & Discriminators](https://docs.pydantic.dev/latest/concepts/unions/) — Tagged union mechanics and schema export.
- [Pydantic v2 Official Documentation — JSON Schema](https://docs.pydantic.dev/latest/concepts/json_schema/) — `model_json_schema()` and `TypeAdapter.json_schema()` customization.
- [Parse, don't validate (Alexis King, 2019)](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/) — The foundational design philosophy behind type-driven boundary parsing.
