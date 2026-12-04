---
title: "MCP Lifecycle, Capability Negotiation, and Transports"
aliases:
  - MCP lifecycle transports
  - MCP JSON-RPC
tags:
  - MCP
  - JSON-RPC
  - Streamable-HTTP
difficulty: intermediate
estimated_minutes: 50
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: MCP/学习路线/03-生命周期能力协商与传输.md
translation_source_hash: a41dcc80642914a16f324dd7ca930452c419e284d1d71778073b03c1441a4410
translation_route: zh-CN/MCP/学习路线/03-生命周期能力协商与传输
translation_default_route: zh-CN/MCP/学习路线/03-生命周期能力协商与传输
---

# MCP Lifecycle, Capability Negotiation, and Transports

> [!abstract] Core Mental Model
> - **`2026-07-28` Stateless Core is the cloud-native default**: removes mandatory `initialize` handshakes and `Mcp-Session-Id`, relying on self-describing `_meta` metadata, optional `server/discover`, and `Mcp-Method`/`Mcp-Name` HTTP headers for zero-body-parsing gateway routing and round-robin load balancing.
> - **`2025-11-25` Stateful Lifecycle remains the legacy compatibility baseline**: existing servers still require the 3-step handshake, `Mcp-Session-Id`, and `MCP-Protocol-Version`; keep both tracks cleanly separated so contracts never bleed across versions.
> - **Transport disconnect does not equal business cancellation**: dropping a `stdio` pipe or closing an SSE stream only ends byte delivery—true cancellation requires an explicit cancellation signal or `tasks/cancel`, and safe write retries require business idempotency keys.

## Problem and Intuition: Why Stateful MCP Kept Dropping Sessions in Kubernetes

In late 2025, dozens of teams deployed their first remote MCP server into Kubernetes—three replicas behind a standard AWS ALB or Nginx Ingress. Everything worked flawlessly on `localhost`, then immediately failed in staging with `404 Session not found` or `-32000 Server not initialized`.

The culprit was simple: `2025-11-25` Streamable HTTP bound negotiated protocol versions and capabilities to an in-memory `Mcp-Session-Id` created during `initialize`. Request #1 landed on Pod A; Request #2 (`tools/call`) was round-robined to Pod B, which had never seen that session ID and rejected it outright. Teams ended up maintaining sticky-session workarounds, shared Redis session stores, and brittle Lua gateway scripts just to parse JSON-RPC bodies for per-tool rate limits.

**MCP `2026-07-28` eliminates that entire operational tax** by rebuilding the core around stateless, self-contained requests.

## JSON-RPC 2.0 Message Envelope (Shared Across Both Versions)

Every MCP data-layer message uses JSON-RPC 2.0:

| Message Type | Required Fields | Expects Reply? | Key Engineering Invariants |
| --- | --- | --- | --- |
| **Request** | `jsonrpc: "2.0"`, `id`, `method`, optional `params` | Yes | A sender must not reuse an `id` while in flight; `id` must be a string or integer (explicitly reject booleans—remember `isinstance(True, int)` is `True` in Python!) |
| **Response** | `jsonrpc: "2.0"`, `id`, either `result` or `error` | No | `id` matches the originating request; `result` and `error` are mutually exclusive |
| **Notification** | `jsonrpc: "2.0"`, `method`, optional `params` | No | **Must never carry an `id`**; adding an `id` turns it into a Request expecting a reply |

In bidirectional transports (`stdio` or full-duplex SSE), both Client and Server can send requests concurrently. Always correlate in-flight requests by **`(direction, type(id), id)`**—Client `id: 5` and Server `id: 5` are distinct spaces, and integer `5` is not string `"5"`.

## Track 1: `2026-07-28` Stateless Core and Header-Based Routing (Recommended)

In `2026-07-28`, remote calls follow a clean **Optional Discovery + Self-Describing Request + L7 Header Routing** flow:

```mermaid
sequenceDiagram
    participant C as MCP Client
    participant GW as L7 API Gateway (Envoy / Kong)
    participant S1 as Stateless Server Pod #1
    participant S2 as Stateless Server Pod #2

    opt Optional Discovery (Cold Start or Cache Expiry)
        C->>GW: POST /mcp [Mcp-Method: server/discover]
        GW->>S1: Forward to any healthy replica
        S1-->>C: 200 OK (supported versions, capabilities, extensions)
    end

    C->>GW: POST /mcp [Mcp-Method: tools/list]
    GW->>S2: Round-robin to Pod #2
    S2-->>C: 200 OK (tools + ttlMs: 300000)

    Note over C: Reuse cached tool catalog for 300s (ttlMs)

    C->>GW: POST /mcp [Mcp-Method: tools/call, Mcp-Name: query_order]
    GW->>GW: Enforce routing, quotas, and coarse RBAC via headers (no body parse)
    GW->>S1: Forward to Pod #1
    S1->>S1: Verify header == JSON body + OAuth + inspect _meta
    S1-->>C: 200 OK (application/json or text/event-stream)
```

