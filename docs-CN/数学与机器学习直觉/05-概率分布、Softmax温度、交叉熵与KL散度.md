---
title: "概率分布、Softmax 温度、交叉熵与 KL 散度"
tags:
  - AI-Agent-Engineer
  - probability
  - softmax
  - cross-entropy
  - kl-divergence
  - llm-decoding
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 数学与机器学习直觉/05-概率分布、Softmax温度、交叉熵与KL散度.md
translation_route: en/math-and-ml-intuition/05-probability-softmax-temperature-cross-entropy-and-kl-divergence
translation_default_route: zh-CN/数学与机器学习直觉/05-概率分布、Softmax温度、交叉熵与KL散度
---

# 概率分布、Softmax 温度、交叉熵与 KL 散度

> [!abstract] 核心心智模型
> - **LLM 的全部输出本质上是对词表 $V$ 的一步步条件概率预测 $P(x_t \mid x_{<t})$**：Transformer 末端产出的并不是概率，而是任意实数向量 **logits** $\mathbf{z} \in \mathbb{R}^{|V|}$；经过带温度的 **Softmax** 才变成合法概率分布。
> - **交叉熵（Cross-Entropy）= 数据固有熵 + KL 散度**：训练语言模型最小化下一个 Token 的负对数似然（NLL），等价于最小化真实分布 $P$ 与模型分布 $Q_\theta$ 之间的前向 KL 散度；而 **Perplexity（困惑度）$= e^{\text{CE}}$** 可以直觉理解为“模型每预测下一个词时平均在多少个等概率候选之间犹豫”。
> - **KL 散度不对称，直接决定了蒸馏与 RLHF/GRPO 的行为差异**：前向 KL（$D_{\text{KL}}(P \| Q)$）逼迫模型“覆盖所有模式（Mean-Seeking）”，反向 KL（$D_{\text{KL}}(Q \| P)$）逼迫模型“紧锁高概率峰不胡说（Mode-Seeking）”，且在 DPO/GRPO 后训练里用 $\beta D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})$ 防止模型为了刷奖励函数而彻底崩溃（Reward Hacking）。

## 问题与直觉：为什么调 `temperature`、看 `logprobs` 和懂 KL 散度是 Agent 工程师的日常

你在调用 LLM API 或阅读微调报告时，每天都会撞见下面四个问题：

1. **为什么 `softmax([1000, 1001, 999])` 在代码里直接抛出 `OverflowError` 或产出 `NaN`？** 因为 `math.exp(1000)` 早就超出了 IEEE 754 `float64` 上限（$\approx 709.78$）！
2. **为什么给 JSON 结构化抽取设 `temperature=0.0`，创意头脑风暴设 `temperature=0.8`，设到 `temperature=2.0` 模型就开始胡言乱语吐乱码？**
3. **为什么有人说“Perplexity 从 12 降到 6 意味着模型强了很多，但只看 Perplexity 依然测不出 Agent 工具调用对不对”？**
4. **为什么在做 Agentic RL（如 GRPO / PPO）微调时，如果不加 KL 惩罚项，模型很快会学会输出一堆莫名其妙的重复乱码来骗取奖励模型高分？**

这四个问题的答案全部藏在本节的四条核心公式里，而且每一条都能在 10 行 Python 里亲手验证！

## 架构与机制：从 Logits 到概率、熵与散度

```mermaid
flowchart LR
    Logits["模型原始 Logits z ∈ R^|V|"] --> Scale["除以温度 T：z' = z / T"]
    Scale --> Shift["减最大值防溢出：z'' = z' - max(z')"]
    Shift --> Softmax["Softmax -> 概率分布 Q(x)"]
    Softmax --> Sample{"推理采样 vs 训练优化"}
    Sample -->|"推理解码"| Filter["Top-K / Top-P (Nucleus) 截断尾部长尾噪音 -> 采样 Token"]
    Sample -->|"预训练 / SFT"| CE["交叉熵损失 -log Q(y_true)（等价最小化前向 KL）"]
    Sample -->|"RLHF / GRPO 后训练"| KL["奖励 R(y) - beta * KL(pi_theta || pi_ref) 防奖励劫持"]
```

### 1. 带温度的数值稳定 Softmax 与 `log-sum-exp`

带温度 $T > 0$ 的 Softmax 定义为：

$$p_i = \frac{\exp(z_i / T)}{\sum_{j=1}^{|V|} \exp(z_j / T)}$$

利用常数平移不变性，令 $m = \max_j (z_j / T)$，分子分母同乘 $e^{-m}$ 就能彻底消灭指数上溢：

