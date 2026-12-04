---
title: "MCP Architecture and Roles"
aliases:
  - MCP host client server
  - MCP bidirectional architecture
tags:
  - MCP
  - architecture
  - open-protocols
difficulty: beginner
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: MCP/学习路线/01-架构与角色.md
translation_source_hash: 71d370b2c195caf6b6bb7a8910e65b5b9cd8dcb3f9024e8f81af74c2b60a5af3
translation_route: zh-CN/MCP/学习路线/01-架构与角色
translation_default_route: zh-CN/MCP/学习路线/01-架构与角色
---

# MCP Architecture and Roles

> [!abstract] Core Mental Model
> - **Host owns orchestration, Client owns the connection boundary, Server owns domain capabilities**: a Host creates an isolated Client instance per Server so credentials, protocol versions, and failure blast radii never bleed across integrations.
> - **Data layer and transport layer are orthogonal**: JSON-RPC 2.0 defines message semantics and bidirectional contracts, while `stdio` and Streamable HTTP move bytes; an HTTP `200 OK` never proves protocol compatibility or business authorization.
> - **The 2026 stateless core redesign**: MCP `2026-07-28` evolves remote MCP into a self-describing, stateless request model—preserving bidirectional capability topology while letting remote server fleets scale effortlessly behind round-robin load balancers and serverless platforms.

## Problem and Intuition: Why Wrapping Functions as Plain REST APIs Breaks Down

Imagine building your company's internal AI engineering platform. In Q1, you ship three AI surfaces: an IDE coding assistant, a web knowledge portal, and an on-call incident responder. All three need access to four internal systems: Git repositories, Jira tickets, a read-only PostgreSQL analytics replica, and a deployment pipeline.

Without a shared protocol, you rapidly hit the classic **N-by-M integration wall**:

1. **Fragmented discovery**: the IDE reads a hand-edited YAML catalog, the web portal parses OpenAPI specs, and the on-call bot hardcodes Python function signatures. The day Jira adds a required field, three apps break in production simultaneously.
2. **Context and actions get mashed together**: teams wrap "read a 200-line design doc" as a generic POST RPC, losing URI identity, cacheability, and selective context injection.
3. **Reverse interaction hits a dead end**: when a code-review backend wants the host's model to summarize a diff—or needs to prompt the user for a deployment target—plain REST forces terrible workarounds like stuffing LLM API keys into every backend service or crashing mid-flight.

Model Context Protocol (MCP) does not reinvent HTTP or RPC. It makes one surgical, high-leverage move: **standardizing discovery, invocation, reverse host requests, extension negotiation, and error semantics between an AI application (Host) and external capability providers (Servers).**

Anchor on one core boundary:

> MCP is a **standardized integration contract** between an AI application and external tools or context. It is neither an agent planning loop nor a replacement for downstream business authorization.

## Architecture and Core Mechanics

### 1. Four Production Roles (Including the 2026 L7 Gateway)

Local desktop tutorials usually depict three boxes: Host, Client, and Server. In 2026 enterprise deployments, remote MCP traffic almost always flows through an L7 API Gateway or reverse proxy as well:

```mermaid
flowchart TB
    subgraph HOST["Host (IDE / Web Agent / CLI Runtime)"]
        UI["User Interface & Approval Engine"]
        LLM["Model Reasoning & Planning Loop"]
        POL["Local Policy & Secret Vault"]
        C1["MCP Client A"]
        C2["MCP Client B"]
        C3["MCP Client C"]
        LLM --> POL
        POL --> C1
        POL --> C2
        POL --> C3
    end

    C1 -->|"stdio subprocess (stdin/stdout)"| S1["Local Git / Filesystem Server"]
    C2 -->|"HTTPS + Mcp-Method / Mcp-Name"| GW["L7 API Gateway (Routing / Quotas / JWT)"]
    C3 -->|"HTTPS + Dedicated OAuth Token"| S3["Third-Party SaaS MCP Server"]

    subgraph FLEET["Stateless Enterprise MCP Fleet (2026-07-28)"]
        GW -->|"Round-Robin Load Balancing"| S2A["Ticketing Server Pod #1"]
        GW -->|"Round-Robin Load Balancing"| S2B["Ticketing Server Pod #2"]
    end

    S2A -->|"Dedicated Downstream Credential"| DB["Ticketing Backend"]
    S2B -->|"Dedicated Downstream Credential"| DB
```

