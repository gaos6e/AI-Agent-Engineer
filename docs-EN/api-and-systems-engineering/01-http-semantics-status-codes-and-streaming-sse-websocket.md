---
title: "HTTP Semantics, Status Codes, and Streaming (SSE & WebSocket)"
tags:
  - AI-Agent-Engineer
  - http
  - sse
  - websocket
  - streaming
  - rfc-9110
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: API与系统工程/01-HTTP语义、状态码与流式传输-SSE与WebSocket.md
translation_source_hash: 485393edfec7d1e4225287b5cd9cf8422ce535b9cc4a70beac797ba85078b18f
translation_route: zh-CN/API与系统工程/01-HTTP语义、状态码与流式传输-SSE与WebSocket
translation_default_route: zh-CN/API与系统工程/01-HTTP语义、状态码与流式传输-SSE与WebSocket
---

# HTTP Semantics, Status Codes, and Streaming (SSE & WebSocket)

> [!abstract] Core Mental Model
> - **HTTP methods encode reliability contracts, not URL aesthetics**: `GET`/`HEAD` are safe and idempotent, `PUT`/`DELETE` are idempotent, and `POST` is neither by default—directly determining whether your client may retry after a timeout or `503`.
> - **Verify status code and `Content-Type` before parsing any body**: Misconfigured proxies routinely return `200 OK` with an HTML login page or `text/plain` error string; calling `response.json()` blindly turns upstream failures into cryptic parser crashes.
> - **SSE owns unidirectional token/event streams; WebSockets own full-duplex real-time interaction**: LLM token streaming and MCP Streamable HTTP favor SSE (firewall-friendly, HTTP/2 multiplexed, native `Last-Event-ID` resume), whereas interruptible voice agents need WebSockets (or WebRTC).

## Problem & Intuition: Why Knowing `requests.post` Is Not Enough

HTTP is the nervous system linking your agent runtime to LLMs, tool servers, vector stores, and browsers. Four classic HTTP blind spots cause painful production outages:

1. **Implicit redirects leaking headers or mutating `POST` to `GET`**: A client sends `POST /jobs` with an `Authorization: Bearer ...` header; an upstream returns `302 Found`. Permissive HTTP libraries may downgrade `POST` to `GET` or forward credentials across redirect hops. Production API clients—just like [[api-and-systems-engineering/examples/reliable_client.py|reliable_client.py]]—disable implicit redirects by default (or strictly validate every hop).
2. **Retrying `4xx` and `5xx` alike**: Retrying `400 Bad Request` (bad schema) or `401 Unauthorized` (expired token) five times amplifies load, wastes latency, and accelerates rate-limit bans without any chance of success.
3. **Parsing SSE streams assuming one TCP chunk equals one event**: TCP is an unframed byte stream. A single `data: {"delta": "..."}\n\n` event frequently arrives split across two packets—sometimes slicing right through the middle of a multi-byte UTF-8 character! Calling `chunk.decode("utf-8")` and `json.loads()` per chunk guarantees intermittent production crashes.
4. **Unbounded cursor pagination loops**: Writing `while next_cursor:` when syncing knowledge-base documents hangs forever the day a buggy server repeats `next_cursor: "loop"` (the exact failure simulated by `/looping-items` and `/endless-items` in [[api-and-systems-engineering/examples/mock_api_server.py|mock_api_server.py]]).

## Architecture & Mechanism: HTTP Semantics and Streaming Protocols

### 1. RFC 9110 Method Contracts and Response Decision Flow

RFC 9110 defines two crucial properties:
- **Safe**: Calling the method does not mutate server state (`GET`, `HEAD`, `OPTIONS`).
- **Idempotent**: Executing the request once or $N$ times leaves server state identical (`GET`, `PUT`, `DELETE`; note `POST` and `PATCH` are **not** idempotent unless the server explicitly honors an `Idempotency-Key` contract).

