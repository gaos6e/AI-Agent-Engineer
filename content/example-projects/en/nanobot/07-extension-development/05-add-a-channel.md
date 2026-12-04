---
title: "Add a Channel"
tags:
  - nanobot
  - Channel
  - MessageBus
  - extension-development
lang: en
translation_key: "examples/nanobot/07-扩展开发/05-新增Channel.md"
translation_route: zh-CN/examples/nanobot/07-扩展开发/05-新增Channel
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/05-新增Channel

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 879a5deeea7797c96683cdc8a587078207dcb808bcc26aed9b6d902a0905a3e2
---

# Channels: self-contained repository packages in v0.3.5

External `nanobot.channels` entry-point discovery has been removed. Add platforms under `nanobot/channels/<name>/` in the upstream source. Installing an external entry-point package no longer makes Gateway discover a Channel. Independent Tool plugins still use nanobot.tools; these mechanisms differ.

A minimal package has a lightweight `__init__.py`, a `manifest.py` that avoids optional platform SDK imports, a `runtime.py`, and package-local `tests/`. Its PLUGIN is a ChannelPlugin with name, display_name, runtime import string, and dependencies. setup owns field types, defaults, secrets, and validation; management owns configuration expansion and instance updates. An optional webui directory owns platform components and locales. Follow the complete official channel-package-guide and avoid duplicating platform dependencies in the root pyproject.

BaseChannel.start must remain alive until stop. Returning immediately after starting a server counts as Channel death. stop should wake waiting tasks and eventually release server/client resources. send converts OutboundMessage content, media, chat_id, and routing metadata into platform requests. Inbound handlers call `_handle_message` to authorize the sender and publish to MessageBus.

A sender claimed in an HTTP body must not grant authorization. Real integrations also need platform signature/credential checks, rate limits, duplicate handling, and media size/URL checks. Configure allowFrom explicitly; `["*"]` allows everyone and suits controlled tests rather than default public deployment. Keep credentials in local configuration and secret-handling boundaries, outside the repository.

**Acceptance matrix:** discovery without the platform SDK; no startup when disabled; allowed/denied sender; receive → Agent → send; attachments and thread routing; no listening port or background tasks after stop/cancel; no unintended side effects from duplicate events. Loopback testing uses a fake Agent and needs no model API. Public platform delivery is a separate integration check and was not performed here.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [docs/channel-package-guide.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/channel-package-guide.md)
- [nanobot/channels/plugin.py::ChannelPlugin](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/plugin.py#L23)
- [nanobot/channels/base.py::BaseChannel](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/base.py#L21)
- [nanobot/channels/manager.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/manager.py)
- [tests/channels/test_channel_plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/channels/test_channel_plugins.py)
