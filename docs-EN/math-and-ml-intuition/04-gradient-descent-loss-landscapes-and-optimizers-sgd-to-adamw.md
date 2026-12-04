---
title: "Gradient Descent, Loss Landscapes, and Optimizers (SGD to AdamW)"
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
lang: en
translation_key: 数学与机器学习直觉/04-梯度下降、损失地形与优化器直觉-SGD到AdamW.md
translation_source_hash: 65f5a13b8f269653c24302d6c605c7b97e13f5856f42f9af1c8a19be9713ea35
translation_route: zh-CN/数学与机器学习直觉/04-梯度下降、损失地形与优化器直觉-SGD到AdamW
translation_default_route: zh-CN/数学与机器学习直觉/04-梯度下降、损失地形与优化器直觉-SGD到AdamW
---

# Gradient Descent, Loss Landscapes, and Optimizers (SGD to AdamW)

> [!abstract] Core Mental Model
> - **Neural loss landscapes are not smooth bowls—they are high-dimensional mountains packed with narrow ravines (ill-conditioned curvature) and saddle points**: One global learning rate $\eta$ is simultaneously too big along steep walls (causing oscillation/divergence) and too small along flat valleys (causing glacial drift).
> - **SGD → Momentum → Adam → AdamW solves one concrete geometric pain point at each step**: Momentum damps oscillations and powers past saddles, Adam normalizes per-parameter step scales via $\sqrt{\hat{v}_t}$, and **AdamW decouples weight decay** from the adaptive denominator so high-gradient weights keep proper regularization.
> - **Even AdamW blows up without warmup and decay (Cosine / WSD)**: Early second-moment estimates are noisy; linear warmup stabilizes curvature estimates upfront, and smooth annealing settles weights into wide, better-generalizing minima.

## Problem & Intuition: Why Plain SGD Struggles on Transformers

Give plain gradient descent a two-dimensional ravine whose curvature differs 50x across axes:

$$L(w_1, w_2) = 0.5 w_1^2 + 25 w_2^2$$

Along $w_2$, curvature is steep (`50`); along $w_1$, curvature is gentle (`1`). Set $\eta = 0.05$, and $w_2$ updates as $w_2 \leftarrow w_2 - 0.05 \times 50 w_2 = -1.5 w_2$—amplifying 1.5x every step until it explodes to `inf` inside 10 iterations! Drop $\eta$ to `0.015` to keep $w_2$ stable, and $w_1$ creeps forward at 1.5% per step.

Real Transformers exhibit far harsher curvature imbalance: frequent tokens (`the`, `,`) receive massive gradients every batch while rare domain tokens (`Idempotency`) update rarely, and attention projections operate at completely different gradient scales than normalization weights. Adaptive per-parameter scaling (**AdamW**) directly resolves this heterogeneity.

## Architecture & Mechanism: Optimizer Evolution & Decoupled Weight Decay

```mermaid
flowchart LR
    SGD["Vanilla SGD: w -= lr * g (Bounces on Steep Walls, Crawls in Valleys)"] --> Mom["SGD + Momentum: 1st Moment m_t Damps Oscillations & Clears Saddles"]
    Mom --> Adam["Adam: Scales Steps by 1/sqrt(v_t) Per Parameter"]
    Adam -->|"Flaw: L2 Penalty Inside m_t/v_t Gets Shrunk by 1/sqrt(v_t)!"| AdamW["AdamW: Decoupled Decay w -= lr*wd*w - lr*m_hat/(sqrt(v_hat)+eps)"]
    AdamW --> Sched["Pair with Warmup + Cosine / WSD Decay + Grad Clipping"]
```

### Why Adam + L2 Penalty Is NOT Equivalent to AdamW

