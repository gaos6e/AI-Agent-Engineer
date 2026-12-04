---
title: "nanobot troubleshooting table"
tags:
  - nanobot
  - debugging
  - troubleshooting
lang: en
translation_key: "examples/nanobot/90-速查参考/05-故障定位表.md"
translation_route: zh-CN/examples/nanobot/90-速查参考/05-故障定位表
translation_default_route: zh-CN/examples/nanobot/90-速查参考/05-故障定位表
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 20033b4e91f239885fed316faf9b6ce533bdf52030de0e33407cd4d760187389
---

# Start with the earliest verifiable layer

Record version, entry point, config, workspace, project, SessionKey, and sanitized failure time. Locate evidence for that Turn before changing settings; change one variable at a time.

| Symptom | First check | Next evidence |
|---|---|---|
| ModuleNotFoundError or missing symbol | Python, pip, editable import, v0.3.5 | nanobot.__file__ and source path; avoid old tutorial objects |
| DeepSeek authentication still fails | Same config, environment references, provider, key/quota | HTTP error and sanitized model; status is not online success |
| No tool invocation | Registry definitions, enabled state, description, finish_reason | Response and should_execute_tools; correct text does not establish invocation |
| Invalid arguments followed by another request | Schema, prepare_call, tool result | Error injection and execution count; may be normal feedback |
| A session forgets a number | Effective key, instance path, history/summary watermark | Second request and disk Session before blaming Memory |
| JSONL record absent from model input | Metadata, hidden markers, summary boundaries | Actual get_history and build_transcript |
| Processes survive stop | Task owner, awaited cancellation, finally, process tree | Exit and port release; Windows Job Objects differ from sandboxing |
| Different sessions appear serialized | Session lock, entry gate, global config, provider limits | Compare _dispatch and process_direct |
| Duplicated text or premature end | stream_id, segment/Turn end, reply suppression | Hook sequence and interface projection before UI cache changes |
| Repeated 429 failures | Rate limit versus quota, Retry-After, retry mode | Provider error metadata rather than unlimited retries |
| No fallback | Candidate presets, failure class, construction | Actual TurnModelUpdated and candidate errors; not every failure switches |
| Missing MCP tools | Command/url, dependencies, enabledTools, lifecycle | Registration and logs, Windows command resolution |
| Skill file exists but body absent | Summary versus always/explicit $, disabled/dependencies/precedence | explicit_skills block and actual request |
| External Channel plugin not discovered | v0.3.5 repository-package contract | Manifest discovery; nanobot.channels entry points removed |
| Cron/Goal does not resume after restart | Active Gateway, recovery state, trigger/delivery setup | Persisted records and internal messages; one-shot CLI is not a scheduler |
| WebUI loads but chat fails | WebSocket reachability/authentication, backend readiness, session | Browser WS frames and Gateway logs; cached page proves no connection |
| exec remains available under restrictions | Enforced WorkspaceSandboxStatus, backend, read-only mounts | Security tests/runtime status beyond the restrict flag |

Keep a minimal command, expected/observed behavior, responsible stage, pinned function, and open questions. Use scripted cases for core flow and live requests for service/platform behavior. This table orders investigation; evidence determines the cause.
