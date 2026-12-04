---
title: "nanobot 源码学习路线总览"
aliases:
  - nanobot learning CN
  - nanobot 中文源码学习
tags:
  - nanobot
  - Agent开发
  - 源码学习
lang: zh-CN
translation_key: examples/nanobot/index.md
translation_route: en/examples/nanobot
translation_default_route: zh-CN/examples/nanobot
site_page: example-library


content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# nanobot 源码学习：从一条消息到可维护的扩展

会基本 Python 就可以开始。先运行不需要密钥的实验，看到消息如何变化；再读真实源码解释观察，最后完成一个能被 nanobot 发现和调用的扩展。React、MCP、部署和长期任务都可以后学。

本学习库依据 **nanobot v0.3.5**。中文是权威维护源，英文按同一知识范围、顺序和验收要求同步。[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/00-版本与验证|版本与验证记录]]保存发布版本、commit、下载校验和与实际检查边界。正式课程之外的补充学习项目不计入课程进度。

## 从这里开始

先读[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/01-前置知识/01-Python与异步编程最低要求|够用的 asyncio]]和[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/01-前置知识/02-LLM消息、流式输出与Tool Calling|消息与工具调用]]，再按[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/02-运行与源码地图/00-运行与源码地图|环境准备]]安装固定版本。没有 API key，也能完成下面整条主线。

1. **[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/01-前置知识/00-前置知识地图|补最少前置]]。**运行取消清理小实验。能解释 coroutine、Task 和 await，以及取消后的清理，即可继续。
2. **[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/02-运行与源码地图/03-源码目录与阅读顺序|建立源码地图]]。**运行 plain 实验。能标出入口、Loop、Runner、Provider、Tool、Session 的职责，即可继续。
3. **[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/00-一次Turn学习导航|追踪一次 Turn]]。**运行 tool 与 invalid 实验。能画出两次模型请求及中间的 tool result，并解释 call ID，即可继续。
4. **[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/04-状态与长期运行/01-Session文件与回放边界|区分历史、上下文与记忆]]。**运行 session 实验。能对照磁盘、回放历史和实际模型请求，指出不同，即可继续。
5. **[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/06-工程与安全/01-asyncio并发、取消与资源清理|调试取消和重试]]。**运行 cancel、retry、stream。能找到任务所有者、取消传播、清理点和重试层，即可继续。
6. **[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/07-扩展开发/01-新增Tool|实现只读 Tool]]与[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/08-源码实践/05-实现一个只读Tool插件|插件实践]]。**为 schema、错误输入、发现注册和真实 Runner 调用留下通过证据，完成主线。

每一步先预测，再运行，再解释差异。不要以“文档看完”代替完成依据。需要现场调试方法时读[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/01-前置知识/03-源码阅读与调试最低要求|阅读与调试方法]]。

## 一张架构图

```mermaid
flowchart LR
    Entry[CLI / SDK / API / Channel] --> Loop[AgentLoop: 一次 Turn]
    Loop --> Context[ContextBuilder: 组织上下文]
    Loop --> Runner[AgentRunner: 模型工具循环]
    Runner --> Provider[Provider: 模型协议适配]
    Provider --> Runner
    Runner --> Tools[ToolRegistry: 校验并执行]
    Tools --> Runner
    Loop --> Session[Session: 保存与回放]
    Loop --> Output[响应与运行事件]
```

图表达职责关系。Gateway 的 Channel 通常经 MessageBus 进入；`process_direct()` 直接进入 Turn，不能把所有入口都画成一定经过队列。一次 Turn 可以有多次模型请求，也可以被命令提前结束。

## 主线之后按需求深入

- 想解释“为什么记住、为什么忘记”：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/04-状态与长期运行/00-状态与长期运行|状态、压缩、Memory 与 Dream]]。
- 想运行后台任务或委派：同一入口中的 Goal、Cron、Heartbeat 与 Subagent，先理解它们各自的触发和生命周期。
- 想接聊天平台、HTTP 或浏览器：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/05-运行表面/00-运行表面|运行表面]]；无需先掌握前端开发才能理解核心 Agent。
- 想可靠修改源码：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/06-工程与安全/00-工程与安全|工程、安全与打包]]及[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/07-扩展开发/00-扩展开发导航|扩展选择]]。
- 想复查一个字段或故障：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/90-速查参考/00-速查参考|速查参考]]。
- 想检验掌握程度：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/08-源码实践/00-源码实践导航|分级实践]]，包括离线练习、可选真实 API 观察和综合设计评审。

## 证据与使用约定

实现行为依据固定 commit 的源码；各页末尾提供定位到定义的链接和相关测试。通用原理会标明不依赖 nanobot；“设计解读”是对实现的解释，不代表维护者声明。待确认或未运行的内容明确记录，不把预期输出写成实测结果。

维护源是 `content/example-projects/zh-CN/nanobot/` 与对应 `en/nanobot/`。公开站点使用 `examples/nanobot/` 路由；Obsidian 链接指向实际 vault 路径。完整上游源码应在学习者独立目录克隆，练习代码在本库 `examples/`，不发布源码镜像。实践命令以 PowerShell 7 为主；Python 实验可用于 Linux/macOS。

## 教学资源

下载到同一 examples 目录：[离线实验](examples/offline_lab.py)、[Skill对照](examples/skill_lab.py)、[回归检查](examples/test_offline_lab.py)、[版本锁](examples/version-lock.json)。进阶插件需要其完整目录，建议克隆学习仓库；可先预览[插件定义](examples/text-stats-tool-plugin/pyproject.toml)、[工具实现](examples/text-stats-tool-plugin/nanobot_text_stats/tool.py)、[契约测试](examples/text-stats-tool-plugin/tests/test_tool.py)和[Runner回路](examples/plugin_roundtrip.py)。

上游测试的[隔离执行脚本](examples/verify_upstream.py)支持 core 和 boundaries 两组；维护时另用 .website 的 check:nanobot 检查双语、资源与固定源码引用。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [docs/architecture.md](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/docs/architecture.md)
- [nanobot/agent/loop.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py)
- [LICENSE](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/LICENSE)
