---
title: "SWE-agent：Agent-Computer Interface 为什么会改变表现"
aliases:
  - SWE-agent 论文导读
  - ACI 导读
tags:
  - ai-agent
  - landmark-readings
  - coding-agent
content_origin: original
content_status: validated
source_type: paper
source_title: "SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering"
source_url: https://arxiv.org/abs/2405.15793
source_version: arXiv v3
source_date: 2024-05-06
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/09-SWE-agent-Agent计算机接口.md
translation_route: en/landmarks/09-swe-agent-agent-computer-interfaces
translation_default_route: zh-CN/landmarks/09-SWE-agent-Agent计算机接口
---

# SWE-agent：Agent-Computer Interface 为什么会改变表现

> [!info] 原始来源
> John Yang 等，2024：[SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering](https://arxiv.org/abs/2405.15793)，本页按 arXiv v3 阅读。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

## 一句话抓住它

SWE-agent 的核心贡献不是又做了一个编码 Agent，而是把模型视为一种新的计算机用户：它需要专门设计的命令、反馈格式和编辑约束，这个 **Agent-Computer Interface（ACI）** 本身会显著影响任务表现。

```mermaid
flowchart LR
    M["LM Agent"] <--> A["ACI：搜索、查看、编辑、执行"]
    A <--> C["代码仓库与终端"]
    C --> F["紧凑、明确、可恢复的反馈"]
    F --> M
```

## ACI 包含什么

ACI 是 Agent 与计算机之间的抽象层，既包括可用命令，也包括环境如何返回信息。对编码任务，它需要支持：定位文件和符号、在可控范围内查看内容、精确编辑、运行测试，以及在操作无效时返回模型容易修正的错误。

人类使用 IDE 是因为原始文件系统和 Shell 不足以高效表达所有意图；模型也有自己的能力与限制。适合人的视觉界面未必适合文本模型，普通 Shell 的长输出、静默失败和脆弱编辑命令也会浪费上下文。

## 论文怎样给出证据

作者在 SWE-bench 和 HumanEvalFix 上评测系统，并对 ACI 设计做消融。论文报告，使用 GPT-4 Turbo 的 SWE-agent 在当时 SWE-bench 全集上解决约 12.5% 的任务；在一个 300 题子集的消融中，定制 ACI 相比只用默认 Shell 的基线多解决约 10.7 个百分点。论文还用另一模型测试了接口的可迁移性。

这些结果支持“接口设计能在不改模型权重的情况下改变表现”。它们不表示该历史实现或百分比仍代表今天的最好水平。

## 好 ACI 的四个特征

1. **操作明确**：命令名、参数与作用范围容易选择。
2. **反馈紧凑**：返回完成下一步所需的信息，而不是无边界日志。
3. **错误可恢复**：无效编辑要解释失败原因，并保留仓库可继续操作。
4. **状态可验证**：Agent 能主动运行测试、查看 diff 和确认最终行为。

> [!warning] 工具越多不一定越好
> 重叠命令会制造选择歧义；输出过长会挤占上下文；隐式副作用会让 Agent 无法建立可靠状态模型。ACI 优化的是任务可操作性，不是功能数量。

## 今天仍然成立的工程原则

- 为 Agent 返回结构化摘要，同时保留按需展开原始证据的路径。
- 编辑工具应限制作用范围，并在失败时保持原文件不变。
- 让测试、lint、构建、diff 与运行日志成为 Agent 可直接调用的反馈面。
- ACI 变化也要做回归评测，因为“工具重命名”可能就是行为变更。

## 从 ACI 到 Harness

ACI 主要聚焦 Agent 与计算机交互的即时界面；[[12-Harness-Engineering-为编码Agent设计环境|Harness Engineering]] 把范围扩展到仓库知识、架构约束、CI、可观测性和持续清理。ACI 是 Harness 的关键组成部分，但不是全部。

## 读完后自测

- [ ] 能比较默认 Shell 输出与 Agent 友好反馈的差别。
- [ ] 能为文件编辑工具定义成功、失败与回滚语义。
- [ ] 能设计一个只改变 ACI、不改变模型的对照实验。

上一篇：[[08-SWE-bench-用真实Issue评测编码Agent|SWE-bench]] · 下一篇：[[10-Building-Effective-Agents-从工作流到Agent|Building Effective Agents]] · 返回 [[index|里程碑原典目录]]
