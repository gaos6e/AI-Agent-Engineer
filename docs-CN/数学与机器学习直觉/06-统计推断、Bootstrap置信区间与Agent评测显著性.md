---
title: "统计推断、Bootstrap 置信区间与 Agent 评测显著性"
tags:
  - AI-Agent-Engineer
  - statistics
  - bootstrap
  - confidence-interval
  - evaluation
  - ab-testing
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 数学与机器学习直觉/06-统计推断、Bootstrap置信区间与Agent评测显著性.md
translation_route: en/math-and-ml-intuition/06-statistical-inference-bootstrap-ci-and-agent-eval-significance
translation_default_route: zh-CN/数学与机器学习直觉/06-统计推断、Bootstrap置信区间与Agent评测显著性
---

# 统计推断、Bootstrap 置信区间与 Agent 评测显著性

> [!abstract] 核心心智模型
> - **没有不确定性区间的单点均值几乎没有工程决策价值**：在 12 道测试题里，方案 B 比方案 A 多对了 3 道（通过率从 58.3% 涨到 83.3%，看起来涨了惊人的 +25 个百分点！），但只要算一下配对 95% 置信区间，立刻会看到它横跨 `0`——纯粹可能只是抽样运气。
> - **配对评测（Paired Comparison）的统计检验力远强于非配对评测**：在**完全同一批任务**上同时跑 Agent A 和 Agent B，计算每道题的成对差值 $d_i = s_{B,i} - s_{A,i}$，能把“题目本身难易度差异”带来的巨大方差彻底抵消掉。
> - **Percentile Bootstrap 无需强分布假设，几行标准库就能算出任意指标的置信区间**：无论是二元通过率、Macro-F1、P95 延迟还是单任务成本差，都能对**独立任务单元**做有放回重采样；但切忌把同一道题跑 10 次 trial 误当成 10 道独立任务（伪重复陷阱）！

## 问题与直觉：为什么 Agent 团队天天把“噪音”当“重大突破”上线

在许多 AI 产品团队的周会里，你一定会听过类似汇报：
> “我们重构了系统提示词并换了 Reranker！在 25 条黄金评测集上，准确率从 72% 提升到了 80%（+8%），准备今晚全量发布！”

冷静算一笔账：25 条题里 72% 是答对 18 题，80% 是答对 20 题——**只差了 2 道题**！哪怕新旧两个系统真实能力完全相同，只要其中几道边界题稍微抖动一下，出现 2 题差异的概率轻轻松松超过 30%。如果每次只看点估计均值（Point Estimate）就上线，团队很快就会陷入“周周都在涨 5%，半年后线上用户体感毫无起色甚至更差”的怪圈。

更糟的还有**多重比较陷阱（Multiple Comparisons / p-hacking）**：如果你在 30 条验证集上连续试了 20 版 Prompt，哪怕全部是随机胡改，也大概率有一版碰巧多对 3–4 题看起来像“显著提升”！要跳出这种自欺欺人，你需要三件工具：**标准误估算**、**配对 Percentile Bootstrap 置信区间**，以及**正确的独立抽样单位意识**。

## 架构与机制：配对重采样与样本量直觉

### 1. 为什么“配对差值”比“各自算均值再相减”强得多

假设任务集里有简单题（A 和 B 都能 100% 答对）和地狱难题（A 和 B 都答错）。
- 如果独立比较均值，题目难易度波动会造成极大的方差：$\text{Var}(\bar{B} - \bar{A}) = \text{Var}(\bar{B}) + \text{Var}(\bar{A})$。
- 如果在**同一批任务**上成对运行 A 和 B，记录 $(a_i, b_i)$ 并只分析差值 $d_i = b_i - a_i \in \{-1, 0, +1\}$：
  $$\text{Var}(\bar{B} - \bar{A}) = \text{Var}(\bar{B}) + \text{Var}(\bar{A}) - 2\,\text{Cov}(\bar{A}, \bar{B})$$
  因为 A 和 B 在同一批题上高度正相关（$\text{Cov} > 0$），共同的题目难度噪音被精准相消，置信区间立刻收窄一半以上！