### 1. Self-Describing Request Metadata (`_meta`)

Because mandatory handshakes and `Mcp-Session-Id` are gone, every request carries namespaced context under `params._meta`:

- `io.modelcontextprotocol/protocolVersion` (e.g., `"2026-07-28"`);
- `io.modelcontextprotocol/clientInfo` (client name and version);
- `io.modelcontextprotocol/clientCapabilities` (supported reverse primitives and extensions such as `io.modelcontextprotocol/ui` and `io.modelcontextprotocol/tasks`);
- `io.modelcontextprotocol/logLevel` (optional per-request diagnostic verbosity).

### 2. Optional `server/discover` and `ttlMs` Caching

Clients can invoke the stateless `server/discover` method once on startup or cache miss to inspect server versions, primitives, and extensions. Subsequent `tools/list`, `resources/list`, and `prompts/list` responses include `ttlMs` so clients and edge caches avoid hammering backend replicas on every prompt turn.

### 3. Header-Based Routing (`Mcp-Method` and `Mcp-Name`)

`2026-07-28` lifts routing metadata directly into HTTP headers:

- **`Mcp-Method`**: carries the JSON-RPC method name (`tools/call`, `resources/read`, `server/discover`, etc.);
- **`Mcp-Name`**: carries the target tool, prompt, or resource identifier (such as `query_order`).

Infrastructure teams gain immediate L7 visibility without deserializing JSON bodies:
- **Workload routing**: send `Mcp-Name: run_sql_analytics` to high-memory read replicas and `Mcp-Name: create_ticket` to low-latency transactional pods;
- **Per-tool rate limiting and circuit breaking**: cap expensive tools independently at the edge;
- **Zero-overhead telemetry**: emit `mcp_method` and `mcp_name` dimensions directly from Envoy/Nginx access logs.

> [!warning] Mandatory Defense: Reject Header/Body Desync on the Server
> Gateway policies built on `Mcp-Method`/`Mcp-Name` are a **defense-in-depth layer, never your sole guard**. An attacker can send `Mcp-Name: read_public_doc` in the HTTP header to slip past the gateway while placing `"name": "delete_production_db"` inside the JSON-RPC body. Every MCP server **must verify exact parity between HTTP routing headers and the parsed JSON-RPC body**, returning `400 Bad Request` on any mismatch.

## Track 2: `2025-11-25` Stateful Lifecycle (Compatibility Baseline & Lab Track)

When integrating with `2025-11-25` servers—or running Lessons 06 and 08—you must obey the classic three-step handshake state machine:

```mermaid
sequenceDiagram
    participant C as MCP Client
    participant S as 2025-11-25 Server
    C->>S: 1. initialize (protocolVersion, clientCapabilities, clientInfo)
    S-->>C: 2. InitializeResult (selected version, serverCapabilities) + Mcp-Session-Id
    C->>C: Validate negotiated version & required capabilities
    alt Incompatible
        C--xS: Close connection; never enter operation phase
    else Accepted
        C-)S: 3. notifications/initialized (Mcp-Session-Id & MCP-Protocol-Version)
        C->>S: tools/list / tools/call / resources/read
        S-->>C: application/json or text/event-stream
        opt Session Teardown
            C->>S: HTTP DELETE /mcp (explicitly terminate session)
        end
    end
```

Four hard invariants govern `2025-11-25`:
1. Before the handshake completes, clients should not send ordinary requests beyond `ping`;
2. Every post-handshake HTTP request must carry both `MCP-Protocol-Version` and `Mcp-Session-Id`;
3. `Mcp-Session-Id` is a session pointer, **never an authentication credential**—every HTTP call still requires `Authorization: Bearer`;
4. Upon `404` (expired or explicitly `DELETE`d session), clients must restart from `initialize` rather than retrying a dead session ID.

## Standard Transports Compared

### 1. `stdio` (Local IDE and CLI Workhorse)

