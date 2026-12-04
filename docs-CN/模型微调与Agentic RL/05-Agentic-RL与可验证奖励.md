---
title: "Agentic RL 与可验证奖励（RLVR / GRPO）：从 DeepSeek-R1 到代码与工具环境的强化学习训练"
tags:
  - ai-agent-engineer
  - Agentic-RL
  - RLVR
  - GRPO
  - DeepSeek-R1
  - 强化学习
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 模型微调与Agentic RL/05-Agentic-RL与可验证奖励.md
translation_route: en/fine-tuning-and-agentic-rl/05-agentic-rl-and-verifiable-rewards
translation_default_route: zh-CN/模型微调与Agentic-RL/05-Agentic-RL与可验证奖励
---

# Agentic RL 与可验证奖励（RLVR / GRPO）：从 DeepSeek-R1 到代码与工具环境的强化学习训练

> [!abstract] 核心心智模型
> - **RLVR（可验证奖励强化学习）改写了 Agent 训练上限**：SFT 与蒸馏的上限永远被锁死在“教师模型能做到的水平”；而把模型放进能给出确定性客观反馈的环境（代码单测、SQL 执行器、工具沙箱、数学符号验证器）里用 RL 自主试错，模型能涌现出教师从未显式示范过的回溯、验证和规划策略。
> - **GRPO 用“同题组内对比”砍掉了昂贵的 Critic 网络**：对同一个任务采样一组 $G$ 条轨迹 $\{o_1, \dots, o_G\}$，直接用组内均值和标准差归一化得出相对优势 $A_i = \frac{r_i - \text{mean}(r)}{\text{std}(r)}$——把 PPO 里与策略同体积的 Value/Critic 模型彻底删掉，显存和工程复杂度瞬间腰斩。
> - **多轮 Agentic RL 的核心系统挑战不在梯度更新，而在“高并发异步沙箱 Rollout”**：一次更新可能要并发跑几千个代码容器或工具环境；现代训练框架（veRL / OpenRLHF / TRL）把训练引擎（FSDP/Megatron）和推理 Rollout 引擎（vLLM/SGLang）解耦，并对非模型产生的 `tool` 观察 Token 严格施加优势掩码。
> - **生产标准配方：少量高质量 SFT 冷启动 → 多阶段 RLVR（GRPO 及其现代改进如 DAPO/Dr.GRPO）**：直接对弱基座裸跑 RL 往往因“组内全零分（Zero-Variance）”根本学不动；先用 1,000–5,000 条干净轨迹做冷启动让任务通过率达到 10–30%，再开启 RLVR 才是投入产出比最高的工业路径。

## 问题与直觉：为什么 SFT 教不出真正的“自主排错专家”

回顾一下 SFT 和 DPO 的本质局限：
- **SFT 是死记硬背的模仿学习**：你给模型看 10,000 份标准答案，它在遇到从未见过的新 Bug 组合时，往往不知道该先缩小复现范围、打日志验证假设还是回滚重来——因为模仿学习无法让模型亲身体验“走错一步后自己查错挽回”的因果回报。
- **传统 RLHF 死在神经网络奖励模型（RM）的脆弱性上**：让一个 7B 奖励模型去给一段 200 行代码补丁和 8 轮工具调用打主观分，策略模型很快就会找到 RM 的盲区（例如写一堆工整的注释或装模作样调几个无用工具就能骗到高分），这就是臭名昭著的 Reward Hacking。

2025–2026 年，以 **DeepSeek-R1** 和新一代 Coding / Tool-Use RL 为代表的技术浪潮给出了破局答案：**RLVR（Reinforcement Learning with Verifiable Rewards） + GRPO（Group Relative Policy Optimization）**。
- **不再用神经网络去“猜”答案对不对**，而是直接把生成的代码扔进 Docker 沙箱跑 `pytest`，把生成的 SQL 扔进只读数据库核对结果集，把多轮工具调用终态交给确定性业务状态断言——**通过给 $1.0$，不通过给 $0.0$**（辅以严格的格式合规门槛）；
- **不再养一个庞大难训的 Critic 网络去估计状态价值 $V(s)$**，而是同一道题一口气采样 $G=8\sim 16$ 条独立轨迹，**谁在组里考得比同组平均分高，就强化谁；谁比平均分低，就抑制谁！**

## 架构与机制：GRPO 数学原理与多轮 Agentic RL 系统拓扑

