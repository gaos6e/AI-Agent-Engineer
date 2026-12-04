---
title: "nanobot source and test index"
tags:
  - nanobot
  - source-index
  - testing
lang: en
translation_key: "examples/nanobot/90-速查参考/02-源码与测试索引.md"
translation_route: zh-CN/examples/nanobot/90-速查参考/02-源码与测试索引
translation_default_route: zh-CN/examples/nanobot/90-速查参考/02-源码与测试索引
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: a42690c952d70944d4800d090ff689bc1d97ed3a5309da4deecb6b5fcce581aa
---

# Jump from a question to implementation and assertions

Links pin the course commit. Tests are reading/execution entry points, not a claim that the entire upstream suite passed. See the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/00-version-and-verification|verification record]] for the executed scope.

| Question | Implementation | Test |
|---|---|---|
| Turn stages | [nanobot/agent/loop.py::AgentLoop._process_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1594) | [tests/agent/test_loop_runner_integration.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_runner_integration.py) |
| Model/tool loop | [nanobot/agent/runner.py::AgentRunner](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L141) | [tests/agent/test_runner_core.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_core.py) |
| Arguments and execution | [nanobot/agent/tools/registry.py::ToolRegistry](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L19) | [tests/agent/test_runner_tool_execution.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_tool_execution.py) |
| Prompt and message boundaries | [nanobot/agent/context.py::ContextBuilder](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L89) | [tests/agent/test_context_builder.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_context_builder.py) |
| History and atomic storage | [nanobot/session/manager.py::SessionManager](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L1644) | [tests/agent/test_session_atomic.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_session_atomic.py) |
| Compaction and memory | [nanobot/agent/memory.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/memory.py) | [tests/agent/test_memory_store.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_memory_store.py) |
| Goal state and continuation | [nanobot/session/turn_continuation.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/turn_continuation.py) | [tests/session/test_turn_continuation.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/session/test_turn_continuation.py) |
| Cron persistence | [nanobot/cron/service.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cron/service.py) | [tests/cron/test_cron_persistence.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/cron/test_cron_persistence.py) |
| Local triggers and restart | [nanobot/session/recovery.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/recovery.py) | [tests/session/test_recovery.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/session/test_recovery.py) |
| Subagent lifecycle | [nanobot/agent/subagent.py::SubagentManager](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/subagent.py#L93) | [tests/agent/test_subagent_lifecycle.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_subagent_lifecycle.py) |
| Provider retries | [nanobot/providers/base.py::LLMProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L623) | [tests/providers/test_provider_retry.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/providers/test_provider_retry.py) |
| Model fallback | [nanobot/providers/fallback_provider.py::FallbackProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/fallback_provider.py#L102) | [tests/agent/test_runner_fallback.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_fallback.py) |
| HTTP parsing | [nanobot/api/server.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py) | [tests/test_openai_api.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/test_openai_api.py) |
| Streaming SDK | [nanobot/sdk/runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/runtime.py) | [tests/test_sdk_streaming.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/test_sdk_streaming.py) |
| Channels | [nanobot/channels/plugin.py::ChannelPlugin](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/plugin.py#L23) | [tests/channels/test_channel_plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/channels/test_channel_plugins.py) |
| Skill context | [nanobot/agent/skills.py::SkillsLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L51) | [tests/agent/test_skills_loader.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_skills_loader.py) |
| Tool plugins | [nanobot/agent/tools/loader.py::ToolLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/loader.py#L26) | [tests/agent/test_tool_loader_entrypoints.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_tool_loader_entrypoints.py) |
| Agent Plugins | [nanobot/agent/plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/plugins.py) | [tests/agent/test_agent_plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_agent_plugins.py) |
| MCP connections | [nanobot/agent/tools/mcp.py::MCPProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/mcp.py#L1346) | [tests/agent/test_mcp_connection.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_mcp_connection.py) |
| Workspace boundaries | [nanobot/security/workspace_access.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/security/workspace_access.py) | [tests/security/test_workspace_policy.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/security/test_workspace_policy.py) |
| Network access | [nanobot/security/network.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/security/network.py) | [tests/security/test_security_network.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/security/test_security_network.py) |

Run one file with `python -m pytest -q (Join-Path $nbSource "tests/agent/test_runner_core.py")`. Install pytest-asyncio and aiohttp where required, as in setup. Some upstream tests use default config paths; use a disposable user or temporary configuration rather than a production instance. Inspect fixtures and monkeypatches for credentials and side effects first.

After finding a function, inspect callers instead of inferring behavior from its name. For example, process_direct and bus `_dispatch` have different concurrency gates; select tests for the actual path.
