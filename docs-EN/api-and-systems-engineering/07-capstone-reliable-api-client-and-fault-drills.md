---
title: "Capstone: Reliable API Client and Fault Drills"
tags:
  - AI-Agent-Engineer
  - capstone
  - http
  - reliable-client
  - fault-injection
  - testing
difficulty: beginner
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: API与系统工程/07-综合实战-高可靠API客户端与故障排障演练.md
translation_source_hash: 69cbd183a900f3a19e56636865d5e009856f4f56213a6789d3fd2b0375a3688d
translation_route: zh-CN/API与系统工程/07-综合实战-高可靠API客户端与故障排障演练
translation_default_route: zh-CN/API与系统工程/07-综合实战-高可靠API客户端与故障排障演练
---

# Capstone: Reliable API Client and Fault Drills

> [!abstract] Core Mental Model
> - **Never meet your first `503`, truncated JSON, wrong `Content-Type`, or cursor loop in production**: Reproducing every single fault deterministically against an offline loopback fault-injection server (`mock_api_server.py`) is how reliable clients are built.
> - **Unit tests verify logic in milliseconds; loopback integration tests verify real TCP/HTTP stacks**: Inject fake `sleep` and random generators for instant deterministic unit tests, then bind a real `ThreadingHTTPServer` on `127.0.0.1:0` for zero-flakiness integration tests.
> - **Clean error taxonomy drives upstream agent decisions**: Separating transport errors (`ApiTransportError`), HTTP status errors (`ApiHttpError`), and contract/parse errors (`ApiResponseError`) tells your orchestrator whether to retry, defer, or escalate.

## Scenario and Fault-Injection Architecture

This capstone ties Lessons 1–6 together—HTTP semantics, credential-safe URL validation, split timeouts, jittered retries, `Retry-After` capping, idempotent writes, and loopback network diagnostics—inside one fully offline Python suite:

```mermaid
flowchart LR
    subgraph Client["Client: reliable_client.py"]
        Init["Init Guards (No Embedded Creds/Query, trust_env=False, Split Connect/Read Timeouts)"]
        Ops["Contract-Aware Methods: iter_items / get_flaky_status / create_job"]
        Loop["Private Retry Loop (Idempotent/Authorized Endpoints Only + Retry-After Cap + Jitter)"]
        Err["Error Taxonomy: ApiTransportError / ApiHttpError / ApiResponseError"]
        Init --> Ops --> Loop --> Err
    end

    subgraph Server["Loopback Fault Server: mock_api_server.py (127.0.0.1)"]
        E1["/items — Valid Cursor Pagination"]
        E2["/looping-items & /endless-items — Cursor Cycle & Unbounded Pages"]
        E3["/flaky — Two 503s (Retry-After:0), Then 200 OK"]
        E4["/retry-later — 503 (Retry-After:120) Testing Fail-Fast Deferral"]
        E5["/bad-json & /text-json & /redirect & /no-content — Protocol Edge Cases"]
        E6["/jobs — Idempotency-Key Replay & Payload-Conflict Enforcement"]
    end

    Loop <-->|"Loopback HTTP (Zero External Network)"| Server
```

## Offline Asset Inventory and Code Walkthrough

All files live in the repository's offline example directory:

| File | Role | Key Design Highlights |
| --- | --- | --- |
| [[api-and-systems-engineering/examples/mock_api_server.py\|mock_api_server.py]] | Loopback-only (`127.0.0.1`) multithreaded fault-injection server | Thread-safe `Lock`-guarded state reproducing 10+ real production HTTP failure modes |
| [[api-and-systems-engineering/examples/reliable_client.py\|reliable_client.py]] | Production-style resilient HTTP client | Rejects embedded creds in `base_url`, sets `trust_env=False`, enforces `seen_cursors` + `max_pages`, keeps retry authorization private to endpoint-aware methods |
| [[api-and-systems-engineering/examples/demo.py\|demo.py]] | End-to-end interactive CLI walkthrough | Runs cursor pagination, transient `503` recovery, and idempotent replay with a shared `Idempotency-Key` |
| [[api-and-systems-engineering/examples/test_reliable_client_unit.py\|test_reliable_client_unit.py]] | Deterministic unit suite | Injects fake `HttpSession`, `sleep`, and `random_between` for zero-delay branch coverage |
| [[api-and-systems-engineering/examples/test_reliable_client_integration.py\|test_reliable_client_integration.py]] | Loopback TCP integration suite | Exercises real sockets and live fault endpoints with zero external dependencies |
| [[api-and-systems-engineering/examples/test_openai_api_markdown.py\|test_openai_api_markdown.py]] | Contract self-check test | Demonstrates encoding API documentation & boundary invariants as automated assertions |
| [[api-and-systems-engineering/examples/requirements.txt\|requirements.txt]] | Minimal dependency list | Only `requests` required |

