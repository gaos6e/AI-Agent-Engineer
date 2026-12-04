---
title: "Agentic RL and Verifiable Rewards (RLVR / GRPO): From DeepSeek-R1 to Code and Tool-Environment Training"
tags:
  - ai-agent-engineer
  - agentic-rl
  - rlvr
  - grpo
  - deepseek-r1
  - reinforcement-learning
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 模型微调与Agentic RL/05-Agentic-RL与可验证奖励.md
translation_source_hash: 1df6c8d1500e7da24a9ffcacac4ac55ede2b4dfbc7e610593e98b962743d9962
translation_route: zh-CN/模型微调与Agentic-RL/05-Agentic-RL与可验证奖励
translation_default_route: zh-CN/模型微调与Agentic-RL/05-Agentic-RL与可验证奖励
---

# Agentic RL and Verifiable Rewards (RLVR / GRPO): From DeepSeek-R1 to Code and Tool-Environment Training

> [!abstract] Core Mental Model
> - **RLVR breaks through the teacher ceiling of SFT**: Imitation learning is capped by what the teacher demonstrated; placing the model inside an environment with objective programmatic verifiers (unit tests, SQL execution, tool sandboxes, symbolic checkers) lets RL discover backtracking, verification, and recovery strategies the teacher never wrote down.
> - **GRPO eliminates the expensive Critic network via group-relative normalization**: Sampling $G$ trajectories $\{o_1, \dots, o_G\}$ for the same prompt and scoring each relative to its group mean removes the full-sized Value model required by PPO—roughly halving training memory and tuning fragility.
> - **The real bottleneck in multi-turn Agentic RL is high-throughput sandbox rollouts, not gradient math**: Production RL stacks (veRL, OpenRLHF, TRL) decouple training engines (FSDP/Megatron) from serving-grade rollout engines (vLLM/SGLang) and strictly mask all environment `tool` observation tokens out of policy gradients and KL terms.
> - **Standard production recipe: small curated SFT cold start → RLVR (GRPO + modern fixes like DAPO / Dr.GRPO)**: Running RL cold on tasks with 0% initial pass rate produces all-zero variance groups and zero gradient; warm-start with 1k–5k verified traces until initial pass@k sits in the 10–80% learning zone.

## The Problem and Intuition: Why Imitation Learning Alone Cannot Train Autonomous Troubleshooters

SFT and offline DPO hit two fundamental walls on hard multi-turn agent tasks:
1. **Imitation cannot experience causal recovery**: Showing 10,000 golden patches does not teach a model how to narrow down an unseen failure mode, inspect logs, revert a broken hypothesis, and converge on a passing fix.
2. **Neural reward models crumble under online RL**: Scoring a 200-line patch and 8 tool calls with a neural RM invites immediate reward hacking—policy models quickly learn to game superficial verbosity or fake tool diligence.

The 2025–2026 wave catalyzed by **DeepSeek-R1** and tool-use RL solves both simultaneously with **RLVR + GRPO**:
- Replace subjective neural reward models with **deterministic verifiers** (`pytest` exit codes, SQL result-set equivalence, tool state assertions—passing yields `1.0`, failing yields `0.0`, gated by format hygiene).
- Replace PPO's full-sized Critic network with **group-relative baseline estimation**: sample $G = 8\text{--}16$ rollouts for the exact same task and reinforce trajectories that beat the group average while suppressing those below it.

## Architecture and Mechanics: GRPO Math and Multi-Turn Sandbox Systems

### 1. Inside GRPO and Modern 2025–2026 Refinements (DAPO / Dr.GRPO)

Given prompt $q$, sample a group of $G$ trajectories $\{o_1, \dots, o_G\}$ from $\pi_{\theta_{\text{old}}}$, verify each to obtain scalar rewards $\{r_1, \dots, r_G\}$, and compute group-relative advantages:

$$
\hat{A}_i = \frac{r_i - \operatorname{mean}(\{r_1, \dots, r_G\})}{\operatorname{std}(\{r_1, \dots, r_G\}) + \epsilon}
$$

Using clipped importance ratios $\rho_{i,t}(\theta) = \frac{\pi_\theta(o_{i,t} \mid q, o_{i,<t})}{\pi_{\theta_{\text{old}}}(o_{i,t} \mid q, o_{i,<t})}$ strictly over **model-generated tokens** $t \in \mathcal{M}_i$ (never environment tool outputs!) plus a reference KL penalty:

$$
\mathcal{J}_{\text{GRPO}}(\theta) = \mathbb{E}_{q,\ \{o_i\}} \left[ \frac{1}{G} \sum_{i=1}^{G} \frac{1}{|\mathcal{M}_i|} \sum_{t \in \mathcal{M}_i} \Big( \min\big(\rho_{i,t}\hat{A}_i,\, \operatorname{clip}(\rho_{i,t}, 1-\varepsilon, 1+\varepsilon)\hat{A}_i\big) - \beta D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}}) \Big) \right]
$$

Three critical engineering fixes now standard across modern RLVR trainers (DAPO, Dr.GRPO, veRL):
1. **Token-level loss aggregation & dropping std-division (Dr.GRPO)**: Dividing per-trajectory by $|o_i|$ inadvertently rewards longer *wrong* answers with smaller per-token penalties; aggregating over total active tokens and using unscaled $r_i - \operatorname{mean}(r)$ eliminates verbosity drift and difficulty distortion.
2. **Asymmetric Clip-Higher (DAPO)**: Widening the upper clip from `[1 - 0.2, 1 + 0.2]` to `[1 - 0.2, 1 + 0.28]` lets rare exploratory breakthrough tokens gain probability without triggering entropy collapse.
3. **Dynamic Sampling**: Whenever a group is all-0 or all-1, $\hat{A}_i = 0$ for every rollout, wasting backprop compute. Filter out zero-variance groups during rollout collection and update strictly on informative groups ($0 < \text{pass\_rate} < 1$).

### 2. Multi-Turn Agentic RL System Topology

```mermaid
flowchart LR
    Pool["Task & Environment Seed Pool (Repos / SQL DBs / Mock Tool APIs)"] --> Gen["Rollout Serving Pool (vLLM / SGLang with Fast Weight Sync)"]

    subgraph MultiTurn["Parallel Multi-Turn Rollouts (G=8 Trajectories per Task)"]
        Gen --> Act["Model Generates Reasoning + Tool Call"]
        Act --> Box["Isolated Sandbox Fleet (MicroVM / Docker / Read-Only Tools)"]
        Box --> Obs["Return Tool Observation (env_mask=0)"]
        Obs --> Gen
    end

    MultiTurn --> Ver["Deterministic Verifier (pytest / SQL diff / State Assertions)"]
    Ver --> Filter{"Dynamic Filter: Drop All-0 / All-1 Zero-Variance Groups"}
    Filter -- "Informative Groups" --> Train["Policy Trainer (FSDP / Megatron on model_mask=1 Tokens Only)"]
    Train -. "Broadcast Updated Weights Every N Steps (NCCL)" .-> Gen
```

Two systems realities dominate production RLVR:
- **Rollouts consume 70–85% of wall-clock time**: Serving rollouts via vLLM/SGLang with PagedAttention and Continuous Batching (see [[inference-and-local-deployment/02-modern-inference-engine-mechanics|Core Mechanics of Modern Inference Engines]]) runs 5–10x faster than raw PyTorch `.generate()`.
- **Strict environment-token masking**: Just as in SFT, sandbox stdout, stack traces, and tool JSON belong to the environment transition kernel and must carry zero policy gradient and zero KL contribution.

## Concrete Code: GRPO Group Advantages, Dynamic Filtering, and Multi-Turn Masked Loss

This standalone Python 3.12+ reference translates Dr.GRPO / DAPO mechanics directly into auditable code:

