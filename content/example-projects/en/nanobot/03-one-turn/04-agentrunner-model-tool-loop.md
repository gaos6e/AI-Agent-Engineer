---
title: "AgentRunner's model–Tool loop"
tags:
  - nanobot
  - AgentRunner
  - ToolCalling
lang: en
translation_key: "examples/nanobot/03-一次Turn/04-AgentRunner的模型工具循环.md"
translation_route: zh-CN/examples/nanobot/03-一次Turn/04-AgentRunner的模型工具循环
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/04-AgentRunner的模型工具循环
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: bedb5e45183712465fe68d9521e3fc3f562a67672eaed4be195b4a095c8324ea
---

# AgentRunner: why the model is called more than once

Run tool before reading. The first round requests `count_text`; the second receives its result and answers. Runner implements this loop as observable code. It does not own final Channel delivery.

## The execution contract

`AgentRunSpec` contains tools, runtime, max_iterations, and max_tool_result_chars, plus exactly one input form: `initial_messages`, or `transcript_input + transcript_builder`. They cannot be combined. The beginner experiment uses the first; full Loop execution uses structured input for summary and boundary governance.

`LLMRuntime` is a frozen selection snapshot containing provider, model, generation, context_window_tokens, and optional model_preset. The Provider object can still be stateful; freezing the snapshot does not make the entire Provider deeply immutable. Each request should use `spec.runtime` rather than rereading mutable global selection.

`AgentRunResult` returns final_content, messages, tools_used, usage/round_usages, stop_reason, and potentially provider_state and summary_checkpoint. Loop then decides what to persist and deliver.

## Follow the normal data path

1. Build the initial transcript and invoke before_run.
2. Invoke before_iteration. `_request_model()` uses ContextGovernor to prepare budget and provider context.
3. Receive the normalized response, accumulate usage, and separate reasoning from answer text.
4. For `should_execute_tools`, append assistant tool_calls, execute tools, and append results matched by call ID. Checkpoints distinguish awaiting_tools and tools_completed.
5. Drain pending injections at designated boundaries and make another request.
6. Append a complete final assistant message and return, or enter the appropriate error, length, empty-response, or iteration-budget branch.

This is a teaching description of the normal path, not replacement code. Even when no deltas are displayed, current `_request_model()` uses `chat_stream_with_retry()`; hooks and surfaces determine presentation. The older “non-streaming always calls chat_with_retry” breakpoint advice is no longer valid.

Hooks observe iterations, tools, and output. Behavioral changes must respect hook error policy and ownership. `checkpoint_callback` records progress; it does not guarantee exactly-once tool side effects.

**Completion evidence:** list the differences between requests[0] and requests[1] in tool; explain result ID matching and why max_iterations is not a network retry count. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/05-tool-registration-validation-and-execution|Tool validation and execution]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/runner.py::AgentRunSpec](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L89)
- [nanobot/utils/llm_runtime.py::LLMRuntime](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/utils/llm_runtime.py#L15)
- [nanobot/agent/runner.py::AgentRunner.run](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L308)
- [nanobot/agent/runner.py::AgentRunner._request_model](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L865)
- [tests/agent/test_runner_runtime_identity.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_runtime_identity.py)
