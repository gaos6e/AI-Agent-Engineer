---
title: "ReAct: connecting reasoning and action through environmental feedback"
aliases:
  - ReAct learning guide
tags:
  - ai-agent
  - landmark-readings
  - agent-loop
content_origin: original
content_status: validated
source_type: paper
source_title: "ReAct: Synergizing Reasoning and Acting in Language Models"
source_url: https://arxiv.org/abs/2210.03629
source_version: arXiv v3
source_date: 2022-10-06
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/01-ReAct-推理与行动闭环.md"
translation_source_hash: 70d371a54cc6a3b74fb415311cc91883f76cb429bb03dd4fc46e27b0980a33f0
translation_route: zh-CN/landmarks/01-ReAct-推理与行动闭环
translation_default_route: zh-CN/landmarks/01-ReAct-推理与行动闭环
---

# ReAct: connecting reasoning and action through environmental feedback

> [!info] Original source
> Shunyu Yao et al., submitted in 2022 with the ICLR version published in 2023: [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629). This guide uses arXiv v3.
>
> This is an original learning guide, not a reproduction. Copyright and the complete paper remain with the original source.

## The idea in one sentence

ReAct is not simply about making a model think for more steps. It asks the model to alternate between **language steps used inside the trajectory** and **actions that change or query an external environment**, then feeds the resulting observation into the next decision.

```mermaid
flowchart LR
    Q["Task"] --> T["Thought: organize the goal and current evidence"]
    T --> A["Action: search, call a tool, or operate on the environment"]
    A --> O["Observation: the environment returns facts or state"]
    O --> T
    T --> F["Finish: answer or terminate"]
```

## The problem it addressed

Two common approaches of the time had complementary gaps. Chain-of-thought-only systems relied on knowledge already inside the model, so an early factual error could propagate. Action-only systems had little explicit space for task decomposition, progress tracking, and exception handling. ReAct joined the two into one trajectory, allowing both reasoning in support of action and action in support of reasoning.

The paper treats language as part of an expanded action space. A Thought does not change the environment, but it updates the context used by later decisions. An Action triggers a Wikipedia API, text game, or web environment and produces an Observation. This structure became an intuitive ancestor of many tool-using agent loops.

## How to read the evidence

The authors compare reasoning-only, acting-only, and ReAct-style settings on HotpotQA, FEVER, ALFWorld, and WebShop. They report clear success-rate gains over contemporary imitation-learning or reinforcement-learning baselines on the two interactive tasks. On knowledge tasks, external retrieval can reduce factual hallucination from internal reasoning, while a ReAct-and-CoT combination sometimes performs better than ReAct alone.

> [!warning] Result boundary
> Those numbers belong to specific models, prompts, tools, and benchmarks from around 2022. They support interleaving reasoning and action in those settings. They do not establish that modern systems should expose full thought text or that a written trajectory is the model's true internal reasoning.

## Engineering principles that still hold

- Return **real environmental feedback** to the decision loop after each action.
- Keep model judgments, tool-returned facts, and final conclusions distinguishable.
- Reasoning need not be long at every step; sparse plan updates can work better in action-heavy tasks.
- Make failures diagnosable: wrong tool, wrong arguments, insufficient observation, or wrong stopping condition.

## Common misunderstandings

1. **ReAct is one fixed prompt template.** The durable contribution is the closed loop, not the literal strings `Thought`, `Action`, and `Observation`.
2. **A Thought automatically improves reliability.** Untrusted observations, unchecked tool results, and bad termination logic still break the system.
3. **ReAct already includes long-term learning.** It primarily addresses one task trajectory. For cross-trial memory and skill accumulation, continue to [[04-reflexion-learning-from-verbal-feedback|Reflexion]] and [[05-voyager-automatic-curriculum-and-skill-library|Voyager]].

## Check your understanding

- [ ] Draw the data flow among Task, Thought, Action, Observation, and Finish.
- [ ] Explain why environmental evidence must remain separate from model judgment.
- [ ] Define a maximum step count, success condition, and failure condition for one of your agents.

Next: [[02-toolformer-learning-when-to-call-tools|Toolformer: learning when to call tools]] · Back to the [[index|landmark reading index]]