```mermaid
flowchart TB
    Resp["HTTP Response Received"] --> Code{"Status Code Class"}
    Code -->|"200 / 201"| CT["Check Content-Type (application/json or text/event-stream)"]
    CT -->|"Match"| Parse["Strict Body Parse / Incremental Stream Decode"]
    CT -->|"Mismatch (e.g., HTML Page)"| ErrResp["ApiResponseError (Never Blindly json.loads)"]
    Code -->|"204 No Content"| Empty["Valid Empty Response (Do Not Parse Body)"]
    Code -->|"3xx Redirect"| Redir["Reject Explicitly or Validate Same-Origin Hop"]
    Code -->|"400 / 401 / 403 / 404 / 422"| FailFast["Client/Auth Error: Fail Fast, Never Auto-Retry"]
    Code -->|"408 / 429 / 500 / 502 / 503 / 504"| CheckIdemp{"Safe Method or Server-Contracted Idempotency?"}
    CheckIdemp -->|"Yes"| Retry["Respect Retry-After + Jittered Backoff Within Deadline"]
    CheckIdemp -->|"No (Plain POST)"| NoRetry["Do Not Blindly Retry: Surface Uncertain State / Reconcile"]
```

Watch out for two subtle real-world cases:
- **`429 Too Many Requests` with long `Retry-After`**: Always honor `Retry-After`, but cap it against your request's remaining deadline. If a server says `Retry-After: 120` while your interactive user budget is 15 seconds, fail fast immediately and let an outer async queue reschedule—never pin a synchronous worker sleeping for two minutes.
- **In-stream errors hidden behind `HTTP 200 OK`**: Once an SSE endpoint flushes `HTTP/1.1 200 OK` and `Content-Type: text/event-stream`, it *cannot* retroactively change the status code to `500` if a GPU worker dies at token 500. Instead, the server emits an `event: error` frame or closes the socket early. Always verify an explicit terminal completion marker (`finish_reason` / completion event) before treating streamed text as complete!

### 2. Request-Response vs. SSE vs. WebSockets

```mermaid
sequenceDiagram
    participant C as Agent Client
    participant S as LLM / Tool Server

    Note over C,S: Mode A: SSE (Unidirectional Stream over Standard HTTP)
    C->>S: POST /v1/responses (Accept: text/event-stream)
    S-->>C: HTTP 200 (Content-Type: text/event-stream)
    S-->>C: id: 1 / event: delta / data: {"text":"Hel"}
    S-->>C: id: 2 / event: delta / data: {"text":"lo"}
    S-->>C: event: done / data: {"finish_reason":"stop"}

    Note over C,S: Mode B: WebSocket (Low-Latency Full-Duplex Frames)
    C->>S: HTTP 101 Switching Protocols (Upgrade: websocket)
    C->>S: Continuous Uplink Audio Frames (PCM/Opus)
    S-->>C: Concurrent Downlink Audio Frames + Tool Events
    C->>S: User Barge-In Interruption (cancel_response)
    S-->>C: Flush Audio Buffer & Switch to Listening Immediately
```

## Engineering Practice: A Fragmentation-Safe SSE Incremental Parser

Look first at the fragile SSE loop that breaks in production (Before):

```python
# Before: Three hidden bugs — assumes 1 chunk == 1 event, splits UTF-8 mid-char, drops multi-line data
def parse_sse_naive(byte_chunks):
    for chunk in byte_chunks:
        text = chunk.decode("utf-8")  # UnicodeDecodeError when a multi-byte char crosses TCP chunks!
        if text.startswith("data: "):
            yield text[6:].strip()    # Drops multiple events per chunk, split events, and `event:` types!
```

Now compare that with an incremental parser adhering to the **WHATWG Server-Sent Events specification** (After), using `codecs.getincrementaldecoder("utf-8")` to survive arbitrary byte splits, buffering line by line, dispatching only on blank lines, and enforcing a per-event size cap:

```python
from __future__ import annotations

import codecs
from collections.abc import Iterable, Iterator
from dataclasses import dataclass


@dataclass(frozen=True)
class SseEvent:
    event: str
    data: str
    event_id: str | None = None


def iter_sse_events(
    byte_chunks: Iterable[bytes],
    *,
    max_event_chars: int = 256_000,
) -> Iterator[SseEvent]:
    """WHATWG-compliant incremental SSE parser safe against arbitrary TCP and UTF-8 splits."""
    decoder = codecs.getincrementaldecoder("utf-8")(errors="strict")
    line_buf = ""
    event_type = "message"
    event_id: str | None = None
    data_lines: list[str] = []
    buffered_chars = 0

    def dispatch() -> SseEvent | None:
        nonlocal event_type, event_id, data_lines, buffered_chars
        if not data_lines:
            event_type = "message"
            return None
        ev = SseEvent(event=event_type, data="\n".join(data_lines), event_id=event_id)
        event_type = "message"
        data_lines = []
        buffered_chars = 0
        return ev

    def process_line(raw_line: str) -> SseEvent | None:
        nonlocal event_type, event_id, buffered_chars
        line = raw_line[:-1] if raw_line.endswith("\r") else raw_line
        if line == "":
            return dispatch()
        if line.startswith(":"):
            return None  # SSE comment line, commonly used for `: keepalive` heartbeats
        field, sep, value = line.partition(":")
        if sep and value.startswith(" "):
            value = value[1:]  # Spec: strip at most one leading space after ':'
        if field == "event":
            event_type = value or "message"
        elif field == "data":
            buffered_chars += len(value)
            if buffered_chars > max_event_chars:
                raise ValueError("SSE event exceeds max_event_chars limit")
            data_lines.append(value)
        elif field == "id" and "\x00" not in value:
            event_id = value
        return None

    for chunk in byte_chunks:
        line_buf += decoder.decode(chunk, final=False)
        while "\n" in line_buf:
            line, line_buf = line_buf.split("\n", 1)
            event = process_line(line)
            if event is not None:
                yield event

    line_buf += decoder.decode(b"", final=True)
    if line_buf:
        event = process_line(line_buf)
        if event is not None:
            yield event
    # Per spec, an incomplete trailing event without a blank-line terminator is NOT dispatched


if __name__ == "__main__":
    # Deliberately split a 4-byte UTF-8 emoji across two TCP chunks alongside comments & multi-line data
    payload_1 = b": keepalive\n\nevent: delta\nid: 42\ndata: hi \xf0\x9f"
    payload_2 = b"\x9a\x80\ndata: second line\n\n"
    for ev in iter_sse_events([payload_1, payload_2]):
        print(ev)
```

### Inspecting Live HTTP Headers and SSE Streams with `curl`

**Bash (macOS / Linux):**

```bash
# Inspect status line & headers with explicit connect/total timeouts and no implicit redirects
curl -i --connect-timeout 3 --max-time 15 http://127.0.0.1:8765/items

# Disable client buffering (-N) when inspecting SSE streams
curl -N -H "Accept: text/event-stream" --max-time 30 http://127.0.0.1:8765/events
```

**PowerShell (Windows):**

```powershell
# Use curl.exe on Windows so PowerShell does not alias curl to Invoke-WebRequest
curl.exe -i --connect-timeout 3 --max-time 15 http://127.0.0.1:8765/items

# Stream SSE frames unbuffered
curl.exe -N -H "Accept: text/event-stream" --max-time 30 http://127.0.0.1:8765/events
```

## Engineering Tradeoffs and Common Pitfalls

