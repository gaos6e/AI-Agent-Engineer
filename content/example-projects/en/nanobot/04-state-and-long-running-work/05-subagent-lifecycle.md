---
title: "Subagent lifecycle"
tags:
  - nanobot
  - Subagent
  - AgentRunner
lang: en
translation_key: "examples/nanobot/04-状态与长期运行/05-Subagent生命周期.md"
translation_route: zh-CN/examples/nanobot/04-状态与长期运行/05-Subagent生命周期
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/05-Subagent生命周期
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: fe91c9137d869a61f4cc31538457857619730a6517e81b2e1b3a3bdb255add0e
---

# Subagents: shared runtime, separate execution

SubagentManager owns tasks, statuses, Session-to-task associations, and execution slots. spawn creates background work; run_inline awaits a controlled execution. Both use AgentRunner. A Subagent does not clone Gateway or create another persistent main Session.

It receives a captured `LLMRuntime` for Provider/model selection. Effective project scope and RequestContext govern working directory and Tool routing. It has its own initial messages and ToolRegistry, with scope restricting capabilities. It does not automatically inherit every main-Agent Tool or permit unrestricted recursive spawning.

The current default `maxConcurrentSubagents` is 4. Additional work waits for a Semaphore slot rather than being dropped. The manager retains Tasks and updates/removes running state on completion, error, or cancellation. close and cancel_by_session coordinate shutdown.

Background `_announce_result()` publishes an internal InboundMessage with the origin's effective Session-key override. The main Agent receives it through pending injection or subsequent processing. It is not a direct OutboundMessage sent on behalf of the main Agent. run_inline returns to its caller; identify which mode you are debugging.

**Design interpretation:** separate messages and constrained Tools reduce interference with the main conversation, while the main Agent integrates results into the user task. Shared Providers and file scopes do not provide process isolation; Tool boundaries still need verification.

**Exercise:** diagram queued→running→done/error/cancelled from lifecycle tests and identify cleanup assertions. Explain why the captured origin key is safer than reconstructing `channel:chat_id`. Live delegation uses model calls; the core offline lab does not evaluate collaboration quality.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/subagent.py::SubagentManager.spawn](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/subagent.py#L227)
- [nanobot/agent/subagent.py::SubagentManager._run_admitted_subagent](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/subagent.py#L383)
- [nanobot/agent/subagent.py::SubagentManager._announce_result](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/subagent.py#L488)
- [tests/agent/test_subagent_lifecycle.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_subagent_lifecycle.py)
