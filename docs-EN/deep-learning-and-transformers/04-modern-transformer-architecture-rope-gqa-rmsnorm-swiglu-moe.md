---
title: "Modern Transformer Architecture: RoPE, GQA, RMSNorm, SwiGLU, and MoE"
tags:
  - AI-Agent-Engineer
  - transformer
  - rope
  - gqa
  - rmsnorm
  - swiglu
  - moe
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 深度学习与Transformer/04-现代Transformer架构演进-RoPE、GQA、RMSNorm、SwiGLU与MoE.md
translation_source_hash: 97cc1cab7cd861b1d0999c22090930b4756a06cc883f6ac598ba9a48b2053977
translation_route: zh-CN/深度学习与Transformer/04-现代Transformer架构演进-RoPE、GQA、RMSNorm、SwiGLU与MoE
translation_default_route: zh-CN/深度学习与Transformer/04-现代Transformer架构演进-RoPE、GQA、RMSNorm、SwiGLU与MoE
---

# Modern Transformer Architecture: RoPE, GQA, RMSNorm, SwiGLU, and MoE

> [!abstract] Core Mental Model
> - **2026 LLMs are five major upgrades past the 2017 Transformer paper**: **RMSNorm** accelerates normalization, **RoPE** encodes relative distance via Q/K rotation, **GQA / MLA** slashes KV Cache VRAM 4–20x, **SwiGLU** boosts FFN expressiveness, and **Sparse MoE** decouples total knowledge capacity from per-token inference compute.
> - **The #1 rule for sizing MoE models: latency scales with *active* parameters, VRAM scales with *total* parameters!** A `70B-A4B` MoE generates nearly as fast as a 4B dense model, yet still requires GPU memory for all 70B weights.
> - **These choices govern daily agent realities**: long-context 128K–1M reliability depends on RoPE scaling, multi-session concurrency depends on GQA/MLA KV compression, and token economics depend on MoE sparsity.

## Problem & Intuition: Why the 2017 Architecture Cannot Serve 128K Agents

Drop the 2017 *Attention Is All You Need* block (Post-LayerNorm + additive absolute sinusoids + standard MHA + ReLU FFN) into a 70B 128K-context agent workload and four walls slam shut:
1. **Poor length extrapolation** from additive absolute positions beyond training window length.
2. **Exploding MHA KV Cache**: An 80-layer, 64-head 70B model burns **320 GB** of KV Cache for a *single* 128K session—four 80 GB GPUs cannot fit one user!
3. **Dense FFN scaling trap**: Quadrupling knowledge capacity quadruples FLOPs on every generated token.
4. **Post-Norm instability** and dead-ReLU inefficiency at extreme depth.

Across Llama, Qwen, DeepSeek, Mistral, and Gemma families, the industry converged on five clean architectural upgrades.

## Architecture & Mechanism: Inside a Modern 2026 Transformer Block

```mermaid
flowchart TB
    In["Residual Stream Input x (B, T, d_model)"] --> RN1["1. RMSNorm (Drops Mean Subtraction, 10-40% Faster)"]
    RN1 --> QKV["Projections: Q (H Heads) | K, V (H_kv Heads via GQA or Compressed MLA)"]
    QKV --> RoPE["2. RoPE Rotary Embeddings (Rotate Q & K Only — Never V!)"]
    RoPE --> Attn["3. GQA / MLA Causal Attention (Shrinks KV Cache by H/H_kv or More)"]
    Attn --> Add1["+ Residual Trunk"]
    In --> Add1

    Add1 --> RN2["RMSNorm"]
    RN2 --> Choice{"Dense FFN vs. Sparse MoE"}
    Choice -->|"Dense"| SwiGLU["4. SwiGLU Gated FFN: (SiLU(xW_g) ⊙ xW_u) W_d"]
    Choice -->|"Sparse MoE"| Router["5. Router Picks Top-K Experts (+ Shared Experts) -> SwiGLU -> Weighted Sum"]
    SwiGLU --> Add2["+ Residual Trunk"]
    Router --> Add2
    Add1 --> Add2 --> Out["Output to Next Block"]
```

### Upgrade 1: RMSNorm Replaces LayerNorm

