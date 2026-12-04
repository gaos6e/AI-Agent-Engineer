---
title: "asyncio concurrency, cancellation, and cleanup"
tags:
  - nanobot
  - asyncio
  - concurrency
  - cancellation
lang: en
translation_key: "examples/nanobot/06-工程与安全/01-asyncio并发、取消与资源清理.md"
translation_route: zh-CN/examples/nanobot/06-工程与安全/01-asyncio并发、取消与资源清理
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/01-asyncio并发、取消与资源清理



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 45be78ae1b185b5c9fbdd87f4fe8b63658d68ec90f349e4863c2d51bbbf8e356
---

# Concurrency, cancellation, and cleanup: find the task owner

Apply the introductory await/Task concepts to Loop. Run cancel and explain why Provider finally completes after cancellation.

## Four concurrency layers

| Layer | Current control | What it protects |
| --- | --- | --- |
| Bus dispatch | Task per newly admitted conversation | Responsiveness for other Sessions and priority commands |
| Same Session | Shared Lock and pending injection | History order and turn input consistency |
| Global `_dispatch` admission | Gate for positive NANOBOT_MAX_CONCURRENT_REQUESTS | Concurrent bus turns |
| Tools/Subagents | Safe Tool batches / separate Semaphore | Resource and side-effect boundaries |

Unset/nonpositive global limits leave `_dispatch` uncapped. `process_direct` shares the Session lock but does not pass through that gate. API/SDK can have additional controls. A limit at one layer is not a universal system limit.

Active-session follow-ups can be injected at Runner boundaries, rather than two main turns concurrently editing history. Reclaimable lock references avoid retaining every idle Session forever. Do not bypass the common key lock and invoke private stages directly.

## Stopping is a protocol, not a boolean

Priority `/stop` must be admitted while the main request waits. Loop therefore keeps consuming after dispatching Tasks. Request cancellation, then await/gather completion to wait for cleanup. Runner re-raises CancelledError; ordinary exception handling should not turn it into a successful reply. Network calls, subprocesses, and transports need their owners to close them.

AgentLoop.aclose handles active/background Tasks, Subagents, and execution resources. Composition roots must also close owned MCP, services, and clients. `stop()` changes a flag; it does not prove every resource is closed. A killed process does not guarantee Python finally execution.

**Practice:** diagram overlapping different-key and serialized same-key assertions in `test_loop_concurrency.py`. Pause before/after cancellation and inspect entered, cleaned, and task.cancelled. Add a shared-list update across await and protect its critical section; explain the data protected by the lock.

**Completion evidence:** identify who retains, cancels, awaits, and cleans each Task. Explain why concurrency is neither threading nor automatic safe parallelism.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/loop.py::AgentLoop.run](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1261)
- [nanobot/agent/loop.py::AgentLoop._dispatch](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1391)
- [nanobot/agent/loop.py::AgentLoop.process_direct](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L2318)
- [nanobot/agent/loop.py::AgentLoop.aclose](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1532)
- [tests/agent/test_loop_concurrency.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_concurrency.py)
- [tests/agent/test_session_lock_lifecycle.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_session_lock_lifecycle.py)
