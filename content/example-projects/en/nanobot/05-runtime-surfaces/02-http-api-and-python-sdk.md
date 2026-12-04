---
title: "HTTP API and Python SDK"
tags:
  - nanobot
  - API
  - SDK
  - SSE
lang: en
translation_key: "examples/nanobot/05-运行表面/02-HTTP-API与Python-SDK.md"
translation_route: zh-CN/examples/nanobot/05-运行表面/02-HTTP-API与Python-SDK
translation_default_route: zh-CN/examples/nanobot/05-运行表面/02-HTTP-API与Python-SDK

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: ef77b19892bed801dc9cf7d519e81d7896f0f72ff2ed59296d9fc37f57bddb3f
---

# HTTP API and Python SDK: similar entry, different contracts

## HTTP compatibility is a defined subset

`serve` exposes `/v1/chat/completions`, `/v1/models`, and health. JSON requests currently accept **exactly one user message**, not arbitrary complete OpenAI conversations. History is maintained by the server. Without session_id, input uses the default API Session; otherwise it uses `api:<session_id>`. A multi-tenant application needs additional identity and Session isolation; a Session ID is not authorization.

```json
{"model":"nanobot","messages":[{"role":"user","content":"Hello"}],"session_id":"learning","stream":false}
```

model must match the name advertised by the server, not an arbitrary underlying provider model. Query `/v1/models`; not every server uses the name nanobot. The API accepts data-URL images and multipart uploads but rejects remote image URLs. This is distinct from a model vendor's media API.

An SSE generation-segment callback does not immediately close the HTTP stream; final completion is written after `process_direct` returns. Server request timeout is another boundary beyond Provider idle timeout. Inspect integration tests for client disconnects, authentication, and error statuses.

## SDK resources belong to the calling process

The high-level entry is `nanobot.nanobot.Nanobot`, not SessionClient in `sdk/clients.py`. `Nanobot.from_config()` creates the wrapper; async with/`aclose()` manages resources. `run()` returns a structured result; `run_streamed()` returns a consumable RunStream; `stream()` offers a simpler streaming interface. Exiting consumption early must follow close/cancel behavior.

SessionClient get/list return display snapshots. export returns a trusted full snapshot that may include model-only runtime context; do not expose it indiscriminately. ingest makes no model call. Restore, clear, and delete have specific empty-Session and cleanup contracts. Runtime controllers coordinate overrides; changing global Provider/model state during concurrent requests is unsafe.

**Choose by need:** use SDK for in-process Python integration and API for cross-language service access. First verify input, key, stream completion, and early consumer exit with a fake loop, then add a live model. Pinned docs/tests below provide detailed contracts. Real remote API requests were not verified here.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/api/server.py::_parse_json_content](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py#L192)
- [nanobot/api/server.py::handle_chat_completions](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py#L293)
- [nanobot/nanobot.py::Nanobot](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/nanobot.py#L68)
- [nanobot/sdk/streaming.py::RunStream](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/streaming.py#L26)
- [nanobot/sdk/clients.py::SessionClient](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/clients.py#L23)
- [docs/openai-api.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/openai-api.md)
- [docs/python-sdk.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/python-sdk.md)
- [tests/test_sdk_streaming.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/test_sdk_streaming.py)
