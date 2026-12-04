---
title: "梯度下降、损失地形与优化器直觉（SGD 到 AdamW）"
tags:
  - AI-Agent-Engineer
  - optimization
  - sgd
  - adamw
  - learning-rate
  - training
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 数学与机器学习直觉/04-梯度下降、损失地形与优化器直觉-SGD到AdamW.md
translation_route: en/math-and-ml-intuition/04-gradient-descent-loss-landscapes-and-optimizers-sgd-to-adamw
translation_default_route: zh-CN/数学与机器学习直觉/04-梯度下降、损失地形与优化器直觉-SGD到AdamW
---

# 梯度下降、损失地形与优化器直觉（SGD 到 AdamW）

> [!abstract] 核心心智模型
> - **神经网络的损失地形不是光滑饭碗，而是布满“狭长峡谷（病态曲率）”与“鞍点（Saddle Points）”的高维山脉**：同一个标量学习率 $\eta$ 在陡峭峡谷壁上太大（来回弹跳发散），在平缓谷底方向又太小（爬行极慢）。
> - **从 SGD → Momentum → Adam → AdamW，每一步演进都在解决一个具体地形痛点**：Momentum 用指数滑动平均消抖并冲过鞍点，Adam 用二阶矩 $\sqrt{\hat{v}_t}$ 给每个参数自适应缩放步长，**AdamW 则把权重衰减（Weight Decay）从自适应分母中解耦出来**，避免大梯度参数正则化被错误削弱。
> - **没有 Warmup + 学习率衰减（Cosine / WSD），再好的优化器也容易开局炸飞**：训练初期 Adam 的二阶矩估计方差极大，必须先用线性 Warmup 稳住曲率估计，后期平滑退火才能沉入平坦泛化盆地。

## 问题与直觉：为什么直接把 SGD 搬去训 Transformer 几乎寸步难行

假设你把两个维度曲率相差 50 倍的损失峡谷交给经典梯度下降（Vanilla SGD）：

$$L(w_1, w_2) = 0.5 w_1^2 + 25 w_2^2$$

沿着 $w_2$ 方向斜率极陡（曲率 $50$），沿着 $w_1$ 方向极缓（曲率 $1$）。如果你把学习率设成 $\eta = 0.05$，沿着 $w_2$ 方向每步更新 $w_2 \leftarrow w_2 - 0.05 \times 50 w_2 = -1.5 w_2$——**每走一步振幅反而放大 1.5 倍，10 步之内直接爆炸到 `inf`**！为了在陡峭方向不发散，你被迫把 $\eta$ 压低到 `0.015`；结果在平缓的 $w_1$ 方向每步只能前进 $1.5\%$，几百步都到不了谷底！

在真实 Transformer 中，这种“跨层、跨参数曲率悬殊”严重得多：
- 词表 Embedding 中高频词（`the`、`的`）每步都有大梯度，低频专业词（`Idempotency`）几百步才收到一次梯度。
- Attention 投影层与 LayerNorm 缩放因子的梯度尺度相差一两个数量级。

统一标量学习率根本照顾不了这群脾气迥异的参数——这正是 **自适应优化器（AdamW）** 统治现代大模型预训练与微调的根本原因。

## 架构与机制：优化器家族演进与 AdamW 解耦真相

```mermaid
flowchart LR
    SGD["Vanilla SGD: w -= lr * g（陡谷震荡、缓谷龟速）"] --> Mom["SGD + Momentum: 一阶动量 m_t 惯性消抖、冲过鞍点"]
    Mom --> Adam["Adam: 除以 sqrt(v_t) 为每个参数自适应平衡步长"]
    Adam -->|"问题：L2 梯度混进 m_t/v_t 后，正则力度被 1/sqrt(v_t) 扭曲！"| AdamW["AdamW: 解耦权重衰减 w -= lr*wd*w - lr*m_hat/(sqrt(v_hat)+eps)"]
    AdamW --> Sched["配合 Warmup + Cosine / WSD 衰减 + 梯度裁剪"]
```

### 一眼看穿 Adam + L2 与 AdamW 的本质差别

很多工程师以为“在 Adam 里加 `weight_decay` 不就是给 Loss 加了个 $\frac{\lambda}{2}\|w\|_2^2$ 吗？”——**在 SGD 里两者等价，但在 Adam 里完全不等价！**

