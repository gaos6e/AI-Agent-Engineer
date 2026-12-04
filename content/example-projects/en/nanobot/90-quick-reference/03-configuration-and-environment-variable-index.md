---
title: "nanobot configuration and environment-variable index"
tags:
  - nanobot
  - configuration
  - environment-variables
lang: en
translation_key: "examples/nanobot/90-速查参考/03-配置与环境变量索引.md"
translation_route: zh-CN/examples/nanobot/90-速查参考/03-配置与环境变量索引
translation_default_route: zh-CN/examples/nanobot/90-速查参考/03-配置与环境变量索引
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 4ecc8bbdfc6b87fd92281522707284c2325d0c9ed8a24d4f0e4c743b66e91e9a
---

# Configuration, commands, and paths

The default file is `.nanobot/config.json` under the user home, and the default agent workspace is `.nanobot/workspace`. Pass --config and --workspace for separate instances. `Config.bind_source_path` records instance-data ownership. Base/schema aliases bridge JSON camelCase and Python snake_case; explicit serialization_alias behavior follows model_dump.

| Common path | v0.3.5 default / purpose | Check |
|---|---|---|
| agents.defaults.model / provider | Default model id / auto | Specify provider for the lab rather than guessing resolution |
| agents.defaults.modelPreset | No named preset selected | Preset replaces relevant model settings; a session may select another |
| `modelPresets.<name>` | model required, provider auto | default name reserved; preset name is not a model id |
| maxToolIterations | 200 | Runner iterations, not a promise of 200 individual calls |
| maxToolResultChars | 16000 | Tool text limit, not token budget |
| maxConcurrentSubagents | 4 | Delegation slots, separate from entry-point concurrency |
| contextWindowTokens | 200000 | Local budget, not automatic service-limit discovery |
| providerRetryMode | standard | Read persistent mode separately; auth is not repaired indefinitely |
| disabledSkills | [] | Also inspect aliases and dependencies |
| idleCompactAfterMinutes | 15, 0 disables | Python session_ttl_minutes; compatibility aliases remain |
| unifiedSession | false | Sharing history across Channels |
| tools.restrictToWorkspace | false | Boundary intent; inspect enforced shell sandbox status |
| tools.exec.enable / timeout | true / 60 seconds, 0 unlimited | Per-call timeout has a separate maximum; cancellation differs |
| tools.my.enable / allowSet | true / false | Read status enabled, writes require opt-in |
| tools.mcpServers | {} | command/args/url/type/toolTimeout/enabledTools |
| tools.ssrfWhitelist | [] | Exemptions weaken network restrictions |
| gateway.host / port | 127.0.0.1 / 18790 | Gateway health endpoint, not WebSocket port |

Abbreviated agent fields continue under agents.defaults. Keys/base URLs belong to `providers.<name>`; platform ports and allowFrom belong to Channel manifests/configuration. Refer to the full source schema. A default model id does not establish recommendation or account availability.

| Environment setting | Meaning |
|---|---|
| NANOBOT_ with double-underscore nesting | Pydantic Settings input, such as NANOBOT_AGENTS__DEFAULTS__MODEL; complex values require JSON. Explicit config and entry-point processing affect precedence; environment does not automatically win |
| `${NAME}` placeholder | Resolved at runtime; missing variables produce config issues, while persisted files retain placeholders |
| NANOBOT_STREAM_IDLE_TIMEOUT_S | Default 90 seconds, maximum 3600; stream activity timeout, not whole-Turn duration |
| NANOBOT_MAX_CONCURRENT_REQUESTS | Global bus _dispatch gate; unset/≤0 unlimited; not a universal process_direct limit |
| PYTHONASYNCIODEBUG=1 | Python diagnostics; clear after investigation if desired |

Common commands: onboard initialization; agent (default TUI, --classic plain terminal, --message single request); status instance checks; serve HTTP API; gateway long-running runtime; webui workbench; sessions history; channels platform settings; plugins optional features; provider management; trigger local events. **Inspect each subcommand's --help** rather than assuming agent flags apply everywhere.

PowerShell sets process variables with `$env:NAME="value"` and clears with `Remove-Item Env:NAME`; Bash uses export/unset. Config changes need not alter a Turn already running: it uses a snapshot. Check the specific preset/session mechanism for activation timing.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/config/schema.py::AgentDefaults](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/schema.py#L116)
- [nanobot/config/schema.py::Config](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/schema.py#L422)
- [nanobot/config/loader.py::load_config](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/loader.py#L42)
- [nanobot/config/loader.py::resolve_config_env_vars](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/loader.py#L196)
- [nanobot/agent/tools/shell.py::ExecToolConfig](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/shell.py#L94)
- [nanobot/agent/tools/self.py::MyToolConfig](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/self.py#L30)
- [nanobot/providers/base.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py)
- [nanobot/cli/entry.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/entry.py)
