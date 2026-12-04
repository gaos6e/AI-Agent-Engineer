---
title: "保存、响应与 Runtime Event"
tags:
  - nanobot
  - Session
  - RuntimeEvent
  - OutboundMessage
lang: zh-CN
translation_key: examples/nanobot/03-一次Turn/07-保存、响应与RuntimeEvent.md
translation_route: en/examples/nanobot/03-one-turn/07-persistence-response-and-runtime-events
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/07-保存、响应与RuntimeEvent
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 保存与输出：完成发生在多个边界

Runner 返回的 transcript 既有 system，也可能有运行信息、历史、当前输入和新结果。Loop 不能整份追加到 Session：旧历史会重复，system 与瞬时上下文不该成为新用户对话。

`_save_turn()` 根据 save_skip、早期输入持久化、摘要检查点等边界保存新增消息，并清理或转换内部信息。`_persist_turn()` 保存 usage/latency，清理 pending/runtime checkpoint，调用 SessionManager.save，再发布 session_turn_persisted。用户输入可能已经提前保存，避免长请求或崩溃丢失入站；不能说“磁盘只在最终回复后写一次”。

`_prepare_outbound()` 决定是否抑制回复、组装普通回复或后台响应。MessageTool 已向目标路由发送了回复时，可抑制默认最终响应，避免重复。最后一段已经流式展示也有专门语义；收到空 outbound 不必然是执行失败。

## 三种事件路径

| 类型 | 当前职责 | 持久化含义 |
| --- | --- | --- |
| MessageBus / OutboundMessage | Channel 投递与输出事件路由 | Queue 自身不持久化 |
| AgentEvent / EventSink | 一个操作绑定的结构化输出 callback | EventSink 没有队列或订阅者 |
| RuntimeEventBus / Publisher | session、运行状态等 runtime 通知 | 不是 Session 数据库或可靠事件日志 |

`EventSink.emit()` 为 best-effort 发布，普通异常记录后可继续；Runner hook 的直接 publish 可能保留错误语义。两种方式的异常影响不同，不能说“任何 UI 错误都不影响核心”。这些类型在 v0.3.5 中分别位于 `nanobot/events.py`、`bus/outbound_events.py`、`bus/runtime_events.py`。

## 复盘正常工具 Turn

绘出“tool result 已产生 → 下一次模型请求 → Runner 返回 → Session 保存 → 对外回复 → Channel send”。将磁盘证据、返回对象和外部送达分开。在 session 实验中重建 SessionManager，确认消息角色只有 user/assistant，而模型请求包含 system。

**继续条件：**解释早期保存、最终保存、事件和送达的差别。继续[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/04-状态与长期运行/01-Session文件与回放边界|Session 深入]]，或开始[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/07-扩展开发/01-新增Tool|只读 Tool]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/loop.py::AgentLoop._persist_turn](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2014)
- [nanobot/agent/loop.py::AgentLoop._save_turn](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2140)
- [nanobot/agent/loop.py::AgentLoop._prepare_outbound](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2063)
- [nanobot/events.py::EventSink](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/events.py#L48)
- [nanobot/bus/runtime_events.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/runtime_events.py)
- [tests/agent/test_loop_save_turn.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_save_turn.py)