- Client launches the server as a subprocess and exchanges newline-delimited UTF-8 JSON-RPC over `stdin`/`stdout` (no unescaped newlines inside messages).
- **Golden rule: keep `stdout` 100% pure JSON-RPC.** One stray `print("Server ready")` breaks framing on line 1. Send all diagnostics to `stderr`.
- **Cross-platform gotchas**: GUI IDEs frequently inherit a different `PATH` and working directory (`cwd`) than your interactive shell. Always configure absolute paths and pass only minimal environment variables.

### 2. Streamable HTTP (Remote & Cloud-Native Standard)

Replaces the legacy `2024-11-05` dual-endpoint HTTP+SSE transport with a single `/mcp` endpoint:

- Every client-to-server JSON-RPC message uses `HTTP POST` with `Accept: application/json, text/event-stream`;
- Responses return either a single `application/json` body or upgrade to `text/event-stream` for streaming progress/results;
- Stateful `2025-11-25` deployments also use `HTTP GET` for server-initiated SSE streams (`Last-Event-ID` resume) and `HTTP DELETE` for session teardown; stateless `2026-07-28` deployments prefer durable `io.modelcontextprotocol/tasks` over fragile long-lived SSE sockets.
- **Security floor**: validate `Origin` against DNS rebinding; bind local HTTP listeners strictly to `127.0.0.1` (never `0.0.0.0`); enforce HTTPS and OAuth resource binding remotely.

## Concrete Code: Dual-Version Middleware with Header/Body Parity Check

This Python 3.12+ server gateway/dispatcher handles both `2026-07-28` stateless calls and `2025-11-25` stateful compatibility while blocking header/body desync attacks:

```python
from dataclasses import dataclass
from typing import Any

SUPPORTED_VERSIONS = {"2026-07-28", "2025-11-25"}

@dataclass(frozen=True)
class DispatchContext:
    mode: str                 # "stateless_2026" | "stateful_2025"
    protocol_version: str
    method: str
    target_name: str | None

def validate_and_classify_request(
    headers: dict[str, str],
    body: dict[str, Any],
) -> DispatchContext:
    """Validate version track and enforce Mcp-Method / Mcp-Name body parity."""
    norm_headers = {k.lower(): v.strip() for k, v in headers.items()}
    method = body.get("method")
    if not isinstance(method, str) or not method:
        raise ValueError("JSON-RPC body missing valid 'method'")

    params = body.get("params") or {}
    meta = params.get("_meta") if isinstance(params, dict) else {}
    meta_ver = meta.get("io.modelcontextprotocol/protocolVersion") if isinstance(meta, dict) else None

    # Track A: 2026-07-28 stateless self-describing request
    if meta_ver == "2026-07-28" or "mcp-method" in norm_headers:
        hdr_method = norm_headers.get("mcp-method")
        if hdr_method and hdr_method != method:
            # Block header/body desync attempts aimed at bypassing gateway RBAC
            raise PermissionError(
                f"Header/Body desync detected: Mcp-Method={hdr_method!r} vs body.method={method!r}"
            )

        body_name = params.get("name") if isinstance(params, dict) else None
        hdr_name = norm_headers.get("mcp-name")
        if hdr_name is not None and hdr_name != body_name:
            raise PermissionError(
                f"Header/Body desync detected: Mcp-Name={hdr_name!r} vs body.params.name={body_name!r}"
            )
        return DispatchContext(
            mode="stateless_2026",
            protocol_version="2026-07-28",
            method=method,
            target_name=body_name if isinstance(body_name, str) else None,
        )

    # Track B: 2025-11-25 stateful compatibility path
    hdr_ver = norm_headers.get("mcp-protocol-version", "2025-11-25")
    if hdr_ver not in SUPPORTED_VERSIONS:
        raise ValueError(f"Unsupported protocol version header: {hdr_ver!r}")
    if method != "initialize" and not norm_headers.get("mcp-session-id"):
        raise PermissionError("Stateful 2025-11-25 requests after initialize require Mcp-Session-Id")

    return DispatchContext(
        mode="stateful_2025",
        protocol_version=hdr_ver,
        method=method,
        target_name=params.get("name") if isinstance(params, dict) else None,
    )
```

### Quick Stateless Discovery Probe (Bash & PowerShell)

Test a local `2026-07-28` MCP endpoint from your shell (inject credentials via environment variables):

**Bash (macOS / Linux)**

```bash
export MCP_TOKEN="YOUR_API_KEY"
curl -sS -X POST "http://127.0.0.1:8080/mcp" \
  -H "Authorization: Bearer ${MCP_TOKEN}" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Mcp-Method: server/discover" \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'
```

**PowerShell (Windows)**

