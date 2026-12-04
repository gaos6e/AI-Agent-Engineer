---
title: "Reproduce streaming, cancellation, and retry"
tags:
  - nanobot
  - source-practice
  - Streaming
  - Cancellation
  - Retry
lang: en
translation_key: "examples/nanobot/08-源码实践/03-复现流式、取消与重试.md"
translation_route: zh-CN/examples/nanobot/08-源码实践/03-复现流式、取消与重试
translation_default_route: zh-CN/examples/nanobot/08-源码实践/03-复现流式、取消与重试
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: d4eee91935b6c5e4eb2f5cceb47207f025b7e292291c77ceb775dd5d1ab71269
---

# Lab 3: distinguish three failure layers

```powershell
python (Join-Path $nbExamples "offline_lab.py") --scenario stream
python (Join-Path $nbExamples "offline_lab.py") --scenario cancel
python (Join-Path $nbExamples "offline_lab.py") --scenario retry
```

Predict whether stream chunks concatenate to final text, whether both Task cancellation and Provider finally complete, and the request/transcript counts for retry. Evidence is chunk concatenation, task_cancelled/provider_cleaned=true, and a second request after 503 ending in completed.

The fake Provider sets retry delay to zero for fast deterministic practice; production standard delays are 1/2/4 seconds. These two requests are Provider retries of one request, without ToolRegistry. Cancellation waits on an Event proving the Provider entered the request before cancelling, avoiding timing guesses based on sleep.

In a copy, set `_CHAT_RETRY_DELAYS=()` to disable that Provider retry. Inspect the failure reaching Runner and its own recovery/stop branches without conflating the layers. Remove the streaming hook: predict an empty event list while requests still use chat_stream_with_retry. Add a cleanup counter to cancellation finally; confirm one cleanup, and preserve CancelledError rather than returning success.

**Acceptance:** three observation records and the functions owning callbacks, cancellation propagation, and retry. Explain how Hook selects visible streaming rather than another core model interface. Deeper question: why can restarting a request after visible text duplicate output? Inspect Provider replay-protection tests; a silent 503 experiment does not verify that boundary.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/progress_hook.py::AgentProgressHook](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/progress_hook.py#L22)
- [nanobot/providers/base.py::LLMProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L623)
- [tests/agent/test_runner_errors.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_errors.py)
- [nanobot/agent/runner.py::AgentRunner.run](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L308)
