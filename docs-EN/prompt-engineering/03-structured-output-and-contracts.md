---
title: "Structured Output and Contracts"
tags:
  - AI-Agent-Engineer
  - prompt-engineering
  - structured-output
  - json-schema
aliases:
  - Prompt Structured Output
  - Constrained Decoding and Contracts
difficulty: intermediate
estimated_minutes: 55
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 提示词工程/03-结构化输出与契约.md
translation_source_hash: ff114fdd3b780073549973c7a1d00134d67adc3027cb8d8e32e32e8c9ba9e2a1
translation_route: zh-CN/提示词工程/03-结构化输出与契约
translation_default_route: zh-CN/提示词工程/03-结构化输出与契约
---

# Structured Output and Contracts

> [!abstract] Core Mental Model
> - **Four progressive gates stand between raw LLM text and safe downstream execution**: Parseable JSON syntax → JSON Schema shape compliance → cross-field business semantics & verbatim evidence → independent action authorization.
> - **Constrained Decoding (Strict Structured Outputs) far outperforms legacy JSON mode—yet still has hard blind spots**: Token masking guarantees syntax inside a supported schema subset, never blocking safety refusals, `max_tokens` truncation, or semantically fabricated field values.
> - **Eliminate contract drift with a Single Source of Truth**: Derive prompt field docs, provider API schemas, and Python backend validators from one versioned schema/Pydantic asset and assert parity in CI.

## Problem and Intuition: Why `response_format: json_object` Still Broke Parsers Twice a Week

Teams moving from prototypes to production typically stumble through three illusions around structured JSON:
1. **Illusion 1 (Polite prompt instructions)**: Writing *"Return raw JSON only, no prose"* still produces ```` ```json ... ``` ```` fences or trailing *"Hope this helps!"* notes that crash `json.loads()`;
2. **Illusion 2 (Legacy JSON Mode)**: Turning on `json_object` yields valid JSON—yet the model renames `label` to `category` or outputs a list for `evidence`, throwing `KeyError` downstream;
3. **Illusion 3 (Blind faith in Strict Structured Outputs)**: Constrained decoding locks every key and type, so engineers relax—only to find the model inventing non-existent verbatim quotes to fill required strings, or returning half-closed JSON whenever `max_output_tokens` truncates a long response!

Combining **engine-level constrained decoding** with **application-level semantic validation** makes model outputs genuinely safe for software consumption.

## Architecture and Mechanism: Constrained Decoding and the Four-Layer Gate

```mermaid
flowchart LR
    MOD["LLM Vocabulary Logits"] --> FSM["Layers 1–2 (Serving Engine): Constrained Decoding FSM/CFG Mask (Permits only schema-valid tokens)"]
    FSM --> RAW["Raw Response (Check finish_reason != length and refusal is empty)"]
    RAW --> PARSE["Strict App Parser (Reject duplicate keys / NaN / verify schema keyword allowlist)"]
    PARSE --> SEM["Layer 3: Business Semantics (Verbatim evidence in input, date order, totals, conditional requireds)"]
    SEM --> AUTH["Layer 4: Action Authorization & Approvals (Least-privilege ACL / Idempotency / HITL)"]
    AUTH --> ACT["Safe Consumption & External State Change"]
```

### 1. JSON Mode vs. Constrained Decoding vs. Application Validators

| Layer | What It Guarantees | Hard Blind Spots |
| --- | --- | --- |
| **Legacy JSON Mode** | Syntactically parseable JSON object | Does **not** enforce field names, required keys, types, or enums |
| **Constrained Decoding (Structured Outputs)** | Masks invalid tokens via compiled FSM/CFG before sampling inside the provider's supported JSON Schema subset | (1) Providers support different Draft 2020-12 subsets (`pattern`, `minimum`, `allOf` often restricted); (2) Refusals and `length` truncation still happen; (3) **Zero awareness of factual truth or business logic** |
| **Deterministic App Validator** | Enforces cross-field logic, verbatim source checks, duplicate-key/NaN rejection, and policy red lines | Cannot boost raw model reasoning—only detects and routes cleanly to fallback or bounded repair |

### 2. Minimal Draft 2020-12 Contract Schema