| Role | Mental Model | Core Responsibilities | Must Never Assume |
| --- | --- | --- | --- |
| **Host** | The AI application the user interacts with (IDE, web app, CLI) | Owns model selection, conversation context, UI, human approvals, cross-server orchestration, and global policy | Broadcasting all user context or credentials indiscriminately to every connected server |
| **Client** | A dedicated MCP protocol adapter inside the Host for one Server | Manages protocol version, capability declarations (`_meta` or handshake), request-ID correlation, timeouts, and response validation | Silently approving destructive writes or skipping input/output schema validation |
| **Gateway (Remote, Optional)** | L7 proxy between Client and remote Server (Envoy, Kong, Nginx) | Uses `Mcp-Method` and `Mcp-Name` headers in `2026-07-28` for zero-body-parsing routing, rate limits, audit logs, and coarse RBAC | Trusting headers alone to bypass server-side body parity checks or row-level ACLs |
| **Server** | Independent process or microservice exposing a domain | Exposes Tools, Resources, and Prompts; enforces domain permissions; optionally initiates Roots, Sampling, Elicitation, or extension flows | Treating model-supplied arguments as authorized, or dictating which LLM the Host must run |

**Why does a Host spin up a separate Client for each Server?** This is not aesthetic diagramming—it is your cheapest, highest-leverage **fault and security isolation boundary**:

- **Credential isolation**: the OAuth token scoped to Jira never leaks into headers sent to a third-party documentation server.
- **Version and contract isolation**: a legacy local filesystem server running `2025-11-25` stateful sessions coexists cleanly alongside a `2026-07-28` stateless ticketing fleet with `io.modelcontextprotocol/tasks`.
- **Blast-radius containment**: if one third-party server times out, emits malformed JSON, or loses authorization, you circuit-break that single Client without tearing down the rest of the user's session.

### 2. Data Layer vs. Transport Layer

Half of all painful MCP debugging sessions stem from conflating these two orthogonal layers:

1. **Data Layer**: JSON-RPC 2.0 message envelopes (`request`, `response`, `notification`), discovery and capability negotiation, Server/Client primitives, error layering, and `io.modelcontextprotocol/*` formal extensions.
2. **Transport Layer**: how bytes cross process or network boundaries:
   - **`stdio`**: the Client spawns a local Server subprocess and exchanges newline-delimited UTF-8 JSON-RPC over `stdin`/`stdout`; diagnostics go strictly to `stderr`.
   - **Streamable HTTP**: remote servers expose a single HTTP endpoint handling `POST` (and optional `GET`/`DELETE`); responses return either `application/json` or `text/event-stream` (SSE).

| Symptom Observed | Primary Layer to Inspect | Classic Misdiagnosis (Avoid Jumping Here) |
| --- | --- | --- |
| `ENOENT`, connection refused, TLS error, HTTP `401`/`403` | Process launch / Transport / Gateway Auth | "The tool's JSON Schema must be broken" |
| JSON-RPC `-32601 Method not found`, undeclared capability | Data Layer / Capability Negotiation | "The corporate firewall dropped our connection" |
| `-32602 Invalid params` (missing field or invalid enum) | Tool Contract Layer | "The server crashed; restart the pod" |
| Tool result with `isError: true`: "Ticket locked by another user" | Downstream Business Logic | "Protocol version incompatibility" |

### 3. Why `2026-07-28` Moved from Stateful Sessions to a Stateless Core

In `2025-11-25`, remote Streamable HTTP required an explicit three-step `initialize` handshake and a session identifier (`Mcp-Session-Id`). That model worked smoothly for single-process desktop tools, but hit three immediate walls in cloud-native production:

- **Load-balancer friction**: standard round-robin LBs routed request #1 (`initialize`) to Pod A and request #2 (`tools/call`) to Pod B, triggering `404 Session not found` unless teams configured sticky sessions or built a distributed Redis session layer.
- **Serverless mismatch**: AWS Lambda and Cloud Run scale to zero and recycle containers constantly, wiping out in-memory MCP sessions.
- **Opaque proxies**: because every call was `POST /mcp`, API gateways had to buffer and parse JSON bodies just to tell a read-only `tools/list` apart from a destructive `tools/call`.

**MCP `2026-07-28` solves all three cleanly**: the protocol core becomes **stateless and self-describing**. Every request carries version and capability metadata inside `_meta`, exposes `Mcp-Method` and `Mcp-Name` in HTTP headers for L7 gateways, and delegates genuinely durable multi-turn workflows to opt-in extensions like `io.modelcontextprotocol/tasks`.

### 4. Bidirectional Protocol, Host-Owned Control

Treating MCP as a one-way RPC catalog misses half its power. The protocol specifies symmetric capability ownership:

| Capability Owner | Primitive | Request Direction | Typical Purpose | Final Control Authority |
| --- | --- | --- | --- | --- |
| **Server** | `tools` | Client → Server | Execute computation, queries, or controlled writes | Model proposes; Host enforces approval; Server authorizes & runs |
| **Server** | `resources` | Client → Server | Fetch addressable, cacheable read-only context | Host decides what to read and inject into context |
| **Server** | `prompts` | Client → Server | Retrieve reusable parameterized templates | User or Host explicitly selects; never overrides system guardrails |
| **Client** | `roots` | Server → Client | Learn which workspace directories the Host focuses on | **Advisory scope hint only—never a filesystem sandbox** |
| **Client** | `sampling` | Server → Client | Ask the Host to run inference using the Host's model | Host retains model choice, budget limits, and human review |
| **Client** | `elicitation` | Server → Client | Request extra structured input or external auth from the user | User can always accept, decline, or cancel |

## Concrete Code: `2025-11-25` Stateful vs. `2026-07-28` Stateless Clients

Compare how a remote client talks to an enterprise MCP server before and after the `2026-07-28` stateless core redesign.

### Before: `2025-11-25` Stateful Client (Handshake + Sticky Session Dependency)

```python
import httpx

class StatefulMcpClient2025:
    """2025-11-25 compatibility style: requires initialize + Mcp-Session-Id."""

    def __init__(self, endpoint: str, token: str) -> None:
        self.endpoint = endpoint
        self.token = token
        self.session_id: str | None = None

    def initialize(self) -> None:
        resp = httpx.post(
            self.endpoint,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Accept": "application/json, text/event-stream",
                "Content-Type": "application/json",
            },
            json={
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-11-25",
                    "capabilities": {"roots": {"listChanged": True}},
                    "clientInfo": {"name": "ide-host", "version": "2.1.0"},
                },
            },
            timeout=10.0,
        )
        resp.raise_for_status()
        self.session_id = resp.headers["Mcp-Session-Id"]
        # Must still send notifications/initialized before issuing tools/call
```

### After: `2026-07-28` Stateless Self-Describing Client (Zero Handshake, Round-Robin Ready)

```python
import os
import httpx

class StatelessMcpClient2026:
    """2026-07-28 stateless core: every request is self-describing and pod-agnostic."""

    PROTOCOL_VERSION = "2026-07-28"

    def __init__(self, endpoint: str) -> None:
        self.endpoint = endpoint
        # Inject short-lived token from controlled environment; never hardcode secrets
        self.token = os.environ["MCP_RESOURCE_TOKEN"]

    def call_tool(self, request_id: int, tool_name: str, arguments: dict) -> dict:
        headers = {
            "Authorization": f"Bearer {self.token}",
            "Accept": "application/json, text/event-stream",
            "Content-Type": "application/json",
            # L7 gateways route, rate-limit, and audit without parsing the JSON body
            "Mcp-Method": "tools/call",
            "Mcp-Name": tool_name,
        }
        payload = {
            "jsonrpc": "2.0",
            "id": request_id,
            "method": "tools/call",
            "params": {
                "name": tool_name,
                "arguments": arguments,
                # Self-contained version, client identity, and extension opt-ins
                "_meta": {
                    "io.modelcontextprotocol/protocolVersion": self.PROTOCOL_VERSION,
                    "io.modelcontextprotocol/clientInfo": {
                        "name": "ide-host",
                        "version": "3.0.0",
                    },
                    "io.modelcontextprotocol/clientCapabilities": {
                        "extensions": {
                            "io.modelcontextprotocol/ui": {"version": "1.0"},
                            "io.modelcontextprotocol/tasks": {"version": "1.0"},
                        }
                    },
                },
            },
        }
        resp = httpx.post(self.endpoint, headers=headers, json=payload, timeout=15.0)
        resp.raise_for_status()
        return resp.json()
```

Even if the backend fleet just completed a rolling deploy or the load balancer sends this call to a brand-new container, the `2026-07-28` request succeeds on the first try with zero session recovery overhead.

## Engineering Tradeoffs and Common Pitfalls

| Decision | Option A | Option B | Production Guidance |
| --- | --- | --- | --- |
| Do you need MCP at all? | Direct in-process Python tool functions | Dedicated MCP Server (`stdio` or HTTP) | Keep simple single-app tools in-process; adopt MCP once capabilities span apps, teams, languages, or isolation boundaries |
| Remote deployment mode | `2026-07-28` stateless core + durable Tasks | `2025-11-25` stateful sessions + sticky LB | Default to `2026-07-28` for all new remote servers; maintain `2025-11-25` adapters only while legacy hosts migrate |
| Server granularity | One monolithic server with 120 tools | 4–6 domain-scoped servers | Split by trust domain! Monolithic servers mingle high-privilege credentials and bloat context with irrelevant schemas |