1. **旧版 Adam + L2 正则**：先算出带正则的梯度 $g_t = \nabla L(w) + \lambda w$，然后把它喂进一阶动量 $m_t$ 和二阶矩 $v_t$，最终更新时**整体除以 $\sqrt{\hat{v}_t} + \varepsilon$**。
   后果：历史梯度大（$\sqrt{\hat{v}_t}$ 大）的权重，其正则项 $\lambda w$ 被除以了一个巨大的数，**权重衰减几乎失效**！正则力度因参数历史梯度不同而莫名扭曲。
2. **AdamW（Loshchilov & Hutter, ICLR 2019）**：把衰减项彻底**解耦（Decoupled）**出自适应分母，只在纯任务梯度 $g_t = \nabla L(w)$ 上计算一阶动量 $m_t$、二阶矩 $v_t$ 与偏差修正 $\hat{m}_t, \hat{v}_t$，最后直接按统一比例收缩权重：

$$m_t = \beta_1 m_{t-1} + (1 - \beta_1) g_t, \qquad v_t = \beta_2 v_{t-1} + (1 - \beta_2) g_t^2$$

$$\hat{m}_t = \frac{m_t}{1 - \beta_1^t}, \qquad \hat{v}_t = \frac{v_t}{1 - \beta_2^t}$$

$$w_t = (1 - \eta \lambda) w_{t-1} - \eta \frac{\hat{m}_t}{\sqrt{\hat{v}_t} + \varepsilon}$$

**关键细节**：不要对 `LayerNorm`/`RMSNorm` 的缩放权重和所有 `bias`（偏置项）施加权重衰减！它们本身参数极少、负责控制激活分布的均值与方差，强行拉向零反而损害训练稳定性和表示能力。

### 为什么现代训练日程离不开 Warmup + Cosine / WSD？

- **Linear Warmup（前 1%–5% 步数把学习率从 `0` 线性升至峰值 $\eta_{\max}$）**：刚开局权重随机、梯度剧烈震荡且 Adam 的二阶矩 $v_t$ 样本数极少，开局满学习率一脚油门很容易把注意力 logits 推入饱和区引发不可逆 Loss Spike。
- **Cosine Decay / WSD（Warmup-Stable-Decay）**：余弦退火让模型后期稳步降速，收敛到更宽阔、泛化更好的平坦极小值；2024–2026 大规模预训练还广泛采用 **WSD**（升温 → 恒定学习率长跑 → 末尾快速冷却），最大好处是**随时可以延长训练而不必提前猜死总步数**。

## 工程实践：狭长峡谷里 SGD vs Momentum vs AdamW 对比实验

直接运行下面这段纯 Python 数值实验，亲眼对比三种优化器在病态峡谷 $L(w_1, w_2) = 0.5 w_1^2 + 25 w_2^2$（条件数 50）上的收敛速度与稳定性：

