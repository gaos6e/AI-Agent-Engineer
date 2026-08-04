---
title: "Reflexion: learning from failure through verbal feedback"
aliases:
  - Reflexion learning guide
tags:
  - ai-agent
  - landmark-readings
  - reflection
content_origin: original
content_status: validated
source_type: paper
source_title: "Reflexion: Language Agents with Verbal Reinforcement Learning"
source_url: https://arxiv.org/abs/2303.11366
source_version: arXiv v4
source_date: 2023-03-20
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/04-Reflexion-用语言反馈从失败中学习.md"
translation_source_hash: 169a7f6b78e70b9a84688332aa6ee2ba78a4f8b90081cb639bc90ecf8cbbc181
translation_route: zh-CN/landmarks/04-Reflexion-用语言反馈从失败中学习
translation_default_route: zh-CN/landmarks/04-Reflexion-用语言反馈从失败中学习
---

# Reflexion: learning from failure through verbal feedback

> [!info] Original source
> Noah Shinn et al., 2023: [Reflexion: Language Agents with Verbal Reinforcement Learning](https://arxiv.org/abs/2303.11366). This guide uses arXiv v4.
>
> This is an original learning guide, not a reproduction. Copyright and the complete paper remain with the original source.

## The idea in one sentence

Reflexion does not update model weights. It turns the trajectory and feedback from one attempt into a specific verbal reflection, stores that reflection across trials, and lets the next attempt avoid the same failure.

```mermaid
flowchart LR
    A["Actor produces an action or answer"] --> E["Environment or Evaluator returns an outcome"]
    E --> R["Self-Reflection explains the failure and proposes a change"]
    R --> M["Episodic memory stores the reflection"]
    M --> A
```

## How the three roles cooperate

- **Actor** executes the task and can use CoT, ReAct, or another action policy.
- **Evaluator** converts the trajectory and task outcome into success or failure, a score, or verbal feedback. It may rely on an external test or another model.
- **Self-Reflection** combines the trajectory, result, and existing memory into an experience the next attempt can use.

The paper's verbal reinforcement is not a conventional reinforcement-learning weight update. The change occurs in the context shown to the agent on the next trial, making it closer to policy revision through episodic memory.

## Why it matters

Early agents often looped inside one task without learning from a prior failed attempt. Reflexion provides a lightweight cross-trial interface: do not merely rerun the task or replay the whole log. Distill a short, targeted lesson that changes the next attempt.

The paper evaluates sequential decision-making, programming, and language-reasoning tasks and compares feedback sources, reflection methods, and actor types. Its HumanEval result showed a large gain in the historical setting. Treat that as evidence for the method under the reported model and evaluation setup, not as a current leaderboard claim.

## The premise that is easiest to miss

Reflection is only as useful as its feedback. A unit-test failure, environmental reward, or human decision is usually closer to ground truth than a model evaluating itself by intuition. A mistaken Evaluator can place a false diagnosis in persistent context and make the next attempt confidently worse.

> [!warning] A reflection is not a fact
> Separate each reflection into verified environmental facts, an inferred cause of failure, and a suggested action for the next trial. This prevents the agent's explanation from being promoted into evidence.

## Engineering principles that still hold

- After failure, store a **compressed and actionable lesson**, not an indiscriminate trajectory replay.
- A reflection should point to a tool choice, check, or action that can change on the next trial.
- Memory needs capacity, deduplication, and expiry policies, or old advice will conflict.
- External acceptance determines final success; reflective prose cannot declare completion.

## How it differs from neighboring readings

Reflection in [[03-generative-agents-memory-reflection-and-planning|Generative Agents]] forms long-term beliefs about a character and its world. Reflexion more directly supports the next task attempt. [[05-voyager-automatic-curriculum-and-skill-library|Voyager]] goes further by preserving verified behavior as executable code skills.

## Check your understanding

- [ ] Give Actor, Evaluator, and Self-Reflection distinct inputs and outputs.
- [ ] Provide one example of test evidence and one inferred cause of failure.
- [ ] Define a maximum size and eviction policy for reflective memory.

Previous: [[03-generative-agents-memory-reflection-and-planning|Generative Agents]] · Next: [[05-voyager-automatic-curriculum-and-skill-library|Voyager]] · Back to the [[index|landmark reading index]]