$$p_i = \frac{\exp(z_i / T - m)}{\sum_{j} \exp(z_j / T - m)}, \qquad \log p_i = (z_i / T - m) - \log \sum_j \exp(z_j / T - m)$$

**温度 $T$ 的几何直觉**：
- **$T \to 0^+$（低温 / 贪心解码）**：放大最大 logit 与次大 logit 的差距，概率几乎 100% 坍缩到单个最高分 Token，熵 $H(p) \to 0$。适合 JSON 提取、代码补全、分类路由。
  *(注意工程细节：即使在云端 API 传 `temperature=0`，由于多 batch 并发 GPU 浮点归约顺序差异或 MoE 路由动态容量，输出仍可能存在极低概率的微小非确定性！)*
- **$T = 1.0$**：保留模型校准后的原始条件概率分布。
- **$T > 1.0$（高温）**：压扁所有 logit 差距，分布趋向均匀分布，原本概率只有 $10^{-6}$ 的长尾乱码 Token 突然获得可观概率，这就是高温导致“胡言乱语”的数学根源。因此生产中高温通常要配合 **`top_p`（Nucleus Sampling，只保留累计概率达 90%–95% 的核心词核）** 截断荒谬长尾。

### 2. 熵（Entropy）、交叉熵（Cross-Entropy）与困惑度（Perplexity）

- **信息熵**：$H(P) = -\sum_x P(x) \log P(x)$，衡量分布 $P$ 本身的不确定性（均匀分布熵最大，确定单点分布熵为 0）。
- **交叉熵**：$H(P, Q) = -\sum_x P(x) \log Q(x)$。在语言模型训练中，真实标签 $y^*$ 是 one-hot 分布（$P(y^*)=1$），所以单步交叉熵损失直接化简为**负对数似然（NLL）**：
  $$\mathcal{L}_{\text{CE}} = -\log Q_\theta(y^* \mid x_{<t})$$
- **困惑度（Perplexity, PPL）**：$\text{PPL} = \exp\!\left(\frac{1}{N}\sum_{t=1}^N -\log Q_\theta(y_t \mid y_{<t})\right)$。如果 $\text{PPL} = 4$，直觉上等价于“模型在每个位置上的不确定程度，相当于在 4 个等可能词里蒙一个”。
  - **关键局限**：PPL 衡量的是全局文本流利度，极易被高频模板词稀释；一个 JSON 工具参数里哪怕只错了一个关键数字（比如把 `refund_id` 写错 1 位），整段回复的 PPL 几乎毫无波澜，任务却彻底失败！所以评测 Agent 必须用任务级可执行验收（见 [[评测体系/00-目录|Agent 评测体系]]）。

### 3. KL 散度（Kullback–Leibler Divergence）及其不对称性

KL 散度衡量用近似分布 $Q$ 替代目标分布 $P$ 时额外付出的“平均惊奇度（编码代价）”，恒满足 $D_{\text{KL}}(P \| Q) \ge 0$（当且仅当 $P = Q$ 取零），但**它不是对称距离**：$D_{\text{KL}}(P \| Q) \ne D_{\text{KL}}(Q \| P)$！

$$D_{\text{KL}}(P \| Q) = \sum_x P(x) \log \frac{P(x)}{Q(x)} = H(P, Q) - H(P)$$

| 方向 | 公式 | 惩罚重心 | 典型 AI 场景 |
| --- | --- | --- | --- |
| **前向 KL（Forward KL）** | $D_{\text{KL}}(P_{\text{data}} \| Q_\theta)$ | 只要真实数据 $P(x) > 0$ 而模型 $Q_\theta(x) \to 0$，惩罚冲向 $+\infty$！逼迫模型**覆盖所有模式（Mean-Seeking）** | 预训练 MLE、SFT 监督微调、标准知识蒸馏 |
| **反向 KL（Reverse KL）** | $D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})$ | 只要参考模型 $\pi_{\text{ref}}(x) \approx 0$ 而新策略 $\pi_\theta(x) > 0$，惩罚极大！逼迫模型**锁死高置信安全区（Mode-Seeking）** | **RLHF / PPO / GRPO 后训练惩罚项**：防止策略偏离基座语言能力太远 |

## 工程实践：Before vs After 稳定 Softmax、温度熵曲线与 Top-P 采样

