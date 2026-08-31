---
title: "nanobot source and test index"
tags:
  - nanobot
  - source-index
  - testing
lang: en
translation_key: "examples/nanobot/90-速查参考/02-源码与测试索引.md"
translation_source_hash: 3bdfe6796bfc90d2b04d2d3b3a4a621f50c01e7fd5c153ba585fa14eeee81bbf
translation_route: zh-CN/examples/nanobot/90-速查参考/02-源码与测试索引
translation_default_route: zh-CN/examples/nanobot/90-速查参考/02-源码与测试索引
---

# nanobot source and test index

This index is organized by learning question, not by mechanically listing directories. Paths are relative to `example/nanobot/code-EN`.

## Entry points and the core Turn

| Question | Source anchor | Tests to read first | Explanation |
|---|---|---|---|
| How does CLI start one chat request? | `nanobot/cli/commands.py::agent` | `tests/cli/test_commands.py` | [[examples/nanobot/02-runtime-and-source-map/02-five-entry-points-and-runtime-boundaries\|Five entry points and runtime boundaries]] |
| How does Gateway assemble persistent services? | `nanobot/cli/gateway.py`, `nanobot/gateway/runtime.py` | `tests/gateway/test_runtime.py`, `tests/cli/test_gateway_commands.py` | [[examples/nanobot/05-runtime-surfaces/01-channels-and-gateway\|Channels and Gateway]] |
| How does the HTTP API enter the Agent? | `nanobot/api/server.py::create_app`, `handle_chat_completions` | `tests/test_openai_api.py`, `tests/test_api_stream.py` | [[examples/nanobot/05-runtime-surfaces/02-http-api-and-python-sdk\|HTTP API and Python SDK]] |
| How does the Python SDK construct a runtime? | `nanobot/nanobot.py::Nanobot`, `nanobot/sdk/runtime.py` | `tests/test_nanobot_facade.py` | Same as above |
| How does WebSocket receive and send? | `nanobot/channels/websocket.py::WebSocketChannel` | `tests/channels/test_websocket_integration.py` | [[examples/nanobot/05-runtime-surfaces/03-websocket-and-webui\|WebSocket and WebUI]] |
| How does one Turn advance through states? | `nanobot/agent/loop.py::AgentLoop._process_message` | `tests/agent/test_loop_runner_integration.py`, `test_loop_save_turn.py` | [[examples/nanobot/03-one-turn/02-agentloop-state-machine\|AgentLoop state machine]] |
| How does the model–Tool loop end? | `nanobot/agent/runner.py::AgentRunner.run` | `tests/agent/test_runner_core.py`, `test_runner_tool_execution.py` | [[examples/nanobot/03-one-turn/04-agentrunner-model-tool-loop\|AgentRunner's model–Tool loop]] |
| How are the system prompt and history assembled? | `nanobot/agent/context.py::ContextBuilder` | `tests/agent/test_context_builder.py`, `test_context_prompt_cache.py` | [[examples/nanobot/03-one-turn/03-contextbuilder-and-model-context\|ContextBuilder and model context]] |

## Messages, events, and state

| Question | Source anchor | Tests to read first | Explanation |
|---|---|---|---|
| Which fields belong to inbound and outbound messages? | `nanobot/bus/events.py` | `tests/bus/`, Channel tests | [[examples/nanobot/03-one-turn/01-messages-session-keys-and-entry-points\|Messages, Session keys, and entry points]] |
| How are messages queued? | `nanobot/bus/queue.py::MessageBus` | adjacent AgentLoop and Channel integration tests | Same as above |
| What exact Runtime Event types exist? | `nanobot/bus/runtime_events.py` | `tests/bus/test_runtime_events.py` | [[examples/nanobot/03-one-turn/07-persistence-response-and-runtime-events\|Persistence, response, and Runtime Events]] |
| How are Sessions saved, loaded, and locked? | `nanobot/session/manager.py::SessionManager` | `tests/agent/test_session_atomic.py`, `test_session_manager_history.py` | [[examples/nanobot/04-state-and-long-running-work/01-session-files-and-replay-boundaries\|Session files and replay boundaries]] |
| How are Session keys normalized? | `nanobot/session/keys.py` | `tests/agent/test_unified_session.py` | [[examples/nanobot/03-one-turn/01-messages-session-keys-and-entry-points\|Messages, Session keys, and entry points]] |
| When is history compacted? | `nanobot/agent/memory.py::Consolidator`, `nanobot/agent/autocompact.py` | `tests/agent/test_auto_compact.py`, `test_consolidator.py` | [[examples/nanobot/04-state-and-long-running-work/02-compaction-memory-and-dream\|Compaction, Memory, and Dream]] |
| How does a persistent Goal continue? | `nanobot/session/goal_state.py`, `turn_continuation.py` | `tests/agent/test_runner_goal_continue.py`, `test_loop_goal_wall_timeout.py` | [[examples/nanobot/04-state-and-long-running-work/03-goals-and-continuations\|Goals and Continuations]] |
| How are Subagents created and cleaned up? | `nanobot/agent/subagent.py`, `agent/tools/spawn.py` | `tests/agent/test_subagent_lifecycle.py` | [[examples/nanobot/04-state-and-long-running-work/05-subagent-lifecycle\|Subagent lifecycle]] |

## Providers, Tools, and extensions

| Question | Source anchor | Tests to read first | Explanation |
|---|---|---|---|
| What is the unified Provider contract? | `nanobot/providers/base.py::LLMProvider` | `tests/providers/` | [[examples/nanobot/05-runtime-surfaces/04-provider-resolution-and-fallback\|Provider resolution and fallback]] |
| How is a Provider selected and instantiated? | `nanobot/providers/registry.py`, `factory.py` | `tests/cli/test_commands.py`, `tests/agent/test_runtime_refresh.py` | Same as above |
| How is fallback chained? | `nanobot/providers/fallback_provider.py` | `tests/agent/test_runner_fallback.py` | Same as above |
| What is the Tool contract? | `nanobot/agent/tools/base.py::Tool` | `tests/tools/test_tool_validation.py` | [[examples/nanobot/07-extension-development/01-add-a-tool\|Add a Tool]] |
| How are Tools registered, validated, and executed? | `nanobot/agent/tools/registry.py::ToolRegistry` | `tests/agent/test_runner_tool_execution.py` | [[examples/nanobot/03-one-turn/05-tool-registration-validation-and-execution\|Tool registration, validation, and execution]] |
| How are external Tool plugins discovered? | `nanobot/agent/tools/loader.py` | `tests/agent/test_tool_loader_entrypoints.py`, `test_tool_loader_scopes.py` | [[examples/nanobot/07-extension-development/01-add-a-tool\|Add a Tool]] |
| How are Skills discovered and filtered? | `nanobot/agent/skills.py::SkillsLoader` | `tests/agent/test_skills_loader.py` | [[examples/nanobot/07-extension-development/02-add-a-skill\|Add a Skill]] |
| How does MCP connect and wrap Tools? | `nanobot/agent/tools/mcp.py` | `tests/agent/test_mcp_connection.py`, `test_mcp_transient_retry.py` | [[examples/nanobot/07-extension-development/03-integrate-mcp\|Integrate MCP]] |
| How are Channels discovered? | `nanobot/channels/registry.py` | `tests/channels/test_channel_plugins.py` | [[examples/nanobot/07-extension-development/05-add-a-channel\|Add a Channel]] |
| How do Channels share outbound delivery? | `nanobot/channels/base.py`, `manager.py` | `tests/channels/test_base_channel.py`, `test_channel_manager_delta_coalescing.py` | [[examples/nanobot/05-runtime-surfaces/01-channels-and-gateway\|Channels and Gateway]] |

## Automation, engineering, and security

| Question | Source anchor | Tests to read first | Explanation |
|---|---|---|---|
| How does Cron persist and trigger jobs? | `nanobot/cron/service.py`, `types.py` | `tests/cron/` | [[examples/nanobot/04-state-and-long-running-work/04-cron-and-heartbeat\|Cron and Heartbeat]] |
| How does Heartbeat connect to Cron? | heartbeat-job assembly in `nanobot/cli/commands.py`, `nanobot/cron/service.py` | `tests/agent/test_loop_cron_timezone.py`, adjacent Cron tests | Same as above |
| How is context protected after cancellation? | `nanobot/agent/runner.py::_emit_checkpoint`, `nanobot/agent/loop.py::_restore_runtime_checkpoint` | `tests/agent/test_task_cancel.py`, `test_stop_preserves_context.py` | [[examples/nanobot/06-engineering-and-security/01-asyncio-concurrency-cancellation-and-cleanup\|asyncio concurrency, cancellation, and cleanup]] |
| How are workspace paths restricted? | `nanobot/security/workspace_policy.py`, `workspace_access.py` | `tests/agent/test_workspace_scope.py`, `tests/security/` | [[examples/nanobot/06-engineering-and-security/04-workspace-shell-and-ssrf-security-boundaries\|Workspace, shell, and SSRF security boundaries]] |
| How is SSRF evaluated? | `nanobot/security/network.py` | `tests/security/` and web Tool tests | Same as above |
| How is WebUI packaged into Python? | `pyproject.toml`, `webui/`, build scripts | packaging and build tests | [[examples/nanobot/06-engineering-and-security/05-packaging-webui-build-and-cross-platform\|Packaging, WebUI build, and cross-platform behavior]] |

> [!tip] Read the test name before the test body
> A test name often states the behavior maintainers intend to preserve. Read its fixtures, triggering action, and assertions before returning to the implementation; this greatly reduces guesswork based on function names.

## Index boundaries

- This page does not enumerate every Provider, Channel, or configuration field; use the official documentation for complete lists.
- If tests are reorganized, inspect the current `tests/` tree with `rg --files tests`.
- “Adjacent tests” means the behavior may span multiple test layers; one file alone may not prove every boundary.

Return to [[examples/nanobot/90-quick-reference/00-index|Quick reference]].
