---
title: "Generative Agents：用记忆、反思与规划维持长期一致性"
aliases:
  - Generative Agents 导读
tags:
  - ai-agent
  - landmark-readings
  - memory
content_origin: original
content_status: validated
source_type: paper
source_title: "Generative Agents: Interactive Simulacra of Human Behavior"
source_url: https://arxiv.org/abs/2304.03442
source_version: arXiv v2
source_date: 2023-04-07
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/03-Generative-Agents-记忆反思与规划.md
translation_route: en/landmarks/03-generative-agents-memory-reflection-and-planning
translation_default_route: zh-CN/landmarks/03-Generative-Agents-记忆反思与规划
---

# Generative Agents：用记忆、反思与规划维持长期一致性

> [!info] 原始来源
> Joon Sung Park 等，UIST 2023：[Generative Agents: Interactive Simulacra of Human Behavior](https://arxiv.org/abs/2304.03442)，本页按 arXiv v2 阅读。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

## 一句话抓住它

这篇论文把一次性对话扩展成长期生活轨迹：Agent 持续记录经历，按**相关性、近期性与重要性**检索记忆，周期性形成更高层反思，再据此制定和调整计划。

```mermaid
flowchart TD
    E["环境事件与对话"] --> M["Memory Stream：自然语言经历"]
    M --> R["检索：相关性 + 近期性 + 重要性"]
    M --> F["Reflection：从多条经历形成高层认识"]
    F --> M
    R --> P["Planning：从日计划分解到当前行动"]
    P --> A["行动与交流"]
    A --> E
```

## 论文做了什么

作者在一个类似生活模拟游戏的小镇中放入 25 个 Agent。每个 Agent 从一段人物设定开始，随后把观察、对话、计划和反思写入记忆流。系统不是把全部历史塞进上下文，而是在决策前检索当下最有用的记录。

反思层会从多条具体记忆中提炼更高层结论，例如对某个人的看法或自己长期关注的主题；规划层先生成较粗的日程，再递归细化到更短时间片。反思和计划也会重新进入记忆流，影响后续行为。

论文最著名的演示是：只给一个角色植入举办聚会的初始意图，信息经过对话传播，多个角色记住邀请并在合适时间聚集。它展示的是系统组件共同形成的长链行为，不是证明 Agent 拥有人类式意图。

## 证据该怎么看

作者既做了组件消融，也用自然语言访谈方式检查角色是否能记住、计划、反应和保持设定。论文报告记忆、反思与规划都对“可信行为”评分有贡献，同时也记录了失败来源：相关记忆没被检索到、模型给记忆添加了不存在的细节，以及说话方式过度正式。

> [!warning] “像人”不是“等于人”
> 论文的目标是交互系统中的 believability。它不能证明模拟结果可直接代表真实社会，也不能把涌现叙事当成因果社会科学结论。作者还专门讨论了寄生关系、深度伪造和定向说服等风险。

## 今天仍然成立的工程原则

- 长期记忆不是“存下所有文本”，而是记录、索引、检索和更新的完整系统。
- 具体事件与高层总结要分层保存，并能追溯总结依据。
- 计划必须允许被新观察打断和重排。
- 记忆检索失败和记忆内容被模型润色，是两个不同的故障类型。

## 与后续工作的关系

[[04-Reflexion-用语言反馈从失败中学习|Reflexion]] 把记忆用于跨尝试纠错；[[05-Voyager-自动课程与技能库|Voyager]] 则把成功经验保存成可执行技能。Generative Agents 更关注角色长期一致性与社会互动，三者的“记忆”对象并不相同。

## 读完后自测

- [ ] 能解释相关性、近期性和重要性各自补什么缺口。
- [ ] 能区分原始经历、反思和计划三类记录。
- [ ] 能为记忆摘要设计一条回链到原始证据的规则。

上一篇：[[02-Toolformer-让模型学会调用工具|Toolformer]] · 下一篇：[[04-Reflexion-用语言反馈从失败中学习|Reflexion]] · 返回 [[index|里程碑原典目录]]