### Four Engineering Details Worth Studying Closely

1. **Transport decoupling via `Protocol` (`HttpSession`)**: In [[api-and-systems-engineering/examples/reliable_client.py|reliable_client.py]] lines 22–29, the client depends on a minimal `HttpSession` protocol instead of concrete `requests.Session`, making fake injection in unit tests clean and monkeypatch-free.
2. **Dual pagination guard (`seen_cursors` + `max_pages`)**: `/looping-items` repeats `"loop"` forever; `/endless-items` increments `page-0 -> page-1 -> ...` forever. Neither guard alone defeats both attacks—combining both closes every pagination DoS vector.
3. **Blocking `bool`, `NaN`, and `inf` in numeric settings**: `_finite_number` (lines 72–86) rejects `True`, `False`, `NaN`, and `inf` for timeouts, backoff, and jitter so a malformed config value never silently disables timeouts.
4. **Explicit `Session` ownership tracking**: If a caller passes a shared connection pool via `session=...`, `client.close()` never tears down the caller's session (`self._owns_session = False`); it only closes sessions it created itself.

## Step-by-Step Lab Drills

### Step 1: Set Up an Isolated Environment and Run Unit + Integration Tests

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/en/api-and-systems-engineering/examples"
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt

# 1. Run millisecond deterministic unit tests
python3 -m unittest test_reliable_client_unit.py -v

# 2. Run real loopback TCP integration fault tests
python3 -m unittest test_reliable_client_integration.py -v
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\en\api-and-systems-engineering\examples"
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt

# 1. Run millisecond deterministic unit tests
python -m unittest test_reliable_client_unit.py -v

# 2. Run real loopback TCP integration fault tests
python -m unittest test_reliable_client_integration.py -v
```

### Step 2: Two-Terminal Live Fault Drill (`mock_api_server.py` + `curl` + `demo.py`)

In **Terminal 1**, start the loopback fault server (`127.0.0.1:8765`):

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/en/api-and-systems-engineering/examples"
source .venv/bin/activate
python3 mock_api_server.py
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\en\api-and-systems-engineering\examples"
.\.venv\Scripts\Activate.ps1
python mock_api_server.py
```

In **Terminal 2**, inspect raw fault responses with `curl` first, then run `demo.py` to observe automated recovery and idempotent replay:

**Bash (macOS / Linux):**

```bash
# Inspect 503 + Retry-After: 120 raw headers
curl -i --noproxy '127.0.0.1' http://127.0.0.1:8765/retry-later

# Inspect 200 OK with mismatched Content-Type: text/plain
curl -i --noproxy '127.0.0.1' http://127.0.0.1:8765/text-json

# Inspect 302 redirect header without auto-following
curl -i --noproxy '127.0.0.1' http://127.0.0.1:8765/redirect

# Run the end-to-end resilient client demo
cd "content/example-resources/en/api-and-systems-engineering/examples"
source .venv/bin/activate
python3 demo.py
```

**PowerShell (Windows):**

```powershell
# Inspect 503 + Retry-After: 120 raw headers
curl.exe -i --noproxy "127.0.0.1" http://127.0.0.1:8765/retry-later

# Inspect 200 OK with mismatched Content-Type: text/plain
curl.exe -i --noproxy "127.0.0.1" http://127.0.0.1:8765/text-json

# Inspect 302 redirect header without auto-following
curl.exe -i --noproxy "127.0.0.1" http://127.0.0.1:8765/redirect

# Run the end-to-end resilient client demo
Set-Location "content\example-resources\en\api-and-systems-engineering\examples"
.\.venv\Scripts\Activate.ps1
python demo.py
```

Stop Terminal 1 cleanly with `Ctrl+C` once finished.

### Step 3: Hands-On Extension Challenges

In a scratch copy, implement and test three extensions:

1. **Total Deadline Enforcement**: Inject `clock: Callable[[], float] = time.monotonic` and `total_deadline: float = 10.0` into `ReliableApiClient`, and assert in a unit test that the client aborts retries immediately whenever the next backoff sleep would exceed the remaining deadline.
2. **Wire in Lesson 3's `CircuitBreaker`**: Open the breaker after 3 consecutive upstream `503` failures so call #4 raises `CircuitOpenError` with zero network traffic (assert server attempt counter stays unchanged), while confirming `400`/`404` responses never trip the breaker.
3. **Truncated SSE Fault Endpoint**: Add `/stream-truncated` to a copy of `mock_api_server.py` that sends `200 OK`, `Content-Type: text/event-stream`, and two `event: delta` frames before closing the socket without a terminal `done` frame; pair it with Lesson 1's `iter_sse_events` to verify incomplete-stream detection.

## Engineering Tradeoffs and Common Pitfalls

| Fault Scenario | How `reliable_client.py` Handles It | What Breaks Without It |
| --- | --- | --- |
| `/bad-json` (truncated body) & `/text-json` (wrong `Content-Type`) | Raises `ApiResponseError` immediately without retrying | Retries corrupt responses or crashes trying to parse an HTML error page as JSON |
| `/looping-items` & `/endless-items` | Catches repeated cursors via `seen_cursors` + hard `max_pages` cap | Infinite pagination loop exhausting memory and upstream QPS |
| `/retry-later` (`Retry-After: 120`) | Exceeds `max_retry_after`, fails fast with `ApiHttpError(..., retry_after=120)` | Synchronous worker thread sleeps 2 minutes, starving the worker pool |
| `/jobs` with shared `Idempotency-Key` | Same payload replays original `job["id"]`; mismatched payload rejected as conflict | Duplicate background indexing jobs or double charges |

## Self-Check

1. **In `test_reliable_client_integration.py`, why bind `mock_api_server.py` to `("127.0.0.1", 0)` instead of hardcoding port `8765`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Binding port `0` asks the OS kernel to assign an unused ephemeral port dynamically (retrieved via `server.server_port`). That eliminates flaky `Address already in use` collisions during parallel CI runs or local dev sessions, while binding strictly to `127.0.0.1` prevents exposing test endpoints on LAN interfaces or triggering Windows Firewall popups.

</details>

2. **Suppose you run `demo.py` twice without restarting `mock_api_server.py` and keep `idempotency_key="learning-operation-001"`, but change `document_id` from `"doc-42"` to `"doc-99"`. What HTTP status code must a compliant idempotent server return, and why?**

<details>
<summary>Show Reference Answer & Explanation</summary>

It must return **`409 Conflict` (or `422 Unprocessable Content`)**—never silently replay the old `"doc-42"` receipt and never overwrite it with `"doc-99"`. An `Idempotency-Key` binds one specific operation intent and payload fingerprint; reusing it with a mutated payload signals a client bug that would silently drop `"doc-99"` if masked behind a `200` replay.

</details>

3. **Why does `ReliableApiClient` keep `_request_json(..., retry_authorized=...)` private rather than exposing a public `client.request("POST", path, auto_retry=True)` method?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Retry safety is a property of the *server's* actual idempotency contract, not a client-side wish. Exposing a generic auto-retrying `POST` method invites callers to enable retries on endpoints that never implemented server-side deduplication (or to assume sending an `Idempotency-Key` header magically makes any server idempotent). Encapsulating retry authorization inside endpoint-specific methods prevents unsafe retries by construction.

</details>

## References

- Course offline codebase: [[api-and-systems-engineering/examples/reliable_client.py|reliable_client.py]], [[api-and-systems-engineering/examples/mock_api_server.py|mock_api_server.py]], [[api-and-systems-engineering/examples/demo.py|demo.py]].
- [Python `http.server.ThreadingHTTPServer` Documentation](https://docs.python.org/3/library/http.server.html) — Standard-library loopback server foundation.
- [Requests Library — Timeouts & Session Objects](https://requests.readthedocs.io/en/latest/user/advanced/) — Split `(connect, read)` timeouts and `trust_env` behavior.
- Next courses: [[llm-api-integration/00-index|LLM API Integration]], [[mcp/00-index|Model Context Protocol (MCP 2026)]], and [[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]].
