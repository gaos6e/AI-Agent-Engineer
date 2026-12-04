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
translation_route: zh-CN/examples/nanobot/04-状态与长期运行/00-状态与长期运行
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/00-状态与长期运行
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 676a730cb3ef37add7b16d8208274e29a0c50eb5bc690a26419c6ad9b66350ae
---

# State reference: Sessions before long-running work

The core path requires [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/01-session-files-and-replay-boundaries|Sessions and replay]] and the session experiment. Select the remaining material by question; it is not a prerequisite for your first tool call.

| Question | Continue with |
| --- | --- |
| Why is history omitted, and how is long-term memory updated? | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/02-compaction-memory-and-dream\|Compaction, Memory, and Dream]] |
| Why can `/goal` keep working, and when does it stop? | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/03-goals-and-continuations\|Goals and continuations]] |
| When does scheduled work run and where is it delivered? | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/04-cron-and-heartbeat\|Cron and heartbeat]] |
| Does delegated work share the main conversation, and how do results return? | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/05-subagent-lifecycle\|Subagent lifecycle]] |
| How do local events and restart recovery enter execution? | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/06-local-triggers-and-restart-recovery\|Local triggers and recovery]] |

Separate in-memory Tasks, persisted Sessions, current model-request context, and workspace Memory. Data in one layer is not evidence of success in another.
