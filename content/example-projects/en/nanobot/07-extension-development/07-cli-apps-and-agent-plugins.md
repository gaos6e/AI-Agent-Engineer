---
title: "Optional reference: CLI Apps and Agent Plugins"
tags:
  - nanobot
lang: en
translation_key: "examples/nanobot/07-扩展开发/07-CLI-App与插件.md"

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: f4ff5111671dcafc2fc3451a7ef6fc695f0fb1ee7327319b764623ea09e38c59
---

# Optional reference: CLI Apps and Agent Plugins

“Plugin” does not identify a single API here. Python Tool distributions use nanobot.tools; Channels use repository-owned ChannelPlugin packages; Agent Plugins are declarative packages under workspace/plugins; CLI Apps are external command programs with integration management.

An Agent Plugin declares a standard schema and name in plugin.json, contributes skills and optional mcp.json. Discovery and activation differ: only explicitly enabled packages whose fingerprints still match contribute capabilities. Review and re-enable after package updates. Skill identities pass valid_skill_metadata; workspace Skills win name collisions. Multiple MCP servers receive namespaces, and explicit user MCP configuration wins collisions. permissions is declarative metadata, not an operating-system sandbox or universal authorization.

CLI App Manager owns catalog caches, installation records, strategies such as pip/npm, command tests, and Skill generation/migration. Successful installation establishes program availability; dependencies, login state, and account permissions need separate checks. Agent-facing CLI operations still depend on enabled tools, execution policy, and working directory. An executable on PATH is not automatically a safe tool.

Read apps/protocol.py → apps/cli/service.py → agent/tools/cli_apps.py → agent/plugins.py, moving from the App abstraction to management, model-facing operations, and activation/capability merging. Skip this page during the first main-path pass.

**Completion evidence:** trace a package from discovery to activation to Skills/context or MCP/Registry. Explain why changed content cannot reuse the previous activation marker. Use upstream agent_plugins tests with temporary files rather than downloading or executing an unknown CLI App. No external App installation or third-party login was performed for this course.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/apps/protocol.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/apps/protocol.py)
- [nanobot/apps/cli/service.py::CliAppManager](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/apps/cli/service.py#L417)
- [nanobot/agent/tools/cli_apps.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/cli_apps.py)
- [nanobot/agent/plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/plugins.py)
- [tests/agent/test_agent_plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_agent_plugins.py)
