---
title: "DeepSeek-R1：纯强化学习激励推理、GRPO 与测试时计算范式"
aliases:
  - DeepSeek-R1 论文导读
  - GRPO 与 RLVR 导读
tags:
  - ai-agent
  - landmark-readings
  - reasoning-models
  - agentic-rl
  - grpo
content_origin: original
content_status: validated
source_type: paper
source_title: "DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning"
source_url: https://arxiv.org/abs/2501.12948
source_version: arXiv v1
source_date: 2025-01-22
source_checked: 2026-12-04
lang: zh-CN
translation_key: landmarks/15-DeepSeek-R1-纯强化学习激励推理与GRPO.md
translation_route: en/landmarks/15-deepseek-r1-incentivizing-reasoning-with-rl-and-grpo
translation_default_route: zh-CN/landmarks/15-DeepSeek-R1-纯强化学习激励推理与GRPO
---

# DeepSeek-R1：纯强化学习激励推理、GRPO 与测试时计算范式

> [!info] 原始来源
> DeepSeek-AI，2025-01-22：[DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning](https://arxiv.org/abs/2501.12948)（相关算法前置论文：DeepSeekMath / GRPO，[arXiv:2402.03300](https://arxiv.org/abs/2402.03300)）。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

> [!abstract] 核心心智模型
> - **可验证结果奖励（RLVR）足以催生复杂推理，无需手写思维链模板**：只要任务存在确定性判分器（如数学标准答案、代码单元测试），大尺度纯强化学习就能让基础模型自发演化出长思维链、回溯纠错与自我验算（“顿悟时刻 / Aha Moment”），不再受限于人类标注思维过程的成本与上限。
> - **GRPO 用“组内相对排序”砍掉了昂贵的 Critic 价值网络**：传统 PPO 需要额外维护一个与策略模型同体量的 Value Network 来估计基线；GRPO 对同一问题采样一组 $G$ 个回答，直接用组内奖励的均值和标准差归一化计算优势（Advantage），大幅压缩显存与训练复杂度。
> - **探索靠大模型 RL，部署靠蒸馏，实用靠多阶段对齐**：直接对小模型做纯 RL 天花板有限，但把大模型 RL 产出的优质推理轨迹蒸馏给 1.5B–70B 稠密小模型却能实现越级表现；对 Agent 工程师而言，这开启了“测试时计算（Test-Time Compute）+ 多轮 Agentic RL”的全新架构分工。

## 学完后你应该能做到什么

读完本篇，你应该能够：

1. 说清为什么大规模监督微调（SFT）和神经过程奖励模型（PRM）在复杂推理任务上容易撞上瓶颈或被“钻空子（Reward Hacking）”。
2. 准确写出 **GRPO（Group Relative Policy Optimization）** 的组内相对优势公式与目标函数，并说明它相比 PPO 省掉了什么、付出了什么代价。
3. 对比 **DeepSeek-R1-Zero**（纯 RL）与 **DeepSeek-R1**（冷启动 + 多阶段 RL + 拒绝采样 SFT）的训练管线，理解为什么纯 RL 虽强却不能直接端给生产用户。
4. 解释论文关于“大模型蒸馏 vs 小模型直接 RL”的核心发现及其背后的能力边界。
5. 用现代 Python 写出一份最小可运行的 GRPO 组内优势计算、规则奖励验证器与裁剪代理损失函数原型。
6. 把推理模型（Reasoning Models）与 RLVR 的原理准确转化为 2026 年的 Agent 工程决策：如何改写 Prompt、如何控制思考 Token 预算，以及何时投入多轮 Agentic RL。

## 先把问题说清楚：为什么“堆人类思维链数据”和“训神经打分器”都走不通

在 DeepSeek-R1 之前，业界提升大模型复杂推理能力主要依赖两条路，但两条路都在规模化时遇到了硬墙：

1. **模仿学习（SFT 喂大量人工思维链）**：请人类专家或强模型写好成千上万条“第一步、第二步、第三步”推理过程去监督微调。它的致命局限是**上限被锁死在示范数据的风格与质量里**——模型学会的是“像参考答案那样行文”，一旦题目需要更深的多步试错、发现死胡同并折返，SFT 模型往往顺着错误假设一路流畅地胡说八道到底。
2. **神经过程奖励模型（PRM）+ 树搜索（MCTS）**：给推理的每一步打一个神经分数，再配合蒙特卡洛树搜索选高分路径。DeepSeek-R1 论文在“失败尝试（Unsuccessful Attempts）”一节里非常坦诚地复盘了为什么放弃这条路：
   - 对一般推理任务，**很难客观界定每一步中间步骤的对错边界**；
   - 神经奖励模型在强优化压力下极易遭遇 **Reward Hacking**（策略模型学会专门生成能骗取打分器高分但逻辑错误的套话）；
   - 一旦为了防作弊反复重训奖励模型，整个系统就会陷入极难收敛的工程泥潭。

有没有一种方法，**既不靠人工教模型“每一步怎么想”，也不依赖容易被骗的神经打分器**，只把客观对错的裁判权交回给编译器、单元测试和数学符号验算器？

DeepSeek-R1 用一场极具震撼力的开源实验给出了肯定答案：**用可验证的规则奖励（RLVR）配合去掉 Critic 网络的 GRPO，直接放手让基础模型在强化学习里自己学会思考。**

## 一句话抓住它

DeepSeek-R1 先用 **GRPO + 纯规则可验证奖励（准确率 + 格式）** 在无任何监督微调的基础模型上验证了纯强化学习能自发涌现长思维链与自我反思（R1-Zero），再通过 **“少量冷启动 SFT → 推理 RL → 拒绝采样与通用 SFT → 全场景对齐 RL”** 四阶段管线修复可读性与语言混杂问题，并将推理能力高质量蒸馏到轻量级开源模型中。

```mermaid
flowchart TD
    BASE["基础模型（DeepSeek-V3-Base）"] --> ZERO["分支 A：DeepSeek-R1-Zero（纯 GRPO + 规则奖励，零 SFT）"]
    ZERO -->|"涌现自我验算 / Aha Moment，但可读性差、语言混杂"| LESSON["验证：纯 RLVR 可独立激发强推理"]

    BASE --> S1["阶段 1：冷启动 SFT（数千条高可读长 CoT 样本）"]
    S1 --> S2["阶段 2：推理导向 GRPO（准确率 + 格式 + 语言一致性奖励）"]
    S2 --> S3["阶段 3：拒绝采样 60 万推理轨迹 + 20 万通用数据 → 两轮 SFT"]
    S3 --> S4["阶段 4：全场景 RL（推理用规则奖励 + 通用任务用偏好奖励）"]
    S4 --> R1["DeepSeek-R1（强推理 + 通用可用 + 可读清晰）"]
    S3 -->|"80 万高质量轨迹 SFT 蒸馏"| DISTILL["轻量稠密模型（Qwen / Llama 1.5B–70B）"]
```

## 深入机制：RLVR、GRPO 数学原理与四阶段训练拆解

### 1. RLVR（可验证奖励强化学习）：为什么简单规则赢过复杂打分器

在 DeepSeek-R1-Zero 中，奖励函数简洁到令人意外，完全不引入任何神经网络奖励模型，只由两条确定性规则构成：

1. **准确率奖励（Accuracy Reward）**：
   - 数学题：要求模型把最终答案放进固定格式框（如 `\boxed{...}`），用确定性符号/数值比对器判断对错（对得 `1`，错得 `0`）。
   - 编程题：提取生成代码，在真实编译器/沙箱中跑隐藏单元测试用例，按通过结果给确定性反馈。
2. **格式奖励（Format Reward）**：
   - 强制模型将内部思考过程严格包裹在 `<think>...</think>` 标签内，把最终对外答复放在 `<answer>...</answer>` 标签内。

注意这里最核心的克制：**论文刻意不对“思考过程应该多长”“应该分几步”“要不要检查一遍”给任何显式奖励或惩罚**。一切中间推理策略都留给模型在追逐最终准确率的过程中自行探索，从根源上切断了针对中间步骤的 Reward Hacking。

### 2. GRPO（Group Relative Policy Optimization）：去掉 Critic 网络如何工作

在经典 PPO（Proximal Policy Optimization）算法中，更新策略模型 $\pi_\theta$ 时需要估计每个动作的优势 $A_t = R_t - V_\phi(s_t)$，这意味着显存里除了策略模型 $\pi_\theta$ 和冻结参考模型 $\pi_{\text{ref}}$ 之外，还要同时训练一个和策略模型同样庞大的**价值网络（Critic / Value Model $V_\phi$）**——对于 671B 参数的大模型，这几乎是灾难性的显存与吞吐负担；而且在稀疏终局奖励（只有最后一个 token 才知道答对答错）的长思维链里，训练出精准的 token 级价值函数本身就极不稳定。

**GRPO 的核心巧思极其优雅：不用单独的神经网络猜基线，而是对同一个问题 $q$，直接从旧策略 $\pi_{\theta_{\text{old}}}$ 采样一组 $G$ 个完整回答 $\{o_1, o_2, \dots, o_G\}$，拿这组回答的平均分当作基线！**

对组内第 $i$ 个回答，其归一化相对优势（Group Relative Advantage）直接定义为：

$$
A_i = \frac{r_i - \mathrm{mean}(\{r_1, r_2, \dots, r_G\})}{\mathrm{std}(\{r_1, r_2, \dots, r_G\})}
$$

其中 $r_i$ 是第 $i$ 条轨迹获得的规则总奖励。随后 GRPO 优化带有重要性采样比率裁剪与 KL 正则的目标函数：

$$
\mathcal{J}_{\text{GRPO}}(\theta) = \mathbb{E}_{q \sim P(Q), \{o_i\}_{i=1}^G \sim \pi_{\theta_{\text{old}}}} \left[ \frac{1}{G} \sum_{i=1}^{G} \left( \min\left( \rho_i(\theta) A_i, \; \mathrm{clip}\left(\rho_i(\theta), 1-\varepsilon, 1+\varepsilon\right) A_i \right) - \beta \, \mathbb{D}_{\text{KL}}\left(\pi_\theta \,\|\, \pi_{\text{ref}}\right) \right) \right]
$$

这里 $\rho_i(\theta) = \frac{\pi_\theta(o_i \mid q)}{\pi_{\theta_{\text{old}}}(o_i \mid q)}$ 是新旧策略概率比，$\varepsilon$ 控制单步更新幅度，$\beta$ 约束策略不偏离参考模型太远。直觉上非常简单：
- 在同一道题的 $G$ 次尝试里，**答对了（高于组均值，$A_i > 0$）**的推理路径概率会被放大；
- **答错了（低于组均值，$A_i < 0$）**的推理路径概率会被压低；
- 如果一道题太简单（$G$ 次全对）或太难（$G$ 次全错），组内方差为 `0`，优势全部归零，梯度自动消失——模型把算力天然集中在“有时能做对、有时会做错”的**最近发展区（Zone of Proximal Development）**题目上！

```mermaid
flowchart LR
    Q["单个训练问题 q"] --> SAMPLE["用旧策略采样 G 条完整轨迹（o1 ... oG）"]
    SAMPLE --> VERIFY["确定性规则验证器（单测 / 数学判分 + 格式检查）"]
    VERIFY --> SCORE["得到标量奖励组（r1 ... rG）"]
    SCORE --> ADV["组内标准化计算相对优势 Ai = (ri - mean) / std"]
    ADV --> UPDATE["裁剪代理损失 + KL 散度约束 → 更新策略参数 θ"]
    UPDATE -->|"下一轮采样"| SAMPLE
```

### 3. “顿悟时刻（Aha Moment）”与测试时计算的自发扩展

观察 DeepSeek-R1-Zero 训练曲线时，研究团队发现了两个极具里程碑意义的自发现象：

1. **推理长度随训练步数自然增长**：在没有任何“写长给分”规则的前提下，模型自发学会把简单题几百 token 解决、把难题展开到数千甚至上万 token 细算。这证明模型内部把“花更多测试时计算（Test-Time Compute）”和“拿更高最终准确率”建立了因果关联。
2. **反思与自我验算的涌现**：在训练中段，研究团队观察到模型在推导一道方程题中途，突然写出类似 *"Wait, wait. Wait. That's an aha moment I can flag here. Let's reevaluate this step..."* 的语句，主动推翻前面刚算错的假设、换路重算并得出正确答案。没有人教它这套措辞，它是在成千上万次“盲冲算错得 0 分、停下复核算对得 1 分”的进化筛选中自己长出来的元认知行为。

### 4. 从 R1-Zero 到生产可用的 DeepSeek-R1：为什么纯 RL 还不够

纯 RL 训出的 DeepSeek-R1-Zero 虽然在竞赛数学和算法题上战力惊人，但论文毫不讳言它在工程交付上的硬伤：
- 思考过程经常在一句话里中英文乱切（Language Mixing）；
- 格式凌乱、可读性差，普通用户根本看不明白；
- 在非推理类通用任务（写作、角色扮演、安全拒答、结构化摘要）上体验偏弱。

因此 DeepSeek-R1 采用了一套兼顾“推理天花板”与“产品可用性”的**四阶段训练管线**：

| 阶段 | 核心操作 | 解决的具体工程问题 |
| --- | --- | --- |
| **1. 冷启动（Cold-Start SFT）** | 用几千条人工整理的高可读长 CoT 数据（带清晰反思过程与末尾总结格式）先微调基础模型 | 消除纯 RL 早期不稳定性，从一开始就锚定清晰的人类可读输出规范 |
| **2. 推理导向 RL** | 在数学、编程、科学、逻辑题上跑大规模 GRPO，并在准确率/格式奖励之外新增**语言一致性奖励（Language Consistency Reward）** | 推动推理能力逼近上限，同时根治中英文混杂（虽带来极微小精度代价，但换来巨大可读性收益） |
| **3. 拒绝采样与通用 SFT** | 从阶段 2 模型采样并通过规则/裁判筛选出约 60 万条正确推理轨迹，混入约 20 万条写作、问答、自我认知、安全等非推理数据，从头在 Base 模型上做两轮 SFT | 把“单科竞赛怪兽”重塑成全面可用的通用基础模型 |
| **4. 全场景对齐 RL** | 推理题继续使用规则奖励，通用任务引入偏好奖励模型衡量有用性与无害性，做最终一轮全场景 RL | 在不伤及推理核心能力的前提下，对齐人类日常交互偏好与安全边界 |

## 走完一次：追踪一个 GRPO 批次里的 8 条轨迹更新

假设我们正在用 GRPO 训练一个擅长写 Python 算法与修复 Bug 的模型，对某道题目 $q$（“实现带过期时间的 LRU 缓存并保证 `get`/`put` 为 $O(1)$”）设置组大小 $G=8$：

1. **组采样（Rollout）**：旧策略 $\pi_{\theta_{\text{old}}}$ 以一定温度（如 `temperature=0.8`）并行生成 8 条完整 `<think>...</think><answer>...</answer>` 回复 $o_1 \dots o_8$。
2. **规则验证器打分**：
   - `o1, o4, o6`：标签合规（+0.1），代码通过全部 12 个单元测试与性能断言（+1.0）→ 总奖励 `1.1`。
   - `o2, o5`：标签合规（+0.1），但在 `put` 更新已有 key 时漏刷过期时间戳，单测失败（0.0）→ 总奖励 `0.1`。
   - `o3, o7`：在 `<think>` 里兜圈子超过长度上限未闭合标签（0.0），代码截断无法运行（0.0）→ 总奖励 `0.0`。
   - `o8`：代码通过全部测试（+1.0），但忘记写 `</think>` 标签（0.0）→ 总奖励 `1.0`。
3. **计算组内相对优势**：
   - 组均值 $\mu = (1.1\times 3 + 1.0 + 0.1\times 2 + 0.0\times 2) / 8 = 0.5625$，标准差 $\sigma \approx 0.5097$。
   - 完美轨迹 `o1, o4, o6` 得到正优势 $A_i \approx +1.05$；漏标签但做对的 `o8` 得到次高正优势 $A_8 \approx +0.86$；写错逻辑或截断的 `o2, o3, o5, o7` 全部得到负优势（$-0.91$ 到 $-1.10$）。
4. **策略更新**：反向传播时，模型不仅拉高“先想清楚边界条件（如覆盖旧 key 刷新 TTL）再写代码”的隐含思维路径概率，还拉低了无限兜圈子耗尽上下文的坏轨迹概率——整个过程不需要任何价值网络，也不需要人工标注“你应该在第 3 步检查旧 key 刷新”。

## 最小工程实现：GRPO 优势计算、规则验证器与裁剪代理目标

下面用现代 Python 3.12+ 写出一个零外部重依赖、可直接单测的 **GRPO 核心计算与 RLVR 规则奖励原型**，帮助你看穿公式背后的代码实质：

```python
from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Callable


FORMAT_PATTERN = re.compile(r"^<think>.+?</think>\s*<answer>(.+?)</answer>$", re.DOTALL)


@dataclass(frozen=True)
class RolloutSample:
    output_text: str
    old_logprob_sum: float   # 采样时记录的旧策略对数概率和
    cur_logprob_sum: float   # 当前策略前向得到的对数概率和
    ref_logprob_sum: float   # 冻结参考模型的对数概率和


def verifiable_reward(
    output_text: str,
    checker: Callable[[str], bool],
    format_weight: float = 0.1,
) -> float:
    """确定性 RLVR 奖励：格式合规性 + 外部确定性判分器。"""
    match = FORMAT_PATTERN.match(output_text.strip())
    if not match:
        return 0.0
    extracted_answer = match.group(1).strip()
    accuracy_score = 1.0 if checker(extracted_answer) else 0.0
    return accuracy_score + format_weight


def group_relative_advantages(rewards: list[float], eps: float = 1e-8) -> list[float]:
    """计算 GRPO 组内归一化相对优势；若全组同分则优势全为 0。"""
    if not rewards:
        return []
    mean_r = sum(rewards) / len(rewards)
    var_r = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)
    std_r = math.sqrt(var_r)
    if std_r < eps:
        return [0.0 for _ in rewards]
    return [(r - mean_r) / (std_r + eps) for r in rewards]


def grpo_objective(
    samples: list[RolloutSample],
    rewards: list[float],
    clip_eps: float = 0.2,
    kl_beta: float = 0.04,
) -> float:
    """计算单个 Prompt 组上的 GRPO 目标值（训练时最大化该值 / 最小化其相反数）。"""
    advantages = group_relative_advantages(rewards)
    terms: list[float] = []

    for s, adv in zip(samples, advantages, strict=True):
        ratio = math.exp(s.cur_logprob_sum - s.old_logprob_sum)
        clipped_ratio = max(1.0 - clip_eps, min(1.0 + clip_eps, ratio))
        surrogate = min(ratio * adv, clipped_ratio * adv)

        # Schulman 无偏 KL 近似：exp(log_ref - log_cur) - (log_ref - log_cur) - 1
        log_diff = s.ref_logprob_sum - s.cur_logprob_sum
        kl_approx = math.exp(log_diff) - log_diff - 1.0
        terms.append(surrogate - kl_beta * kl_approx)

    return sum(terms) / len(terms)
```

在本地快速验证全组同分梯度归零、格式违规惩罚和比率裁剪逻辑：

```bash
# macOS / Linux (Bash)
python3 -m pytest tests/test_grpo_core.py -v
```

```powershell
# Windows (PowerShell)
py -m pytest tests/test_grpo_core.py -v
```

## 论文证据应该怎样看

DeepSeek-R1 论文报告了若干极具标志性的量化实验结果（均来自 `arXiv:2501.12948`）：

1. **DeepSeek-R1-Zero 的纯 RL 跃迁**：
   - 在竞赛数学基准 **AIME 2024** 上，`pass@1` 从训练初始的 **15.6%** 一路攀升至 **71.0%**；结合 64 次采样多数投票（`cons@64`）后达到 **86.7%**，与当时闭源的 `OpenAI-o1-0912` 表现相当。
2. **DeepSeek-R1 的综合实力**：
   - 经过完整四阶段管线后，DeepSeek-R1 在 **AIME 2024** 上取得 **79.8%** `pass@1`、**MATH-500** 取得 **97.3%**、**Codeforces** 达到 2,029 Elo（超越 96.3% 人类参赛者），在通用知识（MMLU、GPQA Diamond）与软件工程（SWE-bench Verified）上也与同期顶流闭源模型齐平。
3. **蒸馏 vs 小模型直接 RL 的决定性对照**：
   - 论文对比了“直接用大规模 RL 训练 `Qwen2.5-32B-Base`（产出 `DeepSeek-R1-Zero-Qwen-32B`）”与“直接用 R1 轨迹 SFT 蒸馏 `Qwen2.5-32B`（产出 `DeepSeek-R1-Distill-Qwen-32B`）”：结果**蒸馏版 32B 在 AIME 2024 上达到 72.6%，大幅领先直接纯 RL 训练出的 32B（47.0%）**，证明高门槛的推理模式搜索高度依赖超大底座模型，但探索出来的策略可以被廉价蒸馏给中小模型。

> [!warning] 证据边界
> - **验证器适用域有限**：纯 RLVR 之所以大获全胜，前提是数学、代码、逻辑谜题拥有**低成本、无歧义、机器可自动判定**的终局真值。在开放式产品设计、长文创意写作或模糊需求澄清等“没有唯一真值”的任务上，规则奖励无法直接替代人类偏好或复杂评审。
> - **基础模型门槛**：蒸馏 vs 直接 RL 的实验明确警示——不要指望拿一个 7B 弱基座从零跑 GRPO 就能自发涌现惊艳的“Aha Moment”；基座预训练本身的能力天花板决定了纯 RL 能挖多深。
> - **测试时算力账单**：强推理伴随数千甚至上万输出思维 Token，带来了显著的首字/总耗时增加与 Token 账单膨胀，绝不意味着所有在线 Agent 节点都该无脑换成推理模型。

## 工程权衡与常见失败模式：推理模型如何重塑 Agent 工程

DeepSeek-R1 以及同期推理模型（o1 / o3 / Claude Extended Thinking / Gemini Thinking）给生产 Agent 架构带来的震荡远超“换个更强的 API”：

| 工程维度 | 传统非推理模型时代的习惯 | 推理模型 + RLVR 时代的新实践 | 常见踩坑 |
| --- | --- | --- | --- |
| **Prompt 编写方式** | 手工编写长篇 Few-shot CoT 模板，强制规定“先列 3 点再一步步推理” | 聚焦**清晰目标 + 硬性约束 + 验收标准 + 输出契约**，把“怎么想”交给模型内部 `<think>` | 沿用繁琐手写 CoT 模板反而束缚推理模型自发回溯，甚至拖低准确率 |
| **Workflow vs Agent 边界** | 把复杂任务硬拆成 6 个脆弱的串行 Prompt 节点 | 合并为更少的强推理规划/评审节点，配合确定性外部校验工具 | 在简单分类、格式提取、路由节点滥用长推理模型，白白增加 5–10 倍延迟和成本 |
| **Token 与延迟治理** | 仅监控 `max_tokens` 输出上限 | 显式区分**思考 Token 预算（Thinking Budget / Reasoning Effort）**与最终可见输出，按任务难度分级路由 | 简单查询触发过度思考（Overthinking），模型花 4,000 个思考 token 反复怀疑 `2+2=4` |
| **从单轮 RLVR 到 Agentic RL** | 仅对单轮问答做 SFT 或 DPO | 在真实沙箱/工具环境中运行多轮轨迹采样 + 确定性环境验收（如单元测试/DB 状态），用 GRPO 端到端优化工具使用与纠错 | 缺乏防污染与防作弊检查（如模型改写测试文件骗取 1.0 奖励） |

## 历史贡献、现代工程映射与相邻原典

**DeepSeek-R1 的历史贡献**是把“测试时计算（Test-Time Compute）+ 可验证强化学习（RLVR）”彻底开源化与透明化。它不仅公开了无 Critic 的 GRPO 规模化工程路径、清晰记录了失败尝试（PRM / MCTS 的落地陷阱），更验证了“超大模型 RL 探索 + 轻量模型蒸馏部署”的行业范式，直接引爆了 2025–2026 年围绕 **Agentic RL**（让 Agent 在真实终端、浏览器和代码仓库里通过多轮 RLVR 习得搜索、纠错与长程规划）的工程浪潮。

在现代课程体系中，DeepSeek-R1 对应以下核心模块：
- [[模型微调与Agentic RL/00-目录|模型微调与 Agentic RL]]：从 SFT、DPO、GRPO 到多轮工具环境 RLVR 奖励设计与防 Reward Hacking 实战。
- [[现代LLM与推理模型/00-目录|现代 LLM、推理模型与选型]]：深入对比推理模型与非推理模型的延迟/成本曲线、Thinking Budget 调优与分层路由。
- [[评测体系/00-目录|Agent 评测体系与回归闭环]]：理解确定性验证器（Verifier）为什么既能当离线评测门禁，也能直接充当 RLVR 的奖励信号源。

**与相邻原典的关系**：[[01-ReAct-推理与行动闭环|ReAct]] 与 [[04-Reflexion-用语言反馈从失败中学习|Reflexion]] 通过外部提示词和跨轮文本记忆在推理期“模拟”思考与反思，而 DeepSeek-R1 则把长程思考、自我质疑与回溯验证直接内化进了模型权重；[[08-SWE-bench-用真实Issue评测编码Agent|SWE-bench]] 与 [[16-TAU-bench-真实工具策略与Pass^k可靠性评测|τ-bench]] 提供的确定性状态验证器，则正好为下一代多轮 Agentic RL 提供了天然的 RLVR 环境。

## 自测：确认你真的掌握了机制

### 1. 相比经典 PPO，GRPO 到底省掉了哪一块核心开销？如果某道训练题对当前策略来说“太简单（8 次全对）”或“太难（8 次全错）”，GRPO 的相对优势会发生什么？

<details>
<summary>查看参考答案与解析</summary>

1. **省掉的开销**：GRPO 彻底移除了与策略模型同等体量的 **Critic / Value Network**，改用同一问题下采样出的 $G$ 条轨迹的组内奖励均值作为基线，大幅降低训练期显存占用与价值函数拟合不稳定问题（代价比 PPO 多的是同一问题需要并行 rollout $G$ 条样本，但这可以高度并行批处理）。
2. **全对或全错时的现象**：当 $G$ 条轨迹的奖励完全相等（全是 `1.1` 或全是 `0.0`）时，组内方差为 `0`，每条轨迹的优势 $A_i = 0$，该题对策略梯度贡献为零。这一性质让有效梯度自然集中在“模型半会半不会”的边界难题上；但在实践中也意味着需要监控过难/过易样本比例（课程调度或动态过滤），以免大量采样算力浪费在零梯度批次上。

</details>

### 2. 既然 DeepSeek-R1-Zero 靠纯 RL 就能把 AIME 2024 从 15.6% 拉到 71.0%，为什么团队还要多此一举设计“冷启动 SFT + 四阶段管线”去训 DeepSeek-R1？

<details>
<summary>查看参考答案与解析</summary>

因为**单科准确率高 ≠ 生产可用模型**：
- 纯 RL 产出的 R1-Zero 虽然数学/代码推理极强，但出现了严重的**可读性差、格式散乱与中英文混杂（Language Mixing）**，且缺乏写作、安全、日常指令遵循等通用能力。
- 冷启动 SFT 用几千条清晰规范的长 CoT 锚定了人类友好的输出风格并加速 RL 收敛；阶段 2 加入语言一致性奖励解决语种切换；阶段 3 的拒绝采样 + 20 万非推理数据恢复全面通用能力；阶段 4 的全场景 RL 完成最终有用性与安全性对齐。

</details>

### 3. 论文里“直接对 32B 模型做大规模 RL”和“用 R1 轨迹 SFT 蒸馏 32B 模型”的对照实验，给中小团队的微调选型带来了什么直接启示？

<details>
<summary>查看参考答案与解析</summary>

实验表明，**蒸馏 32B（AIME 72.6%）大幅击败了直接纯 RL 训出来的 32B（47.0%）**。这对中小团队的直接工程启示是：
- **不要迷信“小模型直接从零跑 RLVR 就能超越强教师”**：探索全新的复杂推理策略高度依赖超大预训练基座的潜在知识容量；
- **最务实的私有小模型路线往往是“先蒸馏，再局部 RL”**：先用顶尖强模型生成经过确定性验证器（单测/规则）严格过滤的**拒绝采样轨迹**做高质量 SFT 蒸馏，把基础能力和格式推到高起点；如果还有特定业务工具环境的可验证指标缺口，再在这个强蒸馏底座上叠加小规模领域 GRPO 微调。

</details>

### 4. 把推理模型接入线上 Agent 工作流时，为什么照搬旧的“详尽手写 Few-Shot 思维链 Prompt”常常适得其反？架构上还必须补上哪道成本与延迟护栏？

<details>
<summary>查看参考答案与解析</summary>

1. **为什么手写详细 CoT 模板会适得其反**：推理模型已经通过 RLVR 在权重里习得了远比人工模板更灵活的假设检验与回溯机制；人为强塞僵化的分步示例，容易限制其原生探索空间或诱导它照搬示例里的错误推理习惯。对推理模型更有效的是：**给出清晰目标、严格约束、反例边界和输出 Schema**，减少对内部思考步骤的微操。
2. **必须补上的护栏**：必须引入**复杂度路由 + Thinking Budget（推理算力档位）上限控制**——把简单意图路由、JSON 清洗、固定模板提取分流给便宜低延迟的非推理快模型，仅在复杂规划、排障、代码审阅等高价值节点启用推理模型，并设置单步思维 Token 上限，防止“过度思考（Overthinking）”击穿线上延迟 SLA 与月度账单。

</details>

## 核验来源与延伸阅读

1. DeepSeek-AI. *DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning*. arXiv:2501.12948, 2025-01-22. https://arxiv.org/abs/2501.12948
2. Zhihong Shao, Peiyi Wang, Qihao Zhu, Runxin Xu, Junxiao Song, et al. *DeepSeekMath: Pushing the Limits of Mathematical Reasoning in Open Language Models* (GRPO formulation). arXiv:2402.03300, 2024-02-05. https://arxiv.org/abs/2402.03300

上一篇：[[14-GraphRAG-全局结构化知识图谱检索|GraphRAG]] · 下一篇：[[16-TAU-bench-真实工具策略与Pass^k可靠性评测|τ-bench]] · 返回 [[index|里程碑原典目录]]
