---
title: "Pareto 权衡与敏感性分析"
tags:
  - AI-Agent-Engineer
  - llm
  - pareto
  - model-routing
  - decision-analysis
aliases:
  - 模型选择多目标决策
  - 级联模型路由与 Pareto 权衡
difficulty: intermediate
estimated_minutes: 60
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 现代LLM与推理模型/07-Pareto权衡与敏感性分析.md
translation_route: en/modern-llms-and-reasoning/07-pareto-trade-offs-and-sensitivity-analysis
translation_default_route: zh-CN/现代LLM与推理模型/07-Pareto权衡与敏感性分析
---

# Pareto 权衡与敏感性分析

> [!abstract] 核心心智模型
> - **先剪掉被全面支配的弱候选，再在 Pareto 前沿上做显式业务权衡**：如果候选 A 在质量、P95 延迟和单位成本上都不差于 B 且至少一项严格更优，就直接淘汰 B，把人类决策精力聚焦在真正需要取舍的前沿方案上。
> - **绝不用“当前候选集的 Min-Max 动态归一化”，改用锚定硬门槛的预算余量（Headroom Utility）**：动态 Min-Max 会引发经典的**秩反转（Rank Reversal）**——往表里随便塞进一个垃圾候选，原本的第 1 名竟然变成第 2 名！
> - **级联与模型路由（Cascade / Model Routing）能直接突破单一模型的 Pareto 前沿**：80% 常规请求由轻量快模型解决，仅 20% 置信度不足或校验失败的难题升级到旗舰推理模型，常以接近小模型的价格拿到接近旗舰推理模型的端到端质量。

## 问题与直觉：为什么“买一个全能大模型”几乎总是在多目标权衡里输给“双层路由”？

经过硬门槛过滤和多 Trial 实测后，团队手里通常会剩下 3–4 个全部合规的候选：
- **候选 Alpha（旗舰推理模型）**：成功率 92%，P95 延迟 6.8 秒，单任务成本 `0.045 USD`；
- **候选 Beta（中档主力模型）**：成功率 86%，P95 延迟 2.4 秒，单任务成本 `0.012 USD`；
- **候选 Gamma（轻量快速模型）**：成功率 78%，P95 延迟 0.9 秒，单任务成本 `0.002 USD`；
- **候选 Delta（旧代重型模型）**：成功率 82%，P95 延迟 5.5 秒，单任务成本 `0.030 USD`。

这里立刻发生两件发人深省的事：
1. **Delta 被 Beta 全面支配（Dominated）**：Beta 比 Delta 质量更高（86% > 82%）、延迟更快（2.4s < 5.5s）、价格更便宜（`0.012 USD` < `0.030 USD`）。无论你怎么调权重，选 Delta 永远是非理性的——立刻剪枝淘汰！
2. **Alpha、Beta、Gamma 构成单一模型的 Pareto 前沿**——可如果业务既想要 90%+ 的高成功率、又把单任务预算死死卡在 `0.012 USD` 以内呢？这时候单挑任何一个独立模型都做不到，必须跳出“单模型思维”，引入**级联路由（Cascade Routing）**！

## 架构与机制一：Pareto 前沿、无秩反转归一化与声明权重敏感性

### 1. 预算余量归一化（拒绝动态 Min-Max 陷阱）

不同指标方向和量纲完全不同：质量（`task_success`）越大越好，而 `p95_latency_ms` 和 `avg_cost_usd` 越小越好。

**千万不要**拿当前列表的 `(x - min) / (max - min)` 做相对归一化——那会导致只要往候选池里新增或删除一个垫底候选，其余合格候选的相对得分和排名顺序就会莫名其妙翻转！

正确做法是**锚定事前写死的硬预算门槛（Budget Headroom）**，且在报告中永远同步保留原始单位数值：

$$\text{latency\_headroom} = \max\left(0,\; 1 - \frac{\text{p95\_ms}}{\text{latency\_gate\_ms}}\right), \qquad \text{cost\_headroom} = \max\left(0,\; 1 - \frac{\text{avg\_cost}}{\text{cost\_gate}}\right)$$

由于分母是固定不变的业务预算红线，每个合格候选的得分**完全独立于其他候选的增删**，彻底消灭秩反转！

### 2. 三组预注册声明权重情景（Sensitivity Analysis）

加权总分永远只是辅助视角，而不是客观真理。为了防止团队无意中“挑了一组刚好让偏好模型赢的权重”，在跑分前先冻结三组代表不同业务偏好的情景：
- **Baseline（均衡情景）**：质量 0.55 / 延迟 0.20 / 成本 0.25；
- **Quality-First（质量优先）**：质量 0.75 / 延迟 0.10 / 成本 0.15；
- **Efficiency-First（效率成本优先）**：质量 0.35 / 延迟 0.30 / 成本 0.35。

如果三组情景下第一名发生切换（`winner_stable_across_declared_weights = false`），报告必须大字标出**“结论对业务偏好敏感”**，把原始指标和 Pareto 前沿摆上桌由产品与技术负责人拍板签字，绝不假装存在唯一“数学最优解”。

