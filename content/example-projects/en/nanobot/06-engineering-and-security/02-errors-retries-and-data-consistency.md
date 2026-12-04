---
title: "Errors, retries, and data consistency"
tags:
  - nanobot
  - error-handling
  - retries
  - data-consistency
lang: en
translation_key: "examples/nanobot/06-工程与安全/02-错误、重试与数据一致性.md"
translation_route: zh-CN/examples/nanobot/06-工程与安全/02-错误、重试与数据一致性
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/02-错误、重试与数据一致性
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
translation_source_hash: 8130562197fdb6182dbe3b3983a352d69ac5448d7069082cc51f7949b1be11db
---

# Errors and consistency: identify the failed operation

One user request can encounter network retries, fallback, content recovery, Tool errors, persistence failure, or Channel delivery failure. Their inputs, repeated side effects, and completion evidence differ.

| Layer | Handling entry | What you cannot infer |
| --- | --- | --- |
| Transient Provider failure | Base retry with structured status/semantics | Every 429 deserves endless retries |
| Model routing failure | FallbackProvider | Provider state remains compatible across models |
| Empty/length/budget result | Runner recovery/finalization | Recovery is a fresh user turn |
| Tool input/execution | Registry + execute_tool_calls | Tool errors are network disconnects |
| Session/Memory save | Separate persistence paths | One atomic save is a transaction over all state |
| Delivery | ChannelManager and platform send | Missing delivery justifies rerunning tools |

## Ask whether an effect already occurred

Standard Provider retry uses 1/2/4-second backoff. Permanent errors, authentication, and billing semantics differ from temporary rate limits. Persistent mode retains termination and cancellation boundaries; it is not guaranteed never to fail. Retrying visible answer text can duplicate output, requiring supported stream-recovery semantics.

Tools define side-effect boundaries. A file write or sent message may precede a saved checkpoint. Retrying can repeat it. Call IDs associate causes and results; they are not universal idempotency keys. External-write tools need domain-specific deduplication and observable state, not an unconditional retry after except.

## Atomic files have limited scope

Default Session storage uses locks and temporary replacement. Memory history and Cron stores have separate implementations. An async lock may protect one process; a file lock can coordinate processes. Avoid conflating them. Preventing partial files does not atomically commit several files or roll back remote actions.

Preserve the original file, failing stage, and last successful boundary during diagnosis. Do not overwrite corrupt state with empty Sessions without a backup. Successful repair does not imply lossless recovery.

**Exercise:** inspect replacement-failure assertions in Session atomic tests and explain why the old file survives. Compare retry and invalid by request count and error layer. Design evidence handling for “message sent, save failed”; uncertainty is acceptable, speculative exactly-once claims are not.

## Source check

These links pin the v0.3.5 commit. Test links are verification entry points; the version record distinguishes tests actually run.

- [nanobot/providers/base.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py)
- [nanobot/providers/fallback_provider.py::FallbackProvider](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/fallback_provider.py#L102)
- [nanobot/agent/tools/execution.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/execution.py)
- [nanobot/session/manager.py::JsonlSessionStore](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/manager.py#L548)
- [tests/agent/test_session_atomic.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_session_atomic.py)
- [tests/agent/test_runner_errors.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_errors.py)
