---
title: "AgentRunner 的模型—工具循环"
tags:
  - nanobot
  - AgentRunner
  - ToolCalling
lang: zh-CN
translation_key: examples/nanobot/03-一次Turn/04-AgentRunner的模型工具循环.md
translation_route: en/examples/nanobot/03-one-turn/04-agentrunner-model-tool-loop
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/04-AgentRunner的模型工具循环
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# AgentRunner：为什么模型会被调用多次

运行 tool 情形再读本页。第一轮返回 `count_text`，第二轮收到它的结果并回答。Runner 是把这个循环落实为可观察代码的地方；它不负责 Channel 的最终投递。

## 一次运行的契约

`AgentRunSpec` 持有 tools、runtime、max_iterations、max_tool_result_chars，以及两种输入方式之一：`initial_messages`，或 `transcript_input + transcript_builder`。两种方式不能混用。初学实验用第一种；完整 Loop 使用结构化输入以支持摘要与边界治理。

`LLMRuntime` 是冻结的选择快照，包含 provider、model、generation、context_window_tokens、可选 model_preset。Provider 对象本身仍可有状态；冻结快照不等于整个 Provider 深度不可变。本次运行应读 `spec.runtime`，不在每次请求时重新读可变的全局选择。

`AgentRunResult` 返回 final_content、messages、tools_used、usage/round_usages、stop_reason 等，还可带 provider_state 和 summary_checkpoint。它把“发生了什么”交回 Loop，由 Loop决定保存和投递。

## 正常循环，按数据追踪

1. 构建初始 transcript；调用 before_run hook。
2. 每轮 before_iteration；`_request_model()` 通过 ContextGovernor 准备预算与 provider context。
3. 接收归一化响应，累计本轮用量，分开 reasoning 与答案内容。
4. 若 `should_execute_tools`，先追加 assistant tool_calls，再执行工具，按 call ID 追加 tool results；checkpoint 分别记录 awaiting_tools 与 tools_completed。
5. 在指定边界处理 pending 注入，继续下一次请求。
6. 若是完整回答，追加最终 assistant 并返回；错误、length、空响应或迭代预算进入各自恢复/停止分支。

这是正常路径的教学归纳，不是可替换源码的伪实现。当前请求即使没有显示流式增量，仍调用 `chat_stream_with_retry()`；是否向用户展示由 hook 与表面决定。不能再沿用旧教材“非流式一定调用 chat_with_retry”的断点。

Hook 可以观察 iteration、工具和输出，但修改行为需要尊重 hook 错误策略与资源所有权。`checkpoint_callback` 用于记录进度，不代表工具副作用具备 exactly-once 保证。

**完成依据：**对 tool 的 requests[0]/requests[1] 写出差集；解释结果 ID 与为什么 max_iterations 不是网络重试次数。然后读[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/05-Tool注册、校验与执行|Tool 校验与执行]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/runner.py::AgentRunSpec](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L89)
- [nanobot/utils/llm_runtime.py::LLMRuntime](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/utils/llm_runtime.py#L15)
- [nanobot/agent/runner.py::AgentRunner.run](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L308)
- [nanobot/agent/runner.py::AgentRunner._request_model](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L865)
- [tests/agent/test_runner_runtime_identity.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_runtime_identity.py)
