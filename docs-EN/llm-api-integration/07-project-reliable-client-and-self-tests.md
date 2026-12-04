---
title: "Project: Reliable Client Core and Self-Tests"
tags:
  - llm-api
  - project
  - testing
  - reliability
aliases:
  - LLM API Integration Project
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
execution_verified: 2026-12-04
source_baseline:
  - Python 3.12 standard-library documentation
  - RFC 9110 HTTP Semantics
  - OpenAI, Anthropic, and Google official error and streaming documentation
lang: en
translation_key: LLM API集成/07-可靠客户端项目与自测.md
translation_source_hash: 985c5fb6be6252ae67274a7ccb4d810b498a5807dd599015eff557081d86eac6
translation_route: zh-CN/LLM-API集成/07-可靠客户端项目与自测
translation_default_route: zh-CN/LLM-API集成/07-可靠客户端项目与自测
---

# Project: Reliable Client Core and Self-Tests

> [!abstract] Core Mental Model
> - **Stress-test your reliability core offline first**: use deterministic mock transports, fake clocks, and seeded RNGs to verify backoff, deadlines, error classification, and streaming state machines in under 10 milliseconds—completely decoupled from network flakiness.
> - **Respect the evidence boundary**: this project proves the contract of a provider-agnostic core using local canonical events. It does not replace real SDK socket timeouts, raw wire SSE framing, or live integration suites.
> - **Production gates must never rely on bare `assert`**: running all 22 unit tests in both normal mode and `python -O` optimized mode proves every critical invariant uses explicit runtime checks rather than removable assertions.

## Project Scope & Architecture

Lessons 01 through 06 established mental models for credentials, lifecycles, message contracts, bounded streaming, retry budgets, and observability. This capstone turns those principles into a **zero-dependency, fully offline** reliable client core featuring:

- Strictly validated `LLMRequest` and `LLMResponse` contracts;
- Explicit separation of `TransientError` (retryable), `PermanentError` (never retried), and unexpected exceptions (fail closed);
- A single retry scheduler honoring `Retry-After`, exponential caps, jitter, `max_attempts`, and `retry_deadline_seconds`;
- A resource-bounded canonical streaming state machine capped at 4,096 events and 100,000 cumulative characters.

```mermaid
flowchart LR
    REQ["LLMRequest (Stable operation_id / prompt_version)"] --> RETRY["call_with_retry (Single Retry Owner)"]
    RETRY --> TRANS["Mock / Adapter Transport"]
    TRANS -- "TransientError" --> CALC{"Check max_attempts & Monotonic Deadline"}
    CALC -- "Allowed" --> SLEEP["max(Retry-After, Jittered Backoff)"]
    SLEEP --> TRANS
    CALC -- "Exhausted" --> EXH["RetryExhaustedError (Full Attempt Ledger)"]
    TRANS -- "PermanentError / Unknown" --> FAIL["Surface Immediately (Zero Retries)"]
    TRANS -- "Canonical Event Stream" --> SM["Bounded Stream State Machine (<=4096 events / <=100k chars)"]
    SM -- "Valid finished" --> OUT["StreamResult (completed / refused / truncated)"]
    SM -- "error / EOF / Limit" --> SERR["StreamError / StreamLimitError (request_id + Bounded Partial)"]
```

## Project Files

| File | Responsibility |
| --- | --- |
| [[llm-api-integration/examples/reliable_client.py\|reliable_client.py]] | Strict request/response contracts, error taxonomy, retry scheduler, attempt records, mock transport, and bounded canonical stream state machine |
| [[llm-api-integration/examples/test_reliable_client.py\|test_reliable_client.py]] | **22 unit tests** covering validation, backoff/jitter, deadlines, unknown failures, stream ordering, partials, terminal states, and resource bounds |

## Cross-Platform Run Commands

The project uses only the Python standard library (Python 3.11+, recommended 3.12+), makes zero network calls, reads zero environment variables, and performs zero real sleeps. Run from the repository root:

**Bash (macOS / Linux):**

```bash
pushd "content/example-resources/en/llm-api-integration" >/dev/null
python3 --version
# Run all 22 regression tests in standard mode, treating warnings as errors
python3 -B -W error -m unittest discover -s ./examples -p 'test_reliable_client.py' -v
# Re-run with -O to confirm safety checks do not depend on stripped bare asserts
python3 -O -B -W error -m unittest discover -s ./examples -p 'test_reliable_client.py' -v
popd >/dev/null
```

