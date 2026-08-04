---
title: "State and long-running work"
tags:
  - nanobot
  - Session
  - Memory
  - Cron
  - Subagent
lang: en
translation_key: "examples/nanobot/04-状态与长期运行/00-状态与长期运行.md"
translation_source_hash: b9b82d55710c7285df3b9a23d85b0aeec3292d91b829d9ba8439773dadf8a8f7
translation_route: zh-CN/examples/nanobot/04-状态与长期运行/00-状态与长期运行
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/00-状态与长期运行
---

# State and long-running work

This stage explains how nanobot retains information across Turns and how long tasks, scheduled work, and background Subagents re-enter the core Agent flow.

## Corresponding source

| Subject | Source |
|---|---|
| Session and replay | `nanobot/session/manager.py`, `nanobot/session/keys.py` |
| Compaction, Memory, and Dream | `nanobot/agent/memory.py`, `nanobot/agent/autocompact.py`, `nanobot/templates/agent/dream.md` |
| Goals and Continuations | `nanobot/session/goal_state.py`, `nanobot/session/turn_continuation.py` |
| Cron and Heartbeat | `nanobot/cron/`, `nanobot/agent/cron_turns.py` |
| Subagents | `nanobot/agent/subagent.py`, `nanobot/agent/tools/spawn.py` |

## Learning objectives

After this stage, you should be able to distinguish:

- Session messages;
- Session metadata;
- ContextBuilder's context for the current Turn;
- `memory/history.jsonl`;
- `memory/MEMORY.md`;
- AutoCompact;
- token consolidation;
- Dream;
- Goal;
- Continuation;
- Cron;
- Subagent.

## Reading order

1. [[examples/nanobot/04-state-and-long-running-work/01-session-files-and-replay-boundaries|Session files and replay boundaries]]
2. [[examples/nanobot/04-state-and-long-running-work/02-compaction-memory-and-dream|Compaction, Memory, and Dream]]
3. [[examples/nanobot/04-state-and-long-running-work/03-goals-and-continuations|Goals and Continuations]]
4. [[examples/nanobot/04-state-and-long-running-work/04-cron-and-heartbeat|Cron and Heartbeat]]
5. [[examples/nanobot/04-state-and-long-running-work/05-subagent-lifecycle|Subagent lifecycle]]

## Overall relationships

```mermaid
flowchart TD
    T["One Turn"] --> S["Session JSONL"]
    S --> H["Session history for the next Turn"]
    S --> C["Consolidator"]
    C --> J["memory/history.jsonl"]
    J --> D["Dream"]
    D --> M["SOUL.md / USER.md / MEMORY.md"]
    M --> CTX["ContextBuilder"]
    H --> CTX

    G["Goal state<br/>Session metadata"] --> CTX
    G --> CONT["Internal Continuation"]
    CONT --> T

    CR["Cron / Heartbeat"] --> IN["InboundMessage"]
    IN --> T

    SA["Subagent"] --> R["Independent AgentRunner"]
    R --> ANN["Result InboundMessage"]
    ANN --> T
```

## Most important boundary

> [!important] “Long-running work” is not one large subsystem
> Goal, Cron, and Subagent use different mechanisms. Goal is Session metadata; Continuation is an internal inbound message; Cron is persistent scheduling; Subagent is a background AgentRunner. Do not describe them collectively as a “multi-agent scheduler.”

## Next step

Read [[examples/nanobot/04-state-and-long-running-work/01-session-files-and-replay-boundaries|Session files and replay boundaries]].