In vanilla SGD, adding $\frac{\lambda}{2}\|w\|_2^2$ to the loss produces the exact same update as shrinking $w$ directly. In Adam, **they diverge**:
1. **Legacy Adam + L2**: Adds $\lambda w$ to $g_t$, then divides the whole combined step by $\sqrt{\hat{v}_t} + \varepsilon$. Parameters with large historical gradients get a huge denominator, silently weakening their regularization!
2. **AdamW (Loshchilov & Hutter, ICLR 2019)**: Keeps pure task gradient $g_t = \nabla L(w)$ inside $m_t$ and $v_t$, and applies weight decay uniformly outside the adaptive denominator:

$$m_t = \beta_1 m_{t-1} + (1 - \beta_1) g_t, \qquad v_t = \beta_2 v_{t-1} + (1 - \beta_2) g_t^2$$

$$\hat{m}_t = \frac{m_t}{1 - \beta_1^t}, \qquad \hat{v}_t = \frac{v_t}{1 - \beta_2^t}$$

$$w_t = (1 - \eta \lambda) w_{t-1} - \eta \frac{\hat{m}_t}{\sqrt{\hat{v}_t} + \varepsilon}$$

**Standard best practice**: Exempt 1D parameters (`LayerNorm`/`RMSNorm` scale $\gamma$ and all `bias` vectors) from weight decay (`weight_decay = 0.0`) so you do not squash activation scales toward zero.

### Warmup + Cosine / WSD Schedules

- **Linear Warmup (first 1%–5% of steps)**: Ramps $\eta$ linearly from `0` to $\eta_{\max}$ while initial noisy gradients and Adam's $v_t$ statistics settle.
- **Cosine Decay & WSD (Warmup-Stable-Decay)**: Cosine smoothly anneals $\eta$ toward $\eta_{\min}$ for a fixed horizon; WSD holds a steady plateau and decays rapidly at the end so teams can resume training longer without committing upfront to a single fixed step budget.

## Engineering Practice: Narrow-Valley Benchmark (SGD vs. Momentum vs. AdamW)

Run this zero-dependency Python simulation comparing all three optimizers on the condition-number-50 valley:

```python
from __future__ import annotations

import math
from dataclasses import dataclass


def valley_loss_and_grad(w1: float, w2: float) -> tuple[float, float, float]:
    """Ill-conditioned narrow valley (kappa = 50): steep along w2, flat along w1."""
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
    lr: float = 0.35,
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
        # Decoupled weight decay + adaptive step
        w1 = (1 - lr * weight_decay) * w1 - lr * m1_hat / (math.sqrt(v1_hat) + eps)
        w2 = (1 - lr * weight_decay) * w2 - lr * m2_hat / (math.sqrt(v2_hat) + eps)
    loss, _, _ = valley_loss_and_grad(w1, w2)
    return RunResult("AdamW", loss, w1, w2)


def cosine_with_warmup_lr(step: int, *, warmup_steps: int, total_steps: int, peak_lr: float, min_lr: float) -> float:
    """Standard LLM schedule: linear warmup followed by cosine annealing."""
    if step < warmup_steps:
        return peak_lr * (step + 1) / max(1, warmup_steps)
    progress = min(1.0, (step - warmup_steps) / max(1, total_steps - warmup_steps))
    return min_lr + 0.5 * (peak_lr - min_lr) * (1.0 + math.cos(math.pi * progress))


if __name__ == "__main__":
    for res in (run_sgd(lr=0.03), run_momentum(lr=0.015), run_adamw(lr=0.35)):
        print(f"{res.name:14s} | final_loss={res.final_loss:10.6f} | w=({res.w1:+.4f}, {res.w2:+.4f})")
```

### Reading Training Loss Curves Like a Systems Engineer

| Loss Curve Symptom | Most Likely Cause | First Diagnostic Action |
| --- | --- | --- |
| Jumps to `NaN` / `inf` within steps | LR too high, missing warmup, corrupted outlier batch, `fp16` overflow | Switch to `bf16`, cut peak LR 3–10x, enable `clip_grad_norm_(1.0)`, inspect batch |
| Violent sawtooth oscillations, flat mean | LR slightly too high or effective batch size too small (noisy gradients) | Increase gradient accumulation steps or halve LR |
| Flat horizontal line from step 1 | LR far too small, misaligned target labels, frozen weights / detached graph | Run an **Overfit-One-Batch** smoke test on 8 samples |
| Train loss drops while val loss climbs | Overfitting (classic in multi-epoch small-dataset SFT) | Cap SFT to 1–3 epochs, tune weight decay, diversify data |

