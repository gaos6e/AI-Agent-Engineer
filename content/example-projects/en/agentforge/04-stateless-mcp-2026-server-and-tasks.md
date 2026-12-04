---
title: "04 Stateless MCP 2026 Server & Tasks"
tags:
  - AgentForge
  - mcp
  - stateless-protocol
  - http-routing
  - async-tasks
  - json-rpc
difficulty: intermediate
estimated_minutes: 35
lang: en
translation_key: examples/agentforge/04-无状态MCP-2026服务与Tasks扩展.md
translation_route: zh-CN/examples/agentforge/04-无状态MCP-2026服务与Tasks扩展
translation_default_route: zh-CN/examples/agentforge/04-无状态MCP-2026服务与Tasks扩展
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
translation_source_hash: 8f8f233d705913e34176d70d4a18c439f79a0aa16f3463a47ca52221e8f2722c
---

# 04 Stateless MCP 2026 Server & Tasks

> [!abstract] Core Mental Model
> - **Stateless HTTP + header-based routing is what lets MCP scale past a laptop**: Early stateful SSE servers pinned to in-memory session IDs fought Kubernetes autoscaling and serverless gateways at every step. Using `MCP-Protocol-Version`, `Mcp-Method`, and `Mcp-Name` headers plus cacheable `ttlMs` tool discovery lets any stateless replica serve any request.
> - **Cross-checking headers against the JSON-RPC body is non-negotiable**: When L7 proxies (Envoy / Nginx / API Gateway) enforce rate limits or RBAC on `Mcp-Method` and `Mcp-Name` headers, the server MUST verify those headers match the parsed JSON body—otherwise attackers smuggle `tools/call` inside a request wearing a `Mcp-Method: tools/list` header.
> - **Long-running tools belong behind `202 Accepted` + `tasks/get` polling**: The `io.modelcontextprotocol/tasks` extension splits task submission from result retrieval into short HTTP round trips so slow repo scans or report builds never trigger 60-second 504 gateway timeouts.

## Problem & Intuition: Why Early Stateful MCP Servers Struggled in the Cloud

First-generation MCP servers ran smoothly on a developer's laptop over `stdio` pipes or single-process SSE connections. Moving those servers behind a cloud load balancer for hundreds of concurrent agents exposed three painful mismatches:

1. **Sticky sessions broke horizontal autoscaling**: Clients had to complete an `initialize` handshake bound to one pod's RAM and route every subsequent `tools/call` back to that exact pod. Rolling deploys or pod evictions dropped active sessions mid-workflow.
2. **L7 gateways were blind to opaque JSON-RPC envelopes**: Traditional REST exposes intent in the URL (`POST /v1/deployments`), making rate limiting, telemetry, and RBAC trivial at the proxy layer. JSON-RPC multiplexes every operation onto `POST /mcp`, forcing proxies to buffer and parse potentially huge request bodies just to tell a read discovery call from a state-mutating tool invocation.
3. **Slow tools crashed into HTTP proxy timeouts**: A 90-second static analysis tool or bulk data export held a synchronous HTTP connection open until Nginx or Cloudflare killed it at 60 seconds with `504 Gateway Timeout`.

Milestone 4 implements `StatelessMCP2026Server` and `mcp_post` in [agentforge_core.py](examples/agentforge_core.py) over a real loopback HTTP server, demonstrating **MCP `2026-07-28` stateless header routing, `ttlMs` discovery caching, and `io.modelcontextprotocol/tasks` async polling**.

## Architecture & Mechanism

### 1. Stateless Horizontal Routing Topology

```mermaid
flowchart LR
    Client["AgentForge MCP Client (mcp_post)"] -->|"POST /mcp + Mcp-Method + Mcp-Name"| GW["L7 API Gateway (Rate Limit / Audit / Routing)"]
    GW -->|"No sticky sessions; round-robin"| Pod1["Stateless MCP Replica A"]
    GW -->|"No sticky sessions; round-robin"| Pod2["Stateless MCP Replica B"]
    Pod1 --> Check{"Verify Mcp-Method == body.method?"}
    Check -->|"Mismatch"| R400["HTTP 400 (JSON-RPC -32600 blocks header smuggling)"]
    Check -->|"Match"| Dispatch["Dispatch tools/list | tools/call | tasks/get"]
    Dispatch <--> TaskStore["Shared Task State Store (Memory / Redis)"]
```