### 1. 读懂 GRPO 目标函数与组内相对优势

对于任务提示 $q$，用旧策略 $\pi_{\theta_{\text{old}}}$ 并发采样一组 $G$ 条完整轨迹 $\{o_1, o_2, \dots, o_G\}$，分别送入确定性验证器得到标量奖励 $\{r_1, r_2, \dots, r_G\}$。每条轨迹的组内相对优势（Advantage）极其直观：

$$
\hat{A}_i = \frac{r_i - \operatorname{mean}(\{r_1, \dots, r_G\})}{\operatorname{std}(\{r_1, \dots, r_G\}) + \epsilon}
$$

随后用类似 PPO 的裁剪重要性采样比率 $\rho_{i,t}(\theta) = \frac{\pi_\theta(o_{i,t} \mid q, o_{i,<t})}{\pi_{\theta_{\text{old}}}(o_{i,t} \mid q, o_{i,<t})}$（仅对模型自身生成的 Token $t \in \mathcal{M}_i$ 计算，**所有外部工具返回 Token 严格掩码不参与梯度**！）并加上相对冻结参考模型 $\pi_{\text{ref}}$ 的 KL 约束：

$$
\mathcal{J}_{\text{GRPO}}(\theta) = \mathbb{E}_{q,\ \{o_i\}} \left[ \frac{1}{G} \sum_{i=1}^{G} \frac{1}{|\mathcal{M}_i|} \sum_{t \in \mathcal{M}_i} \Big( \min\big(\rho_{i,t}\hat{A}_i,\, \operatorname{clip}(\rho_{i,t}, 1-\varepsilon, 1+\varepsilon)\hat{A}_i\big) - \beta D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}}) \Big) \right]
$$

**2025–2026 关键工程改进（DAPO / Dr.GRPO 必知洞见）**：
标准 GRPO 在大规模实践中暴露出三个细微偏差，主流开源 RL 栈（如 veRL、OpenRLHF、TRL）已经吸收了对应修正：
1. **去除长度偏差（Token-Level Loss Aggregation / Dr.GRPO）**：原始公式对每条序列内部除以 $|o_i|$，会导致“答错时越啰嗦平均每 Token 惩罚越轻”的变相拉长效应。改为按全局有效 Token 总数归一化，并移除容易扭曲难题权重的 $\text{std}(r)$ 分母缩放（只保留 $r_i - \operatorname{mean}(r)$），能显著抑制无意义的超长复读。
2. **非对称裁剪上界（Clip-Higher, DAPO）**：将裁剪区间从对称 $[1-0.2, 1+0.2]$ 放宽为 $[1-0.2, 1+0.28]$，防止低概率的“灵光一现”探索性 Token 被过早截断导致策略熵坍塌（Entropy Collapse）。
3. **动态采样过滤全零/全满分题（Dynamic Sampling）**：如果某道题 $G=8$ 条轨迹全部失败（全 $0$）或全部成功（全 $1$），组内所有优势 $\hat{A}_i = 0$，**梯度完全为零，白白浪费训练步**！工程上在 Rollout 阶段直接过滤掉零方差组，只用有区分度（$0 < \text{pass\_rate} < 1$）的题目做反向传播。

### 2. 多轮 Agentic RL（Tool / Code Sandbox）异步系统架构

把 GRPO 从单轮数学题推向多轮代码与工具 Agent，系统架构变成了一条典型的**推理 Rollout + 沙箱集群 + 分布式训练**双引擎闭环：

```mermaid
flowchart LR
    Pool["任务与环境种子池 (Code Repos / SQL DBs / Mock Tool APIs)"] --> Gen["Rollout 推理引擎池 (vLLM / SGLang 权重热同步)"]

    subgraph MultiTurn["并发多轮交互 Rollout (每题 G=8 条独立轨迹)"]
        Gen --> Act["模型生成推理 + Tool Call"]
        Act --> Box["隔离沙箱池 (MicroVM / Docker / 只读工具环境)"]
        Box --> Obs["返回 Tool Observation (标记 env_mask=0)"]
        Obs --> Gen
    end

    MultiTurn --> Ver["确定性程序验证器 (pytest / SQL diff / 终态断言)"]
    Ver --> Filter{"动态过滤: 丢弃全 0 / 全 1 零方差组"}
    Filter -- "有效优势组" --> Train["策略更新引擎 (FSDP / Megatron 仅对 model_mask=1 算梯度)"]
    Train -. "每 N 步广播新权重 (NCCL Weight Sync)" .-> Gen
```

