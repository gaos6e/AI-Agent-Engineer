---
title: "LLM messages, streaming, and tool calling"
tags:
  - nanobot
  - LLM
  - ToolCalling
  - prerequisites
lang: en
translation_key: "examples/nanobot/01-前置知识/02-LLM消息、流式输出与Tool Calling.md"
translation_route: zh-CN/examples/nanobot/01-前置知识/02-LLM消息、流式输出与Tool-Calling
translation_default_route: zh-CN/examples/nanobot/01-前置知识/02-LLM消息、流式输出与Tool-Calling

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 6831e6e01a6dc79a48b986dcbdf73f462326cda7b3150785d81b34e15f645b22
---

# Messages, streaming, and tool calling

The minimal Agent mechanism is: send messages and available tool descriptions to a model; receive text or tool requests; validate and execute tools; send their results back. Model responses and runtime policy jointly determine whether tools run. Python code performs the execution.

## One tool call spans two model requests

```text
Request 1: system + user("Count characters in abc") + tool schema
Response 1: assistant(tool_calls=[id=call-1, name=count_text, arguments={text: abc}])
Local execution: count_text(text="abc") → {characters: 3}
Request 2: earlier messages + assistant(tool_calls) + tool(tool_call_id=call-1, content=result)
Response 2: assistant("3 characters")
```

This illustrates a general Chat Completions-style conversation. A Provider may translate it into Anthropic or Responses protocols; the wire payload is not always this list of dictionaries. `tool_call_id` connects a result to its request. Matching only by tool name fails when a tool is called more than once.

A tool schema describes its name, purpose, and parameter structure. It guides generation and local validation without granting access permissions. Generated argument strings may contain valid JSON, malformed JSON, or non-object values; invalid inputs must be rejected before execution.

## Important response fields

nanobot Providers normalize responses into `LLMResponse` and calls into `ToolCallRequest`. `has_tool_calls` only checks for a nonempty list. `should_execute_tools` also requires a `finish_reason` of `tool_calls`, `function_call`, or `stop`. A refusal, filtered response, or error does not execute tools merely because it carries calls.

`finish_reason="length"` indicates a limit-related termination, not a reliable complete answer. Execution failure can return an error-marked tool result to the model. It is a different layer from a failed network request.

## Streaming display and final results

A streaming interface emits deltas and eventually returns a complete response object. Keep visible text, thinking/reasoning, tool deltas, and the final result separate. A turn may stream an explanation, run a tool, and start another output segment. Appending every displayed delta to Session would duplicate text or produce invalid replay history.

Provider-specific reasoning details can wait. For now, explain why ongoing output does not imply turn completion. [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/06-streaming-errors-and-stop|Streaming and stopping]] covers recovery boundaries.

**Check understanding:** run tool and invalid, identify the added assistant/tool messages in the second request, and explain why invalid never executes the tool body. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/00-index|environment setup]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/providers/base.py::LLMResponse](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L554)
- [nanobot/providers/base.py::ToolCallRequest](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L64)
- [nanobot/agent/tools/registry.py::ToolRegistry.prepare_call](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L110)