### 2. Tool Discovery Caching & `202 Accepted` Async Task Sequence

This sequence matches the real loopback TCP flow verified by `test_stateless_mcp_2026_loopback_and_tasks`:

```mermaid
sequenceDiagram
    participant C as MCP Client (mcp_post)
    participant S as StatelessMCP2026Server (127.0.0.1:ephemeral)

    C->>S: POST /mcp [Mcp-Method: tools/list, MCP-Protocol-Version: 2026-07-28]
    S-->>C: HTTP 200 {protocolVersion: "2026-07-28", ttlMs: 60000, extensions: {"io.modelcontextprotocol/tasks": {supported: true}}, tools: [...]}
    Note over C: Client caches tool metadata for ttlMs=60000ms without re-handshaking every turn

    C->>S: POST /mcp [Mcp-Method: tools/call, Mcp-Name: ping] {params: {name: "ping", arguments: {msg: "hi"}, asyncTask: true}}
    S-->>C: HTTP 202 Accepted {taskId: "task_1", status: "submitted"}
    Note over C,S: HTTP connection closes immediately; proxy timeout window stays clear

    C->>S: POST /mcp [Mcp-Method: tasks/get] {params: {taskId: "task_1"}}
    S-->>C: HTTP 200 {taskId: "task_1", status: "completed", result: {echo: "hi"}}
```

## Code Walkthrough

### 1. Collision-Free Loopback Server Binding

Hardcoding port `8080` in integration tests breaks parallel CI runs with `Address already in use`. `StatelessMCP2026Server.start()` binds to `("127.0.0.1", 0)` so the OS kernel allocates a fresh ephemeral port, served inside a daemon `ThreadingHTTPServer`:

```python
self._httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
port = int(self._httpd.server_address[1])
self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
self._thread.start()
return port
```

Binding strictly to `127.0.0.1` (never `0.0.0.0`) also prevents local dev/test servers from exposing unauthenticated tool handlers onto a shared LAN.

### 2. Header/Body Consistency Defense (Before / After)

```python
# Before (vulnerable): trusts that L7 gateway inspected Mcp-Method, only executes JSON body
req = json.loads(raw)
method = req.get("method", "")
# Attacker sends Header `Mcp-Method: tools/list` past read-only policy, hides `tools/call` in body!

# After (AgentForge): enforce strict HTTP header vs. JSON-RPC body agreement
req = json.loads(raw)
req_id = req.get("id")
method = req.get("method", "")
header_method = self.headers.get("Mcp-Method", "")
if header_method and header_method != method:
    self._send_json(
        400,
        {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32600, "message": "Mcp-Method header mismatch"},
        },
    )
    return
```

In production hardening, apply the exact same cross-check to `Mcp-Name == params.get("name")` on `tools/call`, and require `Mcp-Method` unconditionally behind external gateways so missing headers cannot bypass routing policies.

### 3. Cacheable `tools/list` Discovery & `202` Async Tasks Branch

Inside `do_POST` in [agentforge_core.py](examples/agentforge_core.py):

```python
if method == "tools/list":
    self._send_json(200, {
        "jsonrpc": "2.0",
        "id": req_id,
        "result": {
            "protocolVersion": parent.PROTOCOL_VERSION,
            "ttlMs": 60000,
            "extensions": {"io.modelcontextprotocol/tasks": {"supported": True}},
            "tools": [{"name": k} for k in sorted(parent.tools)],
        },
    })
elif method == "tools/call":
    params = req.get("params") or {}
    name = params.get("name", "")
    if name not in parent.tools:
        self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Unknown tool: {name}"}})
        return
    if params.get("asyncTask"):
        tid = f"task_{len(parent.tasks) + 1}"
        parent.tasks[tid] = {"taskId": tid, "status": "completed", "result": parent.tools[name](params.get("arguments") or {})}
        self._send_json(202, {"jsonrpc": "2.0", "id": req_id, "result": {"taskId": tid, "status": "submitted"}})
        return
    out = parent.tools[name](params.get("arguments") or {})
    self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": {"content": out, "isError": False}})
elif method == "tasks/get":
    tid = (req.get("params") or {}).get("taskId", "")
    task = parent.tasks.get(tid)
    if not task:
        self._send_json(404, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32004, "message": "Task not found"}})
        return
    self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": task})
```

