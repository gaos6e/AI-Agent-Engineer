---
title: "Integrate MCP"
tags:
  - nanobot
  - MCP
  - extension-development
lang: en
translation_key: "examples/nanobot/07-扩展开发/03-接入MCP.md"
translation_route: zh-CN/examples/nanobot/07-扩展开发/03-接入MCP
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/03-接入MCP

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 27c555d378a3888d36cf1e564073657bf47db21aaaed3b43ae6eb201d77f6620
---

# MCP: connect external capabilities to Registry

MCP and LLM Providers solve different problems. MCP discovers and invokes tools, resources, and prompts; an LLM Provider requests a model. Despite its name, MCPProvider owns connection and registration lifecycles rather than implementing LLMProvider.

Configure servers under `tools.mcpServers`, using command/args/env/cwd for stdio or url/type/headers for remote transports. Supported types are stdio, sse, and streamableHttp; omitted types are inferred. On Windows, check executable resolution with `Get-Command`. args is an argument array: do not place a whole shell command in command. A stdio server's stdout carries the protocol; ordinary logs belong on stderr.

The composition root creates MCPProvider, connects it, and registers wrappers in the same ToolRegistry passed to AgentLoop, then calls aclose on exit. `AgentLoop.from_config` does not assume MCP ownership. The owner must handle partial connection failure and cancellation. Underlying connections use long-lived owner tasks to avoid cleanup errors from exiting transport contexts in a different Task.

Model-facing names resemble `mcp_<server>_<tool>`, with special characters sanitized. `enabledTools=["*"]` exposes tools, resources, and prompts. A restricted list registers only the listed tools and disables resources/prompts; it accepts raw or wrapped tool names. `toolTimeout` defaults to 30 seconds and bounds tool calls, separately from model stream idle timeout.

**Begin without paid calls:** select one connection test each for registration, filtering, and cancellation cleanup. Use a temporary server exposing only a read-only echo, with no network. Inspect wrapper names in Registry, exercise valid/invalid arguments, and check that timeout releases connections and subprocesses. Remote services, OAuth, and real side effects belong to a second stage. This course does not claim a verified external server or authorization flow.

Read config → connect_mcp_servers → MCPToolWrapper → MCPProvider shutdown. Verify behavior even when a remote tool claims to be read-only; workspace restrictions do not automatically sandbox an independent MCP process.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/mcp.py::connect_mcp_servers](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/mcp.py#L1000)
- [nanobot/agent/tools/mcp.py::MCPToolWrapper](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/mcp.py#L595)
- [nanobot/agent/tools/mcp.py::MCPProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/mcp.py#L1346)
- [nanobot/config/schema.py::MCPServerConfig](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/schema.py#L362)
- [tests/agent/test_mcp_connection.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_mcp_connection.py)
