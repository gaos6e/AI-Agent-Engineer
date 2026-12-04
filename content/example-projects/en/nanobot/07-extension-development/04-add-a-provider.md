---
title: "Add a Provider"
tags:
  - nanobot
  - Provider
  - LLM
  - extension-development
lang: en
translation_key: "examples/nanobot/07-扩展开发/04-新增Provider.md"
translation_route: zh-CN/examples/nanobot/07-扩展开发/04-新增Provider
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/04-新增Provider

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: ad093c4aab846702e7a0b8f304749a02c4e7d9ff4a47b5eacda2af148e6f6453
---

# Providers: decide whether a new backend is needed

For a compatible protocol, adding a ProviderSpec and ProvidersConfig field can often reuse openai_compat. Add an LLMProvider backend and factory dispatch only when protocol differences cannot be expressed through parameter adaptation. A model's brand alone does not determine its backend.

Minimum contract: supply provider_name to the base constructor, implement chat and get_default_model. Default chat_stream can fall back to chat and emit the full response, so a working provider does not necessarily stream tokens. AgentRunner uses chat_stream_with_retry. Verify fallback, incremental assembly, finish reasons, accumulated tool arguments, and connection cleanup separately.

LLMResponse normalizes content, tool_calls, finish_reason, usage, and provider-specific state. ToolCallRequest ids must remain stable; completed arguments must be processable objects, and partial streamed JSON cannot be executed. Preserve backend requirements for reasoning and tool calls rather than assuming every compatible service behaves identically. Runtime manages ProviderSessionState compatibility and invalidation; document any state the backend owns.

Failure cases should include bounded handling of 401/403, recoverable transient 503, exhausted quota versus ordinary rate limiting, no unconditional replay after visible stream output, and cancellation closing the connection. Test scripted or fake HTTP responses before sending a minimal live protocol check.

**Design interpretation:** common response objects let Runner reuse control flow; they cannot erase external model semantics. DeepSeek is an example in this course. Recheck model names and parameter support in current official documentation; the fixed registry catalog does not guarantee today's online offerings.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/providers/base.py::LLMProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L623)
- [nanobot/providers/base.py::LLMResponse](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L554)
- [nanobot/providers/registry.py::ProviderSpec](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/registry.py#L35)
- [nanobot/providers/factory.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/factory.py)
- [tests/agent/test_runner_errors.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_errors.py)
