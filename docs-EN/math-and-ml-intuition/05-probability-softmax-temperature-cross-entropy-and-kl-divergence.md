---
title: "Probability, Softmax Temperature, Cross-Entropy, and KL Divergence"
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
lang: en
translation_key: 数学与机器学习直觉/05-概率分布、Softmax温度、交叉熵与KL散度.md
translation_source_hash: 666ac6b18a78d91b5e26d005b4c483b2dd92fd3a74abfe3afb5fc6ac6872ccd9
translation_route: zh-CN/数学与机器学习直觉/05-概率分布、Softmax温度、交叉熵与KL散度
translation_default_route: zh-CN/数学与机器学习直觉/05-概率分布、Softmax温度、交叉熵与KL散度
---

# Probability, Softmax Temperature, Cross-Entropy, and KL Divergence

> [!abstract] Core Mental Model
> - **Every LLM completion is sequential conditional probability prediction $P(x_t \mid x_{<t})$ over vocabulary $V$**: The final Transformer linear head emits raw unbounded **logits** $\mathbf{z} \in \mathbb{R}^{|V|}$, which temperature-scaled **Softmax** turns into a probability distribution.
> - **Cross-Entropy = Data Entropy + KL Divergence**: Pretraining minimizes next-token negative log-likelihood (NLL), equivalent to minimizing forward KL divergence from true data $P$ to model $Q_\theta$; **Perplexity $= e^{\text{CE}}$** intuitively represents the average number of equally likely candidate tokens the model hesitates among at each step.
> - **KL divergence is asymmetric, shaping distillation and RLHF/GRPO differently**: Forward KL ($D_{\text{KL}}(P \| Q)$) is mass-covering (mean-seeking), whereas reverse KL ($D_{\text{KL}}(Q \| P)$) is mode-seeking—anchoring post-trained policies $\pi_\theta$ near reference $\pi_{\text{ref}}$ to stop reward hacking.

## Problem & Intuition: Why Decoding Knobs and Information Theory Show Up Daily

Four recurring puzzles hit agent engineers working with LLM APIs and fine-tuning:

1. **Why does naive `softmax([1000, 1001, 999])` throw `OverflowError` or produce `NaN`?** Because `math.exp(1000)` exceeds IEEE 754 `float64`'s limit ($\sim 709.78$)!
2. **Why does `temperature=0.0` suit JSON extraction, `0.8` suit brainstorming, and `2.0` degenerate into gibberish?**
3. **Why can Perplexity drop from 12 to 6 while tool-calling accuracy barely budges?**
4. **Why does dropping the KL penalty in GRPO/PPO cause a model to exploit the reward function with nonsensical repetition?**

All four answers flow directly from four crisp equations you can verify in 10 lines of Python.

## Architecture & Mechanism: From Logits to Entropy and Divergence

```mermaid
flowchart LR
    Logits["Raw Model Logits z ∈ R^|V|"] --> Scale["Divide by Temperature T: z' = z / T"]
    Scale --> Shift["Subtract Max for Stability: z'' = z' - max(z')"]
    Shift --> Softmax["Softmax -> Probability Distribution Q(x)"]
    Softmax --> Sample{"Inference Decoding vs. Training Objective"}
    Sample -->|"Inference Decoding"| Filter["Top-K / Top-P (Nucleus) Truncates Tail Noise -> Sample Token"]
    Sample -->|"Pretraining / SFT"| CE["Cross-Entropy Loss -log Q(y_true) (Minimizes Forward KL)"]
    Sample -->|"RLHF / GRPO Post-Training"| KL["Reward R(y) - beta * KL(pi_theta || pi_ref) Anti-Collapse Anchor"]
```

### 1. Numerically Stable Temperature Softmax & `log-sum-exp`

Temperature-scaled Softmax ($T > 0$) is:

$$p_i = \frac{\exp(z_i / T)}{\sum_{j=1}^{|V|} \exp(z_j / T)}$$

Subtracting $m = \max_j (z_j / T)$ leaves the ratio mathematically identical while guaranteeing every exponent is $\le 0$ (zero overflow):