On the client side, `mcp_post()` populates `MCP-Protocol-Version`, `Mcp-Method`, and optional `Mcp-Name`, and catches `urllib.error.HTTPError` so callers receive both the HTTP status code and the parsed JSON-RPC error payload cleanly.

## Hands-On Verification: Loopback MCP Server, Header Smuggling Defense & Tasks

### 1. Run the MCP 2026 Loopback & Tasks Unit Test

**Bash (macOS / Linux)**

```bash
cd content/example-projects/en/agentforge/examples
python3 -m unittest test_agentforge.AgentForgeTests.test_stateless_mcp_2026_loopback_and_tasks -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/en/agentforge/examples
python -m unittest test_agentforge.AgentForgeTests.test_stateless_mcp_2026_loopback_and_tasks -v
```

### 2. Trigger `Mcp-Method` Mismatch (HTTP 400) and Missing Task (HTTP 404) Live

Run this script to observe `tools/list` (`ttlMs: 60000`), an intentional header/body mismatch rejected with HTTP `400`, and an unknown `taskId` returning HTTP `404`:

**Bash (macOS / Linux)**

```bash
python3 -c '
import json, urllib.request, urllib.error, agentforge_core as af
srv = af.StatelessMCP2026Server({"ping": lambda a: {"echo": a.get("msg", "ok")}})
port = srv.start()
try:
    print("tools/list:", af.mcp_post(port, "tools/list"))
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/mcp",
        data=json.dumps({"jsonrpc": "2.0", "id": "bad", "method": "tools/call", "params": {"name": "ping"}}).encode(),
        headers={"Content-Type": "application/json", "Mcp-Method": "tools/list"},
        method="POST",
    )
    try:
        urllib.request.urlopen(req)
    except urllib.error.HTTPError as e:
        print("Header mismatch status:", e.code, json.loads(e.read().decode()))
    print("Missing task:", af.mcp_post(port, "tasks/get", {"taskId": "task_999"}))
finally:
    srv.stop()
'
```

**PowerShell (Windows)**

```powershell
@'
import json, urllib.request, urllib.error, agentforge_core as af
srv = af.StatelessMCP2026Server({"ping": lambda a: {"echo": a.get("msg", "ok")}})
port = srv.start()
try:
    print("tools/list:", af.mcp_post(port, "tools/list"))
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/mcp",
        data=json.dumps({"jsonrpc": "2.0", "id": "bad", "method": "tools/call", "params": {"name": "ping"}}).encode(),
        headers={"Content-Type": "application/json", "Mcp-Method": "tools/list"},
        method="POST",
    )
    try:
        urllib.request.urlopen(req)
    except urllib.error.HTTPError as e:
        print("Header mismatch status:", e.code, json.loads(e.read().decode()))
    print("Missing task:", af.mcp_post(port, "tasks/get", {"taskId": "task_999"}))
finally:
    srv.stop()
'@ | python -
```

## Engineering Tradeoffs & Common Pitfalls

| Dimension | AgentForge Baseline | Cloud-Native Production Upgrade | Common Pitfall |
|---|---|---|---|
| Async task execution | Computes tool result synchronously before returning `202` (fast deterministic CI) | Enqueue onto worker pool (Celery / Temporal / Redis Streams); transition `submitted -> working -> completed/failed` with progress updates | Running a real 60-second job inline before sending `202` defeats the entire purpose of async timeout decoupling |
| Task store & IDs | In-memory `self.tasks` dict with sequential IDs (`task_1`) | Shared Redis / PostgreSQL + unguessable UUIDv4/ULID + tenant ownership verification | Sequential integer IDs without caller-tenant checks create classic IDOR (Broken Object Level Authorization) data leaks |
| Header routing | Validates `Mcp-Method == body.method`, sends `Mcp-Name` | Also enforce `Mcp-Name == params.name` and strict `MCP-Protocol-Version` allowlist | Skipping server-side header/body cross-checks lets attackers smuggle privileged calls past L7 proxy rules |
| Discovery caching | Returns `ttlMs: 60000` | Combine with `ETag` / `If-None-Match` and active invalidation on schema change | Setting overly long TTLs (e.g., 24h) causes agents to keep calling retired tools long after removal |
| Auth & transport | Unauthenticated `127.0.0.1` loopback | OAuth 2.1 Resource Server + short-lived Bearer tokens + least-privilege scopes (`tools:read` vs `tools:write`) + TLS | Never switch a dev server from `127.0.0.1` to `0.0.0.0` without full OAuth 2.1 validation and TLS |

