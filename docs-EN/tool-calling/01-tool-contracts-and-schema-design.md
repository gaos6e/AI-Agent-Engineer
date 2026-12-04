---
title: "Tool Contracts, ACI Ergonomics, and Schema Design"
tags:
  - AI-Agent-Engineer
  - tool-calling
  - aci
  - json-schema
aliases:
  - Function Schema Design
  - Tool Contract
  - ACI Tool Design
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - Anthropic Building Effective Agents (Agent-Computer Interface / ACI)
  - OpenAI Function Calling & Strict Structured Schemas documentation
  - Anthropic Tool Use & Strict Tool Schema documentation
  - Google Gemini Function Calling documentation
  - JSON Schema 2020-12 Core
lang: en
translation_key: Tool Calling/01-工具契约与Schema设计.md
translation_source_hash: fd727c6cfbd56215413744a782021c33cd163bc72045f61addb1976761ed5d73
translation_route: zh-CN/Tool-Calling/01-工具契约与Schema设计
translation_default_route: zh-CN/Tool-Calling/01-工具契约与Schema设计
---

# Tool Contracts, ACI Ergonomics, and Schema Design

> [!abstract] Core Mental Model
> - **Design tools as a UI for the model—the Agent-Computer Interface (ACI)**: human REST APIs favor broad reuse and flexible flags; model-facing ACI tools favor **narrow intent, zero ambiguity, poka-yoke parameters, and self-correcting error messages**. Investing in ACI ergonomics routinely beats ten rounds of system-prompt tuning.
> - **Tool definition ≠ handler**: schemas and descriptions are merely a capability brochure for the model. Real code runs only inside explicitly allowlisted host handlers, and `strict: true` constrains JSON shape without proving authorization, ownership, or business validity.
> - **A complete tool contract has six parts, not just a name and schema**: name, behavioral description, strict input schema, per-tool dual-projection output contract, execution policy (risk/timeout/idempotency/approval), and semantic version.

## Problem & Intuition: Why "Clean Human APIs" Fail in an Agent's Hands

Imagine exposing a typical backend microservice endpoint directly as an LLM tool:

```json
{
  "name": "manage_order",
  "description": "Manage customer orders.",
  "parameters": {
    "type": "object",
    "properties": {
      "action": {"type": "string"},
      "user_id": {"type": "string"},
      "order_id": {"type": "string"},
      "relative_path": {"type": "string"},
      "payload_json": {"type": "string"},
      "dry_run": {"type": "boolean"},
      "force": {"type": "boolean"}
    }
  }
}
```

What feels "flexible" to a backend engineer is a minefield for an LLM:
1. **Reads and irreversible writes share one endpoint**: one wrong `action` or `force: true` turns a lookup into a destructive write, making static approval and risk policies brittle.
2. **Double-encoded JSON inside strings**: stuffing `payload_json` into a string bypasses provider constrained decoding and invites escaping bugs.
3. **Implicit state and relative paths**: models frequently lose track of working directories or pagination offsets, passing bad relative paths or pulling 10 MB payloads that blow up the context window.
4. **Model-supplied authority fields**: putting `user_id` in the schema invites guesses or prompt-injected cross-tenant access.

Distilling lessons from SWE-agent and production agents, Anthropic popularized the **Agent-Computer Interface (ACI)**: just as humans require thoughtful Human-Computer Interfaces (HCI), agents need interfaces engineered specifically for how LLMs read, reason, and emit tokens.

## Architecture & Mechanism: Five ACI Principles and the Six-Part Contract

```mermaid
flowchart TD
    NEED["Business Capability"] --> ACI["ACI Tool Ergonomics"]
    ACI --> P1["1. Split Narrow Intents (Read / Draft / Commit)"]
    ACI --> P2["2. Poka-Yoke Schemas (Enums / Strong Types / Absolute Paths)"]
    ACI --> P3["3. Hide Trusted Context (Host-Inject tenant / user / tokens)"]
    ACI --> P4["4. Forgiving Self-Correcting Errors (recovery code + fix hint)"]
    ACI --> P5["5. Bounded Outputs & Cursors (truncated flag + next_cursor)"]
    P1 --> CONTRACT["Six-Part Contract (Name / Desc / Strict Input / Dual Output / Policy / Version)"]
    P2 --> CONTRACT
    P3 --> CONTRACT
    P4 --> CONTRACT
    P5 --> CONTRACT
```

### 1. Five Battle-Tested ACI Principles

