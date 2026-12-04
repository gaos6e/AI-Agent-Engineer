---
title: "LLM API Integration"
tags:
  - AI-Agent-Engineer
  - llm-api
  - learning-path
aliases:
  - LLM API Integration Index
  - Large Language Model API Integration
difficulty: intermediate
estimated_hours: "12-16"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - OpenAI Responses API Reference and official openai-python SDK
  - OpenAI API Authentication, Prompt Caching, and Workload Identity Federation
  - Anthropic Messages API, Prompt Caching, and official anthropic-python SDK
  - Google Gemini Interactions v1, Context Caching, and official google-genai SDK
  - OpenAI-Compatible Gateways (vLLM, Ollama, LiteLLM)
  - RFC 9110 HTTP Semantics, WHATWG Server-Sent Events, and OTel GenAI Semantic Conventions
ai_learning_schema: 2
ai_learning_id: llm-api
ai_learning_domain: llm-and-context
ai_learning_catalog_order: 1400
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 260
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 260
ai_learning_track_rag_kind: core
ai_learning_track_agent_platform_order: 260
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 260
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: LLM API集成/00-目录.md
translation_source_hash: 899fa4bb52934dacad82dacd44b52e6ca0d9cf6af2f15dec4bf2d454c2ba2e61
translation_route: zh-CN/LLM-API集成/00-目录
translation_default_route: zh-CN/LLM-API集成/00-目录
---

# LLM API Integration

> [!abstract] Core Mental Model
> - **Calling an LLM is not an ordinary REST request**: it is high-latency distributed I/O with streaming state machines, non-deterministic outputs, dynamic rate quotas, prompt-cache economics, and genuine cross-provider protocol divergence.
> - **Trap vendor differences inside the adapter boundary**: application code should depend only on a stable internal contract (`operation_id`, required capabilities, bounded terminal states). Adapters translate requests to OpenAI Responses, Anthropic Messages, Gemini Interactions v1, or local vLLM/Ollama gateways—and fail closed whenever a required capability cannot be mapped faithfully.
> - **Reliability comes from layered boundaries, not sprinkling `retry` everywhere**: connect, read, per-attempt, and business deadlines each have distinct owners, only one layer owns retries, HTTP 200 with a first token never proves completion, and real side effects stay decoupled from generation.
> - **Separate offline contract evidence from live conformance**: offline fixtures catch parsing, interleaving, and truncation regressions in milliseconds, but they never replace pinned-SDK integration suites and live smoke tests.

> Source check date: 2026-12-04. Provider endpoints, SDK methods, prompt-caching billing fields, model IDs, rate limits, and retention policies evolve continuously. This course teaches durable architectural boundaries and maintains auditable contract baselines for three major APIs (OpenAI Responses, Anthropic Messages, Gemini Interactions v1) plus OpenAI-compatible gateways. Always verify production integrations against your pinned SDK versions, official documentation, and integration tests.

## Why Quickstart Demos Break on Day One in Production

Getting a five-line SDK quickstart running takes three minutes. Exposing it to real user traffic reliably triggers five classic production failures:

1. **Multiplicative retry storms**: the SDK retries twice by default, your application wraps it in 3 retries, and your job queue retries 4 times—turning one throttled request into `3 × 3 × 5 = 45` upstream calls and melting your quota.
2. **HTTP 200 false successes**: an SSE stream opens with `200 OK`, streams half an answer to the UI, and then emits an in-stream `error` or drops the socket. Code that only checks the HTTP status persists a truncated answer as truth.
3. **Mysterious 2× bill and latency spikes**: putting a live timestamp at the start of the system prompt busts the prompt-cache prefix on every single turn, collapsing cache hit rates to zero and inflating both TTFT and input token spend.
4. **Silent degradation behind "OpenAI-compatible" gateways**: swapping `base_url` to a local Ollama or vLLM gateway assuming identical semantics—only to discover `strict` structured schemas were quietly ignored, tool arguments drifted, or missing usage metrics got coerced into `0`.
5. **Credential and identity mix-ups**: stuffing a personal ChatGPT/Codex OAuth token into `OPENAI_API_KEY`, or leaking long-lived static API keys into frontend bundles or CI logs.

This course tackles these failures in two layers: **Layer 1** builds a provider-agnostic reliable client core (environment and secret hygiene, client/stream lifecycles, structured and streaming state machines, timeouts and retries, prompt caching, and observability). **Layer 2** dissects the real protocol contracts of OpenAI Responses, Anthropic Messages, Gemini Interactions v1, and OpenAI-compatible gateways through hands-on walkthroughs and offline contract test suites.

