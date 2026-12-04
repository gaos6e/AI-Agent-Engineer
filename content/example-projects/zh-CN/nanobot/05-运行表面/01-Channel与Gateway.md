---
title: "Channel 与 Gateway"
tags:
  - nanobot
  - Channel
  - Gateway
  - Pairing
lang: zh-CN
translation_key: examples/nanobot/05-运行表面/01-Channel与Gateway.md
translation_route: en/examples/nanobot/05-runtime-surfaces/01-channels-and-gateway
translation_default_route: zh-CN/examples/nanobot/05-运行表面/01-Channel与Gateway


content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Channel 与 Gateway：适配与生命周期

Channel 将外部事件转换为 InboundMessage，将 OutboundMessage 投递到平台。BaseChannel 的 start/stop/send 是生命周期与投递契约；流式、reasoning、文件编辑提示等是可选能力，配置启用不代表每个平台实现都支持。

## 输入先经过身份与权限

`_handle_message()` 检查 sender 的 allowlist/pairing，再发布入站。`allowFrom: ["*"]` 表示允许所有，不是“只允许我”；空列表也不能未经源码核对就理解为开放。pairing 审批状态与临时码由相应 store 管理，读取失败不应被当成授权。

thread/chat/sender 三种标识要建模清楚；thread 会话应传递明确 session override。外部消息不能直接携带任意可信 `_runtime_control`、system role 等内部权限字段。

## Gateway 装配服务

Gateway 入口创建配置、Provider/runtime、共享 ToolRegistry、应用拥有的 MCPProvider、Loop、ChannelManager、Cron 和系统任务。连接 MCP 后再使用注册工具，关闭时由拥有者统一 aclose；AgentLoop 不是连接基础设施的唯一所有者。

ChannelManager 负责发现/实例化、启动、outbound 消费、事件向渠道能力投影和发送失败处理。Loop 已保存最终回复但用户没收到时，要查 outbound 路由、支持能力与 send，而不是重新执行工具。重试平台投递不等于重试模型请求。

Gateway health 反映运行 readiness，WebSocket Channel 承载 WebUI。运行进程存在不保证配置就绪或所有服务健康。默认端口、实例路径与起停方式见固定版官方 CLI 文档。

**实践：**从一个平台 `_handle_message` 追到 MessageBus，再从 ChannelManager outbound dispatcher 追到 send，记录两处路由 key。用 fake channel 测试验证未授权输入不进入 bus、send 失败可被报告；真实平台登录和送达需单独账户，本次未验证。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/channels/base.py::BaseChannel._handle_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/base.py#L255)
- [nanobot/channels/base.py::BaseChannel.is_allowed](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/base.py#L237)
- [nanobot/channels/manager.py::ChannelManager](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/manager.py#L82)
- [nanobot/cli/gateway_runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/gateway_runtime.py)
- [tests/channels/test_channel_manager_concurrency.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/channels/test_channel_manager_concurrency.py)