> [!note] 离散权重情景的统计边界
> 仅对比三组预注册权重点（如第 8 课离线评分卡中的 `sensitivity_scope: declared_weight_sets_only`）只能证明在这三个点上赢家是否变化，**不等于证明在连续权重空间全部稳定，也不包含小样本 Trial 方差**。如果第一名与第二名总分差距小于 Trial 测量噪声，应视为平局按风险和可维护性决断。

## 架构与机制二：2026 核心降本增效武器——Cascade & Model Routing

看下面这张架构图，理解为什么“快模型前置 + 确定性验证/置信度路由 + 旗舰推理模型兜底”能够**在成本-质量二维平面上直接跳出所有单一模型的 Pareto 边界**：

```mermaid
flowchart LR
    REQ["用户任务请求"] --> ROUTE{"1. 轻量前置分类 / 复杂度路由（规则或微小型分类器）"}
    ROUTE -->|"明确高难（跨文件重构 / 复杂条款冲突）"| STRONG["旗舰推理模型（开启 Medium/High 思考预算）"]
    ROUTE -->|"常规路径（约 80% 流量）"| FAST["轻量快速模型（低成本 / 极速 TTFT）"]
    FAST --> VER{"2. 确定性 Verifier / 置信度与证据检查"}
    VER -->|"通过全部契约校验（约 75% 直接结案！）"| DONE["直接返回结果（低延迟 + 极低成本）"]
    VER -->|"校验失败 / 证据缺失 / 低置信度（约 25% 升级）"| STRONG
    STRONG --> VER2["终态校验与安全护栏"] --> DONE
```

算一笔极其震撼的真实工程账（沿用开头数据）：
- 全量直接调旗舰推理模型 Alpha：成功率 **92%**，平均成本 **`0.045 USD`/次**；
- 采用级联路由（Gamma 先跑 100% 流量，确定性 Schema/证据/置信度检查拦下 25% 疑难件升级给 Alpha 兜底）：
  - 平均单次成本：$0.002 + 0.25 \times 0.045 = 0.01325\text{ USD}$（**直接省下 70.5% 的账单！**）；
  - 平均延迟大幅下降（75% 的用户享受 0.9 秒极速响应！）；
  - 端到端成功率稳定在 **90%–91.5%**，把原本 `0.012 USD` 价位的中档单模型（86%）远远甩在身后！

**级联路由生效的唯一硬前提**：你必须拥有**廉价、靠谱的升级判别器（Escalation Gate）**——例如代码单元测试、JSON 证据偏移校验、检索覆盖率检查或经过校准的置信度阈值。如果连快模型什么时候答错了都检测不出来，级联就无法准确触发升级！

## 工程实践：Python 3.12+ Pareto 支配剪枝与级联路由收益模拟器

```python
from __future__ import annotations
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class CandidatePoint:
    name: str
    quality: float       # 越高越好 [0, 1]
    p95_ms: float        # 越低越好
    avg_cost_usd: float  # 越低越好


def dominates(a: CandidatePoint, b: CandidatePoint) -> bool:
    """A 支配 B：A 在全部目标上都不差于 B，且至少一项严格更优。"""
    not_worse = (
        a.quality >= b.quality
        and a.p95_ms <= b.p95_ms
        and a.avg_cost_usd <= b.avg_cost_usd
    )
    strictly_better = (
        a.quality > b.quality
        or a.p95_ms < b.p95_ms
        or a.avg_cost_usd < b.avg_cost_usd
    )
    return not_worse and strictly_better


def pareto_frontier(candidates: list[CandidatePoint]) -> list[CandidatePoint]:
    return [
        cand for cand in candidates
        if not any(other.name != cand.name and dominates(other, cand) for other in candidates)
    ]


def simulate_cascade(
    fast: CandidatePoint,
    strong: CandidatePoint,
    *,
    escalation_rate: float,
    cascade_quality: float,
) -> CandidatePoint:
    """估算快模型 + 确定性校验升级到强推理模型的期望单位成本与尾部特征。"""
    if not 0.0 <= escalation_rate <= 1.0:
        raise ValueError("escalation_rate must be in [0, 1]")
    expected_cost = fast.avg_cost_usd + escalation_rate * strong.avg_cost_usd
    # 只要升级率 > 5%，P95 尾部必然落在升级路径（快模型 + 强模型串联耗时）
    p95_est = (fast.p95_ms + strong.p95_ms) if escalation_rate >= 0.05 else fast.p95_ms
    return CandidatePoint(
        name=f"cascade({fast.name}->{strong.name}@{escalation_rate:.0%})",
        quality=cascade_quality,
        p95_ms=round(p95_est, 1),
        avg_cost_usd=round(expected_cost, 5),
    )
```

