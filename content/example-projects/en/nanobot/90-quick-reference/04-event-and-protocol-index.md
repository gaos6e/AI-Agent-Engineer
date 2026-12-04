---
title: "nanobot event and protocol index"
tags:
  - nanobot
  - events
  - protocols
  - streaming
lang: en
translation_key: "examples/nanobot/90-速查参考/04-事件与协议索引.md"
translation_route: zh-CN/examples/nanobot/90-速查参考/04-事件与协议索引
translation_default_route: zh-CN/examples/nanobot/90-速查参考/04-事件与协议索引
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 551ebabb8deb6e43e0ff66066f9f737c33df6f4b7c25b49e625ee67479576e22
---

# Events are not a complete chat protocol

| Object/event | Represents | Do not infer |
|---|---|---|
| InboundMessage | channel/sender/chat/content/media/metadata | Trusted authorization by itself |
| OutboundMessage | Routing plus optional typed event | Every item is a final assistant reply |
| ProgressEvent | Hints, tool progress, reasoning | Progress text proves tool success |
| StreamDeltaEvent | Incremental content for a stream_id | One delta is a complete answer |
| StreamEndEvent | End of an output segment, possibly resuming/merge_next | End of the whole Turn or HTTP stream |
| StreamedResponseEvent | Reply already displayed through streaming | Body should be sent again unconditionally |
| TurnEndEvent | Usage/latency/outcome/failure summary | completed alone establishes desired semantics |
| ContextCompactionEvent | started/succeeded/failed/cancelled | Log of all Memory file writes |
| RetryStatusEvent | waiting/recovered/cleared/exhausted | Overall business success/failure |
| RecoveryStateEvent | Recovery state and continuation availability | Exactly-once side effects |
| GoalStateSyncEvent / GoalStatusEvent | Goal data / displayed status | UI status is an independent scheduler |
| TurnModelUpdatedEvent | Actual Turn model/preset and fallback | Always equals instance defaults |

EventSink is a scoped callback that can filter through accepts_type. emit logs ordinary publication failures on a best-effort basis while cancellation propagates. Execution hooks that await publish directly can retain Runner error semantics. Thus event delivery does not universally leave execution unaffected.

Check each protocol projection separately: Channels use OutboundMessage; HTTP translates supported events into OpenAI-compatible SSE and extensions; SDK exposes RunStream; WebSocket sends explicitly defined public projections. Not every internal field is public, and field names need not match across surfaces.

For HTTP inspect `[DONE]` and processing completion. For WebSocket inspect authentication, message types, session ownership, and stop. For SDK inspect iterator closure and cancellation cleanup. The stream lab verifies Hook delta assembly, not a real browser, HTTP proxy, or hosted provider stream.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/events.py::EventSink](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/events.py#L48)
- [nanobot/bus/events.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/events.py)
- [nanobot/bus/outbound_events.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/outbound_events.py)
- [nanobot/api/server.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py)
- [nanobot/sdk/runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/runtime.py)
