---
title: "Channels and Gateway"
tags:
  - nanobot
  - Channel
  - Gateway
  - Pairing
lang: en
translation_key: "examples/nanobot/05-运行表面/01-Channel与Gateway.md"
translation_route: zh-CN/examples/nanobot/05-运行表面/01-Channel与Gateway
translation_default_route: zh-CN/examples/nanobot/05-运行表面/01-Channel与Gateway


content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: b9650e8eeb8b0c0b76e1952db9192d42e2cc563728ef8a93225f72b3660845d9
---

# Channels and Gateway: adaptation and lifecycle

A Channel converts external events into InboundMessage and delivers OutboundMessage to a platform. BaseChannel's start/stop/send define lifecycle and delivery. Streaming, reasoning, and file-edit notices are optional capabilities; enabling configuration does not prove platform support.

## Identity and authorization precede admission

`_handle_message()` checks allowlists/pairing before publishing input. `allowFrom: ["*"]` permits everyone, not only the owner. Do not assume an empty list means open access. Pairing approval and temporary codes belong to their store; read failure must not become authorization.

Model thread, chat, and sender IDs separately. Thread-scoped conversations need an explicit Session override. Untrusted input must not supply trusted runtime-control metadata or system roles.

## Gateway composes services

The composition root creates configuration, Provider/runtime, a shared ToolRegistry, an application-owned MCPProvider, Loop, ChannelManager, Cron, and system jobs. Connect MCP before using its registered tools and close it through its owner. AgentLoop is not the sole infrastructure owner.

ChannelManager handles discovery/construction, startup, outbound consumption, capability-specific event projection, and delivery failures. If Loop saved a reply that the user never received, inspect routing, capabilities, and send before rerunning tools. Delivery retries differ from model-request retries.

Gateway health reflects readiness; WebSocket Channel serves WebUI. Process existence does not prove valid configuration or healthy services. Consult pinned CLI documentation for ports, instance paths, and lifecycle commands.

**Practice:** trace a platform's `_handle_message` to MessageBus, then the outbound dispatcher to send; record both routing keys. Fake-channel tests should prove unauthorized input never reaches the bus and send failures are reported. Real platform login/delivery requires its own account and was not verified here.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/channels/base.py::BaseChannel._handle_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/base.py#L255)
- [nanobot/channels/base.py::BaseChannel.is_allowed](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/base.py#L237)
- [nanobot/channels/manager.py::ChannelManager](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/manager.py#L82)
- [nanobot/cli/gateway_runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/gateway_runtime.py)
- [tests/channels/test_channel_manager_concurrency.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/channels/test_channel_manager_concurrency.py)
