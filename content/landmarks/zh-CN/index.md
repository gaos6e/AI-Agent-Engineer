---
title: "AI Agent 里程碑原典"
aliases:
  - AI Agent 代表性文章
  - Agent 里程碑阅读
tags:
  - ai-agent
  - landmark-readings
  - paper-reading
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: landmarks/index.md
translation_route: en/landmarks
translation_default_route: zh-CN/landmarks
site_page: landmark-library
---

# AI Agent 里程碑原典

这里不是一门传统课程，也不是示例项目。它是与 33 门核心课程、示例资源并列的独立阅读模块：用 18 篇定义范式的论文、开放协议规范和一线工程文章，串起 AI Agent 从“会思考与调用工具”到“具备分层记忆、全局检索、强化学习推理、开放互操作协议，并能在真实工程环境中可靠长期工作”的完整演进。

> [!important] 内容与版权边界
> 每篇笔记都是基于一手来源重新组织的原创学习导读，不复刻论文、规范或工程文章的完整正文，也不替代原文。每页都标明标题、作者或发布方、版本、日期与原始链接；需要核对细节时，请回到来源。

## 你会建立什么视角

读完这 18 篇原典后，你应该能清晰区分五条经常被混为一谈的技术主线：

1. **Agent Loop 与推理底座**：模型如何在推理、工具行动和环境观察之间循环，以及纯强化学习（RLVR / GRPO）怎样将反思与自我验算内化进权重。
2. **记忆、检索与持续学习**：失败经验、操作系统式分层虚拟上下文、全局知识图谱与可执行技能库分别怎样扩展 Agent 的认知边界。
3. **协作与开放协议栈**：从进程内多角色对话编排，到补齐 MCP（工具）+ A2A v1.0（跨 Agent）+ AG-UI（人机前端）开放互操作三件套。
4. **真实评测与环境接口**：为什么终局代码测试、数据库状态哈希等价、`pass^k` 可靠性曲线与 Agent–Computer Interface 决定评测真伪。
5. **生产工程与现代 Coding Agent**：如何围绕有限注意力预算、极简计算原语、确定性生命周期钩子与仓库垃圾回收，把自主性放进可验证、可维护的系统。

```mermaid
flowchart LR
    A["2022 · ReAct 推理与行动"] --> B["2023 · 工具、分层记忆、反思与技能 (02–05, 13)"]
    B --> C["2023–2024 · 多 Agent、图谱检索与真实评测 (06, 08–09, 14, 16)"]
    C --> D["2024–2025 · MCP、生产模式、R1 推理与上下文工程 (07, 10–11, 15)"]
    D --> E["2025–2026 · 现代 Coding Agent、Harness 与 A2A/AG-UI 协议栈 (12, 17–18)"]
```

## 推荐阅读路线

| 主题 | 原典 | 阅读时抓住的问题 |
| --- | --- | --- |
| 推理循环、工具与 RLVR | [[01-ReAct-推理与行动闭环\|ReAct]]、[[02-Toolformer-让模型学会调用工具\|Toolformer]]、[[15-DeepSeek-R1-纯强化学习激励推理与GRPO\|DeepSeek-R1]] | 推理与工具使用该靠提示范式、监督模仿，还是可验证强化学习（RLVR）？ |
| 记忆、检索与持续学习 | [[03-Generative-Agents-记忆反思与规划\|Generative Agents]]、[[04-Reflexion-用语言反馈从失败中学习\|Reflexion]]、[[05-Voyager-自动课程与技能库\|Voyager]]、[[13-MemGPT-操作系统式长上下文与分层记忆\|MemGPT]]、[[14-GraphRAG-全局结构化知识图谱检索\|GraphRAG]] | 跨会话经验该做成事件流、OS 分层换页、可执行技能，还是离线图谱社区摘要？ |
| 协作与开放协议栈 | [[06-AutoGen-多Agent对话编排\|AutoGen]]、[[07-MCP-连接模型与外部系统的开放协议\|MCP 发布文章]]、[[17-A2A与AG-UI-多Agent互操作与人机协同协议栈\|A2A 与 AG-UI]] | 工具连接（MCP）、跨组织委派（A2A v1.0）与人机协同界面（AG-UI）的边界分别在哪？ |
| 真实评测与环境接口 | [[08-SWE-bench-用真实Issue评测编码Agent\|SWE-bench]]、[[09-SWE-agent-Agent计算机接口\|SWE-agent]]、[[16-TAU-bench-真实工具策略与Pass^k可靠性评测\|τ-bench]] | 评测测的是“碰对一次上限（pass@k）”还是“次次守规可靠（pass^k）”？接口怎样影响表现？ |
| 生产工程与 Coding Agent | [[10-Building-Effective-Agents-从工作流到Agent\|Building Effective Agents]]、[[11-Effective-Context-Engineering-管理有限注意力\|Effective Context Engineering]]、[[12-Harness-Engineering-为编码Agent设计环境\|Harness Engineering]]、[[18-Claude-Code与现代Coding-Agent架构演进\|Claude Code 与现代 Coding Agent]] | 如何用最小原语、确定性钩子、子 Agent 隔离与仓库 Harness 让自主 Agent 长期可维护？ |