看清楚 `simulate_cascade` 里那行犀利的延迟提醒：**级联路由虽然大幅压低了 P50 平均延迟与总账单，但如果升级率超过 5%，那些被二次升级的请求会同时经历“快模型耗时 + 强模型耗时”，因此 P95 尾延迟反而可能略高于直接调强模型！** 如果你的业务更在意极低 P95 延迟，可以改用**前置意图路由（Router）**一次性直达强模型，避免二次串联等待。

## 工程权衡与常见误区

| 常见误区 | 隐患 | 工程改进 |
| --- | --- | --- |
| “对候选指标用当前列表的 Min-Max 归一化” | 加入或剔除一个差候选会导致前两名排名莫名翻转（秩反转） | 使用锚定硬预算红线的 Headroom Utility，并永远展示原始单位数值 |
| “把违规候选一起算分，备注一句‘需法务确认’” | 管理层看到高分往往施压绕过合规底线 | 硬门槛未通过者严禁参与评分和 Pareto 排序 |
| “看完分数后微调权重直到心仪模型拿第一” | 沦为先射箭再画靶子的伪科学 | 事前冻结三组声明权重情景，赢家变动时明确报告“偏好敏感” |
| “上了级联路由却没测升级判别器的漏报率” | 快模型自信地答错且骗过了弱判别器，导致端到端质量大跌 | 优先将确定性单测、Schema 偏移检查或校准置信度作为升级触发器，并单独评测假阴性率 |

## 练习与自测

动手练习：用本节的 `pareto_frontier()` 和 `simulate_cascade()` 输入 4 个匿名候选（故意造 1 个被支配候选）外加 1 个级联方案，观察支配剪枝结果以及级联方案在成本、质量与 P95 延迟三者上的真实取舍。

1. 为什么用候选池内部的 Min-Max 动态归一化（`(x - min) / (max - min)`）给模型打分存在严重的数学陷阱？如何消除？
<details>
<summary>查看参考答案与解析</summary>

- **陷阱（秩反转 / Rank Reversal）**：每个候选的归一化得分取决于全表极值 `min` 和 `max`。当你往表里多放一个又慢又贵的垫底模型时，所有合格模型在延迟和成本轴上的相对分差会被突然压缩，原本综合排第 1 的高效模型可能瞬间掉到第 2 名！
- **解法**：改用独立于其他候选的固定业务锚点归一化——例如相对于硬预算上限的余量 `max(0, 1 - value / gate)`，并在报告中同时展示原始指标值。
</details>

2. 在什么业务条件下，**级联路由（先调快模型 → 校验失败再升级推理模型）**最容易同时赢得成本和质量？在什么条件下它反而不如**前置直接路由（Router）**？
<details>
<summary>查看参考答案与解析</summary>

- **级联路由大胜**：存在廉价、高精度的确定性校验器（如代码单测、SQL 语法/执行校验、JSON 原文偏移校验），且大部分流量（65%–85%）都能被快模型一次通过。
- **前置直接路由更优**：1）缺乏可靠的事后自动验错手段（快模型答错了你也查不出来）；或 2）业务对 P95 尾延迟要求极其苛刻，无法接受升级路径承受“快模型 + 强模型”的双倍串联耗时。
</details>

3. 如果三组声明权重情景（均衡、质量优先、效率优先）算出了不同的第一名，这说明你的评分卡坏了吗？团队应该如何收尾？
<details>
<summary>查看参考答案与解析</summary>

- **没坏——这恰恰说明评分卡诚实揭示了真实的业务取舍！**
- 此时绝不该偷偷改权重硬凑“稳定赢家”，而应把结论标为“偏好敏感”，将 Pareto 前沿上这几个互不支配候选的原始质量、延迟、成本、失败样本与残余风险摆给业务与技术责任人，共同决定本次发布更看重质量还是效率，并签字记入决策记录与下次重评触发条件。
</details>

4. 为什么一份可审计的模型决策记录必须写明“重新评测触发器（Re-evaluation Triggers）”？举出三个常见触发器。
<details>
<summary>查看参考答案与解析</summary>

- 2026 年模型价格、能力和政策变化极快，今天处于 Pareto 前沿的最优解半年后可能已被全面支配。
- 常见触发器：1）主力模型收到供应商退役通知或静默漂移告警；2）新发布模型在同价位带来 30%+ 成本下降或推理能力代际跃升；3）线上分布漂移导致关键切片指标跌破发布门禁或数据合规条款到期。
</details>

## 下一步与相关课程

- 现在进入实战检验：[[现代LLM与推理模型/08-项目-可审计模型选择评分卡|08 项目：可审计模型选择评分卡]]，亲手跑通完整离线评分卡 CLI 与全部 20 项单元测试！

## 参考资料

- [Stanford CRFM: HELM: Holistic Evaluation of Language Models](https://crfm.stanford.edu/helm/index.html)
- [Chen et al.: FrugalGPT: How to Use Large Language Models While Reducing Cost and Improving Performance](https://arxiv.org/abs/2305.05176)
- [NIST: Generative Artificial Intelligence Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
- [Mitchell et al.: Model Cards for Model Reporting](https://doi.org/10.1145/3287560.3287596)