**RMSNorm** drops mean centering and rescales strictly by root-mean-square magnitude:

$$\text{RMSNorm}(\mathbf{x}) = \frac{\mathbf{x}}{\sqrt{\frac{1}{d}\sum_{i=1}^{d} x_i^2 + \varepsilon}} \odot \boldsymbol{\gamma}$$

Matching LayerNorm's convergence quality while cutting reduction passes and memory traffic in half yields a 10%–40% norm-kernel speedup.

### Upgrade 2: RoPE (Rotary Position Embedding)

RoPE groups adjacent pairs of coordinates in $Q$ and $K$ into $d_k / 2$ 2D planes and rotates position $m$ by angle $m \theta_i$ ($\theta_i = \text{base}^{-2i/d_k}$):

$$\text{RoPE}(\mathbf{q}_m)^\top \text{RoPE}(\mathbf{k}_n) = \mathbf{q}_m^\top R_{\theta, n-m} \mathbf{k}_n$$

Because $R_m^\top R_n = R_{n-m}$, **attention scores depend cleanly on relative distance $(n - m)$** while staying fully compatible with FlashAttention and KV caching. Raising `rope_theta` (e.g., from `10,000` to `500,000+`) or applying **YaRN** frequency scaling during mid-training smoothly extends windows to 128K–1M tokens.

### Upgrade 3: GQA & MLA (Taming KV Cache VRAM)

- **MHA**: $H$ Query heads paired with $H$ KV heads (huge KV Cache).
- **MQA**: All $H$ Query heads share 1 KV head (tiny KV, minor quality dip).
- **GQA (Grouped-Query Attention)**: Groups of $G$ Query heads share 1 KV head (e.g., 64Q : 8KV cuts KV Cache **8x** with negligible quality loss).
- **MLA (Multi-Head Latent Attention, e.g., DeepSeek-V2/V3/R1)**: Projects K and V jointly into a compact latent vector $\mathbf{c}_{KV} \in \mathbb{R}^{d_c}$ stored in the KV Cache and absorbed algebraically at inference—shrinking KV memory **10–20x+**.

### Upgrade 4: SwiGLU Gated FFN

$$\text{SwiGLU}(x) = \left(\text{SiLU}(x W_{\text{gate}}) \odot (x W_{\text{up}})\right) W_{\text{down}}$$

Three projections with smooth $\text{SiLU}(z) = z \sigma(z)$ gating replace two-matrix ReLU FFNs; inner width scales to $\approx \frac{8}{3} d_{\text{model}}$ (hardware-aligned) to match total parameter budget while improving perplexity and reasoning quality.

### Upgrade 5: Sparse Mixture-of-Experts (MoE) + Shared Experts

A lightweight router activates only the **Top-$K$** fine-grained SwiGLU experts per token (often paired with always-on **Shared Experts** for common syntax/facts), letting models hold huge total capacity while keeping per-token FLOPs small.

## Engineering Practice: Verifying RoPE Relative-Position Invariance in Pure Python

```python
from __future__ import annotations

import math


def apply_rope(vec: list[float], pos: int, *, base: float = 10_000.0) -> list[float]:
    """Apply 2D pairwise RoPE rotations to an even-length head vector."""
    d = len(vec)
    assert d % 2 == 0, "head_dim must be even for RoPE"
    out = [0.0] * d
    for i in range(0, d, 2):
        freq = base ** (-i / d)
        angle = pos * freq
        cos_a, sin_a = math.cos(angle), math.sin(angle)
        x0, x1 = vec[i], vec[i + 1]
        out[i] = x0 * cos_a - x1 * sin_a
        out[i + 1] = x0 * sin_a + x1 * cos_a
    return out


def dot(a: list[float], b: list[float]) -> float:
    return math.fsum(x * y for x, y in zip(a, b))


if __name__ == "__main__":
    q = [0.8, -0.4, 1.2, 0.3, -0.9, 0.5, 0.2, 1.1]
    k = [-0.3, 0.9, 0.4, -0.7, 0.6, 0.1, -0.5, 0.8]

    # Exact shift invariance: (pos 5, pos 12) and (pos 105, pos 112) share relative distance 7!
    s1 = dot(apply_rope(q, 5), apply_rope(k, 12))
    s2 = dot(apply_rope(q, 105), apply_rope(k, 112))
    s3 = dot(apply_rope(q, 5), apply_rope(k, 13))

    print(f"dot(pos 5, pos 12)    = {s1:.10f}")
    print(f"dot(pos 105, pos 112) = {s2:.10f}  (diff={abs(s1 - s2):.2e})")
    print(f"dot(pos 5, pos 13)    = {s3:.10f}  (distance 8 -> different score)")
    assert abs(s1 - s2) < 1e-12
```