$$p_i = \frac{\exp(z_i / T - m)}{\sum_{j} \exp(z_j / T - m)}, \qquad \log p_i = (z_i / T - m) - \log \sum_j \exp(z_j / T - m)$$

**Intuition for temperature $T$**:
- **$T \to 0^+$ (greedy/low temp)**: Amplifies logit gaps, collapsing probability onto the top token ($H(p) \to 0$). Ideal for JSON schemas, SQL, and deterministic routing. *(Note: even `temperature=0` on cloud APIs can show rare non-determinism from batched GPU floating-point reduction order or MoE routing.)*
- **$T = 1.0$**: Preserves the model's trained distribution.
- **$T > 1.0$ (high temp)**: Flattens gaps, elevating million-to-one gibberish tail tokens into real sampling probability—which is why higher temperatures should be paired with **`top_p` (Nucleus Sampling)** to chop off the tail.

### 2. Entropy, Cross-Entropy, and Perplexity

- **Shannon Entropy**: $H(P) = -\sum_x P(x) \log P(x)$ measures intrinsic uncertainty.
- **Cross-Entropy**: $H(P, Q) = -\sum_x P(x) \log Q(x)$. Because ground-truth token $y^*$ is one-hot, per-token training loss reduces to **Negative Log-Likelihood (NLL)**: $\mathcal{L}_{\text{CE}} = -\log Q_\theta(y^* \mid x_{<t})$.
- **Perplexity (PPL)**: $\text{PPL} = \exp(\text{mean NLL})$. A PPL of 4 means the model is roughly as uncertain as guessing uniformly among 4 equally likely tokens.
  - **Crucial caveat for agents**: Getting a single JSON argument digit wrong barely moves overall passage PPL while completely breaking a tool call! Always evaluate agents with executable task graders ([[evaluation-framework/00-index|Agent Evaluation Framework]]).

### 3. Asymmetric KL Divergence

KL divergence measures extra coding surprise when approximating $P$ with $Q$: $D_{\text{KL}}(P \| Q) = \sum_x P(x) \log \frac{P(x)}{Q(x)} = H(P, Q) - H(P) \ge 0$, and **$D_{\text{KL}}(P \| Q) \ne D_{\text{KL}}(Q \| P)$**:

| Direction | Formula | Penalty Behavior | Primary AI Use |
| --- | --- | --- | --- |
| **Forward KL** | $D_{\text{KL}}(P_{\text{data}} \| Q_\theta)$ | Infinite penalty if $P(x) > 0$ while $Q_\theta(x) \to 0$ → **mode-covering (mean-seeking)** | Pretraining MLE, SFT, standard knowledge distillation |
| **Reverse KL** | $D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})$ | Severe penalty if $\pi_\theta$ puts mass where $\pi_{\text{ref}} \approx 0$ → **mode-seeking** | **RLHF / PPO / GRPO penalty** keeping policy fluent near $\pi_{\text{ref}}$ |

## Engineering Practice: Stable Softmax, Entropy vs. Temperature & Top-P

```python
from __future__ import annotations

import math
from collections.abc import Sequence


def log_softmax_stable(logits: Sequence[float], *, temperature: float = 1.0) -> list[float]:
    """Numerically stable log-softmax using the max-shifted log-sum-exp identity."""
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
    """Shannon entropy in nats; closer to 0 means sharper certainty."""
    return -math.fsum(p * math.log(p) for p in probs if p > 0.0)


def kl_divergence(p: Sequence[float], q: Sequence[float], *, eps: float = 1e-12) -> float:
    """Compute D_KL(P || Q) in nats."""
    if len(p) != len(q):
        raise ValueError("distributions must share support size")
    return math.fsum(pi * math.log(pi / max(qi, eps)) for pi, qi in zip(p, q) if pi > 0.0)


def apply_top_p(probs: Sequence[float], top_p: float = 0.9) -> list[float]:
    """Nucleus Sampling (Top-P): keep smallest nucleus reaching top_p mass and renormalize."""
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
    # Huge logit offset proves stability (naive math.exp(1000) crashes immediately!)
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

    p_true = [0.7, 0.25, 0.05]
    q_approx = [0.5, 0.45, 0.05]
    print(f"\nD_KL(P || Q) = {kl_divergence(p_true, q_approx):.6f}")
    print(f"D_KL(Q || P) = {kl_divergence(q_approx, p_true):.6f}")
```