| ACI Principle | Human-Oriented API (Anti-pattern) | Model-Oriented ACI Tool (Best Practice) | Why Error Rates Drop Immediately |
| --- | --- | --- | --- |
| **Separate read, draft, and commit** | `manage_order(action="refund", dry_run=false)` | Split into `get_order`, `create_refund_draft`, `submit_refund` | Risk tiers, idempotency, and approvals attach cleanly by tool name |
| **Poka-yoke (mistake-proof) parameters** | `set_light(on: bool, off: bool)`, relative `../a.py`, `amount: "ten dollars"` | `state: Literal["on", "off"]`, require absolute `abs_path`, `amount_minor: int` + `currency: Literal["USD", "CNY"]` | Makes illegal states unrepresentable at the grammar level |
| **Eliminate redundant & authority args** | Ask model to pass `tenant_id`, `user_id`, `auth_scope` | Inject session identity and workspace context from the host | Saves tokens and closes cross-tenant guessing or injection |
| **Actionable, forgiving errors** | `Error 400: Bad Request` | `{"code": "INVALID_DATE_RANGE", "safe_message": "end_date must be after start_date (YYYY-MM-DD)", "recovery": "fix_arguments"}` | Turns dead-end failures into 90%+ single-turn self-correction |
| **Bounded outputs with pagination cues** | `list_logs()` dumps 50,000 raw lines | Return summary + `limit<=20` + `truncated: true` + `next_cursor`, paired with targeted search | Protects context budgets and prompt-cache efficiency |

> [!tip] Run the "Intern Test" on Every Tool Spec
> Hand only the `name`, `description`, and `parameters` JSON to a newly hired engineer who has never seen your codebase. Can they tell—without asking a single follow-up question—**when to call it, when never to call it, and the exact unit/format/source of every field**? Every question they ask belongs either inside the contract or eliminated in host code.

### 2. Four Tool Categories and Execution Boundaries

| Category | Input Shape | Who Executes | Typical Use |
| --- | --- | --- | --- |
| **Function tool** | JSON Schema object | Your trusted application host | Internal DBs, order/ticket APIs, controlled writes |
| **Custom / free-form tool** | Raw text or CFG-constrained text | App sandbox or platform runtime | SQL, code patches (unified diffs) awkward to JSON-escape |
| **Built-in / server tool** | Provider-defined | Provider infrastructure | Hosted web search, file search, managed code sandboxes |
| **MCP tool** | Declared by MCP server | Local process or remote MCP server | Cross-client capability reuse (see [[mcp/00-index\|MCP 2026]]) |

Always ask three questions first: **Where does the code execute? Who holds credentials? Who enforces authorization?**

### 3. Strict Tool Schema Dialects Across Providers (Dec 2026 Baseline)

Providers support strict subsets of JSON Schema 2020-12 inside constrained decoders:

- **OpenAI Responses**: omitting `strict` triggers best-effort server normalization with silent fallback to `strict: false` (unlike legacy Chat Completions' default non-strict). Always pass **`strict: true` explicitly**, set `additionalProperties: false` on every object, and include every key in `required` (modeling optional values via `["string", "null"]`).
- **Anthropic Messages**: uses `input_schema` with explicit `strict: true` support; note that SDK helpers may rewrite schemas, so log both caller and transmitted schemas.
- **Google Gemini Interactions v1**: uses `{"type": "function", "name": ..., "parameters": ...}` without OpenAI's top-level `strict` flag, with its own schema-subset constraints.

**Iron rule**: even with provider `strict: true`, **host code must independently run strict JSON parsing, local schema validation, domain checks, and authorization**.

## Concrete Engineering Practice: Strict ACI Tool Spec & Dual-Projection Output

This Python 3.12+ pattern defines a poka-yoke Pydantic input contract and exports an OpenAI/Anthropic strict-compatible tool definition:

```python
from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class CreateRefundDraftInput(BaseModel):
    """Create a refund draft for an authorized order without submitting a real payout.

    When to use: after the user requests a refund and order ownership is confirmed.
    When NOT to use: call get_order for read-only lookups; call approval-gated submit_refund to execute payouts.
    Note: tenant_id and user_id are injected from the trusted host session and are never tool arguments.
    """

    model_config = ConfigDict(extra="forbid")  # Compiles to additionalProperties: false

    order_ref: str = Field(
        min_length=1,
        max_length=64,
        description="User-visible order reference (e.g., ORD-2026-0042) obtained from a prior lookup or trusted UI state.",
    )
    reason: Literal["duplicate", "damaged", "other"] = Field(
        description="Restricted refund reason enum; do not submit free-form prose.",
    )
    note: str | None = Field(
        default=None,
        max_length=200,
        description="Optional short note (max 200 chars); pass explicit null if omitted.",
    )


def export_strict_tool_definition(model_cls: type[BaseModel], *, name: str) -> dict[str, object]:
    """Export a Pydantic model as an explicit strict=True tool contract."""
    schema = model_cls.model_json_schema()
    schema["additionalProperties"] = False
    # OpenAI strict mode requires every property to appear in required (nullable fields use null union)
    schema["required"] = list(schema.get("properties", {}).keys())
    return {
        "type": "function",
        "name": name,
        "description": (model_cls.__doc__ or "").strip(),
        "parameters": schema,
        "strict": True,
    }
```

### Per-Tool Output Contracts (Model Projection vs. Protected Audit)

Never return unstructured prose strings as your tool contract. This course uses **dual projections**—`model_result` delivers minimal data plus stable machine recovery codes, while principal IDs, provider call IDs, contract revisions, downstream receipts, and SHA-256 bindings stay isolated in `protected_audit` (see [[tool-calling/05-results-errors-and-untrusted-data|Results, Errors, and Untrusted Data]]):

```json
{
  "schema_version": "tool-model-result-v2",
  "status": "failed",
  "data": null,
  "error": {
    "code": "APPROVAL_REQUIRED",
    "category": "approval",
    "safe_message": "This action requires approval bound to the current parameters.",
    "recovery": "request_approval",
    "retry_after_ms": null
  },
  "execution": {
    "outcome": "not_started",
    "delivery": "fresh",
    "complete": true,
    "truncated": false
  },
  "provenance": {
    "source_label": "offline-dispatcher",
    "producer_revision": "offline-dispatcher-v2",
    "resource_revision": null,
    "observed_at": "2026-12-04T00:00:00Z",
    "trust": "trusted_control"
  }
}
```

## Engineering Tradeoffs & Common Pitfalls

| Design Axis | Coarse "Swiss-Army" Tool (Few Tools, Many Flags) | Narrow ACI Tools (Split by Intent) | Dynamic Tool Search / Domain Routing |
| --- | --- | --- | --- |
| **Context cost** | Looks compact, yet complex flags and docs still bloat tokens | Crisp and high accuracy for 5–15 active tools | Essential once catalogs exceed 30–50 tools |
| **Error rate & safety** | Mixes reads and writes; hard to gate approvals cleanly | Clean read/draft/commit split simplifies allowlists & audit | Remember: tool search optimizes *discovery*, never authorization |
| **Versioning** | Editing one flag risks breaking every calling prompt | Independent semantic versions per tool (major bump on unit/meaning shifts) | Pin catalog revision inside evals and traces |

**Common Pitfalls**:
- **Using prose to patch missing schema constraints**: writing "reason must be duplicate, damaged, or other" in a docstring is vastly weaker than declaring `Literal["duplicate", "damaged", "other"]`.
- **Mistaking `strict: true` for domain correctness**: strict decoding guarantees valid syntax, not that `order_ref` exists, belongs to the caller, or is approved for payout.
- **Forcing large code edits through JSON-escaped strings**: manual quote/newline escaping causes syntax failures in coding agents—prefer targeted edit primitives (`search_replace`, line ranges) or free-form/custom tools.

## Self-Check Exercises

1. **What distinguishes a tool definition from a handler, and why must a model never resolve handlers via dynamic `import` or file paths?**
   <details><summary>Show Reference Answer & Explanation</summary>
   A tool definition is an untrusted-facing brochure (name, description, schema), whereas a handler is trusted host code executing real side effects. Mapping names strictly through an explicit static registry allowlist prevents a prompt injection from turning a tool-name field into arbitrary code execution (RCE).
   </details>

2. **Under ACI principles, why does refactoring `manage_order(action, dry_run, user_id, payload_json)` into `get_order`, `create_refund_draft`, and `submit_refund` (without `user_id`) sharply improve reliability and safety?**
   <details><summary>Show Reference Answer & Explanation</summary>
   First, separating reads, drafts, and commits lets host code bind distinct permissions, idempotency, and approvals cleanly by tool name while eliminating accidental writes. Second, removing string-encoded `payload_json` restores strict schema decoding and local validation. Third, removing `user_id` from the schema and injecting it from the trusted session closes cross-tenant guessing and prompt-injection escalation at the root.
   </details>

3. **What attacks or mistakes does `additionalProperties: false` block, and what can it never block?**
   <details><summary>Show Reference Answer & Explanation</summary>
   It blocks hallucinated fields and prompt-injected extra control keys such as `is_admin: true` or `bypass_approval: true`. It can never block invalid domain semantics inside legal fields—such as another tenant's valid-looking `order_ref`, an already-refunded order, a missing approval, or a duplicate retry.
   </details>

4. **Why must host servers still run independent JSON parsing, schema validation, and business checks even when OpenAI Responses `strict: true` is set?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Responses falls back to non-strict if a schema subset is incompatible or `strict` is omitted, and other providers or local gateways do not share identical strict semantics. Moreover, wire framing can still surface duplicate keys, `NaN`, or truncated JSON, and defense in depth forbids trusting any external model output at the host boundary.
   </details>

## Next Step

Continue to [[tool-calling/02-call-proposals-validation-and-authorization|Call Proposals, Validation, and Authorization]] to assemble the complete host security pipeline and parameter-bound approvals.

## Verified References

- [Anthropic: Building Effective Agents (ACI Tool Design)](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI API: Function calling — Defining functions](https://developers.openai.com/api/docs/guides/function-calling#defining-functions)
- [Anthropic: Tool use overview & Strict schemas](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works)
- [JSON Schema 2020-12 Core](https://json-schema.org/draft/2020-12/json-schema-core)
