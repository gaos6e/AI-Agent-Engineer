---
title: "Constrained Structured Decoding: FSMs, xgrammar/Outlines, and 100% Valid JSON and Tool Schemas"
tags:
  - ai-agent-engineer
  - constrained-decoding
  - xgrammar
  - outlines
  - fsm
  - structured-outputs
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 推理引擎与私有部署/05-受约束结构化解码.md
translation_source_hash: 1f3eade25b0e2b699d2ef36deb37d4d6bb8f5f16d43c2c60c85b5ffdb2b58559
translation_route: zh-CN/推理引擎与私有部署/05-受约束结构化解码
translation_default_route: zh-CN/推理引擎与私有部署/05-受约束结构化解码
---

# Constrained Structured Decoding: FSMs, xgrammar/Outlines, and 100% Valid JSON and Tool Schemas

> [!abstract] Core Mental Model
> - **Constrained decoding sets the logits of every grammatically illegal token to $-\infty$ before sampling**: Given raw logits over a 128k–152k vocabulary, a Finite State Machine (FSM) or Pushdown Automaton (PDA) computes a validity bitmask for the current parse state—mathematically guaranteeing 100% valid JSON, regex, or tool schemas.
> - **Modern engines (xgrammar / Outlines / llguidance) cut masking overhead below 40 microseconds/step**: Splitting vocabulary tokens into precompiled context-independent bitmasks plus tiny dynamic stack checks—overlapped asynchronously on CPU alongside GPU forward passes—virtually eliminates latency cost, and **Jump-Forward decoding** can actually make structured generation *faster* than free text.
> - **100% syntactically valid != 100% semantically right**: Constrained decoding guarantees `amount` is an integer and keys match spelling, yet cannot prevent hallucinated numbers or degraded reasoning if you force JSON from token one (*Let Me Speak Freely?*).
> - **Production rule of thumb**: Separate free reasoning (`<think>` or a leading `"reasoning"` field) from constrained structured output, and keep Pydantic business invariant checks at the application boundary.

## The Problem and Intuition: Why Begging for Valid JSON in Prompts Fails 1–5% of the Time

Even ALL-CAPS system instructions ("OUTPUT ONLY RAW VALID JSON, NO MARKDOWN FENCES") break `json.loads()` once volume crosses 100k daily calls—wrapping output in Markdown JSON code fences, leaving unescaped inner quotes, inventing an unlisted enum value, or misspelling `order_id` as `orderId`. Over a 10-step agent loop, a 97% single-step parse rate compounds down to $0.97^{10} = 73.7\%$ end-to-end reliability!

**Constrained (guided) decoding** eliminates syntax failures directly inside the sampler.

## Architecture and Mechanics: FSM/PDA Compilation, Bitmasks, and Jump-Forward

```mermaid
flowchart LR
    Schema["JSON Schema / Regex / EBNF Grammar"] --> Comp["Grammar Compiler (xgrammar / Outlines / llguidance)"]
    Comp --> Auto["Compiled Automaton + Precomputed Vocab Bitmask Index (Cached)"]

    subgraph StepLoop["Per-Step Decode Loop (CPU Masking Overlapped with GPU Forward)"]
        GPU["GPU Forward Pass Emits Raw Logits (|V| ~ 128k)"] --> MaskAdd["Apply Bitmask: Illegal Tokens -> -inf"]
        Auto -- "Emit 16KB State Bitmask (<40us)" --> MaskAdd
        MaskAdd --> Sample["Softmax & Sample 100% Valid Token t"]
        Sample --> Advance["Advance State -> Jump-Forward Deterministic Boilerplate!"]
        Advance --> Auto
    end
```

### Three Systems Secrets Behind Near-Zero Overhead

1. **FSM (regular grammars) vs. PDA (context-free grammars)**: Flat schemas with fixed depth compile into $O(1)$ lookup DFAs; recursive nested JSON, SQL, or code grammars require stack-backed Pushdown Automata (PDAs).
2. **How xgrammar achieves sub-millisecond masking**: Over **99%** of vocabulary tokens are *context-independent* for a given grammar state (their validity does not depend on stack depth). xgrammar precompiles compact bitmasks for that 99% once, dynamically evaluates only the ~1% boundary tokens (`}`, `]`, `"`), and overlaps CPU mask construction completely with GPU kernel execution.
3. **Jump-Forward / Fast-Forward Decoding**: Boilerplate JSON keys like `{"order_id": "` have only **one** valid continuation in the state machine. Instead of running six memory-bound GPU decode steps to guess punctuation, Jump-Forward injects deterministic spans immediately and advances in one batched prefill—often beating unconstrained text speed!

### The "Let Me Speak Freely" Reasoning Trap

