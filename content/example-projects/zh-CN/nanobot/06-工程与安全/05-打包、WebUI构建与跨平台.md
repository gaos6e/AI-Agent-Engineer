---
title: "打包、WebUI 构建与跨平台"
tags:
  - nanobot
  - Python打包
  - WebUI
  - 跨平台
lang: zh-CN
translation_key: examples/nanobot/06-工程与安全/05-打包、WebUI构建与跨平台.md
translation_route: en/examples/nanobot/06-engineering-and-security/05-packaging-webui-build-and-cross-platform
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/05-打包、WebUI构建与跨平台
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 打包与跨平台：验证运行的是哪份产物

本库修改的是教材与教学资源，未修改上游 nanobot。源码学习采用固定 commit 的 editable install；最终用户安装 wheel、Desktop 或 frontend dev build，是另外的产物合同。

`pyproject.toml` 定义 Python 版本、依赖、CLI entry point 和打包规则。nanobot v0.3.5 要求 Python 3.11+；安装 pip 成功并不证明每个可选 Channel、媒体库或平台沙箱可用。依赖多为范围约束，换时点重新解析可能得到不同组合。

WebUI 源码位于 `webui/`，生产输出进入 `nanobot/web/dist/` 并随 wheel 提供。源码克隆与 PyPI wheel 对 frontend 产物的可用性不同；前端改动需要自己的 npm 安装/build/test，再检查生产静态文件和 wheel 包含范围。初学离线 Python 主线不需要这套前端构建。

Python CLI 的 Windows UTF-8、默认 PowerShell、长路径/盘符、子进程清理与包 optional dependencies 是实际平台分支。用 Windows 验证不能声称 Linux bwrap/macOS Seatbelt 已通过；同样 Linux CI 不替代 Windows 的 shell/路径测试。

**修改后的验证选择：**Tool 先查 schema/发现/Runner 契约；Python core 查相关上游 tests；WebUI 查 frontend tests + production build + 浏览器；wheel 查入口、资源包含与独立安装。每项记录解释器、版本、平台、命令和结果，不用“全部正常”覆盖未执行项。

**完成依据：**说明 editable、wheel、WebUI build、Desktop 各自来源与运行边界，并能设计与自己改动对应的最小验证。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [pyproject.toml](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/pyproject.toml)
- [webui/package.json](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/webui/package.json)
- [nanobot/cli/entry.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/entry.py)
- [nanobot/agent/tools/_windows_job.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/_windows_job.py)
- [docs/development.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/development.md)
