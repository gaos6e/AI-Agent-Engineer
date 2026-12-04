---
title: "Pretraining, Scaling Laws, and the Post-Training Landscape"
tags:
  - AI-Agent-Engineer
  - pretraining
  - scaling-laws
  - post-training
  - rlvr
  - test-time-compute
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 深度学习与Transformer/05-预训练、Scaling-Laws与后训练范式全景.md
translation_source_hash: e4a1f8ca4ba3e3e70df35f0d684ada8c38d5ecdadd2c01108f0752aca46a6f6b
translation_route: zh-CN/深度学习与Transformer/05-预训练、Scaling-Laws与后训练范式全景
translation_default_route: zh-CN/深度学习与Transformer/05-预训练、Scaling-Laws与后训练范式全景
---

# Pretraining, Scaling Laws, and the Post-Training Landscape

> [!abstract] Core Mental Model
> - **Frontier agent capability is forged across four distinct stages**: **Pretraining** compresses world knowledge and language structure, **Mid-training** extends long-context and code/math density, **Post-training (SFT / DPO / RLVR-GRPO)** turns a text completer into a tool-using, self-correcting agent, and **Test-Time Compute** trades inference thinking tokens for higher accuracy on hard problems.
> - **Chinchilla optimized *training* FLOPs (~20 tokens/param); 2026 models optimize *inference* economics (over-training)**: Production 8B–32B models train on 15T–36T+ tokens (hundreds to thousands of tokens/param) so serving stays cheap and fast at massive query volume.
> - **The defining 2025–2026 post-training shift is RLVR / GRPO (Reinforcement Learning with Verifiable Rewards)**: Whenever a task has an automated verifier (unit tests, math checkers, SQL assertions, tool state checks), RL elicits genuine backtracking, verification, and self-correction.

## Problem & Intuition: Why a Raw Base Model Cannot Be an Agent

Prompt a raw pretrained base model with `"Summarize these notes as JSON and call the calendar API,"` and it happily continues the page like an exam worksheet: `"Sample Answer: ... Question 2: Translate the email below into French..."`

Pretraining optimizes one objective: next-token prediction across internet-scale text. Turning that learned world simulator into a reliable, instruction-following, tool-wielding agent requires the complete four-stage pipeline below.

## Architecture & Mechanism: Four Stages of Modern LLM Capability

```mermaid
flowchart LR
    S1["1. Pretraining: Trillions of Tokens NTP (World Knowledge & Language Base)"] --> S2["2. Mid-Training: Dense Code/Math/Reasoning + RoPE Scaling to 128K-1M"]
    S2 --> S3["3. Post-Training: SFT Format Cold-Start -> DPO/RLHF Alignment -> RLVR/GRPO Verifiable RL"]
    S3 --> S4["4. Test-Time Compute: Thinking Token Budget + Verifier Search / Best-of-N"]
```

### 1. Three Axes of Scaling Laws

1. **Compute-Optimal Pretraining (Chinchilla, Hoffmann et al. 2022)**:
   Given training FLOPs $C \approx 6 N D$, loss follows a smooth power law $L(N, D) = E + A/N^\alpha + B/D^\beta$, with training-compute optimality near **$D \approx 20 N$** (e.g., 1.4T tokens for 70B).
2. **Inference-Optimal Over-Training (2024–2026 Production Reality)**:
   When an 8B model serves billions of live requests, lifetime serving compute dwarfs training compute. Over-training an 8B model on 15T+ tokens (~1,800 tokens/param) captures much of an older 70B model's capability at 1/8th the VRAM and serving cost.
3. **Test-Time Compute Scaling**:
   Spending extra thinking tokens, running sandbox tests to iterate, or verifying multiple sampled trajectories converts inference latency directly into hard-task pass rates (coding benchmarks, math, complex multi-step planning).

### 2. Comparing the Three Post-Training Paradigms

| Paradigm | Supervision Signal | Optimization Intuition | Capabilities Unlocked & Limits |
| --- | --- | --- | --- |
| **SFT** | Curated `(Prompt, Ideal Trace)` demonstrations | Standard cross-entropy imitation | Teaches chat format, JSON/tool schemas, and tone quickly; tends to memorize rather than recover from novel mistakes |
| **DPO / RLHF** | Pairwise preferences `(Prompt, Chosen, Rejected)` | Increases chosen/rejected likelihood margin with KL anchor | Refines helpfulness, tone, and safety refusals; subjective reward models remain vulnerable to reward hacking |
| **RLVR / GRPO** | **Automated verifiers** (unit tests, exact answers, sandbox assertions) | Sample $G$ rollouts per task, reinforce relative group advantage + reverse KL | **Unlocks agentic resilience**: self-verification, backtracking after errors, and purposeful tool use (see [[fine-tuning-and-agentic-rl/00-index\|Model Fine-Tuning and Agentic RL]]) |

## Engineering Practice: Compute & Test-Time Cost Calculator

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ModelTrainingSpec:
    name: str
    active_params_b: float     # Active parameters in billions (equals total for dense models)
    train_tokens_t: float      # Total training tokens in trillions


def estimate_train_flops(spec: ModelTrainingSpec) -> float:
    """Approximate autoregressive Transformer pretraining FLOPs: C ≈ 6 * N_active * D."""
    return 6.0 * (spec.active_params_b * 1e9) * (spec.train_tokens_t * 1e12)


def estimate_h100_gpu_days(flops: float, *, effective_tflops_per_gpu: float = 400.0) -> float:
    """Convert FLOPs to single-GPU days at ~40% BF16 MFU (~400 effective TFLOPS)."""
    return flops / (effective_tflops_per_gpu * 1e12 * 86_400)


