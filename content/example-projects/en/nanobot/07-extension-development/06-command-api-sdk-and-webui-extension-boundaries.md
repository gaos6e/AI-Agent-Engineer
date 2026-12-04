---
title: "Command, API, SDK, and WebUI extension boundaries"
tags:
  - nanobot
  - Command
  - API
  - SDK
  - WebUI
lang: en
translation_key: "examples/nanobot/07-扩展开发/06-命令、API、SDK与WebUI扩展边界.md"
translation_route: zh-CN/examples/nanobot/07-扩展开发/06-命令、API、SDK与WebUI扩展边界
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/06-命令、API、SDK与WebUI扩展边界
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 5dba159dd0f71f7c656395d007b16d4c2d4d4a48097cd9386cc0165efac86884
---

# Interface extensions: keep business logic reusable

The same core is composed by several entry points. Before adding a feature, decide whether it changes business state or only presentation/transport. Put state changes in shared command/runtime services and presentation in adapters. Separate Session or Runner implementations per interface commonly create inconsistencies.

For commands, inspect registry, dispatch, and effects on the current Session: early return, use during active work, and session-lock requirements. Validate new HTTP fields before reaching the core, preserving bearer authentication, Session ownership, and attachment limits. SDK changes should retain async-context-manager/close lifecycles and define stream termination and cancellation.

A WebUI button alone does not complete a feature. State changes currently travel mainly over authenticated WebSocket. Check backend handlers, client request/response handling, visible errors, secret treatment, and both English/Chinese locales. Internal RuntimeEvents have explicit public projections; do not expose every dataclass field to the browser.

**Design exercise:** outline “show this session's current preset” with existing read APIs, data ownership, authentication, cache invalidation, and equivalent behavior in two interfaces. Reuse current reads before inventing persistence fields. Cover normal reads, unauthenticated requests, missing Sessions, and refresh after preset changes. Add UI interaction and locale checks when implementing the web surface.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/command/router.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/command/router.py)
- [nanobot/api/server.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py)
- [nanobot/sdk/runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/runtime.py)
- [nanobot/channels/websocket/runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/websocket/runtime.py)
- [nanobot/webui/__init__.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/webui/__init__.py)
