---
title: "Trace a Tool Call and Session"
tags:
  - nanobot
  - source-practice
  - ToolCall
  - Session
lang: en
translation_key: "examples/nanobot/08-源码实践/02-跟踪ToolCall与Session.md"
translation_route: zh-CN/examples/nanobot/08-源码实践/02-跟踪ToolCall与Session
translation_default_route: zh-CN/examples/nanobot/08-源码实践/02-跟踪ToolCall与Session
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 6a0c15597a8a26fa12dbb6c29b57964267c9c41ce7453772c3f855b61318ab51
---

# Lab 2: how tool results change the next request

Predict request counts for tool and invalid, and whether rejected arguments reach execute.

```powershell
python (Join-Path $nbExamples "offline_lab.py") --scenario tool
python (Join-Path $nbExamples "offline_lab.py") --scenario invalid
python (Join-Path $nbExamples "offline_lab.py") --scenario session
```

tool's second request contains assistant.tool_calls and role=tool, linked by call-1. The result is characters=3 and tool_executions=1. invalid also makes a second request, but returns a tool error with tool_executions=0. Explain why this is model feedback rather than a model HTTP retry. Locate rejection in Registry.prepare_call and result injection in execution.py.

In a script copy, rename the ToolCallRequest to CountText. It must not execute count_text; Registry may suggest a name without executing it automatically. Remove the second scripted response: the unexpected request should surface, establishing that a tool result is not itself the final answer.

session reports four persisted roles, user/assistant/user/assistant, and the first user in the second request. Break at SessionManager.save and JsonlSessionStore.save to compare metadata/message/provider_state records. Temporary files disappear after exit, so inspect them while paused. Each JSONL record is not necessarily a model message.

**Acceptance:** annotated request differences and id, execution counts for valid/invalid cases, successful reload under the same key, and an explanation of why another key has different history. The scripted answer does not reason from history; requests and reloaded Session establish the behavior, rather than the answer 37.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/registry.py::ToolRegistry.prepare_call](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L110)
- [nanobot/agent/tools/execution.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/execution.py)
- [nanobot/session/manager.py::JsonlSessionStore.save](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L1211)