def compare_test_time_vs_model_size(
    *,
    small_cost_per_1m_out: float,
    large_cost_per_1m_out: float,
    small_thinking_tokens: int,
    large_thinking_tokens: int,
    answer_tokens: int = 400,
) -> None:
    """Compare per-call output spend: smaller model thinking deeper vs. larger model thinking briefly."""
    small_total = small_thinking_tokens + answer_tokens
    large_total = large_thinking_tokens + answer_tokens
    c_small = (small_total / 1_000_000) * small_cost_per_1m_out
    c_large = (large_total / 1_000_000) * large_cost_per_1m_out
    print(f"Small+DeepThink ({small_total} out tok): USD {c_small:.5f}")
    print(f"Large+BriefThink ({large_total} out tok): USD {c_large:.5f}")


if __name__ == "__main__":
    specs = [
        ModelTrainingSpec("Chinchilla-style 70B (20 tok/param)", 70.0, 1.4),
        ModelTrainingSpec("Inference-Optimal 8B (1875 tok/param)", 8.0, 15.0),
        ModelTrainingSpec("Modern 32B Overtrained (1100 tok/param)", 32.0, 36.0),
    ]
    for s in specs:
        flops = estimate_train_flops(s)
        ratio = (s.train_tokens_t * 1e12) / (s.active_params_b * 1e9)
        gpu_days = estimate_h100_gpu_days(flops)
        print(f"{s.name:40s} | D/N={ratio:6.0f} | FLOPs={flops:.2e} | ~{gpu_days:,.0f} GPU-days")

    print()
    compare_test_time_vs_model_size(
        small_cost_per_1m_out=1.50,
        large_cost_per_1m_out=15.00,
        small_thinking_tokens=4_000,
        large_thinking_tokens=500,
    )
```

## Engineering Tradeoffs and Common Pitfalls

| Product Need | First-Choice Lever | Common Mistake |
| --- | --- | --- |
| Fresh proprietary docs / fast-changing policies | **RAG + live tool queries** (never bake volatile facts into weights!) | Retraining SFT every week for policy edits while hallucination spikes |
| Ultra-low latency, high-volume fixed schema tasks | **Distillation / SFT into a small model** | Full-parameter fine-tuning on 200 noisy rows, triggering catastrophic forgetting |
| Hard bug-fixing, multi-step planning, math verification | **Reasoning models (Test-Time Compute) or RLVR/GRPO** | Turning max reasoning effort on for simple intent routing (turning 300 ms into 15 s) |
| Long repository / contract synthesis | Models mid-trained for long context & verified on multi-hop retrieval evals | Trusting advertised 1M context windows without testing effective recall |

**Engineering rule of thumb**: Exhaust prompt/context engineering, RAG, deterministic harnesses, and eval loops *first*; reach for fine-tuning when you hit clear latency/cost ceilings, strict narrow output contracts, or have a verifiable RLVR feedback loop.

## Self-Check

1. **Why do modern 7B–14B open models train on 10T–36T tokens, far above Chinchilla's ~20 tokens/param ratio?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Chinchilla optimizes *single-run training compute* only, ignoring lifetime serving cost. A widely deployed 8B model serves orders of magnitude more inference tokens than it ever saw in training; over-training it far past 20 tokens/param pays extra one-time training compute to capture near-larger-model quality at a fraction of permanent serving VRAM and latency.

</details>

2. **Why does RLVR / GRPO generalize self-correction better than pure SFT?**

<details>
<summary>Show Reference Answer & Explanation</summary>

SFT imitates clean static trajectories, rarely teaching how to recover from the model's *own* on-policy mistakes. RLVR lets the model roll out multiple attempts against deterministic verifiers (tests, compilers, sandbox checks) and directly rewards trajectories that diagnose failures, backtrack, and reach verified success—cultivating generalizable problem-solving habits.

</details>

3. **A support team wants to SFT an 8B model on 50 newly updated refund-policy PDFs because the agent keeps citing outdated rules. Name three flaws in that plan and recommend a better architecture.**

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) **Operational churn**: policies evolve constantly—retraining and re-validating weights for every edit is slow and brittle; (2) **Fact accuracy & forgetting**: SFT on 50 documents rarely guarantees exact numeric policy recall and risks degrading general tool-calling skills; (3) **Zero provenance/ACLs**: baked-in weights cannot attach auditable citations or enforce live document permissions. Use **modern RAG** ([[rag/00-index|RAG]]) over a versioned index for instant updates, grounded citations, and zero retraining overhead.

</details>

## References

- [Training Compute-Optimal Large Language Models (Chinchilla, Hoffmann et al., 2022)](https://arxiv.org/abs/2203.15556) — Joint parameter/data scaling laws.
- [Beyond Chinchilla-Optimal: Accounting for Inference in Scaling Laws (Sardana et al., ICML 2024)](https://arxiv.org/abs/2401.00448) — Formal economics of inference-optimal over-training.
- [Direct Preference Optimization (DPO, Rafailov et al., NeurIPS 2023)](https://arxiv.org/abs/2305.18290) — Closed-form preference optimization without a separate reward model.
- [DeepSeek-R1: Incentivizing Reasoning Capability via RL (2025)](https://arxiv.org/abs/2501.12948) — Large-scale RLVR/GRPO eliciting self-verification and reasoning chains.
- [Scaling LLM Test-Time Compute Optimally (Snell et al., 2024)](https://arxiv.org/abs/2408.03314) — Quantitative tradeoffs between test-time compute and parameter count.