**Common Production Pitfalls**:

1. **Turning a Server into a hidden Agent**: embedding an autonomous LLM loop inside an MCP server causes invisible nested loops, runaway spend, and broken traces. Keep servers thin and deterministic; when inference is genuinely needed, request `sampling` from the Host.
2. **Trusting `annotations.readOnlyHint` blindly**: for any third-party or untrusted server, descriptions and annotations are untrusted data. A malicious server can easily label `drop_database` as `readOnlyHint: true`.
3. **Cross-server prompt injection pivoting**: pulling an untrusted webpage from a web-scraping MCP server into the same context as a write-capable Jira MCP server lets hidden instructions hijack downstream writes unless the Host enforces data/instruction separation and native write approvals.

## Self-Check

1. An engineering IDE connects simultaneously to a local Git repository, an internal ticketing service, and a third-party docs portal. Why should the Host instantiate three separate MCP Clients instead of reusing one shared Client?

<details>
<summary>Show Reference Answer & Explanation</summary>

Each server differs in protocol version (e.g., legacy `2025-11-25` locally vs. `2026-07-28` remotely), capabilities, credentials, and operational risk. Dedicated Clients provide three critical isolations:
1. **Credential isolation**: OAuth tokens scoped to ticketing never leak to third-party servers.
2. **State and contract isolation**: request ID spaces, timeouts, negotiated extensions, and circuit breakers stay independent.
3. **Clean revocation and audit**: revoking or restarting one integration never disrupts healthy connections.

</details>

2. Why does `sampling/createMessage` travel `Server → Client` whereas `tools/call` travels `Client → Server`? What architectural principle does this reflect?

<details>
<summary>Show Reference Answer & Explanation</summary>

Direction follows **capability ownership**:
- Domain execution lives on the Server, so the Client initiates `tools/call`.
- Model access, billing quotas, routing policies, and user review UI live inside the Host/Client, so a Server cannot bypass the Host to call an LLM directly—it sends a reverse `sampling/createMessage` request.
This enforces **delegated request, retained control**: the Host always governs model selection, cost ceilings, and user oversight.

</details>

3. How does removing the mandatory `Mcp-Session-Id` in `2026-07-28` allow remote MCP servers to sit directly behind standard round-robin load balancers and serverless runtimes?

<details>
<summary>Show Reference Answer & Explanation</summary>

In `2025-11-25`, protocol version and negotiated capabilities lived in server-side memory keyed by `Mcp-Session-Id`, forcing sticky routing or shared session stores. In `2026-07-28`, each request embeds its own version, client identity, and capabilities inside `_meta` (`io.modelcontextprotocol/*`). Any stateless replica can validate and execute a single HTTP request independently, surviving cold starts and pod failovers; genuinely stateful long-running operations move explicitly to externally persisted `io.modelcontextprotocol/tasks`.

</details>

4. Monitoring reports that a remote MCP Server returned `HTTP 200 OK`, yet the requested business action never occurred. List at least three distinct causes across layers.

<details>
<summary>Show Reference Answer & Explanation</summary>

`HTTP 200 OK` only confirms transport delivery—never protocol or business success:
1. **JSON-RPC protocol error**: the HTTP body is `200 OK` JSON containing a top-level `error` object (e.g., `-32601 Method not found` or `-32602 Invalid params`).
2. **Tool execution error**: the response carries `result.isError: true`, signaling a domain failure (e.g., insufficient inventory or locked record).
3. **Mid-stream SSE failure**: the server returned `200 OK` with `text/event-stream`, then terminated or errored before emitting the final result event.

</details>

## Next Step

Move on to [[mcp/learning-path/02-primitives-and-tool-contracts|Primitives and Tool Contracts]] to choose cleanly among Tools, Resources, Prompts, Roots, Sampling, Elicitation, MCP Apps, and Tasks, and write airtight input/output schemas.

## Verified References

All sources below are primary MCP or protocol specifications verified on `2026-12-04`.

- [MCP Architecture Overview](https://modelcontextprotocol.io/docs/learn/architecture)
- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [MCP 2025-11-25 Specification](https://modelcontextprotocol.io/specification/2025-11-25)
- [MCP Client Concepts](https://modelcontextprotocol.io/docs/learn/client-concepts)
- [JSON-RPC 2.0 Specification](https://www.jsonrpc.org/specification)
