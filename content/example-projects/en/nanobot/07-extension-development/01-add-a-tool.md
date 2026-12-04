---
title: "Add a Tool"
tags:
  - nanobot
  - Tool
  - extension-development
lang: en
translation_key: "examples/nanobot/07-扩展开发/01-新增Tool.md"
translation_route: zh-CN/examples/nanobot/07-扩展开发/01-新增Tool
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/01-新增Tool

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 0643965a6e7f727af4a2dcaaeaf06f361013bf7dc3252e8bf1ea8801310bbce3
---

# Tools: from contract to registration

A tool has three layers: the model-facing `name/description/parameters`, Registry argument processing, and the business behavior of `execute`. Descriptions guide selection, schemas constrain input, and implementations must still enforce resource permissions and business rules. A schema cannot contain shell, network, or file side effects.

The independently written teaching package is `examples/text-stats-tool-plugin`. `TextStatsTool` measures the supplied string: characters use Python `len`, rather than tokens or display width; whitespace uses `str.isspace`; lines use `splitlines`. Read `pyproject.toml`, `nanobot_text_stats/__init__.py`, `tool.py`, and `tests/test_tool.py` first.

The installed Python distribution exposes a `nanobot.tools` entry point. Its key, `text-stats`, identifies the discovered plugin; the class's `text_stats` is the callable model-facing name. ToolLoader also scans built-ins, checks scope, `enabled(ctx)`, and `create(ctx)`, then registers tools. A plugin cannot replace a built-in name loaded in that pass; other collisions warn and may overwrite. Direct `registry.register()` behavior does not stand in for Loader collision rules.

`read_only=True` declares the author's intended behavior. Default `concurrency_safe` depends on read_only and exclusive; it does not prove thread safety. Avoid this declaration for hidden writes, shared mutable state, or unsafe clients. Dependency-bearing tools can override `create(ctx)` to obtain capabilities from ToolContext. Request identity belongs in RequestContext rather than an arbitrarily mutated field on an instance shared across sessions.

Registry processes and validates arguments before executing. Prove that invalid input never reaches the implementation. Ordinary exceptions become tool errors; cancellation propagates. New tools can return `ToolResult.error(...)` explicitly. The external-plugin compatibility wrapper also recognizes legacy `Error:` strings as failures, so normal output should avoid that prefix.

**Implementation order:** business tests → positive and negative Registry cases → installed entry point through the real Loader → complete tool_call round trip with a scripted Provider. The [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/05-build-a-read-only-tool-plugin|lab]] supplies commands and acceptance checks. Live model selection is an additional experiment and cannot replace those four steps.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/base.py::Tool](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/base.py#L159)
- [nanobot/agent/tools/loader.py::ToolLoader.load](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/loader.py#L92)
- [nanobot/agent/tools/registry.py::ToolRegistry](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L19)
- [tests/agent/test_tool_loader_entrypoints.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_tool_loader_entrypoints.py)
