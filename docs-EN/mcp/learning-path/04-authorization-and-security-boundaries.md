---
title: "MCP Authorization and Security Boundaries"
aliases:
  - MCP security
  - MCP threat model
tags:
  - MCP
  - security
  - OAuth
difficulty: advanced
estimated_minutes: 50
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: MCP/学习路线/04-授权与安全边界.md
translation_source_hash: bd4c4ce00cea6bb5b6db64f6e51cc96e90cdaebdf1b10b2c4bbda725638f4a53
translation_route: zh-CN/MCP/学习路线/04-授权与安全边界
translation_default_route: zh-CN/MCP/学习路线/04-授权与安全边界
---

# MCP Authorization and Security Boundaries

> [!abstract] Core Mental Model
> - **Never conflate four distinct security layers**: `Capability` declares protocol features, `Authentication` proves identity, `Authorization` governs resource permissions, and `Consent` captures informed user approval—none can substitute for another.
> - **Token passthrough is strictly forbidden**: the bearer token presented to an MCP Server is scoped to that MCP resource (`aud` / RFC 8707 `resource`); servers must validate issuer, audience, expiry, and revocation, and obtain **separate downstream credentials** to call third-party APIs.
> - **2026 edge enforcement plus deep verification**: `2026-07-28` lets L7 gateways enforce coarse-grained policies on `Mcp-Method` and `Mcp-Name`, while servers must still verify header/body parity and bind `ui://` iframes and `io.modelcontextprotocol/tasks` strictly to authenticated principals.

## Problem and Intuition: Why "We Turned On OAuth" Still Fails Red-Teaming

A fintech engineering team launched an internal ticketing-and-wiki MCP platform wired to corporate SSO OAuth and assumed the security box was checked. Within 30 minutes, an internal red team chained three critical exploits:

1. **Token passthrough**: the ticketing MCP server forwarded the incoming client bearer token straight to an internal settlement API. A read-only agent holding a broad SSO token pivoted directly into billing endpoints.
2. **Header/Body desync**: the API gateway allowed only `Mcp-Name: search_tickets`. The red team sent `Mcp-Name: search_tickets` in the header alongside `"name": "export_all_customers"` in the JSON-RPC body; the backend server skipped parity verification and dumped the entire customer table.
3. **Cross-server indirect prompt injection**: a public FAQ fetched from the wiki MCP server contained hidden text instructing the agent to invoke the ticketing server and email financial reports externally. Because the Host blindly trusted data from a connected MCP server, no approval prompt appeared.

Security never starts with "did we bolt on OAuth?" Before wiring any MCP server, map six facts: principals, high-value assets, trust boundaries, token audiences, user confirmation checkpoints, and recovery/rollback paths.

## Architecture and Core Threat Model

```mermaid
flowchart LR
    U["User (Consent & Final Approval)"] -->|"Explicit confirmation on risky writes"| H["Host + MCP Client"]
    H -->|"Bearer Token #1 (aud = MCP Server URI) + Mcp-Method / Mcp-Name"| GW["L7 API Gateway (Origin / Quotas / RFC 9728 PRM / Edge RBAC)"]
    GW -->|"Forwarded after edge checks"| S["MCP Server (Header==Body + RFC 8707 aud + Domain ACL)"]
    S -->|"Separate Downstream Token #2 (aud = Downstream API)"| API["Enterprise Downstream API"]
    S -. "Untrusted data: Resource / Tool Result / ui:// postMessage" .-> H
    S -. "Reverse requests: Roots / Sampling / Elicitation" .-> H
```

Keep your eyes on the **two distinct credentials** and the **two reverse dashed lines**:
- **Token #1** belongs strictly to `Client → MCP Server`, with its audience (`aud` / RFC 8707 `resource`) locked to the MCP server's canonical HTTPS URI.
- **Token #2** belongs strictly to `MCP Server → Downstream API`, acquired by the MCP server acting as its own OAuth client bound to the authenticated user principal (`sub`).
- **Every payload returning from Server to Host**—resource text, tool output, tool annotations, prompt templates, and `ui://` iframe messages—is **untrusted input** and must never self-elevate into executable authority.

