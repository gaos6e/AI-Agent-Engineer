---
title: "Tokens, Context Windows, and Budgets"
tags:
  - context-engineering
  - tokens
  - context-window
  - budgeting
aliases:
  - Context Budgets
difficulty: intermediate
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 上下文工程/02-Token、上下文窗口与预算.md
translation_source_hash: 4c13ff72c023cf81f0ca259a2ffc5c5b5300668c27adb5bbceaf39cb3337cda9
translation_route: zh-CN/上下文工程/02-Token、上下文窗口与预算
translation_default_route: zh-CN/上下文工程/02-Token、上下文窗口与预算
---

# Tokens, Context Windows, and Budgets

> [!abstract] Core Mental Model
> - **Never conflate three distinct concepts**: A **token** is the real billing and processing unit; the **advertised context window** is the API's hard ceiling; the **effective context and working budget** is the smaller comfort zone your team enforces to protect accuracy, latency, and unit economics.
> - **Hidden token taxes often exceed document prose**: JSON tool schemas, MCP definitions, chat message framing, multimodal image tiles, and **hidden reasoning/thinking tokens** all consume window or output capacity—counting only retrieved text guarantees production overflows.
> - **Estimate offline, verify online via counting APIs and `usage` telemetry**: Rules of thumb like `chars / 4` can be off by 2x–3x on CJK text, compact JSON, and logs. When required safety policies exceed budget, **fail closed**—never truncate silently.

## 1. Problem & Intuition: Why "40K Characters" Still Triggers Overflows and Broken JSON

A legal-review team deployed a contract agent on a reasoning model advertising a 128K context window. The engineer wrote `est_tokens = len(prompt_text) // 4`, assuming 40,000 characters meant roughly 10,000 tokens—nowhere near 128K. Within 24 hours of launch, three production incidents hit back-to-back:

1. **CJK and JSON tokenization bloat**: On CJK text and dense JSON payloads, 40,000 characters expanded to 35,000–55,000 tokens rather than 10,000. Add 35 verbose MCP tool schemas and the input payload alone crossed 72,000 tokens.
2. **Reasoning tokens starving visible output**: The team configured `max_output_tokens = 8192`, forgetting that reasoning models draw internal thinking tokens from the output budget. After spending 7,900 tokens thinking, only 292 tokens remained for the structured JSON report—truncating the JSON mid-object and crashing downstream parsers.
3. **Effective-context degradation**: Even on calls that stayed below the 128K hard limit, stuffing three 30K contracts together dropped middle-contract exception recall from 96% to 61% and pushed time-to-first-token (TTFT) from 1.4s to 14s.

Every incident traced back to the same mistake: **treating character heuristics as real token counts, and treating the API hard ceiling as a safe engineering budget.**

## 2. Capacity Physics: Partitioning Every Slice of the Window

Visualizing a single inference call shows how little room actually belongs to dynamic retrieval and conversation history once mandatory overhead is accounted for:

```mermaid
flowchart LR
    W["Model Context Window Ceiling"] --> I["Input Capacity"]
    W --> O["Output Reserve"]
    I --> I1["Stable Prefix: System Policy + Tool / MCP Schemas"]
    I --> I2["Structured Task State & Current Turn Input"]
    I --> I3["Dynamic Working Pool: RAG Evidence + History + Tool Results"]
    I --> I4["Safety Headroom (10%-15% Buffer)"]
    O --> O1["Reasoning / Thinking Token Reserve"]
    O --> O2["Visible Answer / Structured JSON Output"]
```

Enforce a provider-agnostic pre-flight capacity invariant before every API call:

$$\text{WindowLimit} \ge T_{\text{prefix}} + T_{\text{state}} + T_{\text{dynamic}} + T_{\text{margin}} + T_{\text{thinking\_reserve}} + T_{\text{visible\_output}}$$

The true budget available to your dynamic context pack is therefore bounded by your team's **working budget** $B_{\text{working}}$—not the model's advertised hard limit:

$$B_{\text{pack}} = B_{\text{working}} - T_{\text{prefix}} - T_{\text{state}} - T_{\text{current\_input}} - T_{\text{margin}}$$

To measure your target model's effective-context knee empirically, see [[modern-llms-and-reasoning/02-reasoning-effective-context-and-structured-output|Reasoning, Effective Context, and Structured Output]].

### Tokenization Traps by Payload Type

Exact token ratios vary across model families (GPT, Claude, Gemini, DeepSeek, Qwen). Use the table below strictly for architectural intuition—never for billing or hard quota checks:

| Payload Type | Rough Density Profile | Why Estimates Go Wrong |
| --- | --- | --- |
| English prose | ~0.25–0.30 tokens / char | Engineers mistakenly extrapolate this ratio to every payload type |
| CJK text (Chinese / Japanese / Korean) | Often 0.6–1.5 tokens / char | Vocabulary coverage varies widely; rare glyphs can split into multiple UTF-8 byte tokens |
| Compact JSON & logs | Higher than prose (quotes, braces, UUIDs) | UUIDs, hex hashes, and Base64 strings barely compress under BPE |
| Source code | Depends on indentation & naming style | Deep spaces and long stack-trace paths consume tokens rapidly |
| Images & PDF pages | Provider-specific resolution tiles or per-page rates | One high-res screenshot easily costs 800–2,000+ tokens and bypasses text counters |
| Tool definitions & message framing | JSON Schema keys + descriptions + role tokens | 30 tools can silently burn 4,000–12,000 input tokens on *every* turn |

## 3. Concrete Code: From Blind Character Slicing to Fail-Closed Budgeting + `usage` Drift Detection

### Before: Fragile Heuristic and Dangerous Silent Truncation

```python
# Anti-pattern: chars/4 heuristic + blind slicing that can sever policies or JSON
def naive_trim_prompt(system_prompt: str, evidence: str, max_tokens: int) -> str:
    full = f"{system_prompt}\n\n{evidence}"
    max_chars = max_tokens * 4  # Can be off by 2x-3x on CJK, code, or JSON
    if len(full) > max_chars:
        # Disaster: silently drops trailing rules, exceptions, or closing braces
        return full[:max_chars]
    return full
```

### After: Slice-Aware Fail-Closed Allocator with Post-Call `usage` Calibration

```python
from __future__ import annotations

from dataclasses import dataclass, field


class BudgetOverflowError(ValueError):
    """Fail closed when mandatory slices (policy, task state) exceed budget."""


@dataclass(frozen=True)
class ContextSlice:
    name: str
    tokens: int
    required: bool


@dataclass(frozen=True)
class BudgetPlan:
    working_input_limit: int
    reserved_output_tokens: int
    reserved_thinking_tokens: int
    safety_margin_ratio: float = 0.12
    calibration_factor: float = 1.0  # Updated from real response usage telemetry

    def effective_input_budget(self) -> int:
        margin = int(self.working_input_limit * self.safety_margin_ratio)
        return max(0, self.working_input_limit - margin)


@dataclass
class AllocationReport:
    included: list[str] = field(default_factory=list)
    dropped_optional: list[str] = field(default_factory=list)
    estimated_used: int = 0
    budget_cap: int = 0


def allocate_slices(
    plan: BudgetPlan,
    slices: list[ContextSlice],
) -> AllocationReport:
    cap = plan.effective_input_budget()
    report = AllocationReport(budget_cap=cap)

    # Step 1: lock all mandatory slices first; fail closed instead of dropping policy
    for s in slices:
        if s.required:
            adjusted = int(s.tokens * plan.calibration_factor)
            if report.estimated_used + adjusted > cap:
                raise BudgetOverflowError(
                    f"Required slice '{s.name}' ({adjusted} est tokens) "
                    f"exceeds remaining budget ({cap - report.estimated_used})."
                )
            report.included.append(s.name)
            report.estimated_used += adjusted

    # Step 2: fill optional slices in priority order and audit every drop
    for s in slices:
        if not s.required:
            adjusted = int(s.tokens * plan.calibration_factor)
            if report.estimated_used + adjusted <= cap:
                report.included.append(s.name)
                report.estimated_used += adjusted
            else:
                report.dropped_optional.append(s.name)
    return report


def check_usage_drift(
    estimated_input_tokens: int,
    actual_prompt_tokens: int,
    warn_threshold: float = 0.15,
) -> tuple[float, bool]:
    """Compare pre-flight estimate against real provider usage to catch silent drift."""
    if actual_prompt_tokens <= 0:
        return 0.0, False
    drift = abs(actual_prompt_tokens - estimated_input_tokens) / actual_prompt_tokens
    return drift, drift > warn_threshold
```

This pattern enforces three production invariants:
1. **Required vs. Optional separation**: Policies, authoritative state, and the current user ask carry `required=True`. Overflow raises `BudgetOverflowError`, forcing the orchestrator to split the task, compact, or inform the user rather than silently dropping safety rules.
2. **Explicit safety headroom**: Reserve 10%–15% margin to absorb framing tokens and tokenizer variance.
3. **Closed-loop `usage` calibration**: Alert whenever real `actual_prompt_tokens` diverge from local estimates by more than 15%—immediately surfacing uncounted tool schemas, images, or model snapshot tokenizer changes.

## 4. Engineering Tradeoffs & Common Pitfalls

