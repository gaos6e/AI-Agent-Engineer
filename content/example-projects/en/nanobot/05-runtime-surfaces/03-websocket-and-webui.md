---
title: "WebSocket and WebUI"
tags:
  - nanobot
  - WebSocket
  - WebUI
  - RuntimeEvent
lang: en
translation_key: "examples/nanobot/05-运行表面/03-WebSocket与WebUI.md"
translation_route: zh-CN/examples/nanobot/05-运行表面/03-WebSocket与WebUI
translation_default_route: zh-CN/examples/nanobot/05-运行表面/03-WebSocket与WebUI

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 70935386aeebf1a298785a6d0b57f583b5e49ef8ddc16c977b4fed861cf6134f
---

# WebSocket and WebUI: how output becomes an interface

WebUI is the frontend; WebSocket is bidirectional transport; Channel adapts admission; Gateway owns services. Keep these separate when the backend completes but the UI stalls. Trace a wire frame before learning React.

## Multiple conversations on one connection

Connection authentication, client_id, and chat_id are distinct. One connection can multiplex several chat IDs, mapped to core Sessions. Allowlists do not replace token checks, and loopback binding does not make every browser request trusted.

The protocol includes ready, message, delta, stream_end, reasoning_delta/end, status, and Session events. stream_id identifies output segments; chat_id identifies conversations. Appending every latest delta without these identifiers mixes conversations or tool-separated output.

AgentEvent/RuntimeEvent undergo explicit projection into wire frames. Internal objects are not indiscriminately serialized to clients. This release routes WebUI mutations through authenticated WebSocket requests. Read-only HTTP, media, and bootstrap services retain their own boundaries; older REST mutation endpoints cannot be assumed current.

## The frontend projects state; it is not another Runner

`webui/` maintains visible messages, stream segments, optimistic input, and connections. `nanobot/webui/` supports settings, Sessions, and resources. Reconnection requires replay and alignment with backend state. A closed connection does not necessarily cancel work, and uncertain work should not be resubmitted blindly.

**Debugging task:** trace StreamDeltaEvent to a Channel frame and then to the frontend delta reducer/projection helper. Record chat_id, stream_id, and ordering. Fake WebSocket tests should distinguish concurrent conversations, duplicate end markers, and disconnection. Browser interactions and token bootstrap need their own runtime; this maintenance did not run a live model-driven WebUI turn.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/channels/websocket/runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/websocket/runtime.py)
- [nanobot/bus/outbound_events.py::StreamDeltaEvent](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/outbound_events.py#L41)
- [docs/websocket.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/websocket.md)
- [nanobot/channels/websocket/tests/test_websocket_protocol_boundaries.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/websocket/tests/test_websocket_protocol_boundaries.py)
- [tests/utils/test_webui_event_projection_equivalence.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/utils/test_webui_event_projection_equivalence.py)