## Self-Check Questions

1. **Why does stateless MCP 2026 duplicate `method` and tool name into HTTP headers (`Mcp-Method` and `Mcp-Name`) instead of asking load balancers and API gateways to parse the JSON-RPC body?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- L7 proxies, WAFs, and service meshes (Envoy, Nginx, cloud API gateways) operate at wire speed on HTTP headers for routing, per-tool rate limiting, metrics tagging, and coarse-grained RBAC—without buffering and parsing potentially multi-megabyte JSON bodies.
- That performance win comes with a strict security invariant: **the MCP server must verify that the headers match the parsed JSON-RPC body**, closing header/body smuggling bypasses.

</details>

2. **Look at `tid = f"task_{len(parent.tasks) + 1}"` in `StatelessMCP2026Server`. What two serious production bugs happen if you deploy that exact line behind a multi-tenant load balancer?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Concurrency race & replica invisibility**: Under `ThreadingHTTPServer`, two simultaneous calls can read the same `len(parent.tasks)` without a lock and overwrite each other's tasks; across multiple stateless replicas, in-memory dicts are isolated so polling `tasks/get` on Replica B returns `404` for a task created on Replica A.
- **IDOR enumeration leak**: Sequential IDs (`task_1`, `task_2`) are trivially guessable, and `tasks/get` does not verify caller tenant ownership. Production servers generate high-entropy IDs (UUIDv4/ULID), persist tasks in shared storage, and enforce tenant/subject ownership checks on every `tasks/get`.

</details>

3. **When should an MCP tool respond synchronously with HTTP `200`, and when should it use `io.modelcontextprotocol/tasks` with `202 Accepted`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Synchronous HTTP `200`**: Fast, predictable operations completing in milliseconds to a few seconds (knowledge lookup, file read, status query), avoiding extra polling round trips.
- **Async HTTP `202` + `tasks/get`**: Variable or long-running jobs (test suites, container builds, deep code scans, human-approval workflows) where holding an open HTTP connection risks proxy 504 timeouts and thread starvation.

</details>

4. **How should an MCP client use `"ttlMs": 60000` from `tools/list`, and how should it recover if the server retires a buggy tool 20 seconds into that cache window?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- The client caches the discovered tool schemas locally for 60 seconds, skipping redundant `tools/list` round trips across turns and stateless server replicas.
- If a cached tool is removed early, calling it returns JSON-RPC error `-32601 (Unknown tool)`. The client should treat `-32601` as a cache-invalidation trigger: drop the cached tool list, immediately refresh `tools/list`, and update the runtime's available tools.

</details>

## Navigation & Related Courses

- Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/03-acl-hybrid-rag-and-tiered-memory|03 ACL Hybrid RAG & Tiered Memory]] · Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/05-coding-harness-sandbox-and-verifier-loop|05 Coding Harness Sandbox & Verifier Loop]]
- Related courses: [[Knowledge/AI Agent Engineer/docs-EN/mcp/00-index|Model Context Protocol (MCP 2026)]] · [[Knowledge/AI Agent Engineer/docs-EN/agent-skills/00-index|Agent Skills & Procedural Knowledge]] · [[Knowledge/AI Agent Engineer/docs-EN/multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A & AG-UI]] · [[Knowledge/AI Agent Engineer/docs-EN/tool-calling/00-index|Tool Calling & ACI Tool Design]]

## References

- [Model Context Protocol — Official Specification](https://modelcontextprotocol.io/specification)
- [JSON-RPC 2.0 Specification](https://www.jsonrpc.org/specification)
- [RFC 9110 — HTTP 202 Accepted Semantics](https://www.rfc-editor.org/rfc/rfc9110#name-202-accepted)
- [OWASP API Security Top 10 — Broken Object Level Authorization (API1)](https://owasp.org/API-Security/)
