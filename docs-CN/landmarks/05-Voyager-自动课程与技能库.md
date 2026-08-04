---
title: "Voyager：自动课程、技能库与可验证的开放式学习"
aliases:
  - Voyager 导读
tags:
  - ai-agent
  - landmark-readings
  - embodied-agent
content_origin: original
content_status: validated
source_type: paper
source_title: "Voyager: An Open-Ended Embodied Agent with Large Language Models"
source_url: https://arxiv.org/abs/2305.16291
source_version: arXiv v2
source_date: 2023-05-25
source_checked: 2026-08-05
lang: zh-CN
translation_key: landmarks/05-Voyager-自动课程与技能库.md
translation_route: en/landmarks/05-voyager-automatic-curriculum-and-skill-library
translation_default_route: zh-CN/landmarks/05-Voyager-自动课程与技能库
---

# Voyager：自动课程、技能库与可验证的开放式学习

> [!info] 原始来源
> Guanzhi Wang 等，2023：[Voyager: An Open-Ended Embodied Agent with Large Language Models](https://arxiv.org/abs/2305.16291)，本页按 arXiv v2 阅读。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

## 一句话抓住它

Voyager 不只循环完成一个给定任务，而是让 Agent 在 Minecraft 中不断选择略高于当前能力的新目标，反复执行与修正代码，并把验证成功的程序积累成可检索、可组合的技能库。

```mermaid
flowchart TD
    S["当前世界状态与已完成任务"] --> C["Automatic Curriculum：选择下一个合适目标"]
    C --> G["生成可执行代码"]
    L["Skill Library：检索相关技能"] --> G
    G --> X["执行代码"]
    X --> F["环境反馈 + 执行错误 + 自我验证"]
    F -->|"未完成"| G
    F -->|"已完成"| L
    L --> C
```

## 三个核心组件

1. **自动课程**：根据背包、装备、附近实体、地形、时间以及历史成功/失败，为 Agent 提出难度合适且鼓励新发现的任务。
2. **技能库**：成功程序以代码形式保存，并用技能描述的 embedding 建索引；新任务会检索相关技能作为上下文。
3. **迭代提示与验证**：程序执行后，系统把环境进度、解释器错误和任务是否完成的判断送回模型，直到通过验证或达到尝试上限。

作者选择代码而不是低层动作作为行动空间，因为程序天然能表达跨时间、可组合的行为。更复杂的技能可以调用较简单的技能，这使“经验”成为真正可复用的执行资产。

## 证据该怎么看

论文在 MineDojo/Minecraft 环境中与改造后的 ReAct、Reflexion 和 AutoGPT 基线比较。作者报告 Voyager 发现更多独特物品、探索更远，并更快解锁技术树；消融实验显示自动课程、技能库和自我验证都很关键，其中移除自我验证对发现数量影响尤其大。

这些结果说明三组件组合适合该开放世界设置。它们不覆盖像素感知和低层运动控制，因为系统通过 Mineflayer 等高层 API 操作 Minecraft；论文也明确把重点放在长期技能学习，而不是 3D 感知。

> [!warning] 验证器仍可能错
> Voyager 的任务完成判断本身由另一个模型参与。生产系统应优先使用可执行断言、测试、状态查询或人工门禁；模型评审适合补充难以程序化的部分。

## 今天仍然成立的工程原则

- 长任务需要一个“下一步难度刚好”的目标生成器，不能只反复追逐过大的总目标。
- 只有通过验收的行为才能进入技能库。
- 技能应有描述、适用条件、依赖和失败语义，而不只是代码片段。
- 环境错误信息必须回到生成循环，错误不能被吞掉。

## 常见误解

- **技能库就是向量数据库。** 向量索引只负责找候选；真正的资产是经过验证、能执行且能组合的技能。
- **开放式探索等于自主研究。** Minecraft 的状态与动作边界清晰，现实任务还多出权限、成本、外部变化和不可逆操作。
- **成功一次就代表稳定技能。** 生产环境通常还需要多场景回归、版本约束和失效检测。

## 读完后自测

- [ ] 能给自动课程列出状态、成功史与失败史三类输入。
- [ ] 能说明何时应重试当前目标，何时应换一个目标。
- [ ] 能为一个技能定义进入技能库前的最小验收条件。

上一篇：[[04-Reflexion-用语言反馈从失败中学习|Reflexion]] · 下一篇：[[06-AutoGen-多Agent对话编排|AutoGen]] · 返回 [[index|里程碑原典目录]]