```python
from __future__ import annotations

import math
from dataclasses import dataclass


def valley_loss_and_grad(w1: float, w2: float) -> tuple[float, float, float]:
    """条件数为 50 的经典狭长峡谷：沿 w2 极陡，沿 w1 极缓。"""
    loss = 0.5 * w1 * w1 + 25.0 * w2 * w2
    return loss, w1, 50.0 * w2


@dataclass
class RunResult:
    name: str
    final_loss: float
    w1: float
    w2: float


def run_sgd(lr: float, steps: int = 80) -> RunResult:
    w1, w2 = 10.0, 2.0
    for _ in range(steps):
        _, g1, g2 = valley_loss_and_grad(w1, w2)
        w1 -= lr * g1
        w2 -= lr * g2
    loss, _, _ = valley_loss_and_grad(w1, w2)
    return RunResult("SGD", loss, w1, w2)


def run_momentum(lr: float, beta: float = 0.9, steps: int = 80) -> RunResult:
    w1, w2 = 10.0, 2.0
    v1, v2 = 0.0, 0.0
    for _ in range(steps):
        _, g1, g2 = valley_loss_and_grad(w1, w2)
        v1 = beta * v1 + g1
        v2 = beta * v2 + g2
        w1 -= lr * v1
        w2 -= lr * v2
    loss, _, _ = valley_loss_and_grad(w1, w2)
    return RunResult("SGD+Momentum", loss, w1, w2)


def run_adamw(
    lr: float = 0.3,
    beta1: float = 0.9,
    beta2: float = 0.999,
    eps: float = 1e-8,
    weight_decay: float = 0.01,
    steps: int = 80,
) -> RunResult:
    w1, w2 = 10.0, 2.0
    m1 = m2 = v1 = v2 = 0.0
    for t in range(1, steps + 1):
        _, g1, g2 = valley_loss_and_grad(w1, w2)
        m1 = beta1 * m1 + (1 - beta1) * g1
        m2 = beta1 * m2 + (1 - beta1) * g2
        v1 = beta2 * v1 + (1 - beta2) * (g1 * g1)
        v2 = beta2 * v2 + (1 - beta2) * (g2 * g2)
        m1_hat, m2_hat = m1 / (1 - beta1**t), m2 / (1 - beta1**t)
        v1_hat, v2_hat = v1 / (1 - beta2**t), v2 / (1 - beta2**t)
        # 解耦权重衰减 + 自适应梯度更新
        w1 = (1 - lr * weight_decay) * w1 - lr * m1_hat / (math.sqrt(v1_hat) + eps)
        w2 = (1 - lr * weight_decay) * w2 - lr * m2_hat / (math.sqrt(v2_hat) + eps)
    loss, _, _ = valley_loss_and_grad(w1, w2)
    return RunResult("AdamW", loss, w1, w2)


def cosine_with_warmup_lr(step: int, *, warmup_steps: int, total_steps: int, peak_lr: float, min_lr: float) -> float:
    """现代 LLM 训练标配：线性 Warmup + 余弦退火日程。"""
    if step < warmup_steps:
        return peak_lr * (step + 1) / max(1, warmup_steps)
    progress = min(1.0, (step - warmup_steps) / max(1, total_steps - warmup_steps))
    return min_lr + 0.5 * (peak_lr - min_lr) * (1.0 + math.cos(math.pi * progress))


if __name__ == "__main__":
    # 注意：SGD 只要 lr=0.05 就会在陡峭方向直接发散到无穷大！
    for res in (run_sgd(lr=0.03), run_momentum(lr=0.015), run_adamw(lr=0.35)):
        print(f"{res.name:14s} | final_loss={res.final_loss:10.6f} | w=({res.w1:+.4f}, {res.w2:+.4f})")
```

把代码在本地跑一遍，你会立刻看到：
- 同样 80 步，`SGD (lr=0.03)` 被 $w_2$ 陡壁卡死步长，沿 $w_1$ 还停在 `+0.87` 附近；把 `lr` 稍微调到 `0.045`，`SGD` 立刻发散到 $10^{20}$！
- `AdamW` 用自适应分母把两个方向的步长自动对齐，80 步就把 `loss` 压到接近 `0.0001`。

### 生产 Loss 曲线“看病口诀”

看训练监控面板（W&B / TensorBoard）时，四类典型 Loss 走势对应四个立即可落地的诊断动作：

| Loss 曲线表现 | 最可能病因 | 第一时间排查与修复 |
| --- | --- | --- |
| 几步内直冲 `NaN` / `inf` | 学习率过高、未做 Warmup、脏数据含极长/乱码样本、`fp16` 溢出 | 切换 `bf16`、降低峰值 LR 3–10 倍、开启 `clip_grad_norm_(1.0)`、检查数据管道 |
| 剧烈锯齿震荡但不下降 | 学习率偏大或有效 Batch Size 太小（梯度噪声过高） | 增大梯度累积步数（扩大有效 Batch Size）或减半学习率 |
| 长期一条平滑横线不动 | 学习率太小、数据/标签错位、权重冻结忘开 `requires_grad` | 用极小样本（8 条数据）做过拟合冒烟测试（Overfit-One-Batch Test） |
| 训练 Loss 持续跌、验证 Loss 掉头飙升 | 过拟合（常见于小数据集 SFT 跑了太多 Epoch） | 降 Epoch（SFT 通常 1–3 Epoch 足够）、增 Weight Decay、扩充多样化数据 |

## 工程权衡与常见陷阱

| 优化器 | 额外显存/参数（`fp32` 状态） | 优点 | 代价与适用场景 |
| --- | --- | --- | --- |
| SGD + Momentum | 4 字节（仅 $m$） | 显存省、在图像 CNN 等均匀曲率任务上泛化极佳 | 对 Transformer 异构曲率极度敏感，调参痛苦 |
| AdamW | 8 字节（$m + v$，加 `fp32` 主权重共 12 字节） | **LLM 预训练与微调绝对标准**：鲁棒、收敛快、支持解耦衰减 | 显存吃得猛（8B 模型优化器状态就占 96 GB，需 ZeRO/FSDP 分片或 8-bit AdamW） |
| 8-bit AdamW / Adafactor / LoRA+AdamW | 1–2 字节（或仅对 <1% LoRA 参数开状态） | 单卡/消费级 GPU 即可微调 7B–70B 模型 | 极少数极限精度场景略有抖动，但对 LoRA 微调几乎无损 |

