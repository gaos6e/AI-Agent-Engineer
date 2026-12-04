---
title: "Messages, Configuration, and Version Awareness"
tags:
  - llm-api
  - messages
  - configuration
  - prompt-caching
aliases:
  - LLM Request Contract
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - OpenAI Responses conversation-state, prompt caching, and function-calling documentation
  - Anthropic Messages, prompt caching, and mid-conversation system-message documentation
  - Gemini Interactions v1 overview, context caching, and reference
  - OpenAI-Compatible Chat Completions conventions (vLLM / Ollama)
lang: en
translation_key: LLM API集成/03-消息、配置与版本意识.md
translation_source_hash: bdaa63779e6b115f66f389c69892937223c13c624288b6f18b6aa47eddbdbb86
translation_route: zh-CN/LLM-API集成/03-消息、配置与版本意识
translation_default_route: zh-CN/LLM-API集成/03-消息、配置与版本意识
---

# Messages, Configuration, and Version Awareness

> [!abstract] Core Mental Model
> - **Business code speaks logical profiles, not raw model strings**: decouple product intent from vendors using `model_profile`, `prompt_version`, `output_schema_id`, and `required_capabilities`. If a target cannot satisfy a required capability, fail closed—never silently downgrade.
> - **Server-side history ≠ inherited config ≠ free tokens**: with OpenAI `previous_response_id` or Gemini `previous_interaction_id`, top-level instructions and tool definitions do **not** automatically carry over, and prior chain tokens are still billed as input.
> - **Prompt-cache hit rate is decided by message layout**: lock static content (system instructions, tool schemas, shared reference docs) at the front of the prompt and push dynamic fields (timestamps, usernames, current query) to the tail. Changing even one character in the prefix invalidates the entire downstream KV-cache.
> - **Lossless history is more than visible text**: across multi-turn and tool loops, reasoning/thinking blocks, tool-call IDs, and server-tool steps are structural prerequisites for valid continuations.

## Problem & Intuition: Why Quality Regresses When "Nothing Changed"

Two notoriously painful production mysteries trace directly back to message and configuration hygiene:

1. **Second-turn amnesia**: a team adopts OpenAI Responses API with `previous_response_id`. Turn 1 passes `instructions="Answer strictly from ticket data; never promise refunds."` Turn 2 omits `instructions`, assuming the server remembers it. Starting on turn 2, the assistant invents refund policies—because `instructions` explicitly do **not** inherit across `previous_response_id`.
2. **Overnight 2× spend and TTFT spike**: an engineer prepends `Current time: 2026-12-04 14:23:18` to line 1 of the system prompt so the model knows the date. Because the timestamp changes every second, every request carries a brand-new prefix. Twelve thousand tokens of static instructions and tool definitions are re-prefilled from scratch on every turn, crashing prompt-cache hit rate from 85% to 0%.

Both failures happen when message arrays, continuation state, version digests, and cache prefixes are treated as ad-hoc string concatenation instead of an engineered contract.

## Architecture & Mechanism: Continuation Modes and Three-Provider Boundaries

```mermaid
flowchart TD
    REQ["ApplicationRequest (operation_id / prompt_version / digest)"] --> CAP{"Capability Gate"}
    CAP -- "Missing required capability" --> ERR["Fail Closed (unsupported_capability)"]
    CAP -- "Supported" --> MODE{"Multi-Turn State Strategy"}
    MODE -- "Stateful Handle (OpenAI / Gemini)" --> STATEFUL["Send previous_id + Resend instructions & tools + New Turn Input"]
    MODE -- "Stateless Replay (Anthropic / store=false / Local)" --> STATELESS["Stable Prefix (System + Tools Cache Breakpoint) + Full Items/Blocks + New Input"]
    STATEFUL --> EXEC["Provider Inference & Prefix Cache Lookup"]
    STATELESS --> EXEC
    EXEC --> REC["Record: Requested Config + Actual Response Model + Digest + Cache Hit"]
```

### Role & Continuation Boundaries Across API Families (Dec 2026 Baseline)

| API Family | Top-Level Instructions & Input | Multi-Turn State Mechanism | Explicit Engineering Boundaries |
| --- | --- | --- | --- |
| **OpenAI Responses** | Top-level `instructions` + `input` (string or Item list) | `previous_response_id`, Conversations API, or manual replay of full `output` Items | `instructions` do **not** inherit across `previous_response_id`; prior chain tokens still bill; `store=false` requires replaying every `response.output` item (including reasoning & function_call items), not just visible text |
| **Anthropic Messages** | Top-level `system` (string or text blocks with `cache_control`) + `messages` | Client replays full `messages` history | Top-level `system` has the widest model coverage; mid-conversation system blocks apply only to supported models under strict placement rules; preserve `thinking`, signatures, and `tool_use` blocks verbatim |
| **Gemini Interactions v1** | `system_instruction` + `input` / unified `steps` | `previous_interaction_id` or unified canonical `steps` array | `previous_interaction_id` does **not** inherit tools, `system_instruction`, or generation config; `store=true` by default, so privacy policies must set `store` explicitly |
| **OpenAI-Compatible Gateways (vLLM / Ollama)** | Typically leading `role: system` + `user/assistant` `messages` | Client replays full `messages` | Generation parameter support varies widely (many reasoning models reject `temperature`); verify whether Automatic Prefix Caching (APC) is enabled on the serving engine |