```python
from __future__ import annotations

import math
from collections.abc import Sequence


def log_softmax_stable(logits: Sequence[float], *, temperature: float = 1.0) -> list[float]:
    """数值稳定的 log-softmax（采用减最大值 log-sum-exp 技巧，永不指数溢出）。"""
    if not logits:
        raise ValueError("logits must not be empty")
    if temperature <= 0 or not math.isfinite(temperature):
        raise ValueError("temperature must be a positive finite number")

    scaled = [z / temperature for z in logits]
    m = max(scaled)
    log_z = m + math.log(math.fsum(math.exp(x - m) for x in scaled))
    return [x - log_z for x in scaled]


def softmax_stable(logits: Sequence[float], *, temperature: float = 1.0) -> list[float]:
    return [math.exp(lp) for lp in log_softmax_stable(logits, temperature=temperature)]


def shannon_entropy(probs: Sequence[float]) -> float:
    """自然对数熵（单位：nats）；越接近 0 越确定。"""
    return -math.fsum(p * math.log(p) for p in probs if p > 0.0)


def kl_divergence(p: Sequence[float], q: Sequence[float], *, eps: float = 1e-12) -> float:
    """计算 D_KL(P || Q)（nats）。"""
    if len(p) != len(q):
        raise ValueError("distributions must share support size")
    return math.fsum(pi * math.log(pi / max(qi, eps)) for pi, qi in zip(p, q) if pi > 0.0)


def apply_top_p(probs: Sequence[float], top_p: float = 0.9) -> list[float]:
    """Nucleus Sampling (Top-P)：保留累计概率刚覆盖 top_p 的最小词核并重新归一化。"""
    if not 0.0 < top_p <= 1.0:
        raise ValueError("top_p must be in (0, 1]")
    indexed = sorted(enumerate(probs), key=lambda pair: pair[1], reverse=True)
    kept: dict[int, float] = {}
    cumulative = 0.0
    for idx, prob in indexed:
        kept[idx] = prob
        cumulative += prob
        if cumulative >= top_p:
            break
    total = math.fsum(kept.values())
    return [kept.get(i, 0.0) / total for i in range(len(probs))]


if __name__ == "__main__":
    # 故意放入巨大偏移 logits，验证稳定 log-sum-exp 毫发无损（朴素 math.exp(1000) 会直接崩溃！）
    vocab = ["{", "code_fence", "Sure", "banana", "xyzzy"]
    raw_logits = [1004.2, 1002.8, 1001.5, 997.0, 995.5]

    for temp in (0.2, 0.7, 1.0, 2.0):
        probs = softmax_stable(raw_logits, temperature=temp)
        ent = shannon_entropy(probs)
        top_p_probs = apply_top_p(probs, top_p=0.9)
        summary = ", ".join(f"{tok}:{p:.3f}" for tok, p in zip(vocab, probs))
        print(f"T={temp:.1f} | H={ent:.3f} nats | {summary}")
        if temp == 2.0:
            tp_summary = ", ".join(f"{tok}:{p:.3f}" for tok, p in zip(vocab, top_p_probs))
            print(f"       after top_p=0.9 -> {tp_summary}")

    # 直观验证 KL 不对称性
    p_true = [0.7, 0.25, 0.05]
    q_approx = [0.5, 0.45, 0.05]
    print(f"\nD_KL(P || Q) = {kl_divergence(p_true, q_approx):.6f}")
    print(f"D_KL(Q || P) = {kl_divergence(q_approx, p_true):.6f}")
```

**快速验证（感受朴素 `exp` 溢出 vs `log-sum-exp` 稳健性）：**

**Bash (macOS / Linux):**

```bash
python3 -c '
import math
z = [1000.0, 1001.0, 999.0]
m = max(z)
exps = [math.exp(x - m) for x in z]
s = sum(exps)
print("stable softmax:", [round(e / s, 4) for e in exps])
'
```

**PowerShell (Windows):**

```powershell
python -c "
import math
z = [1000.0, 1001.0, 999.0]
m = max(z)
exps = [math.exp(x - m) for x in z]
s = sum(exps)
print('stable softmax:', [round(e / s, 4) for e in exps])
"
```

## 工程权衡与常见陷阱

| 参数 / 概念 | 推荐实践 | 常见陷阱 |
| --- | --- | --- |
| `temperature` 与 `top_p` | **二选一精调**：结构化/代码/工具调用设低温（`0.0–0.2`）；开放写作设 `T=0.7–0.9` 或调 `top_p=0.9` | 同时把 `temperature` 和 `top_p` 乱调一通，导致行为难以复现与排查 |
| 交叉熵计算 | 直接调用融合算子 `F.cross_entropy(logits, targets)`（内部走 `log-sum-exp`） | 先算 `p = softmax(logits)` 再算 `-log(p)`——当 `p` 下溢成 `0.0` 时 `log(0)` 直接炸出 `-inf`/`NaN`！ |
| 推理模型（Reasoning Models）采样 | 按厂商当前文档要求配置（部分推理模型限制或固定温度参数） | 直接沿用旧 Chat 模型参数引发 API 400 或破坏思维链质量 |
| Agent 分类置信度 | 查看关键 Token 的 `logprobs` 并结合下一课的概率校准（Calibration） | 轻信模型口头吐出来的“我有 99% 把握”（口头置信度通常严重过自信！） |

