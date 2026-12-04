---
title: "Write a Workspace Skill"
tags:
  - nanobot
  - source-practice
  - Skill
lang: en
translation_key: "examples/nanobot/08-源码实践/04-编写一个Workspace-Skill.md"
translation_route: zh-CN/examples/nanobot/08-源码实践/04-编写一个Workspace-Skill
translation_default_route: zh-CN/examples/nanobot/08-源码实践/04-编写一个Workspace-Skill
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 1e3ab5b7a0cf7e0557eefc49e8671e53be8347a7c21edf780468e720a9161ac7
---

# Lab 4: verify a Skill reaches this Turn

Run `skill_lab.py`, stored next to offline_lab.py:

```powershell
python (Join-Path $nbExamples "skill_lab.py")
```

It creates a temporary trace-review Skill and uses the real SkillsLoader to check identity, summary/body separation, explicit invocation, disabled behavior, and missing environment dependencies. It then checks the body marker in the first real AgentLoop model request. The workspace is removed after exit. `summary_contains_body=false` is expected; `real_loop_request_contains_body=true` establishes end-to-end injection.

Write your own Skill under a dedicated instance workspace at `skills/trace-review/SKILL.md`. A minimal version is:

```markdown
---
name: trace-review
description: Review an Agent trace using request, tool, result, and response evidence.
---

# Trace review

Identify the request, tool call id, tool result, and final response.
Report observations separately from assumptions.
Do not invent events absent from the trace.
```

Modify the SKILL constant in a lab copy to include a unique marker and compare summary with the explicit RuntimeContextBlock. Replace `$trace-review` in the current message with an ordinary review request. The explicit block disappears while the summary stays in the system prompt; this does not prove a model cannot read the Skill on demand. Try a mismatched name and directory, observe valid_skill_metadata=false, and explain why raw loading can still read a local file.

**Acceptance:** your Skill text, request evidence for its unique marker, and explanations for no explicit invocation, disabled, and missing-dependency controls. Test adherence with a live instance only if desired; offline injection does not promise compliance. See the [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/07-extension-development/02-add-a-skill|Skill contract]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/skills.py::SkillsLoader](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/skills.py#L51)
- [nanobot/agent/loop.py::AgentLoop._build_turn](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1865)
