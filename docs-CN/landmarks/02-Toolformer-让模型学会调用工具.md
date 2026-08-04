---
title: "Toolformer：让模型从数据中学会何时调用工具"
aliases:
  - Toolformer 导读
tags:
  - ai-agent
  - landmark-readings
  - tool-use
content_origin: original
content_status: validated
source_type: paper
source_title: "Toolformer: Language Models Can Teach Themselves to Use Tools"
source_url: https://arxiv.org/abs/2302.04761
source_version: arXiv v1
source_date: 2023-02-09
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/02-Toolformer-让模型学会调用工具.md
translation_route: en/landmarks/02-toolformer-learning-when-to-call-tools
translation_default_route: zh-CN/landmarks/02-Toolformer-让模型学会调用工具
---

# Toolformer：让模型从数据中学会何时调用工具

> [!info] 原始来源
> Timo Schick 等，2023：[Toolformer: Language Models Can Teach Themselves to Use Tools](https://arxiv.org/abs/2302.04761)，本页按 arXiv v1 阅读。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

## 一句话抓住它

Toolformer 研究的不是运行时如何写一个工具循环，而是怎样用少量 API 示例自动生成训练数据，让语言模型学会**何时调用、调用什么、传什么参数，以及怎样继续使用返回结果**。

```mermaid
flowchart LR
    D["普通文本数据"] --> S["模型采样候选 API 调用"]
    S --> X["执行 API，取得结果"]
    X --> G["比较有无调用时的后续预测损失"]
    G -->|"调用确实有帮助"| K["保留标注样本"]
    G -->|"帮助不足"| R["丢弃"]
    K --> F["继续训练模型"]
```

## 关键机制

作者先为计算器、问答、搜索、翻译和日历等 API 写少量示范。基础模型在大量普通文本中采样可能插入 API 调用的位置与参数，系统执行这些调用，再判断加入“调用 + 结果”后，模型预测后续文本的损失是否明显降低。只有真正带来预测收益的调用才进入训练集。

这个过滤步骤很重要：模型不是把所有可调用位置都当成正例，而是用自己的语言建模信号筛掉无益调用。最终训练目标仍是语言建模，只是文本中多了可被模型学习的 API 片段。

## 它为何是里程碑

此前“工具使用”常被写成外部规则：程序决定什么时候查询，再把结果塞给模型。Toolformer 把调用决策变成模型可学习行为，并同时覆盖工具选择、时机、参数与结果使用。这条思想后来与结构化 Function Calling、工具微调和合成轨迹数据形成了同一条技术谱系。

## 证据与限制

论文报告，经过训练的模型在若干零样本任务上受益，同时没有明显牺牲通用语言建模能力。但它使用的是固定 API 集合、专门的文本标记与离线训练流程；工具执行结果还被要求能表示成单段文本。

> [!warning] 不要把它等同于今天的 Tool Calling
> 现代 Agent 还需要 JSON Schema 校验、权限、超时、幂等、并发、错误语义和不可信结果处理。Toolformer 说明“调用行为可以学习”，没有替工程运行时解决这些问题。

## 今天仍然成立的工程原则

- 工具样本的价值不在数量，而在调用是否让后续任务更容易完成。
- 负例很重要：模型也要学会**不调用**无益工具。
- 工具描述、参数和返回值必须稳定，否则训练信号与运行时契约会漂移。
- 评测应同时检查任务结果、误调用率和调用成本。

## 与 ReAct 的区别

[[01-ReAct-推理与行动闭环|ReAct]] 主要展示运行时的推理—行动轨迹；Toolformer 主要展示如何从数据与训练中获得工具使用行为。一个偏 Agent Loop，一个偏模型能力获取，两者可以组合，但不能互相替代。

## 读完后自测

- [ ] 能解释候选调用为什么需要执行后再过滤。
- [ ] 能设计一个“调用有帮助”与“调用无帮助”的样本对。
- [ ] 能列出训练得到的工具选择与生产运行时之间还缺哪些安全层。

上一篇：[[01-ReAct-推理与行动闭环|ReAct]] · 下一篇：[[03-Generative-Agents-记忆反思与规划|Generative Agents]] · 返回 [[index|里程碑原典目录]]