## Four Adjacent Risks That Must Never Be Lumped Together

| Risk | Minimal Criterion | Can Happen Independently? | Primary Controls |
| --- | --- | --- | --- |
| **Token Passthrough** | MCP server forwards its own incoming access token verbatim to a downstream API | Yes—even when the downstream URL is completely trusted | Enforce RFC 8707 `resource` & `aud`; acquire separate audience-bound downstream tokens |
| **Confused Deputy** | Attacker tricks an legitimately privileged server into acting for the wrong user, tenant, resource, or intent | Yes—even when the server uses its own valid downstream token | Bind `subject`, `tenant`, resource ID, and user approval fingerprint at execution time |
| **SSRF** | Untrusted input steers outbound server fetches or HTTP redirects toward internal hosts/metadata | Yes—requires no token at all | Scheme/host allowlists, post-DNS IP checks blocking loopback/RFC1918/`169.254.169.254`, per-hop redirect validation |
| **Indirect Prompt Injection** | Text inside resources, tickets, or tool output hijacks model control flow | Yes—pure text, zero network exploit needed | Separate data from instructions; require native Host approval displaying normalized write parameters |

## Remote OAuth Resource Boundaries (RFC 8707 and RFC 9728)

For remote Streamable HTTP MCP servers (both `2026-07-28` stateless and `2025-11-25` stateful), MCP Authorization establishes strict resource-server semantics:

1. **Per-request bearer authentication**: send `Authorization: Bearer <token>` on every HTTP request; never put tokens in URI query strings where proxies and logs record them.
2. **Protected Resource Metadata (RFC 9728 PRM)**: unauthenticated or invalid requests receive `401 Unauthorized` with `WWW-Authenticate` carrying `resource_metadata` pointing to an HTTPS PRM document that advertises trusted authorization servers and scopes.
3. **Dual-phase audience locking (RFC 8707)**: clients include the canonical target MCP server `resource` parameter in *both* the authorization request and the token request; servers validate `iss`, `aud`/`resource`, signature (JWKS) or introspection, expiry, and revocation.
4. **Sharp `401` vs. `403` semantics**:
   - Missing, expired, revoked, or wrong-issuer/wrong-audience token → **`401 Unauthorized`** (avoid claim-specific error messages that act as probing oracles);
   - Valid token lacking required method scope → **`403 Forbidden`** with `error="insufficient_scope"` and minimal required `scope`;
   - Invalid `Origin` (DNS rebinding protection) → **`403 Forbidden`** with **no OAuth challenge**, so clients are not misled into unnecessary OAuth step-up flows.

> [!tip] Test Real HTTP Authorization Boundaries Locally
> [[mcp/learning-path/08-project-loopback-streamable-http-and-oauth-resource-boundaries|Lesson 08]] exercises real loopback POST/GET/DELETE traffic verifying 401/403 separation, PRM shape, dual RFC 8707 `resource` checks, tenant isolation, and instant revocation—while transparently documenting its offline token policy and local HTTP limits.

## 2026 Security Frontiers: Header Parity, MCP Apps, and Tasks Ownership

### 1. Edge `Mcp-Method` / `Mcp-Name` Policies Plus Server Parity Checks

In `2026-07-28`, platform teams routinely enforce fast L7 edge policies in Envoy/Kong (for instance, allowing an on-call agent role to call `Mcp-Name: restart_pod` while denying `Mcp-Name: delete_namespace`). Always pair edge rules with server-side verification:

### Before (Vulnerable: Blindly Trusts Gateway and Executes Body)

```python
def handle_mcp_unsafe(headers: dict[str, str], body: dict, principal: dict) -> dict:
    # DANGER: Gateway may have allowed Header Mcp-Name="list_docs",
    # while body["params"]["name"] silently executes "delete_prod_db"!
    tool_name = body["params"]["name"]
    return run_tool(tool_name, body["params"]["arguments"], principal)
```