| Strategy | Strengths | Costs & Risks | Best Fit |
| --- | --- | --- | --- |
| Provider counting API (`count_tokens`) | Exact accounting across tools and multimodal payloads | Extra network RTT and rate-limit overhead | High-stakes long documents or calls near window limits |
| Local matched tokenizer (`tiktoken`, etc.) | Sub-millisecond, zero network cost, offline unit-testable | 5%–15% drift possible on proprietary framing or updated vocabularies | Fast pre-filtering and reranking (paired with 10%+ margin + `usage` alerts) |
| Hard truncation | Trivial code; never triggers HTTP 400 overflow | Silently amputates exception clauses, JSON tails, or instructions | Only for head/tail previews backed by external artifact pointers |
| Fail-closed required gating | Preserves safety rules and state integrity unconditionally | Requires explicit fallback path (split, compact, or decline) | Financial, compliance, approval, and coding agents |

**Frequent Mistakes**:

- **Treating prompt-cache hits as free extra window capacity**: Cached tokens reduce prefill cost and latency, but they **still count 100% toward the context window ceiling and still compete for model attention**.
- **Forgetting thinking-token budgets on reasoning models**: Always allocate an explicit thinking reserve separate from visible output tokens so reasoning never truncates structured JSON responses.
- **Billing or rate-limiting on `estimated_tokens`**: Financial accounting and tenant quotas must read real provider `usage` breakdowns (input, cache read/write, reasoning, output)—see [[llm-api-integration/00-index|LLM API Integration]].

## 5. Self-Check

1. You are designing an agent to "compare three vendor compliance policies and output a JSON diff." Draft the budget slices. If the third policy does not fit, compare four responses—silent truncation, targeted retrieval with an explicit omission list, controlled per-document extraction + merge, or fail-closed error—on whether the caller knows evidence coverage is incomplete.

<details>
<summary>Show Reference Answer & Explanation</summary>

Your budget should explicitly allocate six slices: stable policy + tool schemas (required), output JSON Schema + examples (required), task state + user question (required), dynamic policy evidence pool, 10%–15% safety headroom, and separate thinking + visible output reserves.

When the third policy exceeds capacity:
- **Silent truncation** is unacceptable because the model confidently emits "no differences found" while missing entire clauses, leaving the caller blind.
- **Fail-closed task splitting** (extracting structured terms from each policy independently, then merging), **targeted retrieval with an explicit `omitted_sections` / `coverage_warning` field**, or **returning an explicit scope-exceeded error** all preserve honesty about evidence completeness.

</details>

2. After upgrading a model snapshot and adding 12 MCP tools last week, `check_usage_drift` alerts that real `prompt_tokens` are 38% higher than local estimates. What are the top three items to inspect first?

<details>
<summary>Show Reference Answer & Explanation</summary>

Check in order of likelihood:
1. **Uncounted tool definitions**: Confirm whether the local estimator only counts `messages` and omits the 12 serialized MCP `tools` JSON schemas.
2. **Tokenizer or message-framing changes**: Verify whether the new model snapshot uses a different vocabulary or updated tool-call wrapper tokens.
3. **Implicit multimodal or server-managed history**: Check for image/PDF attachments or server-side conversation chaining (such as `previous_response_id`) silently prepending historical tokens.

</details>

3. A teammate argues: *"Our 50K system-and-docs prefix has a 95% prompt-cache hit rate, so we don't need to count those 50K tokens against our effective-context degradation budget."* Why is that wrong?

<details>
<summary>Show Reference Answer & Explanation</summary>

It confuses **compute reuse (KV-cache)** with **attention quality**. Prompt caching skips recomputing the prefix Key/Value tensors during prefill, cutting compute cost and TTFT. During decoding, however, every newly generated token still attends over all 50K cached tokens—and those 50K tokens still count against the window ceiling. Noisy, stale, or contradictory content inside a cached prefix still causes Context Rot and wrong answers.

</details>

## 6. Verified References

- [OpenAI API Docs: Managing context for text generation](https://developers.openai.com/api/docs/guides/conversation-state#managing-context-for-text-generation) (checked 2026-12-04)
- [Anthropic Docs: Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows) (checked 2026-12-04)
- [Google Gemini API Docs: Long context](https://ai.google.dev/gemini-api/docs/long-context) (checked 2026-12-04)
- [Anthropic Docs: Token counting](https://platform.claude.com/docs/en/build-with-claude/token-counting) (checked 2026-12-04)

## Next Step

Move to [[context-engineering/03-selection-relevance-and-provenance|Selection, Relevance, and Provenance]] to decide *who* earns space inside your bounded budget while blocking stale, untrusted, and unauthorized data.
