---
title: "Asyncio reference: consult it when needed"
tags:
  - nanobot
lang: en
translation_key: "examples/nanobot/90-速查参考/06-asyncio深入参考.md"

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 0798b5861c68732237b8d19114ec47c5ccd71096e6f29bd9810dd25d1cca0821
---

# Asyncio reference: consult it when needed

These are general Python mechanisms. The initial prerequisite is only coroutine, Task, await, and cleanup; this page supports concurrency and stream reading in real source.

| Construct | Problem addressed | nanobot location |
| --- | --- | --- |
| Queue | Waiting for producer-consumer messages | MessageBus, pending Queue, RunStream |
| Lock | One entrant to a shared update spanning awaits | Same-session turns, storage updates |
| Semaphore | Limit simultaneous resource users | Bus admission gate, Subagent slots |
| Event | Wait for a condition/boundary | Lifecycle tests, cancellation experiment |
| Async generator / async for | Await and consume successive items | SDK event streaming |
| async with / asynccontextmanager | Enter, use, and release resources | Transports, SDK runtime overrides |
| ContextVar and token reset | Bind route/scope to execution context | RequestContext, WorkspaceScope, usage source |

## Waiting, scheduling, and ownership differ

`gather()` schedules awaitables. By default, the first exception propagates without automatically cancelling every sibling. TaskGroup has different exception/cancellation semantics. Choose according to lifecycle needs; they are not aliases.

`wait_for()` requests cancellation on timeout and waits for it to complete, so total elapsed time can exceed the timeout. `shield()` protects the inner awaitable from outer cancellation, while the caller still receives CancelledError. The protected Task still needs an owner reference and eventual waiting.

ContextVar values propagate with Task context, but mutable values can still be shared. It is neither a deep copy nor permission enforcement. Reset tokens in cleanup so one Session's selection/routing does not leak into another request.

## Read an async function in this order

1. Who awaits or schedules it?
2. Does it wait for a Queue, lock, network, subprocess, or another Task?
3. Which shared objects can change across the await?
4. Who retains Tasks, consumes exceptions, and closes resources?
5. Is cancellation re-raised, aggregated, or intentionally converted?

**Exercise:** run locked updates for two keys. Assert same-key nonoverlap rather than fixed cross-key order. Bind two RequestContexts, read current_request_context across awaits, and confirm distinct keys. Compare with upstream concurrency/context tests. You do not need to implement an event loop to understand these contracts.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/context.py::request_context](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/context.py#L60)
- [nanobot/agent/loop.py::AgentLoop._dispatch](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1391)
- [nanobot/sdk/streaming.py::RunStream](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/sdk/streaming.py#L26)
- [tests/agent/test_context_aware.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_context_aware.py)
