---
title: "Async Concurrency, Cancellation, and Rate Limits"
tags:
  - AI-Agent-Engineer
  - python
  - asyncio
  - concurrency
aliases:
  - Python Async Concurrency
  - asyncio Mental Models
difficulty: intermediate
estimated_minutes: 65
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/03-并发与交付/08-异步并发取消与限流.md
translation_source_hash: 49be300ebce53702ce3662305599801117ddc272d2cee26c5bd2ca73a2dce0a1
translation_route: zh-CN/Python基础/Agent工程路线/03-并发与交付/08-异步并发取消与限流
translation_default_route: zh-CN/Python基础/Agent工程路线/03-并发与交付/08-异步并发取消与限流
---

# Async Concurrency, Cancellation, and Rate Limits

> [!abstract] Core Mental Model
> - **Calling an `async def` function produces only a lazy coroutine object—nothing runs yet; only `await`ing it or scheduling it via `asyncio.create_task()` / `TaskGroup` turns it into an actively running `Task` on the event loop**.
> - **`asyncio` is single-threaded cooperative scheduling**: Every coroutine must yield control at `await` points (such as `await asyncio.sleep()` or async HTTP). One accidental blocking call (`time.sleep()` or sync `requests.get()`) freezes every concurrent task on the entire event loop!
> - **Concurrency requires strict containment**: Use `TaskGroup` for leak-free fail-fast lifecycles, `Semaphore` to cap in-flight concurrency, `asyncio.Event` for zero-polling signaling across coroutines, and `asyncio.timeout()` with proper `CancelledError` propagation.

## Problem and Intuition: Why Adding `async / await` Still Ran Five Agent Tools Serially—or Froze Completely

Nearly every software engineer writing concurrent LLM tool calls or multi-source RAG retrieval in Python `asyncio` trips over three classic traps:

1. **Accidental serial execution inside `async def`**:
   ```python
   # Serial! Waits a full 1s for tool 1 to finish before even starting tool 2 (2s total)
   res_a = await call_tool("search_docs")
   res_b = await call_tool("query_order")
   ```
2. **One blocking call freezes 50 live sessions**: A developer drops `time.sleep(2)` (or a sync database query) inside an async tool handler, stalling streaming output for every user sharing that event loop for two full seconds.
3. **Orphan tasks and swallowed cancellations**: Fire-and-forget `asyncio.create_task(bg_job())` without storing a strong reference lets garbage collection destroy the task mid-flight, while catching `CancelledError` without re-raising breaks timeouts and hangs graceful shutdown.

Mastering four core mental models—**Coroutine vs. `Task`**, **`create_task` vs. `gather` vs. `TaskGroup`**, **cooperative yielding**, and **`asyncio.Event` signaling**—makes production async Python crystal clear.

## Architecture and Mechanism: Four Core `asyncio` Mental Models

### 1. When Does `asyncio` Actually Help? (Concurrency ≠ Parallelism)

| Workload Type | Where Time Goes | Typical Agent Example | Best Tool |
| --- | --- | --- | --- |
| **I/O-bound** | Waiting on network packets, LLM token streams, vector DBs, APIs | Calling 4 MCP tools at once, fan-out LLM requests | **`asyncio` event loop** (high single-thread concurrency, tiny memory) |
| **CPU-bound** | Heavy Python loops, image/audio encoding, local numerical work | Local PDF pixel rendering, heavy compression | Multiprocessing (`ProcessPoolExecutor`) or C/Rust native extensions |
| **Small strictly sequential jobs** | Step B strictly depends on Step A, low call volume | Simple offline single-file CLI | Plain synchronous Python (simpler to read and debug) |

- **Concurrency**: One thread interleaves waiting windows across multiple tasks so their lifespans **overlap** (one chef tending three simmering pots).
- **Parallelism**: Multiple CPU cores execute instructions at the **exact same instant**. `asyncio` delivers high I/O concurrency; it never magically speeds up pure-Python CPU loops.

### 2. Coroutine Object (`async def`) vs. Scheduled `Task` (`asyncio.create_task()`)

This distinction explains 80% of beginner `asyncio` bugs:

- Calling `coro = fetch_doc("a")` **executes zero lines of the function body**. It returns a lazy **coroutine object**—a recipe card not yet handed to the kitchen. If you never `await` or schedule it, Python warns `RuntimeWarning: coroutine '...' was never awaited`.
- Calling `task = asyncio.create_task(fetch_doc("a"))` immediately **schedules that coroutine onto the running event loop** and returns an **`asyncio.Task`** handle. The moment the caller hits its next `await`, the event loop begins driving the `Task` concurrently!

