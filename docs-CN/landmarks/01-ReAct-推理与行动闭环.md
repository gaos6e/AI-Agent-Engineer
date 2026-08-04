---
title: "ReAct：把推理与行动接成环境反馈闭环"
aliases:
  - ReAct 导读
tags:
  - ai-agent
  - landmark-readings
  - agent-loop
content_origin: original
content_status: validated
source_type: paper
source_title: "ReAct: Synergizing Reasoning and Acting in Language Models"
source_url: https://arxiv.org/abs/2210.03629
source_version: arXiv v3
source_date: 2022-10-06
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/01-ReAct-推理与行动闭环.md
translation_route: en/landmarks/01-react-reasoning-and-acting-loop
translation_default_route: zh-CN/landmarks/01-ReAct-推理与行动闭环
---

# ReAct：把推理与行动接成环境反馈闭环

> [!info] 原始来源
> Shunyu Yao 等，2022 年提交、2023 年发布 ICLR 版本：[ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629)，本页按 arXiv v3 阅读。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

## 一句话抓住它

ReAct 的关键不是“让模型多想几步”，而是让模型交替产生**内部使用的语言步骤**与**会改变外部环境的动作**，再把环境返回的观察放回下一轮决策。

```mermaid
flowchart LR
    Q["任务"] --> T["Thought：整理目标与当前证据"]
    T --> A["Action：搜索、调用工具或操作环境"]
    A --> O["Observation：环境返回事实或状态"]
    O --> T
    T --> F["Finish：给出答案或结束任务"]
```

## 它解决了什么

当时常见的两条路线各有缺口：只做 Chain-of-Thought 时，推理只能依赖模型已有知识，早期错误可能一路传播；只预测动作时，模型又缺少显式的任务分解、进度记录和异常处理空间。ReAct 把两者放进一条轨迹，使“为了行动而推理”和“为了推理而行动”同时发生。

论文把语言也视为扩展动作空间的一部分。Thought 不直接改变环境，却会更新后续决策所依据的上下文；Action 会触发 Wikipedia API、文本游戏或网页环境，并得到 Observation。这个结构后来成为许多工具型 Agent Loop 的直观原型。

## 证据该怎么看

作者在 HotpotQA、FEVER、ALFWorld 和 WebShop 上比较了只推理、只行动和 ReAct 等设置。论文报告：在两个交互决策任务上，少样本 ReAct 相比当时的模仿学习或强化学习基线取得明显成功率提升；在知识任务中，外部检索可以缓解纯内部推理的事实幻觉，但 ReAct 与 CoT 的组合有时优于单独使用 ReAct。

> [!warning] 结果边界
> 这些数字来自特定模型、提示、工具和 2022 年前后的基准。它们证明“交替推理与行动”在这些设置中有价值，不证明任何现代模型都应暴露完整思维文本，也不证明轨迹文字就是模型真实的内部推理。

## 今天仍然成立的工程原则

- 每个动作之后都要把**真实环境反馈**送回决策循环。
- 轨迹应区分模型提出的判断、工具返回的事实和最终结论。
- 推理不必每一步都很长；决策密集任务中，稀疏而及时的计划更新可能更有效。
- 失败轨迹应可诊断：是工具选错、参数错、观察不足，还是结束条件错。

## 常见误解

1. **ReAct 等于某一种固定提示模板。** 更持久的贡献是闭环结构，不是 `Thought/Action/Observation` 这三个字符串。
2. **有 Thought 就更可靠。** 如果观察不可信、工具结果没校验或停止条件错误，写得再完整也会失败。
3. **ReAct 已经包含长期学习。** 它主要处理一次任务轨迹；跨任务记忆和技能积累要看 [[04-Reflexion-用语言反馈从失败中学习|Reflexion]] 与 [[05-Voyager-自动课程与技能库|Voyager]]。

## 读完后自测

- [ ] 能画出任务、Thought、Action、Observation 与 Finish 的数据流。
- [ ] 能说明“环境证据”和“模型判断”为何必须分开。
- [ ] 能为自己的 Agent 写出一个最大步数、成功条件和失败条件。

下一篇：[[02-Toolformer-让模型学会调用工具|Toolformer：让模型学会调用工具]] · 返回 [[index|里程碑原典目录]]
