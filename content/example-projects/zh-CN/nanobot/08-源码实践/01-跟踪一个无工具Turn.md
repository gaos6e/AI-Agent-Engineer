---
title: "跟踪一个无工具 Turn"
tags:
  - nanobot
  - 源码实践
  - AgentLoop
  - 调试
lang: zh-CN
translation_key: examples/nanobot/08-源码实践/01-跟踪一个无工具Turn.md
translation_route: en/examples/nanobot/08-source-practice/01-trace-a-tool-free-turn
translation_default_route: zh-CN/examples/nanobot/08-源码实践/01-跟踪一个无工具Turn
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 练习1：一次请求和一次 Turn 的区别

**目标：**先观察最小 Runner，再把它放回完整 Loop，避免一开始追数千行分支。前置：会解释 user/assistant 和 await。

```powershell
python (Join-Path $nbExamples "offline_lab.py") --scenario plain
python (Join-Path $nbExamples "offline_lab.py") --scenario session
```

先预测 plain 的 requests 数量和 transcript 最后两种 role。观察应是一份请求、最终 assistant、stop_reason=completed，无 tool message。定位 ScriptedProvider.chat、AgentRunner.run/_request_model；输出文本是假的，但控制流是真实 Runner。

session 情形每轮经真实 AgentLoop，日志可看到 restore → compact → command → build → run → save → respond。把对应七个 handler 标到图上；检查 `_dispatch_command` 为什么能提前返回，解释命令路径不一定请求模型。不要从“plain实验”宣称已经执行完整 Turn 七阶段。

用 [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/01-前置知识/03-源码阅读与调试最低要求|调试方法]]在 `_request_model` 入口查看 messages 和 spec.runtime.model。在 plain 的 initial_messages 中改 user 内容，观察请求变化，回答为什么 scripted 最终答案仍不变。这是区分“输入进入模型”与“模型产生响应”的关键证据边界。

**完成依据：**一张职责图；plain 一次请求的输出；完整 Loop 七阶段的日志证据；解释上述输入修改。卡住时先核对当前解释器和版本。下一步做 [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/08-源码实践/02-跟踪ToolCall与Session|工具与历史对照]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/loop.py::AgentLoop._process_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1594)
- [nanobot/agent/runner.py::AgentRunner._request_model](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L865)
