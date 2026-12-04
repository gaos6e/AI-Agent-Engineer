---
title: "Local events and restart recovery: avoid speculative replay"
tags:
  - nanobot
lang: en
translation_key: "examples/nanobot/04-状态与长期运行/06-本地触发与重启恢复.md"

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 83613203fc3da6062eb80b71bd5e1ecf9f583159b3ad26342cd9abba3bea360d
---

# Local events and restart recovery: avoid speculative replay

This page explains long-running systems. Read Sessions, cancellation, and persistence first; skip it during initial CLI study.

## Local triggers

`/trigger <name>` creates a controlled trigger relationship in a target conversation. `nanobot trigger <id> "message"` delivers the corresponding event. The ID belongs to an instance/Session relationship, not a generic chat identity. LocalTriggerStore and its coordinator persist state, route input, and defer while the Session is active. Triggers are event admission; Cron is time admission; Goal is an execution objective. They can reuse turns without being the same mechanism.

## State across restarts

Python Tasks and Queues disappear with the process. Early input, pending follow-ups, runtime checkpoints, and Session metadata can survive on disk, allowing recovery logic to assess unfinished work. Gateway lifecycle shutdown can preserve in-flight checkpoints; user `/stop` favors readable partial context and has different authorization semantics.

Recovery must distinguish awaiting_tools, tools_completed, request execution, and final persistence. A Tool side effect may occur before its result is saved, so missing final text does not justify rerunning every Tool. Client reconnection is not automatic execution recovery: newer input, recovery authorization, and completed events still need handling.

**Source-verification task:** inspect recovery and continuation tests for newer user input, missing/corrupt checkpoints, and already-completed Tools. Record evidence for preserving, rejecting, or continuing each case. Behavior depends on the surface; this maintenance did not run live task recovery after a real process crash.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/triggers/local_store.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/triggers/local_store.py)
- [nanobot/triggers/local_turns.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/triggers/local_turns.py)
- [nanobot/session/recovery.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/recovery.py)
- [tests/triggers/test_local_triggers.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/triggers/test_local_triggers.py)
- [tests/agent/test_cursor_recovery.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_cursor_recovery.py)
