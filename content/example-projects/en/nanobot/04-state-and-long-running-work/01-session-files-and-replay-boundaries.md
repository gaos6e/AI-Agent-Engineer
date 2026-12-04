---
title: "Session files and replay boundaries"
tags:
  - nanobot
  - Session
  - JSONL
  - persistence
lang: en
translation_key: "examples/nanobot/04-状态与长期运行/01-Session文件与回放边界.md"
translation_route: zh-CN/examples/nanobot/04-状态与长期运行/01-Session文件与回放边界
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/01-Session文件与回放边界
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: ea966eaaf6b8ce171df79bc4c98578d544265e42495e673f78ebfa4cde45cd85
---

# Session: persisted conversation differs from model replay

Session holds key, messages, metadata, timestamps, archive boundaries, and optional provider_state. `SessionManager` provides caching and higher-level operations. `SessionStore` defines the persistence protocol; `JsonlSessionStore` is its default file implementation. SessionManager is not the only possible storage backend.

## Current paths and JSONL

Default files live in **`<config-dir>/sessions/<workspace-id>/*.jsonl`**, not `<workspace>/sessions/`. `.nanobot/workspace-id` identifies the workspace namespace. The storage root must remain outside the agent workspace so ordinary file tools cannot directly alter the conversation database. A config inside the workspace violates this boundary.

The learning instance keeps config and workspace as siblings within an instance directory. Moving/copying workspaces or sharing storage involves namespace claims and migration; identical paths do not automatically imply identical Sessions. Reading conversation state should use explicit Session capabilities rather than unrestricted file paths.

JSONL contains metadata, message, and necessary provider-state records. Individual lines decode as JSON, but not every line is replayable conversation. Provider state stores protocol continuation information, not human-readable long-term Memory.

## Why get_history is not an alias for messages

Replay starts after a committed summary boundary and handles legal starts, orphan tool results, hidden markers, command records, and optional token/message limits. Old records can remain in the transcript while the model resumes from a summary checkpoint. Omission from model input does not establish deletion from disk.

`add_message()` appends and updates timestamps; it does not save automatically. Persistence uses file locks, temporary writes and replacement, with sidecar checkpoints where appropriate. Atomic replacement prevents visible partial files; it does not make Session, Memory, and external tool effects one transaction. Repair is not guaranteed lossless: preserve a copy first.

## Practice and review

session executes two turns and reloads them with a new manager. Inspect stored_roles, jsonl_files, and second_request. Temporary data is removed on exit. To inspect files, copy the script and pause before the temporary-directory context exits; inspect `sessions.sessions_dir`, not a real conversation.

Build assistant tool_calls followed by tool results and study legal replay suffixes. Verify using the linked history/store tests. **Completion evidence:** explain storage, cache, and replay responsibilities; explain why system content is not appended as new user history; distinguish summary replacement from physical deletion. The core path can continue to [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/01-add-a-tool|Tool extension]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/session/manager.py::Session](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L276)
- [nanobot/session/manager.py::Session.get_history](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L344)
- [nanobot/session/manager.py::SessionStore](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L526)
- [nanobot/session/manager.py::JsonlSessionStore](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L548)
- [tests/session/test_session_store.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/session/test_session_store.py)
- [tests/agent/test_session_manager_history.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_session_manager_history.py)