| Transport | Direction | Proxy / Firewall Friendliness | Reconnect & Resume | Best Agent Use Case |
| --- | --- | --- | --- | --- |
| Request/Response JSON | Synchronous 1:1 | Excellent | Safe retry per method/idempotency | Short tool calls, config lookups, non-streamed extraction |
| Server-Sent Events (SSE) | Server → Client stream | Excellent (plain HTTP, multiplexes over HTTP/2) | Built-in `id:` + `Last-Event-ID` | LLM token/reasoning streaming, MCP Streamable HTTP, progress events |
| WebSocket (RFC 6455) | Full-duplex binary/text | Moderate (some enterprise proxies drop long connections; needs Ping/Pong) | Custom app-level sequencing & resume | Real-time voice barge-in, live video streams, low-latency interactive terminals |

**Two common production pitfalls:**

1. **Reverse proxies silently buffering your entire SSE stream**: Streaming works smoothly on localhost, then stalls for 18 seconds in production behind Nginx before dumping the whole reply at once. The culprit is almost always `proxy_buffering on`. Emit `Cache-Control: no-cache` and `X-Accel-Buffering: no`, raise idle read timeouts on streaming routes, and send `: keepalive\n\n` every 15–30 seconds so load balancers do not silently reap idle TCP sockets.
2. **Treating `HTTP 200 OK` as proof of a complete stream**: Always check for the protocol's explicit terminal completion event (`finish_reason == "stop"` or final done frame). If the socket hits EOF early, classify the result as `incomplete_stream` rather than persisting a half-finished reply into memory or evaluation logs.

## Self-Check

1. **Why should programmatic API clients disable automatic redirects (`allow_redirects=False`) by default, as `reliable_client.py` does?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Implicit redirect following creates three hazards: (1) **Method mutation**: many clients rewrite `POST` to `GET` on `301`/`302` and drop the request body; (2) **Credential leakage**: cross-origin redirects can leak `Authorization` headers or cookies to untrusted hosts; and (3) **SSRF bypass**: an endpoint passes initial allowlist checks, then responds with `302 Location: http://169.254.169.254/...` to pivot into cloud metadata services. Explicitly failing or validating every redirect hop closes all three holes.

</details>

2. **An LLM SSE stream returns `HTTP 200 OK` and 120 tokens, then the inference GPU crashes and closes the TCP socket mid-frame. Why does `iter_sse_events` refuse to dispatch a trailing event without a blank line, and what check must the caller still add?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Under the WHATWG SSE specification, an empty line (`\n\n`) terminates an event frame. Dispatching a partial trailing buffer without that delimiter hands truncated JSON or corrupted payloads to downstream code. In addition, the caller must track an explicit stream-completion signal (such as `finish_reason` or a terminal `done` frame): if EOF arrives before that signal, treat the stream as incomplete/failed even though the HTTP status was `200`.

</details>

3. **Both text chat and live voice agents feel "real-time." Why does text streaming favor SSE while interruptible voice agents require WebSockets (or WebRTC)?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Text generation is unidirectional once submitted: one client request triggers a continuous server-to-client token stream. SSE runs over standard HTTP, multiplexes cleanly over HTTP/2, traverses corporate proxies effortlessly, and supports `Last-Event-ID` resume; cancellation is just closing the HTTP stream. Interruptible voice agents must stream binary audio frames every ~20 ms *simultaneously in both directions* and immediately flush server audio buffers on user barge-in, requiring full-duplex WebSockets or WebRTC.

</details>

## References

- [RFC 9110: HTTP Semantics](https://datatracker.ietf.org/doc/html/rfc9110) — Authoritative semantics for safe/idempotent methods, status codes, and redirects.
- [WHATWG HTML Living Standard — Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html) — Exact SSE framing, colon-space stripping, comment heartbeats, and `Last-Event-ID`.
- [RFC 6455: The WebSocket Protocol](https://datatracker.ietf.org/doc/html/rfc6455) — Full-duplex handshake, framing, and Ping/Pong control frames.
- [RFC 9457: Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457) — Standardized structured API error payloads (`application/problem+json`).