### Prefix Layout Principles for Prompt Caching

By late 2026, all three major cloud providers and leading self-hosted engines (vLLM APC / SGLang RadixAttention) rely on **exact prefix matching** to reuse precomputed KV-cache states:

| Platform | Cache Trigger | Key Controls & Configuration | Layout Best Practices |
| --- | --- | --- | --- |
| **OpenAI Responses** | Automatic prefix caching above minimum prefix length | Optional `prompt_cache_key` for routing locality; `prompt_cache_retention` for extended retention | Place stable `instructions`, `tools`, and long shared docs first; pass `prompt_cache_key` to improve shard routing under high concurrency |
| **Anthropic Messages** | Explicit cache breakpoints | Attach `cache_control: {"type": "ephemeral"}` on `system`, final tool definition, or shared context blocks (5-min default or extended TTL) | Sort strictly from least volatile to most volatile: `tools` -> `system` -> shared docs -> conversation history -> new `user` input |
| **Gemini Interactions / GenAI** | Implicit prefix caching + explicit `CachedContent` resource | Create TTL-bound `CachedContent` objects for large static corpora and reference by name | Prefer explicit caches for massive fixed packs (codebases, compliance manuals); manage TTL renewal and invalidation |
| **vLLM / SGLang** | Automatic Prefix Caching / RadixAttention | Enable `--enable-prefix-caching` on the inference server | Same discipline as cloud APIs: never inject live timestamps or per-request UUIDs at the start of the system prompt |

> [!tip] How to Give the Model the Current Time Without Busting the Cache
> If the task only needs today's calendar date, format it at **day granularity** (`2026-12-04`) at the end of the system prompt rather than to the second. If second-level timestamps are truly required, place them in the **latest `user` turn** or return them from a tool call so the preceding 95% static prefix remains a 100% cache hit.

## Concrete Engineering Practice: Versioned Request Contracts and Cache-Friendly Payloads

This Python 3.12+ pattern defines a provider-agnostic `ApplicationRequest`, computes deterministic content digests (catching edits made without bumping `prompt_version`), and builds a cache-friendly Anthropic payload:

```python
from __future__ import annotations

from dataclasses import dataclass, field
from hashlib import sha256
import json
from typing import Literal


Capability = Literal[
    "structured_final",
    "strict_tool_schema",
    "streaming",
    "vision_input",
    "prompt_caching",
]


def canonical_digest(payload: object) -> str:
    """Compute a deterministic short digest over canonicalized non-secret contract data."""
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return sha256(raw.encode("utf-8")).hexdigest()[:16]


@dataclass(frozen=True, slots=True)
class ApplicationRequest:
    operation_id: str
    prompt_version: str
    model_profile: str
    system_instructions: str
    shared_reference_context: str
    user_turn_input: str
    output_schema_id: str | None = None
    required_capabilities: frozenset[Capability] = field(default_factory=frozenset)
    cache_routing_key: str | None = None

    def audit_fingerprint(self) -> dict[str, object]:
        """Emit log-safe version metadata without capturing raw user text."""
        return {
            "operation_id": self.operation_id,
            "prompt_version": self.prompt_version,
            "model_profile": self.model_profile,
            "output_schema_id": self.output_schema_id,
            "required_capabilities": sorted(self.required_capabilities),
            "instructions_digest": canonical_digest(self.system_instructions),
            "reference_digest": canonical_digest(self.shared_reference_context),
        }


def build_anthropic_cached_payload(req: ApplicationRequest, model_id: str) -> dict[str, object]:
    """Order blocks from least to most volatile and place a cache breakpoint after the static prefix."""
    system_blocks: list[dict[str, object]] = [
        {"type": "text", "text": req.system_instructions},
    ]
    if req.shared_reference_context:
        system_blocks.append(
            {
                "type": "text",
                "text": req.shared_reference_context,
                "cache_control": {"type": "ephemeral"},  # Pin static reference prefix in cache
            }
        )
    return {
        "model": model_id,
        "max_tokens": 1024,
        "system": system_blocks,
        "messages": [
            # Dynamic per-turn user text always follows the cache breakpoint
            {"role": "user", "content": req.user_turn_input},
        ],
    }
```

### Dual-Side Version Traceability

