---
title: "Trimming, Summarization, Compression, and Caching"
tags:
  - context-engineering
  - summarization
  - prompt-caching
  - compaction
  - context-offloading
aliases:
  - Context Compression and Caching
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 上下文工程/06-裁剪、摘要、压缩与缓存.md
translation_source_hash: ef9bb72afca69e39b9624aa0a65cde292731eb5937bc83aac4d3f9d9b795d7f3
translation_route: zh-CN/上下文工程/06-裁剪、摘要、压缩与缓存
translation_default_route: zh-CN/上下文工程/06-裁剪、摘要、压缩与缓存
---

# Trimming, Summarization, Compression, and Caching

> [!abstract] Core Mental Model
> - **Climb the compression ladder from lowest risk to highest risk—never jump straight to free-text LLM summaries**: Move in order through **Observation Masking & Tool-Output Offloading → Deterministic Deduplication/Trimming → Structured Extraction → Schema-Bound Summarization → Provider Compaction**. Lossless pointer offloading should always come before lossy rewriting.
> - **Every compression step needs deterministic fidelity invariants**: Monetary figures, dates, version tags, explicit user refusals, safety policies, and source IDs must be preserved verbatim in structured form so a summarizer never softens *"not yet confirmed"* into *"confirmed."*
> - **Caching is an economic and latency lever, not semantic compression**: Prompt/Context Caching cuts repeat-prefix spend by 50%–90% and slashes TTFT, but it never enlarges the context window—and mutating older turns on every step destroys cache hits completely.

## 1. Problem & Intuition: Why Adding "Auto-Summarization" Broke Constraints and Raised the Bill

When a multi-turn agent crosses 15 turns and approaches 60K tokens, many teams reach for an intuitive fix: *"Ask a cheap model to summarize the chat into 500 words."* Within 48 hours of shipping, three production regressions typically appear:

1. **Negations quietly flipped**: On turn 4 the user explicitly stated *"Do **not** enable auto-renew, and I have **not** approved the annual upgrade yet."* The summarizer smoothed this into *"User discussed annual plan and renewal options,"* and on turn 18 the agent turned on auto-renew.
2. **Exact error coordinates vanished**: On turn 6 a coding agent hit `src/auth.py:142`; the summary condensed it to *"Encountered an earlier auth test failure,"* forcing four redundant tool turns on turn 12 to rediscover the exact line number.
3. **Frequent re-summarization raised costs**: Rewriting the summary every 3 turns mutated the history prefix every 3 turns—driving **prompt-cache hit rates to 0%** and costing more in full-price prefills than the tokens saved.

The final stage of GSSC (**Compress**) must therefore be engineered jointly with **lossless offloading**, **programmatic fidelity checks**, and **KV-cache batch economics**.

## 2. Architecture & Mechanism: The Six-Tier Ladder, Compaction, and Multi-Provider Caching

### 2.1 Decision Ladder Across Six Compression & Caching Levers

```mermaid
flowchart TB
    Start["Context Nearing Working Budget Threshold"] --> L1{"Mostly Bulky Tool Outputs or Stale Observations?"}
    L1 -- "Yes" --> A1["1. Tool Offloading & Observation Masking: External Artifact Pointer + Key Lines"]
    L1 -- "No" --> L2{"Duplicate Chunks or Extractable Structured Fields?"}
    L2 -- "Yes" --> A2["2. Deterministic Trimming + Structured Field Extraction"]
    L2 -- "No" --> L3{"Must Condense a 30+ Turn Long Trajectory?"}
    L3 -- "Yes" --> A3{"Portable Audit Trail or Single-Vendor Runtime?"}
    A3 -- "Portable & Auditable" --> A4["3. Schema-Bound Summary + Fidelity Invariant Validator"]
    A3 -- "Single-Vendor Deep Integration" --> A5["4. Native Provider Compaction / Context Editing"]
    A1 --> Cache["5. Batch Compact at High Watermarks to Protect KV-Cache Prefix"]
    A2 --> Cache
    A4 --> Cache
    A5 --> Cache
```

### 2.2 Why Observation Masking & Offloading Wins in Late 2026