| Dimension | Raw Coroutine (`coro = fn()`) | Scheduled Task (`task = asyncio.create_task(fn())`) |
| --- | --- | --- |
| **Starts running upon creation?** | **No** (completely lazy until `await`ed) | **Yes** (queued immediately onto the event loop) |
| **Overlaps execution concurrently?** | Two back-to-back `await fn()` run **strictly serially** | Create multiple `Task`s first, then `await` them to run **concurrently** |
| **Lifecycle inspection & control** | None (cannot cancel or query status independently) | Full handle: `task.done()`, `task.cancelled()`, `task.cancel()`, `task.result()`, `task.add_done_callback()` |
| **Reference-holding requirement** | Consumed directly by `await` | **Must retain a strong reference** (or spawn inside `TaskGroup`), otherwise GC can cancel/destroy it! |

### 3. `create_task()` vs. `asyncio.gather()` vs. `asyncio.TaskGroup`

Python offers three main concurrency primitives with very different error and cancellation semantics:

| Primitive | Scheduling & Return Shape | What Happens When One Child Raises an Exception? | Best Fit |
| --- | --- | --- | --- |
| **Manual `asyncio.create_task()`** | Spawn individual `Task` handles with full manual control over `await` and `cancel()` | **Sibling tasks are NOT auto-cancelled**—you must track and clean them up manually or leak orphan tasks | Fine-grained control over a single background task (e.g., canceling on an `Event`) |
| **`asyncio.gather(*aws)`** | Wraps passed coroutines concurrently and returns results in **input order** | Re-raises the first error immediately, **leaving sibling tasks running uncancelled in the background**! `return_exceptions=True` mixes exceptions into results, making them easy to overlook | Quick scripts or legacy codebases |
| **`asyncio.TaskGroup` (Python 3.11+ Default)** | Structured concurrency block (`async with asyncio.TaskGroup() as tg:`) awaiting all children before exit | **Fail-fast cancels all remaining siblings automatically**, waits for cleanup, and raises an `ExceptionGroup` (handleable via `except*`) | **Production agent tool fan-out**: zero leaked tasks, crisp lifecycle and cancellation guarantees |

> [!tip] Need "partial success" where one failing tool shouldn't discard three healthy ones?
> Rather than using error-prone `gather(..., return_exceptions=True)`, keep `TaskGroup` (so timeouts and leaks stay rock-solid) and catch expected domain failures inside a tiny wrapper coroutine that returns a typed `ToolOutcome(ok=True/False, value=..., error=...)`.

### 4. Cooperative Scheduling: `time.sleep()` vs. `await asyncio.sleep()`

Watch how a single synchronous blocking call destroys concurrency on a single-threaded event loop:

```mermaid
sequenceDiagram
    participant Loop as "Event Loop (Single Thread)"
    participant T1 as "Task A (Tool Call 1)"
    participant T2 as "Task B (Tool Call 2)"

    Note over Loop,T2: Good: Cooperative yielding (await asyncio.sleep / async HTTP)
    Loop->>T1: Start Task A
    T1-->>Loop: await asyncio.sleep(1.0) yields control
    Loop->>T2: Immediately switch and start Task B
    T2-->>Loop: await asyncio.sleep(1.0) yields control
    Note over Loop: Both I/O waits overlap -> total wall time ~1.0s!
    Loop->>T1: Resume at 1.0s and finish
    Loop->>T2: Resume at 1.0s and finish

    Note over Loop,T2: Broken: Blocking sync call (time.sleep(1.0))
    Loop->>T1: Start Task A
    Note over Loop,T1: Task A calls time.sleep(1.0) and freezes the entire OS thread! Task B cannot even start!
    T1-->>Loop: Control returns only after 1.0s
    Loop->>T2: Task B finally begins -> total wall time jumps past 2.0s!
```

Never place blocking OS calls—`time.sleep()`, synchronous `requests`/`urllib`, sync DB drivers, giant sync disk reads, or tight CPU loops—directly inside an `async def` hot path.

### 5. `asyncio.Event`: Zero-Polling Signaling Between Coroutines

Agent runtimes frequently coordinate state across tasks: "wait until the MCP server finishes its handshake," "broadcast a user cancel click to all workers," or "wait for fresh auth tokens."

