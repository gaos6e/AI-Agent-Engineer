---
title: "ContextBuilder and model context"
tags:
  - nanobot
  - ContextBuilder
  - context-engineering
lang: en
translation_key: "examples/nanobot/03-一次Turn/03-ContextBuilder与模型上下文.md"
translation_route: zh-CN/examples/nanobot/03-一次Turn/03-ContextBuilder与模型上下文
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/03-ContextBuilder与模型上下文
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 1585dd02358d380e2055e32bfd0a2881f28f37afe5e201da2adbe710490155da
---

# ContextBuilder: who assembles model input?

The user's text is only part of the context. The builder combines identity/instructions, Memory, Skills, Session summary, history, and current input. Request governance and Provider protocol conversion can further change the final request.

## Separate three message views

| Layer | Source | Why it differs |
| --- | --- | --- |
| Raw Session records | `Session.messages` | Conversation and internal metadata, not every wire payload |
| Replay history | `Session.get_history()` | Filters unsuitable records and preserves tool/summary boundaries |
| Current model input | ContextBuilder + ContextGovernor + Provider | Adds system/runtime information, governs budget, adapts protocol |

`TranscriptInput` carries history, current_message, media, current_role, session_summary, and runtime_context_blocks. It preserves boundaries; `build_transcript()` assembles the list. The current message is not automatically merged with the previous history message because their roles match. Provider-level normalization for protocol compatibility is a separate concern.

## System and Runtime Context

System prompt construction includes template identity, bootstrap files, the tool contract, effective-project information, non-default Memory content, always Skills, other Skills' summaries, and available Session summary. Not every Skill is loaded in full. Ordinary Skills are usually indexed first and read when needed.

The configured agent workspace owns SOUL, USER, Memory, and custom Skills. A Session may select another project workspace; its AGENTS file, relative tool paths, and shell working directory follow that project. This distinction becomes visible when selecting a WebUI project.

Structured Runtime Context blocks attach current routing, time, goal, and capability information to the current message. Persistence handles internal metadata so transient information is not repeatedly replayed. Do not blindly forward `_meta` to a provider or expose it to clients.

Filtered images can become encoded image blocks. Documents generally enter through attachment references and reading capabilities. This does not imply equal media support across Providers; consult runtime-surface material when needed.

**Experiment:** session's second request contains earlier input and a newly built system message, while stored_roles contains no system record. Identify what came from history and what was rebuilt. Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/04-agentrunner-model-tool-loop|Runner]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/context.py::TranscriptInput](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L73)
- [nanobot/agent/context.py::ContextBuilder.build_system_prompt](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L101)
- [nanobot/agent/context.py::ContextBuilder.build_transcript](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L276)
- [nanobot/agent/context.py::ContextBuilder.build_current_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context.py#L310)
- [tests/agent/test_context_builder.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_context_builder.py)