Inspect token telemetry on real coding or tool-using agents and one fact jumps out: **70%–85% of input tokens are neither user questions nor model prose—they are bulky past tool responses** (full source files, test suites, HTML DOMs, SQL result tables).

**Observation Masking** fixes this with startling simplicity:
- Keep the tool call record (`read_file(path="src/auth.py")`) and the raw bodies of the most recent 2–3 tool turns;
- Replace older oversized tool payloads with a single lossless pointer stub:
  `[OBSERVATION_MASKED turn=3 tool=pytest exit_code=1 artifact=artifact://run-42/step-3-pytest.log summary="2 failed in test_auth.py:142"]`;
- Keep the raw payload in external storage so the agent can inspect exact lines via `read_artifact` whenever needed.

Compared to LLM summarization, observation masking delivers **zero extra LLM latency, zero summarization hallucination, and near-100% KV-cache hits across normal turns** when triggered in batches at a high watermark (such as 75% of working budget).

### 2.3 Schema-Bound Summary Contracts and Fidelity Invariants

When a long dialogue genuinely requires semantic compression, never accept unverified free prose. Enforce a structured **Summary Contract**:

```json
{
  "summary_version": "sum-v3",
  "covers_turns": [1, 14],
  "facts": [
    {"text": "Order purchased 2026-11-28, standard non-custom item", "source_ids": ["order-9921"]}
  ],
  "hard_constraints": [
    {"key": "budget_usd", "value": 4200, "source_id": "turn-9"},
    {"key": "allow_auto_renew", "value": false, "source_id": "turn-4"}
  ],
  "explicit_refusals": [
    {"item": "airport hotels", "source_id": "turn-9"}
  ],
  "open_questions": ["Preferred floor level for check-in"],
  "omitted_sections": ["Raw room catalog of 5 rejected hotels from turn 6 (artifact://hotels/step-6)"]
}
```

Before committing any summary, deterministic code runs an **invariant check** verifying that every active constraint, amount, date, explicit refusal, and valid `source_id` survived intact—rejecting the summary if even one invariant drifted.

### 2.4 Self-Managed Summaries vs. Native Provider Compaction

Modern APIs ship built-in compaction and context-editing primitives, which must never be confused with human-readable summaries:

- **OpenAI Compaction** (Responses API): Supports threshold-triggered server compaction or a dedicated `compact` endpoint returning a compacted window containing an encrypted, **opaque `compaction` item**. Pass that opaque item back verbatim on the next request—never regex-edit it, parse it as prose, or treat it as a human-auditable compliance record.
- **Anthropic Context Editing**: Supports automatic server-side clearing of stale `tool_result` blocks or older thinking blocks in long tool trajectories (keeping the most recent N tool results while pruning older heavy payloads)—essentially managed observation masking.

Treat both as provider- and snapshot-specific capabilities, and verify on your own long-trajectory eval suite that hard constraints and citations remain recoverable post-compaction.

### 2.5 Multi-Provider Prompt / Context Caching Overview

| Provider | Typical Caching Model (checked 2026-12-04) | Engineering Guardrails |
| --- | --- | --- |
| OpenAI | Automatic exact-prefix matching once prefix passes minimum token threshold; returns `cached_tokens` in `usage` | Keep prefix byte-identical; use optional `prompt_cache_key` to improve routing stickiness across replicas |
| Anthropic | Explicit `cache_control` breakpoints (ephemeral caching with configurable TTL tiers) plus automatic breakpoint support; distinguishes cache write vs. low-cost cache read | Place breakpoints after stable System + Tools + shared docs; avoid paying cache-write surcharges on one-off prefixes |
| Google Gemini | Both automatic implicit caching and explicit `CachedContent` objects with managed TTL | Bind explicit cache handles to `doc_version + tenant_acl_scope` and rotate immediately on document updates |

## 3. Concrete Code: Watermark Observation Masker & Summary Invariant Guard

### Before: Unchecked Free-Text Summarizer

```python
# Anti-pattern: ask an LLM for a prose recap and overwrite history with zero verification
def naive_summarize_history(llm_client, history: list[dict]) -> list[dict]:
    summary_text = llm_client.complete("Summarize the conversation above in under 300 words.")
    # Risk: dropped amounts, flipped refusals, or vanished source IDs go completely unnoticed
    return [{"role": "system", "content": f"Prior summary: {summary_text}"}]
```

