---
title: "Runtime and source map"
tags:
  - nanobot
  - runtime
  - source-map
lang: en
translation_key: "examples/nanobot/02-运行与源码地图/00-运行与源码地图.md"
translation_route: zh-CN/examples/nanobot/02-运行与源码地图/00-运行与源码地图
translation_default_route: zh-CN/examples/nanobot/02-运行与源码地图/00-运行与源码地图



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 56b305c3ca4d2e6e98bc2b092ada7922454520714c9af20cfd829829255936f0
---

# Environment setup: run an offline experiment first

Git and package installation require downloads, but **the experiments themselves need no API key and make no live API calls**. Keep upstream in your own learning directory; do not copy the full repository into this knowledge base. If the target directory already exists, inspect it instead of overwriting it.

```powershell
# PowerShell 7; Git and Python 3.11+ must be on PATH.
$nbLab = Join-Path $env:USERPROFILE "nanobot-source-learning"
$nbSource = Join-Path $nbLab "nanobot"
New-Item -ItemType Directory -Force -Path $nbLab | Out-Null
git clone --branch v0.3.5 --depth 1 https://github.com/HKUDS/nanobot.git $nbSource
git -C $nbSource rev-parse HEAD
# Expected: 1bb712d3488915ca4ed9ccc1a93067ff722f5ab9
python -m venv (Join-Path $nbLab ".venv")
& (Join-Path $nbLab ".venv/Scripts/Activate.ps1")
python -m pip install -e $nbSource "pytest>=9,<10" "pytest-asyncio>=1.3,<2" "aiohttp>=3.9,<4"
python -m nanobot --version
python -c "import nanobot; print(nanobot.__file__)"
```

The version must be 0.3.5 and `nanobot.__file__` must point to the cloned source. Editable installation makes local changes importable; dependencies are still required. Upstream uses dependency ranges rather than a complete lockfile; see the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/00-version-and-verification|version record]] for the tested environment.

If execution policy blocks activation, invoke `& (Join-Path $nbLab ".venv/Scripts/python.exe") ...` wherever a command uses `python`. No system policy change is needed. A dedicated Conda environment is also possible; verify that Python and pip use the same interpreter.

## Obtain the teaching resources

In the learning repository, resources live in this library's `examples/`. Website readers can download the linked resources from the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/index|learning entry]] or clone the learning repository. Keep `offline_lab.py`, `skill_lab.py`, `test_offline_lab.py`, and `version-lock.json` together and point `$nbExamples` to that directory. Partial source excerpts are not complete runnable files.

```powershell
# Run from the learning repository root, or set this to your downloaded examples folder.
$nbExamples = (Resolve-Path "content/example-projects/en/nanobot/examples").Path
python (Join-Path $nbExamples "offline_lab.py") --scenario plain
python (Join-Path $nbExamples "test_offline_lab.py")
```

plain prints JSON containing requests, transcript, and stop_reason. The regression check runs seven scenarios: plain response, tool call, invalid arguments, retry, streaming, cancellation, and Session persistence/reload. The Provider is scripted, while Runner, Loop, Registry, and Session are real nanobot code. Network connections are blocked during execution. Session data uses a temporary directory removed afterwards. Cancellation coverage is not a shell-sandbox test.

## Other platforms

On Linux/macOS, use `python3 -m venv "$nbLab/.venv"` and `source "$nbLab/.venv/bin/activate"`, then supply your actual downloaded script paths. The Python experiments are the same. PowerShell's `$env:VAR`, backtick continuation, and `Join-Path` syntax do not work unchanged in Bash.

**Continue when:** version and import location match, plain works, and the experiment regression check passes. Read the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/03-source-tree-and-reading-order|source map]] next. The [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/01-first-request-with-deepseek|DeepSeek example]] is an optional branch requiring a real account.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [pyproject.toml](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/pyproject.toml)
- [nanobot/cli/entry.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/entry.py)
