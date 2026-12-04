---
title: "Build a read-only Tool plugin"
tags:
  - nanobot
  - source-practice
  - Tool
  - Plugin
lang: en
translation_key: "examples/nanobot/08-源码实践/05-实现一个只读Tool插件.md"
translation_route: zh-CN/examples/nanobot/08-源码实践/05-实现一个只读Tool插件
translation_default_route: zh-CN/examples/nanobot/08-源码实践/05-实现一个只读Tool插件
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: ace2895aa9d30eed1656bd659cd1183e526e2ab9692436b11a27e36d3351ba0c
---

# Lab 5: install, discover, and change a complete Tool

Use the dedicated environment and confirm nanobot-ai=0.3.5. The package is under examples; installation changes only the learning environment.

```powershell
$nbPlugin = Join-Path $nbExamples "text-stats-tool-plugin"
python -m pip install -e "$nbPlugin[test]"
python -m pytest -q (Join-Path $nbPlugin "tests")
python (Join-Path $nbExamples "plugin_roundtrip.py")
```

Six tests cover schema, read-only/concurrency declarations, deterministic statistics, string bounds, Registry rejection without execution, and installed entry-point discovery through the real Loader. roundtrip uses a fake Provider to request text_stats while the real Runner executes it and injects the stats-1 result into the second request. Expect characters=3, lines=2, non_whitespace_characters=2, and requests=2. No live API is used; dependency installation requires network access.

**Make one change:** add words, defining it as `len(text.split())`, whitespace splitting rather than Chinese segmentation. Add tests for repeated whitespace and Chinese text without spaces, update the description, then run the existing six tests, new cases, and roundtrip. Update roundtrip's exact result assertion too. Explain why an output field does not change input schema; an input option would require schema, rejection, and test changes.

Design negative cases: missing text, empty string, 20001 characters, and extra fields must reject with execution count zero; exactly 20000 must succeed. read_only is a promise. This implementation performs no file/network operations; adding cache writes would require reassessing concurrency_safe and errors. The extension page explains entry-point identity versus callable tool name.

**Acceptance:** existing contracts pass, your statistic change has meaningful passing boundary tests, installed discovery succeeds, and a complete Runner round trip passes. An import or screenshot is insufficient. Live model selection is optional and not guaranteed by configuration. Uninstall with `python -m pip uninstall nanobot-text-stats-tool` when finished; keep knowledge-base resources intact.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/loader.py::ToolLoader.load](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/loader.py#L92)
- [nanobot/agent/tools/registry.py::ToolRegistry.execute](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/registry.py#L187)
- [nanobot/agent/runner.py::AgentRunner](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L141)
