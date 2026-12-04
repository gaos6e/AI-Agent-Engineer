---
title: "One Turn learning path"
tags:
  - nanobot
  - AgentLoop
  - AgentRunner
  - Turn
lang: en
translation_key: "examples/nanobot/03-一次Turn/00-一次Turn学习导航.md"
translation_route: zh-CN/examples/nanobot/03-一次Turn/00-一次Turn学习导航
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/00-一次Turn学习导航

content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: bf623fcbc9fd60889b245b0a6bd4d9dbe435b175354b4cd370b4444652023c80
---

# Core path: explain one turn

Start after running plain. **A turn is the processing lifecycle of one inbound message. A model request is an operation that can repeat inside it.** They are not one-to-one.

Use the normal path below as a map, then read the linked lessons. Defer unfamiliar recovery branches until the reference material; they need not block understanding a normal tool call.

```mermaid
sequenceDiagram
    participant Coordinator as AgentLoop
    participant Runner as AgentRunner
    participant Model as Provider
    participant Tools as ToolRegistry
    Coordinator->>Coordinator: inbound / restore / compact
    Coordinator->>Coordinator: command (may return early)
    Coordinator->>Coordinator: build via ContextBuilder
    Coordinator->>Runner: AgentRunSpec + LLMRuntime
    Runner->>Model: model request 1
    Model-->>Runner: tool call
    Runner->>Tools: validate and execute
    Tools-->>Runner: tool result
    Runner->>Model: request 2 with result
    Model-->>Runner: final answer
    Runner-->>Coordinator: AgentRunResult
    Coordinator->>Coordinator: save via Session / respond
```

ContextBuilder and Session calls are grouped within Loop stages to keep the core cycle readable. They remain separate objects; later lessons expand the actual calls.

## Reading and verification order

1. [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/01-messages-session-keys-and-entry-points|Messages and Session keys]]: who owns the input?
2. [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/02-agentloop-state-machine|Turn stages]]: when does Loop restore, route commands, and save? Run session.
3. [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/03-contextbuilder-and-model-context|Context construction]]: what does the model see?
4. [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/04-agentrunner-model-tool-loop|Runner loop]]: why is there a second request? Run tool.
5. [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/05-tool-registration-validation-and-execution|Tool contracts]]: who rejects invalid input? Run invalid.
6. [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/06-streaming-errors-and-stop|Streaming, errors, and stopping]]: why does execution end? Run stream, retry, and cancel.
7. [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/03-one-turn/07-persistence-response-and-runtime-events|Persistence and output]]: what reaches disk and what only serves presentation?

**Completion evidence:** sequence diagrams for plain and tool, identifying objects, awaits, and messages added between requests. Explain why the system prompt is not directly persisted as a user conversation message. Then study Session details and implement a read-only Tool.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/agent/loop.py::AgentLoop._process_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1594)
- [nanobot/agent/runner.py::AgentRunner](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/runner.py#L141)
