---
title: "任务级多 Trial 评测"
tags:
  - AI-Agent-Engineer
  - llm
  - evaluation
  - trials
aliases:
  - 模型候选评测协议
difficulty: intermediate
estimated_minutes: 55
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 现代LLM与推理模型/06-任务级多Trial评测.md
translation_route: en/modern-llms-and-reasoning/06-task-level-multi-trial-evaluation
translation_default_route: zh-CN/现代LLM与推理模型/06-任务级多Trial评测
---

# 任务级多 Trial 评测

> [!abstract] 核心心智模型
> - **永远分清“测了 20 道不同的题”与“每道题重复跑了 3 次 Trial”**：大样本题目数测量的是分布覆盖面，同一 `case_id` 上的多 `trial_id` 重复运行才测量**单任务稳定性与尾部方差**——两者绝不能混为一谈。
> - **对 Agent 任务，必须同时看 `Pass@k` 与 `Pass^k`**：`Pass@k` 衡量“试 $k$ 次至少成功一次的能力上限”，而生产客服或工单 Agent 真正关心的是 **`Pass^k`（连续 $k$ 次全部稳定的可靠下限）**。
> - **严禁删掉超时和解析失败的“难看异常值”，并诚实面对小样本分位数**：每候选只有 6 次教学 Trial 时，nearest-rank `p95` 实际上就是样本最大值，绝不能包装成生产级 SLA 承诺。

## 问题与直觉：为什么“评测准确率 85%”的 Agent 上线后用户觉得“十次里有四次不靠谱”？

假设你在对比两款 Agent 候选模型：
- **模型 A**：每道任务跑 1 次成功概率是 85%，看起来挺不错；但你的 Agent 任务包含连续 5 个独立环节，每次遇到随机采样抖动都会翻车——如果每轮用户期待连续 3 次同类型操作都稳定成功（`Pass^3`），`0.85^3 = 61.4%`！用户的主观体验立刻变成“经常抽风”。
- 更糟的是，如果工程师在跑评测时，看到某条请求超时报错就手工重跑并**覆盖掉了失败记录**，或者只把 30 道题每题跑 1 次就宣称“样本量 30 次、波动很小”，最终汇报的数字全是被美化的假象。

多 Trial 评测协议的目的不是假装把随机性变零，而是**用严谨的数据结构把方差、尾延迟、隐藏思考 Token 波动和失败分布全部照妖镜般暴露出来**。

## 架构与机制：五层可追溯实体模型与 `Pass@k` vs `Pass^k`

```mermaid
flowchart LR
    T["Task（任务契约与成功标准）"] --> C["Case（冻结输入 + 初始状态，带 case_id）"]
    C -->|"每个候选重复跑 k 次"| TR["Trial（单次独立运行，全局唯一 trial_id）"]
    TR --> TRC["Trace（完整快照指纹 + 思考/可见 Token + 工具步数 + 延迟 + 重试）"]
    TRC --> OUT["Outcome（外部确定性 Grader / 校准 Rubric 判定 + 失败分类）"]
```

### 1. 五个精确建模实体

| 实体 | 工程含义 | 唯一性要求 |
| --- | --- | --- |
| **`task`** | 业务待完成目标、成功口径与风险切片定义 | 版本化任务契约 ID |
| **`case`** | 一份冻结的输入、环境初态与期望证据（按风险分切片） | 评测集内唯一 `case_id` |
| **`trial`** | 某候选模型在某条 `case` 上的一次独立完整执行 | **全库全局唯一 `trial_id`**（同一 `case_id` 应对应多个 `trial_id`） |
| **`trace`** | 本次运行的实际回传模型版本、思考 Token、工具调用、超时与耗时 | 1:1 绑定 `trial_id` |
| **`outcome`** | 外部确定性 Verifier 或校准 Rubric 给出的终态通过与错误类别 | 可复算、可审计 |

### 2. `Pass@k` vs `Pass^k`：能力上限 vs 生产稳定性

对于同一道任务重复独立运行 $k$ 次（设单次独立成功率为 $p$）：

- **$\text{Pass@}k = 1 - (1 - p)^k$**：**至少成功一次**的概率。适合有外部确定性单测兜底、允许系统生成多份候选方案再自动挑出唯一通过单测解的场景（例如 Coding Agent 多次尝试修 Bug 并跑 `pytest`）。
- **$\text{Pass}^k = p^k$**：**连续 $k$ 次全部成功**的概率。正如 $\tau$-bench 等 Agent 基准所强调的，它直接刻画**面向终端用户的生产可靠性**——当单次成功率 $p = 0.80$ 时：
  - $\text{Pass@}3 = 1 - 0.2^3 = 99.2\%$（看起来像完美神器！）
  - $\text{Pass}^3 = 0.8^3 = 51.2\%$（真实生产里几乎抛硬币！）

