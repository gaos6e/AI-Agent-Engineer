---
title: "新增 Channel"
tags:
  - nanobot
  - Channel
  - MessageBus
  - 扩展开发
lang: zh-CN
translation_key: examples/nanobot/07-扩展开发/05-新增Channel.md
translation_route: en/examples/nanobot/07-extension-development/05-add-a-channel
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/05-新增Channel

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Channel：v0.3.5 使用仓库内自包含包

这版已经移除 `nanobot.channels` 外部 entry-point 发现。新增平台放入上游源码的 `nanobot/channels/<name>/`，不能照旧安装一个 Python entry-point 包后等待 Gateway 自动识别。独立 Tool 插件的 nanobot.tools 机制仍然存在，两者不要混用。

最小结构是轻量 `__init__.py`、不导入可选平台 SDK 的 `manifest.py`、实际运行的 `runtime.py` 和包内 `tests/`。manifest 的 PLUGIN 是 ChannelPlugin：name、display_name、runtime import string、dependencies；setup 管字段类型、默认值、secret 和验证；management 管配置扩展与实例更新。可选 webui 目录拥有平台组件与 locale。按官方 channel-package-guide 的完整流程做，别在根 pyproject 里重复维护平台依赖。

BaseChannel 的 start 必须持续运行到 stop；“成功启动 server 后立刻返回”会被当成 Channel 死亡。stop 应唤醒等待任务，最终释放 server/client；send 将 OutboundMessage 的内容、媒体、chat_id 和路由 metadata 转成平台请求。接收端调用 `_handle_message` 完成权限检查并写入 MessageBus。

不能让 HTTP body 自称 sender 就取得权限。真实平台接入还须验证签名/平台凭据、限流、去重、媒体大小和 URL。allowFrom 应明确配置；`["*"]` 是全开放，适合受控测试而非默认公网部署。平台凭据留在本地 config/secret 处理边界，不写进仓库。

**验收矩阵：**manifest 可在没有平台 SDK 时发现；未启用不启动；合法/非法 sender；收一条→Agent→发一条；附件与线程路由；start/stop/cancel 后无监听端口和后台任务；重复平台事件不会产生意外副作用。loopback 用 fake Agent，不需要模型 API。公网收发留作独立集成验证，本次没有连接聊天平台。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [docs/channel-package-guide.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/channel-package-guide.md)
- [nanobot/channels/plugin.py::ChannelPlugin](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/plugin.py#L23)
- [nanobot/channels/base.py::BaseChannel](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/base.py#L21)
- [nanobot/channels/manager.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/manager.py)
- [tests/channels/test_channel_plugins.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/channels/test_channel_plugins.py)