**PowerShell (Windows):**

```powershell
Push-Location -LiteralPath 'content\example-resources\en\llm-api-integration'
python --version
# Run all 22 regression tests in standard mode, treating warnings as errors
python -B -W error -m unittest discover -s .\examples -p 'test_reliable_client.py' -v
# Re-run with -O to confirm safety checks do not depend on stripped bare asserts
python -O -B -W error -m unittest discover -s .\examples -p 'test_reliable_client.py' -v
Pop-Location
```

`-B` prevents writing `.pyc` files into the repository, and `-W error` turns deprecation or resource warnings into immediate failures. When building a real SDK adapter, still isolate dependencies outside the docs repository as covered in [[llm-api-integration/01-environment-dependencies-and-secret-management|Environment, Dependencies, and Secret Management]].

## Step-by-Step Code Walkthrough

### 1. Inspect the Canonical Contracts

`LLMRequest` carries a stable `operation_id`, `prompt_version`, logical `model_profile`, and user input across every attempt. `LLMResponse` splits `completed`, `refused`, and `truncated` into explicit terminal states while preserving the vendor `request_id`, actual serving model, and raw usage units.

Keep the boundary clear: these dataclasses validate local shape only and do not auto-redact `user_text`. Production logs must still follow an allowlist rather than serializing full request objects.

### 2. Verify Single-Owner Retry and Error Isolation

`call_with_retry()` catches **only `TransientError`**. Auth failures, forbidden actions, malformed schemas, quota exhaustion (`insufficient_quota`), and unsupported capabilities map to `PermanentError`; unexpected bugs like `KeyError` or `TypeError` propagate immediately rather than being retried blindly.

Each backoff wait combines four constraints:
- Capped exponential delay with bounded random jitter;
- Provider `retry_after_seconds` floor parsed by the adapter;
- `max_attempts` cap;
- `retry_deadline_seconds` measured against a monotonic clock.

Because tests inject fake clocks, sleepers, and RNGs, every edge case executes in milliseconds. Live SDK adapters must still configure per-attempt `connect / read / write` socket timeouts alongside this outer deadline.

### 3. Inspect Attempt Evidence and Exhaustion Diagnostics

Both successful results and `RetryExhaustedError` carry the full attempt list: each attempt's outcome, structured `error_category`, server `request_id`, and planned sleep. `operation_id` stays constant while `request_id` varies per attempt. Exhaustion errors cleanly distinguish `attempts_exhausted` from `retry_deadline_exhausted`, telling operators whether latency or attempt budgets ran out first.

### 4. Dissect the Bounded Canonical Stream State Machine

The local canonical protocol defines four events: `response.started`, `response.text.delta`, `response.finished`, and `response.failed`. Key invariants include:
- **Authoritative terminals only**: `StreamResult` is returned solely upon a valid `response.finished`, keeping `completed`, `refused`, and `truncated` distinct.
- **Bounded memory and CPU**: caps event count at `4,096` and checks cumulative `text_chars <= 100,000` before every append—blocking both 100k tiny chunks and a single oversized 200 KB delta. Crossing either bound raises non-retryable `StreamLimitError` with resource name, limit, observed count, `request_id`, and bounded partial evidence.
- **Strict ordering & drift detection**: deltas before `started`, duplicate starts, post-terminal events, premature EOF, malformed usage, or unknown canonical event types all fail loudly without releasing partial payloads.

## Local Verification Record & Evidence Boundary

Latest local verification (2026-12-04):
- Standard mode: all **22 tests** in `test_reliable_client.py` pass with `-W error`.
- Optimized mode (`-O`): all **22 tests** pass, proving invariants do not rely on bare `assert`.
- Zero network calls, zero secrets, zero wall-clock sleeps.

**What this project does NOT prove** (covered in Lesson 08 and live integration tests): real cloud API reachability, pinned-SDK wire SSE framing, proxy timeouts, TLS behavior, live rate-limit header parsing, or real model task quality.

## Seven-Step Checklist for Wiring a Real Provider Adapter