这就是为什么单跑 1 次 Trial 根本看不出两个同样均值 80% 的模型谁更稳：模型 X 在 80% 的题上 3 次全对、20% 必错（定位清楚、极易修补）；模型 Y 在 100% 的题上都是随机对 80%、错 20%（线上处处不可控）！

## 工程实践：冻结评测协议与防失真聚合计算

### 运行实验前的六条硬纪律

1. **先热身（Warm-up）再计时**：各候选先跑 2–3 条不计入指标的预热请求，把 TCP/TLS 建连、首次冷启动或 Prompt Cache 预热状态按真实业务场景固定好；
2. **交错随机化执行顺序**：不要把候选 A 全放上午低谷跑、候选 B 全放晚高峰跑；将候选与 Case 交错调度，抵消云端拥塞时段偏差；
3. **严格区分 `case_count` 与 `min_trials_per_case`**：每个候选必须在**完全相同的 `case_id` 集合**上、每个 `case` 至少运行 $k$ 次（如 $k \ge 3$），缺题或少次直接拒算；
4. **100% 保留失败 Trial**：网络超时、限流 429、安全误拒（False Refusal）、JSON 解析崩溃都必须原样记入 `trial` 表，按失败类别统计，严禁剔除“离群值”；
5. **核算真实单任务总成本**：把 `input_tokens`、缓存命中折扣、`reasoning_tokens`（思考 Token）与可见 `output_tokens` 全部算入；
6. **诚实对待小样本分位数**：当每候选只有 6 次教学 Trial 时，nearest-rank `p95` 等于样本最大值，只能描述当前记录、绝不能当成统计稳定的生产 SLA 证明——生产压测须结合足够样本量、时间窗口和 Bootstrap 置信区间。

下面用 Python 3.12+ 展示如何按 `case_id` 分组校验重复次数并同时计算平均成功率、近似 `Pass^k` 与无失真失败分类：

```python
from __future__ import annotations
import math
from collections import Counter, defaultdict
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class TrialRecord:
    trial_id: str
    case_id: str
    passed: bool
    failure_category: str  # "none", "schema_error", "tool_error", "timeout", "refusal"
    latency_ms: int
    cost_usd: float


def aggregate_candidate_trials(
    trials: list[TrialRecord],
    *,
    required_min_trials_per_case: int = 3,
) -> dict[str, object]:
    if not trials:
        raise ValueError("trials must not be empty")

    # 1. 强校验 trial_id 全局唯一，防止重复导入污染统计
    ids = [t.trial_id for t in trials]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate trial_id detected")

    # 2. 按 case_id 分组核验每题重复次数，绝不用总题数冒充重复次数
    by_case: dict[str, list[TrialRecord]] = defaultdict(list)
    for t in trials:
        by_case[t.case_id].append(t)

    min_per_case = min(len(group) for group in by_case.values())
    if min_per_case < required_min_trials_per_case:
        raise ValueError(
            f"insufficient repeats: min_trials_per_case={min_per_case} < {required_min_trials_per_case}"
        )

    # 3. 计算整体均值与每题全部通过率（近似 Pass^k 稳定性信号）
    mean_pass = sum(t.passed for t in trials) / len(trials)
    all_pass_cases = sum(1 for grp in by_case.values() if all(t.passed for t in grp)) / len(by_case)

    latencies = sorted(t.latency_ms for t in trials)
    # nearest-rank p95（小样本时需在报告中显式标注仅作描述统计）
    p95_idx = max(0, math.ceil(0.95 * len(latencies)) - 1)
    failures = Counter(t.failure_category for t in trials if not t.passed)

    return {
        "trial_count": len(trials),
        "case_count": len(by_case),
        "min_trials_per_case": min_per_case,
        "mean_pass_rate": round(mean_pass, 4),
        "all_trials_pass_case_rate": round(all_pass_cases, 4),
        "p95_latency_ms": latencies[p95_idx],
        "avg_cost_usd": round(sum(t.cost_usd for t in trials) / len(trials), 6),
        "failure_breakdown": dict(sorted(failures.items())),
    }
```

## 工程权衡与常见误区

| 常见误区 | 真实失真后果 | 工程修正 |
| --- | --- | --- |
| “30 道题各跑 1 次就当 30 次重复 Trial” | 完全看不见单题上的采样方差与 `Pass^k` 崩盘 | 强制记录并校验 `min_trials_per_case >= 3`（高风险任务 5–10 次） |
| “手动把超时和拒答的几条删掉，说它们不算模型质量” | 上线后用户照样撞上超时和误拒，实际可用性大幅低于评测 | 100% 保留全部 Trial，并用 `failure_breakdown` 透明拆出超时/拒答/Schema/工具失败 |
| “看完结果发现候选 A 差 1%，顺手改了两个难 Case 或调了权重” | 事后操纵（p-hacking），彻底破坏选型公正性与审计价值 | 任何 Case、门槛或权重修改都必须升级评测协议版本号并全量重跑 |
| “每候选只跑 6 次 Trial 就宣布 P95 延迟稳低于 2 秒” | 小样本分位数方差极大，随时被线上真实尾延迟打脸 | 区分“开发期小样本快速筛查”与“准生产大样本负载压测”，报告置信区间 |