### 2. 配对 Percentile Bootstrap 工作流（对应课程 `bootstrap_eval.py`）

```mermaid
flowchart LR
    Pairs["原始 N 条配对得分：(a_1, b_1), ..., (a_N, b_N)"] --> Diff["计算每题差值 d_i = b_i - a_i"]
    Diff --> Resample["重复 R = 10,000 次（固定随机种子）：每次有放回抽取 N 个 d_i"]
    Resample --> Means["计算 R 个重采样差值均值 delta_1*, ..., delta_R*"]
    Means --> Quantile["用 R7 线性插值取 2.5% 与 97.5% 分位数 -> [lower, upper]"]
    Quantile --> Decision{"95% 置信区间与 0 的关系"}
    Decision -->|"lower > 0"| Win["有统计证据支持 B 优于 A（同时看下界是否具业务价值）"]
    Decision -->|"lower <= 0 <= upper"| Inconclusive["证据不足（不等于“无差异”！需扩样本或看多 trial）"]
    Decision -->|"upper < 0"| Regress["统计显著退化，阻断发布！"]
```

### 3. 样本量速算直觉：想稳定检出多大提升，至少要多少题？

对于二元通过率（通过=1，失败=0），当基础通过率 $p \approx 0.7$ 时，单个样本的标准差约为 $\sqrt{p(1-p)} \approx 0.46$；95% 置信区间半宽约 $\approx 1.96 \times \frac{0.46}{\sqrt{N}}$：

| 评测集独立任务数 $N$ | 单个系统 95% 置信半宽（粗估） | 适合做什么决策？ |
| --- | --- | --- |
| $N = 12$ | $\pm 26\%$ | 仅适合冒烟排查硬崩溃；**绝不能**用来宣称 +10% 胜出！ |
| $N = 50$ | $\pm 13\%$ | 能抓出灾难级退化（如 -25% 断崖）；看不清 5% 的微调差别 |
| $N = 200$ | $\pm 6.4\%$ | 配合配对比较，可较稳定检出 $\ge 8\%$ 的真实提升 |
| $N = 1000$ | $\pm 2.8\%$ | 可稳定分辨 3%–5% 的细粒度模型/提示词迭代 |

**千万别犯“伪重复（Pseudoreplication）”错误！**
如果同一个 12 题集跑了 10 轮 `temperature=0.7` 得到 120 条运行轨迹，你的**独立任务样本量依然是 $N = 12$，绝不是 $120$**！多次 trial 缩小的是单题上的**生成随机方差**（把每道题得分从粗颗粒 `{0, 1}` 细化为均分如 `0.7`），但依然必须以**任务（或用户/会话组）为单位做整簇重采样（Cluster Bootstrap）**，详见 [[评测体系/00-目录|Agent 评测体系与回归闭环]]。

## 工程实践：运行课程 `bootstrap_eval.py` 与多 Trial 分层重采样

先直接运行本课程配套的 [[数学与机器学习直觉/examples/bootstrap_eval/bootstrap_eval.py|bootstrap_eval.py]]，亲眼观察 12 道配对样本（`A mean = 0.583`，`B mean = 0.833`，点估计差 `+0.250`！）的真实 95% 置信区间：

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/zh-CN/数学与机器学习直觉/examples/bootstrap_eval"
python3 bootstrap_eval.py
python3 -m unittest test_bootstrap_eval.py -v
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\zh-CN\数学与机器学习直觉\examples\bootstrap_eval"
python bootstrap_eval.py
python -m unittest test_bootstrap_eval.py -v
```

仔细看输出：即使 B 的平均分看起来足足高出 A **25 个百分点**（`0.833` vs `0.583`），但因为样本只有 12 道题（且存在 1 道退化题 `(1, 0)`），配对 95% 置信区间下界落在 **`-0.083`** 左右（`[-0.083, +0.583]`）——**区间包含了 0！** 换句话说，仅凭这 12 道题，你连“B 真的比 A 好”都还没有过统计门槛！

### 扩展实践：当每道题跑 $K$ 次 Trial 时，正确的“按任务聚合 Cluster Bootstrap”

```python
from __future__ import annotations