注意图中最关键的工程细节：
- **为什么必须用 vLLM / SGLang 跑 Rollout 而不是 PyTorch 原生 `generate()`？** 在 Agentic RL 里，**70–85% 的总壁钟时间都消耗在多轮自回归采样（Rollout）和等待沙箱执行上**！不借助 PagedAttention 和 Continuous Batching（详见 [[推理引擎与私有部署/02-现代推理引擎核心机制|现代推理引擎核心机制]]），吞吐直接慢 5–10 倍。
- **环境 Observation 严格零梯度掩码**：跟第 02 课 SFT 同理，沙箱返回的终端报错、文件片段、数据库 JSON 属于环境状态转移 $P(o_t \mid s_t, a_t)$，绝不参与重要性比率 $\rho_{i,t}$ 和 KL 散度计算。

## 工程实战代码：GRPO 组内优势、零方差过滤与多轮轨迹掩码模拟器

下面这段纯 Python 3.12+ 独立可运行代码，把 GRPO / Dr.GRPO 组内优势计算、零方差过滤、多轮 Token 级掩码和 PPO-Clip 代理目标清晰落地，帮助你彻底打通公式与实现之间的最后一厘米：

```python
from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class TrajectorySample:
    trajectory_id: str
    reward: float
    # 模拟该轨迹每个 token 的 (is_model_token, new_logp, old_logp, ref_logp)
    token_stats: list[tuple[bool, float, float, float]]


def compute_group_advantages(
    samples: list[TrajectorySample],
    *,
    normalize_std: bool = False,  # False 对应 Dr.GRPO 思路，避免小方差组被过度放大
    eps: float = 1e-6,
) -> list[float] | None:
    """
    计算一组 G 条轨迹的相对优势；若整组奖励方差为零（全对或全错），返回 None 触发动态采样跳过。
    """
    rewards = [s.reward for s in samples]
    if not rewards:
        return None
    mean_r = sum(rewards) / len(rewards)
    var_r = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)
    if var_r < 1e-9:
        # 零方差组梯度全零，跳过反传节省算力
        return None
    std_r = math.sqrt(var_r)
    if normalize_std:
        return [(r - mean_r) / (std_r + eps) for r in rewards]
    return [r - mean_r for r in rewards]


def grpo_token_level_loss(
    samples: list[TrajectorySample],
    advantages: list[float],
    *,
    clip_low: float = 0.2,
    clip_high: float = 0.28,  # DAPO Clip-Higher：保护低概率探索性 token 不被过早扼杀
    kl_beta: float = 0.02,
) -> dict[str, float]:
    """
    计算 Token 级归一化、严格屏蔽工具观察 token 的 Agentic GRPO 代理损失。
    """
    total_obj = 0.0
    total_kl = 0.0
    active_model_tokens = 0

    for sample, adv in zip(samples, advantages, strict=True):
        for is_model_token, new_lp, old_lp, ref_lp in sample.token_stats:
            if not is_model_token:
                # 工具/沙箱观察 token 严禁参与策略梯度或 KL 计算
                continue
            ratio = math.exp(max(-20.0, min(20.0, new_lp - old_lp)))
            clipped_ratio = max(1.0 - clip_low, min(1.0 + clip_high, ratio))
            surr = min(ratio * adv, clipped_ratio * adv)

            # Schulman k3 无偏非负 KL 近似: exp(ref - new) - (ref - new) - 1
            log_ratio_ref = max(-20.0, min(20.0, ref_lp - new_lp))
            kl_k3 = math.exp(log_ratio_ref) - log_ratio_ref - 1.0

            total_obj += surr - kl_beta * kl_k3
            total_kl += kl_k3
            active_model_tokens += 1

    if active_model_tokens == 0:
        raise ValueError("有效模型 token 数为 0")
    return {
        "grpo_loss": round(-total_obj / active_model_tokens, 5),
        "mean_kl": round(total_kl / active_model_tokens, 5),
        "active_model_tokens": active_model_tokens,
    }


if __name__ == "__main__":
    # 构造同一道代码/工具任务的 G=4 条多轮采样轨迹（包含 model token 与 env/tool token）
    group = [
        TrajectorySample("t1-pass-clean", 1.0, [(True, -0.4, -0.45, -0.5), (False, -9.0, -9.0, -9.0), (True, -0.3, -0.35, -0.4)]),
        TrajectorySample("t2-pass-retry", 0.9, [(True, -0.6, -0.55, -0.6), (False, -8.5, -8.5, -8.5), (True, -0.4, -0.42, -0.45)]),
        TrajectorySample("t3-fail-loop", 0.0, [(True, -0.7, -0.65, -0.6), (False, -7.0, -7.0, -7.0), (True, -0.8, -0.70, -0.65)]),
        TrajectorySample("t4-fail-format", -0.2, [(True, -1.1, -1.00, -0.9)]),
    ]
    advs = compute_group_advantages(group, normalize_std=False)
    assert advs is not None
    print("组内相对优势 (Dr.GRPO):", [round(a, 3) for a in advs])
    print("Token 级损失诊断:", grpo_token_level_loss(group, advs))

    # 演示全零分组自动触发动态过滤
    all_fail = [TrajectorySample(f"f{i}", 0.0, [(True, -0.5, -0.5, -0.5)]) for i in range(4)]
    print("全零组动态过滤结果:", compute_group_advantages(all_fail))
```