Tam et al. (2024) showed that forcing strict JSON from token 1 on complex reasoning tasks can slash accuracy by 10–25% because the model loses scratchpad tokens to think before committing to a verdict.

**Two proven fixes:**
1. **Think first, constrain second**: On reasoning models, leave `<think>...</think>` unconstrained and activate the JSON bitmask immediately after `</think>`. On non-reasoning models, place `"reasoning"` as the **first field** in your schema before final `"decision"` or `"action"` keys.
2. **Keep semantic validation in code**: Grammar masking checks syntax only—always run Pydantic `@model_validator` and server-side policy checks afterward.

## Concrete Code: Minimal FSM Logit-Mask Kernel + Production `response_format` Call

### Example A: Zero-Dependency FSM Bitmask & Jump-Forward Simulator (Python 3.12+)

```python
from __future__ import annotations

import math
import re


VOCAB = [
    '{"action":"',      # id=0
    'approve',          # id=1
    'reject',           # id=2
    'escalate',         # id=3
    '","confidence":',  # id=4
    '0.95',             # id=5
    '0.50',             # id=6
    '}',                # id=7
    "`" * 3 + "json\n", # id=8  <- Classic illegal markdown fence habit
    'Sure, here is ',   # id=9  <- Classic illegal conversational preamble
]

TARGET_REGEX = re.compile(r'^\{"action":"(approve|reject|escalate)","confidence":(0\.95|0\.50)\}$')


def is_valid_prefix(candidate: str) -> bool:
    """Simplified prefix check (production engines use precompiled O(1) DFA/PDA tables)."""
    valid_targets = [
        f'{{"action":"{act}","confidence":{conf}}}'
        for act in ("approve", "reject", "escalate")
        for conf in ("0.95", "0.50")
    ]
    return any(t.startswith(candidate) for t in valid_targets)


def constrained_step(prefix: str, raw_logits: list[float]) -> tuple[int, str, bool]:
    """Mask every token violating the grammar prefix to -inf and detect Jump-Forward spans."""
    allowed_ids = [tid for tid, tok in enumerate(VOCAB) if is_valid_prefix(prefix + tok)]
    if not allowed_ids:
        raise RuntimeError(f"Grammar deadlock on prefix {prefix!r}")

    jump_forward_eligible = len(allowed_ids) == 1
    masked_logits = [
        raw_logits[tid] if tid in allowed_ids else -math.inf
        for tid in range(len(VOCAB))
    ]
    best_id = max(range(len(VOCAB)), key=lambda tid: masked_logits[tid])
    return best_id, prefix + VOCAB[best_id], jump_forward_eligible


