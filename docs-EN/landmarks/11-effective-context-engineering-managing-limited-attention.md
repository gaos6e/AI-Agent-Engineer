---
title: "Effective Context Engineering: managing an agent's limited attention"
aliases:
  - Effective Context Engineering guide
tags:
  - ai-agent
  - landmark-readings
  - context-engineering
content_origin: original
content_status: validated
source_type: official-article
source_title: Effective context engineering for AI agents
source_url: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
source_version: web article
source_date: 2025-09-29
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/11-Effective-Context-Engineering-管理有限注意力.md"
translation_source_hash: 62592bd40aa8056127c6c7a0bac146ab64e49ee1ce47a30247c883fb979a77a5
translation_route: zh-CN/landmarks/11-Effective-Context-Engineering-管理有限注意力
translation_default_route: zh-CN/landmarks/11-Effective-Context-Engineering-管理有限注意力
---

# Effective Context Engineering: managing an agent's limited attention

> [!info] Original source
> Anthropic's Applied AI team, 2025-09-29: [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents).
>
> This is an original learning guide, not a reproduction. Copyright and the complete article remain with the original source.

## The idea in one sentence

Context engineering is not filling a window with more material. Before every model inference, it selects the **smallest sufficient set of high-signal information** from instructions, tools, examples, history, and external data.

```mermaid
flowchart TD
    U["Universe of potentially relevant information"] --> C["Select and organize"]
    C --> W["Current context window"]
    W --> A["Model action"]
    A --> N["New observations, tool results, and notes"]
    N --> U
    W -->|"Near the limit"| P["Compaction / tool-result clearing"]
    P --> W
```

## Why prompt engineering is not enough

Prompt engineering mainly concerns the wording of instructions. A long-running agent's context also includes tool definitions, MCP capabilities, retrieval results, message history, execution logs, plans, and memory. Every round grows the candidate information, so the engineering problem becomes continuous selection rather than a one-time prompt.

The article treats context as a finite attention budget. A larger window does not mean every token is used with equal accuracy; redundancy, conflict, and low-signal results can distract the model. “Smallest” therefore does not mean shortest at any cost. It means preserving the constraints and evidence required for the task without unrelated burden.

## Four practical strategies

1. **Write clear core context**: keep system instructions at a useful abstraction level, define tool boundaries, and choose representative examples instead of enumerating every edge case.
2. **Retrieve just in time**: first expose lightweight indexes such as file paths, queries, or links; expand the source only when the agent needs it.
3. **Compress long-running work**: use compaction to retain goals, decisions, unresolved questions, and recent work while removing stale raw tool output.
4. **Externalize and isolate**: write progress into structured notes and explore specialized subtasks in separate contexts that return compressed results.

## Choosing a strategy

| Problem | Prefer |
| --- | --- |
| The conversation must continue but the window is nearly full | Compaction |
| Work has clear milestones and must continue across sessions | Structured notes |
| Independent exploration paths produce long output | Isolate contexts, then summarize |
| Data is huge but only local evidence is needed | Just-in-time retrieval |

> [!warning] Compression loses information
> Protect recall first, then remove redundancy gradually. A summary should preserve verified facts, important decisions, unresolved risks, and evidence locations. Do not promote a model inference into a fact during compression.

## Engineering principles that still hold

- Keep raw evidence in external storage and put only the current view and pointers into context.
- Make tool results pageable, filterable, summarizable, and expandable on demand.
- After compaction, check continuity: are the goal, current state, next step, and blockers all still present?
- Evaluate context strategies by task success and failure types, not token count alone.

## How this differs from the memory landmark

[[03-generative-agents-memory-reflection-and-planning|Generative Agents]] studies which experiences deserve long-term storage and retrieval. This article covers everything that could enter one inference. Memory is one context source; it is not the context itself.

## Check your understanding

- [ ] Split a large instruction set into an entry map and material expanded on demand.
- [ ] Name four kinds of information compaction must preserve.
- [ ] Design a task experiment comparing “preload everything” with just-in-time retrieval.

Previous: [[10-building-effective-agents-workflows-to-agents|Building Effective Agents]] · Next: [[12-harness-engineering-designing-the-agent-environment|Harness Engineering]] · Back to the [[index|landmark reading index]]
