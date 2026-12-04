---
title: "一次 Turn 学习导航"
tags:
  - nanobot
  - AgentLoop
  - AgentRunner
  - Turn
lang: zh-CN
translation_key: examples/nanobot/03-一次Turn/00-一次Turn学习导航.md
translation_route: en/examples/nanobot/03-one-turn/00-index
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/00-一次Turn学习导航

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 主线：解释一次 Turn

已经会运行 plain 实验即可开始。**Turn 是一次入站消息的处理生命周期；模型请求是其中可重复的一个操作。** 两者不是一对一。

先用下面的正常路径建立地图，再依次读各篇。遇到不熟悉的恢复分支，先标记到后续参考，不阻断理解普通工具调用。

```mermaid
sequenceDiagram
    participant Coordinator as AgentLoop
    participant Runner as AgentRunner
    participant Model as Provider
    participant Tools as ToolRegistry
    Coordinator->>Coordinator: 入站 / restore / compact
    Coordinator->>Coordinator: command（可提前返回）
    Coordinator->>Coordinator: build（ContextBuilder）
    Coordinator->>Runner: AgentRunSpec + LLMRuntime
    Runner->>Model: 模型请求1
    Model-->>Runner: tool call
    Runner->>Tools: 校验并执行
    Tools-->>Runner: tool result
    Runner->>Model: 携结果发模型请求2
    Model-->>Runner: 最终回答
    Runner-->>Coordinator: AgentRunResult
    Coordinator->>Coordinator: save（Session）/ respond
```

图中将 ContextBuilder 与 Session 的调用收在 Loop 阶段内，便于先读核心回路；它们是独立对象，后续章节展开真实调用。

## 阅读与验证顺序

1. [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/01-消息、SessionKey与入口|消息与 Session Key]]：输入属于谁？
2. [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/02-AgentLoop状态机|Turn 阶段]]：Loop 何时恢复、命令分流和保存？运行 session。
3. [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/03-ContextBuilder与模型上下文|构建上下文]]：模型实际看到了什么？
4. [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/04-AgentRunner的模型工具循环|Runner 循环]]：为什么发生第二次请求？运行 tool。
5. [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/05-Tool注册、校验与执行|Tool 契约]]：谁阻止错误输入？运行 invalid。
6. [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/06-流式输出、错误与停止|流式、错误与停止]]：执行为何结束？运行 stream、retry、cancel。
7. [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/07-保存、响应与RuntimeEvent|保存与输出]]：哪些事实落盘，哪些只用于 UI？

**主线完成依据**：画出 plain 与 tool 两条时序，标注关键对象、等待点和两次请求之间新增的消息；从保存结果中指出 system prompt 为什么没有直接作为用户会话消息持久化。然后进入 Session 深入与只读 Tool 扩展。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/loop.py::AgentLoop._process_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1594)
- [nanobot/agent/runner.py::AgentRunner](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L141)
