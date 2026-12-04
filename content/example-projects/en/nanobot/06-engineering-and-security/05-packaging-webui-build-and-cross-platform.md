---
title: "Packaging, WebUI build, and cross-platform behavior"
tags:
  - nanobot
  - Python-packaging
  - WebUI
  - cross-platform
lang: en
translation_key: "examples/nanobot/06-工程与安全/05-打包、WebUI构建与跨平台.md"
translation_route: zh-CN/examples/nanobot/06-工程与安全/05-打包、WebUI构建与跨平台
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/05-打包、WebUI构建与跨平台
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 230beac285487ad725a5330dfce4fde44ed60c2a50f6b96e7f00262d5bdcf672
---

# Packaging and portability: identify the artifact you are running

This library changes lessons and teaching resources, not upstream nanobot. Source study uses an editable installation of a pinned commit. Wheels, Desktop, and frontend development builds have separate artifact contracts.

`pyproject.toml` defines Python support, dependencies, CLI entry points, and packaging. v0.3.5 requires Python 3.11+. Successful installation does not establish every optional Channel, media dependency, or platform sandbox. Most dependencies use ranges, so resolution at a later date may differ.

WebUI sources live in `webui/`; production output goes into `nanobot/web/dist/` and is bundled with the wheel. Source checkouts and PyPI wheels differ in available frontend artifacts. Frontend changes need their own npm installation/build/tests, production-file inspection, and wheel-content check. The introductory Python offline path does not require this build.

Windows UTF-8 handling, default PowerShell, drive/path behavior, subprocess cleanup, and optional dependencies are real platform branches. Windows checks do not verify Linux bwrap/macOS Seatbelt. Linux CI likewise does not replace Windows shell/path checks.

**Choose verification by change:** Tool schema/discovery/Runner contracts; relevant upstream tests for core changes; frontend tests, production build, and browser for WebUI; independent installation/entry/resource checks for wheels. Record interpreter, version, platform, command, and result instead of using a blanket “everything works.”

**Completion evidence:** explain editable, wheel, WebUI build, and Desktop provenance and boundaries, then design appropriate focused checks for your change.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [pyproject.toml](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/pyproject.toml)
- [webui/package.json](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/webui/package.json)
- [nanobot/cli/entry.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/entry.py)
- [nanobot/agent/tools/_windows_job.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/_windows_job.py)
- [docs/development.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/development.md)
