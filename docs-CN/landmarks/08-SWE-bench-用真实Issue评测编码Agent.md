---
title: "SWE-bench：用真实 Issue、补丁与测试评测编码 Agent"
aliases:
  - SWE-bench 论文导读
tags:
  - ai-agent
  - landmark-readings
  - evaluation
content_origin: original
content_status: validated
source_type: paper
source_title: "SWE-bench: Can Language Models Resolve Real-World GitHub Issues?"
source_url: https://arxiv.org/abs/2310.06770
source_version: arXiv v3
source_date: 2023-10-10
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/08-SWE-bench-用真实Issue评测编码Agent.md
translation_route: en/landmarks/08-swe-bench-real-issues-patches-and-tests
translation_default_route: zh-CN/landmarks/08-SWE-bench-用真实Issue评测编码Agent
---

# SWE-bench：用真实 Issue、补丁与测试评测编码 Agent

> [!info] 原始来源
> Carlos E. Jimenez 等，ICLR 2024：[SWE-bench: Can Language Models Resolve Real-World GitHub Issues?](https://arxiv.org/abs/2310.06770)，本页按 arXiv v3 阅读。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

## 一句话抓住它

SWE-bench 把编码能力从短函数生成推进到真实仓库维护：给模型一个历史 Issue 和对应版本的代码库，让它修改多个文件，最后用真实测试判断补丁是否解决问题且没有破坏既有行为。

```mermaid
flowchart LR
    I["真实 GitHub Issue"] --> R["固定到问题发生时的仓库版本"]
    R --> A["Agent 阅读、搜索并修改代码"]
    A --> P["候选补丁"]
    P --> T["FAIL_TO_PASS + PASS_TO_PASS 测试"]
    T --> S["Resolved / Not resolved"]
```

## 基准怎样构建

作者从真实 Pull Request 出发，筛选那些明确解决 Issue、贡献测试、能够安装并通过执行检查的任务。论文 v3 描述的完整集合包含 2,294 个问题，来自 12 个流行 Python 仓库。每个任务把问题描述、特定提交的代码库和从真实修复中提取的测试关系绑定在一起。

评测的关键不是候选补丁是否长得像维护者的补丁，而是它是否让原本应失败的测试通过，同时保留原本应通过的测试。这把“生成看起来合理的代码”变成“恢复可执行行为合同”。

## 为什么它是转折点

真实 Issue 经常要求跨函数、跨类、跨文件追踪因果；仓库上下文远大于单次提示，模型还要会搜索、编辑、运行和诊断。SWE-bench 因而不只测语言模型，也间接推动了检索、工具接口、执行环境与 Agent Harness 的发展。

论文早期基线的解决率很低，说明当时模型即使能写局部代码，也很难独立完成真实维护任务。这个历史结论比某个具体百分比更重要。

> [!warning] 排行榜数字需要版本上下文
> 后续出现了 Lite、Verified 等子集，题目清洗、评测 Harness、模型和 Agent 配置也持续变化。比较结果时必须同时写清数据集变体、版本、是否使用公开测试、采样预算和评测脚本，不能只抄一个 resolve rate。

## 今天仍然成立的工程原则

- 任务要固定仓库版本、依赖与测试环境，否则结果不可复现。
- 既要验证新增行为，也要验证旧行为没有回归。
- 最终评分来自执行结果，而不是模型自述“已经修好”。
- 要防止测试与补丁泄漏，并区分检索到历史修复和真正解决问题。

## 它没有测到什么

SWE-bench 主要覆盖已有 Issue 的代码修复，不完整代表需求澄清、架构设计、长期运维、安全响应或与真实团队协作。单一基准上的高分不能替代产品级端到端验收。

## 读完后自测

- [ ] 能解释 FAIL_TO_PASS 与 PASS_TO_PASS 各自防什么问题。
- [ ] 能列出一次可复现编码评测必须锁定的环境信息。
- [ ] 能说明“补丁与参考答案不同”为什么仍可能是正确修复。

上一篇：[[07-MCP-连接模型与外部系统的开放协议|MCP 发布文章]] · 下一篇：[[09-SWE-agent-Agent计算机接口|SWE-agent]] · 返回 [[index|里程碑原典目录]]
