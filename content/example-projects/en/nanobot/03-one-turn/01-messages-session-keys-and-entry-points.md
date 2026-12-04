---
title: "Messages, Session keys, and entry points"
tags:
  - nanobot
  - MessageBus
  - Session
lang: en
translation_key: "examples/nanobot/03-一次Turn/01-消息、SessionKey与入口.md"
translation_route: zh-CN/examples/nanobot/03-一次Turn/01-消息、SessionKey与入口
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/01-消息、SessionKey与入口
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 89368c0a7ac8c2bb17934fb3a4cccbbea04bbba50e91926eb726b258c2be3129
---

# Messages and Session keys: identify the state owner first

`InboundMessage` carries `channel`, `sender_id`, `chat_id`, `content`, `media`, `metadata`, and related fields. Its `session_key` uses `session_key_override` when present, otherwise `channel:chat_id`. `sender_id` supports identity and access checks; it is not the Session grouping key. One chat space may contain several senders.

| Field | Meaning | Example |
| --- | --- | --- |
| `channel` | Source platform or transport channel | `"telegram"` |
| `sender_id` | Identity of the message sender | `"user_123"` |
| `chat_id` | Conversation space or thread identifier | `"group_456"` |
| `content` | Text payload of the message | `"Hello"` |
| `media` | Attached images, files, or media descriptors | `[]` |
| `metadata` | Additional channel or runtime metadata | `{}` |
| `session_key_override` | Optional explicit session-grouping override | `"custom:123"` |

For example, `channel="cli", chat_id="lab"` yields `cli:lab`. An override such as `websocket:topic-1` changes grouping even if the channel stays the same. Loop's `_effective_session_key()` also handles modes such as unified sessions. Troubleshoot the **effective key**, not only the platform chat ID.

## Two admission paths

MessageBus consists of two `asyncio.Queue` instances: **inbound** (messages arriving from external users or channels) and **outbound** (responses emitted by nanobot back to external surfaces). It provides async handoff rather than a database or cross-process durable messaging. Gateway's `AgentLoop.run()` consumes inbound messages and creates `_dispatch()` Tasks to dispatch work without blocking other Sessions or priority commands.

`process_direct()` constructs a message, acquires the specified Session lock, awaits `_process_message()`, and returns `OutboundMessage | None`. It need not enqueue the input. Runtime-surface lessons explain SDK/API adaptation.

Ordinary same-session turns should not concurrently compete over history; separate Sessions may run concurrently. Follow-up bus messages for an active Session can enter its pending Queue and be injected into the Runner at designated boundaries. Same-session serialization does not mean every input starts a separate complete turn.

`OutboundMessage` carries routing, text, media, and an optional event. Returning it does not establish delivery; the Channel is another layer. `input_role` and internal metadata affect execution semantics and should originate from trusted internal entry points. Untrusted clients must not forge system input.

**Small task:** construct a default-key message and an overridden one, then print their keys. Change the second turn's key in session and inspect the changed history. This proves state grouping, not model memory: the scripted Provider still returns fixed text. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/02-agentloop-state-machine|turn stages]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/bus/events.py::InboundMessage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/events.py#L25)
- [nanobot/bus/queue.py::MessageBus](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/queue.py#L19)
- [nanobot/agent/loop.py::AgentLoop._effective_session_key](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L901)
- [nanobot/agent/loop.py::AgentLoop.process_direct](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2318)
- [tests/agent/test_unified_session.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_unified_session.py)
