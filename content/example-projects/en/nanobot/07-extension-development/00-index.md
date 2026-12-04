---
title: "Extension development"
tags:
  - nanobot
  - extension-development
  - Tool
  - Skill
  - MCP
lang: en
translation_key: "examples/nanobot/07-扩展开发/00-扩展开发导航.md"
translation_route: zh-CN/examples/nanobot/07-扩展开发/00-扩展开发导航
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/00-扩展开发导航

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 76829ee6508b484e490a7a2aa5f484a6029473c0d7a0c625fe1173ab05596736
---

# Start with a small extension

Entry requirement: finish a Tool Turn and explain its schema, tool result, and second model request. Choose the extension boundary before coding; a live model is not required for initial verification.

| Need | First choice | Establish first |
|---|---|---|
| Add a callable local capability | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/01-add-a-tool\|Tool]] | Discovery, rejected arguments, results, cancellation |
| Teach a workflow using existing capabilities | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/02-add-a-skill\|Skill]] | Instructions reach context, beyond file existence |
| Connect an external capability service | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/03-integrate-mcp\|MCP]] | Handshake, filtering, timeout, connection cleanup |
| Add a model protocol or provider | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/04-add-a-provider\|Provider]] | Normalize requests and responses independently of brand names |
| Connect a chat platform | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/05-add-a-channel\|Channel]] | Package discovery, authorization, delivery, shutdown |
| Extend an interaction surface | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/06-command-api-sdk-and-webui-extension-boundaries\|Commands and interfaces]] | Reuse business logic and preserve authentication boundaries |
| Distribute Skills/MCP or use CLI applications | [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/07-cli-apps-and-agent-plugins\|Agent Plugin / CLI App]] | Check installation, activation, and execution rights separately |

The [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/05-build-a-read-only-tool-plugin|text_stats plugin lab]] is the recommended first complete extension. Providers, Channels, and WebUI are optional deeper branches. Write fake or loopback tests before using platform credentials. Importing a class is only the start: constrain input, expose normal behavior and failures, and release resources on exit.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/loader.py::ToolLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/loader.py#L26)
- [docs/channel-package-guide.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/channel-package-guide.md)
- [nanobot/agent/plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/plugins.py)
