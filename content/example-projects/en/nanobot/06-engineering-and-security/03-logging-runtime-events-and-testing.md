---
title: "Logging, Runtime Events, and testing"
tags:
  - nanobot
  - observability
  - RuntimeEvent
  - testing
lang: en
translation_key: "examples/nanobot/06-工程与安全/03-日志、RuntimeEvent与测试策略.md"
translation_route: zh-CN/examples/nanobot/06-工程与安全/03-日志、RuntimeEvent与测试策略
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/03-日志、RuntimeEvent与测试策略
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: e42e7b1f1f145a7c993954501107328080784c4f48104b59efbf1ae1a034dd4b
---

# Logs, events, and tests: keep evidence that supports a diagnosis

Identify the last successful boundary, then choose evidence. More logs do not automatically improve diagnosis. Avoid recording keys, full headers, or sensitive conversations.

| Evidence | Establishes | Main limitation |
| --- | --- | --- |
| Stage logs | restore-to-respond stages, duration, failures | Not legacy ctx.trace or a durable event log |
| Runner hooks | Iteration, responses, tools, stopping | Callback policy affects propagation |
| AgentEvent/EventSink | Structured output/retry notices | Consumption depends on the bound surface |
| RuntimeEvent | Session/runtime changes | Not guaranteed lossless reconnect replay |
| JSONL/checkpoint | Persisted conversation/progress boundary | Not external delivery or exactly-once effects |
| Test assertion | Contract under specific inputs | Mock coverage is not hosted-service validation |

Label usage as reported or estimated. TTFT and generation time are separate local measurements; multi-round totals are not one request. Record missing metrics instead of inventing values.

## Test order for source learning

Observe message changes with the small offline lab, then read matching upstream unit/integration tests. Run related files after isolating a regression. Provider, Channel, and MCP network tests need different conditions. A fake Provider driving a real Runner verifies core contracts, not whether a live model chooses tools or produces useful answers.

```powershell
Set-Location $nbSource
python -m pytest -q tests/agent/test_runner_core.py tests/agent/test_runner_tool_execution.py
```

Upstream tests can create runtime files; use a dedicated learning environment. See the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/00-version-and-verification|verification record]] for this maintenance's actual scope. New tests should verify branches and boundaries—invalid input skips execution, cancellation cleans up, admitted runtime survives default switching—rather than mirror each internal assignment.

**Completion evidence:** version/key/stage, a minimal reproduction, a supporting assertion, and an explicit distinction between mocks, live calls, and unresolved behavior.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/loop.py::AgentLoop._run_turn_stage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1689)
- [nanobot/events.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/events.py)
- [nanobot/bus/runtime_events.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/runtime_events.py)
- [nanobot/providers/base.py::LLMUsage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L269)
- [tests/agent/test_runner_core.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_core.py)