## Engineering Tradeoffs and Common Pitfalls

| Optimizer | Extra `fp32` State / Param | Strengths | Tradeoffs & Best Fit |
| --- | --- | --- | --- |
| SGD + Momentum | 4 bytes ($m$) | Low memory; strong generalization on well-conditioned CNNs | Painful to tune on heterogeneous Transformer curvature |
| AdamW | 8 bytes ($m + v$; 12 bytes with `fp32` master weights) | **Universal LLM standard**: fast, robust, clean decoupled decay | Heavy VRAM footprint (96 GB state for an 8B model → needs ZeRO/FSDP or 8-bit states) |
| 8-bit AdamW / LoRA + AdamW | 1–2 bytes (or <1% trainable params) | Enables fine-tuning 7B–70B models on modest GPU setups | Negligible quality gap on LoRA fine-tuning |

**Pitfall to avoid**: Cranking effective batch size blindly during small-dataset SFT shrinks total optimizer steps—often leaving the model *underfitted* despite clean-looking smooth gradients.

## Self-Check

1. **Why should `RMSNorm`/`LayerNorm` weights and `bias` vectors be excluded from AdamW weight decay (`weight_decay = 0.0`)?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Weight decay regularizes high-capacity 2D projection matrices ($W_Q, W_K, W_V, W_{\text{MLP}}$) against overfitting. 1D normalization scales $\gamma$ (initialized to 1) and biases represent <0.1% of parameters and control activation scale/offset; pulling $\gamma$ toward zero shrinks residual signal magnitude and harms convergence stability. Standard LLM training code puts all `param.ndim < 2` tensors into a zero-decay parameter group.

</details>

2. **During SFT, loss decreases smoothly for 200 steps, spikes sharply at step 215, and immediately turns `NaN`. Name the three highest-leverage engineering mitigations.**

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) **Global gradient clipping (`max_norm=1.0`)** to bound outlier batches before they corrupt weights and Adam moments; (2) **`bf16` mixed precision with `fp32` master weights and reductions** to eliminate `fp16` dynamic-range overflow; and (3) **data hygiene + checkpoint rollback**: filter corrupted/repetitive sequences, resume from the last healthy checkpoint skipping the bad batch, and consider lowering peak LR or tuning $\beta_2$ (e.g., `0.95` vs. `0.999` for faster adaptation).

</details>

3. **Why do seasoned engineers run an "Overfit One Batch" test (8 samples) before launching a multi-hour training job?**

<details>
<summary>Show Reference Answer & Explanation</summary>

If a neural model cannot drive training loss near zero on 8 fixed examples within dozens of steps, there is almost certainly a hard code bug—inverted next-token label shifting, broken loss masking (`-100`), missing `zero_grad()`, detached tensors, or a wildly mis-scaled learning rate. A 10-second single-batch smoke test catches 90% of wiring bugs before burning real GPU budgets.

</details>

## References

- [Decoupled Weight Decay Regularization (Loshchilov & Hutter, ICLR 2019)](https://arxiv.org/abs/1711.05101) — Original AdamW paper proving why L2 penalty and weight decay diverge under adaptive optimizers.
- [Adam: A Method for Stochastic Optimization (Kingma & Ba, ICLR 2015)](https://arxiv.org/abs/1412.6980) — First/second moment estimation and bias correction.
- [Why Momentum Really Works (Gabriel Goh, Distill.pub 2017)](https://distill.pub/2017/momentum/) — Interactive geometric intuition for momentum on ill-conditioned valleys.
- [MiniCPM: Scalable Training Strategies (Hu et al., 2024)](https://arxiv.org/abs/2404.06395) — Practical analysis of the Warmup-Stable-Decay (WSD) schedule.
