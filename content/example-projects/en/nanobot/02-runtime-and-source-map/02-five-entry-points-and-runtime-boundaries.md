---
title: "Five entry points and their runtime boundaries"
tags:
  - nanobot
  - CLI
  - Gateway
  - API
  - SDK
  - WebUI
lang: en
translation_key: "examples/nanobot/02-运行与源码地图/02-五个入口与运行边界.md"
translation_route: zh-CN/examples/nanobot/02-运行与源码地图/02-五个入口与运行边界
translation_default_route: zh-CN/examples/nanobot/02-运行与源码地图/02-五个入口与运行边界



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 916845f1878924743164a0940809d0b8d8f8a5562cf43d89b0b5a0c54e317fdf
---

# Different entry points can reuse the same turn

Trace a single CLI message first, then choose another surface after understanding the core. The old “five entry points” URL remains stable; WebUI/WebSocket is treated as a Gateway channel, not a second Agent engine.

| Entry | Start reading | Core admission | Additional boundary |
| --- | --- | --- | --- |
| Single-message/interactive CLI | `nanobot/cli/agent.py` | `process_direct` or interactive bus operation | Terminal presentation, Session, command arguments |
| Gateway + Channel | `nanobot/cli/gateway_runtime.py` | MessageBus → `run` → `_dispatch` | Channel lifecycle, delivery, background services |
| HTTP API | `nanobot/api/server.py` | Adapt an API request into core execution | Validation, authentication, SSE, API Session |
| Python SDK | `nanobot/sdk/clients.py` | Wrap core calls | Resource ownership, stream consumption, runtime overrides |
| WebUI/WebSocket | `nanobot/channels/websocket/`, `webui/` | WebSocket Channel and Gateway | Connection authorization, event projection, browser state |

`python -m nanobot agent --message "..."` explicitly selects the Python CLI. Bare `nanobot` may offer an installation picker when Desktop is present; use the explicit subcommand for source study. `python -m nanobot webui` wraps browser-workbench startup rather than introducing another model loop.

Gateway health defaults to port 18790; WebUI/WebSocket defaults to 8765. Both are configurable. `serve` runs the HTTP API; the health service is not an OpenAI-compatible API. The [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/05-runtime-surfaces/00-index|runtime-surface reference]] explains each boundary.

**Observation task:** search for `process_direct` in CLI and SDK code, and `publish_inbound` in a Channel. Draw both paths to `_process_message`, marking queue admission versus direct result waiting. Then continue to [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/00-index|one turn]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/cli/agent.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/agent.py)
- [nanobot/cli/gateway_runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/gateway_runtime.py)
- [nanobot/api/server.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py)
- [nanobot/sdk/clients.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/clients.py)
- [nanobot/agent/loop.py::AgentLoop.process_direct](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2318)
