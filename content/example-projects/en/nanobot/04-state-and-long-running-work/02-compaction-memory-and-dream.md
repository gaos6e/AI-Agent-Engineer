---
title: "Compaction, Memory, and Dream"
tags:
  - nanobot
  - Memory
  - Compaction
  - Dream
lang: en
translation_key: "examples/nanobot/04-状态与长期运行/02-Compaction、Memory与Dream.md"
translation_route: zh-CN/examples/nanobot/04-状态与长期运行/02-Compaction、Memory与Dream
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/02-Compaction、Memory与Dream
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 0ac8e703b10dccce0c07f57f467816e0d153a18e58998fcca1100ad337ebf923
---

# Compaction, Memory, and Dream: different purposes and evidence

Read Sessions first. This is deeper reference material about long histories; a complete Dream run is not required for your first execution.

| Mechanism | Purpose | Main output |
| --- | --- | --- |
| Request governance | Fit the current request within context budget | Governed model messages and provider context |
| Session compaction | Replace an old replay prefix with a summary boundary | Summary checkpoint and archive watermark |
| Memory archive | Preserve material for long-term processing | Entries in `memory/history.jsonl` |
| Dream | Consolidate material into longer-term knowledge/profile state | Permitted MEMORY/SOUL/USER changes, cursor, GitStore records |

## From history to a sendable request

ContextGovernor checks/estimates budget and governs tool results and context before each request. Consolidator and MemoryArchiver have distinct responsibilities. Archiving and summary replay do not simply write each response into MEMORY.md. Idle compaction commits at a captured archive_end boundary, preserving later appends. Provider state must be invalidated or rebuilt when the replay prefix changes.

Provider-native compaction can return opaque continuation state, while nanobot maintains portable summary boundaries. These representations cannot be combined indiscriminately. Token estimates differ from reported usage; missing usage may be estimated, which is not a provider invoice.

## Dream execution and failure boundaries

MemoryStore provides history cursors, Dream prompts, and a constrained tool set. Gateway schedules Dream, advances the processing cursor on completion, and records changes. Failure/cancellation must not indiscriminately advance to the latest cursor. No valid new material or unfinished work can result in no MEMORY change. Archived material awaiting Dream is not necessarily loaded in full into each request.

Dream may call a real model and modify files. The offline session experiment does not prove automatic Dream execution or long-term memory quality. Begin with fake runtimes/responses in tests, then optionally check a small online example. Remembering a number within a Session does not validate cross-session consolidation.

**Deeper exercise:** diagram compact_idle_session as captured boundary → archive → commit_summary_checkpoint → save. Explain why messages appended after capture must survive. Read cursor assertions in Dream tests and distinguish completion, no change, and failure. Then choose Goal or background-work material as needed.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/context_governance.py::ContextGovernor](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context_governance.py#L207)
- [nanobot/agent/memory.py::MemoryArchiver](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/memory.py#L758)
- [nanobot/agent/memory.py::Consolidator.compact_idle_session](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/memory.py#L1222)
- [nanobot/agent/memory.py::MemoryStore](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/memory.py#L58)
- [tests/agent/test_dream.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_dream.py)
- [tests/agent/test_loop_consolidation_tokens.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_consolidation_tokens.py)
