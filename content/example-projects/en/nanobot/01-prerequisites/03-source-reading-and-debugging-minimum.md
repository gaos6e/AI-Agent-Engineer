---
title: "Source reading and debugging minimum"
tags:
  - nanobot
  - debugging
  - pytest
  - prerequisites
lang: en
translation_key: "examples/nanobot/01-前置知识/03-源码阅读与调试最低要求.md"
translation_route: zh-CN/examples/nanobot/01-前置知识/03-源码阅读与调试最低要求
translation_default_route: zh-CN/examples/nanobot/01-前置知识/03-源码阅读与调试最低要求

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 26f875604922ce2c4568397773ef765b59b3ccea8c957dcccaeb049f2166413d
---

# Read source to answer one question

Start with a question such as “Why does an invalid tool argument still lead to a second model request?” Trace callers, input changes, and test assertions. Avoid reading the entire directory line by line at the outset.

## Enter the debugger through an offline experiment

Use the environment and example paths from [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/00-index|environment setup]]. In that virtual environment, run:

```powershell
python -m pdb (Join-Path $nbExamples "offline_lab.py") --scenario tool
```

At the initial pdb prompt, enter `!from nanobot.agent.runner import AgentRunner`, then `b AgentRunner._request_model` and `c`. Inspect `messages` with `p messages` and the admitted model with `p spec.runtime.model`. Use `n` to step over, `s` to step into, and `c` to continue. If pdb cannot resolve the function name, use the pinned source link below to find its line and enter `b full-file-path:line`; you can also launch this script in VS Code's debugger.

The first request has no tool result. The second should contain a tool message with the matching call ID. Pausing the process also pauses other Tasks; that is not evidence of deadlock.

## Find the smallest relevant source area

```powershell
Set-Location $nbSource
rg -n "process_direct|_process_message|_run_turn" nanobot/agent/loop.py
rg -n "prepare_call|execute" nanobot/agent/tools/registry.py
rg -n "invalid|tool_call_id" tests/agent/test_runner_tool_execution.py
```

Without `rg`, use `Select-String -Path file -Pattern pattern`. Locate definitions and callers. A test name is not a conclusion: read setup, action, and assertions. When debugger variables contain real user content or credentials, record only shapes, counts, and essential redacted excerpts.

Keep four short notes: prediction; observed message or stage; pinned function and test; what remains unproven. “Call IDs match with the fake Provider” does not establish hosted DeepSeek tool compatibility.

**Continue when:** you can pause at both requests, explain the changed messages, and locate a corresponding assertion. Next on the core path: [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/00-index|one turn]].

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/runner.py::AgentRunner._request_model](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L865)
- [tests/agent/test_runner_tool_execution.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_tool_execution.py)
