---
title: "nanobot quick reference"
aliases:
  - nanobot source quick reference
tags:
  - nanobot
  - quick-reference
  - source-index
lang: en
translation_key: "examples/nanobot/90-速查参考/00-速查参考.md"
translation_source_hash: 48b0e5b068493d8d82d6d853798f7e687852f29e4b2c1ac815aafa356f8d5c3c
translation_route: zh-CN/examples/nanobot/90-速查参考/00-速查参考
translation_default_route: zh-CN/examples/nanobot/90-速查参考/00-速查参考
---

# nanobot quick reference

This is not a second tutorial. It is an entry point for returning quickly to evidence after completing the core learning path. Start with the table that matches your question, then return to the relevant chapter for context.

## Find an entry point by question

| What are you asking? | Check first | Then read |
|---|---|---|
| How does one term differ from a nearby concept? | [[examples/nanobot/90-quick-reference/01-glossary\|Glossary]] | The corresponding topic chapter |
| Which file, class, function, and test define a behavior? | [[examples/nanobot/90-quick-reference/02-source-and-test-index\|Source and test index]] | [[examples/nanobot/02-runtime-and-source-map/03-source-tree-and-reading-order\|Source tree and reading order]] |
| What does a configuration field or environment variable control? | [[examples/nanobot/90-quick-reference/03-configuration-and-environment-variable-index\|Configuration and environment-variable index]] | [Official configuration documentation](<https://github.com/HKUDS/nanobot/blob/v0.2.2/docs/configuration.md>) |
| Which layer owns a message, event, or streamed value? | [[examples/nanobot/90-quick-reference/04-event-and-protocol-index\|Event and protocol index]] | [[examples/nanobot/03-one-turn/06-streaming-errors-and-stop\|Streaming, errors, and stop]] |
| nanobot is not behaving as expected. Where should I look first? | [[examples/nanobot/90-quick-reference/05-troubleshooting-table\|Troubleshooting table]] | [[examples/nanobot/02-runtime-and-source-map/04-minimal-troubleshooting-flow\|Minimal troubleshooting flow]] |

## Usage principles

1. Tables locate evidence; they do not replace understanding the call chain.
2. All source paths are relative to the current `example/nanobot/code-EN`.
3. Consult the official documentation first for complete public lists of configuration and protocol fields.
4. Metadata fields beginning with an underscore are internal coordination conventions, not automatically stable public APIs.
5. After locating source, read at least one adjacent test to confirm observable behavior.

> [!important] These quick-reference tables describe the current source snapshot
> This section is grounded in the source and tests in the current workspace. It makes no claim about other nanobot versions.

## Suggested search commands

```powershell
Set-Location "example\nanobot\code-EN"

# Find definitions
rg -n "class AgentLoop|class AgentRunner|class SessionManager" nanobot

# Find callers
rg -n "process_direct\\(|run_turn\\(|publish_inbound\\(" nanobot tests

# Let test names expose behavior
rg -n "cancel|fallback|stream|session" tests
```

Return to [[examples/nanobot/index|Learning roadmap]].