Every audit record should capture both **requested intent** and **actual execution**:
- **Request side**: `adapter_version`, `model_profile`, `prompt_version` + `instructions_digest`, `schema_id` + `schema_digest`, `toolset_version`, and whether each sampling/reasoning parameter was explicitly set versus left at provider default.
- **Response side**: the provider-reported `response.model` (an alias can silently resolve to a new snapshot date) and the exact normalized terminal status (`completed`, `refused`, `truncated`, `tool_use`, or `unknown`).

## Engineering Tradeoffs & Common Pitfalls

| Dimension | Stateful Handle (`previous_response_id` / `previous_interaction_id`) | Stateless Client Replay (Full `messages` / `items`) |
| --- | --- | --- |
| **Payload size & simplicity** | Minimal upload; client sends only new input plus handle ID | Client persists and resends full ordered history |
| **Privacy & ZDR control** | Tied to provider retention TTLs (expired handles break continuations) | Supports `store=false` and encrypted app-managed storage with full lifecycle control |
| **History editing & failover** | Hard to prune/redact mid-thread or fail over to another provider | Full control to compact, redact, or switch providers via a state projection |
| **Cost reality** | **Prior chain tokens are still billed as input** (saves bandwidth, not token cost) | Full input billing, sharply discounted when combined with prompt caching |

**Common Pitfalls**:
- **Copy-pasting sampling knobs across models**: many reasoning models reject legacy `temperature` / `top_p` parameters or rely on `reasoning.effort` / thinking budgets instead. Distinguish "unset" from "explicitly set" in your adapter config rather than forcing `temperature=0.2` everywhere.
- **Treating a prose summary as lossless provider state**: summarizing old turns is valid context management, but the resulting text is a **fresh business input**—it lacks original `tool_use_id` links and thinking signatures and must not masquerade as raw provider history.
- **Hashing low-entropy PII as "redaction"**: unsalted SHA-256 works well for static system templates, but hashing phone numbers or 6-digit codes can be reversed trivially via brute force. Keep PII out of logs altogether or use keyed HMAC where correlation is genuinely required.

## Self-Check Exercises

1. **Your team builds a multi-turn support bot with OpenAI Responses `previous_response_id` and omits `instructions` and `tools` on turn 2 to save bytes. What breaks in production, and how do you fix it?**
   <details><summary>Show Reference Answer & Explanation</summary>
   OpenAI explicitly does not inherit top-level `instructions` across `previous_response_id`, and caller-owned tool/control policies should never rely on implicit carry-over. Starting on turn 2, the assistant drops its system rules and tool boundaries. Fix it by resending `instructions`, `tools`, and explicit request controls on every turn (the same rule applies to Gemini Interactions' `previous_interaction_id`).
   </details>

2. **You have an 8,000-token static legal reference pack plus per-request dynamic data (customer name, exact timestamp to the second, and the current question). How should you lay out the prompt to maximize prompt-cache hits?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Order everything from least volatile to most volatile: static system rules and fixed tool definitions first, then the 8,000-token static legal pack (ending with an Anthropic `cache_control` breakpoint, OpenAI `prompt_cache_key`, or Gemini `CachedContent` handle), and finally put the customer name, timestamp, and current question in the trailing `user` turn. Keeping the prefix byte-identical across calls enables 90%+ cache hit rates.
   </details>

3. **If your logs already record `prompt_version: "router-v1.3"` and `model_profile: "fast-json"`, why should you also store `instructions_digest` and the provider's returned `response.model`?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Human-maintained version strings suffer from silent edits where someone modifies a template without bumping the version; `instructions_digest` immediately exposes content drift under the same label. Meanwhile, `model_profile` is only an internal alias—recording the provider's actual `response.model` reveals whether a regression came from a template change, a provider alias rollover, or a gateway fallback route.
   </details>

4. **A request declares `required_capabilities={"strict_tool_schema"}` but gets routed to a local open-source gateway that does not support strict schemas. Should the adapter strip `strict` and continue, or raise an error?**
   <details><summary>Show Reference Answer & Explanation</summary>
   It must raise `unsupported_capability` and fail closed. `required_capabilities` represents a correctness invariant; stripping the constraint silently lets downstream business code assume schema guarantees that were never enforced, risking silent data corruption. Only optional preferences (such as cache hints or latency tiers) may degrade gracefully.
   </details>

## Next Step

Continue to [[llm-api-integration/04-structured-output-and-streaming-responses|Structured Output and Streaming Responses]] to compare structured-output contracts across providers and build bounded SSE state machines that never choke on partial JSON or in-stream errors.

## Verified References

- [OpenAI: Conversation state](https://developers.openai.com/api/docs/guides/conversation-state) & [Prompt Caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- [Anthropic: Working with Messages](https://platform.claude.com/docs/en/build-with-claude/working-with-messages) & [Prompt Caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [Anthropic: Mid-conversation system messages](https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages)
- [Google: Gemini Interactions overview](https://ai.google.dev/gemini-api/docs/interactions-overview) & [Gemini Context Caching](https://ai.google.dev/gemini-api/docs/caching)
