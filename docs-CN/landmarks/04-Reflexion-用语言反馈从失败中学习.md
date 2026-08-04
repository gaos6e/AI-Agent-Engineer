---
title: "Reflexion：用语言反馈让 Agent 从失败中学习"
aliases:
  - Reflexion 导读
tags:
  - ai-agent
  - landmark-readings
  - reflection
content_origin: original
content_status: validated
source_type: paper
source_title: "Reflexion: Language Agents with Verbal Reinforcement Learning"
source_url: https://arxiv.org/abs/2303.11366
source_version: arXiv v4
source_date: 2023-03-20
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/04-Reflexion-用语言反馈从失败中学习.md
translation_route: en/landmarks/04-reflexion-learning-from-verbal-feedback
translation_default_route: zh-CN/landmarks/04-Reflexion-用语言反馈从失败中学习
---

# Reflexion：用语言反馈让 Agent 从失败中学习

> [!info] 原始来源
> Noah Shinn 等，2023：[Reflexion: Language Agents with Verbal Reinforcement Learning](https://arxiv.org/abs/2303.11366)，本页按 arXiv v4 阅读。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

## 一句话抓住它

Reflexion 不更新模型权重，而是把一次尝试的轨迹与反馈转成具体的语言反思，存入跨尝试记忆，让下一次行动能避开刚刚发生的错误。

```mermaid
flowchart LR
    A["Actor 产生行动或答案"] --> E["环境 / Evaluator 给出结果"]
    E --> R["Self-Reflection 解释失败与改进方向"]
    R --> M["情景记忆保存反思"]
    M --> A
```

## 三个角色怎样配合

- **Actor**：执行任务，可以采用 CoT、ReAct 或其他行动策略。
- **Evaluator**：把轨迹与任务结果转成成功/失败、分数或语言反馈。它可以来自外部测试，也可以由模型生成。
- **Self-Reflection**：结合轨迹、结果与既有记忆，写出下一次可操作的经验。

这里的“verbal reinforcement”不是传统强化学习的权重更新。变化发生在 Agent 下一轮看到的上下文里，因此更接近基于情景记忆的策略改写。

## 为什么它重要

早期 Agent 经常在一次任务中循环，却不会真正利用前一次失败。Reflexion 给出一个很轻的跨尝试学习接口：失败后不要只重跑，也不要只存下完整日志，而是形成短小、针对性的改进记录。

论文在顺序决策、编程与语言推理任务上测试了该框架，并比较不同反馈来源、反思方式和 Agent 类型。论文中的 HumanEval 结果曾显示明显提升，但它依赖当时的模型、生成与评测设置，应该作为方法证据而非今天的排行榜结论。

## 最容易被忽略的前提

反思只有在反馈可信时才有价值。单元测试失败、环境奖励和人工判断通常比模型凭感觉评价自己更接近真实状态。Evaluator 如果误判，反思会把错误解释写入长期上下文，下一轮可能更坚定地走错。

> [!warning] 反思不等于事实
> 把反思分成“环境已证实的事实”“对失败原因的推断”“下一次尝试建议”三部分，能避免 Agent 把自己的解释伪装成证据。

## 今天仍然成立的工程原则

- 失败后保存**压缩后的可执行经验**，不要无差别重放全部轨迹。
- 反思必须指向下一次能改变的动作、工具选择或检查步骤。
- 记忆要有容量、去重与过期策略，否则旧建议会相互冲突。
- 最终成功仍由外部验收决定，不能由反思文本宣布。

## 与相邻原典的区别

[[03-Generative-Agents-记忆反思与规划|Generative Agents]] 的反思用于形成长期人物认识；Reflexion 的反思更直接服务于下一次任务尝试；[[05-Voyager-自动课程与技能库|Voyager]] 则进一步把验证成功的行为保存成可执行代码技能。

## 读完后自测

- [ ] 能为 Actor、Evaluator 与 Self-Reflection 指定不同输入输出。
- [ ] 能举出一个“测试证据”和一个“失败原因推断”。
- [ ] 能设计反思记忆的最大条数与淘汰规则。

上一篇：[[03-Generative-Agents-记忆反思与规划|Generative Agents]] · 下一篇：[[05-Voyager-自动课程与技能库|Voyager]] · 返回 [[index|里程碑原典目录]]
