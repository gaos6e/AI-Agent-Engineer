---
title: "Attention and Multi-Head Self-Attention (Q/K/V Intuition)"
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
lang: en
translation_key: 深度学习与Transformer/03-注意力机制与多头自注意力-QKV直觉与矩阵推导.md
translation_source_hash: b6efe904759f6a775038a0112a668d7f074ed4da4ce977ba65f91ecfad238291
translation_route: zh-CN/深度学习与Transformer/03-注意力机制与多头自注意力-QKV直觉与矩阵推导
translation_default_route: zh-CN/深度学习与Transformer/03-注意力机制与多头自注意力-QKV直觉与矩阵推导
---

# Attention and Multi-Head Self-Attention (Q/K/V Intuition)

> [!abstract] Core Mental Model
> - **Self-attention is differentiable dynamic soft-dictionary lookup**: Every token at position $t$ emits a **Query ($\mathbf{q}_t$)** ("what am I looking for?"), advertises a **Key ($\mathbf{k}_j$)** ("what clue do I hold?"), and carries a **Value ($\mathbf{v}_j$)** ("what content should flow if matched?").
> - **Dividing by $\sqrt{d_k}$ is exact variance stabilization, not an empirical guess**: For zero-mean, unit-variance components, $\text{Var}(\mathbf{q}\cdot\mathbf{k}) = d_k$; omitting $1/\sqrt{d_k}$ pushes Softmax into saturated one-hot peaks where gradients die.
> - **Causal masking preserves autoregressive causality while enabling full parallel training**: Adding $-\infty$ to future positions ($j > i$) *before* Softmax lets GPUs process all $T$ tokens in parallel during training without leaking future answers.

## Problem & Intuition: Why Self-Attention Replaced RNNs Overnight

Before *Attention Is All You Need* (2017), sequence models (RNNs/LSTMs) marched strictly token by token ($h_1 \to h_2 \to \dots \to h_T$). Two bottlenecks held them back:
1. **Long-range forgetting**: Information from token 1 had to survive 1,999 sequential state compressions to reach token 2,000.
2. **Sequential training wall**: Step $t$ could not start until step $t-1$ finished, starving thousands of parallel GPU matrix cores.

**Self-attention** wired every token directly to every prior token in **$O(1)$ hops** via batched matrix multiplication—trading serial bottlenecks for an **$O(T^2)$** pairwise score matrix (the exact physics bottleneck FlashAttention tackles in Lesson 6).

## Architecture & Mechanism: Scaled Dot-Product Attention & Exact Tensor Shapes

### 1. Scaled Dot-Product Attention

Given batch size $B$, sequence length $T$, model width $d_{\text{model}}$, heads $H$, and head dim $d_k = d_v = d_{\text{model}} / H$:

$$\text{Attention}(Q, K, V) = \text{softmax}\!\left(\frac{Q K^\top}{\sqrt{d_k}} + M_{\text{causal}}\right) V$$

- **Why divide by $\sqrt{d_k}$?** If components of $\mathbf{q}, \mathbf{k} \in \mathbb{R}^{d_k}$ are independent with mean $0$ and variance $1$, then $\text{Var}(\mathbf{q}\cdot\mathbf{k}) = d_k$. At $d_k = 128$, standard deviation hits $\sim 11.3$, slamming Softmax into saturated `0`/`1` regions where gradients vanish. Dividing by $\sqrt{d_k}$ pulls score variance squarely back to `1.0`.
- **Why mask with $-\infty$ *before* Softmax rather than zeroing *after*?** Zeroing after Softmax leaves past weights summing to less than 1 and leaks future scores through the denominator! Setting $j > i$ to $-\infty$ ($\exp(-\infty) = 0$) zeroes future mass cleanly while keeping every row normalized to `1.0`.

### 2. Multi-Head Attention (MHA) Shape Pipeline

Splitting $d_{\text{model}} = 4096$ into $H = 32$ heads of $d_k = 128$ lets specialized heads simultaneously track coreference, bracket matching, JSON keys, and induction copying before $W_O$ merges all 32 views back into the residual stream:

```mermaid
flowchart TB
    X["Input Hidden States X: (B, T, d_model)"] --> Proj["Linear Projections W_Q, W_K, W_V -> Q, K, V: (B, T, d_model)"]
    Proj --> Split["Split Heads + Transpose: (B, H, T, d_k) (d_k = d_model / H)"]
    Split --> Scores["Scaled Scores S = (Q @ K^T) / sqrt(d_k): (B, H, T, T)"]
    Scores --> Mask["Add Upper-Triangular Causal Mask M (j > i -> -inf): (1, 1, T, T)"]
    Mask --> Softmax["Softmax Over Last Axis -> Weights A: (B, H, T, T)"]
    Softmax --> Weighted["Weighted Values O_heads = A @ V: (B, H, T, d_k)"]
    Weighted --> Concat["Transpose + Concatenate Heads: (B, T, d_model)"]
    Concat --> OutProj["Output Projection Y = O @ W_O: (B, T, d_model)"]
```

**Parameter check**: Standard MHA uses four square matrices ($W_Q, W_K, W_V, W_O \in \mathbb{R}^{d_{\text{model}} \times d_{\text{model}}}$), costing $\approx 4 d_{\text{model}}^2$ parameters per layer (Lesson 4's GQA shrinks $W_K$ and $W_V$ dramatically).

## Engineering Practice: Zero-Dependency Causal MHA + Zero-Leakage Invariant Test

This pure-Python 3.12+ module executes full multi-head causal attention and runs the single most important unit test in autoregressive modeling: **mutate future token `t=3` violently and assert positions `0..2` remain bit-for-bit identical!**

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
    """Teaching multi-head causal self-attention on (T, d_model) with zero third-party deps."""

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
        """Return (output: [T, d_model], attn_weights_per_head: [H, T, T])."""
        seq_len = len(x)
        q_all = matmul_2d(x, self.w_q)
        k_all = matmul_2d(x, self.w_k)
        v_all = matmul_2d(x, self.w_v)

        head_outputs: list[list[list[float]]] = []
        head_weights: list[list[list[float]]] = []
        inv_sqrt_dk = 1.0 / math.sqrt(self.d_k)

        for h in range(self.num_heads):
            start, end = h * self.d_k, (h + 1) * self.d_k
            qh = [row[start:end] for row in q_all]
            kh = [row[start:end] for row in k_all]
            vh = [row[start:end] for row in v_all]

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
            head_outputs.append(matmul_2d(weights, vh))

        concat = [
            [val for h in range(self.num_heads) for val in head_outputs[h][t]]
            for t in range(seq_len)
        ]
        return matmul_2d(concat, self.w_o), head_weights


def verify_zero_future_leakage() -> None:
    """Core causality test: mutating future token t=3 must leave outputs 0..2 unchanged."""
    mha = MinimalCausalMHA(d_model=8, num_heads=2, seed=42)
    rng = random.Random(7)
    x1 = [[rng.gauss(0.0, 1.0) for _ in range(8)] for _ in range(4)]
    x2 = [row[:] for row in x1]
    x2[3] = [999.0] * 8  # Corrupt future position t=3

    y1, weights1 = mha.forward(x1)
    y2, _ = mha.forward(x2)

    for t in range(3):
        max_diff = max(abs(a - b) for a, b in zip(y1[t], y2[t]))
        assert max_diff == 0.0, f"CAUSAL LEAKAGE at position {t}: diff={max_diff}"
    assert weights1[0][0] == [1.0, 0.0, 0.0, 0.0]
    print("Causal invariance verified: zero future leakage across positions 0..2!")
    print("Head 0 attention matrix (rounded):")
    for row in weights1[0]:
        print(" ", [round(w, 3) for w in row])


if __name__ == "__main__":
    verify_zero_future_leakage()
```

**Production PyTorch rule**: Always call `torch.nn.functional.scaled_dot_product_attention(q, k, v, is_causal=True)` instead of materializing `softmax(q @ k.T)` manually—PyTorch dispatches fused **FlashAttention** kernels automatically, cutting memory from $O(T^2)$ to $O(T)$ while accelerating 2–4x (Lesson 6).

## Engineering Tradeoffs and Common Pitfalls

| Attention Variant | Masking | Representative Models | Primary Role |
| --- | --- | --- | --- |
| **Causal Self-Attention (Decoder-Only)** | Lower-triangular ($j \le i$) | GPT, Claude, Gemini, Llama, Qwen, DeepSeek | Autoregressive generation, reasoning, agent loops |
| **Bidirectional Self-Attention (Encoder)** | Full visibility (padding masked only) | BERT, BGE/E5 embeddings, Cross-Encoder Rerankers | Dense text embeddings and pairwise reranking |
| **Cross-Attention** | Query from decoder; Key/Value from external encoder | Whisper, adapter-based multimodal models | Conditioning generation on encoded audio/image features |

**Three classic pitfalls:**
1. **Thinking self-attention knows word order natively**: Without positional encodings, self-attention is strictly permutation equivariant ("dog bites man" and "man bites dog" produce the exact same unordered output set!)—making Lesson 4's **RoPE** essential.
2. **Forgetting padding masks alongside causal masks**: Unmasked `<pad>` tokens steal Softmax probability mass; conversely, masking an *entire* row with $-\infty$ produces `0/0 = NaN` in Softmax!
3. **Mistaking attention heatmaps for strict causal explanations**: Attention maps are great debugging lenses (revealing phenomena like **Attention Sinks** on token 0), but after dozens of residual layers, single-head weights do not equate to complete causal attribution.

## Self-Check

1. **If a head expands from $d_k = 64$ to $d_k = 256$ and someone omits dividing by $\sqrt{d_k}$, what happens to forward Softmax weights and backward gradients?**

<details>
<summary>Show Reference Answer & Explanation</summary>

For unit-variance components, unscaled dot-product standard deviation doubles from $\sqrt{64}=8$ to $\sqrt{256}=16$, pushing extreme logits above `+40`. Softmax collapses into near-one-hot peaks (`~1.0` and `~0.0`), where its Jacobian $\text{diag}(p) - pp^\top$ approaches zero (`p(1-p) -> 0`)—killing gradients into $W_Q$ and $W_K$.

</details>

2. **Given `(B=2, T=1024, d_model=4096)` with `H=32` heads, what are `d_k` and the exact shape of the score matrix `S = Q @ K^T`? How much VRAM does materializing `S` in `bf16` cost per layer at `T=1024` vs. `T=32768`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

$d_k = 4096 / 32 = 128$, and `S` has shape **`(2, 32, 1024, 1024)`**.
- At $T = 1024$ (`bf16`, 2 bytes): $2 \times 32 \times 1024^2 \times 2\text{ B} = \mathbf{128\text{ MB}}$ per layer.
- At $T = 32{,}768$ (32x longer): quadratic $O(T^2)$ scales by $32^2 = 1024\times$ to **128 GB for a single layer**—precisely why FlashAttention (Lesson 6) never materializes `S` in HBM!

</details>

3. **Why is `verify_zero_future_leakage()` mandatory whenever implementing custom attention masks or KV-cache slicing?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A subtle off-by-one mask bug or transposed mask looks *deceptively awesome* on training loss because the model peeks at future target tokens—only to collapse completely at inference! Perturbing token `t+1` and asserting `max_diff == 0.0` for positions `0..t` catches any future leakage immediately.

</details>

## References

- [Attention Is All You Need (Vaswani et al., NeurIPS 2017)](https://arxiv.org/abs/1706.03762) — Original scaled dot-product and multi-head self-attention paper.
- [The Illustrated Transformer (Jay Alammar)](https://jalammar.github.io/illustrated-transformer/) — Classic visual walk-through of Q/K/V shapes.
- [PyTorch `F.scaled_dot_product_attention` Documentation](https://pytorch.org/docs/stable/generated/torch.nn.functional.scaled_dot_product_attention.html) — Fused FlashAttention dispatch API.
- [Efficient Streaming Language Models with Attention Sinks (Xiao et al., ICLR 2024)](https://arxiv.org/abs/2309.17453) — Analysis of initial-token attention sinks in autoregressive LLMs.
