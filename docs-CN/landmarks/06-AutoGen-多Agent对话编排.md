---
title: "AutoGen：把多 Agent 应用表达成可编程对话"
aliases:
  - AutoGen 论文导读
tags:
  - ai-agent
  - landmark-readings
  - multi-agent
content_origin: original
content_status: validated
source_type: paper
source_title: "AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation"
source_url: https://arxiv.org/abs/2308.08155
source_version: arXiv v2
source_date: 2023-08-16
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/06-AutoGen-多Agent对话编排.md
translation_route: en/landmarks/06-autogen-multi-agent-conversation-programming
translation_default_route: zh-CN/landmarks/06-AutoGen-多Agent对话编排
---

# AutoGen：把多 Agent 应用表达成可编程对话

> [!info] 原始来源
> Qingyun Wu 等，2023：[AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation](https://arxiv.org/abs/2308.08155)，本页按 arXiv v2 阅读。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

## 一句话抓住它

AutoGen 把模型、工具、代码执行与人类输入统一包装成“可对话 Agent”，再用消息传递和回复规则编排它们的协作流程。

```mermaid
flowchart LR
    U["User Proxy：人类输入 / 代码执行"] <--> A["Assistant Agent：LLM 与工具"]
    A <--> R["Reviewer / Specialist"]
    R --> C["会话控制：轮次、自动回复、终止"]
    C --> U
```

## 两个核心概念

**Conversable Agent** 是带角色和能力的消息实体：它能收发消息，根据收到的内容执行动作或生成回复。能力可以来自 LLM、工具、代码执行、人类输入，或这些部分的组合。

**Conversation Programming** 则把应用开发拆成两步：先定义参与者的角色与能力，再定义参与者如何对话。控制既可以写在程序中，也可以由自然语言和模型行为参与，从而表达两人对话、群聊、层级委派或评审循环。

## 它改变了什么

这篇工作让“多 Agent”不再只是多个独立模型实例，而成为一种应用编排接口。开发者可以复用同一个 Agent 角色，在不同会话拓扑和终止规则中组合它；工具调用、代码执行与人工确认也能以消息交互的形式进入同一流程。

论文用数学、编程、问答、运筹和在线决策等示例展示框架的适用范围。这里的证据主要说明表达能力和若干应用效果，不应被读成“多 Agent 在所有任务上都优于单 Agent”。

## 设计多 Agent 时真正要问的事

1. 每个角色是否拥有不同信息、工具或判断标准？
2. 消息传递是否减少了复杂度，还是只是复制上下文？
3. 谁决定下一位发言者、何时停止、如何处理冲突？
4. 代码执行和外部操作在哪个信任边界发生？
5. 怎样把最终结果映射回可验收的任务状态？

> [!warning] 角色名不是能力隔离
> 给三个相同模型分别命名“规划者、执行者、评审者”，并不会自动产生独立证据或可靠制衡。真正的差异来自上下文、工具、权限、目标和评测标准。

## 今天仍然成立的工程原则

- 只有当角色分工能带来信息隔离、并行性或独立评审时，才增加 Agent。
- 消息必须有结构化任务状态，不能只靠自然语言猜测“做到哪了”。
- 终止条件、最大轮次与人工接管是会话协议的一部分。
- 代码执行 Agent 应使用最小权限和隔离环境。

## 与 MCP 的区别

AutoGen 重点是**应用内部的参与者与会话编排**；[[07-MCP-连接模型与外部系统的开放协议|MCP]] 重点是**模型应用与外部能力之间的协议边界**。一个回答“谁和谁协作”，另一个回答“怎样以统一方式连接资源与工具”。

## 读完后自测

- [ ] 能为两个 Agent 分别写出角色、上下文、工具、权限和终止条件。
- [ ] 能识别一个其实用单 Agent + 两个工具就足够的场景。
- [ ] 能说明独立评审需要什么证据，不能只看另一段模型意见。

上一篇：[[05-Voyager-自动课程与技能库|Voyager]] · 下一篇：[[07-MCP-连接模型与外部系统的开放协议|MCP 发布文章]] · 返回 [[index|里程碑原典目录]]
