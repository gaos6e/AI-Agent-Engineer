---
title: "Trace a Tool-free Turn"
tags:
  - nanobot
  - source-practice
  - AgentLoop
  - debugging
lang: en
translation_key: "examples/nanobot/08-源码实践/01-跟踪一个无工具Turn.md"
translation_route: zh-CN/examples/nanobot/08-源码实践/01-跟踪一个无工具Turn
translation_default_route: zh-CN/examples/nanobot/08-源码实践/01-跟踪一个无工具Turn
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 50f21b6771d7b1fc32e64585c764bbb82f01110cebb027054235960403596837
---

# Lab 1: a model request versus a Turn

**Goal:** observe a minimal Runner, then place it inside the full Loop without tracing thousands of branches at once. Prerequisites: user/assistant roles and await.

```powershell
python (Join-Path $nbExamples "offline_lab.py") --scenario plain
python (Join-Path $nbExamples "offline_lab.py") --scenario session
```

Predict plain's request count and final two transcript roles. Expect one request, a final assistant, stop_reason=completed, and no tool message. Find ScriptedProvider.chat and AgentRunner.run/_request_model. The answer is scripted, but Runner control flow is real.

The session scenario uses the real AgentLoop for each turn. Logs expose restore → compact → command → build → run → save → respond. Map the seven handlers and inspect how `_dispatch_command` can return early. A command need not request a model. Running plain alone does not establish execution of all seven Turn stages.

Use the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/03-source-reading-and-debugging-minimum|debugging guide]] to inspect messages and spec.runtime.model at `_request_model`. Change the user content in plain's initial_messages, observe the changed request, and explain why the scripted answer stays the same. This separates input delivery from model-generated behavior.

**Acceptance:** a responsibility map, one-request output, real Loop logs for seven stages, and an explanation of the input change. If blocked, check interpreter and version first. Continue with [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/02-trace-a-tool-call-and-session|tools and history]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/loop.py::AgentLoop._process_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1594)
- [nanobot/agent/runner.py::AgentRunner._request_model](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L865)
