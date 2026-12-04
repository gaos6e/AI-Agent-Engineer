---
title: "注意力机制与多头自注意力（Q/K/V 直觉与矩阵推导）"
tags:
  - AI-Agent-Engineer
  - transformer
  - attention
  - multi-head-attention
  - self-attention
  - deep-learning
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 深度学习与Transformer/03-注意力机制与多头自注意力-QKV直觉与矩阵推导.md
translation_route: en/deep-learning-and-transformers/03-attention-and-multi-head-self-attention-qkv-intuition
translation_default_route: zh-CN/深度学习与Transformer/03-注意力机制与多头自注意力-QKV直觉与矩阵推导
---

# 注意力机制与多头自注意力（Q/K/V 直觉与矩阵推导）

> [!abstract] 核心心智模型
> - **自注意力就是“可微的动态软字典检索”**：每个位置 $t$ 的 Token 同时扮演三个角色——发出“我在找什么”的查询向量 **Query ($\mathbf{q}_t$)**、亮出“我包含什么线索”的键向量 **Key ($\mathbf{k}_j$)**、以及真正被提取汇总的内容载荷 **Value ($\mathbf{v}_j$)**。
> - **除以 $\sqrt{d_k}$ 不是玄学经验，而是精确的方差归一化**：若 $q_i, k_i$ 均值为 $0$、方差为 $1$，则点积 $\mathbf{q}\cdot\mathbf{k}$ 的方差恰好等于 $d_k$；不除以 $\sqrt{d_k}$ 会把 Softmax 推入极度饱和的 one-hot 区导致梯度几乎归零！
> - **因果掩码（Causal Mask）决定了大语言模型“只能看过去、不能偷看未来”**：通过在 Softmax 之前给 $j > i$ 的未来位置加上 $-\infty$，既允许训练期对整条长度为 $T$ 的序列做**全并行矩阵乘法**（彻底甩掉 RNN 串行瓶颈），又严格守住了自回归生成的因果律。

## 问题与直觉：为什么 Transformer 一举终结了 RNN 的时代

在 2017 年 *Attention Is All You Need* 之前，序列建模依赖循环神经网络（RNN / LSTM）：读取第 1 个词更新隐藏状态 $h_1$，再读第 2 个词算 $h_2$……直到第 $T$ 个词。这有两大死穴：
1. **长程遗忘瓶颈**：第 1 个词（比如整篇合同开头定义的主语）想影响第 2,000 个词，信息必须挤过 1,999 次串行状态压缩，早就被冲刷殆尽。
2. **无法跨时间步并行训练**：算不出 $h_{999}$ 就没法算 $h_{1000}$，GPU 上几千个矩阵乘法核心只能干等着！

**自注意力（Self-Attention）**彻底颠覆了游戏规则：**让序列中任意两个位置之间直接架起一条距离恒为 $O(1)$ 跳的信息总线！** 第 2,000 个词如果想知道第 1 个词是谁，只需用自己的 Query 向量和前面所有 1,999 个词的 Key 向量做一次大矩阵点积，一步直达！代价是什么？所有词两两打分产生了一张 $T \times T$ 的注意力矩阵——计算复杂度随序列长度呈 **$O(T^2)$** 增长（这也是第 6 课我们要重点优化的核心物理瓶）。

## 架构与机制：逐步拆解多头因果自注意力与精确张量形状

### 1. 缩放点积注意力（Scaled Dot-Product Attention）

给定批大小 $B$、序列长度 $T$、模型隐藏维度 $d_{\text{model}}$、注意力头数 $H$、单头维度 $d_k = d_v = d_{\text{model}} / H$：

$$\text{Attention}(Q, K, V) = \text{softmax}\!\left(\frac{Q K^\top}{\sqrt{d_k}} + M_{\text{causal}}\right) V$$

其中：
- **为什么要除以 $\sqrt{d_k}$？**
  假设 $\mathbf{q}, \mathbf{k} \in \mathbb{R}^{d_k}$ 各分量独立同分布，均值 $0$、方差 $1$，则点积的方差为：
  $$\text{Var}\!\left(\sum_{r=1}^{d_k} q_r k_r\right) = \sum_{r=1}^{d_k} \text{Var}(q_r)\text{Var}(k_r) = d_k$$
  当 $d_k = 128$ 时，点积的标准差高达 $\sqrt{128} \approx 11.3$，最大值轻松冲到 $+30$ 以上——送进 Softmax 后最高项接近 `1.0`、其余全是 `0.0`，反向传播梯度直接死亡！除以 $\sqrt{d_k}$ 精确把打分方差拉回 **`1.0`**，让 Softmax 始终工作在梯度最健康、信息流最充沛的区间。
