---
title: "Cron and Heartbeat"
tags:
  - nanobot
  - Cron
  - Heartbeat
  - automation
lang: en
translation_key: "examples/nanobot/04-状态与长期运行/04-Cron与Heartbeat.md"
translation_route: zh-CN/examples/nanobot/04-状态与长期运行/04-Cron与Heartbeat
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/04-Cron与Heartbeat
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 907193e275febd93158eae2eebcc97be31dea62d0f23b0e705088fb8d138dcbb
---

# Cron and heartbeat: time triggers differ from sustained Goals

CronService stores schedules and execution state; Gateway admits due work into the Agent. A single CLI agent command does not leave a scheduler running after it exits.

| Mechanism | Trigger and input | Boundary to inspect |
| --- | --- | --- |
| User Cron | at/every/cron schedule and Session binding | Due time, completion state, delivery route |
| System heartbeat | Configured interval and active HEARTBEAT.md content | Available Session/Channel and whether action is needed |
| System Dream | Archived material and configured interval | Memory consolidation and cursor |

`<workspace>/cron/jobs.json` stores workspace job definitions. User tasks bind a target Session. Work can be deferred while that Session is active, avoiding competition with the user's current turn. Timezones affect cron expressions; at/every and cron-expression schedules differ. A check interval is not a guarantee of successful delivery at that exact interval.

System jobs are not arbitrary user jobs distinguished only by a name string. Gateway composition and handlers define controlled Heartbeat/Dream behavior. Heartbeat can skip when there are no active entries. Interpreting a task through a real model can incur API calls.

## Actual reliability boundaries

Atomic storage, deadline updates, failure state, and delivery have separate logic. Manual runs and scheduled runs also update state differently. Interrupted processes and failed external effects do not imply exactly-once behavior. Start with persistence, active-rearm, and Session-delivery tests.

**Offline task:** use the fake clocks/callbacks in CronService tests to explain due-time calculation, deferral for active Sessions, and failure outcomes. Compare timezones before changing a schedule. **Optional live task:** create a short text reminder in an isolated Gateway, then record trigger time, key, and confirmed delivery. Until run, describe the expected path rather than a successful reminder.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/cron/service.py::CronService](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cron/service.py#L168)
- [nanobot/agent/automation_turns.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/automation_turns.py)
- [nanobot/agent/cron_turns.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/cron_turns.py)
- [nanobot/cli/gateway_runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/gateway_runtime.py)
- [tests/cron/test_cron_persistence.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/cron/test_cron_persistence.py)
- [tests/cron/test_cron_active_rearm.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/cron/test_cron_active_rearm.py)
- [tests/cron/test_session_delivery.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/cron/test_session_delivery.py)
