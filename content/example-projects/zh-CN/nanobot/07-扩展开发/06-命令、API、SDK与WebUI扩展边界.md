---
title: "命令、API、SDK 与 WebUI 扩展边界"
tags:
  - nanobot
  - Command
  - API
  - SDK
  - WebUI
lang: zh-CN
translation_key: examples/nanobot/07-扩展开发/06-命令、API、SDK与WebUI扩展边界.md
translation_route: en/examples/nanobot/07-extension-development/06-command-api-sdk-and-webui-extension-boundaries
translation_default_route: zh-CN/examples/nanobot/07-扩展开发/06-命令、API、SDK与WebUI扩展边界
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 入口扩展：业务放在可复用层

读者现在已经理解同一核心由多个入口组合。添加一个功能时，先说明它改变业务状态，还是只改变显示/传输。前者放进共享命令/运行时服务，后者放进适配器；让所有入口拥有各自的第二套 Session 或 Runner 通常会制造不一致。

命令先核对 command registry、dispatch 和对当前 Session 的影响：是否提前返回、能否在任务运行时执行、是否需要 session lock。HTTP 新字段应先校验解析，再传核心；不要绕过现有 bearer 认证、Session 归属或附件限制。SDK 改进应保留 async context manager/close 生命周期，并对 stream 终止与取消提供明确契约。

WebUI 页面加按钮并不等于功能完成。当前状态变更主要走已认证 WebSocket：同时核对后端 handler、client 请求/响应、错误展示、配置 secret 处理和英文/中文 locale。内部 RuntimeEvent 只按已定义投影开放，不能任意把整个 dataclass 字段倒给浏览器。

**实施练习：**为“显示本会话当前 preset”写一页设计，列出现有读接口、数据所有者、认证、缓存失效和两个入口的同义行为。先复用现有读取路径，不必发明新持久字段。测试至少覆盖正常读取、未认证、Session 不存在和切换 preset 后更新。需要网页修改时再补 UI 交互与语言验证。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/command/router.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/command/router.py)
- [nanobot/api/server.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/api/server.py)
- [nanobot/sdk/runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/runtime.py)
- [nanobot/channels/websocket/runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/channels/websocket/runtime.py)
- [nanobot/webui/__init__.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/webui/__init__.py)