- **为什么因果掩码必须加在 Softmax 之前（置为 $-\infty$），而不是 Softmax 之后乘 `0`？**
  因为如果先算 Softmax 再把未来位置清零，剩余合法过去位置的权重之和就**不再等于 1**，且未来 Token 的分母贡献已经偷偷泄露进了过去 Token 的概率缩放里！而在 Softmax 之前把 $j > i$ 的分数置为 $-\infty$（$\exp(-\infty) = 0$），既让未来权重精确归零，又保证每行过去位置的注意力权重自然归一化之和恒为 $1$。

### 2. 多头注意力（Multi-Head Attention, MHA）的张量形状流转图

为什么不把整个 $d_{\text{model}} = 4096$ 当作 1 个巨型注意力头，而要拆成 $H = 32$ 个各 $d_k = 128$ 维的小头？
因为单个 Softmax 分布每一层只能聚焦在极少数强相关位置上；拆成 32 个独立子空间后，**第 1 个头可以追踪主谓指代，第 2 个头可以匹配括号闭合，第 3 个头可以盯着前文 JSON 键名，第 4 个头可以执行上下文拷贝（Induction Head）**——最后用 $W_O$ 把 32 个视角融合回残差流！

```mermaid
flowchart TB
    X["输入隐状态 X: (B, T, d_model)"] --> Proj["线性投影 W_Q, W_K, W_V -> Q, K, V: (B, T, d_model)"]
    Proj --> Split["拆头 + 转置: (B, H, T, d_k)  (其中 d_k = d_model / H)"]
    Split --> Scores["打分矩阵 S = (Q @ K^T) / sqrt(d_k): (B, H, T, T)"]
    Scores --> Mask["加因果上三角掩码 M (j > i 置 -inf): (1, 1, T, T)"]
    Mask --> Softmax["沿最后一维 Softmax -> 权重矩阵 A: (B, H, T, T)"]
    Softmax --> Weighted["加权求和 O_heads = A @ V: (B, H, T, d_k)"]
    Weighted --> Concat["转置 + 拼接多头: (B, T, d_model)"]
    Concat --> OutProj["输出融合投影 Y = O @ W_O: (B, T, d_model)"]
```

**参数量速算检验**：标准 MHA 共有 4 个方阵（$W_Q, W_K, W_V, W_O \in \mathbb{R}^{d_{\text{model}} \times d_{\text{model}}}$），每层注意力模块参数量约为 **$4 d_{\text{model}}^2$**（忽略偏置；后续第 4 课 GQA 会把 $W_K, W_V$ 大幅压薄！）。

## 工程实践：零依赖纯 Python 完整跑通多头因果自注意力 + 因果不变量断言

下面这段零外部依赖的 Python 3.12+ 代码完整实现了从 `(T, d_model)` 到多头拆分、缩放打分、严格因果掩码、数值稳定 Softmax 到输出投影的全流程，并附带一条极其硬核的**因果泄漏自动单测（Causal Leakage Test）**：**篡改未来第 `t+1` 个 Token 的全部输入特征，断言前 `0..t` 个位置的输出结果必须比特级完全不变！**

