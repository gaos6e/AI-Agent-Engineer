---
title: "消息、Session Key 与入口"
tags:
  - nanobot
  - MessageBus
  - Session
lang: zh-CN
translation_key: examples/nanobot/03-一次Turn/01-消息、SessionKey与入口.md
translation_route: en/examples/nanobot/03-one-turn/01-messages-session-keys-and-entry-points
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/01-消息、SessionKey与入口
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 消息与 Session Key：先确认状态属于谁

`InboundMessage` 包含 channel、sender_id、chat_id、content、media、metadata 等。`session_key` 属性优先使用 `session_key_override`，否则是 `channel:chat_id`。sender_id 用于身份和权限，不能误当会话分组键；同一个聊天空间可能有多个发送者。

| 字段                     | 含义         | 示例             |
| ---------------------- | ---------- | -------------- |
| `channel`              | 消息来自哪个渠道   | `"telegram"`   |
| `sender_id`            | 谁发送的消息     | `"user_123"`   |
| `chat_id`              | 消息属于哪个聊天空间 | `"group_456"`  |
| `content`              | 消息的文本内容    | `"你好"`         |
| `media`                | 图片、文件等媒体信息 | `[]`           |
| `metadata`             | 额外的消息信息    | `{}`           |
| `session_key_override` | 可选的会话分组覆盖值 | `"custom:123"` |

例如 `channel="cli", chat_id="lab"` 得到 `cli:lab`。若 override 是 `websocket:topic-1`，即使 channel 不变，也按 override 分组。Loop 的 `_effective_session_key()` 还会处理 unified-session 等模式：排障要检查**最终 key**，不能只看平台 chat ID。

## 两条进入路径

MessageBus 是由 inbound（入站，外部发送给 nanobot 的用户输入）与 outbound（出站，nanobot 发回外部的响应）两个 `asyncio.Queue` 组成的异步交接层，不是数据库，也不提供跨进程消息持久化。Gateway 的 `AgentLoop.run()` 消费入站消息并创建 `_dispatch()` 消息分发 Task，以保持其他 Session 和优先命令可响应。

`process_direct()` 构造消息，取得指定 key 的 Session lock，等待 `_process_message()` 并返回 `OutboundMessage | None`。它不必先排入 inbound Queue。SDK/API 的具体适配见运行表面章节。

同 Session 的普通主 Turn 不应同时竞争历史；跨 Session 可并发。活跃 Session 的后续总线消息还可能进入 pending Queue，在安全边界注入正在运行的 Runner；“同 Session 串行”不意味着每条新消息必然新建一个完整 Turn。

`OutboundMessage` 保存路由、内容、媒体与可选事件；返回对象不等于对方已收到。Channel 投递是下一层。`input_role` 与内部 metadata 能改变运行语义，只应由可信内部入口产生，不能让外部用户任意伪造 system 消息。

**小任务**：分别构造默认 key 与 override 消息，打印 key；在 session 实验中改变第二轮 key，观察历史不再相同。说明这是状态分组变化，假 Provider 仍返回固定文字不能证明模型记忆。接着读[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/02-AgentLoop状态机|Turn 阶段]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/bus/events.py::InboundMessage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/events.py#L25)
- [nanobot/bus/queue.py::MessageBus](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/queue.py#L19)
- [nanobot/agent/loop.py::AgentLoop._effective_session_key](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L901)
- [nanobot/agent/loop.py::AgentLoop.process_direct](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2318)
- [tests/agent/test_unified_session.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_unified_session.py)