## 18 篇原典的比较地图

| # | 它带来的关键单位 | 今天最值得复用的部分 | 不能直接推出 |
| --- | --- | --- | --- |
| 01 ReAct | Thought–Action–Observation 轨迹 | 用环境反馈更新下一步 | 显式思维文本等于真实推理过程 |
| 02 Toolformer | 带 API 调用的训练样本 | 学习何时、怎样使用工具 | 已覆盖现代结构化 Tool Calling 的全部问题 |
| 03 Generative Agents | 记忆流、反思、计划 | 从经历中检索并形成高层认识 | 模拟得像人就等于真实人类行为 |
| 04 Reflexion | 语言反馈与情景记忆 | 不改权重也能跨尝试改进 | 自我评价天然可靠 |
| 05 Voyager | 自动课程、代码技能库、验证循环 | 把成功行为沉淀为可组合资产 | 在 Minecraft 成功即可泛化到现实世界 |
| 06 AutoGen | 可对话 Agent 与会话编程 | 用角色、消息和控制流组合能力 | Agent 越多越好 |
| 07 MCP | Client–Server 协议边界 | 统一发现和调用外部工具与上下文 | 协议本身解决授权、安全和质量 |
| 08 SWE-bench | 真实 Issue–补丁–测试任务 | 用最终仓库行为而非文案评分 | 单个排行榜数值代表全部编码能力 |
| 09 SWE-agent | Agent–Computer Interface | 为模型设计可操作、可诊断的接口 | 提升只来自更强提示词 |
| 10 Building Effective Agents | 可组合 workflow 与自主 agent | 从最简单有效结构逐级增加自主性 | 每个 LLM 应用都要做成 Agent |
| 11 Context Engineering | 有限注意力预算 | 只在需要时装入高信号上下文 | 更长上下文窗口会自动解决长期任务 |
| 12 Harness Engineering | 仓库知识、工具、约束与反馈回路 | 让环境本身可读、可测、可维护 | 少写人工代码就不再需要工程判断 |
| 13 MemGPT | 虚拟上下文分页、自编辑记忆与心跳链 | 区分主上下文、Recall 日志与 Archival 归档并按需换页 | 直接照搬早期布局不会触发 KV-Cache 前缀失效 |
| 14 GraphRAG | 实体图谱、Leiden 社区与 Map-Reduce | 离线建多层社区摘要解决全语料全局综合（QFS） | 在所有局部精准问答或高频变动库上都优于混合向量 RAG |
| 15 DeepSeek-R1 | RLVR 规则奖励、无 Critic GRPO 与蒸馏 | 确定性结果验证即可激发反思与回溯，大模型探索 + 小模型蒸馏 | 任意弱小基座直接纯 RL 就能涌现强推理，或所有节点都该开长思考 |
| 16 τ-bench | Tool–Agent–User 沙箱、DB 哈希与 `pass^k` | 用终局数据库状态等价与 `pass^k` 严控生产级重复可靠性 | 终局状态一致就能自动证明过程完全合规（仍需前置审批断言） |
| 17 A2A 与 AG-UI | 签名 Agent Card、九态 Task 与 JSON Patch 事件流 | 用 MCP + A2A v1.0 + AG-UI 清晰解耦工具、跨组织协同与前端交互 | 同一进程内的内部子 Agent 也应该全拆成网络 A2A 微服务 |
| 18 Claude Code & SDK | 极简计算原语、确定性 Hooks 与 Subagent 隔离 | 给 Agent 一台受控电脑，用 `PreToolUse`/`PostToolUse` 守住硬边界 | 正则 Hook 可以替代 OS/容器级安全沙箱 |