## 工程权衡与常见避坑

| 维度 | SFT 蒸馏 | 离线 DPO / KTO | Agentic RLVR（GRPO / DAPO） |
| --- | --- | --- | --- |
| **能力上限** | 追平或略低于教师模型 | 边界收敛优于 SFT，仍受限于离线采样覆盖面 | **可突破教师与初始基座上限**（通过沙箱试错涌现新策略） |
| **基础设施门槛** | 低（单机多卡 + 静态数据集即可） | 低–中（静态偏好对） | **高**（高并发隔离沙箱 + 异步 Rollout 引擎 + 权重同步 + 防作弊验证器） |
| **核心瓶颈** | 高质量纠错轨迹获取 | 长度偏置、Off-Policy 概率坍塌 | **沙箱并发吞吐、长尾卡死容器、全零组稀疏奖励与 Reward Hacking** |
| **最优工程组合** | **第一步（冷启动）**：快速建立格式与 20%+ 初始通过率 | 适合无客观验证器的主观风格、礼貌度与安全边界对齐 | **第二步（能力突破）**：在有硬验证器的任务上将 25% 通过率推升至 65%+ |

### 四个生产级 RLVR 踩坑警示

1. **跳过 SFT 冷启动直接对着“通过率 0%”的难题硬跑 RL**：如果初始模型在某类任务上采样 16 次连 1 次都过不了，整组奖励全为 `0`，GRPO 根本得不到任何梯度！务必构建**难度递进课程（Curriculum）**——先用 SFT 冷启动打通基础格式与中等难度题，确保训练池里大部分题目的初始 `pass@8` 落在 `10%–80%` 的黄金学习区间。
2. **沙箱环境慢拖垮整张 GPU 集群**：8 张 H100 等一个没有设超时的死循环 Python 单测干等 120 秒，算力利用率瞬间跌到 5%。生产 Rollout 沙箱必须设置**严格单命令超时（如 10–30 秒）、CPU/内存 cgroup 封顶、独立高并发容器池和异步管线化调度**。
3. **策略熵坍塌（Entropy Collapse）**：训练 300 步后，模型在所有测试上突然僵化、每次采样 8 条全吐出几乎一模一样的轨迹（失去探索能力），准确率停滞不前。监控指标务必盯紧 **Policy Entropy（策略熵）** 和 **平均响应长度曲线**：适当采用 DAPO Clip-Higher、提高采样温度（如 `T=1.0`）并维持适度 KL 锚定（或定期刷新 Reference）。
4. **把脆弱的 LLM-as-a-Judge 当成在线 RL 奖励函数**：除非实在没有客观程序验证器，否则绝不要直接拿一个小裁判模型跑在线 RL——在线 RL 是世界上最执着的对抗搜索器，不到 200 步就会把裁判模型的风格漏洞彻底刷穿（下一课专门深挖如何防御 Reward Hacking！）。

## 自检练习

### 问题 1
对比 PPO 与 GRPO，为什么 GRPO 在同等显卡集群上能支持更大模型或更长上下文的 Agentic RL？它付出的交换代价是什么？

<details>
<summary>查看参考答案与解析</summary>

