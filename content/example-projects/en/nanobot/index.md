---
title: "nanobot source learning roadmap"
aliases:
  - nanobot learning EN
  - nanobot source learning
tags:
  - nanobot
  - agent-development
  - source-code-study
lang: en
translation_key: "examples/nanobot/index.md"
translation_route: zh-CN/examples/nanobot
translation_default_route: zh-CN/examples/nanobot
site_page: example-library


content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 5144d76b1687451166738653d3665a9d07886a23496bbed89061c4ebe246a307
---

# Learn nanobot source: from one message to a maintainable extension

Basic Python is enough to start. Run an experiment without credentials, observe how messages change, explain what happened using the real source, and finish an extension that nanobot can discover and invoke. React, MCP, deployment, and long-running work can wait.

This library targets **nanobot v0.3.5**. Chinese is the authoritative edition; English follows the same scope, sequence, and completion criteria. The [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/00-version-and-verification|version and verification record]] stores release, commit, download checksums, and the limits of the checks actually performed. This supplemental project is outside formal course progress.

## Start here

Read [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/01-python-and-asyncio-minimum|just enough asyncio]] and [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/02-llm-messages-streaming-and-tool-calling|messages and tool calling]], then install the pinned version using [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/00-index|environment setup]]. You can complete the entire core path without an API key.

1. **[[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/00-index|Learn the minimum prerequisites]].** Run the cancellation cleanup example. Move on when you can explain coroutine, Task, await, and cleanup after cancellation.
2. **[[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/03-source-tree-and-reading-order|Build a source map]].** Run plain. Move on when you can identify the responsibilities of the entry point, Loop, Runner, Provider, Tool, and Session.
3. **[[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/00-index|Trace one turn]].** Run tool and invalid. Move on when you can diagram two model requests and the intervening tool result, and explain the call ID.
4. **[[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/01-session-files-and-replay-boundaries|Separate history, context, and memory]].** Run session. Move on when you can compare disk records, replay history, and the actual model request, and explain their differences.
5. **[[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/06-engineering-and-security/01-asyncio-concurrency-cancellation-and-cleanup|Debug cancellation and retries]].** Run cancel, retry, and stream. Move on when you can identify task ownership, cancellation propagation, cleanup points, and retry layers.
6. **[[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/01-add-a-tool|Build a read-only Tool]] and complete the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/05-build-a-read-only-tool-plugin|plugin lab]].** Finish the main path with passing evidence for schema, invalid inputs, discovery/registration, and real Runner execution.

Predict, run, then explain discrepancies. Reading a page is not a completion criterion. Use the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/03-source-reading-and-debugging-minimum|source reading and debugging guide]] when you need debugger instructions.

## Architecture at a glance

```mermaid
flowchart LR
    Entry[CLI / SDK / API / Channel] --> Loop[AgentLoop: one turn]
    Loop --> Context[ContextBuilder: assemble context]
    Loop --> Runner[AgentRunner: model-tool loop]
    Runner --> Provider[Provider: model protocol adapter]
    Provider --> Runner
    Runner --> Tools[ToolRegistry: validate and execute]
    Tools --> Runner
    Loop --> Session[Session: persist and replay]
    Loop --> Output[Responses and runtime events]
```

The diagram shows responsibilities. Gateway channels usually enter through MessageBus; `process_direct()` enters turn processing directly. Do not assume every entry uses a queue. One turn can make several model requests, or end early through a command.

## Choose deeper material when you need it

- Explain remembering and forgetting: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/04-state-and-long-running-work/00-index|state, compaction, Memory, and Dream]].
- Run background work or delegate: Goal, Cron, Heartbeat, and Subagent in the same section; first understand their separate triggers and lifecycles.
- Connect a chat platform, HTTP client, or browser: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/05-runtime-surfaces/00-index|runtime surfaces]]. Frontend development is not a prerequisite for understanding the core.
- Change source reliably: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/06-engineering-and-security/00-index|engineering, security, and packaging]] and [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/00-index|extension choices]].
- Look up a field or failure: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/90-quick-reference/00-index|quick reference]].
- Check your understanding: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/00-index|progressive exercises]], including offline work, optional live API observations, and a capstone design review.

## Evidence and conventions

Implementation claims follow the pinned commit. Each technical page links to relevant definitions and tests. General principles are identified as independent of nanobot. A design interpretation explains the implementation without claiming to state the maintainers' intent. Unconfirmed claims and unrun experiments are recorded explicitly; expected output is not reported as observed output.

The maintained sources are `content/example-projects/zh-CN/nanobot/` and `en/nanobot/`. The site uses `examples/nanobot/` routes; Obsidian links point to real vault paths. Clone upstream into your own learning directory; teaching code lives in this library's `examples/`, and the website does not publish a source mirror. Commands primarily target PowerShell 7; Python experiments also work on Linux/macOS.

## Teaching resources

Download into one examples folder: [offline experiments](examples/offline_lab.py), [Skill comparisons](examples/skill_lab.py), [regression checks](examples/test_offline_lab.py), and [version lock](examples/version-lock.json). The advanced plugin needs its complete directory, so cloning the learning repository is recommended. Preview its [package definition](examples/text-stats-tool-plugin/pyproject.toml), [implementation](examples/text-stats-tool-plugin/nanobot_text_stats/tool.py), [contract tests](examples/text-stats-tool-plugin/tests/test_tool.py), and [Runner round trip](examples/plugin_roundtrip.py).

The [isolated upstream-test runner](examples/verify_upstream.py) supports core and boundaries groups. Maintainers also use .website's check:nanobot for bilingual content, resource parity, and pinned source references.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [docs/architecture.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/architecture.md)
- [nanobot/agent/loop.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py)
- [LICENSE](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/LICENSE)