**常见误区：大 Batch Size 就能无脑省时间？**
扩大有效 Batch Size 能降低梯度估计方差并提升 GPU 算力利用率，但超过临界批量大小（Critical Batch Size）后，每步的边际信息增益急剧递减，且往往需要按 $\sqrt{\text{batch\_scale}}$（Adam 系）或线性比例调整学习率；更重要的是，**微调（SFT）小数据集时，盲目设超大 Batch 会导致总梯度更新步数太少而欠拟合**。

## 自测题

1. **为什么说“在用 AdamW 训练大语言模型时，不应该对 `RMSNorm`/`LayerNorm` 的权重和 `bias` 施加 Weight Decay”？**

<details>
<summary>查看参考答案与解析</summary>

权重衰减的作用是惩罚大矩阵权重（如线性投影层 $W_Q, W_K, W_V, W_{\text{MLP}}$）的自由度以防止过拟合。而归一化层的缩放参数 $\gamma$（初始化为 1）和一维偏置 $b$ 本身只占总参数量不到 0.1%，几乎不会造成过拟合；强行用 Weight Decay 把 $\gamma$ 往 0 拉会不断压缩残差激活尺度、破坏归一化层的动态范围控制，反而拖慢收敛并损害稳定性。因此所有标准 LLM 训练脚本（GPT / Llama / PyTorch 教程）都会显式把 1D 参数（`param.ndim < 2`）划入 `weight_decay = 0.0` 参数组。

</details>

2. **假设你在做指令微调（SFT）时，前 200 步 Loss 正常下降，第 215 步突然出现一个尖峰（Loss Spike），紧接着后面几步全变 `NaN`。列出三个最有效的防御组合措施。**

<details>
<summary>查看参考答案与解析</summary>

(1) **全局梯度裁剪（Gradient Clipping，`max_norm=1.0`）**：防止单批脏样本或长尾异常序列产生巨额梯度把 Adam 二阶矩和权重一步打飞；
(2) **切换 `bf16` 混合精度 + `fp32` 主权重与归约**：彻底避免 `fp16` 在尖峰处溢出 `65,504`；
(3) **检查数据质量并保留可回滚 Checkpoint**：剔除重复死循环文本/超长乱码样本，遇到不可恢复 Spike 时从最近健康 Checkpoint 跳过坏批次并适度下调峰值学习率（或调大 $\beta_2$ 的稳定性，如将 AdamW 的 $\beta_2$ 从 `0.999` 调到 LLM 预训练常用的 `0.95` 以更快适应梯度突变）。

</details>

3. **为什么调试一个新写的训练脚本时，老手的第一步永远是“Overfit One Batch（先拿 8 条样本强行过拟合到 Loss 接近 0）”？**

<details>
<summary>查看参考答案与解析</summary>

如果连 8 条固定样本都无法在几十步内把训练 Loss 压到接近 0，那么几乎 100% 存在**硬代码 Bug**（例如标签移位错位 `shift_logits` 写反、损失掩码把有效 Token 全掩成 `-100`、忘记 `zero_grad()`、学习率错配数量级、或某层参数被意外 `detach()` 断开了梯度流）。在花几小时 GPU 算力跑全量数据集之前，用 10 秒钟跑通单批次过拟合测试能筛掉 90% 的低级工程事故。

</details>

## 参考资料

- [Decoupled Weight Decay Regularization (Loshchilov & Hutter, ICLR 2019)](https://arxiv.org/abs/1711.05101) — AdamW 原始论文，清晰证明 L2 正则与解耦权重衰减在自适应优化器中的差异。
- [Adam: A Method for Stochastic Optimization (Kingma & Ba, ICLR 2015)](https://arxiv.org/abs/1412.6980) — 一阶/二阶矩估计与偏差修正推导。
- [Why Momentum Really Works (Gabriel Goh, Distill.pub 2017)](https://distill.pub/2017/momentum/) — 极佳的交互式动量与狭长地形可视化直觉。
- [MiniCPM: Unveiling the Potential of Small Language Models with Scalable Training Strategies (Hu et al., 2024)](https://arxiv.org/abs/2404.06395) — 详细讨论现代 LLM 广泛采用的 WSD（Warmup-Stable-Decay）学习率日程。
