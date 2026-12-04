---
title: "Capstone extension design review"
tags:
  - nanobot
  - source-practice
  - architecture
  - extension-development
lang: en
translation_key: "examples/nanobot/08-源码实践/06-综合扩展设计评审.md"
translation_route: zh-CN/examples/nanobot/08-源码实践/06-综合扩展设计评审
translation_default_route: zh-CN/examples/nanobot/08-源码实践/06-综合扩展设计评审
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 70cf3fe7d30827d555e5b1e2dd196f29cecbc41def123ba90f56afec040b40db
---

# Lab 6: move from working code to explainable, maintainable changes

Choose a bounded requirement: “accept a local log, extract statistics with a read-only Tool, interpret them using a Skill, and preserve review history in one Session.” Start without Channels, remote MCP, or a persistent Goal, keeping simultaneous unknowns manageable.

Deliver a one-page design, minimal implementation, and test record. Address entry point; workspace/project/file permissions; SessionKey ownership; schema and oversized input; model-message shape; Skill loading; cancellation cleanup; and preserving/reporting evidence after save failure. Statistics follow implementation behavior; model interpretation is additional output.

| Review question | Acceptable evidence |
|---|---|
| Is permission denied before reading? | Allowed/denied temporary-directory cases and execution counts |
| Are model arguments trusted? | Invalid and boundary Registry cases |
| Can results be explained and reviewed? | Raw statistics, call id, request shape, Session reload |
| Are resources left after interruption? | Event-coordinated cancellation, finally, completed tasks |
| Can two sessions leak state? | Different-key history controls and request ContextVar inspection |
| Does the change respect extension boundaries? | Necessary Tool/Skill changes without a second Runner/Session |

Verify the full path with a scripted Provider, then optionally use a live model for interpretation. Separate credentials/quota, model selection, tool execution, and natural-language results, recording sanitized time/version evidence. A Chat Channel adds signatures, authorization, duplicates, and delivery failures. Automation adds triggers, restart recovery, and delivery. Passing this initial lab does not establish deployment readiness.

**Acceptance:** another reader can reproduce the normal path and at least two failures using your record, and locate the responsible functions. Investigate unexplained results with the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/90-quick-reference/05-troubleshooting-table|troubleshooting table]]. Completing this lab establishes an evidence-driven approach to common extensions; continue deeper only as needed.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/tools/context.py::RequestContext](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/context.py#L30)
- [nanobot/agent/tools/context.py::request_context](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/context.py#L60)
- [nanobot/session/manager.py::SessionManager](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L1644)