## 怎么读一篇

这些导读不是概念摘要。每页都围绕一条可以手工复盘的完整机制展开，建议按下面的顺序学习：

1. **先读核心心智模型与问题场景**：确认原典解决的到底是哪一个瓶颈，而不是先背名词。
2. **辨认组件和状态**：找出系统接收什么输入、保存什么中间状态、由谁作决定、向外输出什么。
3. **沿机制图走一遍控制流**：特别留意环境反馈怎样进入下一轮，以及循环在什么条件下结束。
4. **跟随贯穿案例**：不要只看结论，要逐步回答“这一刻系统看见了什么、更新了什么、为什么做下一步”。
5. **阅读最小代码或消息轨迹**：检查自己能否把自然语言解释重新写成最小可测试实现。
6. **再看证据与工程权衡**：区分作者实际报告的结果、证据边界，以及 2026 年的真实生产代价。
7. **最后完成自测**：先独立作答，再展开答案；如果说不清反馈、失败模式或停止条件，就返回机制段落。

> [!success] 掌握一篇的判断标准
> 你应该能在不看原文的情况下画出核心循环或状态机，用一个新案例走完整条轨迹，并指出至少一种会失败的条件。只记得“一句话抓住它”还不算掌握。

每篇通常需要 20～40 分钟。篇幅不追求整齐一致：机制复杂的原典会更长，能用较短流程讲清的内容不会为了字数重复解释。

> [!tip] 需要先补基础或深入课程实战时
> 可回到 [[Agent核心/00-目录|Agent 核心运行时]]、[[Tool Calling/00-目录|Tool Calling 与 ACI 工具设计]]、[[上下文工程/00-目录|上下文工程]]、[[Agent记忆系统/00-目录|Agent 记忆系统]]、[[RAG/00-目录|重排、Agentic RAG 与 GraphRAG]]、[[MCP/00-目录|MCP 模型上下文协议（2026）]]、[[多Agent协作与互操作协议/00-目录|多 Agent 协作、A2A 与 AG-UI]]、[[Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]]、[[模型微调与Agentic RL/00-目录|模型微调与 Agentic RL]] 与 [[评测体系/00-目录|Agent 评测体系与回归闭环]]。本模块负责读懂原典，不重复整门课程。

## 阅读进度

- [ ] 01 ReAct
- [ ] 02 Toolformer
- [ ] 03 Generative Agents
- [ ] 04 Reflexion
- [ ] 05 Voyager
- [ ] 06 AutoGen
- [ ] 07 Introducing the Model Context Protocol
- [ ] 08 SWE-bench
- [ ] 09 SWE-agent
- [ ] 10 Building Effective Agents
- [ ] 11 Effective context engineering for AI agents
- [ ] 12 Harness engineering
- [ ] 13 MemGPT
- [ ] 14 GraphRAG
- [ ] 15 DeepSeek-R1
- [ ] 16 τ-bench & τ²-bench
- [ ] 17 A2A v1.0 & AG-UI
- [ ] 18 Claude Code & Modern Coding Agent Architecture

## 收录规则

这是滚动书目，但不会追逐每一篇新论文。新增材料至少要满足：有可核验的一手来源；改变了 Agent 的基本范式、接口、协议、评测或生产方法；与现有 18 篇不是简单重复。后续只追加编号，不重排旧文件，以保持 Obsidian 链接和公开 URL 稳定。
