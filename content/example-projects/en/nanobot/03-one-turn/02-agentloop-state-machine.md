---
title: "AgentLoop: stages of one turn"
tags:
  - nanobot
  - AgentLoop
  - state-machine
lang: en
translation_key: "examples/nanobot/03-一次Turn/02-AgentLoop状态机.md"
translation_route: zh-CN/examples/nanobot/03-一次Turn/02-AgentLoop状态机
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/02-AgentLoop状态机
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: e16cec8733372b25d3c84da1c645c02dcd3817b04f24552a0d082fe750b108e3
---

# AgentLoop: seven stages of one turn

The old filename remains for stable links. **v0.3.5 no longer has the `TurnState` enum, `_TRANSITIONS` table, or `ctx.trace` state machine.** `_process_message()` now explicitly invokes `_run_turn_stage()` in sequence. The stage model is still useful, but old-interface breakpoints are wrong.

| Stage | Handler | Main change |
| --- | --- | --- |
| restore | `_restore_turn` | Obtain Session and prepare/restore input and relevant history |
| compact | `_compact_session` | Perform pre-request compaction preparation |
| command | `_dispatch_command` | Return outbound immediately if the command was handled |
| build | `_build_turn` | Select runtime, TranscriptInput, RequestContext, and tools |
| run | `_run_turn` | Invoke Runner, receive results, handle continuation when needed |
| save | `_persist_turn` | Persist conversation, statistics, and checkpoint boundaries |
| respond | `_prepare_outbound` | Record stop reason and assemble or suppress the reply |

`TurnContext` is mutable turn-local state. Initially it holds the message and key; restore establishes Session; build establishes runtime and transcript_input; run supplies final_content, all_messages, and stop_reason. It is not a disk schema. `require_session()` and `require_runtime()` enforce stage dependencies and raise when called too early.

## Why separate Loop and Runner?

Loop owns users, Sessions, projects, commands, context, persistence, and delivery. Runner owns model responses, tool execution, and the decision to request again. Loop's run stage may invoke Runner once while Runner makes several requests. CLI, SDK, and Channels reuse this split.

**Design interpretation:** explicit calls make the normal order readable without inferring it from enum names and dynamically selected handlers. This does not establish that every system should use the same design.

## Observe it yourself

Run `offline_lab.py --scenario session`. Logs should show two restore-to-respond sequences. Pause in `_run_turn_stage`, inspect name and newly populated ctx fields, and observe the command return value controlling early exit. Stage failures are logged and propagated; failures need not pass through all seven stages.

**Continue when:** you can explain why commands can skip build/run/save/respond and why Loop cannot persist every Runner message indiscriminately. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/03-contextbuilder-and-model-context|ContextBuilder]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/loop.py::TurnContext](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L133)
- [nanobot/agent/loop.py::AgentLoop._process_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1594)
- [nanobot/agent/loop.py::AgentLoop._run_turn_stage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1689)
- [tests/agent/test_loop_runner_integration.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_runner_integration.py)
