---
title: "AutoGen: expressing multi-agent applications as programmable conversations"
aliases:
  - AutoGen paper guide
tags:
  - ai-agent
  - landmark-readings
  - multi-agent
content_origin: original
content_status: validated
source_type: paper
source_title: "AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation"
source_url: https://arxiv.org/abs/2308.08155
source_version: arXiv v2
source_date: 2023-08-16
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/06-AutoGen-多Agent对话编排.md"
translation_source_hash: 6e1715a14bbb4553ea2738b7d675dda25d7a2c04082df1fb4e9dbea71158dd8a
translation_route: zh-CN/landmarks/06-AutoGen-多Agent对话编排
translation_default_route: zh-CN/landmarks/06-AutoGen-多Agent对话编排
---

# AutoGen: expressing multi-agent applications as programmable conversations

> [!info] Original source
> Qingyun Wu et al., 2023: [AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation](https://arxiv.org/abs/2308.08155). This guide uses arXiv v2.
>
> This is an original learning guide, not a reproduction. Copyright and the complete paper remain with the original source.

## The idea in one sentence

AutoGen wraps models, tools, code execution, and human input as “conversable agents,” then orchestrates their collaboration through messages and reply rules.

```mermaid
flowchart LR
    U["User Proxy: human input and code execution"] <--> A["Assistant Agent: LLM and tools"]
    A <--> R["Reviewer or specialist"]
    R --> C["Conversation control: turns, auto-replies, and termination"]
    C --> U
```

## The two core concepts

A **Conversable Agent** is a message entity with a role and a set of capabilities. It can send and receive messages, then act or reply based on what it receives. Its capability may come from an LLM, tools, code execution, human input, or a combination.

**Conversation Programming** separates application development into two steps: define the participants' roles and capabilities, then define how they converse. Control can live in program logic, natural-language instructions, and model behavior, allowing two-party exchanges, group conversations, hierarchical delegation, or review loops.

## What it changed

This work made multi-agent systems more than a collection of independent model instances. It offered an application-orchestration interface. The same agent role can be reused in different conversation topologies and termination policies, while tool use, code execution, and human confirmation all enter through a shared messaging surface.

The paper demonstrates applications in mathematics, programming, question answering, operations research, and online decision-making. This evidence supports the framework's expressiveness and several application results. It should not be read as proving that multiple agents outperform one agent on every task.

## Questions that actually matter in multi-agent design

1. Does each role have distinct information, tools, or judgment criteria?
2. Does message passing reduce complexity, or merely copy context?
3. Who chooses the next speaker, decides when to stop, and resolves conflicts?
4. At which trust boundary do code execution and external actions occur?
5. How does conversation state map back to an externally accepted task state?

> [!warning] A role name is not capability isolation
> Naming three copies of the same model “planner,” “executor,” and “reviewer” does not create independent evidence or reliable checks. Real separation comes from context, tools, permissions, objectives, and evaluation criteria.

## Engineering principles that still hold

- Add another agent only when role separation provides information isolation, useful parallelism, or independent review.
- Messages need structured task state; natural language alone should not guess how much work is complete.
- Termination rules, maximum turns, and human takeover belong to the conversation protocol.
- A code-executing agent needs least privilege and an isolated environment.

## How it differs from MCP

AutoGen focuses on **participants and conversation orchestration inside an application**. [[07-mcp-an-open-protocol-for-external-systems|MCP]] focuses on **the protocol boundary between a model application and external capabilities**. One asks who collaborates with whom; the other asks how resources and tools connect through a common interface.

## Check your understanding

- [ ] Give two agents distinct roles, contexts, tools, permissions, and termination conditions.
- [ ] Identify one scenario where one agent plus two tools is enough.
- [ ] Explain what independent evidence a reviewer needs beyond another model opinion.

Previous: [[05-voyager-automatic-curriculum-and-skill-library|Voyager]] · Next: [[07-mcp-an-open-protocol-for-external-systems|MCP launch article]] · Back to the [[index|landmark reading index]]
