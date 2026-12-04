---
title: "Provider 解析与 Fallback"
tags:
  - nanobot
  - Provider
  - ModelPreset
  - Fallback
lang: zh-CN
translation_key: examples/nanobot/05-运行表面/04-Provider解析与Fallback.md
translation_route: en/examples/nanobot/05-runtime-surfaces/04-provider-resolution-and-fallback
translation_default_route: zh-CN/examples/nanobot/05-运行表面/04-Provider解析与Fallback
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Provider：选择模型与适配协议是两层

| 概念 | 表达什么 | 起始位置 |
| --- | --- | --- |
| named preset | 一个命名的 provider/model/生成参数组合 | `Config.resolve_preset`、modelPresets |
| ProviderSpec | provider 元数据、默认 endpoint、能力和 backend | `providers/registry.py` |
| Provider 实例 | 实际网络协议与归一化响应 | `providers/factory.py` 与实现类 |
| LLMRuntime | 一次运行捕获的选择与生成参数 | `utils/llm_runtime.py` |

显式 provider 优先帮助消除歧义；自动匹配还看模型关键词、key/URL 提示、本地 endpoint 与 gateway fallback。模型字符串含某个家族不保证应该走同名供应商：例如聚合网关的 `vendor/model` 是该网关的 model ID。不要靠改模型名掩盖错误 endpoint。

## DeepSeek 是实例，不是 Agent 原理

v0.3.5 将 DeepSeek 登记为 openai_compat；适配器处理 Chat Completions/Responses 的选择、thinking 参数、工具/推理内容和错误。registry 的 capabilities 与当前线上可用模型不是同一资料。`reasoningEffort` 在供应商之间不统一；模型支持何种协议要按官方和对应实现一起核验。入门实例在 DeepSeek 页面，运行前核对官方当前模型名。

## Fallback 与运行选择

fallbackModels 可引用命名 presets 或对应受支持配置形式。FallbackProvider 对 retryable 的失败按策略尝试下一候选；身份验证、账单配额等错误不能概括为一定会成功切换。各候选可能有不同 provider state 格式，切换时必须治理续接状态，不能保留前供应商的不透明状态盲目重放。

ModelRuntimeResolver 为会话与下一次 admission 解析配置。已运行 Turn 使用捕获的 LLMRuntime；切换默认模型不该把进行中的请求参数改成另一份配置。SDK override 与 session preset 需要走相应控制面，避免直接改共享 Provider.generation。

**排障：**记录 preset → ProviderSpec/backend → endpoint → model → GenerationSettings。用配置检查证明选择，再用一次真实调用证明账号和服务可用。**扩展前：**先判断只改 custom 配置是否足够，详见[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/07-扩展开发/04-新增Provider|新增 Provider]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/config/schema.py::Config.resolve_preset](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/schema.py#L481)
- [nanobot/providers/registry.py::ProviderSpec](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/registry.py#L35)
- [nanobot/providers/factory.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/factory.py)
- [nanobot/providers/fallback_provider.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/fallback_provider.py)
- [nanobot/agent/model_runtime.py::ModelRuntimeResolver](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/model_runtime.py#L16)
- [tests/agent/test_runner_fallback.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_fallback.py)