Never busy-poll with `while not ready: await asyncio.sleep(0.05)` (wasting CPU and adding up to 50 ms lag). Use **`asyncio.Event`**:
- Starts unset (`False`);
- Waiters call `await event.wait()`—suspending with zero CPU overhead until the exact microsecond the event fires;
- The producer calls `event.set()`—waking **every** waiting coroutine immediately;
- Call `event.clear()` to reset or `event.is_set()` to inspect non-blockingly.

## Engineering Practice: Putting `TaskGroup`, `Semaphore`, `Event`, `timeout`, and Cancellation Together

Save and run this pure standard-library Python 3.12+ script (`async_agent_demo.py`) to watch all five mechanisms cooperate cleanly:

```python
from __future__ import annotations
import asyncio
import time
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class ToolOutcome:
    tool_name: str
    ok: bool
    value: str | None = None
    error: str | None = None


async def simulated_tool(
    name: str,
    delay: float,
    *,
    ready_event: asyncio.Event,
    semaphore: asyncio.Semaphore,
    fail: bool = False,
) -> ToolOutcome:
    # 1. Zero-polling wait until session initialization broadcasts readiness
    await ready_event.wait()

    # 2. Enforce in-flight concurrency backpressure via Semaphore
    async with semaphore:
        try:
            # 3. Cooperative yield simulating non-blocking network I/O (never time.sleep!)
            await asyncio.sleep(delay)
            if fail:
                raise RuntimeError(f"{name} upstream 503")
            return ToolOutcome(tool_name=name, ok=True, value=f"result:{name}")
        except asyncio.CancelledError:
            # 4. Clean up on timeout or parent cancellation, then ALWAYS re-raise!
            print(f"[cancelled] cleaning up {name}")
            raise
        except RuntimeError as exc:
            # Model partial failure explicitly instead of discarding healthy sibling outputs
            return ToolOutcome(tool_name=name, ok=False, error=str(exc))


async def initialize_mcp_session(ready_event: asyncio.Event) -> None:
    """Simulate async handshake, then wake every waiting tool task at once."""
    await asyncio.sleep(0.05)
    print("[init] MCP session ready -> broadcasting event.set()")
    ready_event.set()


async def run_bounded_tools(
    specs: list[tuple[str, float, bool]],
    *,
    max_concurrency: int = 2,
    total_timeout: float = 1.0,
) -> list[ToolOutcome]:
    ready_event = asyncio.Event()
    semaphore = asyncio.Semaphore(max_concurrency)
    started = time.monotonic()

    try:
        # 5. Total batch deadline: broadcasts CancelledError to all child tasks on expiry
        async with asyncio.timeout(total_timeout):
            async with asyncio.TaskGroup() as tg:
                tg.create_task(initialize_mcp_session(ready_event))
                tool_tasks = [
                    tg.create_task(
                        simulated_tool(name, delay, ready_event=ready_event, semaphore=semaphore, fail=fail)
                    )
                    for name, delay, fail in specs
                ]
    except TimeoutError:
        print(f"[timeout] batch exceeded {total_timeout:.2f}s")
        return [
            t.result() if t.done() and not t.cancelled() else ToolOutcome("unknown", False, error="timeout")
            for t in tool_tasks
        ]

    elapsed = time.monotonic() - started
    print(f"[done] {len(tool_tasks)} tools finished in {elapsed:.2f}s (max_concurrency={max_concurrency})")
    return [t.result() for t in tool_tasks]


async def main() -> None:
    # 4 tools at 0.20s each, max_concurrency=2 -> ~0.05s(init) + 0.40s(2 waves) = ~0.45s (not 0.85s)
    specs = [
        ("search_kb", 0.20, False),
        ("query_order", 0.20, False),
        ("check_inventory", 0.20, True),  # Simulate one transient tool failure
        ("get_shipping", 0.20, False),
    ]
    outcomes = await run_bounded_tools(specs, max_concurrency=2, total_timeout=1.0)
    for out in outcomes:
        print(" ", out)


if __name__ == "__main__":
    asyncio.run(main())
```

### Handling Legacy Blocking Functions: `asyncio.to_thread()` Caveats

