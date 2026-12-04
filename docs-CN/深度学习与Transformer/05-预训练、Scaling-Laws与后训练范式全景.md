---
title: "预训练、Scaling Laws 与后训练范式全景"
tags:
  - AI-Agent-Engineer
  - pretraining
  - scaling-laws
  - post-training
  - rlvr
  - test-time-compute
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 深度学习与Transformer/05-预训练、Scaling-Laws与后训练范式全景.md
translation_route: en/deep-learning-and-transformers/05-pretraining-scaling-laws-and-post-training-landscape
translation_default_route: zh-CN/深度学习与Transformer/05-预训练、Scaling-Laws与后训练范式全景
---

# 预训练、Scaling Laws 与后训练范式全景

> [!abstract] 核心心智模型
> - **大模型能力不是“一步练成的”，而是四阶段接力**：**预训练（Pre-training）**注入世界知识与语言压缩模型，**中期训练（Mid-training）**拓展长上下文与代码/推理高密度语料，**后训练（SFT / DPO / RLVR-GRPO）**把续写器塑造成听指令、会调工具、会自我纠错的 Agent，**测试时计算（Test-Time Compute）**则在推理阶段用更多思考 Token 换取更强解题准确率。
> - **Chinchilla 法则讲的是“训练算力最优（约 20 Token/参数）”，但 2026 工业界追求的是“推理经济性最优（Over-training）”**：为了把线上每百万 Token 推理成本压到极致，8B–32B 小模型会被喂进数万亿乃至数十万亿 Token（数百到上千 Token/参数），远超 Chinchilla 比例！
> - **2025–2026 后训练最大的范式跃迁是从人类主观打分（RLHF）走向可验证奖励强化学习（RLVR / GRPO）**：只要任务有确定性验证器（代码单测、数学答案、SQL 执行、工具状态断言），模型就能通过大规模试错自发涌现长思维链、回溯验证与自主纠错！

## 问题与直觉：为什么刚预训练完的 Base 模型根本没法直接做 Agent

如果你直接给一个未经后训练的纯预训练底座（Base Model）发一条请求：“请把这段会议纪要整理成 JSON 并调用日历 API”，它大概率会接着你的话续写出一份模拟考试题：“参考答案如下：问题 2：请把下面这段邮件翻译成法语……”

因为预训练阶段的目标只有一个——**在互联网海量文档上最大化下一个 Token 的预测似然**。Base 模型是一个极其博学但毫无对话意识、毫无工具边界的“世界文本模拟器”。把它变成今天能自主修代码、查文档、拒绝越权指令的生产级 Agent，靠的是一条环环相扣的训练与扩展流水线。

## 架构与机制：现代 LLM 能力诞生的四阶段全景图

```mermaid
flowchart LR
    S1["1. 预训练 (Pre-training): 数万亿 Token NTP 压缩世界知识 + 推理基座"] --> S2["2. 中期训练 (Mid-training): 高质代码/数学/合成推理 + RoPE 扩至 128K-1M"]
    S2 --> S3["3. 后训练 (Post-training): SFT 格式启动 -> DPO/RLHF 偏好对齐 -> RLVR/GRPO 可验证强化学习"]
    S3 --> S4["4. 测试时扩展 (Test-Time Compute): 思考 Token 预算 + 验证器搜索 / 多次采样投票"]
```

### 1. Scaling Laws 的两次范式演进

1. **训练算力最优（Chinchilla Scaling Law, Hoffmann et al. 2022）**：
   给定固定训练算力预算 $C \approx 6 N D$（$N$ 为参数量，$D$ 为训练 Token 数），损失随 $N$ 和 $D$ 呈幂律下降：
   $$L(N, D) = E + \frac{A}{N^\alpha} + \frac{B}{D^\beta}$$
   Chinchilla 指出：在仅考虑单次训练总 FLOPs 最优时，$N$ 与 $D$ 应等比例放大，最优配比约为 **$D \approx 20 N$**（即 70B 模型大约训 1.4T Token）。
2. **推理最优过训（Inference-Optimal Over-training，2024–2026 主流现实）**：
   Chinchilla 忽略了**线上推理总成本**！如果你的 8B 模型上线后要服务数亿用户、处理数万亿次推理请求，推理总算力远远超过训练算力。多花 10 倍训练算力给 8B 模型喂进 **15T+ Token（约 1,800 Token/参数）**，就能让一个 8B 轻量模型打平当年 70B 的效果，而推理显存与延迟直接省掉 8 倍！
3. **测试时计算扩展（Test-Time Compute Scaling，2024–2026 新轴线）**：
   除了训前堆大 $N$ 与 $D$，现在还可以在**推理时**让模型多生成思考链（Thinking Tokens）、在沙箱里跑测试再反思修正，或并行采样 $K$ 条路径用验证器筛选——把“思考时间”直接转化为难题准确率（如 SWE-bench 编程、数学证明、复杂多步工具规划）。

### 2. 后训练（Post-Training）三板斧对比