## 自测题

1. **为什么在深度学习框架里计算分类交叉熵损失时，严禁写成 `-torch.log(torch.softmax(logits, dim=-1)[target])`，而必须用融合的 `log_softmax` / `cross_entropy`？**

<details>
<summary>查看参考答案与解析</summary>

分两步计算存在**双重数值灾难**：(1) 如果某个 logit 很大，朴素指数会上溢；(2) 更隐蔽的是**下溢**——哪怕 `softmax` 做了减最大值防上溢，如果正确类别的 logit 比最大 logit 低了 90，那么 `exp(-90)` 在 `fp32` 下会直接下溢舍入为精确的 `0.0`，紧接着下一步 `log(0.0)` 立刻产生 `-inf` 和 `NaN` 梯度！而融合的 `log_softmax` 直接计算 `(z_target - m) - log(sum(exp(z - m)))`，永远线性保留 `-90.0` 这类完全有限且梯度完好的对数概率。

</details>

2. **假设语言模型词表里有两个候选 Token：`A` 的 logit 为 `5.0`，`B` 的 logit 为 `3.0`（其余忽略）。分别估算 $T=1.0$ 和 $T=0.5$ 时 Token `A` 的采样概率，说明温度的直观数学效应。**

<details>
<summary>查看参考答案与解析</summary>

两者概率只取决于 logit 差值 $\Delta = (5.0 - 3.0) / T = 2.0 / T$，即 $P(A) = \frac{1}{1 + e^{-\Delta}}$：
- 当 $T = 1.0$ 时，$\Delta = 2.0$，$P(A) = \frac{1}{1 + e^{-2}} \approx \frac{1}{1 + 0.1353} \approx 88.1\%$，$P(B) \approx 11.9\%$。
- 当 $T = 0.5$ 时，$\Delta = 4.0$，$P(A) = \frac{1}{1 + e^{-4}} \approx \frac{1}{1 + 0.0183} \approx 98.2\%$，$P(B) \approx 1.8\%$。
把温度减半，等价于把所有 logit 差值翻倍，让次优 Token 的概率呈指数级坍缩！

</details>

3. **在 GRPO / PPO 后训练中，为什么优化目标写为 $\max_\theta \mathbb{E}[R(y)] - \beta D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})$（反向 KL），而不是把 $\beta$ 设成 0？如果 $\beta$ 太大或太小分别会怎样？**

<details>
<summary>查看参考答案与解析</summary>

奖励模型或规则验证器往往存在漏洞（Proxy Reward 不等于真实人类偏好）。如果 $\beta = 0$，策略 $\pi_\theta$ 会迅速利用这些漏洞（Reward Hacking）——例如输出极长车轱辘话、重复关键词甚至乱码来拿高奖励，把原本流畅的语言能力彻底破坏。反向 KL 惩罚 $\beta D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})$ 就像一根弹力绳，强迫新策略只在参考模型 $\pi_{\text{ref}}$ 本就认为合理的语言分布附近探索。$\beta$ 太小会引发奖励劫持与语言崩坏；$\beta$ 太大则把策略死死拴在原点，学不到任何新能力。

</details>

## 参考资料

- [Information Theory, Inference, and Learning Algorithms (David MacKay)](https://www.inference.org.uk/mackay/itila/) — 熵、交叉熵与 KL 散度最透彻的经典免费教材。
- [The Curious Case of Neural Text Degeneration (Holtzman et al., ICLR 2020)](https://arxiv.org/abs/1904.09751) — 提出 Top-P（Nucleus Sampling）并分析贪心与纯采样退化现象。
- [PyTorch `torch.nn.functional.cross_entropy` Documentation](https://pytorch.org/docs/stable/generated/torch.nn.functional.cross_entropy.html) — `log_softmax` + `nll_loss` 数值稳定融合实现说明。
- [DeepSeekMath / GRPO (Shao et al., 2024)](https://arxiv.org/abs/2402.03300) — 现代 Agentic RL 中无偏 KL 估计器与分组相对策略优化实战。