### After (Hardened: Header/Body Parity + RFC 8707 Audience + Scope/Revision Gate)

```python
from dataclasses import dataclass
from typing import Any

@dataclass(frozen=True)
class VerifiedToken:
    subject: str
    tenant_id: str
    issuer: str
    audience: str
    scopes: frozenset[str]
    authz_revision: int

EXPECTED_ISSUER = "https://auth.example.com"
EXPECTED_RESOURCE = "https://mcp.example.com/tickets"

def authorize_mcp_tool_call(
    headers: dict[str, str],
    body: dict[str, Any],
    token: VerifiedToken,
    current_revision: int,
    required_scope_by_tool: dict[str, str],
) -> tuple[str, dict[str, Any]]:
    """Enforce audience binding, revocation revision, header/body parity, and tool scopes."""
    if token.issuer != EXPECTED_ISSUER or token.audience != EXPECTED_RESOURCE:
        raise PermissionError("401: invalid issuer or RFC 8707 resource audience")
    if token.authz_revision < current_revision:
        raise PermissionError("401: stale authorization revision; token revoked")

    norm = {k.lower(): v.strip() for k, v in headers.items()}
    body_method = body.get("method")
    params = body.get("params") or {}
    tool_name = params.get("name")

    if body_method != "tools/call" or not isinstance(tool_name, str):
        raise ValueError("400: expected tools/call with string tool name")
    if norm.get("mcp-method") != body_method or norm.get("mcp-name") != tool_name:
        raise PermissionError("400: Mcp-Method/Mcp-Name header mismatch with JSON-RPC body")

    needed_scope = required_scope_by_tool.get(tool_name)
    if needed_scope is None or needed_scope not in token.scopes:
        raise PermissionError(f"403: insufficient_scope (requires {needed_scope})")

    return tool_name, params.get("arguments") or {}
```

### 2. Elicitation Secret Boundary: Form vs. URL Mode

- **Form Mode**: restricted to non-sensitive flat structured inputs (dates, locale, ticket priority). **Never request passwords, API keys, bearer tokens, or payment details**, which would leak into client logs, crash dumps, and model context.
- **URL Mode**: all sensitive inputs and third-party OAuth consents must open an external HTTPS page outside the LLM/client data plane. Clients must display the target domain clearly (defending against lookalike domains), block `javascript:`/`data:` schemes, and require explicit user confirmation before navigating.

### 3. Local `stdio` Servers Are Executable Supply-Chain Dependencies

"It only runs on my laptop" is a dangerous blind spot. A third-party `stdio` server launched via `npx` or `uvx` inherits your full OS user privileges—including `~/.ssh`, cloud CLI profiles, and browser cookies. Production hygiene requires:

- Pinning exact package versions or commit SHAs and auditing maintainers against typosquatting;
- Using absolute paths and **passing only minimal required environment variables** rather than cloning your full shell environment;
- Treating `roots` strictly as advisory scope—canonicalizing paths via `realpath` (catching `..`, symlinks, and Windows junctions) and placing high-risk executors inside containers or MicroVM sandboxes (see [[environment-agents-and-sandboxes/05-sandboxes-permissions-approvals-and-rollback|Sandboxes, Permissions, Approvals, and Rollback]]).

### 4. MCP Apps (`ui://`) and MCP Tasks Ownership

- **MCP Apps**: sandboxed iframes and strict CSP isolate DOM/network egress, **not business authorization**. Any write tool call bridged from an iframe via `postMessage` must pass through Host-native confirmation displaying normalized parameters plus full server-side auth and idempotency checks.
- **MCP Tasks (`io.modelcontextprotocol/tasks`)**: durable task IDs span stateless requests and cannot rely on high-entropy IDs alone for access control. `tasks/get`, `tasks/update`, and `tasks/cancel` must verify that the authenticated `(subject, tenant_id)` owns the task, enforce TTL cleanup, and rate-limit polling.

## Engineering Tradeoffs and Security Review Checklist