Mirroring [[prompt-engineering/examples/response.schema.json|response.schema.json]] (strict comment-free JSON):

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "label": {
      "type": "string",
      "enum": ["billing", "technical", "other"]
    },
    "reason": {
      "type": "string",
      "minLength": 1,
      "maxLength": 160
    },
    "evidence": {
      "anyOf": [
        {"type": "string", "minLength": 1, "maxLength": 120},
        {"type": "null"}
      ]
    }
  },
  "required": ["label", "reason", "evidence"],
  "additionalProperties": false
}
```

Four high-leverage schema design habits:
1. **Model "unknown" explicitly via `anyOf: [string, null]`**: Letting `evidence` be `null` removes pressure on the model to invent text when nothing supports a claim;
2. **Enforce `additionalProperties: false` on every object**: Stops spontaneous extra keys from sneaking into downstream pipelines;
3. **Keep `reason` short with `maxLength`**: Useful for human triage without bloating output bills; placing short `reason` ahead of `label` can slightly help fast non-reasoning models, whereas native reasoning models need no scratchpad fields in JSON;
4. **Adapt gracefully across providers**: Never assume one full Draft 2020-12 schema passes unchanged to OpenAI, Anthropic, and Gemini—compile down to each provider's supported strict subset in your adapter and **enforce every remaining regex, bound, and cross-field rule in Python!**

## Engineering Practice: Fail-Closed Four-Layer Verifier in Python 3.12+

```python
from __future__ import annotations
import json
from dataclasses import dataclass
from typing import Literal

Verdict = Literal["ok", "refused", "truncated", "parse_error", "schema_error", "semantic_error"]


@dataclass(frozen=True, slots=True)
class ContractVerdict:
    status: Verdict
    payload: dict[str, object] | None = None
    reason: str = ""


def _reject_duplicate_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    obj: dict[str, object] = {}
    for k, v in pairs:
        if k in obj:
            raise ValueError(f"duplicate JSON key: {k!r}")
        obj[k] = v
    return obj


def verify_ticket_response(
    raw_text: str,
    *,
    source_ticket: str,
    finish_reason: str = "stop",
    refusal_text: str | None = None,
) -> ContractVerdict:
    # 1. Surface refusals and output truncation explicitly—never treat them as normal success
    if refusal_text:
        return ContractVerdict("refused", reason=f"model refusal: {refusal_text[:80]}")
    if finish_reason == "length":
        return ContractVerdict("truncated", reason="output hit max_output_tokens before completion")

    # 2. Strict JSON parse: reject duplicate keys and non-standard NaN/Infinity
    try:
        data = json.loads(
            raw_text,
            object_pairs_hook=_reject_duplicate_keys,
            parse_constant=lambda c: (_ for _ in ()).throw(ValueError(f"non-standard constant: {c}")),
        )
    except ValueError as exc:
        return ContractVerdict("parse_error", reason=str(exc))

    # 3. Structural check (in production, derive from the same Pydantic/JSON Schema asset)
    expected_keys = {"label", "reason", "evidence"}
    if not isinstance(data, dict) or set(data) != expected_keys:
        return ContractVerdict("schema_error", reason="root object keys mismatch")
    label, reason, evidence = data["label"], data["reason"], data["evidence"]
    if label not in {"billing", "technical", "other"}:
        return ContractVerdict("schema_error", reason=f"invalid label: {label!r}")
    if not isinstance(reason, str) or not (1 <= len(reason.strip()) <= 160):
        return ContractVerdict("schema_error", reason="invalid reason length")
    if evidence is not None and (not isinstance(evidence, str) or not (1 <= len(evidence) <= 120)):
        return ContractVerdict("schema_error", reason="invalid evidence type/length")

    # 4. Cross-field semantic rule: billing / technical must cite a verbatim substring of the ticket!
    if label in {"billing", "technical"}:
        if not evidence or evidence not in source_ticket:
            return ContractVerdict("semantic_error", reason="grounded verbatim evidence required")

    return ContractVerdict("ok", payload=data, reason="verified")