| 后训练范式 | 数据与反馈形态 | 核心优化目标直觉 | 典型赋予的能力与短板 |
| --- | --- | --- | --- |
| **SFT（监督微调）** | 高质量 `(Prompt, Ideal Response / Tool Trace)` 示范对 | 标准交叉熵模仿专家轨迹 | 极快教会对话格式、JSON/Tool Schema 协议与基础风格；但容易“死记硬背”（SFT memorizes），面对新错题缺乏自我纠错能力 |
| **DPO / RLHF（偏好对齐）** | 成对人类或强模型偏好 `(Prompt, Chosen, Rejected)` | 拉高好回复相对参考策略的似然比、压低坏回复，内置 KL 锚定 | 显著改善语气、遵循约束、拒答安全边界；但依赖主观偏好标注，在硬核代码/数学验证上易遭 Reward Hacking |
| **RLVR / GRPO（可验证奖励强化学习）** | 带**自动验证器**的任务（代码单测通过、数学精确匹配、工具沙箱断言） | 对同一题采样一组 $G$ 条轨迹，以组内相对优势更新策略 + 反向 KL 约束 | **催生真正 Agentic 能力**：长程规划、检查报错后主动回溯修正、学会在不确定时调用工具验证（详见 [[模型微调与Agentic RL/00-目录\|模型微调与 Agentic RL]]） |

## 工程实践：算力与推理成本量化估算器（Chinchilla vs 过训 vs 测试时算力）

用 50 行标准库 Python 把上述三条 Scaling 法则变成直观可算的工程预算账本：

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ModelTrainingSpec:
    name: str
    active_params_b: float     # 激活参数量（十亿，Dense 模型即总参数）
    train_tokens_t: float      # 训练总 Token 数（万亿）


def estimate_train_flops(spec: ModelTrainingSpec) -> float:
    """近似自回归 Transformer 训练总算力 C ≈ 6 * N_active * D（FLOPs）。"""
    n = spec.active_params_b * 1e9
    d = spec.train_tokens_t * 1e12
    return 6.0 * n * d


def estimate_h100_gpu_days(flops: float, *, effective_tflops_per_gpu: float = 400.0) -> float:
    """按实际有效算力（如 H100 BF16 ~40% MFU ≈ 400 TFLOPS）估算单卡 GPU 天数。"""
    flops_per_day = effective_tflops_per_gpu * 1e12 * 86_400
    return flops / flops_per_day


def compare_test_time_vs_model_size(
    *,
    small_cost_per_1m_out: float,
    large_cost_per_1m_out: float,
    small_thinking_tokens: int,
    large_thinking_tokens: int,
    answer_tokens: int = 400,
) -> None:
    """定量对比“小模型多思考（Test-Time Compute）”与“大模型少思考”的单次请求成本。"""
    small_total = small_thinking_tokens + answer_tokens
    large_total = large_thinking_tokens + answer_tokens
    c_small = (small_total / 1_000_000) * small_cost_per_1m_out
    c_large = (large_total / 1_000_000) * large_cost_per_1m_out
    print(f"Small+DeepThink ({small_total} out tok): USD {c_small:.5f}")
    print(f"Large+BriefThink ({large_total} out tok): USD {c_large:.5f}")


if __name__ == "__main__":
    specs = [
        ModelTrainingSpec("Chinchilla-style 70B (20 tok/param)", 70.0, 1.4),
        ModelTrainingSpec("Inference-Optimal 8B (1875 tok/param)", 8.0, 15.0),
        ModelTrainingSpec("Modern 32B Overtrained (1100 tok/param)", 32.0, 36.0),
    ]
    for s in specs:
        flops = estimate_train_flops(s)
        ratio = (s.train_tokens_t * 1e12) / (s.active_params_b * 1e9)
        gpu_days = estimate_h100_gpu_days(flops)
        print(f"{s.name:40s} | D/N={ratio:6.0f} | FLOPs={flops:.2e} | ~{gpu_days:,.0f} GPU-days")

    print()
    compare_test_time_vs_model_size(
        small_cost_per_1m_out=1.50,
        large_cost_per_1m_out=15.00,
        small_thinking_tokens=4_000,
        large_thinking_tokens=500,
    )
