---
title: "Building Effective Agents: from composable workflows to autonomous agents"
aliases:
  - Building Effective Agents guide
tags:
  - ai-agent
  - landmark-readings
  - agent-design
content_origin: original
content_status: validated
source_type: official-article
source_title: Building effective agents
source_url: https://www.anthropic.com/engineering/building-effective-agents
source_version: web article
source_date: 2024-12-19
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/10-Building-Effective-Agents-从工作流到Agent.md"
translation_source_hash: 88caa81e12a36c199dd56e98490166361623f9fa1c89fe32f74a363cbe0a315e
translation_route: zh-CN/landmarks/10-Building-Effective-Agents-从工作流到Agent
translation_default_route: zh-CN/landmarks/10-Building-Effective-Agents-从工作流到Agent
---

# Building Effective Agents: from composable workflows to autonomous agents

> [!info] Original source
> Anthropic, 2024-12-19: [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents).
>
> This is an original learning guide, not a reproduction. Copyright and the complete article remain with the original source.

## The idea in one sentence

This article moves agent engineering away from “which framework should I choose?” and back to task structure: start with an augmented LLM and fixed workflows, then add an autonomous agent only when the task truly requires the model to choose its own steps.

## Distinguish workflows from agents

- A **workflow** runs models and tools along predefined code paths; developers largely determine the steps and control flow.
- An **agent** dynamically chooses its process and tool use from the current state until it succeeds, pauses, or reaches a stop condition.

Both are agentic systems, but they differ in predictability, cost, latency, and failure modes. A fixed task does not improve merely because it is renamed an agent.

```mermaid
flowchart LR
    L["Augmented LLM: retrieval + tools + memory"] --> P["Prompt Chaining"]
    L --> R["Routing"]
    L --> X["Parallelization"]
    L --> O["Orchestrator–Workers"]
    L --> E["Evaluator–Optimizer"]
    L --> A["Autonomous Agent"]
```

## Choosing among six structures

| Structure | When it fits | Main cost |
| --- | --- | --- |
| Prompt Chaining | A task decomposes reliably into fixed steps | More latency; upstream errors propagate |
| Routing | Inputs fall into clear categories | Misrouting sends work into the wrong flow |
| Parallelization | Subtasks are independent or need multiple votes | More cost and a need for reliable aggregation |
| Orchestrator–Workers | The number and shape of subtasks are not known in advance | Delegation, duplication, and merging are harder to diagnose |
| Evaluator–Optimizer | Criteria are clear and iteration can genuinely improve output | The evaluator may be biased or loop |
| Agent | The path is open-ended and feedback must guide model choices | The greatest latency, cost, and error accumulation |

The foundation is an augmented LLM with retrieval, tools, and memory exposed through clear, usable interfaces. More complex patterns compose that foundation.

## The most important decision rule

First ask whether one model call with retrieval is enough. If not, consider a fixed workflow. Give the model more control only when a fixed path cannot cover real task variation. Autonomy trades cost and predictability for flexibility; it is not a maturity level.

> [!warning] Simple does not mean unverified
> Even one model call needs input, output, and permission checks. An autonomous agent additionally needs environmental truth, maximum steps, checkpoints, human intervention, and an explicit termination condition.

## Engineering principles that still hold

- Understand the model API, tools, and control flow directly instead of letting a framework hide critical behavior.
- Choose the smallest sufficient structure and require real failure evidence before escalating complexity.
- Give every agent step verifiable feedback from the environment.
- Include cost, latency, diagnosability, and recovery difficulty in complexity decisions.

## Connections to other landmarks

[[01-react-reasoning-and-acting-loop|ReAct]] provides a general action loop, while [[06-autogen-multi-agent-conversation-programming|AutoGen]] demonstrates conversation orchestration. This article supplies an engineering map for deciding when to use those structures. [[11-effective-context-engineering-managing-limited-attention|Context Engineering]] and [[12-harness-engineering-designing-the-agent-environment|Harness Engineering]] explain how a complex agent remains effective over time.

## Check your understanding

- [ ] Express one requirement as a single call, a workflow, and an agent.
- [ ] Name the observable evidence that justifies the more complex version.
- [ ] Define maximum steps, an external success condition, and a human checkpoint for an autonomous loop.

Previous: [[09-swe-agent-agent-computer-interfaces|SWE-agent]] · Next: [[11-effective-context-engineering-managing-limited-attention|Effective Context Engineering]] · Back to the [[index|landmark reading index]]