```

### Standard Failure-Handling Playbook

1. **`parse_error` / `schema_error`**: Never regex-patch broken braces in business code; if budget permits, allow **at most 1** repair call feeding back the exact validation error, then re-run all four layers;
2. **`truncated` (`finish_reason="length"`)**: Never patch half-JSON—shrink the task, adjust thinking budget, or raise `max_output_tokens`;
3. **`refused`**: Handle as an explicit business branch (escalate to human), never as an empty pass;
4. **`semantic_error`**: Route to human review rather than trusting an uncalibrated `"confidence": 0.99` field;
5. **Anti-drift guard**: Just like [[prompt-engineering/examples/prompt_lab.py|prompt_lab.py]], assert at boot and in unit tests that the schema file uses only keywords implemented by your validator—failing closed the moment someone adds an unsupported `pattern` or `allOf`.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Operational Fallout | Better Engineering Practice |
| --- | --- | --- |
| "Claim JSON Mode guarantees schema compliance" | Renamed keys, missing fields, and wrong types still crash code | Distinguish JSON Mode vs. Strict Structured Outputs and keep app validation |
| "Maintain separate field lists in prompts, API calls, and backend code" | Three copies drift within months, triggering live parse spikes | Generate API params and checks from one versioned Pydantic/Schema source |
| "Rely on vendor constrained decoding to enforce every regex and numeric bound" | Breaks or silently drops unsupported keywords when switching models | Enforce core shape at decode time and full fine-grained rules in deterministic code |
| "Auto-approve writes whenever JSON `"confidence"` exceeds `0.9`" | Verbalized LLM confidence is severely overconfident even on hallucinations | Gate writes on external deterministic checks, calibrated scores, or human approvals |

## Practice and Self-Check

Hands-on drill: Author a Draft 2020-12 JSON Schema for extracting currency, total amount, and invoice date from raw invoice text. Decide explicitly: string vs. number for currency totals (floating-point safety!), thousands-separator normalization, and `null` vs. failure when currency is omitted—then write the cross-field semantic checks.

1. How do legacy JSON Mode and Constrained Decoding (Strict Structured Outputs) differ under the hood and in what they guarantee?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **JSON Mode** guarantees only arbitrary parseable JSON syntax without constraining key names, required fields, enums, or nested types.
- **Constrained Decoding** compiles your JSON Schema into an FSM/CFG mask that zeroes invalid token probabilities prior to sampling—guaranteeing structural compliance within the provider's supported schema subset. It still cannot guard against `length` truncation, refusals, or false business semantics.
</details>

2. If your schema marks `"required": ["label", "reason", "evidence"]` under Strict Structured Outputs, why must Python code still check "if `label == 'billing'`, then `evidence` is non-null and appears verbatim in `source_ticket`"?
<details>
<summary>Show Reference Answer & Explanation</summary>

- First, conditional schema dependencies (`if/then`) are unsupported in most provider constrained-decoding subsets.
- Second, checking `evidence in source_ticket` is a **runtime cross-input semantic check** against dynamic customer text—static JSON syntax cannot verify whether a quoted string actually appeared in the input.
</details>

3. Why pass a custom `object_pairs_hook` to `json.loads()` rejecting duplicate keys and non-standard `NaN`/`Infinity` constants?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Python's default `json.loads()` silently lets the last duplicate key overwrite earlier ones (`{"label":"billing","label":"other"}`) and accepts non-RFC-8259 `NaN`/`Infinity` tokens. Rejecting both closes subtle parser-differential bugs and catches degenerate repetition loops cleanly.
</details>

4. Why shouldn't an agent auto-execute high-risk writes purely because the model's JSON contains `"confidence": 0.95`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Verbalized LLM confidence scores are notoriously poorly calibrated—models routinely output `0.95` on complete fabrications. Gate high-risk actions on deterministic external checks (source offsets, DB state checks), empirically calibrated signals, or human approval gates.
</details>

## Next Steps and Related Courses

- Dive into FSM/CFG constrained decoding engines (xgrammar / Outlines / vLLM) in [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]].
- Continue to [[prompt-engineering/04-templates-variables-and-version-management|04 Templates, Variables, and Version Management]] to manage prompts, schemas, and SHA-256 digests cleanly as Git assets!

## References

- [OpenAI: Structured Outputs Guide](https://developers.openai.com/api/docs/guides/structured-outputs)
- [Google AI for Developers: Structured Output](https://ai.google.dev/gemini-api/docs/structured-output)
- [Anthropic: Structured Outputs & Tool Schemas](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
- [JSON Schema Draft 2020-12 Validation Specification](https://json-schema.org/draft/2020-12/json-schema-validation)