from dataclasses import dataclass
from random import Random
from statistics import fmean


@dataclass(frozen=True)
class TaskTrials:
    task_id: str
    a_trials: tuple[float, ...]  # A 在同一题上的多次 trial 得分
    b_trials: tuple[float, ...]  # B 在同一题上的多次 trial 得分


def cluster_paired_bootstrap(
    tasks: list[TaskTrials],
    *,
    repeats: int = 10_000,
    seed: int = 20261204,
) -> tuple[float, float, float]:
    """正确的簇级（按任务）配对 Bootstrap：先算每题均值差，再对任务有放回重采样。"""
    if not tasks:
        raise ValueError("tasks must not be empty")
    # 独立抽样单元是“任务”，而不是“单条 trial”！
    task_diffs = [fmean(t.b_trials) - fmean(t.a_trials) for t in tasks]
    rng = Random(seed)
    n = len(task_diffs)
    estimates = sorted(
        fmean(task_diffs[rng.randrange(n)] for _ in range(n))
        for _ in range(repeats)
    )
    point = fmean(task_diffs)
    lower = estimates[int(0.025 * (repeats - 1))]
    upper = estimates[int(0.975 * (repeats - 1))]
    return point, lower, upper


if __name__ == "__main__":
    # 模拟 20 道任务，每题各跑 5 次 trial（共 100 次运行，但独立样本量仍为 20！）
    sample_tasks = [
        TaskTrials(f"t-{i:02d}", (1, 0, 1, 0, 1), (1, 1, 1, 0, 1)) if i % 2 == 0
        else TaskTrials(f"t-{i:02d}", (0, 0, 1, 0, 0), (1, 0, 1, 1, 0))
        for i in range(20)
    ]
    diff, lo, hi = cluster_paired_bootstrap(sample_tasks)
    print(f"B - A = {diff:+.3f}, 95% cluster-bootstrap CI = [{lo:+.3f}, {hi:+.3f}]")
