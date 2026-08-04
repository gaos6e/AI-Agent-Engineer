---
title: "Source practice"
tags:
  - nanobot
  - source-practice
  - debugging
  - extension-development
lang: en
translation_key: "examples/nanobot/08-源码实践/00-源码实践导航.md"
translation_source_hash: 78f3e9486aaa628dd095b1dd3f64fc4e0b78b41ae969f32e37f087e8f93caf81
translation_route: zh-CN/examples/nanobot/08-源码实践/00-源码实践导航
translation_default_route: zh-CN/examples/nanobot/08-源码实践/00-源码实践导航
---

# Source practice

This section turns the preceding knowledge into observable, verifiable tasks. Every exercise states its objective, required source reading, expected observations, completion criteria, verification method, and review questions.

## Prerequisites

- Complete at least the “One Turn” learning path.
- Set up an isolated configuration by following [[examples/nanobot/02-runtime-and-source-map/01-first-request-with-deepseek|Your first request with DeepSeek]].
- Know how to set a Python function breakpoint in your IDE.
- Use a separate workspace and test Sessions for every experiment; never use important chat history.

## Practice levels

| Difficulty | Exercise | Modify nanobot source? |
|---|---|---|
| 1 | [[examples/nanobot/08-source-practice/01-trace-a-tool-free-turn\|Trace a Tool-free Turn]] | No |
| 1 | [[examples/nanobot/08-source-practice/02-trace-a-tool-call-and-session\|Trace a Tool Call and Session]] | No |
| 2 | [[examples/nanobot/08-source-practice/03-reproduce-streaming-cancellation-and-retry\|Reproduce streaming, cancellation, and retry]] | No |
| 2 | [[examples/nanobot/08-source-practice/04-write-a-workspace-skill\|Write a Workspace Skill]] | No source change; writes to the lab workspace |
| 3 | [[examples/nanobot/08-source-practice/05-build-a-read-only-tool-plugin\|Build a read-only Tool plugin]] | No core change; installs an isolated plugin |
| 4 | [[examples/nanobot/08-source-practice/06-capstone-extension-design-review\|Capstone extension design review]] | Design first; implementation is optional |

## The learning loop

```mermaid
flowchart TD
    A["Write down a prediction"] --> B["Run or debug"]
    B --> C["Record real objects and state"]
    C --> D["Return to the source to explain differences"]
    D --> E["Reproduce with a test"]
    E --> F["Write a short retrospective"]
    F --> A
```

Prediction comes first. Single-stepping through thousands of lines without one often leaves only the impression that “I saw the code,” not a reusable mental model.

## Shared experiment-note template

Create a note section like this for each exercise:

```markdown
## My prediction

## Actual call chain

## Key object snapshots

## Differences from my prediction

## Source evidence

## Test evidence

## Still uncertain
```

“Still uncertain” is not a failure. It separates facts established by the code from questions that require another experiment.

## Safety rules

- Do not screenshot or copy API keys from a debugger's variable view.
- Do not use an important real workspace for write or cancellation experiments.
- Do not test Tools that can cause external side effects such as payment, email, deletion, or publishing.
- Put modification exercises in an isolated plugin or example directory.
- Change only one variable at a time.
- A smoke test against a real model does not replace deterministic tests.

Next: [[examples/nanobot/08-source-practice/01-trace-a-tool-free-turn|Trace a Tool-free Turn]]
