---
title: "nanobot and Agent development glossary"
tags:
  - nanobot
  - glossary
  - Agent-development
lang: en
translation_key: "examples/nanobot/90-速查参考/01-术语表.md"
translation_route: zh-CN/examples/nanobot/90-速查参考/01-术语表
translation_default_route: zh-CN/examples/nanobot/90-速查参考/01-术语表
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: e96ad74b249d97ec985a710893f04360c0cab66e9c21629484ab4f4e2a93b93f
---

# Glossary: similar names, different owners

| Term | Meaning in this course | Boundary to remember |
|---|---|---|
| Agent | Runtime coordinating models, tools, and state to accomplish work | Beyond a model or prompt alone |
| Turn | One inbound message's processing lifecycle | May make zero or several model requests |
| iteration | One step of Runner's model/tool progression | Not necessarily one tool call |
| coroutine / Task | Async work definition / scheduled work | Creating a coroutine does not execute it |
| MessageBus | In-process inbound/outbound queues | process_direct bypasses inbound queuing |
| SessionKey | Key owning history, locks, and routing | Beyond a UI label; unified sessions affect isolation |
| Session | Persisted messages and session metadata | Not the full model context |
| transcript | Message sequence used and extended by this Runner | Can differ from raw history |
| ContextBuilder | Combines system, history, current input, and runtime blocks | Does not send protocol requests |
| LLMRuntime | Per-run provider/model/settings snapshot | Frozen fields do not freeze provider internals |
| Provider | Model protocol adapter | MCPProvider owns capability connections, not model requests |
| tool_call | Model-proposed tool name, arguments, and id | Proposal does not establish execution |
| ToolRegistry | Exact lookup, argument processing, validation, execution | Suggestions do not automatically correct execution |
| ToolResult | String-compatible result with optional is_error | Error result differs from outward exception propagation |
| Skill | Markdown workflow for existing capabilities | Cannot grant tools or permissions |
| compaction / summary | Shrinks replay history while preserving a summary | Does not necessarily delete raw files |
| Memory / Dream | Workspace long-term information / background consolidation | Distinct from ordinary Session replay |
| Goal / continuation | Persistent objective / conditional internal extra turns | Does not promise unlimited autonomy at every entry point |
| Cron / Heartbeat / local trigger | Scheduled job / periodic check / local external event | Different trigger and persistence responsibilities |
| Subagent | Delegated task with its own Runner | Results return through the main Agent's system path |
| EventSink | Bound event callback | Owns neither a queue nor a subscription system |
| Channel / Gateway | Platform adapter / long-running composition | Frontend cache is not backend Session |
| workspace / project | Agent-material root / active file and shell root | Check permission and storage ownership by origin |
| fallback | Chooses another candidate runtime after failure | Different from retrying one request; model may change |
| sandbox | Isolation actually enforced by a selected backend | A flag or Windows Job Object does not establish filesystem/network isolation |

For review, ask who creates it, who may change it, when it persists, and when it is released. Those answers are usually more useful than memorizing class names.
