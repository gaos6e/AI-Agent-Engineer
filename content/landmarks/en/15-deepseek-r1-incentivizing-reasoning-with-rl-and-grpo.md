---
title: "DeepSeek-R1: incentivizing reasoning with pure RL, GRPO, and test-time compute"
aliases:
  - DeepSeek-R1 paper guide
  - GRPO and RLVR guide
tags:
  - ai-agent
  - landmark-readings
  - reasoning-models
  - agentic-rl
  - grpo
content_origin: original
content_status: validated
source_type: paper
source_title: "DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning"
source_url: https://arxiv.org/abs/2501.12948
source_version: arXiv v1
source_date: 2025-01-22
source_checked: 2026-12-04
lang: en
translation_key: "landmarks/15-DeepSeek-R1-纯强化学习激励推理与GRPO.md"
translation_source_hash: 7ea5656eaabe19e613a051640e468fb7904f7acd187d4c9cb0fc0f655fdfade0
translation_route: zh-CN/landmarks/15-DeepSeek-R1-纯强化学习激励推理与GRPO
translation_default_route: zh-CN/landmarks/15-DeepSeek-R1-纯强化学习激励推理与GRPO
---

# DeepSeek-R1: incentivizing reasoning with pure RL, GRPO, and test-time compute

> [!info] Original source
> DeepSeek-AI, January 22, 2025: [DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning](https://arxiv.org/abs/2501.12948) (foundational GRPO formulation introduced in DeepSeekMath, [arXiv:2402.03300](https://arxiv.org/abs/2402.03300)).
>
> This is an original learning guide, not a reproduction of the paper. Copyright and the complete work remain with the original source.

> [!abstract] Core Mental Model
> - **Verifiable outcome rewards (RLVR) alone can unlock complex reasoning—no hand-written thought templates required.** Whenever a domain offers deterministic verification (exact math graders, compiler test suites), large-scale RL drives base models to organically develop long chains of thought, backtracking, and self-verification ("aha moments") without human step-by-step demonstrations.
> - **GRPO replaces PPO's giant Critic network with in-group normalization.** Instead of training a separate value network the size of the policy model, GRPO samples a group of $G$ rollouts for the same prompt and computes each rollout's advantage relative to the group mean and standard deviation—slashing RL memory overhead.
> - **Explore with frontier RL, deploy with distillation, polish with multi-stage alignment.** Running pure RL directly on small models hits a lower ceiling, yet distilling verified traces from a frontier RL teacher into 1.5B–70B dense models yields outsized reasoning gains—reshaping agent engineering around test-time compute budgets and multi-turn Agentic RL.

## What you should be able to do after this guide

By the end, you should be able to:

1. Explain why heavy chain-of-thought supervised fine-tuning (SFT) and neural Process Reward Models (PRMs) run into scaling ceilings and reward hacking.
2. Write down the **GRPO (Group Relative Policy Optimization)** advantage and clipped surrogate objective, and state exactly what it saves—and trades off—relative to PPO.
3. Compare **DeepSeek-R1-Zero** (pure RL) against **DeepSeek-R1** (cold-start SFT + multi-stage RL + rejection-sampling SFT) and explain why pure RL alone is rarely shippable to end users.
4. Interpret the paper's decisive "distillation vs. direct small-model RL" finding and translate it into practical post-training choices.
5. Implement a minimal, testable GRPO group-advantage engine, rule-based verifier, and clipped surrogate objective in modern Python 3.12+.
6. Apply test-time compute and RLVR insights directly to 2026 agent architecture—prompting reasoning models effectively, governing thinking-token budgets, and recognizing when to invest in multi-turn Agentic RL.

## Start with the real problem: why human CoT datasets and neural PRMs hit walls

Before DeepSeek-R1, two main strategies dominated efforts to strengthen LLM reasoning, and both hit stubborn walls at scale:

1. **Imitation via Chain-of-Thought SFT:** Curating thousands of human-written or teacher-generated step-by-step reasoning traces and training with supervised next-token loss. The fatal cap is that **the student inherits the style and ceiling of its demonstrations**—when a problem demands genuine exploration, hitting a dead end, and changing strategy mid-stream, SFT models tend to rationalize their first flawed assumption smoothly all the way to the wrong answer.
2. **Neural Process Reward Models (PRMs) + Tree Search (MCTS):** Scoring every intermediate reasoning step with a neural grader and searching over step trees. In its remarkably candid *"Unsuccessful Attempts"* section, the DeepSeek-R1 paper explains why this broke down in practice:
   - For general reasoning problems, **defining clean step boundaries and judging intermediate validity is notoriously ambiguous**.
   - Under heavy RL optimization pressure, policies reliably **reward-hack** neural graders—producing persuasive-sounding boilerplate that scores high while reasoning incorrectly.
   - Continually retraining the reward model to chase moving hacks turns training into an unstable, expensive engineering quagmire.

Could you skip *both* human-scripted reasoning paths *and* hackable neural step graders—handing truth verification straight back to compilers, unit tests, and symbolic math checkers?

DeepSeek-R1 answered with an unmistakable open-weight demonstration: **pair deterministic rule-based rewards (RLVR) with critic-free GRPO, and let the model discover how to think under pure outcome pressure.**

## The mechanism in one sentence

DeepSeek-R1 first proves on a raw base model that **GRPO plus deterministic accuracy-and-format rewards (RLVR)** spontaneously elicits long chains of thought and self-verification (**R1-Zero**), then introduces a four-stage **Cold-Start SFT -> Reasoning RL -> Rejection Sampling + General SFT -> All-Scenario RL** pipeline to fix readability and language mixing while distilling frontier reasoning traces down into compact open models.

```mermaid
flowchart TD
    BASE["Base Model (DeepSeek-V3-Base)"] --> ZERO["Branch A: DeepSeek-R1-Zero (Pure GRPO + Rule Rewards, Zero SFT)"]
    ZERO -->|"Emergent self-verification / Aha Moment, yet messy prose & language mixing"| LESSON["Proves pure RLVR induces deep reasoning"]

    BASE --> S1["Stage 1: Cold-Start SFT (thousands of clean long-CoT examples)"]
    S1 --> S2["Stage 2: Reasoning GRPO (Accuracy + Format + Language Consistency)"]
    S2 --> S3["Stage 3: Rejection Sampling 600k reasoning + 200k general data -> SFT"]
    S3 --> S4["Stage 4: All-Scenario RL (rule rewards for reasoning + preference RM for general)"]
    S4 --> R1["DeepSeek-R1 (Strong reasoning + readable + generally helpful)"]
    S3 -->|"Distill 800k curated traces via SFT"| DISTILL["Compact Dense Models (Qwen / Llama 1.5B-70B)"]
```

## Inside the mechanism: RLVR, GRPO math, and the four-stage pipeline

### 1. RLVR (Reinforcement Learning with Verifiable Rewards): why simple rules beat neural judges

In DeepSeek-R1-Zero, the reward design is striking in its restraint—zero neural outcome or process reward models, just two deterministic rule checks:

1. **Accuracy reward:**
   - Math problems: extract the final answer from a specified delimiter (such as `\boxed{...}`) and check equivalence deterministically (`1` if exact match, `0` otherwise).
   - Coding problems: compile and execute generated code against hidden unit-test suites to produce deterministic pass/fail signals.
2. **Format reward:**
   - Require the model to wrap its internal reasoning strictly inside `<think>...</think>` tags and its final response inside `<answer>...</answer>` tags.

Notice the deliberate omission: **the authors place zero explicit reward or penalty on thought length, step count, or specific verification phrases.** Every internal reasoning strategy emerges purely because it helps pass the deterministic final check—blocking process-level reward hacking at the root.

### 2. GRPO (Group Relative Policy Optimization): dropping the Critic network

Standard PPO (Proximal Policy Optimization) computes token advantages via $A_t = R_t - V_\phi(s_t)$, requiring a separate trainable **Value / Critic network $V_\phi$** roughly equal in parameter count to the policy model $\pi_\theta$. On a 671B model, keeping a second massive trainable network in memory is brutal; furthermore, training an accurate token-level value estimator when reward arrives only once at the very end of a 10,000-token reasoning trace is notoriously noisy.

**GRPO's insight is disarmingly clean: instead of training a neural network to predict baseline score, sample a group of $G$ full completions $\{o_1, o_2, \dots, o_G\}$ for the same prompt $q$ from the old policy $\pi_{\theta_{\text{old}}}$, and use the group's own average reward as the baseline.**

For the $i$-th completion in the group, its normalized relative advantage is:

$$
A_i = \frac{r_i - \mathrm{mean}(\{r_1, r_2, \dots, r_G\})}{\mathrm{std}(\{r_1, r_2, \dots, r_G\})}
$$

where $r_i$ is the scalar rule reward of rollout $o_i$. GRPO then maximizes a PPO-style clipped surrogate objective regularized by a KL penalty toward the reference policy $\pi_{\text{ref}}$:

$$
\mathcal{J}_{\text{GRPO}}(\theta) = \mathbb{E}_{q \sim P(Q), \{o_i\}_{i=1}^G \sim \pi_{\theta_{\text{old}}}} \left[ \frac{1}{G} \sum_{i=1}^{G} \left( \min\left( \rho_i(\theta) A_i, \; \mathrm{clip}\left(\rho_i(\theta), 1-\varepsilon, 1+\varepsilon\right) A_i \right) - \beta \, \mathbb{D}_{\text{KL}}\left(\pi_\theta \,\|\, \pi_{\text{ref}}\right) \right) \right]
$$

with importance ratio $\rho_i(\theta) = \frac{\pi_\theta(o_i \mid q)}{\pi_{\theta_{\text{old}}}(o_i \mid q)}$. The intuition is crystal clear:
- Within the $G$ attempts on prompt $q$, **correct rollouts above the group mean ($A_i > 0$)** get reinforced.
- **Failed rollouts below the group mean ($A_i < 0$)** get suppressed.
- If a prompt is trivially easy (all $G$ succeed) or impossibly hard (all $G$ fail), group variance is `0`, every advantage collapses to `0`, and learning automatically concentrates on prompts right at the model's frontier of competence.

```mermaid
flowchart LR
    Q["Single Training Prompt q"] --> SAMPLE["Sample G full rollouts from old policy (o1 ... oG)"]
    SAMPLE --> VERIFY["Deterministic Verifier (unit tests / math grader + format check)"]
    VERIFY --> SCORE["Scalar reward group (r1 ... rG)"]
    SCORE --> ADV["Group-normalized advantage Ai = (ri - mean) / std"]
    ADV --> UPDATE["Clipped surrogate loss + KL penalty -> update θ"]
    UPDATE -->|"Next iteration"| SAMPLE
```

### 3. The "aha moment" and emergent test-time compute scaling

Tracking DeepSeek-R1-Zero across RL training revealed two landmark emergent behaviors:

1. **Organic response-length scaling:** Without any reward for verbosity, average thinking length grew naturally from hundreds to thousands of tokens as the model discovered that allocating more test-time compute directly lifted end accuracy on hard problems.
2. **Spontaneous reflection and backtracking:** Mid-training, the authors documented an intermediate checkpoint pausing mid-equation to write *"Wait, wait. Wait. That's an aha moment I can flag here. Let's reevaluate this step..."*, discarding a flawed derivation and solving the equation correctly. Nobody scripted that behavior—it emerged through thousands of iterations where unchecked errors scored `0` and self-corrected paths scored `1`.

### 4. From R1-Zero to shippable DeepSeek-R1: why pure RL is not the finish line

For all its benchmark breakthroughs, the paper is frank about why R1-Zero was not directly production-ready:
- Its internal monologue frequently switched languages mid-sentence (**language mixing**).
- Formatting and prose readability were rough.
- General capabilities (writing, safe refusals, role-play, structured summaries) trailed specialized chat models.

DeepSeek-R1 resolved these gaps through a **four-stage pipeline**:

| Stage | Core Operation | Engineering Problem Solved |
| --- | --- | --- |
| **1. Cold-Start SFT** | Fine-tune the base model on a few thousand curated, clean long-CoT examples with explicit readable summaries | Stabilizes early RL dynamics and anchors human-readable output structure from step one |
| **2. Reasoning-Oriented RL** | Large-scale GRPO on math, code, science, and logic, adding a **language consistency reward** alongside accuracy and format | Pushes reasoning capability to the frontier while curing language mixing (at a tiny accuracy trade-off) |
| **3. Rejection Sampling & General SFT** | Sample from Stage 2 and keep ~600k verified reasoning traces plus ~200k general writing, QA, self-cognition, and safety samples (~800k total), then run two SFT epochs on the base model | Converts a single-domain reasoning specialist back into a broadly capable general assistant |
| **4. All-Scenario RL** | Combine rule rewards for verifiable reasoning tasks with preference reward models for helpfulness and harmlessness across general prompts | Aligns everyday UX and safety boundaries without sacrificing deep reasoning power |

## Walk through one scenario: tracing one 8-rollout GRPO update

Suppose we run GRPO to train a Python debugging and algorithms model on a single prompt $q$ (*"Implement a TTL-aware LRU cache with $O(1)$ `get` and `put`"*), with group size $G = 8$:

1. **Rollout generation:** The old policy $\pi_{\theta_{\text{old}}}$ samples 8 complete responses $o_1 \dots o_8$ at `temperature=0.8`.
2. **Deterministic verification:**
   - `o1, o4, o6`: valid `<think>...</think><answer>...</answer>` tags (`+0.1`), pass all 12 unit tests and latency assertions (`+1.0`) -> total reward `1.1`.
   - `o2, o5`: valid tags (`+0.1`), but forget to refresh expiry timestamps when overwriting an existing key, failing test #9 (`0.0`) -> total reward `0.1`.
   - `o3, o7`: ramble inside `<think>` until hitting max length without closing tags (`0.0`), code truncated (`0.0`) -> total reward `0.0`.
   - `o8`: code passes every unit test (`+1.0`), but omits the closing `</think>` tag (`0.0`) -> total reward `1.0`.
3. **Group advantage calculation:**
   - Group mean $\mu = (1.1\times 3 + 1.0 + 0.1\times 2 + 0.0\times 2) / 8 = 0.5625$, standard deviation $\sigma \approx 0.5097$.
   - Clean passing trajectories `o1, o4, o6` receive strong positive advantage $A_i \approx +1.05$; format-missing `o8` gets $+0.86$; buggy or truncated trajectories `o2, o3, o5, o7` receive negative advantages ($-0.91$ to $-1.10$).
4. **Policy gradient step:** Optimization boosts the probability of internal reasoning paths that explicitly check edge cases (like overwriting existing keys) and close tags cleanly, while penalizing rambling dead ends—all without a Critic network or a single human step annotation.

## Minimal engineering implementation: GRPO advantages, rule verifier, and clipped objective

The Python 3.12+ module below implements a self-contained, testable **RLVR verifier and GRPO objective** so you can inspect the exact math in executable code:

```python
from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Callable


FORMAT_PATTERN = re.compile(r"^<think>.+?</think>\s*<answer>(.+?)</answer>$", re.DOTALL)


@dataclass(frozen=True)
class RolloutSample:
    output_text: str
    old_logprob_sum: float   # Sum of token log-probs under sampling policy
    cur_logprob_sum: float   # Sum of token log-probs under current policy
    ref_logprob_sum: float   # Sum of token log-probs under frozen reference model


def verifiable_reward(
    output_text: str,
    checker: Callable[[str], bool],
    format_weight: float = 0.1,
) -> float:
    """Deterministic RLVR reward: tag-format compliance + external exact verifier."""
    match = FORMAT_PATTERN.match(output_text.strip())
    if not match:
        return 0.0
    extracted_answer = match.group(1).strip()
    accuracy_score = 1.0 if checker(extracted_answer) else 0.0
    return accuracy_score + format_weight


def group_relative_advantages(rewards: list[float], eps: float = 1e-8) -> list[float]:
    """Compute GRPO group-normalized advantages; zero out uniform-reward groups."""
    if not rewards:
        return []
    mean_r = sum(rewards) / len(rewards)
    var_r = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)
    std_r = math.sqrt(var_r)
    if std_r < eps:
        return [0.0 for _ in rewards]
    return [(r - mean_r) / (std_r + eps) for r in rewards]


def grpo_objective(
    samples: list[RolloutSample],
    rewards: list[float],
    clip_eps: float = 0.2,
    kl_beta: float = 0.04,
) -> float:
    """Compute GRPO objective for one prompt group (maximize this; minimize its negative)."""
    advantages = group_relative_advantages(rewards)
    terms: list[float] = []

    for s, adv in zip(samples, advantages, strict=True):
        ratio = math.exp(s.cur_logprob_sum - s.old_logprob_sum)
        clipped_ratio = max(1.0 - clip_eps, min(1.0 + clip_eps, ratio))
        surrogate = min(ratio * adv, clipped_ratio * adv)

        # Schulman unbiased KL estimator: exp(log_ref - log_cur) - (log_ref - log_cur) - 1
        log_diff = s.ref_logprob_sum - s.cur_logprob_sum
        kl_approx = math.exp(log_diff) - log_diff - 1.0
        terms.append(surrogate - kl_beta * kl_approx)

    return sum(terms) / len(terms)
```

Verify zero-variance suppression, format penalties, and ratio clipping locally:

```bash
# macOS / Linux (Bash)
python3 -m pytest tests/test_grpo_core.py -v
```

```powershell
# Windows (PowerShell)
py -m pytest tests/test_grpo_core.py -v
```

## How to read the paper's evidence

`arXiv:2501.12948` reports three landmark empirical findings worth examining carefully:

1. **DeepSeek-R1-Zero's pure-RL trajectory:**
   - On **AIME 2024**, single-sample `pass@1` climbed from **15.6%** at initialization to **71.0%** through pure RL, reaching **86.7%** with 64-sample majority voting (`cons@64`)—on par with `OpenAI-o1-0912`.
2. **Full DeepSeek-R1 performance:**
   - After the four-stage pipeline, DeepSeek-R1 reached **79.8%** `pass@1` on **AIME 2024**, **97.3%** on **MATH-500**, and a **2,029 Elo** rating on **Codeforces** (96.3rd human percentile), while matching frontier closed models on general benchmarks (MMLU, GPQA Diamond) and software engineering (SWE-bench Verified).
3. **Distillation vs. direct small-model RL:**
   - Comparing direct large-scale RL on `Qwen2.5-32B-Base` (`DeepSeek-R1-Zero-Qwen-32B`) against plain SFT distillation from R1's traces (`DeepSeek-R1-Distill-Qwen-32B`), **the distilled 32B reached 72.6% on AIME 2024 versus 47.0% for direct pure RL on the same 32B base**—showing that discovering deep reasoning patterns requires frontier base capacity, yet compact dense models can absorb those discovered patterns very effectively via distillation.

> [!warning] Evidence boundaries
> - **Verifier scope matters:** Pure RLVR dominates precisely where deterministic, fast, unambiguous ground-truth checks exist (math, code tests, formal logic). Open-ended product writing, nuanced UX judgment, and ambiguous multi-stakeholder advice still cannot be scored purely by regexes or unit tests.
> - **Base-model floor:** The 32B distillation comparison is a sharp caution against assuming a tiny 7B base model trained with GRPO from scratch will spontaneously exhibit frontier-grade "aha moments."
> - **Test-time latency and cost:** Generating thousands of hidden thinking tokens dramatically increases end-to-end latency and output token spend. Routing every routine agent step to a heavy reasoning model is usually an expensive anti-pattern.

## Engineering trade-offs and common failure modes: how reasoning models reshape agent design

DeepSeek-R1 and peer reasoning models (o1/o3, Claude Extended Thinking, Gemini Thinking) shift core agent engineering habits well beyond swapping a model string:

| Engineering Axis | Pre-Reasoning Model Habit | Reasoning Model + RLVR Practice | Common Pitfall |
| --- | --- | --- | --- |
| **Prompting strategy** | Verbose few-shot CoT scripts dictating exact step order ("Step 1 list facts, Step 2...") | Crisp **goals, hard invariants, counterexamples, and output schemas**—let internal `<think>` plan freely | Rigid manual CoT scripts constrain backtracking and often lower reasoning accuracy |
| **Workflow vs. Agent split** | Split complex tasks into six brittle chained prompt nodes | Collapse redundant prompt plumbing into fewer strong planning/verification nodes paired with deterministic tools | Using heavy reasoning models on trivial intent classification or JSON extraction, inflating latency 5–10x |
| **Latency & token governance** | Cap only `max_tokens` | Explicitly govern **thinking budgets / reasoning effort** tiers and route by task complexity | Overthinking loops where the model burns 4,000 thinking tokens second-guessing a trivial query |
| **Single-turn RLVR -> Agentic RL** | SFT or DPO over static single-turn chat logs | Sample multi-turn trajectories inside real sandboxes/tool harnesses and optimize with GRPO against deterministic end-state checks | Unhardened verifiers where agents tamper with test files to score `1.0` reward |

## Historical contribution, modern engineering mapping, and neighboring readings

**DeepSeek-R1's lasting contribution** is making test-time compute scaling and RLVR fully open, reproducible, and transparent—complete with critic-free GRPO mechanics, candid postmortems on why PRM/MCTS stalled, and the "frontier RL exploration + compact distillation deployment" playbook. It directly catalyzed the 2025–2026 **Agentic RL** movement, extending verifiable outcome rewards from single-turn math/code checks into multi-turn coding terminals, web browsers, and database sandboxes.

In our v3 curriculum, DeepSeek-R1 maps directly into:
- [[fine-tuning-and-agentic-rl/00-index|Model Fine-Tuning and Agentic RL (SFT / DPO / GRPO)]]: hands-on SFT, DPO, GRPO, multi-turn RLVR environment design, and reward-hacking defenses.
- [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]]: reasoning vs. non-reasoning cost/latency curves, thinking-budget tuning, and tiered routing.
- [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]: seeing why deterministic verifiers double as both offline release gates and RLVR reward functions.