**Quick CLI verification:**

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

## Engineering Tradeoffs and Common Pitfalls

| Parameter / Concept | Recommended Baseline | Common Pitfall |
| --- | --- | --- |
| `temperature` vs. `top_p` | Adjust one at a time (`0.0–0.2` for extraction/tools; `0.7–0.9` or `top_p=0.9` for open prose) | Tweaking both aggressively together, creating unpredictable decoding drift |
| Computing cross-entropy | Always use fused `F.cross_entropy(logits, targets)` (`log-sum-exp`) | Running `-log(softmax(logits))` separately—underflow to `0.0` triggers `log(0) = -inf` and `NaN` grads! |
| Reasoning-model sampling | Follow current provider constraints (some reasoning models restrict temperature) | Copying legacy chat parameters and causing HTTP 400 or degraded CoT |
| Agent confidence estimation | Inspect token `logprobs` + probability calibration (Lesson 7) | Trusting verbalized `"I am 99% sure"` text, which is notoriously overconfident |

## Self-Check

1. **Why is `-torch.log(torch.softmax(logits, dim=-1)[target])` numerically hazardous even when `softmax` subtracts `max(logits)`, and how does fused `log_softmax` fix it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Even if `softmax` avoids overflow by subtracting `max`, a target token whose logit sits 90 units below the maximum evaluates `exp(-90)`, which underflows to exact `0.0` in `fp32`! Taking `log(0.0)` then produces `-inf` loss and `NaN` gradients. Fused `log_softmax` computes `(z_target - m) - log(sum(exp(z - m)))` directly in log space, staying cleanly finite around `-90.0` with well-behaved gradients.

</details>

2. **Suppose two candidate tokens have logits `A = 5.0` and `B = 3.0` (ignoring others). Estimate $P(A)$ at $T = 1.0$ vs. $T = 0.5$ to illustrate temperature scaling.**

<details>
<summary>Show Reference Answer & Explanation</summary>

Only the scaled gap $\Delta = (5.0 - 3.0) / T = 2.0 / T$ matters: $P(A) = \frac{1}{1 + e^{-\Delta}}$.
- At $T = 1.0$: $\Delta = 2.0 \implies P(A) = \frac{1}{1 + e^{-2}} \approx 88.1\%$, $P(B) \approx 11.9\%$.
- At $T = 0.5$: $\Delta = 4.0 \implies P(A) = \frac{1}{1 + e^{-4}} \approx 98.2\%$, $P(B) \approx 1.8\%$.
Halving temperature doubles logit differences, collapsing runner-up mass exponentially.

</details>

3. **Why does GRPO / PPO post-training maximize $\mathbb{E}[R(y)] - \beta D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})$ instead of setting $\beta = 0$, and what happens if $\beta$ is too small vs. too large?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Proxy rewards and rule verifiers have exploitable loopholes. With $\beta = 0$, $\pi_\theta$ rapidly drifts into reward hacking—emitting verbose fluff, keyword stuffing, or broken syntax that scores high while destroying fluency. Reverse KL keeps $\pi_\theta$ anchored to the support of $\pi_{\text{ref}}$: too small $\beta$ invites reward hacking and language collapse; too large $\beta$ freezes the model at the reference policy so it learns nothing new.

</details>

## References

- [Information Theory, Inference, and Learning Algorithms (David MacKay)](https://www.inference.org.uk/mackay/itila/) — Classic, freely available text on entropy, cross-entropy, and KL divergence.
- [The Curious Case of Neural Text Degeneration (Holtzman et al., ICLR 2020)](https://arxiv.org/abs/1904.09751) — Introduces Top-P (Nucleus) sampling and analyzes repetition/tail failures.
- [PyTorch `F.cross_entropy` Documentation](https://pytorch.org/docs/stable/generated/torch.nn.functional.cross_entropy.html) — Numerically stable fused `log_softmax` + `nll_loss`.
- [DeepSeekMath / GRPO (Shao et al., 2024)](https://arxiv.org/abs/2402.03300) — Unbiased KL estimator and group-relative RL optimization.