## Course Architecture Overview

```mermaid
flowchart TD
    APP["Application Layer (Stable Contract / operation_id / Authz)"] --> CAP{"Capability Gate"}
    CAP -- "Missing required capability" --> FAIL["Fail Closed (unsupported_capability)"]
    CAP -- "Supported" --> ADP["Provider Adapter Layer (Single Retry Owner / Timeouts / Redacted Telemetry)"]
    ADP --> OAI["OpenAI Responses API (Items / call_id / prompt_cache_key)"]
    ADP --> ANT["Anthropic Messages API (Blocks / tool_use_id / cache_control)"]
    ADP --> GEM["Gemini Interactions v1 (Steps / event_id / CachedContent)"]
    ADP --> GW["OpenAI-Compatible Gateway (vLLM / Ollama / LiteLLM)"]
    OAI --> SM["Bounded SSE State Machine (Release Only on Provider Terminal)"]
    ANT --> SM
    GEM --> SM
    GW --> SM
    SM --> OBS["Usage + Cache Hit Rate + OTel Trace"]
    SM --> LEDGER["Host Validation / Authz / Execution Ledger"]
```

## Where This Course Fits in the Roadmap

This course sits in the **Models, Prompting, Context & Memory** domain of the [[all-of-ai|Full Learning Roadmap]] and serves as the engineering transport layer for the entire agent stack. It has no course-level hard prerequisites, though basic Python and HTTP fluency help:

- **Upstream inputs**: [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]] defines candidate models and hard gates; [[prompt-engineering/00-index|Prompt Engineering]] defines task and output contracts; [[context-engineering/00-index|Context Engineering]] governs context budgets and KV-cache prefix stability.
- **Downstream consumers**: [[tool-calling/00-index|Tool Calling and ACI Tool Design]], [[agent-core/00-index|Agent Core Runtime]], [[rag/00-index|Reranking, Agentic RAG, and GraphRAG]], and [[multimodal-and-realtime-agents/00-index|Multimodal and Real-Time Voice Agents]] all run on top of this integration layer.
- **Operations and governance**: [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]] and [[llmops/00-index|LLMOps, Release Governance, and FinOps]] consume the usage and trace telemetry emitted here; [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]] dives deep into self-hosted vLLM/SGLang serving; [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]] and [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]] govern data residency, ZDR, and redacted logging.

## Syllabus and Learning Roadmap

| No. | Lesson | Core Engineering Problem Solved | Difficulty | Est. Time |
| ---: | --- | --- | --- | ---: |
| 01 | [[llm-api-integration/01-environment-dependencies-and-secret-management\|Environment, Dependencies, and Secret Management]] | Cross-platform isolated environments, pinned SDKs, WIF short-lived credentials, and client lifecycles | Beginner | 25 min |
| 02 | [[llm-api-integration/02-http-sdks-and-request-lifecycle\|HTTP, SDKs, and the Request Lifecycle]] | Seven-stage failure diagnosis, eliminating multiplicative retries, and SDK vs. gateway tradeoffs | Intermediate | 30 min |
| 03 | [[llm-api-integration/03-messages-configuration-and-version-awareness\|Messages, Configuration, and Version Awareness]] | Provider-agnostic contracts, stateful handles vs. stateless replay, and prompt-cache prefix layout | Intermediate | 30 min |
| 04 | [[llm-api-integration/04-structured-output-and-streaming-responses\|Structured Output and Streaming Responses]] | Strict schema validation, bounded SSE state machines, refusals, truncation, and in-stream errors | Intermediate | 35 min |
| 05 | [[llm-api-integration/05-timeouts-errors-rate-limiting-and-retries\|Timeouts, Errors, Rate Limiting, and Retries]] | Separating throttle 429 from quota-exhausted 429, `Retry-After`, jittered backoff, and idempotency | Intermediate | 30 min |
| 06 | [[llm-api-integration/06-usage-observability-and-provider-adapters\|Usage, Observability, and Provider Adapters]] | Prompt-caching usage/headers, OTel GenAI tracing, vLLM/Ollama adapters, and retention governance | Intermediate | 35 min |
| 07 | [[llm-api-integration/07-project-reliable-client-and-self-tests\|Project: Reliable Client Core and Self-Tests]] | Run and dissect the zero-dependency reliable client core and its 22 offline regression tests | Intermediate | 40 min |
| 08 | [[llm-api-integration/08-project-provider-contract-tests\|Project: Three-Provider Contract Tests]] | Parse three streaming tool-call protocols and five continuation builders independently (99 tests) | Advanced | 55 min |
| 09 | [[llm-api-integration/09-common-openai-responses-api-patterns\|Common OpenAI Responses API Patterns]] | End-to-end patterns from minimal text to streaming, structured outputs, tools, caching, and local endpoints | Intermediate | 45 min |
| 10 | [[llm-api-integration/10-openai-platform-api-keys-and-codex-oauth-authentication-routing-and-runtime\|OpenAI Platform API Keys and Codex OAuth: Authentication, Routing, and Runtime]] | Distinguish Platform keys, WIF, and Codex OAuth while separating backend routing from agent runtimes | Intermediate | 30 min |

