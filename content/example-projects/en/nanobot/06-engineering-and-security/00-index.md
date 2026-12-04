---
title: "Engineering and security learning path"
tags:
  - nanobot
  - engineering
  - security
  - debugging
lang: en
translation_key: "examples/nanobot/06-工程与安全/00-工程与安全.md"
translation_route: zh-CN/examples/nanobot/06-工程与安全/00-工程与安全
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/00-工程与安全



content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: f4e074ef37bd615e93b9ea44a2eecf6ae377f6a7795d9c64fe10475407352a50
---

# Engineering reference: beyond one successful run

The core path requires basic reasoning from [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/06-engineering-and-security/01-asyncio-concurrency-cancellation-and-cleanup|concurrency and cancellation]] and [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/06-engineering-and-security/04-workspace-shell-and-ssrf-security-boundaries|Tool security boundaries]]. Read the remaining material when changing persistence or runtime surfaces.

- [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/06-engineering-and-security/02-errors-retries-and-data-consistency|Errors, retries, and consistency]]: which layer should retry?
- [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/06-engineering-and-security/03-logging-runtime-events-and-testing|Logs, events, and testing]]: what evidence identifies the failure?
- [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/06-engineering-and-security/05-packaging-webui-build-and-cross-platform|Packaging and portability]]: why does working source not prove a working wheel/WebUI?
- [[Knowledge/AI Agent Engineer/content/example-projects/en/nanobot/90-quick-reference/06-asyncio-in-depth|Asyncio reference]]: look up Queue, Lock, Semaphore, ContextVar, and async streams as needed.

Diagram creation → use → close for each resource. Separate normal completion, user cancellation, service shutdown, and process crashes. One offline success is not a guarantee across platforms or security modes.