```

把输出数字看进脑子里：**同样约 $6 \times 10^{23}$ FLOPs 的训练算力**，Chinchilla 70B 训 1.4T Token 与 Inference-Optimal 8B 训 15T Token 耗费的训练算力几乎在同一量级——但后者上线后的推理成本只有前者的 **1/8**！而最后那段测试时算力对比也提醒我们：小模型花 4,000 个思考 Token（成本 USD 0.0066）有时依然比大模型花 500 个思考 Token（USD 0.0135）便宜一半——前提是你用评测集实测它确实达标且端到端延迟在 SLA 内！

## 工程权衡与常见陷阱

| 业务需求 | 优先技术手段 | 常见误区 |
| --- | --- | --- |
| 注入最新企业私有文档 / 实时业务数据 | **RAG + 工具查询**（绝不靠微调硬背动态事实！） | 以为微调 SFT 能替代知识库，结果天天重新训模型且幻觉率飙升 |
| 统一输出格式、极低延迟固定任务、降本替换大模型 | **SFT / 知识蒸馏 + 小模型** | 在 200 条未经清洗的脏数据上全量微调，导致模型通用能力彻底退化 |
| 提升复杂代码修复、多步工具规划与验算准确率 | **推理模型（Test-Time Compute）或 RLVR/GRPO 后训练** | 给简单意图分类也开最高 `reasoning_effort`，把 300 ms 交互拖成 15 秒卡顿 |
| 扩展模型处理超长代码库/合同能力 | 选择经过长文 Mid-training 且在“大海捞针 + 长文多跳推理”实测通过的模型 | 迷信模型卡标称的“支持 1M 上下文”，不测有效上下文衰减 |

**经典工程忠告：“先 Prompt + 上下文工程 + RAG + 确定性 Harness，最后再考虑微调！”**
绝大多数软件团队 90% 的 Agent 痛点都能通过工具契约设计、上下文预算裁剪、评测驱动迭代和合理路由解决；只有在明确遇到**延迟/成本硬墙**、**高度重复的领域格式/工具语法**、或者拥有**可自动验证的 RLVR 反馈闭环**时，进入 [[模型微调与Agentic RL/00-目录|模型微调与 Agentic RL]] 才真正高 ROI。

## 自测题

1. **为什么 2024–2026 年的开源小模型（如 7B–14B 级别）普遍训练了 10T–36T Token，远远违背了 Chinchilla 论文的“每参数约 20 Token”最优比例？**

<details>
<summary>查看参考答案与解析</summary>

Chinchilla 的 $D \approx 20 N$ 优化的仅仅是“**单次预训练阶段**的算力投入与最终 Loss 曲线”，完全没有把模型上线后生命周期内的**推理算力与显存成本**算进总账。生产级 8B 模型可能被全球数百万开发者和海量 Agent 并发调用数百亿次，推理总成本远大于一次性训练成本；在训练期刻意“过训（Over-training）”让小模型吞下远超 Chinchilla 比例的高质量数据，虽然边际训练效率下降，却换来了长期数量级的推理显存与单价优势。

</details>

2. **为什么说“SFT 容易死记（Memorize），而 RLVR / GRPO 更容易泛化出跨题目的自我纠错行为”？**

<details>
<summary>查看参考答案与解析</summary>

SFT 只给模型看一条条完美无瑕的标准答案并最小化交叉熵——模型很少在训练分布里见到“自己写错了 → 看到报错信息 → 反思定位 → 修正通过”的完整试错恢复过程，遇到稍偏离模板的新题就容易一路错到底。而 RLVR / GRPO 让模型在可自动验证的环境（如单元测试、数学核验器、沙箱终端）中自主采样多条轨迹，只要最终通过验证就给正向奖励——这直接激励模型探索出“先分解验证、发现不对立刻回溯重来”的元认知搜索策略，泛化能力显著更强。

</details>

3. **某团队发现他们的客服 Agent 经常答错公司上周刚更新的退换货政策，决定把 50 份最新政策文档做成 SFT 微调数据去微调开源 8B 模型。请指出这个方案的三个严重缺陷并给出更优架构。**

<details>
<summary>查看参考答案与解析</summary>

缺陷：(1) **知识时效与维护灾难**：政策每周都在变，不可能每次改一条规则就重训和重新回归验证一次模型；(2) **微调不擅长精准记忆新事实且易引发灾难性遗忘**：在 50 份文档上强行多轮微调不仅难以保证精确引用条款数字，还会破坏模型原本的通用推理和工具调用能力；(3) **缺乏来源可追溯与权限隔离**：微调进权重的知识无法附带精确出处链接，也无法按用户权限动态撤回。更优架构是采用 **现代 RAG（混合检索 + 重排 + 强制引用，见 [[RAG/00-目录|RAG]]）** 搭配版本化文档库，做到秒级更新、精确引用与零训练成本。

</details>

## 参考资料

- [Training Compute-Optimal Large Language Models (Chinchilla, Hoffmann et al., 2022)](https://arxiv.org/abs/2203.15556) — 奠定参数与数据量联合扩展律的里程碑论文。
- [Beyond Chinchilla-Optimal: Accounting for Inference in Language Model Scaling Laws (Sardana et al., ICML 2024)](https://arxiv.org/abs/2401.00448) — 严谨推导推理最优过训的经济学数学模型。
- [Direct Preference Optimization (DPO, Rafailov et al., NeurIPS 2023)](https://arxiv.org/abs/2305.18290) — 无需独立奖励模型的简洁偏好对齐推导。
- [DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning (2025)](https://arxiv.org/abs/2501.12948) — 展示大规模 RLVR/GRPO 催生自主反思与长思维链的代表性研究。
- [Scaling LLM Test-Time Compute Optimally can be More Effective than Scaling Model Parameters (Snell et al., 2024)](https://arxiv.org/abs/2408.03314) — 定量分析测试时计算扩展与模型参数扩展的权衡边界。
