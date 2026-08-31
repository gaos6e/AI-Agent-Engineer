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
translation_source_hash: 50e1520d1f7c8ccecb04a3d697a2e75bd5f57f20c32757963714131f3878e42c
translation_route: zh-CN/examples/nanobot/05-运行表面/00-运行表面
translation_default_route: zh-CN/examples/nanobot/05-运行表面/00-运行表面
---

# Runtime surfaces

A runtime surface is one way in which a user or program interacts with the same Agent runtime. This stage does not repeat the official usage manual. It explains how each surface reaches the core, where it creates unique state, and where debugging should begin.

## Corresponding source

| Runtime surface | Source |
|---|---|
| Channels and Gateway | `nanobot/channels/`, `nanobot/gateway/` |
| HTTP API and SDK | `nanobot/api/server.py`, `nanobot/nanobot.py`, `nanobot/sdk/` |
| WebSocket and WebUI | `nanobot/channels/websocket.py`, `nanobot/session/webui_turns.py`, `nanobot/webui/`, `webui/` |
| Provider resolution and fallback | `nanobot/providers/registry.py`, `factory.py`, `fallback_provider.py` |

## Reading order

1. [[examples/nanobot/05-runtime-surfaces/01-channels-and-gateway|Channels and Gateway]]
2. [[examples/nanobot/05-runtime-surfaces/02-http-api-and-python-sdk|HTTP API and Python SDK]]
3. [[examples/nanobot/05-runtime-surfaces/03-websocket-and-webui|WebSocket and WebUI]]
4. [[examples/nanobot/05-runtime-surfaces/04-provider-resolution-and-fallback|Provider resolution and fallback]]

## Overall relationships

```mermaid
flowchart TD
    USER["User / program"] --> CLI["CLI"]
    USER --> CH["Chat Channel"]
    USER --> WEB["WebUI"]
    USER --> API["HTTP API"]
    USER --> SDK["Python SDK"]

    CLI --> LOOP["AgentLoop"]
    CH --> GW["Gateway + MessageBus"]
    WEB --> WS["WebSocket Channel"]
    WS --> GW
    GW --> LOOP
    API --> LOOP
    SDK --> LOOP

    LOOP --> PS["Provider snapshot"]
    PS --> P["LLM Provider / fallback"]
```

## Learning boundary

- Use representative Channels to understand the shared contract.
- Do not cover every platform SDK.
- Do not repeat the API parameter reference.
- Do not attempt a complete React course.
- For Providers, focus on resolution and shared contracts rather than vendor configuration.

## Next step

Read [[examples/nanobot/05-runtime-surfaces/01-channels-and-gateway|Channels and Gateway]].
