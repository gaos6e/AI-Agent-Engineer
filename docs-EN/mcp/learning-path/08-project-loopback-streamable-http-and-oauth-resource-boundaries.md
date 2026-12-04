---
title: "Project: Loopback Streamable HTTP and OAuth Resource Boundaries"
aliases:
  - MCP Streamable HTTP loopback project
  - MCP HTTP OAuth resource boundary project
tags:
  - MCP
  - Streamable-HTTP
  - OAuth
  - project
difficulty: advanced
estimated_minutes: 90
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
execution_verified: 2026-12-04
lang: en
translation_key: MCP/学习路线/08-项目-Loopback-Streamable-HTTP与OAuth资源边界.md
translation_source_hash: 3b6b63e68a5dec2b40a45380a4bf6cfd0dd9c4092aed7e30149dc3fea6a85263
translation_route: zh-CN/MCP/学习路线/08-项目-Loopback-Streamable-HTTP与OAuth资源边界
translation_default_route: zh-CN/MCP/学习路线/08-项目-Loopback-Streamable-HTTP与OAuth资源边界
---

# Project: Loopback Streamable HTTP and OAuth Resource Boundaries

> [!abstract] Core Mental Model
> - **Real HTTP round trips close the final verification gap**: spin up a zero-dependency Python HTTP server and client on `127.0.0.1` to test single-endpoint POST/GET/DELETE, JSON and SSE response paths, `Origin` filtering, `401`/`403` challenges, RFC 8707 resource binding, and instant revocation.
> - **Clear boundary between compatibility baseline and 2026 stateless core**: this lab verifies the **`2025-11-25` stateful Streamable HTTP** contract (8 round trips `PASS`, 4 blocked attacks `BLOCK`, 80 tests passing), while highlighting which invariants carry straight into **`2026-07-28`** (OAuth audience, Origin, 401/403 separation, secret-free errors) and which evolve (dropping `Mcp-Session-Id`, adding `Mcp-Method`/`Mcp-Name` body parity).
> - **Real HTTP is not production OAuth**: token policy runs against an in-memory `OfflineTokenPolicy` over local `http://127.0.0.1`—without a real authorization server, PKCE, JWKS verification, or HTTPS TLS. Never deploy this teaching server directly.

## Problem and Intuition: Why the Offline Message Validator Alone Isn't Enough

In Lesson 06, we verified 54 JSON-RPC cases inside an in-memory state machine. The moment MCP traffic crosses TCP sockets, an entire class of bugs and security holes appears strictly at the **HTTP boundary**:

- A malicious web page abuses DNS rebinding to send a forged `Origin` to your local MCP server;
- A client sends `Accept: application/json` only and crashes when the server upgrades to `text/event-stream`;
- Someone sticks an access token into the URL query string (exposing it to proxy logs) or splices a valid token onto another user's leaked `Mcp-Session-Id`;
- Error responses blur `401` and `403`, or accidentally echo raw bearer tokens and session IDs right back into the error body.

This project exercises every one of those edge cases over live loopback sockets on a random ephemeral `127.0.0.1` port with zero third-party packages or internet access.

> [!warning] Three Transparent Scope Boundaries
> 1. **Protocol track**: implements the `2025-11-25` stateful profile (`loopback-streamable-http-teaching-profile-v1`). Migrating to `2026-07-28` removes `Mcp-Session-Id` tracking and adds `Mcp-Method`/`Mcp-Name` header parity checks, while every OAuth, Origin, media-type, and non-echo invariant carries directly forward.
> 2. **Offline token policy**: HTTP headers, status codes, JSON/SSE framing, and concurrency are 100% live, while token claims come from an in-memory `OfflineTokenPolicy`—no authorization server, authorization code, PKCE, JWKS signature verification, or introspection.
> 3. **PRM shape vs. RFC 9728 compliance**: to stay offline and dependency-free, the resource URI is `http://127.0.0.1:<port>/mcp`. RFC 9728 mandates `https` in production, so this lab tests metadata path/document shape and challenge wiring without claiming RFC 9728 conformance.

## Architecture and Request Flow

```mermaid
flowchart LR
    C["Loopback HTTP Client"] -->|"POST / GET / DELETE + Headers"| H["HTTP Ingress (Path & Header Budgets)"]
    C -->|"Public GET"| M["Loopback PRM Metadata Shape"]
    H --> O["Origin Allowlist / Media Type / Size Gates"]
    O --> P["OfflineTokenPolicy (iss / aud / RFC 8707 / scope / revocation)"]
    P -->|"Verified principal snapshot (sub, tenant, rev)"| S["Session Owner Binding + MCP Subset"]
    S -->|"application/json (ping)"| C
    S -->|"text/event-stream (resources/list & GET SSE)"| C
    A["Production OAuth Server / JWKS"] -. "Replaces in-memory policy in production" .-> P
```

### How Lab 1 (Lesson 06) and Lab 2 (Lesson 08) Complement Each Other

