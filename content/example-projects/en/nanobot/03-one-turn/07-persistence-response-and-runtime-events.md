---
title: "Persistence, response, and Runtime Events"
tags:
  - nanobot
  - Session
  - RuntimeEvent
  - OutboundMessage
lang: en
translation_key: "examples/nanobot/03-一次Turn/07-保存、响应与RuntimeEvent.md"
translation_route: zh-CN/examples/nanobot/03-一次Turn/07-保存、响应与RuntimeEvent
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/07-保存、响应与RuntimeEvent
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 04b36ad489f58dec84d614a6cbd36dc5aebf554b37446ec540d2b6640a5adae2
---

# Persistence and output: completion has several boundaries

Runner's transcript contains system content, earlier history, runtime context, current input, and new results. Loop cannot append the entire list to Session: history would repeat and system/transient context would become new conversation records.

`_save_turn()` uses save_skip, early input persistence, and summary checkpoints to save new records while sanitizing internal information. `_persist_turn()` records usage/latency, clears pending/runtime checkpoints, calls SessionManager.save, then emits session_turn_persisted. Input may already have been saved early to avoid loss during a long request or crash. Disk writes are not limited to one write after the final answer.

`_prepare_outbound()` may suppress a response, assemble a normal reply, or produce a background response. If MessageTool has already sent to the destination, the default final response may be suppressed to avoid duplication. The final streamed segment also has dedicated semantics. A missing outbound object does not necessarily mean execution failed.

## Three event paths

| Type | Current responsibility | Persistence implications |
| --- | --- | --- |
| MessageBus / OutboundMessage | Channel delivery and routed output events | Queues themselves are not durable |
| AgentEvent / EventSink | Structured callback bound to an operation | EventSink has no queue or subscribers |
| RuntimeEventBus / Publisher | Session and runtime-status notifications | Not a Session database or durable event log |

`EventSink.emit()` is best-effort: ordinary publication exceptions are logged. Direct hook publication can preserve failure semantics. These paths affect errors differently; not every UI failure is harmless to execution. The types live in `nanobot/events.py`, `bus/outbound_events.py`, and `bus/runtime_events.py` in this version.

## Review a normal tool turn

Diagram tool result → next model request → Runner returns → Session saves → outbound reply → Channel send. Separate disk evidence, returned objects, and confirmed external delivery. Reconstruct SessionManager in session and verify user/assistant records while the model request contains system content.

**Continue when:** you can distinguish early save, final save, events, and delivery. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/01-session-files-and-replay-boundaries|Session details]] or [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/01-add-a-tool|a read-only Tool]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/loop.py::AgentLoop._persist_turn](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2014)
- [nanobot/agent/loop.py::AgentLoop._save_turn](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2140)
- [nanobot/agent/loop.py::AgentLoop._prepare_outbound](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2063)
- [nanobot/events.py::EventSink](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/events.py#L48)
- [nanobot/bus/runtime_events.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/runtime_events.py)
- [tests/agent/test_loop_save_turn.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_save_turn.py)
