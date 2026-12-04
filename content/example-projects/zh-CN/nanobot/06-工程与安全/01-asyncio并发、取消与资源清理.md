---
title: "asyncio 并发、取消与资源清理"
tags:
  - nanobot
  - asyncio
  - 并发
  - 取消
lang: zh-CN
translation_key: examples/nanobot/06-工程与安全/01-asyncio并发、取消与资源清理.md
translation_route: en/examples/nanobot/06-engineering-and-security/01-asyncio-concurrency-cancellation-and-cleanup
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/01-asyncio并发、取消与资源清理



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 并发、取消与清理：找到任务所有者

入门只学了 await 和 Task，现在把它们放回真实 Loop。先运行 cancel，说明 Task 被取消后 Provider 的 finally 仍完成。

## 四层并发不要混为一谈

| 层 | 当前控制 | 保护什么 |
| --- | --- | --- |
| 总线消息分派 | 每条新会话创建 Task | 其他会话和优先命令的响应能力 |
| 同 Session | 共享 Lock；活跃会话有 pending 注入 | 历史顺序和本轮输入一致性 |
| `_dispatch` 全局入口 | 正数 NANOBOT_MAX_CONCURRENT_REQUESTS 对应 gate | 同时进入的总线 Turn 数量 |
| 工具/Subagent | 安全工具批次 / 独立 Semaphore | 不同资源与副作用边界 |

全局并发变量未设或非正时 `_dispatch` 不限总数。`process_direct` 共享 Session lock，但不走 `_dispatch` 的 gate；API/SDK 还可能有自己的控制。不能把某一层的限制概括成全系统统一限制。

活跃 Session 的新消息可进入 pending Queue，Runner 在指定边界注入；这不同于两个主 Turn 同时写一份历史。锁字典使用可回收引用避免 idle Session 永久占用；不要绕过同一 key 的锁自行调用私有阶段。

## 停止是协议，而非一个布尔值

优先 `/stop` 必须能在主请求等待时进入，所以 Loop 分派 Task 后继续收消息。取消目标 Task 时，调用者还要 await/gather 等待清理。Runner 对 CancelledError 重新抛出；普通 except Exception 不应把它改成“成功回复”。工具网络、子进程和异步 transport 的关闭需要各自所有者处理。

AgentLoop 的 aclose 处理活动/后台任务、Subagent 和执行资源；Gateway/SDK/API 的组装层还要关闭自有 MCP、服务与客户端。`stop()` 改运行标志，不等于所有资源已经关闭。进程被强制结束时 Python finally 不保证执行。

**实践：**读 `test_loop_concurrency.py` 的两个 key 与同 key 断言，画出重叠/不重叠区；在 cancel 实验中取消前后各设断点，核对 entered、cleaned、task.cancelled。增加共享列表修改后，用锁保护跨 await 的读改写区，解释锁保护的数据而非“整个异步世界”。

**完成依据：**能指出谁保留 Task 引用、谁取消、谁等待、谁清资源；理解并发不等于线程，也不等于安全并行。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/loop.py::AgentLoop.run](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1261)
- [nanobot/agent/loop.py::AgentLoop._dispatch](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1391)
- [nanobot/agent/loop.py::AgentLoop.process_direct](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2318)
- [nanobot/agent/loop.py::AgentLoop.aclose](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1532)
- [tests/agent/test_loop_concurrency.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_concurrency.py)
- [tests/agent/test_session_lock_lifecycle.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_session_lock_lifecycle.py)