| Dimension | [[mcp/learning-path/06-project-offline-mcp-message-validation\|Lesson 06: Offline Message Validation]] | Lesson 08: Loopback HTTP Boundaries (This Lab) |
| --- | --- | --- |
| Execution Boundary | No network; pure Python FSM | Live HTTP/1.1 sockets on `127.0.0.1` |
| Primary Coverage | 54 multi-primitive cases, bidirectional capabilities, resource graph, experimental Tasks | POST/GET/DELETE, JSON/SSE, `Last-Event-ID`, Origin, 401/403, PRM shape, 32-way concurrency, revocation |
| Explicitly Out of Scope | HTTP framing, SSE, status codes, live session headers | Full MCP method schema, real external OAuth/JWKS, official SDK interop |

## Project Files

| File | Role |
| --- | --- |
| [[mcp/examples/streamable_http/loopback_mcp_http.py\|loopback_mcp_http.py]] | Standard-library HTTP server/client, `OfflineTokenPolicy`, session/SSE state, and `demo`/`attack` CLI |
| [[mcp/examples/streamable_http/test_loopback_mcp_http.py\|test_loopback_mcp_http.py]] | 80 regression tests covering strict codecs, policy rules, HTTP state, 32-way concurrency, Unicode principals, and CLI |

## Running and Verifying the Project (Bash & PowerShell)

Run from the repository root inside `content/example-resources/en/mcp`:

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/en/mcp"
python3 -B examples/streamable_http/loopback_mcp_http.py demo
python3 -B examples/streamable_http/loopback_mcp_http.py attack
python3 -B examples/streamable_http/test_loopback_mcp_http.py
python3 -B -O examples/streamable_http/test_loopback_mcp_http.py
python3 -B -W error examples/streamable_http/test_loopback_mcp_http.py
python3 -B -O -W error examples/streamable_http/test_loopback_mcp_http.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/en/mcp"
python -B .\examples\streamable_http\loopback_mcp_http.py demo
python -B .\examples\streamable_http\loopback_mcp_http.py attack
python -B .\examples\streamable_http\test_loopback_mcp_http.py
python -B -O .\examples\streamable_http\test_loopback_mcp_http.py
python -B -W error .\examples\streamable_http\test_loopback_mcp_http.py
python -B -O -W error .\examples\streamable_http\test_loopback_mcp_http.py
Pop-Location
```

Expected outputs:
- `demo` executes 8 live loopback HTTP round trips:
  ```json
  {"http_round_trips": 8, "profile": "loopback-streamable-http-teaching-profile-v1", "protocol_version": "2025-11-25", "verdict": "PASS"}
  ```
- `attack` executes 4 adversarial probes (invalid `Origin`, unknown token, insufficient scope, revoked token) and exits with code `0` once all 4 are blocked:
  ```json
  {"blocked_attacks": 4, "profile": "loopback-streamable-http-teaching-profile-v1", "protocol_version": "2025-11-25", "verdict": "BLOCK"}
  ```
- All four interpreter/warning test combinations report `Ran 80 tests ... OK`.

## Key Implementation Walkthrough

### 1. Offline Resource Policy Evaluation Chain

Every HTTP request walks through this deterministic verification pipeline; tokens are indexed by SHA-256 digest keys in memory so raw fixture tokens never leak into exceptions or error bodies:

```mermaid
flowchart TD
    B["Extract Authorization Bearer"] --> L["SHA-256 Key Lookup"]
    L --> V{"Active + Unexpired + Not Revoked?"}
    V -- "No" --> U["401 invalid_token + resource_metadata"]
    V -- "Yes" --> R{"Issuer + Audience + Dual RFC 8707 Resource Match?"}
    R -- "No" --> U
    R -- "Yes" --> T{"Valid Subject + Current authz_revision?"}
    T -- "No" --> U
    T -- "Yes" --> S{"Required Method Scope + Tenant ACL?"}
    S -- "No" --> F["403 insufficient_scope or forbidden"]
    S -- "Yes" --> P["Emit Trusted Principal Snapshot"]