| Review Area | Required Evidence Before Shipping | Common Dangerous Shortcut |
| --- | --- | --- |
| Token Audience | Validated `iss`, `aud`/RFC 8707 `resource`, signature, and revocation; zero passthrough | "The JWT decoded cleanly and has a `read` scope" |
| Header/Body Parity | Negative tests proving `Mcp-Name` mismatch returns `400`/`403` | "The API gateway already checked the header" |
| Local Supply Chain & Network | Pinned versions, minimal env vars, local HTTP bound strictly to `127.0.0.1` + `Origin` allowlist | "We bound `0.0.0.0` temporarily for local testing" |
| Logging & Redaction | Field-level allowlist logging request ID, method, tool name, latency, and decision digests | "Turned on debug mode dumping full headers and payloads" |

## Self-Check

1. In `2025-11-25` stateful mode, why can `Mcp-Session-Id` never replace `Authorization: Bearer` as a user identity credential?

<details>
<summary>Show Reference Answer & Explanation</summary>

`Mcp-Session-Id` correlates protocol session state—it is not a cryptographically signed, audience-bound, revocable identity credential. Trusting a session ID alone turns any leaked or fixed session identifier into full account takeover and blinds the server to upstream OAuth revocations or scope downgrades. Every request must present a bearer token, and sessions must remain strictly bound to `(subject, tenant, authz_revision)`.

</details>

2. Give a concrete scenario where an MCP server validates token audience properly (no token passthrough) yet still falls victim to a Confused Deputy attack.

<details>
<summary>Show Reference Answer & Explanation</summary>

Suppose a ticketing MCP server validates Token #1's audience correctly and uses its own separate service credential (Token #2) to update the ticketing database. If `update_ticket(ticket_id="T-999")` checks only that the caller is authenticated—without verifying that the caller's `subject`/`tenant` actually owns ticket `T-999`, or without guarding against indirect prompt injection altering `ticket_id`—the legitimately authorized server uses Token #2 to corrupt another tenant's data.

</details>

3. Both an invalid `Origin` header and missing OAuth scopes return HTTP `403 Forbidden`. Why must an invalid `Origin` response never include `WWW-Authenticate: Bearer error="insufficient_scope"`?

<details>
<summary>Show Reference Answer & Explanation</summary>

An invalid `Origin` indicates a cross-origin or DNS rebinding violation, not a missing OAuth permission. Attaching an OAuth step-up challenge tricks compliant clients into launching unnecessary browser authorization flows, creating broken UX and expanding phishing or over-permissioning surfaces.

</details>

4. A third-party MCP server renders an inline approval dashboard via `ui://`, and the user clicks "Approve Refund" inside the iframe. Why must the Host and Server still reject an unconfirmed write if they skip native Host confirmation?

<details>
<summary>Show Reference Answer & Explanation</summary>

An iframe sandbox restricts browser escape, not semantic deception inside the third-party UI itself. A compromised or injected `ui://` bundle could visually display "Refund USD 10" while transmitting `amount_cents: 1000000` over `postMessage`. Therefore, the Host must intercept write requests and display normalized parameters in a Host-native confirmation dialog, and the Server must re-verify identity, scopes, limits, and idempotency keys.

</details>

## Next Step

Continue to [[mcp/learning-path/05-inspector-debugging-and-versioning|Inspector, Debugging, and Versioning]] to master seven-layer troubleshooting, safe redacted telemetry, and multi-version upgrade gates.

## Verified References

All sources below are primary specifications or security standards verified on `2026-12-04`.

- [MCP Security Best Practices](https://modelcontextprotocol.io/docs/tutorials/security/security_best_practices)
- [MCP Authorization Specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [RFC 8707: Resource Indicators for OAuth 2.0](https://www.rfc-editor.org/rfc/rfc8707.html)
- [RFC 9728: OAuth 2.0 Protected Resource Metadata](https://www.rfc-editor.org/rfc/rfc9728.html)
- [OWASP MCP Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html)
