---
title: "Effective Context Engineering：管理 Agent 的有限注意力"
aliases:
  - Effective Context Engineering 导读
tags:
  - ai-agent
  - landmark-readings
  - context-engineering
content_origin: original
content_status: validated
source_type: official-article
source_title: Effective context engineering for AI agents
source_url: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
source_version: web article
source_date: 2025-09-29
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/11-Effective-Context-Engineering-管理有限注意力.md
translation_route: en/landmarks/11-effective-context-engineering-managing-limited-attention
translation_default_route: zh-CN/landmarks/11-Effective-Context-Engineering-管理有限注意力
---

# Effective Context Engineering：管理 Agent 的有限注意力

> [!info] 原始来源
> Anthropic Applied AI 团队，2025-09-29：[Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)。
>
> 本页是原创学习导读，不含原文复刻；文章版权与完整内容以原始来源为准。

## 一句话抓住它

上下文工程不是把更多材料塞进窗口，而是在每一次模型推理前，从指令、工具、示例、历史和外部数据中选择**最小但足够的高信号信息集**。

```mermaid
flowchart TD
    U["可能相关的信息宇宙"] --> C["选择与整理"]
    C --> W["当前 Context Window"]
    W --> A["模型行动"]
    A --> N["新观察、工具结果与笔记"]
    N --> U
    W -->|"接近上限"| P["Compaction / 清理工具结果"]
    P --> W
```

## 为什么 Prompt Engineering 不够

Prompt Engineering 主要关注指令怎样写；长期 Agent 的上下文还包含工具定义、MCP 能力、检索结果、消息历史、执行日志、计划和记忆。Agent 每运行一轮，候选信息都在增长，工程问题因此变成持续筛选，而不是一次性写好提示词。

文章把上下文视为有限注意力预算。窗口变长并不意味着每个 token 都能被同样准确地使用；冗余、冲突和低信号结果会让模型失焦。因此“最小”不是越短越好，而是没有与任务无关的负担，同时保留完成任务所需的约束和证据。

## 四类实用策略

1. **写清核心上下文**：系统指令保持合适抽象层级，工具边界明确，示例选择典型而非穷举边缘情况。
2. **Just-in-time 检索**：先提供文件路径、查询或链接等轻量索引，让 Agent 需要时再展开原文。
3. **长期任务压缩**：通过 compaction 保留目标、决策、未解决问题和近期工作，清除已过时的原始工具输出。
4. **外部化与隔离**：把进度写入结构化笔记；让专门子任务在独立上下文中探索，只返回压缩结果。

## 选择策略的判断

| 问题 | 优先方法 |
| --- | --- |
| 需要保持连续对话，但窗口快满 | Compaction |
| 有明确里程碑，需要跨会话继续 | 结构化笔记 |
| 多条探索线彼此独立且输出很长 | 隔离上下文后汇总 |
| 数据巨大但只需局部证据 | Just-in-time 检索 |

> [!warning] 压缩会丢信息
> 先保证召回，再逐步去除冗余；摘要应保留已验证事实、重要决策、未解决风险和证据位置。不要把模型的推断在压缩时升级成事实。

## 今天仍然成立的工程原则

- 原始证据留在外部存储，Context 只放当前需要的视图与指针。
- 工具输出应支持分页、过滤、摘要和按需展开。
- 每次压缩后做连续性检查：目标、当前状态、下一步和阻塞项是否都还在。
- 用任务成功率与失败类型评测上下文策略，而不是只统计 token 数。

## 与记忆原典的区别

[[03-Generative-Agents-记忆反思与规划|Generative Agents]] 研究什么经历值得长期保存与检索；本文把范围扩大到一次推理时所有可能进入模型的内容。记忆是上下文来源之一，不等于上下文本身。

## 读完后自测

- [ ] 能把一份巨型说明拆成入口地图与按需展开的资料。
- [ ] 能列出 compaction 必须保留的四类信息。
- [ ] 能设计一个比较“预先塞满”和“按需检索”的任务实验。

上一篇：[[10-Building-Effective-Agents-从工作流到Agent|Building Effective Agents]] · 下一篇：[[12-Harness-Engineering-为编码Agent设计环境|Harness Engineering]] · 返回 [[index|里程碑原典目录]]