## Offline Companion Reference Implementations

This course ships two pure-Python standard-library reference implementations requiring zero secrets and zero network calls, backed by **121 unit tests** verified under both standard mode and `-O` optimized mode:

| Layer | File Link | Scope & Verification |
| --- | --- | --- |
| Layer 1: Reliable Client Core | [[llm-api-integration/examples/reliable_client.py\|reliable_client.py]] | Strict request/response contracts, error taxonomy, `Retry-After`, jittered backoff, attempt/deadline budgets, and bounded canonical stream state machine |
| Layer 1 Tests | [[llm-api-integration/examples/test_reliable_client.py\|test_reliable_client.py]] | 22 unit tests covering validation, retry exhaustion, deadlines, unknown errors, stream aborts, and resource caps |
| Layer 2: Provider Contracts | [[llm-api-integration/examples/provider_contracts/provider_contracts.py\|provider_contracts.py]] | Independent state machines for OpenAI Responses, Anthropic Messages, and Gemini Interactions v1 plus five continuation builders |
| Layer 2 Tests | [[llm-api-integration/examples/provider_contracts/test_provider_contracts.py\|test_provider_contracts.py]] | 99 positive and negative tests covering interleaving, schema drift, truncation, replays, URL hygiene, and bounds enforcement |
| OpenAI Fixture | [[llm-api-integration/examples/provider_contracts/fixtures/openai_responses_tool_stream.json\|openai_responses_tool_stream.json]] | Responses API `sequence_number`, argument deltas, item lifecycle, and terminal output |
| Anthropic Fixture | [[llm-api-integration/examples/provider_contracts/fixtures/anthropic_messages_tool_stream.json\|anthropic_messages_tool_stream.json]] | Messages API named SSE envelopes, `ping`, `input_json_delta`, and `message_stop` |
| Gemini Fixture | [[llm-api-integration/examples/provider_contracts/fixtures/gemini_interactions_tool_stream.json\|gemini_interactions_tool_stream.json]] | Interactions GA v1 `event_id`, argument deltas, optional `status_update`, and `requires_action` |

## What You Will Be Able to Ship

1. Set up reproducible, leak-free Python environments on macOS/Linux and Windows, choosing appropriately between API keys, short-lived WIF tokens, and controlled proxy gateways.
2. Design layered timeouts and a single retry budget for any LLM call, distinguishing transient throttle 429s from quota exhaustion and eliminating multiplicative retry storms.
3. Build bounded SSE stream state machines and strict structured-output pipelines that keep `completed`, `refused`, `truncated`, and in-stream errors cleanly separated—never executing half-streamed tool arguments.
4. Parse prompt-caching usage fields and rate-limit headers across OpenAI, Anthropic, Gemini, and local vLLM/Ollama endpoints to compute real cache hit rates alongside redacted OTel traces.
5. Run and extend all 121 offline contract tests to catch protocol drift, broken continuations, and silent capability degradation before shipping live traffic.

## Verified References

- [OpenAI: Responses API Reference](https://developers.openai.com/api/docs/api-reference/responses)
- [OpenAI: Prompt Caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- [OpenAI: Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) & [Streaming API responses](https://developers.openai.com/api/docs/guides/streaming-responses)
- [OpenAI: API errors](https://developers.openai.com/api/docs/guides/error-codes) & [Rate limits](https://developers.openai.com/api/docs/guides/rate-limits)
- [Anthropic: Messages API Reference](https://platform.claude.com/docs/en/api/messages) & [Prompt Caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [Anthropic: Streaming Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) & [Handle tool calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)
- [Google: Gemini Interactions overview](https://ai.google.dev/gemini-api/docs/interactions-overview) & [Interactions API v1 reference](https://ai.google.dev/api/interactions-api-v1)
- [Google: Gemini Context Caching](https://ai.google.dev/gemini-api/docs/caching) & [Google Gen AI SDK for Python](https://github.com/googleapis/python-genai)
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110) & [WHATWG: Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html)
- [OpenTelemetry: GenAI Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/registry/attributes/gen-ai/)
