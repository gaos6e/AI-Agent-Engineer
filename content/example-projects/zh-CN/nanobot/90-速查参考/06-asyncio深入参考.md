---
title: "asyncio 深入参考：遇到需要再查"
tags:
  - nanobot
lang: zh-CN
translation_key: "examples/nanobot/90-速查参考/06-asyncio深入参考.md"

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# asyncio 深入参考：遇到需要再查

这些是 Python 通用机制。最低前置只需 coroutine、Task、await 和清理；本页用于真实源码中的并发与流。

| 语法/对象 | 解决的问题 | nanobot 阅读位置 |
| --- | --- | --- |
| Queue | 等待消息，连接生产者/消费者 | MessageBus、pending Queue、RunStream |
| Lock | 跨 await 的共享读改写区只能有一个进入者 | 同 Session Turn、存储更新 |
| Semaphore | 限制同时占用资源的数量 | 总线入口 gate、Subagent 槽 |
| Event | 等待条件/边界发生 | 生命周期测试与取消实验 |
| async generator / async for | 等待下一项、逐项消费 | SDK 流式事件 |
| async with / asynccontextmanager | 进入、使用、退出资源 | transport、SDK runtime override |
| ContextVar + token reset | 给当前执行上下文绑定路由/scope | RequestContext、WorkspaceScope、usage source |

## 不要混淆等待、调度和所有权

`gather()` 调度多个 awaitable；其默认行为是首个异常向调用者传播，其他工作不因此自动全部取消。TaskGroup 的异常和取消语义不同。选择哪一个要按生命周期目标，不要把两者当别名。

`wait_for()` 超时会请求取消它等待的工作，并等待取消完成，实际总耗时可能超过 timeout。`shield()` 能保护里面的 awaitable 免受外层取消，但外层仍会收到 CancelledError，且被保护任务仍需要所有者引用和最终等待。

ContextVar 的值随 Task 上下文传播；可变对象放进去后仍能被共享修改，它不是深拷贝或访问权限。用 token 在 finally/reset 恢复，避免一个 Session 的模型或路由泄漏到另一个请求。

## 读一个异步函数的顺序

1. 谁 await 或 create_task 它？
2. 等待 Queue、锁、网络、子进程还是另一个 Task？
3. await 前后哪些共享对象可能变化？
4. 谁持有 Task 引用、消费异常并关闭资源？
5. 取消是重新抛出、聚合还是有意转换？

**练习：**在两组 key 上执行带 Lock 的读改写；不要断言跨 key 固定先后，只断言同 key 不重叠。给工具绑定两份 RequestContext，跨 await 读取 current_request_context，确认各自 key 不串线。将结果与上游 concurrency/context 测试对照。无需手写事件循环即可读懂这些契约。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/tools/context.py::request_context](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/context.py#L60)
- [nanobot/agent/loop.py::AgentLoop._dispatch](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1391)
- [nanobot/sdk/streaming.py::RunStream](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/streaming.py#L26)
- [tests/agent/test_context_aware.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_context_aware.py)
