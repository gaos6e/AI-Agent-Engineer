---
title: "Prerequisite map"
aliases:
  - nanobot prerequisites
tags:
  - nanobot
  - agent-development
  - prerequisites
lang: en
translation_key: "examples/nanobot/01-前置知识/00-前置知识地图.md"
translation_route: zh-CN/examples/nanobot/01-前置知识/00-前置知识地图
translation_default_route: zh-CN/examples/nanobot/01-前置知识/00-前置知识地图

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: d217401f824377a9670e9e3b767c02545f4aa28abf264871c45db9f86859d86f
---

# Prerequisites: learn what the next step needs

This is not a second Python course. You need functions, lists and dictionaries, classes, exceptions, and imports. With unfamiliar type hints, first identify inputs, outputs, and whether the result must be awaited; exhaustive typing knowledge can wait.

| Learn now | Look up later | When it matters |
| --- | --- | --- |
| coroutine, Task, await, finally | Semaphore, ContextVar, async generators | Concurrency, Tool context, and SDK streaming |
| user / assistant / tool messages and call IDs | thinking, provider state, native compaction | Provider and context reference |
| Find callers, set breakpoints, read assertions | React, TypeScript, wheel builds | WebUI or packaging extensions |

Read [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/01-python-and-asyncio-minimum|minimum async knowledge]], [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/02-llm-messages-streaming-and-tool-calling|message contracts]], and [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/03-source-reading-and-debugging-minimum|source reading and debugging]] in order. You can start experimenting once you can explain who creates a task, where it waits, and who stores its result.

**Continue when:** the cancellation example's cleanup assertion passes; you can explain why a returned tool call has not yet read a file; and you can find the call chain from `AgentLoop.process_direct()`. You can continue before learning Semaphore.
