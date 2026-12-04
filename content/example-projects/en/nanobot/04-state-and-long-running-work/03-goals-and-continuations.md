---
title: "Goals and Continuations"
tags:
  - nanobot
  - Goal
  - Continuation
  - long-running-work
lang: en
translation_key: "examples/nanobot/04-状态与长期运行/03-Goal与Continuation.md"
translation_route: zh-CN/examples/nanobot/04-状态与长期运行/03-Goal与Continuation
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/03-Goal与Continuation
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 5ce56b610d47bd02e155ded1658327a565cc4aee9f9bd0edda5e3ed7e07df499
---

# Goals and continuations: sustained work after explicit opt-in

A Goal is `goal_state` in Session metadata, not a separate thread or timer. Active objectives re-enter model context through Runtime Context. An ordinary request does not authorize creating a sustained Goal. `/goal <complete objective>` is the explicit admission path, and tools check permission at execution.

`CreateGoalTool` establishes a Goal; `UpdateGoalTool` uses actions such as complete/cancel/block/replace. These schemas differ from similarly named tools in other products; do not transfer their parameters.

## Two continuation boundaries

Runner can use a continuation callback after a candidate final response. Loop can also schedule an internal continuation at a tool-iteration budget boundary. `session/turn_continuation.py` checks an active/explicitly requested Goal, pending Queue availability, and the stopping policy. Internal continuation is not persisted as fresh user input. The current goal-continuation limit is 12 rounds, not unlimited resources.

`process_direct()` normally lacks the bus pending Queue, so Gateway continuation is not guaranteed for every surface. Sustained work has its retry policy, while current model streams still follow idle timeout. The older “Goal removes the fixed LLM wall timeout” description is no longer current behavior.

Completion requires state updates and execution evidence, not a sentence saying “done.” Replacing a Goal requires explicit new authorization; an active Goal does not broaden permission for side effects.

**Source experiment:** run `tests/session/test_goal_state.py` and `test_turn_continuation.py`, compare ordinary input with goal_requested metadata, and identify the assertion showing internal input is not saved as a new user message. Live sustained work can incur multiple API charges; it was not run during this maintenance.

**Completion evidence:** explain admission, persistence, continuation conditions, and the limit; distinguish Goal, Cron, and Subagent responsibilities.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/long_task.py::CreateGoalTool](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/long_task.py#L133)
- [nanobot/agent/tools/long_task.py::UpdateGoalTool](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/long_task.py#L264)
- [nanobot/agent/goal_permission.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/goal_permission.py)
- [nanobot/session/turn_continuation.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/turn_continuation.py)
- [tests/session/test_goal_state.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/session/test_goal_state.py)
- [tests/session/test_turn_continuation.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/session/test_turn_continuation.py)