```powershell
$env:MCP_TOKEN = "YOUR_API_KEY"
$headers = @{
    "Authorization" = "Bearer $env:MCP_TOKEN"
    "Content-Type"  = "application/json"
    "Accept"        = "application/json, text/event-stream"
    "Mcp-Method"    = "server/discover"
}
$body = '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8080/mcp" -Headers $headers -Body $body
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | `stdio` | Streamable HTTP (`2025-11-25` Stateful) | Streamable HTTP (`2026-07-28` Stateless) |
| --- | --- | --- | --- |
| Primary Deployment | Local IDE / CLI tooling | Legacy remote servers, single-node gateways | Cloud-native K8s fleets, serverless, multi-tenant SaaS |
| Load Balancing | N/A (1:1 subprocess) | Hard (sticky sessions or shared session store) | Trivial (standard round-robin LB) |
| L7 Gateway Visibility | None | Poor (requires body parsing) | Native (`Mcp-Method` / `Mcp-Name` headers) |
| Long-Running Recovery | Tied to process lifetime | SSE + `Last-Event-ID` (fragile across pods) | Durable `io.modelcontextprotocol/tasks` extension |

**Frequent Failure Traps**:
- **`stdio` JSON parse errors**: almost always caused by a logging library or debug `print()` writing to `stdout`; redirect all logs to `stderr`.
- **Blindly retrying write calls after timeout**: safe for read-only lookups, catastrophic for mutations without idempotency keys and post-timeout state reconciliation.
- **Confusing SSE disconnect with cancellation**: proxies drop idle streams all the time while backend workers keep running; send explicit cancellation or call `tasks/cancel`.

## Self-Check

1. Why must a JSON-RPC 2.0 Notification never include an `id` field?

<details>
<summary>Show Reference Answer & Explanation</summary>

In JSON-RPC 2.0, the presence or absence of `id` is the structural discriminator between a **Request** (which requires a correlated Response) and a **Notification** (fire-and-forget, must not receive a Response). Attaching an `id` tricks the receiver into sending a reply, corrupting the sender's correlation state machine.

</details>

2. If your API gateway already blocks high-risk tools using `Mcp-Method` and `Mcp-Name` headers, why must the backend MCP server still verify that those headers match the JSON-RPC body?

<details>
<summary>Show Reference Answer & Explanation</summary>

To prevent **Header/Body Desync** bypasses. An attacker can send benign headers (`Mcp-Method: tools/call`, `Mcp-Name: list_public_items`) to pass edge allowlists while putting `"name": "delete_customer_records"` inside the JSON body. Without strict server-side parity enforcement, the gateway policy is completely bypassed.

</details>

3. When both `stdio` and Streamable HTTP appear to hang without returning a result, what is the first transport-specific evidence you inspect in each?

<details>
<summary>Show Reference Answer & Explanation</summary>

- For **`stdio`**: inspect raw `stdout` bytes (checking for accidental `print()` logs, embedded newlines, or non-UTF-8 output) and read `stderr` diagnostics.
- For **Streamable HTTP**: inspect response `Content-Type` (`application/json` vs. `text/event-stream`), verify whether a reverse proxy is buffering SSE chunks until timeout, and inspect any JSON-RPC `error` or `isError: true` payloads.

</details>

4. During a migration from `2025-11-25` to `2026-07-28`, why is it dangerous to "just make the server silently ignore missing `Mcp-Session-Id` headers" for backward compatibility?

<details>
<summary>Show Reference Answer & Explanation</summary>

`2025-11-25` clients rely on handshake-negotiated session state (active resource subscriptions, negotiated capability subsets, legacy experimental Tasks shapes). Silently dropping session checks without routing onto an explicit versioned track causes subtle contract mismatches—for example, returning `2026-07-28` fields to legacy parsers or letting clients assume expired subscriptions are still alive. Always dispatch explicitly by protocol version track until legacy traffic is retired.

</details>

## Next Step

Proceed to [[mcp/learning-path/04-authorization-and-security-boundaries|Authorization and Security Boundaries]] to design defense-in-depth across OAuth resource boundaries, gateway policies, local `stdio` supply chains, and indirect prompt injection.

## Verified References

All sources below are primary MCP or protocol standards verified on `2026-12-04`.

- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [MCP 2025-11-25 Lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)
- [MCP 2025-11-25 Transports](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [Protocol Versioning](https://modelcontextprotocol.io/docs/learn/versioning)
- [JSON-RPC 2.0 Specification](https://www.jsonrpc.org/specification)
