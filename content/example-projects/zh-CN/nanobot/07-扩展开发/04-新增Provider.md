---
title: "新增 Provider"
tags:
  - nanobot
  - Provider
  - LLM
  - 扩展开发
lang: zh-CN
translation_key: examples/nanobot/07-扩展开发/04-新增Provider.md
translation_route: en/examples/nanobot/07-extension-development/04-add-a-provider
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/04-新增Provider

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Provider：先判断是否需要新 backend

供应商提供兼容协议时，通常增加 ProviderSpec 和 ProvidersConfig 字段即可复用 openai_compat。协议差异无法由参数适配表达时才新增 LLMProvider backend，并补 factory 分派。模型品牌不是 backend 的充分依据。

契约底线：构造基类须提供 provider_name；实现 chat 和 get_default_model。默认 chat_stream 可退化为 chat 后整体输出，因此能运行不代表有 token 级流式。AgentRunner 实际使用 chat_stream_with_retry：分别验证非流式回退、真实增量拼接、完成 reason、工具参数累积和连接关闭。

LLMResponse 归一化 content、tool_calls、finish_reason、usage 和 provider 专属状态。ToolCallRequest 的 id 必须稳定，arguments 最终应为可处理的对象；部分 JSON 流不能直接执行。保留 reasoning/tool-call 的后端要求，不能把所有“兼容”供应商当成完全相同。ProviderSessionState 的历史兼容与失效由运行时处理，新增 backend 应明确自己持有的状态。

失败验证至少包括：401/403 不无限重试、瞬态503可恢复、配额耗尽区别于普通限流、流已输出后不无条件重放、取消关闭网络连接。用 fake HTTP/脚本响应测试这些分支，再发送最小真实请求验证供应商当前协议。

**设计解读：**统一对象使 Runner 可以复用流程，不能消除外部模型的语义差异。DeepSeek 在教材中只是实例；模型名与参数能力依当前官方资料复查。注册表里的固化目录也不是在线服务现状的保证。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/providers/base.py::LLMProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L623)
- [nanobot/providers/base.py::LLMResponse](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L554)
- [nanobot/providers/registry.py::ProviderSpec](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/registry.py#L35)
- [nanobot/providers/factory.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/factory.py)
- [tests/agent/test_runner_errors.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_errors.py)