## Engineering Tradeoffs and Common Pitfalls

| 2017 Component | 2026 Modern Standard | Key Win | Practical Engineering Tradeoff |
| --- | --- | --- | --- |
| Post-LayerNorm | Pre-RMSNorm | Deep stability + faster norm kernels | Very deep stacks may pair with QK-Norm to prevent attention-logit spikes |
| Additive Sinusoids | RoPE (+ YaRN / high `rope_theta`) | Native relative offsets; scales cleanly to 128K–1M | Zero-shot extrapolation past trained length still degrades without mid-training |
| Standard MHA | GQA / MLA | 4–20x smaller KV Cache; higher serving concurrency | GQA works cleanest when Tensor Parallelism (TP) divides $H_{kv}$ cleanly |
| ReLU FFN ($4d$) | SwiGLU ($\frac{8}{3}d$) | Stronger accuracy per parameter | Three projections require aligned width rounding |
| Dense FFN | Sparse MoE (+ Shared Experts) | High capacity at low per-token FLOPs & API cost | **Full total weights still sit in VRAM**; multi-node serving requires All-to-All communication & load balancing |

## Self-Check

1. **Why is RoPE applied exclusively to `Query` and `Key`, never to `Value`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`Query` and `Key` exist to compute relative-distance matching scores where $R_m^\top R_n = R_{n-m}$ cancels absolute position. `Value` carries semantic payload blended directly back into the residual stream; rotating `Value` by absolute position would rotate identical phrases differently at position 10 vs. position 5,000, scrambling downstream projections.

</details>

2. **Switching an 80-layer, 64-Query-head model from MHA (64 KV heads) to GQA (8 KV heads) shrinks KV Cache by what factor, and what happens if you deploy it with Tensor Parallelism `TP=16`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

KV Cache shrinks by **$64 / 8 = 8\times$**. At `TP=16`, there are fewer KV heads (`8`) than GPU shards (`16`), forcing the inference engine to replicate KV heads across GPU pairs—wasting 2x KV VRAM. Production deployments therefore prefer TP degrees that divide $H_{kv}$ evenly (e.g., `TP=8`).

</details>

3. **What causes Router Collapse in naive Sparse MoE training, and how do modern MoE architectures prevent it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Positive feedback: experts slightly favored early receive more tokens and gradients, improve faster, and capture 90%+ of traffic while starved experts remain untrained. Modern systems prevent collapse using auxiliary load-balancing penalties, **auxiliary-loss-free dynamic router bias adjustment** (as in DeepSeek-V3, balancing load without distorting primary language gradients), and always-on **Shared Experts** that absorb common patterns.

</details>

## References

- [RoFormer: Enhanced Transformer with Rotary Position Embedding (Su et al., 2021)](https://arxiv.org/abs/2104.09864) — Original RoPE derivation.
- [GQA: Training Generalized Multi-Query Transformer Models (Ainslie et al., EMNLP 2023)](https://arxiv.org/abs/2305.13245) — Grouped-Query Attention quality vs. bandwidth study.
- [GLU Variants Improve Transformer (Shazeer, 2020)](https://arxiv.org/abs/2002.05202) — Empirical evaluation of SwiGLU.
- [Root Mean Square Layer Normalization (Zhang & Sennrich, NeurIPS 2019)](https://arxiv.org/abs/1910.07467) — RMSNorm formulation and speedups.
- [DeepSeek-V3 Technical Report (2024)](https://arxiv.org/abs/2412.19437) — MLA KV compression, fine-grained shared-expert MoE, and aux-loss-free balancing.
