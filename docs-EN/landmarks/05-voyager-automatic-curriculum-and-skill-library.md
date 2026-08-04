---
title: "Voyager: automatic curriculum, skill library, and verifiable open-ended learning"
aliases:
  - Voyager learning guide
tags:
  - ai-agent
  - landmark-readings
  - embodied-agent
content_origin: original
content_status: validated
source_type: paper
source_title: "Voyager: An Open-Ended Embodied Agent with Large Language Models"
source_url: https://arxiv.org/abs/2305.16291
source_version: arXiv v2
source_date: 2023-05-25
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/05-Voyager-自动课程与技能库.md"
translation_source_hash: bc87ef95efcce98603a350378ccc7dcc8d6e51ecb16cba6da050484661989d99
translation_route: zh-CN/landmarks/05-Voyager-自动课程与技能库
translation_default_route: zh-CN/landmarks/05-Voyager-自动课程与技能库
---

# Voyager: automatic curriculum, skill library, and verifiable open-ended learning

> [!info] Original source
> Guanzhi Wang et al., 2023: [Voyager: An Open-Ended Embodied Agent with Large Language Models](https://arxiv.org/abs/2305.16291). This guide uses arXiv v2.
>
> This is an original learning guide, not a reproduction. Copyright and the complete paper remain with the original source.

## The idea in one sentence

Voyager does more than loop on one assigned task. In Minecraft, it continually selects goals just beyond its current ability, executes and repairs generated code, and accumulates verified programs in a searchable and composable skill library.

```mermaid
flowchart TD
    S["Current world state and task history"] --> C["Automatic Curriculum: choose the next suitable goal"]
    C --> G["Generate executable code"]
    L["Skill Library: retrieve relevant skills"] --> G
    G --> X["Execute code"]
    X --> F["Environment feedback + execution errors + self-verification"]
    F -->|"Incomplete"| G
    F -->|"Complete"| L
    L --> C
```

## The three core components

1. **Automatic curriculum**: proposes a challenging but achievable task from inventory, equipment, nearby entities, terrain, time, and previous successes or failures.
2. **Skill library**: stores successful programs as code and indexes them using embeddings of skill descriptions. A new task retrieves relevant skills as context.
3. **Iterative prompting and verification**: returns environment progress, interpreter errors, and a task-completion judgment to the model until the task is verified or an attempt limit is reached.

The authors choose code rather than primitive actions as the action space because programs naturally express temporally extended and composable behavior. Complex skills can call simpler skills, turning experience into a reusable execution asset.

## How to read the evidence

The paper compares Voyager with adapted ReAct, Reflexion, and AutoGPT baselines in the MineDojo/Minecraft environment. It reports more unique discoveries, greater travel, and faster technology-tree progress. Ablations show that the automatic curriculum, skill library, and self-verification all matter, with removing self-verification producing an especially large drop in discovered items.

These results support the three-part system in that open-world setting. They do not evaluate pixel perception or low-level motor control because the system operates through high-level APIs such as Mineflayer. The paper explicitly focuses on long-term skill learning rather than 3D perception.

> [!warning] A verifier can still be wrong
> Voyager uses another model in task-completion judgment. Production systems should prefer executable assertions, tests, state queries, or human gates. Model review is useful where acceptance cannot be fully programmed, but it should not be the only truth source.

## Engineering principles that still hold

- Long work needs a generator for the next appropriately difficult milestone, not repeated attempts at an oversized final goal.
- Only accepted behavior belongs in a skill library.
- A skill needs a description, applicability conditions, dependencies, and failure semantics, not just a code snippet.
- Environment errors must return to the generation loop instead of being swallowed.

## Common misunderstandings

- **The vector database is the skill library.** Vector search only finds candidates. The real asset is verified, executable, composable behavior.
- **Open-ended exploration is the same as autonomous research.** Minecraft has clear state and action boundaries. Real work adds authorization, cost, changing external state, and irreversible operations.
- **One success makes a stable skill.** Production usually requires multi-scenario regression, version constraints, and invalidation checks.

## Check your understanding

- [ ] List state, success history, and failure history as three classes of curriculum input.
- [ ] Explain when to retry the current objective and when to select a new one.
- [ ] Define the minimum acceptance contract before one skill enters the library.

Previous: [[04-reflexion-learning-from-verbal-feedback|Reflexion]] · Next: [[06-autogen-multi-agent-conversation-programming|AutoGen]] · Back to the [[index|landmark reading index]]
