---
title: "Workspace、Shell 与 SSRF 安全边界"
tags:
  - nanobot
  - Workspace
  - Shell
  - SSRF
  - 安全
lang: zh-CN
translation_key: examples/nanobot/06-工程与安全/04-Workspace、Shell与SSRF安全边界.md
translation_route: en/examples/nanobot/06-engineering-and-security/04-workspace-shell-and-ssrf-security-boundaries
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/04-Workspace、Shell与SSRF安全边界
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Workspace、Shell 与 SSRF：一项设置不是完整沙箱

这些是源码学习所需的实际边界；不要把“工具声明只读”或“模型愿意遵守提示词”当成权限机制。

## 文件与项目作用域

`restrictToWorkspace` 的默认值是 false；入门实例显式设为 true。WorkspaceScope 还区分 WebUI restricted/full 模式、有效 project path 和当前平台的 sandbox status。普通相对文件路径应落到 project；Agent 自有 Memory/Skills 通过能力特定的只读授权读取，不代表整个 agent workspace 都允许访问。

路径判断需要规范化和检查绝对路径、`..`、符号链接/重解析点等分支；Windows 大小写、盘符和 UNC 与 POSIX 不同。字符串前缀比较不是可靠目录授权。Session 存储放在 agent workspace 外是另一道边界，不能用一般 file 工具直接操作会话数据库。

## Shell 权限不同于文件工具

ExecTool 选择平台 shell、工作目录、环境、timeout 和可用沙箱。Windows 默认走 PowerShell，cmd 是不同语法；进程树/Job Object 清理解决生命周期，不能据此声称 filesystem/network 都被隔离。Linux bwrap、macOS Seatbelt 等能力取决于平台与安装，Windows 不能照搬这些命令。

配置 restrictToWorkspace 或 deny patterns 并不自动获得操作系统强制隔离。读取 `WorkspaceSandboxStatus.enforced/provider/level` 和实际 launch 路径，明确是策略限制还是系统沙箱。插件、MCP stdio server 和安装的包本身也是可执行代码。

## SSRF 与重定向

网络 guard 对地址/解析结果、私有/loopback 范围与重定向等做检查；特定路径使用固定 DNS 目标 transport，以避免检查与连接使用不同目标。ssrfWhitelist 是豁免配置，不是“默认更安全”；加入整个私有网段会扩大可达范围。代理与本地服务访问又有独立配置，不能只用一次 URL 字符串检查概括全部网络行为。

**离线练习：**在临时目录测试 workspace 内文件、`..` 越界、无权限外部路径和安全的虚构私网 URL（通过 guard 单元测试，不向真实内网发送请求）。保存实际拒绝、对应函数与权限模式。允许项和拒绝项都要测。本次未证明 Windows 的操作系统沙箱，也未进行真实服务攻击测试。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/security/workspace_access.py::WorkspaceSandboxStatus](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/security/workspace_access.py#L43)
- [nanobot/security/workspace_policy.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/security/workspace_policy.py)
- [nanobot/security/network.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/security/network.py)
- [nanobot/agent/tools/path_utils.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/path_utils.py)
- [nanobot/agent/tools/shell.py::ExecTool](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/shell.py#L162)
- [tests/security/test_security_network.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/security/test_security_network.py)
