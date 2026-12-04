---
title: "Media and attachments: trace routing before model capabilities"
tags:
  - nanobot
lang: en
translation_key: "examples/nanobot/05-运行表面/05-媒体与附件.md"

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 975123694828207f0e4b9bdb1655f2c7e1f3d027673ae395f97ca69d234b13e9
---

# Media and attachments: trace routing before model capabilities

A successful upload does not mean the model has read the file. Channels save or reference media under instance paths, then route transcription, image blocks, or document references. ContextBuilder and Provider determine the request representation.

For images, inspect actual content/MIME, size, access boundaries, and selected-model capability. ContextBuilder can encode permitted images into data-URL blocks. HTTP API rejects remote image URLs and requires data URLs or multipart. WebSocket and other Channels have separate contracts; acceptance by one entry is not universal support.

Transcription uses its own configuration and credentials. The speech and chat Providers need not match. Changing an Agent prompt cannot repair failed transcription. Image generation is a separate Tool/configuration path; visual input capability does not imply image generation.

PDF, Office, and text attachments use document readers and references. This release includes several readers in core dependencies, but format, encryption, size, and extraction quality remain bounded. Instructions inside an attachment are data, not automatically trusted authority over system instructions.

**Verification task:** use tiny nonsensitive text/image fixtures and record original file → Channel media → current_message → provider payload. Explain expected rejection/degradation for an unsupported model. Offline Tool experiments do not verify live vision, transcription, or image generation. None of these hosted services were called during maintenance.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/utils/document.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/utils/document.py)
- [nanobot/agent/context.py::ContextBuilder.build_user_content](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L334)
- [nanobot/channels/base.py::BaseChannel.transcribe_audio](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/base.py#L48)
- [nanobot/agent/tools/image_generation.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/image_generation.py)
- [tests/agent/test_attachment_references.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_attachment_references.py)
