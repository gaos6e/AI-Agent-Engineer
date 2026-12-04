---
title: "Python and asyncio minimum"
tags:
  - nanobot
  - Python
  - asyncio
  - prerequisites
lang: en
translation_key: "examples/nanobot/01-前置知识/01-Python与异步编程最低要求.md"
translation_route: zh-CN/examples/nanobot/01-前置知识/01-Python与异步编程最低要求
translation_default_route: zh-CN/examples/nanobot/01-前置知识/01-Python与异步编程最低要求

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 1600c0953939ab1707ba34a19a85d35935cf464a76883863a0f64fb9bad6811e
---

# Just enough Python and asyncio

Ask three questions while reading source: **What does this call return, when does it run, and where can it pause?** This page explains general Python behavior. The [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/90-quick-reference/06-asyncio-in-depth|async reference]] covers deeper concurrency details later.

## A call is not necessarily a completed operation

Calling a normal `def` executes the function and returns its result. Calling `async def` returns a coroutine object, not the business result. `await` drives it and waits for its result; `asyncio.create_task()` schedules the coroutine as a Task that can advance alongside other Tasks.

`await` does not create a thread. When an operation is unfinished, awaiting it yields control to the event loop. An already-completed awaitable may return immediately. `time.sleep()` and synchronous network calls still block the thread, even inside `async def`.

| Expression | Meaning |
| --- | --- |
| `result = await first()` | The current coroutine waits for first's result |
| `await first(); await second()` | second starts after first completes |
| `task = asyncio.create_task(first())` | Create a Task that can advance, be cancelled, and be awaited |
| `await asyncio.gather(first(), second())` | Schedule both and wait; return results in input order |

`gather` is not a thread pool and does not remove races. Tasks can interleave updates to the same object across awaits.

## Minimal experiment: why await after cancellation?

Save this as your own `async_intro.py`, then run `python async_intro.py`. It requires Python 3.11+ with no network or third-party packages.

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
    task = asyncio.create_task(worker(started, cleaned))
    await started.wait()
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass
    assert task.cancelled() and cleaned == ["closed"]
    print("cleanup passed")

asyncio.run(main())
```

`cancel()` requests cancellation. At a cancellable suspension point, the Task receives `CancelledError`. Awaiting the Task confirms that its `finally` block has finished. Do not routinely turn cancellation into a normal business error. An Event confirms that the worker has entered, instead of guessing scheduler timing with a short sleep.

Predict which assertion could run too early if you remove `await task`, then make the change and observe it. Completion means explaining the cleanup; memorizing event-loop internals is unnecessary.

## Four concepts to recognize in source

- `async with lock`: wait for a lock before entering and release it on exit; Session history needs consistent ordering.
- `await queue.get()`: wait when no message is available; suitable for producer-consumer handoffs.
- `try/finally`: clean up on normal exit, exceptions, and cancellation.
- `Callable[..., Awaitable[None]]`: an async callback whose returned awaitable must be awaited.

A `dataclass` organizes data. `field(default_factory=list)` gives each instance its own list. `list[dict[str, Any]]` describes message shape without enforcing correctness at runtime; schema and business validation still matter.

**Continue when:** you can distinguish coroutine, Task, and result, identify suspension points, and explain cancellation cleanup. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/01-prerequisites/02-llm-messages-streaming-and-tool-calling|messages and tool calling]].
