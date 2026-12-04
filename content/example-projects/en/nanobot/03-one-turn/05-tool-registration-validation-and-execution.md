---
title: "Tool registration, validation, and execution"
tags:
  - nanobot
  - Tool
  - ToolRegistry
lang: en
translation_key: "examples/nanobot/03-一次Turn/05-Tool注册、校验与执行.md"
translation_route: zh-CN/examples/nanobot/03-一次Turn/05-Tool注册、校验与执行
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/05-Tool注册、校验与执行
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: ec297698a8888aef315e80b13427e575e43f166cc18bc1358dac712fef1978f6
---

# Tools: discovery, validation, and execution are separate

The model sees schemas; Python executes registered Tool instances. Verify plugin installation, schema exposure, and invocation separately.

`ToolLoader` scans built-ins and loads `nanobot.tools` entry points, creating Tools from context. `ToolRegistry.register()` stores by tool.name and invalidates the schema cache. Schemas use a stable order with built-ins before MCP tools, reducing meaningless input changes. Registering an identical name directly overwrites the instance; the plugin loader separately handles built-in-name conflicts. Registry does not universally reject duplicates.

## Before execution

`prepare_call(name, params)` performs exact name lookup. Name normalization is used only for suggestions. It then handles valid JSON/object wrappers, casts parameters, and validates the schema. Malformed JSON, arrays/scalars, and missing required fields should be rejected rather than repaired into guessed execution arguments.

`execute()` invokes the body and converts ordinary execution exceptions into `ToolResult.error`; cancellation should propagate. `ToolResult` can carry error semantics, so a string beginning with “Error” is not a sufficient classification rule. Runner's `execute_tool_calls()` manages batches, hooks, special errors, and results, preserving call-ID associations in original order.

Concurrency requires both enabled `spec.concurrent_tools` and a `concurrency_safe` Tool. The base defaults to `read_only=False`; its default concurrency_safe requires read_only and not exclusive. Read-only metadata is the author's promise, not automatic proof of no side effects. File writes, shared state, and external actions need explicit assessment.

## Why invalid can continue

The model requests empty text; minLength rejects it; the body is skipped; an error result enters the next request, allowing explanation or correction. A Tool error is not a Provider network error. Engineering reference covers soft errors and recovery; not every error immediately terminates execution.

**Modification task:** copy CountTool, add an execution counter, and assert 0 for invalid and 1 for tool. Then request an unknown name and verify the name error. See [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/01-add-a-tool|adding a Tool]] for the plugin exercise. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/06-streaming-errors-and-stop|streaming and stopping]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/loader.py::ToolLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/loader.py#L26)
- [nanobot/agent/tools/registry.py::ToolRegistry.prepare_call](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L110)
- [nanobot/agent/tools/registry.py::ToolRegistry.execute](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L187)
- [nanobot/agent/tools/execution.py::execute_tool_calls](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/execution.py#L56)
- [tests/agent/test_runner_tool_execution.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_tool_execution.py)