1. Pin the official SDK version and verify current auth, timeout, default retry, error code, prompt-caching, and streaming docs.
2. Implement an adapter mapping SDK exceptions by structured `code/type` into `TransientError` or `PermanentError`.
3. Set `max_retries=0` on the SDK (or budget explicitly) so only one layer owns retries.
4. Inject credentials via a secret manager or WIF and run a minimal non-sensitive smoke test.
5. Map real typed SSE events into the state machine and fault-inject disconnects, refusals, truncations, and unknown events.
6. Emit allowlisted telemetry with `operation_id`, per-attempt `request_id`, version digests, raw + normalized `usage`, and cache hit ratio.
7. Validate against offline regressions and a small canary before full production rollout.

## Self-Check Questions & Reference Answers

1. **Why must HTTP `429` sometimes map to `TransientError` and other times map to `PermanentError`?**
   <details><summary>Show Reference Answer & Explanation</summary>
   HTTP `429` covers both short-term RPM/TPM rate throttling (transient—typically succeeds after backoff and `Retry-After`) and exhausted billing or account quota (such as `insufficient_quota`, which is permanent until spend limits change). Always inspect the structured exception class and `error.code` so quota failures fail fast and alert ops instead of burning retry budgets.
   </details>

2. **If the SDK retries twice (3 attempts), the outer wrapper allows 3 attempts, and the job queue retries 3 times (4 deliveries), what is the worst-case upstream request count during a sustained outage?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Worst-case upstream calls multiply across every independent layer: `3 (SDK) × 3 (app) × 4 (queue) = 36 HTTP requests`. Each layer thinks its cap is small, yet stacked together they overwhelm upstream quotas. Disable redundant retries and enforce a single retry owner.
   </details>

3. **What distinct failure modes do `retry_deadline_seconds` and a per-call SDK `read timeout` guard against, and what breaks if either is omitted?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Per-call `read timeout` keeps one stalled TCP connection from hanging forever; `retry_deadline_seconds` bounds **total end-to-end elapsed time** across all retries and backoff sleeps. Without `read timeout`, one stuck call eats the entire budget; without `retry_deadline_seconds`, multiple slow attempts plus exponential sleeps blow past caller SLA deadlines.
   </details>

4. **Why do neither HTTP `200` nor the first text delta prove stream completion? Why enforce both `max_events` (4,096) and cumulative `text_chars` (100,000), and how does the cumulative check also catch one giant delta?**
   <details><summary>Show Reference Answer & Explanation</summary>
   HTTP `200` headers flush before streaming begins; in-stream errors, truncations, or drops can still occur afterward, so only an explicit terminal event proves completion. `max_events` stops CPU exhaustion from millions of tiny/empty chunks, while `text_chars` caps memory usage. Because the check evaluates `current_chars + len(delta) > 100_000` *before* appending, a single 150,000-char delta is rejected immediately with `StreamLimitError`.
   </details>

5. **Why can you not simply concatenate a partial streamed response from attempt 1 with the output of a fresh retry attempt?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Re-posting the request initiates an independent autoregressive generation from scratch—the model will not seamlessly continue from the exact dropped token. Concatenating the two creates garbled prose or malformed double-root JSON. Discard and mark the old partial failed unless the provider supports an explicit, verifiable resumption cursor.
   </details>

6. **What distinct roles do `operation_id`, `trace_id`, and vendor `request_id` play in reliability and debugging?**
   <details><summary>Show Reference Answer & Explanation</summary>
   - `operation_id`: links every retry attempt belonging to one business intent for attempt auditing and idempotency.
   - `trace_id`: correlates an end-to-end user request across gateways, retrieval steps, multiple LLM calls, and tool executions in distributed tracing.
   - Vendor `request_id`: uniquely identifies a single upstream HTTP attempt when opening support tickets with OpenAI, Anthropic, or Google.
   </details>

## Next Step

Continue to [[llm-api-integration/08-project-provider-contract-tests|Project: Three-Provider Contract Tests]] to step up from the canonical core to real OpenAI Responses, Anthropic Messages, and Gemini Interactions v1 streaming parsers and continuation builders, or return to [[llm-api-integration/00-index|LLM API Integration]].

## Verified References

- [Python: `unittest` — Unit testing framework](https://docs.python.org/3/library/unittest.html)
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110)
- [OpenAI: Rate limits](https://developers.openai.com/api/docs/guides/rate-limits) & [Streaming API responses](https://developers.openai.com/api/docs/guides/streaming-responses)
- [Anthropic: API errors](https://platform.claude.com/docs/en/api/errors)
- [Google: Gemini API Troubleshooting](https://ai.google.dev/gemini-api/docs/troubleshooting)
