---
title: "Runtime surfaces"
tags:
  - nanobot
  - Channel
  - API
  - SDK
  - WebUI
lang: en
translation_key: "examples/nanobot/05-运行表面/00-运行表面.md"
translation_route: zh-CN/examples/nanobot/05-运行表面/00-运行表面
translation_default_route: zh-CN/examples/nanobot/05-运行表面/00-运行表面


content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 59dfba2d9ef67ad3dbd54373d8eb6a8d3de52ee66caab194554cbba3bf929ffe
---

# Runtime surfaces: choose by integration need

Read after understanding one turn. You do not need every page in sequence.

- Chat platforms, background processes, or delivery failures: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/05-runtime-surfaces/01-channels-and-gateway|Channels and Gateway]].
- Python application calls or HTTP integration: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/05-runtime-surfaces/02-http-api-and-python-sdk|HTTP API and SDK]].
- Browser connections, streaming display, and reconnection: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/05-runtime-surfaces/03-websocket-and-webui|WebSocket and WebUI]].
- Model matching, switching, and backups: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/05-runtime-surfaces/04-provider-resolution-and-fallback|Provider resolution]].
- Images, audio, or documents missing from model input: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/05-runtime-surfaces/05-media-and-attachments|Media and attachments]].

Reuse working Provider/Tool/Session behavior before adding a surface. Verify its inputs, permissions, event projection, and shutdown. Browser state and backend Session are related but distinct models.