```

### 2. Exact HTTP Status Code and Challenge Matrix

| Condition | HTTP Status | Response & Non-Leakage Design |
| --- | --- | --- |
| Missing Bearer token | `401` | Returns `resource_metadata` + minimal `scope`; does not fabricate `invalid_token` |
| Unknown, expired, revoked, or wrong audience/revision token | `401` | Uniform `invalid_token` + `resource_metadata`; omits specific failing claim to prevent probing oracles |
| Valid token lacking method scope | `403` | `insufficient_scope` + required `scope` + `resource_metadata` for minimal step-up |
| Valid token failing tenant ACL | `403` | Generic `forbidden`; avoids misleading OAuth step-up and hides other tenants |
| `Origin` outside allowlist | `403` | Hard rejection with **no OAuth challenge** |
| Missing/malformed session (`2025-11-25`) | `400` | No OAuth challenge; non-JSON POST `Content-Type` returns `415` under this hardened profile |
| Nonexistent, expired, `DELETE`d, or mismatched-owner session | `404` | Uniform `404` so cross-user probes cannot detect live sessions |

### 3. Resource Budgets and Dual JSON / SSE Paths

- **Hard limits**: 16 KiB max request body (64-level JSON depth), 2 KiB per header value, 32 headers / 12 KiB total, query strings forbidden (blocking URI token leaks), 64 concurrent in-flight requests (returning `503` when saturated), and 8 active sessions with a 60-second TTL.
- **Dual response paths**: `ping` returns `application/json`, while `resources/list` returns `text/event-stream` (POST SSE), forcing clients to handle both formats cleanly. `GET` SSE streams server notifications with scoped `Last-Event-ID` recovery restricted to the originating stream and session.

### 4. Stepping From This Lab to a `2026-07-28` Production Deployment

Replace layers incrementally while keeping the exact same black-box contract test discipline:

1. **Upgrade to `2026-07-28` stateless core**: adopt an official SDK's stateless HTTP transport, drop `Mcp-Session-Id` tracking, enforce server-side `Mcp-Method`/`Mcp-Name` body parity, and advertise `ttlMs` on list responses.
2. **Harden TLS and reverse proxies**: require HTTPS externally, disable proxy response buffering for `/mcp` SSE streams, and enforce strict `Origin` allowlists.
3. **Wire real OAuth 2.0 infrastructure**: deploy HTTPS RFC 9728 PRM, authorization code + PKCE, dual RFC 8707 `resource` indicators, and JWKS signature verification or token introspection—with zero token passthrough.
4. **Move long-running work to durable Tasks**: back long-running and HITL tools with `io.modelcontextprotocol/tasks` on durable storage alongside business idempotency keys.

## Self-Check

1. When a second legitimate user pairs their valid `Authorization: Bearer` token with someone else's live `Mcp-Session-Id`, why does the server return `404` instead of `403 Forbidden`?

<details>
<summary>Show Reference Answer & Explanation</summary>

To prevent a **session-existence oracle**. Returning `403` confirms that the guessed or leaked `Mcp-Session-Id` belongs to a live user. Returning the exact same `404` used for nonexistent or expired sessions blocks cross-principal hijacking without leaking session metadata.

</details>

2. Even though `GET` SSE supports `Last-Event-ID` resume here, why does that NOT make mutating tool calls idempotent in production?

<details>
<summary>Show Reference Answer & Explanation</summary>

`Last-Event-ID` only addresses **transport-level event redelivery** on a notification stream—and in-memory buffers still lose events across crashes or mid-write socket drops. It cannot prove whether an upstream write committed in a database before a timeout. True write safety requires business-level idempotency keys, state lookups, and authoritative receipts (see [[environment-agents-and-sandboxes/06-long-running-task-checkpoints-and-idempotent-recovery|Long-Running Task Checkpoints and Idempotent Recovery]]).

</details>

3. Why does this lab explicitly note that requiring `Content-Type: application/json` on `POST` is a **local teaching-profile hardening** rather than claiming it as a verbatim core spec MUST?

<details>
<summary>Show Reference Answer & Explanation</summary>

Distinguishing verbatim protocol MUSTs from your own defense-in-depth hardening prevents false interoperability bugs. Knowing where your server is intentionally stricter than the base spec lets you make conscious tradeoffs instead of blaming compliant third-party clients for mismatches.

</details>

4. If you port this loopback lab to a `2026-07-28` stateless server, which test group gets replaced and which security tests must remain 100% intact?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Replaced/refactored**: tests tied to mandatory `initialize` handshakes, `Mcp-Session-Id` lifecycles, and session `DELETE` give way to self-describing `_meta` validation, optional `server/discover`, `Mcp-Method`/`Mcp-Name` header/body parity tests (blocking desync), and `ttlMs` caching tests.
- **Must stay 100% intact**: strict JSON limits (duplicate keys, depth cap), `Origin` DNS-rebinding guards, forbidding URI query tokens, dual RFC 8707 `resource` & audience checks, sharp 401/403 separation, tenant ACL isolation, instant revocation, and secret-free error responses.

</details>

## Next Step

You have completed the full MCP 2026 curriculum! Revisit the [[mcp/00-index|MCP Course Index]] mastery checklist, or continue to:
- [[agent-skills/00-index|Agent Skills and Procedural Knowledge]]: combine reusable SOPs, trigger descriptions, and deterministic scripts with MCP tools;
- [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]]: connect MCP with inter-agent A2A and frontend AG-UI streaming protocols.

## Verified References

All sources below are primary specifications and IETF standards verified on `2026-12-04`.

- [MCP 2025-11-25 Transports and Authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [RFC 8707: Resource Indicators for OAuth 2.0](https://www.rfc-editor.org/rfc/rfc8707.html)
- [RFC 9728: OAuth 2.0 Protected Resource Metadata](https://www.rfc-editor.org/rfc/rfc9728.html)
- [RFC 6750: OAuth 2.0 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html)
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html)
