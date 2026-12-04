---
title: "按需参考：CLI App 与 Agent Plugin"
tags:
  - nanobot
lang: zh-CN
translation_key: "examples/nanobot/07-扩展开发/07-CLI-App与插件.md"

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 按需参考：CLI App 与 Agent Plugin

“插件”在此版本不是一个统一 API。先确认自己用哪条机制：Python Tool distribution 用 nanobot.tools；Channel 是仓库内 ChannelPlugin；Agent Plugin 是 workspace/plugins 下的声明包；CLI App 是外部命令程序及其接入管理。

Agent Plugin 用 plugin.json 的标准 schema 与 name，携带 skills 和可选 mcp.json。发现与启用分开：只有显式启用且包指纹仍匹配的包贡献能力；包更新后需重新检查并启用。Skill 身份会经 valid_skill_metadata 校验，同名 workspace Skill 优先。多个 MCP server 被命名空间隔离，用户显式 MCP 配置在碰撞时优先。permissions 是声明信息，不可推导为操作系统沙箱或万能授权。

CLI App Manager 管目录缓存、安装记录、pip/npm 等安装策略、命令测试和 Skill 生成/迁移。安装成功只证明程序可用；依赖、登录状态与某个账号权限要另查。调用 CLI 的 Agent 能力仍受工具启用、执行策略与工作目录约束。不要将环境内所有可执行程序自动解释成安全可调用的工具。

读源码顺序：apps/protocol.py 的 App 抽象 → apps/cli/service.py 的管理职责 → agent/tools/cli_apps.py 暴露给模型的操作 → agent/plugins.py 的启用与能力合并。第一遍主线可跳过本页。

**完成依据：**画出一个包从“发现”到“启用”再到“Skill/MCP进入上下文/Registry”的路径，解释包内容变化后为什么不能沿用旧启用标记；用上游 agent_plugins 测试中的临时文件验证，不必实际下载或执行未知 CLI 应用。本次没有安装外部 App，也没有替读者完成第三方登录。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/apps/protocol.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/apps/protocol.py)
- [nanobot/apps/cli/service.py::CliAppManager](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/apps/cli/service.py#L417)
- [nanobot/agent/tools/cli_apps.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/cli_apps.py)
- [nanobot/agent/plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/plugins.py)
- [tests/agent/test_agent_plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_agent_plugins.py)