```python
from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class TrajectorySample:
    trajectory_id: str
    reward: float
    # Per-token tuple: (is_model_token, new_logp, old_logp, ref_logp)
    token_stats: list[tuple[bool, float, float, float]]


def compute_group_advantages(
    samples: list[TrajectorySample],
    *,
    normalize_std: bool = False,  # False follows Dr.GRPO to avoid distorting low-variance groups
    eps: float = 1e-6,
) -> list[float] | None:
    """Compute group-relative advantages; return None for zero-variance groups to skip wasted updates."""
    rewards = [s.reward for s in samples]
    if not rewards:
        return None
    mean_r = sum(rewards) / len(rewards)
    var_r = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)
    if var_r < 1e-9:
        return None
    std_r = math.sqrt(var_r)
    if normalize_std:
        return [(r - mean_r) / (std_r + eps) for r in rewards]
    return [r - mean_r for r in rewards]


def grpo_token_level_loss(
    samples: list[TrajectorySample],
    advantages: list[float],
    *,
    clip_low: float = 0.2,
    clip_high: float = 0.28,  # DAPO Clip-Higher preserves exploratory low-probability tokens
    kl_beta: float = 0.02,
) -> dict[str, float]:
    """Token-level Agentic GRPO objective strictly masking external tool observations."""
    total_obj = 0.0
    total_kl = 0.0
    active_model_tokens = 0

    for sample, adv in zip(samples, advantages, strict=True):
        for is_model_token, new_lp, old_lp, ref_lp in sample.token_stats:
            if not is_model_token:
                # Never apply policy gradient or KL penalty to environment/tool tokens
                continue
            ratio = math.exp(max(-20.0, min(20.0, new_lp - old_lp)))
            clipped_ratio = max(1.0 - clip_low, min(1.0 + clip_high, ratio))
            surr = min(ratio * adv, clipped_ratio * adv)

            # Schulman k3 unbiased non-negative KL estimator: exp(ref - new) - (ref - new) - 1
            log_ratio_ref = max(-20.0, min(20.0, ref_lp - new_lp))
            kl_k3 = math.exp(log_ratio_ref) - log_ratio_ref - 1.0

            total_obj += surr - kl_beta * kl_k3
            total_kl += kl_k3
            active_model_tokens += 1

    if active_model_tokens == 0:
        raise ValueError("Zero active model tokens in group")
    return {
        "grpo_loss": round(-total_obj / active_model_tokens, 5),
        "mean_kl": round(total_kl / active_model_tokens, 5),
        "active_model_tokens": active_model_tokens,
    }


if __name__ == "__main__":
    group = [
        TrajectorySample("t1-pass-clean", 1.0, [(True, -0.4, -0.45, -0.5), (False, -9.0, -9.0, -9.0), (True, -0.3, -0.35, -0.4)]),
        TrajectorySample("t2-pass-retry", 0.9, [(True, -0.6, -0.55, -0.6), (False, -8.5, -8.5, -8.5), (True, -0.4, -0.42, -0.45)]),
        TrajectorySample("t3-fail-loop", 0.0, [(True, -0.7, -0.65, -0.6), (False, -7.0, -7.0, -7.0), (True, -0.8, -0.70, -0.65)]),
        TrajectorySample("t4-fail-format", -0.2, [(True, -1.1, -1.00, -0.9)]),
    ]
    advs = compute_group_advantages(group, normalize_std=False)
    assert advs is not None
    print("Group relative advantages (Dr.GRPO):", [round(a, 3) for a in advs])
    print("Token-level loss diagnostics:", grpo_token_level_loss(group, advs))

    all_fail = [TrajectorySample(f"f{i}", 0.0, [(True, -0.5, -0.5, -0.5)]) for i in range(4)]
    print("Zero-variance dynamic filter result:", compute_group_advantages(all_fail))
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | SFT Distillation | Offline DPO / KTO | Agentic RLVR (GRPO / DAPO) |
| --- | --- | --- | --- |
| **Capability ceiling** | Matches or trails teacher model | Sharpens boundaries within offline sample support | **Can surpass teacher & base model** via sandbox trial-and-error |
| **Infra complexity** | Low (static dataset + multi-GPU) | Low–Medium (static preference logs) | **High** (isolated sandbox fleet + async vLLM rollouts + weight sync + hard verifiers) |
| **Primary bottleneck** | Sourcing clean recovery traces | Verbosity bias, off-policy collapse | **Sandbox stragglers, zero-variance groups, entropy collapse, reward hacking** |
| **Ideal role in pipeline** | **Stage 1 (Cold Start)**: lock format and lift pass@k to 20%+ | Subjective tone, safety refusals, non-verifiable UX | **Stage 2 (Ceiling Break)**: drive verifiable tasks from 25% to 65%+ |

### Four Common RLVR Production Failures

1. **Skipping SFT cold start on 0%-pass-rate tasks**: If 16/16 rollouts fail every prompt, every advantage is `0` and the model learns nothing. Warm-start with curated SFT and curate a curriculum keeping most active prompts inside the `10%–80%` initial `pass@8` sweet spot.
2. **Straggler sandboxes starving GPU clusters**: One infinite-loop unit test stalling an 8×H100 batch for 120 seconds craters GPU utilization to 5%. Enforce hard per-command timeouts (10–30 s), cgroup CPU/RAM caps, and asynchronous pipelined rollout pools.
3. **Policy entropy collapse**: After ~300 steps, all 8 samples per prompt become nearly identical and exploration dies. Monitor **Policy Entropy** and response length continuously; apply Clip-Higher, adequate rollout temperature (`T=1.0`), and calibrated KL regularization.
4. **Plugging a weak LLM-as-a-Judge directly into online RL**: Online RL is a relentless adversarial optimizer—within 200 steps it discovers stylistic exploits that fool neural judges (covered thoroughly in Lesson 06).

## Self-Check Exercises

### Question 1
Why does GRPO enable training larger models or longer multi-turn contexts than PPO on identical GPU hardware, and what tradeoff does it introduce?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Why VRAM drops**: PPO trains a full-sized **Critic (Value)** network alongside the policy to estimate per-token state values $V(s_t)$, roughly doubling trainable parameters, gradients, and optimizer memory. GRPO replaces the Critic with the empirical group mean over $G$ rollouts of the same prompt.
2. **Tradeoff**:
   - Higher rollout compute and sandbox concurrency cost ($G = 8\text{--}16$ complete trajectories per prompt);
   - Coarser credit assignment across long 20-turn trajectories since one terminal advantage broadcasts to all model tokens in the trace unless paired with step-efficiency penalties or intermediate verifier checks.

</details>

### Question 2
During a coding-agent GRPO run, telemetry shows 42 out of 64 prompts per batch have zero reward variance (28 all-0, 14 all-1). How does this hurt training, and how do you fix it at both the scheduler and data layers?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Impact:**
Over 65% of rollout GPU time and sandbox execution produces literally zero policy gradient, shrinking effective batch size and destabilizing updates.

**Two-layer fix:**
1. **Scheduler layer (Dynamic Sampling)**: Oversample prompts during rollout and discard all-0/all-1 groups before backprop until a full batch of informative ($0 < \text{pass\_rate} < 1$) groups is assembled.
2. **Data/curriculum layer**: Periodically measure `pass@k` offline—retire mastered `100%` prompts from the active pool and bridge impossible `0%` prompts via teacher SFT distillation so active RL prompts stay concentrated in the `10%–85%` learning band.

</details>

### Question 3
In multi-turn Agentic RL, why must external tool observations be masked (`is_model_token=False`) from both the clipped policy ratio $\rho_{i,t}$ and the KL term $D_{\text{KL}}(\pi_\theta \| \pi_{\text{ref}})$?

<details>
<summary>Show Reference Answer & Explanation</summary>

Tool outputs are produced by the external environment, not sampled from $\pi_\theta$. Leaving them unmasked causes positive-advantage updates to train the policy to hallucinate environment JSON/stdout directly, while negative-advantage updates corrupt basic language modeling of error messages and trigger wild KL instability.

</details>

## References

- [Shao et al. (2024): DeepSeekMath — Pushing the Limits of Mathematical Reasoning in Open Language Models](https://arxiv.org/abs/2402.03300) — Original paper introducing GRPO and the Schulman $k_3$ KL estimator.
- [DeepSeek-AI (2025): DeepSeek-R1 — Incentivizing Reasoning Capability in LLMs via Reinforcement Learning](https://arxiv.org/abs/2501.12948) — Landmark technical report combining SFT cold start with large-scale RLVR.
- [Yu et al. (2025): DAPO — An Open-Source LLM Reinforcement Learning System at Scale](https://arxiv.org/abs/2503.14476) — Clip-Higher, Dynamic Sampling, and Token-Level Loss aggregation for stable RLVR.
- [Liu et al. (2025): Understanding R1-Zero-Like Training (Dr. GRPO)](https://arxiv.org/abs/2503.20783) — Analysis of length and std-normalization biases in vanilla GRPO.
- [veRL (Volcano Engine Reinforcement Learning for LLMs)](https://github.com/volcengine/verl) — Production hybrid-engine RL framework integrating FSDP/Megatron with vLLM/SGLang.
