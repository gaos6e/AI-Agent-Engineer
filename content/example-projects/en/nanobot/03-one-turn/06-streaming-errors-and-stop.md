---
title: "Streaming, errors, and stop"
tags:
  - nanobot
  - Streaming
  - error-handling
  - StopReason
lang: en
translation_key: "examples/nanobot/03-一次Turn/06-流式输出、错误与停止.md"
translation_route: zh-CN/examples/nanobot/03-一次Turn/06-流式输出、错误与停止
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/06-流式输出、错误与停止
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 7dccfcf573c157a55297cf44e4ef30c0b9320833300569a77ec2601553d933ff
---

# Streaming, errors, and stopping: explain the right layer

Run stream, retry, and cancel. They observe delta presentation, recovery from a transient Provider error, and cancellation propagation. They do not cover every hosted streaming protocol.

## One turn can contain several stream segments

`AgentProgressHook` projects Runner output into StreamDeltaEvent, StreamEndEvent, and related events. A model can announce a file read, request a tool, and then resume answering. This is not necessarily one uninterrupted stream. Display completion, model-round completion, and persisted-turn completion happen at different boundaries.

A streaming Provider still returns `LLMResponse`. Runner uses it to decide execution, stopping, and persistence. Deltas do not replace the complete response. Thinking or tool deltas are not final answer text.

## Timeouts and retries

Provider event waits use `NANOBOT_STREAM_IDLE_TIMEOUT_S`, defaulting to 90 seconds and capped at 3600. Each event renews the wait. The old `NANOBOT_LLM_TIMEOUT_S` and fixed total LLM wall-time guidance no longer describe the generic current behavior. Tools, MCP, HTTP clients, and server surfaces still have separate timeouts.

Provider retry policy uses structured errors and semantics; standard backoff is 1/2/4 seconds. The retry experiment sets it to 0 only for teaching. Retrying after visible answer text can duplicate output. Recovery needs a path that explicitly supports stream recovery; resending is not a universal streaming repair.

Fallback switches candidate models at the Provider routing layer. Runner's empty/length recovery handles returned content. The iteration limit bounds the model-tool loop rather than every network call; exhausted iteration budgets may still trigger a final request with tools disabled. See [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/06-engineering-and-security/02-errors-retries-and-data-consistency|errors and retries]] for detailed policy.

## Cancellation is not an ordinary failure

`AgentRunner.run()` catches cancellation to update hook context, then re-raises `CancelledError`. Its finally still runs after_run. The experiment waits for Provider entry, cancels and awaits the Task, and confirms cancellation and cleanup. Gateway shutdown checkpoints differ from user `/stop`; neither implies automatic replay of every tool after restart.

**Completion evidence:** identify each experiment's trigger, visible result, stopping reason, and cleanup. Explain why visible text before persistence is not completion. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/07-persistence-response-and-runtime-events|persistence and runtime events]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/progress_hook.py::AgentProgressHook](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/progress_hook.py#L22)
- [nanobot/providers/base.py::resolve_stream_idle_timeout_s](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L39)
- [nanobot/providers/base.py::LLMProvider.chat_stream_with_retry](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L1443)
- [nanobot/agent/runner.py::AgentRunner.run](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L308)
- [tests/agent/test_stop_preserves_context.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_stop_preserves_context.py)
