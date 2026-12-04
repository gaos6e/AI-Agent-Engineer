---
title: "WebSocket 与 WebUI"
tags:
  - nanobot
  - WebSocket
  - WebUI
  - RuntimeEvent
lang: zh-CN
translation_key: examples/nanobot/05-运行表面/03-WebSocket与WebUI.md
translation_route: en/examples/nanobot/05-runtime-surfaces/03-websocket-and-webui
translation_default_route: zh-CN/examples/nanobot/05-运行表面/03-WebSocket与WebUI

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# WebSocket 与 WebUI：输出事件怎样变成界面

WebUI 是前端；WebSocket 是双向传输；Channel 是接入适配；Gateway 拥有运行服务。四者分开才能定位“后台完成但界面卡住”。先不读 React，先追一条 wire frame 的来源。

## 一条连接中的多条会话

连接认证、client_id 与 chat_id 是不同概念。同一连接可复用多个 chat_id；session routing 把它们绑定到核心会话。allowlist 不代替 token 验证，loopback 绑定也不等于任何浏览器请求都可信。

WebSocket 协议有 ready、message、delta、stream_end、reasoning_delta/end、运行状态和会话事件。stream_id 区分输出片段；chat_id 区分聊天。若只按“最新到达的 delta”追加，跨聊天或工具前后输出会串线。

内部 AgentEvent/RuntimeEvent 必须经过明确投影才变成 wire frame。框架不把所有内部数据直接 JSON 序列化发给客户端。当前版本把 WebUI 的变更操作放到经认证的 WebSocket 请求；HTTP 只读、媒体与 bootstrap 等服务仍有各自边界，不应假定旧 REST 变更接口仍有效。

## 前端是状态投影，不是另一个 Runner

`webui/` 维护显示消息、流片段、乐观输入与连接状态；`nanobot/webui/` 提供设置/会话/资源等后台支持。重新连接时前端需要回放并对齐后端状态，不能把连接关闭视为已取消任务，也不能重复提交不确定的工作。

**调试任务：**从 StreamDeltaEvent 找到 Channel 的发送 frame，再找到前端处理 delta 的 reducer/投影 helper；记录 chat_id、stream_id、事件顺序。用 fake WebSocket 测试区分两会话并行、重复结束和断连。完整浏览器交互和 token bootstrap 需要独立运行环境，本次没有执行真实模型驱动的 WebUI Turn。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/channels/websocket/runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/websocket/runtime.py)
- [nanobot/bus/outbound_events.py::StreamDeltaEvent](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/outbound_events.py#L41)
- [docs/websocket.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/websocket.md)
- [nanobot/channels/websocket/tests/test_websocket_protocol_boundaries.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/websocket/tests/test_websocket_protocol_boundaries.py)
- [tests/utils/test_webui_event_projection_equivalence.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/utils/test_webui_event_projection_equivalence.py)