```

## 工程权衡与常见陷阱

| 统计方法 | 优点 | 局限与适用边界 |
| --- | --- | --- |
| 配对 Percentile Bootstrap | 零正态分布假设，适用于任意指标（F1、P95 延迟、成本差、多 trial 均值） | 极小样本（$N < 15$）时覆盖率可能偏窄（可用 BCa 修正或扩大样本） |
| McNemar 精确检验 | 专为配对二元通过/失败设计，小样本下 p 值精确 | 只看非一致项 `(1,0)` vs `(0,1)`，不直接给出连续指标（延迟/F1）的区间 |
| 双样本独立 t 检验 | 教材常见、计算快 | 忽略配对相关性导致检验力低，且对偏态成本/延迟分布假设不成立 |

**三个必须牢记的统计避坑原则：**
1. **“置信区间跨 0”不等于“证明两个系统一样好”**：它只表示“在当前样本量下缺乏足够证据确认差异”，此时可能是真没提升，也可能是样本太少（Power 不足）。
2. **区分“统计显著”与“业务显著”**：如果你在 10,000 条数据上测出模型 B 比模型 A 提升 `+0.4%`，95% CI 为 `[+0.1%, +0.7%]`（统计显著！），但模型 B 的推理成本贵了 5 倍、延迟慢了 3 倍——统计显著不等于值得上线！
3. **测试集一旦反复用于挑 Prompt 就不再是独立测试集**：保留一份完全冻结的 Holdout 测试集（只在最终发布门禁跑 1 次），日常迭代用开发验证集；若同时比较 $M$ 个候选策略，使用 **Bonferroni / Holm 校正**收紧显著性门槛（如把 $\alpha = 0.05$ 调整为 $0.05 / M$），抵御“试 20 次总蒙对 1 次”的假阳性。

## 自测题

1. **在 `bootstrap_eval.py` 的 12 道示例数据中，A 对了 7 题（58.3%），B 对了 10 题（83.3%），点估计差高达 `+25%`，为什么 95% 配对 Bootstrap 区间仍跨过了 0（约 `[-0.083, +0.583]`）？如果把这 12 道完全相同的配对结果简单复制 5 份变成 60 条再跑 Bootstrap，这么做对不对？**

<details>
<summary>查看参考答案与解析</summary>

12 道题样本量太小，单个差异样本就占了 $1/12 \approx 8.3\%$ 的权重；而且其中还有 1 道退化样本 `(1, 0)`，重采样时经常把那道退化样本多抽几次、把 B 胜出的样本少抽几次，导致约 2.5% 以上重采样均值为负。**把 12 道题复制 5 份变成 60 条是极其严重的统计作弊（伪重复）**：复制不会增加任何一点新信息，却人为把估计标准误缩小了 $\sqrt{5}$ 倍，制造出虚假的“显著”错觉。唯一正途是收集更多真正独立的真实任务样本。

</details>

2. **假设你给 30 道评测任务每道运行 10 次 trial（因为 `temperature=0.7` 存在随机性），得到 300 条运行记录。在计算置信区间时，应该对 300 条记录直接重采样，还是先按任务聚合并对 30 道任务重采样？为什么？**

<details>
<summary>查看参考答案与解析</summary>

必须对 **30 道任务做簇级重采样（Cluster Bootstrap）**！同一道任务的 10 次 trial 共享相同的题干、知识库片段与难度，它们之间高度相关而非独立同分布（i.i.d.）。如果把 300 条记录当成 300 个独立样本直接重采样，会严重低估真实的不确定性（把区间缩窄数倍），让你误以为微弱的抖动已经“高度显著”。

</details>

3. **团队同时评估了 10 个不同版本的系统提示词，在同一个验证集上逐一与基线做 95% 置信水平（$\alpha = 0.05$）的检验，其中第 7 版刚好下界以 `+0.002` 擦边过零。你作为评审人应该要求什么？**

<details>
<summary>查看参考答案与解析</summary>

即使 10 版提示词全部与基线毫无真实差别，做 10 次独立检验至少出现 1 次假阳性的概率高达 $1 - 0.95^{10} \approx 40.1\%$！评审人应要求：(1) 使用多重比较校正（如 Holm-Bonferroni，首个门槛需压紧到 $\alpha / 10 = 0.005$，即 99.5% CI）；(2) **更重要的是，把胜出的第 7 版放到从未参与挑选的冻结 Holdout 集上做一次独立复验**，同时核对其成本、延迟与切片失败分布。

</details>

## 参考资料

- 课程离线代码：[[数学与机器学习直觉/examples/bootstrap_eval/bootstrap_eval.py|bootstrap_eval.py]] 与 [[数学与机器学习直觉/examples/bootstrap_eval/test_bootstrap_eval.py|test_bootstrap_eval.py]]。
- [An Introduction to the Bootstrap (Efron & Tibshirani, 1993)](https://www.routledge.com/An-Introduction-to-the-Bootstrap/Efron-Tibshirani/p/book/9780412042317) — Bootstrap 非参数统计推断的奠基著作。
- [Adding Error Bars to Evals: A Statistical Approach to Language Model Evaluations (Miller, Anthropic, 2024)](https://arxiv.org/abs/2411.00640) — 专门针对大模型与 Agent 评测的配对差异、簇状相关性与中心极限定理实践指南。
- 下游衔接：[[评测体系/00-目录|Agent 评测体系与回归闭环]]。
