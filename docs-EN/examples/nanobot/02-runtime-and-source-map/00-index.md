---
title: "Runtime and source map"
tags:
  - nanobot
  - runtime
  - source-map
lang: en
translation_key: "examples/nanobot/02-运行与源码地图/00-运行与源码地图.md"
translation_source_hash: e3a49cff2bb10e9a91a9bcce7ddb5488df9dbf779cb94f8560459fa60694337e
translation_route: zh-CN/examples/nanobot/02-运行与源码地图/00-运行与源码地图
translation_default_route: zh-CN/examples/nanobot/02-运行与源码地图/00-运行与源码地图
---

# Runtime and source map

This stage first makes nanobot complete a real request in an isolated learning workspace, then builds a map of the source. Do not start by reading `agent/loop.py` from the first line downward. First learn how the different entry points reach the core.

## Corresponding source

| Stage topic | Source |
|---|---|
| CLI, configuration, and first request | `nanobot/cli/commands.py`, `nanobot/config/`, `nanobot/providers/` |
| Entry-point convergence | `nanobot/agent/loop.py::AgentLoop.process_direct`, `_process_message` |
| Core execution | `nanobot/agent/runner.py`, `nanobot/agent/context.py` |
| Persistence and runtime surfaces | `nanobot/session/manager.py`, `nanobot/channels/`, `nanobot/api/`, `nanobot/sdk/`, `nanobot/webui/` |

## Learning objectives

After this stage, you should be able to:

- install nanobot from the current source snapshot;
- complete one non-interactive and one interactive request with DeepSeek;
- explain the main differences among CLI, Gateway, API, SDK, and WebUI;
- locate where each entry point eventually reaches AgentLoop;
- choose the right source starting point for a question.

## Reading order

1. [[examples/nanobot/02-runtime-and-source-map/01-first-request-with-deepseek|Complete your first request with DeepSeek]]
2. [[examples/nanobot/02-runtime-and-source-map/02-five-entry-points-and-runtime-boundaries|Five entry points and their runtime boundaries]]
3. [[examples/nanobot/02-runtime-and-source-map/03-source-tree-and-reading-order|Source tree and reading order]]
4. [[examples/nanobot/02-runtime-and-source-map/04-minimal-troubleshooting-flow|Minimal troubleshooting flow]]

## Out of scope for this stage

- Do not connect a chat platform.
- Do not configure MCP.
- Do not modify the nanobot source.
- Do not start a production deployment.
- Do not study the React WebUI in depth.
- Do not try to understand every Provider at once.

> [!tip] Why start with the CLI?
> The `nanobot agent -m` path is short and has few peripheral variables. It is the best first proof that installation, configuration, Provider, model, and workspace all work. Study Gateway, Channel, and WebUI only after the core call succeeds.

## Minimal runtime map

```mermaid
flowchart LR
    CMD["nanobot agent -m"] --> CLI["cli/commands.py::agent"]
    CLI --> CFG["Load Config"]
    CFG --> LOOP["AgentLoop.from_config"]
    LOOP --> DIRECT["AgentLoop.process_direct"]
    DIRECT --> TURN["_process_message / TurnState"]
    TURN --> RUNNER["AgentRunner.run"]
    RUNNER --> DS["DeepSeek API"]
    DS --> RUNNER
    RUNNER --> SAVE["Save Session"]
    SAVE --> CLI
```

## Choosing an entry point

| Goal | Preferred entry point |
|---|---|
| Verify configuration and model | `nanobot status`, `nanobot agent -m` |
| Multi-turn terminal conversation | `nanobot agent` |
| Long-running Channels, WebUI, and Cron | `nanobot gateway` |
| OpenAI-compatible HTTP interface | `nanobot serve` |
| Embed in a Python program | `Nanobot` SDK |
| Browser interaction | WebSocket Channel + Gateway + WebUI |

## Next step

Begin with [[examples/nanobot/02-runtime-and-source-map/01-first-request-with-deepseek|Complete your first request with DeepSeek]].