**Relationship to neighboring readings:** [[01-react-reasoning-and-acting-loop|ReAct]] and [[04-reflexion-learning-from-verbal-feedback|Reflexion]] scaffold reasoning and self-critique externally via prompting and cross-trial text memory, whereas DeepSeek-R1 bakes deep multi-step verification and backtracking directly into model weights. Meanwhile, deterministic state verifiers pioneered by [[08-swe-bench-real-issues-patches-and-tests|SWE-bench]] and [[16-tau-bench-tool-agent-user-policy-and-pass-k-evaluation|τ-bench]] supply the exact verifiable environments powering next-generation multi-turn Agentic RL.

## Check that you can apply the mechanism

### 1. What major resource cost does GRPO remove compared with classic PPO, and what happens to GRPO advantages when a prompt is either too easy (all 8 rollouts pass) or too hard (all 8 fail)?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Cost removed:** GRPO eliminates the separate trainable **Critic / Value Network** (which otherwise matches the policy model's full parameter footprint in memory and is unstable under sparse terminal rewards), substituting the empirical mean and standard deviation across $G$ sampled rollouts for the same prompt.
2. **All-pass or all-fail groups:** When every rollout in the group earns the identical reward, group standard deviation is `0`, so every relative advantage $A_i = 0$ and the prompt contributes zero policy gradient. While this naturally focuses updates on borderline prompts where the model sometimes succeeds and sometimes fails, training pipelines must still monitor and filter zero-variance batches (or apply curriculum scheduling) so rollout compute is not wasted on saturated prompts.

