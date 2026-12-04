---
title: "Python 与异步编程最低要求"
aliases:
  - nanobot Python 前置知识
  - nanobot asyncio 前置知识
tags:
  - nanobot
  - Python
  - asyncio
  - 前置知识
lang: zh-CN
translation_key: examples/nanobot/01-前置知识/01-Python与异步编程最低要求.md
translation_route: en/examples/nanobot/01-prerequisites/01-python-and-asyncio-minimum
translation_default_route: zh-CN/examples/nanobot/01-前置知识/01-Python与异步编程最低要求

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 够用的 Python 与 asyncio

读源码时先抓三个问题：**这次调用得到什么，什么时候执行，在哪里可能暂停？** 本页介绍通用 Python 原理；不是 nanobot 专属行为。完整并发细节留到[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/90-速查参考/06-asyncio深入参考|异步深入参考]]。

## 调用不等于执行完毕

普通 `def` 调用执行函数并返回结果。调用 `async def` 得到 coroutine object，还没有得到业务结果。`await` 推进它并等待结果；`asyncio.create_task()` 把 coroutine 注册为事件循环中的 Task，让它与其他 Task 协作推进。

`await` 不创建线程；它在等待未完成操作时把控制权交回事件循环。一个已完成的 awaitable 可能立即返回。`time.sleep()` 或同步网络调用仍会阻塞当前线程，不能因为外层是 `async def` 就自动变为异步。

| 写法                                        | 含义                        |
| ----------------------------------------- | ------------------------- |
| `result = await first()`                  | 当前 coroutine 等待 first 的结果 |
| `await first(); await second()`           | second 在 first 完成后开始      |
| `task = asyncio.create_task(first())`     | 创建可独立推进、取消和等待的 Task       |
| `await asyncio.gather(first(), second())` | 一起调度并等待；结果按输入顺序返回         |

`gather` 不是线程池，也不会自动消除数据竞争。多个 Task 可以在 `await` 之间交错修改同一对象。

## 最小运行实验：取消后为什么还要等待

将下面保存为自己的 `async_intro.py`，运行 `python async_intro.py`。只需要 Python 3.11+，没有网络或第三方依赖。

```python
import asyncio

async def worker(started, cleaned):
    try:
        started.set()
        await asyncio.Event().wait()
    finally:
        cleaned.append("closed")

async def main():
    started, cleaned = asyncio.Event(), []
    task = asyncio.create_task(worker(started, cleaned)) #创建 worker 任务
    await started.wait() #等待start为true
    task.cancel() #`task.cancel()` 请求取消 `worker`
    try:
        await task
    except asyncio.CancelledError:
        pass
    assert task.cancelled() and cleaned == ["closed"]
    print("cleanup passed")

asyncio.run(main())
```

`cancel()` 发出取消请求，Task 在可取消的等待点收到 `CancelledError`。等待 Task 才能确认 `finally` 已完成。不要把取消一律吞成普通业务错误。实验使用 Event 确认 worker 已进入，而不是靠“睡一小会儿”猜调度顺序。

先预测删掉 `await task` 后哪个断言可能过早执行，再实际修改与观察。完成依据是解释清理为何发生；无需背事件循环内部实现。

## 回到源码时够用的四个概念

- `async with lock`：进入前等待锁，退出时释放；同一 Session 的历史读写需要一致的顺序。
- `await queue.get()`：没有消息时等待，适合生产者与消费者交接。
- `try/finally`：正常、异常、取消退出时都要清理资源。
- `Callable[..., Awaitable[None]]`：可以调用的异步回调；调用返回 awaitable，需要 await。

`dataclass` 帮助组织数据；`field(default_factory=list)` 为每个实例创建独立列表。`list[dict[str, Any]]` 描述消息列表形状，不保证运行时内容正确。后续仍需 schema 和业务校验。

**继续条件**：能区分 coroutine、Task 和结果，指出等待点，解释取消后清理。然后进入[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/01-前置知识/02-LLM消息、流式输出与Tool Calling|消息与工具调用]]。

