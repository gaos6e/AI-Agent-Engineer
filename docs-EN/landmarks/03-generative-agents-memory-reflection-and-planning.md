---
title: "Generative Agents: memory, reflection, and planning for long-term coherence"
aliases:
  - Generative Agents learning guide
tags:
  - ai-agent
  - landmark-readings
  - memory
content_origin: original
content_status: validated
source_type: paper
source_title: "Generative Agents: Interactive Simulacra of Human Behavior"
source_url: https://arxiv.org/abs/2304.03442
source_version: arXiv v2
source_date: 2023-04-07
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/03-Generative-Agents-记忆反思与规划.md"
translation_source_hash: 5c3f2276dc02b0b0a8ba9da322eb3d6e56bb7b13cfea063aadffcb4ab819c84b
translation_route: zh-CN/landmarks/03-Generative-Agents-记忆反思与规划
translation_default_route: zh-CN/landmarks/03-Generative-Agents-记忆反思与规划
---

# Generative Agents: memory, reflection, and planning for long-term coherence

> [!info] Original source
> Joon Sung Park et al., UIST 2023: [Generative Agents: Interactive Simulacra of Human Behavior](https://arxiv.org/abs/2304.03442). This guide uses arXiv v2.
>
> This is an original learning guide, not a reproduction. Copyright and the complete paper remain with the original source.

## The idea in one sentence

The paper extends a one-off conversation into a persistent life trajectory. Agents continuously record experience, retrieve memories by **relevance, recency, and importance**, periodically form higher-level reflections, and use that material to create and revise plans.

```mermaid
flowchart TD
    E["Environmental events and conversations"] --> M["Memory stream: experiences in natural language"]
    M --> R["Retrieval: relevance + recency + importance"]
    M --> F["Reflection: higher-level beliefs from several experiences"]
    F --> M
    R --> P["Planning: from daily plans to current actions"]
    P --> A["Action and communication"]
    A --> E
```

## What the paper built

The authors place 25 agents in a small town inspired by life-simulation games. Each agent begins with a short character description, then writes observations, conversations, plans, and reflections into a memory stream. The system does not place all history into every prompt. It retrieves records that matter for the current decision.

Reflection synthesizes several concrete memories into higher-level conclusions, such as an opinion about another person or a recurring concern. Planning begins with a coarse daily schedule and recursively narrows it into shorter actions. Reflections and plans re-enter the memory stream and affect later behavior.

The best-known demonstration starts with one character's intention to host a party. Information spreads through conversation, several characters remember the invitation, and they gather at the appropriate time. This is a long behavioral chain produced by interacting components, not evidence of human-like inner agency.

## How to read the evidence

The authors run component ablations and use natural-language interviews to test whether characters can remember, plan, react, and remain consistent. They report that memory, reflection, and planning all contribute to rated believability. They also record recurring failures: relevant memories are not retrieved, the model embellishes memories with facts that were never stored, or the model produces overly formal speech.

> [!warning] Believable is not equivalent to human
> The paper targets believability in interactive systems. It does not establish that a simulation directly represents real societies, nor that emergent narrative is a causal social-science result. The authors also discuss risks including parasocial attachment, deepfakes, and tailored persuasion.

## Engineering principles that still hold

- Long-term memory is not “store all text.” It is a system of recording, indexing, retrieval, and revision.
- Concrete events and higher-level summaries belong in separate layers, with summaries traceable to their evidence.
- Plans need to be interruptible and revisable when new observations arrive.
- Retrieval failure and model embellishment of stored content are different failure modes.

## Relationship to later work

[[04-reflexion-learning-from-verbal-feedback|Reflexion]] uses memory to correct behavior across trials. [[05-voyager-automatic-curriculum-and-skill-library|Voyager]] preserves successful experience as executable skills. Generative Agents focuses on long-term character coherence and social interaction; the three systems do not mean the same thing by memory.

## Check your understanding

- [ ] Explain the distinct roles of relevance, recency, and importance.
- [ ] Separate raw experience, reflection, and planning into three record types.
- [ ] Define a rule that links a memory summary back to its original evidence.

Previous: [[02-toolformer-learning-when-to-call-tools|Toolformer]] · Next: [[04-reflexion-learning-from-verbal-feedback|Reflexion]] · Back to the [[index|landmark reading index]]