If you must call an unavoidable short blocking library function, offload it via `await asyncio.to_thread(sync_fn, *args)` so it doesn't stall the event loop. Keep two limits in mind:
1. **Cancelling the awaiting coroutine does NOT kill the running thread**—set explicit timeouts inside the sync client;
2. Bound submissions with an outer `Semaphore` so you never flood the thread pool.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Production Failure | Better Engineering Practice |
| --- | --- | --- |
| "`Semaphore(10)` limits traffic to 10 QPS" | If calls take 50 ms, concurrency 10 actually fires **200 QPS**, slamming HTTP 429 limits! | Separate **in-flight concurrency** (`Semaphore`) from **time-window rate limits** (RPM/TPM token buckets) |
| "Call `asyncio.run()` inside library helper functions" | Crashes with `RuntimeError` inside FastAPI, Jupyter, or async agent frameworks | Keep libraries `async def`; call `asyncio.run()` strictly at the outermost app entry point |
| "Fire-and-forget `asyncio.create_task(bg())` without storing the reference" | Event loop holds only weak refs; GC can destroy active tasks mid-execution | Spawn inside `TaskGroup`, or keep a strong set (`bg.add(t); t.add_done_callback(bg.discard)`) |
| "Mutate a shared dict across `await` points in multiple tasks" | Interleaved `await`s cause silent race conditions and lost updates | Return immutable values from each task and merge at one join point; keep `asyncio.Lock` scopes tiny and I/O-free |

## Practice and Self-Check

Hands-on drill: Temporarily swap `await asyncio.sleep(delay)` in the demo above for `time.sleep(delay)` and measure total runtime; then revert and lower `total_timeout` to `0.22` to watch `CancelledError` trigger deterministic cleanup across in-flight tasks.

1. Compare the two snippets below assuming each `fetch()` waits 1.0 second on network I/O. Roughly how long does each take, and why?
```python
# Version A
a = await fetch("1")
b = await fetch("2")

# Version B
t1 = asyncio.create_task(fetch("1"))
t2 = asyncio.create_task(fetch("2"))
a = await t1
b = await t2
```
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Version A takes ~2.0 seconds (strictly serial)**: `fetch("1")` creates a coroutine and `await` suspends immediately until it finishes before `fetch("2")` is even created.
- **Version B takes ~1.0 second (concurrent)**: `create_task()` registers both coroutines as scheduled `Task`s on the event loop right away; once `await t1` yields control, both run and overlap their 1-second I/O waits. (In production, wrap them in `async with asyncio.TaskGroup() as tg:` for clean error cancellation.)
</details>

2. When running 5 concurrent child tasks and task #2 raises an unhandled error, how does default `asyncio.gather()` differ critically from `asyncio.TaskGroup`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Default `asyncio.gather()`** immediately propagates task #2's error to the caller, yet **leaves the remaining 3 unfinished sibling tasks running uncancelled in the background** as leaked orphans burning connections and quotas.
- **`asyncio.TaskGroup`** immediately sends `CancelledError` to every remaining sibling, waits for them all to finish cleanup, and exits with an `ExceptionGroup`—preventing orphaned tasks and resource leaks.
</details>

3. Why is `await event.wait()` on an `asyncio.Event` far superior to `while not is_ready: await asyncio.sleep(0.05)`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Polling wakes the event loop every 50 ms burning CPU and adds 25 ms average (50 ms worst-case) latency.
- `asyncio.Event.wait()` suspends with zero CPU polling and resumes all waiting coroutines on the exact event-loop tick when the producer calls `event.set()`.
</details>

4. Why can an LLM client protected by `asyncio.Semaphore(5)` still get hit by upstream `HTTP 429 Too Many Requests`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `Semaphore(5)` bounds only **simultaneous in-flight requests** (max 5 open at once), not requests per minute (RPM) or tokens per minute (TPM).
- At 0.2 s per fast call, concurrency 5 generates `5 * (60 / 0.2) = 1,500 RPM`, easily exceeding rate limits. Production systems pair `Semaphore` concurrency caps with time-window token-bucket rate limiters.
</details>

## Next Steps and Related Courses

- Master HTTP pools, SSE streaming, and rate-limiting algorithms in [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]] and [[llm-api-integration/00-index|LLM API Integration]].
- Explore durable async orchestration in [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]].
- Continue to [[python-fundamentals/engineering-route/03-concurrency-and-delivery/09-project-layout-cli-and-reproducible-runs|09 Project Layout, CLI, and Reproducible Runs]] to package scripts into clean, reproducible CLIs.

## References

- [Python `asyncio` Coroutines and Tasks Documentation](https://docs.python.org/3/library/asyncio-task.html)
- [Python `asyncio.TaskGroup` Documentation](https://docs.python.org/3/library/asyncio-task.html#task-groups)
- [Python `asyncio` Synchronization Primitives (`Event` / `Semaphore` / `Lock`)](https://docs.python.org/3/library/asyncio-sync.html)
- [Python `asyncio.timeout` Documentation](https://docs.python.org/3/library/asyncio-task.html#timeouts)
