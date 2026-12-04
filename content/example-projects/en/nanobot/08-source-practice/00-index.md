---
title: "Source practice"
tags:
  - nanobot
  - source-practice
  - debugging
  - extension-development
lang: en
translation_key: "examples/nanobot/08-源码实践/00-源码实践导航.md"
translation_route: zh-CN/examples/nanobot/08-源码实践/00-源码实践导航
translation_default_route: zh-CN/examples/nanobot/08-源码实践/00-源码实践导航
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: a0340db5756ddeed5a1c20d7ee01664f59556748b7e12ed1b9d75e477a0282e1
---

# Complete the course with evidence

Interleave these labs with the main path instead of waiting until the end. Follow [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/00-index|setup]] to define `$nbLab`, `$nbSource`, and `$nbExamples`. Scripts, source, and tests must use the same v0.3.5 baseline.

| Lab | Prerequisite | Deliverable and progression check | Live API |
|---|---|---|---|
| [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/01-trace-a-tool-free-turn\|1. Plain request and Turn]] | Messages, await | Two-layer call map and one-request evidence | No |
| [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/02-trace-a-tool-call-and-session\|2. Tools and Sessions]] | Runner/Registry | Request differences, call id, reloaded history | No |
| [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/03-reproduce-streaming-cancellation-and-retry\|3. Streaming, cancellation, retry]] | Task/cancel | Three observations and correct failure-layer diagnosis | No |
| [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/04-write-a-workspace-skill\|4. Skill]] | ContextBuilder | Compare summary, body injection, and disabled behavior | No |
| [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/05-build-a-read-only-tool-plugin\|5. Complete Tool plugin]] | Lab 2 | Installed discovery, six tests, Runner round trip, one change | No |
| [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/08-source-practice/06-capstone-extension-design-review\|6. Design review]] | Previous five | Explainable design and failure paths | Initially no |

The minimal regression command is `python (Join-Path $nbExamples "test_offline_lab.py")`. It contains two test groups: seven runtime scenarios, and Skill comparisons with real Loop injection. Install and test the plugin separately; it is not required for the introductory regression.

Record prediction → observation → source → explanation → evidence limits. JSON, breakpoints, and test assertions all count. Exclude real user histories, keys, and full online configuration. Scripted replies **do not establish model reasoning or memory**: returning 37 verifies the history-injection path.

Without dependency-download access, read and write predictions while marking execution incomplete. After the offline path passes, optionally observe [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/02-runtime-and-source-map/01-first-request-with-deepseek|DeepSeek]], remote MCP, or a platform Channel. Paid calls and external permissions are separate checks, not prerequisites for the main path.