## 练习与自测

动手练习：选 2 个候选模型和 10 道核心业务 Case，每题各跑 3 次 Trial（共 60 次运行，交错顺序执行），用上面的 `aggregate_candidate_trials` 输出 `mean_pass_rate`、`all_trials_pass_case_rate`、`p95_latency_ms`、`avg_cost_usd` 与 `failure_breakdown`，严禁删除任何超时或格式失败记录。

1. 两个候选模型在 10 道题、每题 3 次 Trial 上的平均通过率都是 `80%`：候选 A 有 8 道题 3 次全对、2 道题 3 次全错；候选 B 全部 10 道题各自都是 2–3 次随机成败。两者在工程上有什么区别？哪个更好治理？
<details>
<summary>查看参考答案与解析</summary>

- **候选 A（确定性边界清晰，`all_trials_pass_case_rate = 80%`）**在常规路径上极其稳定，失败高度集中在 2 道特定难切片上，工程师可以精准分析那 2 道题的共性、补检索或加规则兜底；
- **候选 B（高方差抖动，`all_trials_pass_case_rate` 显著偏低）**在所有题目上都可能随机抽风，生产中用户会感觉处处不可预测，极难通过局部补丁根治。这正是必须看 `Pass^k` / 按 Case 重复统计的价值。
</details>

2. 在 Coding Agent 与企业客服退款 Agent 这两种场景下，分别应该更看重 `Pass@k` 还是 `Pass^k`？为什么？
<details>
<summary>查看参考答案与解析</summary>

- **Coding Agent 更看重 `Pass@k`（同时兼顾成本）**：因为有编译器和单元测试作为 100% 客观的外部 Verifier，系统允许尝试 3 次生成补丁，只要有 1 次跑通全部单测就能交付正确代码；
- **客服退款 Agent 必须死盯 `Pass^k`**：真实对话里每次回复和动作都会直接面向用户或外部系统，不能“先胡乱试错三次再挑对的一次给客户”，单次失败就可能造成投诉或越权损失。
</details>

3. 为什么评测协议禁止把“测试过程中网络超时的 Trial”直接剔除出统计样本？
<details>
<summary>查看参考答案与解析</summary>

- 在生产环境中，上游供应商的尾延迟抖动、限流和偶发超时是真实用户体验和可靠性的一部分。
- 剔除超时记录会人为美化慢速/不稳定服务商的成功率和 P95 延迟，导致上线后触发严重超时雪崩。正确做法是保留记录并在 `failure_breakdown` 中清晰单列 `timeout` 占比。
</details>

4. 为什么在仅有 6 个样本的教学或冒烟评测中，算出 nearest-rank `p95 = 1800ms` 不能作为“线上 P95 延迟小于 2 秒”的 SLA 证明？
<details>
<summary>查看参考答案与解析</summary>

- 样本量 $n=6$ 时，$\lceil 0.95 \times 6 \rceil = 6$，所谓 `p95` 仅仅是这 6 次运行里的最大值，统计置信区间极其宽泛，且未覆盖生产高峰并发与长尾输入分布。
- 它只能用于确定性脚本复现与初步排错；真实 SLA 证明需要大样本分层压测与置信区间估计。
</details>

## 下一步与相关课程

- 深入分层评测集构建、统计检验与回归闭环：[[评测体系/00-目录|Agent 评测体系与回归闭环]]。
- 下一节进入 [[现代LLM与推理模型/07-Pareto权衡与敏感性分析|07 Pareto 权衡与敏感性分析]]，学习如何在通过硬门槛的合格集合中识别 Pareto 前沿、检验权重敏感性，并用 **Cascade/Model Routing** 突破单一模型的成本-质量天花板！

## 参考资料

- [Stanford CRFM: HELM](https://crfm.stanford.edu/helm/index.html)
- [Yao et al.: tau-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains (`Pass^k`)](https://arxiv.org/abs/2406.12045)
- [Chen et al.: Evaluating Large Language Models Trained on Code (`Pass@k`)](https://arxiv.org/abs/2107.03374)
- [Google AI for Developers: Gemini Model Versions](https://ai.google.dev/gemini-api/docs/models)
- [Anthropic: Claude Model IDs and Versions](https://platform.claude.com/docs/en/about-claude/models/model-ids-and-versions)