1. **为什么省显存**：PPO 需要额外训练和维护一个与策略模型同等规模的 **Critic（Value Network）** 来估计每个 Token 的状态价值 $V(s_t)$，这几乎使可训练参数、梯度和优化器显存翻倍。GRPO 用“同一 Prompt 下采样一组 $G$ 条完整轨迹的组内相对奖励”替代了 Critic 基线，直接消除了整个 Value 网络。
2. **交换代价**：
   - **推理 Rollout 算力开销显著上升**：每道题需要并发采样 $G=8\sim 16$ 条完整多轮轨迹并跑完 $G$ 次沙箱验证；
   - **颗粒度更粗**：基础 GRPO 把整条轨迹的同一个终态优势广播到轨迹内所有模型 Token，在超长多轮轨迹（如 20 轮工具调用）中存在一定信用分配噪声，往往需要结合更干净的步数效率惩罚或过程验证信号。

</details>

### 问题 2
在运行 GRPO 训练代码 Agent 时，监控面板显示“每批 64 道题里有 42 道题的组内奖励方差为 0（其中 28 道全 0 分、14 道全 1 分）”。这种现象会怎样拖垮训练效率？该如何从数据和调度两层解决？

<details>
<summary>查看参考答案与解析</summary>

**后果：**
65% 的采样算力和沙箱执行时间全都花在了梯度恒等于 `0` 的样本上，有效 Batch Size 大幅缩水，梯度噪声激增且 GPU 利用率惨不忍睹。

**两层解法：**
1. **调度层（Dynamic Sampling）**：在 Rollout 阶段按需过量采样（Oversampling），直接丢弃全 0 和全 1 的零方差组，直到凑满目标数量的有区分度组再执行一次策略更新；
2. **数据与课程层（Curriculum Filtering）**：定期离线评估训练池每道题的 `pass@k`——把已经连续稳定 `pass@8 == 100%` 的过简单题目移出活跃训练池，把 `pass@16 == 0%` 的超纲题先通过强教师蒸馏/SFT 拆解降维，让活跃 RL 题池始终聚焦在 `10% < pass@8 < 85%` 的“最近发展区”。

</details>

### 问题 3
在多轮 Agentic RL 训练中，为什么必须在计算重要性采样比 $\rho_{i,t}$ 和 KL 散度 $D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})$ 时屏蔽所有外部工具返回的观察 Token（`is_model_token=False`）？如果不屏蔽会发生什么？

<details>
<summary>查看参考答案与解析</summary>

外部工具观察 Token 并非由策略 $\pi_\theta$ 采样产生，而是环境确定的反馈输入。如果不屏蔽：
1. 对于整条高奖励轨迹（$\hat{A}_i > 0$），梯度会试图拉高模型“预测环境报错/数据库 JSON 字符串”的对数概率，严重污染策略权重并诱导模型自己编造工具输出；
2. 对于负优势轨迹（$\hat{A}_i < 0$），梯度会扭曲模型对常见工具 JSON 格式和正常报错信息的语言建模能力，引发 KL 散度剧烈震荡甚至崩溃。

</details>

## 参考资料

- [Shao et al. (2024): DeepSeekMath — Pushing the Limits of Mathematical Reasoning in Open Language Models](https://arxiv.org/abs/2402.03300) — 正式提出 GRPO 算法与 Schulman 无偏 KL 近似的原始论文。
- [DeepSeek-AI (2025): DeepSeek-R1 — Incentivizing Reasoning Capability in LLMs via Reinforcement Learning](https://arxiv.org/abs/2501.12948) — 展示 RLVR 与 SFT 冷启动结合的里程碑技术报告。
- [Yu et al. (2025): DAPO — An Open-Source LLM Reinforcement Learning System at Scale](https://arxiv.org/abs/2503.14476) — 提出 Clip-Higher、Dynamic Sampling 与 Token-Level Loss 聚合等现代 GRPO 关键工程修正。
- [Liu et al. (2025): Understanding R1-Zero-Like Training (Dr. GRPO)](https://arxiv.org/abs/2503.20783) — 剖析标准 GRPO 长度偏置与标准差缩放偏置的经典分析。
- [veRL (Volcano Engine Reinforcement Learning for LLMs)](https://github.com/volcengine/verl) — 工业界广泛使用的 FSDP/Megatron + vLLM/SGLang 混合引擎 RL 框架。