</details>

### 2. If pure RL alone lifted DeepSeek-R1-Zero from 15.6% to 71.0% on AIME 2024, why did the team add cold-start SFT and a four-stage training pipeline for DeepSeek-R1?

<details>
<summary>Show Reference Answer & Explanation</summary>

Because **high benchmark math accuracy alone does not yield a usable general assistant:**
- Pure RL in R1-Zero produced choppy formatting, poor human readability, and frequent **language mixing** mid-thought, while lagging on general writing, instruction following, and safety.
- Cold-start SFT anchors readable reasoning formatting and stabilizes early RL; Stage 2 adds a language-consistency reward; Stage 3 blends 600k verified reasoning samples with 200k general-domain SFT samples to restore broad versatility; and Stage 4 applies all-scenario RL for final helpfulness and safety alignment.

</details>

### 3. What practical post-training lesson should an engineering team draw from the paper's "32B distillation (72.6% AIME) vs. direct 32B pure RL (47.0% AIME)" comparison?

<details>
<summary>Show Reference Answer & Explanation</summary>

Do **not** assume that running pure RLVR from scratch on a small or mid-sized base model will match or beat distillation from a frontier reasoning teacher. Discovering novel multi-step reasoning habits demands massive base-model capacity.

For most applied teams building compact domain models, the highest-leverage playbook is **distill first, refine with targeted RL second**: generate trajectories from a frontier teacher, filter strictly with deterministic verifiers (rejection sampling), run SFT distillation onto your compact target model, and only then layer focused domain GRPO on top if verifiable tool-use gaps remain.