if __name__ == "__main__":
    # Simulate a chatty model whose raw logits strongly want to emit a Markdown fence (9.8) first
    scripted_raw_logits = [
        [1.2, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 9.8, 8.5],
        [0.1, 4.2, 1.5, 3.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
        [0.1, 0.1, 0.1, 0.1, 2.0, 0.1, 0.1, 0.1, 5.0, 0.1],
        [0.1, 0.1, 0.1, 0.1, 0.1, 3.9, 1.2, 0.1, 0.1, 0.1],
        [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 1.5, 4.0, 0.1],
    ]

    text = ""
    for step, logits in enumerate(scripted_raw_logits, start=1):
        tid, text, can_jump = constrained_step(text, logits)
        print(f"Step {step}: picked={VOCAB[tid]!r:18s} | jump_forward={can_jump} | current={text}")

    assert TARGET_REGEX.fullmatch(text), "Output violated target grammar!"
    print("Final 100% syntactically valid JSON:", text)
```

### Example B: Calling vLLM / SGLang with Strict `json_schema` (Reasoning Field First)

```python
from __future__ import annotations

import os
from typing import Literal
from openai import OpenAI
from pydantic import BaseModel, Field


class TriageDecision(BaseModel):
    # Critical ordering: let the model reason BEFORE committing to the action enum!
    reasoning: str = Field(max_length=300, description="Concise justification grounded in order facts")
    action: Literal["auto_refund", "escalate_human", "reject"]
    order_id: str = Field(pattern=r"^ORD-[0-9]{4,10}$")


def request_constrained_json() -> None:
    client = OpenAI(
        base_url=os.environ.get("LLM_BASE_URL", "http://127.0.0.1:8000/v1"),
        api_key=os.environ.get("LLM_API_KEY", "YOUR_INTERNAL_SERVING_TOKEN"),
    )
    resp = client.chat.completions.create(
        model=os.environ.get("LLM_MODEL", "Qwen/Qwen2.5-32B-Instruct-AWQ"),
        temperature=0.0,
        messages=[
            {"role": "system", "content": "You are a strict ticket triage engine. Respond strictly matching the schema."},
            {"role": "user", "content": "Order ORD-9021 is 8000 cents, exceeding the 5000-cent auto-refund cap."},
        ],
        response_format={
            "type": "json_schema",
            "json_schema": {
                "name": "triage_decision",
                "strict": True,
                "schema": TriageDecision.model_json_schema(),
            },
        },
    )
    parsed = TriageDecision.model_validate_json(resp.choices[0].message.content or "")
    print("Validated decision:", parsed)
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | Free Decoding + Retry Loop | Constrained Decoding (xgrammar / Outlines) |
| --- | --- | --- |
| **Syntax validity** | 95–99.5% (compounds poorly over multi-step loops) | **100% guaranteed** (provided generation finishes before `max_tokens`) |
| **First-seen compile cost** | 0 ms | Few ms–tens of ms once per distinct schema, then cached in RAM |
| **Per-step decode overhead** | Baseline (but retries spike P99 2–3x) | <40 μs overlapped with GPU; Jump-Forward can beat free text |
| **Reasoning impact** | Unconstrained | Hurts hard reasoning if final verdict comes first; fixed via `<think>` or leading `reasoning` field |

### Three Real-World Pitfalls

1. **Per-request dynamic schemas thrashing the grammar cache**: Generating unique schemas per request (e.g., stuffing live retrieved document IDs into a dynamic `enum`) forces millions of FSM compilations, pinning server CPUs at 100% and destroying TTFT. Keep schemas static (10–30 reusable schemas per service) and use fixed index enums (`[1, 2, 3, 4, 5]`) instead!
2. **`max_tokens` truncation still yields broken JSON**: Constrained decoding guarantees valid *prefixes*, not completion before `max_tokens`. Cap free-text fields (`maxLength`), budget generous `max_tokens`, and always check `finish_reason == "stop"`.
3. **Unsupported regex/schema keywords**: Lookaheads `(?=...)`, `uniqueItems`, or deeply recursive schemas can fail or compile slowly on certain backends. Unit-test every production schema against your actual engine version before deploy.

## Self-Check Exercises

### Question 1
A financial compliance agent enables xgrammar JSON decoding with schema `{"is_compliant": bool, "violated_clauses": list[str], "explanation": str}`. Parse failures drop to 0%, yet accuracy plunges 14 points compared to free text! Why, and what is the one-minute fix?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Root cause:** Placing `is_compliant` first forces the model to guess `true`/`false` on token 2 before analyzing any clauses, turning `explanation` into post-hoc rationalization.

**Fix:** Reorder fields so reasoning happens left-to-right before commitment: `explanation` → `violated_clauses` → `is_compliant` (or keep `<think>...</think>` unconstrained on reasoning models before constraining the final JSON block).

</details>

### Question 2
A RAG service handling 2M requests/day injects the 5 retrieved `doc_id`s dynamically into `json_schema` `enum` on every request so citations cannot be hallucinated. Immediately after launch, vLLM CPU hits 100% and TTFT spikes 5x. Diagnose why and fix cleanly.

<details>
<summary>Show Reference Answer & Explanation</summary>

**Diagnosis: Grammar-cache thrashing.** Every request carries a brand-new unique schema, forcing 2M fresh automaton compilations on CPU and blocking the scheduler.

**Fix:** Label the 5 retrieved chunks `[1]`–`[5]` in the prompt and reuse one static schema with `enum: [1, 2, 3, 4, 5]` (compiled once, 100% cache hit), mapping integers back to real `doc_id`s in application code—or constrain by a static regex plus deterministic post-check against the retrieved set.

</details>

### Question 3
Even with constrained JSON decoding turned on, why must application code still check `finish_reason == "stop"` and run Pydantic business validators?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **`finish_reason == "stop"`** catches mid-JSON truncation caused by hitting `max_tokens` (`finish_reason == "length"`), which still fails `json.loads()`.
2. **Pydantic validators** enforce business semantics and authorization (e.g., refund <= paid amount, tenant ownership) that syntactic grammars can never know.

</details>

## References

- [Dong et al. (2024): XGrammar — Flexible and Efficient Structured Generation Engine for LLMs](https://arxiv.org/abs/2411.15100) — Context-independent token precomputation and async CPU-GPU overlap.
- [Willard & Louf (2023): Efficient Guided Generation for Large Language Models (Outlines)](https://arxiv.org/abs/2307.09702) — Foundational FSM-guided decoding paper.
- [Tam et al. (2024): Let Me Speak Freely? Impact of Format Restrictions on LLMs](https://arxiv.org/abs/2408.02442) — Empirical study of format-first reasoning degradation.
- [vLLM Structured Outputs Documentation](https://docs.vllm.ai/en/latest/features/structured_outputs.html) — Production xgrammar and JSON Schema configuration.
