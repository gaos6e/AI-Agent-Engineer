---
title: "Complete your first request with DeepSeek"
tags:
  - nanobot
  - DeepSeek
  - runtime
lang: en
translation_key: "examples/nanobot/02-运行与源码地图/01-使用DeepSeek完成第一次请求.md"
translation_route: zh-CN/examples/nanobot/02-运行与源码地图/01-使用DeepSeek完成第一次请求
translation_default_route: zh-CN/examples/nanobot/02-运行与源码地图/01-使用DeepSeek完成第一次请求



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: d7fbedbc04d63b6d301dbf83653daf45de15a601aaa3be3790bf8f8ed0785637
---

# Optional online branch: observe a real DeepSeek request

Complete [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/00-index|offline setup]] first. This branch needs a valid DeepSeek API key, available credit, and network access, and incurs model charges. It verifies online integration and is not a prerequisite for the core path. No credentialed request was run during this maintenance.

## Isolate configuration and workspace

```powershell
$nbInstance = Join-Path $nbLab "instance"
$nbConfig = Join-Path $nbInstance "config.json"
$nbWorkspace = Join-Path $nbInstance "workspace"
python -m nanobot onboard --refresh --config $nbConfig --workspace $nbWorkspace
$env:DEEPSEEK_API_KEY = Read-Host "DeepSeek API key" -MaskInput
```

PowerShell 7's `-MaskInput` avoids putting the key into command history. Do not commit keys or screenshots of full configuration. `onboard --refresh` initializes or refreshes non-interactively while preserving existing values. Open `$nbConfig` and merge these fields without removing other generated settings.

```json
{
  "providers": {"deepseek": {"apiKey": "${DEEPSEEK_API_KEY}"}},
  "modelPresets": {
    "learning": {
      "provider": "deepseek",
      "model": "deepseek-flash",
      "reasoningEffort": "none"
    }
  },
  "agents": {"defaults": {"modelPreset": "learning"}},
  "tools": {"restrictToWorkspace": true}
}
```

The loader resolves `${DEEPSEEK_API_KEY}` in memory and reports missing variables. This example does not persist the environment variable. Explicit provider and model selection separates routing from protocol adaptation. `restrictToWorkspace` defines a file boundary; it does not establish an operating-system shell sandbox.

## Model names and nanobot releases have separate baselines

The [DeepSeek first-call page](https://api-docs.deepseek.com/), checked on 2026-10-01, recommends `deepseek-flash`. It says the legacy `deepseek-v4-flash` name remains accepted but maps to the newer Flash service. A model catalog in pinned nanobot source does not establish the provider's current served model. This example uses the current official name; check official documentation and account access before choosing another model.

nanobot v0.3.5 registers DeepSeek with the `openai_compat` backend and `https://api.deepseek.com`, including generic configuration and provider-specific parameter conversion. `reasoningEffort: none` selects non-thinking behavior for this example; that meaning is not universal across Providers. See the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/05-runtime-surfaces/04-provider-resolution-and-fallback|Provider reference]] for protocol selection, reasoning, and Responses details.

## Inspect, then request

```powershell
python -m nanobot status --config $nbConfig --workspace $nbWorkspace
python -m nanobot agent --config $nbConfig --workspace $nbWorkspace --logs --message "Reply with one short sentence."
```

In this version, `status` accepts instance paths and checks configuration/readiness **without calling the model**. A successful live check returns nonempty text without authentication or routing errors and produces an identifiable turn in the same instance's Session. Exact wording is not a success criterion; format, latency, and phrasing can vary.

Start interactive `agent` with the same paths. Ask it to remember 37, then ask for the number. This observes Session history, not long-term Memory. Create `$nbWorkspace/hello.txt` and ask it to read the file. Require an observed tool call and returned result; a coincidentally correct answer is insufficient evidence.

Diagnose failures in this order: imported version, instance paths, environment-variable presence, preset/provider/model, and HTTP error. 401/402 usually indicate authentication/credit. Distinguish rate-limit and quota semantics in 429 errors. Increasing retries cannot repair configuration. Refer to [DeepSeek error codes](https://api-docs.deepseek.com/quick_start/error_codes).

**Completion evidence:** a redacted record of model selection, live response, tool invocation, and Session location. If only status succeeds, record “configuration checked; live request unverified.” Use `Remove-Item Env:DEEPSEEK_API_KEY` to clear the current process variable afterwards.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/config/loader.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/loader.py)
- [nanobot/config/schema.py::ModelPresetConfig](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/config/schema.py#L97)
- [nanobot/providers/registry.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/registry.py)
- [nanobot/providers/openai_compat_provider.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/openai_compat_provider.py)
- [nanobot/cli/commands.py::status](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/commands.py#L667)