### After: Batch Observation Masking + Deterministic Fidelity Invariant Validator

```python
from __future__ import annotations

from dataclasses import dataclass
from typing import Any


class CompressionFidelityError(ValueError):
    """Reject a compressed state whenever hard constraints, refusals, or source IDs drift."""


@dataclass(frozen=True)
class Message:
    turn: int
    role: str  # "user" | "assistant" | "tool"
    content: str
    tool_name: str | None = None
    artifact_uri: str | None = None
    estimated_tokens: int = 0


def mask_stale_tool_observations(
    messages: list[Message],
    *,
    keep_recent_tool_turns: int = 2,
    inline_token_threshold: int = 400,
) -> list[Message]:
    """
    Batch observation masking: preserve the latest N large tool outputs and replace
    older bulky tool bodies with lossless artifact pointers. Trigger only at a
    high-water token threshold (e.g., 75% working budget) to preserve KV-cache hits.
    """
    tool_indices = [
        idx
        for idx, msg in enumerate(messages)
        if msg.role == "tool" and msg.estimated_tokens > inline_token_threshold
    ]
    protected = set(tool_indices[-keep_recent_tool_turns:])

    compacted: list[Message] = []
    for idx, msg in enumerate(messages):
        if idx in tool_indices and idx not in protected:
            uri = msg.artifact_uri or f"artifact://turn-{msg.turn}/{msg.tool_name or 'tool'}"
            first_line = msg.content.splitlines()[0][:120] if msg.content else ""
            masked_text = (
                f"[OBSERVATION_MASKED turn={msg.turn} tool={msg.tool_name} "
                f"orig_tokens={msg.estimated_tokens} uri={uri} head={first_line!r}]"
            )
            compacted.append(
                Message(
                    turn=msg.turn,
                    role=msg.role,
                    content=masked_text,
                    tool_name=msg.tool_name,
                    artifact_uri=uri,
                    estimated_tokens=45,
                )
            )
        else:
            compacted.append(msg)
    return compacted


def verify_summary_invariants(
    *,
    summary_payload: dict[str, Any],
    required_constraints: dict[str, Any],
    required_refusals: set[str],
    valid_source_ids: set[str],
) -> None:
    """Guarantee that structured compression retains every constraint, refusal, and valid source ID."""
    summarized_constraints = {
        item["key"]: item["value"]
        for item in summary_payload.get("hard_constraints", [])
    }
    for key, expected_val in required_constraints.items():
        if key not in summarized_constraints or summarized_constraints[key] != expected_val:
            raise CompressionFidelityError(
                f"Constraint drift after compression: {key!r} expected={expected_val!r}, "
                f"got={summarized_constraints.get(key)!r}"
            )

    summarized_refusals = {
        item["item"] for item in summary_payload.get("explicit_refusals", [])
    }
    missing_refusals = required_refusals - summarized_refusals
    if missing_refusals:
        raise CompressionFidelityError(
            f"Explicit user refusals dropped during compression: {sorted(missing_refusals)}"
        )

    for fact in summary_payload.get("facts", []):
        for sid in fact.get("source_ids", []):
            if sid not in valid_source_ids:
                raise CompressionFidelityError(f"Unknown source_id in summary: {sid!r}")
```

## 4. Engineering Tradeoffs & Common Pitfalls

| Mechanism | Fidelity | Latency & Spend | KV-Cache Compatibility | Best Role |
| --- | --- | --- | --- | --- |
| Tool Offloading / Observation Masking | Very high (lossless external copy) | Minimal (pure code) | High when batch-triggered at watermarks | **First choice** for coding, search, and browser tool loops |
| Deterministic Trimming & Field Extraction | Very high (exact raw values) | Minimal | High | Amounts, dates, policy tables, duplicate cleanup |
| Schema-Bound Structured Summary | Medium–high (with invariant validator) | Medium (extra LLM call) | Resets prefix cache once on commit | Milestone rollup across 30+ turn dialogues |
| Provider Compaction | Provider-managed (opaque) | Low–medium (server-side) | Co-optimized by provider | Single-vendor long sessions where opaque state is acceptable |
| Prompt / Context Caching | Semantically neutral | Major cost & TTFT drop | Is the cache layer itself | Any multi-turn agent or high-QPS RAG sharing stable prefixes |

