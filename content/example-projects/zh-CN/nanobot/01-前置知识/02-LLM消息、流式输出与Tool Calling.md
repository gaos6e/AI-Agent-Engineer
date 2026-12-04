---
title: "LLM 消息、流式输出与 Tool Calling"
tags:
  - nanobot
  - LLM
  - ToolCalling
  - 前置知识
lang: zh-CN
translation_key: examples/nanobot/01-前置知识/02-LLM消息、流式输出与Tool Calling.md
translation_route: en/examples/nanobot/01-prerequisites/02-llm-messages-streaming-and-tool-calling
translation_default_route: zh-CN/examples/nanobot/01-前置知识/02-LLM消息、流式输出与Tool-Calling

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 消息、流式输出与 Tool Calling

Agent 的最小机制是：程序把消息和可用工具描述交给模型；模型返回文字或工具调用请求；程序校验并执行工具，把结果交回模型。是否使用工具由模型响应与运行策略共同决定，工具执行仍由 Python 代码负责。

## 一次工具调用跨越两次模型请求

```text
请求 1：system + user("计算 abc 的字符数") + 工具 schema
响应 1：assistant(tool_calls=[id=call-1, name=count_text, arguments={text: abc}])
本地执行：count_text(text="abc") → {characters: 3}
请求 2：原消息 + assistant(tool_calls) + tool(tool_call_id=call-1, content=结果)
响应 2：assistant("3 个字符")
```

这描述通用 Chat Completions 风格的对话。Provider 可能把它转换为 Anthropic、Responses 等协议，不能假设线上 payload 永远是这组字典。`tool_call_id` 把结果绑定到提出它的调用；多次调用不能只按工具名配对。

tool schema 描述工具名、用途和参数结构。它既帮助模型生成输入，也用于本地校验；它不自动授予访问权限。模型返回的字符串参数可能是合法 JSON，也可能损坏或不是 object，程序必须在执行前拒绝不合法输入。

## 响应中的几个字段

在 nanobot 中，Provider 归一化为 `LLMResponse`，工具调用为 `ToolCallRequest`。`has_tool_calls` 只表示列表非空；`should_execute_tools` 还要求 `finish_reason` 属于 `tool_calls`、`function_call` 或 `stop`。带工具列表的拒绝、过滤或错误响应不会因此执行工具。

`finish_reason="length"` 表示输出预算等终止原因，不等于一个可信的完整答案。工具执行失败可作为带错误语义的 tool result 回到模型；它与网络请求失败属于不同层。

## 流式显示与最终结果

流式接口先给出增量，再给出完整响应对象。显示的文字块、thinking/reasoning 块、工具增量和最终结果需要区分。一个 Turn 可以先输出说明、执行工具、再开始另一段输出；把所有增量简单拼接到 Session 会造成重复或不合法的回放。

先不学习 reasoning 的供应商细节。能解释“显示正在输出”与“本轮已经完成”不同即可。后面[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/06-流式输出、错误与停止|流式与停止]]讨论恢复边界。

**验证理解：**运行 tool 和 invalid 实验，指出第二次 request 中新增的 assistant/tool 消息；解释为什么 invalid 的工具主体没有执行。然后进入[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/02-运行与源码地图/00-运行与源码地图|环境准备]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/providers/base.py::LLMResponse](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L554)
- [nanobot/providers/base.py::ToolCallRequest](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L64)
- [nanobot/agent/tools/registry.py::ToolRegistry.prepare_call](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L110)
