---
title: "Source tree and reading order"
tags:
  - nanobot
  - source-map
  - architecture
lang: en
translation_key: "examples/nanobot/02-运行与源码地图/03-源码目录与阅读顺序.md"
translation_route: zh-CN/examples/nanobot/02-运行与源码地图/03-源码目录与阅读顺序
translation_default_route: zh-CN/examples/nanobot/02-运行与源码地图/03-源码目录与阅读顺序



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 12f5d0269b5750c36dc907b48831d950d336c53cbea60b27ee58cbc96e31ad34
---

# Source map: follow data instead of memorizing directories

`nanobot/` contains the Python runtime, `tests/` its behavior checks, `docs/` official usage and architecture material, `webui/` the browser frontend, and `bridge/` external adapters for particular channels. You do not need frontend or Bridge builds for the first pass.

## First pass: one message

1. `bus/events.py`: which fields exist and how is the session key produced?
2. `cli/agent.py` and `agent/loop.py::process_direct`: who constructs the core and awaits its result?
3. `agent/loop.py::_process_message`: which stages make up a turn?
4. `agent/context.py`: how do history and current input become model input?
5. `agent/runner.py::_run_core`: how do tool results lead to another model request?
6. `agent/tools/registry.py` and `tools/execution.py`: who validates and who schedules execution?
7. `session/manager.py`: what is saved and what does the next turn retrieve?

Do not try to understand every recovery branch in `_run_core` at once. Run plain, then tool, and follow their normal paths. Streaming, compaction, and Provider state belong in the second pass.

## Second pass: start from a symptom

| Problem | Source area | Starting test |
| --- | --- | --- |
| Overlapping same-session work or broken stopping | `agent/loop.py` | `tests/agent/test_loop_concurrency.py` |
| Tool errors or invalid arguments | `agent/tools/registry.py` | `tests/agent/test_runner_tool_execution.py` |
| Incorrect history after restart | `session/manager.py` | `tests/agent/test_session_atomic.py` |
| Model switching affects an admitted request | `agent/model_runtime.py`, `utils/llm_runtime.py` | `tests/agent/test_runner_runtime_identity.py` |
| MCP connection or cleanup | `agent/tools/mcp.py` and composition roots | `tests/agent/test_mcp_connection.py` |
| Channel input/output | `channels/`, `gateway/` | Matching `tests/channels/` tests |

**Completion evidence:** a responsibility diagram that routes invalid parameters, successful requests with no visible reply, and incorrect replay after restart to appropriate modules, with reasons. Use the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/90-quick-reference/02-source-and-test-index|source and test index]] for details. Continue to [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/00-index|the one-turn path]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/loop.py::AgentLoop._process_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1594)
- [nanobot/agent/runner.py::AgentRunner._run_core](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L386)
- [docs/architecture.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/architecture.md)
