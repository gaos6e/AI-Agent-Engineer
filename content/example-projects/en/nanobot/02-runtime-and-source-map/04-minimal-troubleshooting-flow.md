---
title: "Minimal troubleshooting flow"
tags:
  - nanobot
  - debugging
  - troubleshooting
lang: en
translation_key: "examples/nanobot/02-运行与源码地图/04-最小故障定位流程.md"
translation_route: zh-CN/examples/nanobot/02-运行与源码地图/04-最小故障定位流程
translation_default_route: zh-CN/examples/nanobot/02-运行与源码地图/04-最小故障定位流程


content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 4ef0cc891afa7f2cb30f5d9a6d9cdf685e2bf3d9e9540a340d35ef5b73e9f837
---

# Minimal troubleshooting: add one variable at a time

Reproduce plain before adding tools, a live Provider, and the final entry surface. Record version, instance, session key, the last successful stage, and the next failing layer. Offline and online checks establish different facts.

| Layer | Check | What passing establishes |
| --- | --- | --- |
| Interpreter/install | `python -m nanobot --version`, print `nanobot.__file__` | Expected package and source are imported |
| Local core | plain, tool, invalid | Core contracts work with a scripted Provider |
| Configuration | `status --config ... --workspace ...` | Configuration/routing readiness; no model call |
| Live model | Explicit single-message agent request | This account and model currently respond |
| Tool path | Actual call ID, result, second request | Execution and feedback occurred |
| Surface | Same configuration through SDK/API/Channel | Adaptation and delivery in the added surface |

Turn stage logs use `restore/compact/command/build/run/save/respond`. A run-stage wait may mean a model request, retry backoff, a tool, or a Subagent. Persistence success does not guarantee Channel delivery.

For browser connection failures, inspect Gateway and WebSocket Channel before changing the model. For missing workspace Session files, check the newer config-directory Session namespace. See the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/90-quick-reference/05-troubleshooting-table|troubleshooting table]] for more branches.

**Exercise:** change invalid's empty text into valid input, altering only that variable. Explain the difference using request count and tool result. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/00-index|the core turn]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/loop.py::AgentLoop._run_turn_stage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1689)
- [nanobot/cli/commands.py::status](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/commands.py#L667)
- [docs/troubleshooting.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/troubleshooting.md)