```python
from __future__ import annotations

import math
import random


def matmul_2d(a: list[list[float]], b: list[list[float]]) -> list[list[float]]:
    rows, inner = len(a), len(a[0])
    cols = len(b[0])
    assert len(b) == inner, f"shape mismatch: ({rows},{inner}) vs ({len(b)},{cols})"
    b_t = [[b[r][c] for r in range(inner)] for c in range(cols)]
    return [[math.fsum(x * y for x, y in zip(row, col)) for col in b_t] for row in a]


def softmax_row(row: list[float]) -> list[float]:
    m = max(row)
    exps = [0.0 if x == float("-inf") else math.exp(x - m) for x in row]
    s = math.fsum(exps)
    return [e / s for e in exps]


class MinimalCausalMHA:
    """教学级多头因果自注意力（单样本 (T, d_model)，零第三方依赖）。"""

    def __init__(self, d_model: int, num_heads: int, *, seed: int = 2026) -> None:
        if d_model % num_heads != 0:
            raise ValueError("d_model must be divisible by num_heads")
        self.d_model = d_model
        self.num_heads = num_heads
        self.d_k = d_model // num_heads
        rng = random.Random(seed)
        scale = 1.0 / math.sqrt(d_model)
        self.w_q = [[rng.gauss(0.0, scale) for _ in range(d_model)] for _ in range(d_model)]
        self.w_k = [[rng.gauss(0.0, scale) for _ in range(d_model)] for _ in range(d_model)]
        self.w_v = [[rng.gauss(0.0, scale) for _ in range(d_model)] for _ in range(d_model)]
        self.w_o = [[rng.gauss(0.0, scale) for _ in range(d_model)] for _ in range(d_model)]

    def forward(self, x: list[list[float]]) -> tuple[list[list[float]], list[list[list[float]]]]:
        """返回 (output: [T, d_model], attn_weights_per_head: [H, T, T])。"""
        seq_len = len(x)
        q_all = matmul_2d(x, self.w_q)  # (T, d_model)
        k_all = matmul_2d(x, self.w_k)
        v_all = matmul_2d(x, self.w_v)

        head_outputs: list[list[list[float]]] = []
        head_weights: list[list[list[float]]] = []
        inv_sqrt_dk = 1.0 / math.sqrt(self.d_k)

        for h in range(self.num_heads):
            start, end = h * self.d_k, (h + 1) * self.d_k
            qh = [row[start:end] for row in q_all]  # (T, d_k)
            kh = [row[start:end] for row in k_all]
            vh = [row[start:end] for row in v_all]

            # 计算 (T, T) 缩放点积 + 严格因果掩码 (j > i -> -inf)
            weights: list[list[float]] = []
            for i in range(seq_len):
                scores = [
                    (math.fsum(a * b for a, b in zip(qh[i], kh[j])) * inv_sqrt_dk)
                    if j <= i
                    else float("-inf")
                    for j in range(seq_len)
                ]
                weights.append(softmax_row(scores))
            head_weights.append(weights)
            head_outputs.append(matmul_2d(weights, vh))  # (T, d_k)

        # 沿最后一维拼接所有头 -> (T, d_model)，再经 W_O 融合投影
        concat = [
            [val for h in range(self.num_heads) for val in head_outputs[h][t]]
            for t in range(seq_len)
        ]
        return matmul_2d(concat, self.w_o), head_weights


def verify_zero_future_leakage() -> None:
    """核心因果不变量测试：篡改最后一个未来 Token，前面所有 Token 输出必须完全不变！"""
    mha = MinimalCausalMHA(d_model=8, num_heads=2, seed=42)
    rng = random.Random(7)
    x1 = [[rng.gauss(0.0, 1.0) for _ in range(8)] for _ in range(4)]
    x2 = [row[:] for row in x1]
    x2[3] = [999.0] * 8  # 暴力篡改未来位置 t=3

    y1, weights1 = mha.forward(x1)
    y2, _ = mha.forward(x2)

    for t in range(3):
        max_diff = max(abs(a - b) for a, b in zip(y1[t], y2[t]))
        assert max_diff == 0.0, f"CAUSAL LEAKAGE at position {t}: diff={max_diff}"
    # 检查位置 t=0 只能 100% 注意自己，上三角未来权重精确为 0
    assert weights1[0][0] == [1.0, 0.0, 0.0, 0.0]
    print("Causal invariance verified: zero future leakage across positions 0..2!")
    print("Head 0 attention matrix (rounded):")
    for row in weights1[0]:
        print(" ", [round(w, 3) for w in row])


if __name__ == "__main__":
    verify_zero_future_leakage()
```

**生产 PyTorch 黄金准则**：在真实 PyTorch 2.x 代码里，**永远优先调用 `torch.nn.functional.scaled_dot_product_attention(q, k, v, is_causal=True)`**，不要手写 `softmax(q @ k.T)`！因为 PyTorch 会自动调度底层 **FlashAttention-2/3** 或内存高效融合内核，在不改变数学结果的前提下提速 2–4 倍并省掉巨额 $O(T^2)$ 显存（第 6 课详解）。

## 工程权衡与常见陷阱

| 注意力变体 | 掩码形态 | 典型模型 | 核心用途 |
| --- | --- | --- | --- |
| **因果自注意力（Causal / Decoder-Only）** | 下三角掩码（$j \le i$） | GPT、Claude、Gemini、Llama、Qwen、DeepSeek | 自回归文本生成、推理、Agent 决策主力 |
| **双向自注意力（Bidirectional / Encoder-Only）** | 全可见（仅屏蔽 Padding） | BERT、BGE/E5 Embedding、Cross-Encoder Reranker | 文本语义向量编码、RAG 精排重排器 |
| **交叉注意力（Cross-Attention）** | Query 来自解码器，Key/Value 来自编码器（如图像/音频特征） | Whisper、部分视觉-语言桥接架构 | 把外部编码模态条件注入生成流 |

**三个常见理解与实现陷阱：**