</details>

### 4. Why do verbose few-shot chain-of-thought prompts often degrade reasoning-model performance in production agents, and what architectural guardrail must replace naive model swaps?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Why rigid CoT templates backfire:** Reasoning models already learned flexible hypothesis testing and self-correction in weights via RLVR. Micromanaging every intermediate thought step via rigid few-shot prose narrows exploration and can trap the model in template-specific habits. State **clear goals, invariants, edge cases, and output contracts** instead.
2. **Required guardrail:** Deploy **complexity-aware routing plus explicit thinking-budget caps**—keep fast, inexpensive non-reasoning models on routing, extraction, and boilerplate steps, reserve reasoning models for high-leverage planning/debugging/verification nodes, and bound thinking tokens per step to prevent overthinking from blowing latency SLAs and budgets.

</details>

## Verified references

1. DeepSeek-AI. *DeepSeek-R1: Incentivizing Reasoning Capability in LLMs via Reinforcement Learning*. arXiv:2501.12948, January 22, 2025. https://arxiv.org/abs/2501.12948
2. Zhihong Shao, Peiyi Wang, Qihao Zhu, Runxin Xu, Junxiao Song, et al. *DeepSeekMath: Pushing the Limits of Mathematical Reasoning in Open Language Models* (GRPO formulation). arXiv:2402.03300, February 5, 2024. https://arxiv.org/abs/2402.03300

Previous: [[14-graphrag-global-structured-knowledge-graph-retrieval|GraphRAG]] · Next: [[16-tau-bench-tool-agent-user-policy-and-pass-k-evaluation|τ-bench]] · Back to the [[index|landmark reading index]]
