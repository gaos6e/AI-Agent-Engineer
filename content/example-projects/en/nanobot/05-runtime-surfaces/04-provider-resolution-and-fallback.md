---
title: "Provider resolution and fallback"
tags:
  - nanobot
  - Provider
  - ModelPreset
  - Fallback
lang: en
translation_key: "examples/nanobot/05-运行表面/04-Provider解析与Fallback.md"
translation_route: zh-CN/examples/nanobot/05-运行表面/04-Provider解析与Fallback
translation_default_route: zh-CN/examples/nanobot/05-运行表面/04-Provider解析与Fallback
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: eb9ccd9f68fc4f3eb2fe61b008422cc395b9304cb25a1c857959ea7cdd4af2b1
---

# Providers: model selection and protocol adaptation are separate

| Concept | Meaning | Starting point |
| --- | --- | --- |
| Named preset | Named provider/model/generation combination | `Config.resolve_preset`, modelPresets |
| ProviderSpec | Metadata, endpoint defaults, capabilities, backend | `providers/registry.py` |
| Provider instance | Network protocol and normalized responses | Factory and implementation classes |
| LLMRuntime | Captured selection/settings for one execution | `utils/llm_runtime.py` |

Explicit provider selection reduces ambiguity. Automatic resolution also considers model keywords, key/URL hints, local endpoints, and gateway fallback. A model-family substring does not necessarily select that vendor: an aggregator's `vendor/model` belongs to its gateway. Renaming models does not repair an incorrect endpoint.

## DeepSeek is an example, not an Agent principle

v0.3.5 registers DeepSeek through openai_compat. The adapter handles Chat Completions/Responses selection, thinking parameters, tool/reasoning content, and errors. Registry capabilities do not establish currently served model availability. `reasoningEffort` has provider-specific semantics. Verify protocols against official information and implementation together. The introductory DeepSeek example requires a current model-name check before use.

## Fallback and runtime selection

fallbackModels accepts named presets and supported configuration forms. FallbackProvider tries candidates according to retryable-error policy. Authentication or billing failures must not be generalized into guaranteed failover. Candidates may use incompatible provider-state formats; switching requires continuation-state governance, not blind reuse of opaque state.

ModelRuntimeResolver selects defaults and Session overrides for admission. Admitted turns use captured LLMRuntime settings. Changing the default should not change an in-flight request. SDK overrides and Session presets must use their control surfaces rather than mutate shared Provider.generation.

**Diagnose:** record preset → ProviderSpec/backend → endpoint → model → GenerationSettings. Configuration inspection verifies selection; a live request verifies account/service availability. **Before extension:** decide whether custom configuration is enough; see [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/04-add-a-provider|adding a Provider]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/config/schema.py::Config.resolve_preset](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/schema.py#L481)
- [nanobot/providers/registry.py::ProviderSpec](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/registry.py#L35)
- [nanobot/providers/factory.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/factory.py)
- [nanobot/providers/fallback_provider.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/fallback_provider.py)
- [nanobot/agent/model_runtime.py::ModelRuntimeResolver](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/model_runtime.py#L16)
- [tests/agent/test_runner_fallback.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_fallback.py)