1. **以为纯自注意力天生知道词序**：如果去掉位置编码，自注意力是完全**置换等变（Permutation Equivariant）**的——把“狗咬人”打乱成“人咬狗”，每个词算出的注意力输出集合一模一样！这就是为什么下一课的 **RoPE（旋转位置编码）** 不可或缺。
2. **混淆 Padding Mask 与 Causal Mask**：在左填充或右填充的变长批次里，被填充的 `<pad>` 位置如果忘记用 $-\infty$ 掩掉，真实 Token 就会白白把注意力分给毫无意义的填充符，严重污染生成和微调质量！（训练中常见于把整条全是 `<pad>` 的行喂进 Softmax 算出 `0/0 = NaN`！）
3. **误以为“高注意力权重 = 模型真正做决策的因果解释”**：注意力热力图是极佳的直觉调试工具（例如观察 Attention Sink 现象：模型常把大量权重倾倒在第 0 个 BOS Token 上充当“无操作水池”），但经过多层残差混合后，单个头的权重不等于严格因果归因。

## 自测题

1. **假设某个自注意力头的维度从 $d_k = 64$ 扩大到 $d_k = 256$，如果有人在手写实现里忘记除以 $\sqrt{d_k}$，前向 Softmax 输出和反向传播梯度会发生什么具体变化？**

<details>
<summary>查看参考答案与解析</summary>

当输入向量分量为单位方差独立随机变量时，未缩放点积 $\mathbf{q}\cdot\mathbf{k}$ 的标准差从 $\sqrt{64} = 8$ 翻倍暴涨到 $\sqrt{256} = 16$，极值轻易达到 $+40$ 以上。送入 Softmax 后，最大项的概率趋近 `1.0`，其余几乎全为 `0.0`（分布彻底尖峰饱和）。Softmax 对 logits 的雅可比矩阵为 $\text{diag}(p) - p p^\top$：当 $p$ 趋近 one-hot 向量时，$p_i(1 - p_i) \to 0$，反向梯度瞬间消失，注意力投影权重 $W_Q, W_K$ 几乎停止学习。

</details>

2. **在多头注意力中，假设输入形状 `(B=2, T=1024, d_model=4096)`，头数 `H=32`，则单头维度 `d_k` 和注意力打分矩阵 `S = Q @ K^T` 的精确形状分别是什么？如果在 `bf16` 下把这张 `S` 显式物化到显存里，单层就要占多少 MB 显存？当 `T` 暴涨到 `32768` 时呢？**

<details>
<summary>查看参考答案与解析</summary>

- 单头维度 $d_k = 4096 / 32 = 128$；打分矩阵 `S` 的形状为 **`(B=2, H=32, T=1024, T=1024)`**。
- 当 $T = 1024$、`bf16`（2 字节）时，单层 `S` 显存 $= 2 \times 32 \times 1024 \times 1024 \times 2\text{ B} = 134,217,728\text{ B} = \mathbf{128\text{ MB}}$。
- 当 $T$ 扩大 32 倍到 $32,768$ 时，由于 $O(T^2)$ 增长，显存暴涨 **$32^2 = 1024$ 倍**：单层 `S` 就要占用 **$128\text{ GB}$**！这直接引出了第 6 课的 **FlashAttention**——绝不在显存中显式物化这张 `(B, H, T, T)` 矩阵！

</details>

3. **为什么 `verify_zero_future_leakage()` 是所有自回归语言模型或自定义注意力核必写的一条单元测试？**

<details>
<summary>查看参考答案与解析</summary>

写注意力掩码、位置偏移或 KV Cache 切片时，一个小小的“差 1 错误（Off-by-one）”或者把掩码维度广播反了（转置成下三角被掩掉），在训练 Loss 上反而会呈现出“**Loss 降得极其惊艳**”的假象——因为模型在偷偷看答案（目标词自己或未来词）！篡改位置 $t+1$ 的输入并断言位置 $0..t$ 输出绝对零变化（`diff == 0.0`），能 100% 瞬间抓出任何因果泄漏 Bug。

</details>

## 参考资料

- [Attention Is All You Need (Vaswani et al., NeurIPS 2017)](https://arxiv.org/abs/1706.03762) — 缩放点积注意力与多头注意力奠基论文。
- [The Illustrated Transformer (Jay Alammar)](https://jalammar.github.io/illustrated-transformer/) — 最具直觉的 Q/K/V 与多头矩阵分步图解。
- [PyTorch `F.scaled_dot_product_attention` Documentation](https://pytorch.org/docs/stable/generated/torch.nn.functional.scaled_dot_product_attention.html) — 生产级融合因果注意力调用指南。
- [Efficient Streaming Language Models with Attention Sinks (Xiao et al., ICLR 2024)](https://arxiv.org/abs/2309.17453) — 揭示自回归模型把冗余注意力倾倒在起始 Token 的有趣现象。
