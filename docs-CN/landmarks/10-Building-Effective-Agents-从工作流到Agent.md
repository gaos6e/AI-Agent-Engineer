---
title: "Building Effective Agents：从可组合工作流到自主 Agent"
aliases:
  - Building Effective Agents 导读
tags:
  - ai-agent
  - landmark-readings
  - agent-design
content_origin: original
content_status: validated
source_type: official-article
source_title: Building effective agents
source_url: https://www.anthropic.com/engineering/building-effective-agents
source_version: web article
source_date: 2024-12-19
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/10-Building-Effective-Agents-从工作流到Agent.md
translation_route: en/landmarks/10-building-effective-agents-workflows-to-agents
translation_default_route: zh-CN/landmarks/10-Building-Effective-Agents-从工作流到Agent
---

# Building Effective Agents：从可组合工作流到自主 Agent

> [!info] 原始来源
> Anthropic，2024-12-19：[Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)。
>
> 本页是原创学习导读，不含原文复刻；文章版权与完整内容以原始来源为准。

## 一句话抓住它

这篇文章把 Agent 工程从“选哪个框架”拉回任务结构：先用增强 LLM 和固定工作流解决问题，只有当任务真的需要模型动态决定步骤时，才增加自主 Agent。

## 先分清 workflow 与 agent

- **Workflow**：模型和工具沿预先定义的代码路径运行，步骤与控制流大体由开发者决定。
- **Agent**：模型根据当前状态动态决定过程与工具使用，直到完成、暂停或触发停止条件。

两者都属于 agentic system，但可预测性、成本、延迟和失败方式不同。固定任务并不会因为改叫 Agent 就更好。

```mermaid
flowchart LR
    L["Augmented LLM：检索 + 工具 + 记忆"] --> P["Prompt Chaining"]
    L --> R["Routing"]
    L --> X["Parallelization"]
    L --> O["Orchestrator–Workers"]
    L --> E["Evaluator–Optimizer"]
    L --> A["Autonomous Agent"]
```

## 六种结构怎样选择

| 结构 | 适合什么情况 | 主要代价 |
| --- | --- | --- |
| Prompt Chaining | 任务能稳定拆成固定步骤 | 延迟增加，前一步错误会传递 |
| Routing | 输入存在清晰类别 | 路由误判会送进错误流程 |
| Parallelization | 子任务独立，或需要多次投票 | 成本上升，需要可靠聚合 |
| Orchestrator–Workers | 子任务数量和内容无法预先确定 | 委派、重复与合并更难诊断 |
| Evaluator–Optimizer | 有清晰标准，迭代确实能改进 | 评审器可能偏置或循环 |
| Agent | 路径开放，模型需根据反馈自主选择 | 延迟、成本与错误累积最高 |

文章强调的基础块是增强 LLM：模型能访问检索、工具与记忆，而且这些能力要有清楚、易用的接口。复杂结构只是对这个基础块的组合。

## 最重要的决策原则

先问单次模型调用加检索是否够用；不够时再看固定 workflow；只有固定路径无法覆盖真实任务变化时，才让模型掌握更多控制权。自主性是成本与灵活性的交换，不是成熟度等级。

> [!warning] 简单不等于少做验证
> 即使只有一个模型调用，也要校验输入、输出与权限。即使使用自主 Agent，也要有环境真值、最大步数、检查点、人工介入和明确终止条件。

## 今天仍然成立的工程原则

- 直接理解模型 API、工具与控制流，不让框架隐藏关键行为。
- 为任务选择最小够用结构，并用真实失败证明何时需要升级。
- Agent 每一步都要从环境获得可验证反馈。
- 复杂度评估必须包括成本、延迟、可诊断性和恢复难度。

## 与其他原典的连接

[[01-ReAct-推理与行动闭环|ReAct]] 给出通用行动闭环；[[06-AutoGen-多Agent对话编排|AutoGen]] 展示会话编排；本文提供何时选择这些结构的工程地图。后面的 [[11-Effective-Context-Engineering-管理有限注意力|Context Engineering]] 与 [[12-Harness-Engineering-为编码Agent设计环境|Harness Engineering]] 则解释复杂 Agent 怎样长期保持有效。

## 读完后自测

- [ ] 能把一个需求分别写成单次调用、workflow 和 agent 三个版本。
- [ ] 能说明选择更复杂版本的可观测证据。
- [ ] 能为自主循环写出最大步数、外部成功条件与人工检查点。

上一篇：[[09-SWE-agent-Agent计算机接口|SWE-agent]] · 下一篇：[[11-Effective-Context-Engineering-管理有限注意力|Effective Context Engineering]] · 返回 [[index|里程碑原典目录]]