**Frequent Mistakes**:

- **Per-turn sliding window (`messages[-10:]`)**: One of the sneakiest **KV-cache killers** in production. Popping the oldest message on every single turn shifts byte position 0 of the history on every call, yielding **0% cache hits**. Instead, let history grow **append-only** up to a high watermark (say 70% budget), then batch-compact down to a low watermark (say 30%)—capturing 90%+ cache hits across all intermediate turns!
- **Stale explicit caches after document updates**: Rotating a policy to `2026-12` while an explicit cache object still serves `2026-04` lets you serve wrong answers faster and cheaper all week. Always encode `doc_version + acl_scope` into cache keys.

## 5. Self-Check

1. Why does a rolling 10-turn sliding window (dropping the oldest message every turn) often cost *more* in a prompt-cached agent than letting history grow append-only to 20 turns and batch-compacting down to 6 turns?

<details>
<summary>Show Reference Answer & Explanation</summary>

KV-caching depends on **exact prefix matching**. Dropping message 1 on turn 11, message 2 on turn 12, and message 3 on turn 13 shifts the prefix start on *every single call*, causing 0% history cache hits and full-price prefill every turn. By contrast, **high-watermark batch compaction** pays one cache rebuild on the compaction turn, then enjoys append-only 100% prefix cache hits across the next dozen turns—yielding lower total spend and faster TTFT.

</details>

2. Your app calls OpenAI's standalone `compact` endpoint and receives an encrypted, opaque `compaction` item. A teammate suggests running a regex replacement inside it to remove a deprecated rule and storing it as your compliance audit log. Why must you block this immediately?

<details>
<summary>Show Reference Answer & Explanation</summary>

An opaque encrypted `compaction` item is machine state designed solely to be passed back unmodified to the API on the next turn:
1. Editing or truncating it breaks cryptographic integrity and corrupts continuation state, causing API errors or erratic model behavior.
2. Because humans cannot inspect or verify its contents, it cannot serve as a compliance audit log or authoritative business ledger. Maintain business invariants (amounts, refusals, authorizations) independently in your structured `TaskState` and immutable event store.

</details>

3. On turn 18, `verify_summary_invariants` raises `CompressionFidelityError` because the summarizer dropped an explicit user refusal. How should a resilient production runtime recover without breaking the session or losing the refusal?

<details>
<summary>Show Reference Answer & Explanation</summary>

Use a three-tier fallback chain:
1. **Targeted single retry**: Feed the exact missing constraint/refusal diff back to the summarizer once and re-run `verify_summary_invariants`.
2. **Deterministic safety fallback**: Because authoritative `TaskState` lives outside the summary, discard the failed summary and assemble the next pack from **observation-masked history + authoritative `TaskState` + last N raw turns** (or inject code-owned `hard_constraints` and `explicit_refusals` directly into `<state>` instead of trusting the summarizer to echo them).
3. **Emit telemetry**: Log the failed trace to your offline eval dataset to tighten the summary prompt or upgrade the summarizer model.

</details>

## 6. Verified References

- [OpenAI API Docs: Compaction](https://developers.openai.com/api/docs/guides/compaction) (checked 2026-12-04)
- [OpenAI API Docs: Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) (checked 2026-12-04)
- [Anthropic Docs: Context editing](https://platform.claude.com/docs/en/build-with-claude/context-editing) (checked 2026-12-04)
- [Anthropic Docs: Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) (checked 2026-12-04)
- [Google Gemini API Docs: Context caching](https://ai.google.dev/gemini-api/docs/caching) (checked 2026-12-04)

## Next Step

Proceed to [[context-engineering/07-long-context-failure-modes-and-evaluation|Long-Context Failure Modes and Evaluation]] to build a position, distractor, conflict, multi-hop, and injection stress matrix that measures real task reliability instead of trusting marketing window specs.
