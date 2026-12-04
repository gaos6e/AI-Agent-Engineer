---
title: "A2A Enterprise Security and Transports: JSON-RPC/gRPC/SSE, JWS Signing, OAuth 2.0, and Multi-Tenant Authorization"
tags:
  - a2a
  - security
  - jws
  - oauth2
  - grpc
  - multi-tenancy
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 多Agent协作与互操作协议/06-A2A企业级安全与传输.md
translation_source_hash: 5a728e70bd4b4f66904f0619d6c0b98906ef8fb22dd2ee8fcfb10e3bbd46bf4a
translation_route: zh-CN/多Agent协作与互操作协议/06-A2A企业级安全与传输
translation_default_route: zh-CN/多Agent协作与互操作协议/06-A2A企业级安全与传输
---

# A2A Enterprise Security and Transports: JSON-RPC/gRPC/SSE, JWS Signing, OAuth 2.0, and Multi-Tenant Authorization

> [!abstract] Core Mental Model
> - **A2A v1.0 decouples semantic data models from wire transports**: the exact same Task and Artifact contracts run over `JSONRPC`, `HTTP+JSON`, or `GRPC`, pairing **SSE** for interactive streaming with **signed Push Notification webhooks** for multi-hour or multi-day tasks.
> - **An unsigned Agent Card is an unprotected routing table**: tampering with `/.well-known/agent-card.json` lets an attacker redirect enterprise agents and harvest tokens; A2A v1.0 supports **JWS (RFC 7515)** signatures for end-to-end card integrity and authenticity.
> - **Multi-tenant remote delegation must close both Confused Deputy and SSRF attacks**: bind OAuth 2.0 tokens tightly to audience (`aud`) and minimal `scope`, enforce tenant isolation on every Task query, and block private/metadata IPs on outbound webhook callbacks.

> [!info] Dynamic Specification Boundary
> This lesson aligns with A2A v1.0 transport bindings and enterprise security practices (checked `2026-12-04`). Pair these patterns with your organization's PKI, mTLS, and OAuth 2.0 RFC 8707 policies during security review.

## Why "HTTP 200 Works Locally" Is Nowhere Near Production-Ready

Wiring two local A2A demos takes 30 minutes. Taking that integration through an enterprise security review immediately raises four hard questions:
1. **How do we prove a cached `agent-card.json` truly originated from our partner rather than a compromised registry or proxy?**
2. **When a finance approval takes 36 hours—long after every SSE socket has dropped—how are updates delivered reliably and authentically?**
3. **How do we guarantee Tenant A can never read or cancel Tenant B's tasks via `GetTask(task_id)`?**
4. **If a malicious caller registers `http://169.254.169.254/latest/meta-data/` as a push callback URL, does our A2A server turn into an internal SSRF pivot?**

This lesson tackles A2A transport selection and all four enterprise security pillars head-on.

## Transport Bindings, Streaming, and Push Architecture

```mermaid
flowchart LR
    C["A2A Client"] --> CHOICE{"Task Horizon & Network"}
    CHOICE -- "Web / SaaS / Broad Interop" --> REST["HTTP+JSON or JSONRPC + SSE Stream"]
    CHOICE -- "High-Throughput Mesh / Strict Contracts" --> GRPC["gRPC (Protobuf + Streaming + mTLS)"]
    CHOICE -- "Hours-to-Days Async Tasks" --> PUSH["Push Notifications (Webhook + Challenge + JWKS)"]

    REST --> AUTH["OAuth 2.0 / OIDC (aud + scope + tenant Binding)"]
    GRPC --> AUTH
    PUSH --> SSRF["Outbound SSRF Guard + Tenant-Isolated Task Store"]
    AUTH --> SSRF
```

### 1. Choosing Between `JSONRPC`, `HTTP+JSON`, and `GRPC`

A2A v1.0 lets an Agent Card expose multiple endpoints under `supportedInterfaces[]` (core bindings: `"JSONRPC"`, `"GRPC"`, `"HTTP+JSON"`, plus custom absolute URI bindings):

| Binding | Wire Style | Streaming | Best Fit | Operational Caveat |
| --- | --- | --- | --- | --- |
| **`JSONRPC`** | JSON-RPC 2.0 over HTTPS (single `POST` endpoint) | SSE (`text/event-stream`) | Shared stack with MCP; uniform RPC methods (`SendMessage`, `GetTask`, `CancelTask`) | Path-based gateway rate limiting is coarser; inspect RPC method or custom headers |
| **`HTTP+JSON`** | Resource-oriented REST (`POST /v1/message:send`, `GET /v1/tasks/{id}`) | SSE (`text/event-stream`) | Traditional API gateways, WAFs, and OpenAPI governance | Map status codes and structured error payloads strictly |
| **`GRPC`** | HTTP/2 + binary Protobuf contracts | Native gRPC server streaming | High-throughput internal meshes, binary `raw` payloads, Istio/Envoy mTLS | Requires Envoy / gRPC-Web proxy for direct browser access |

### 2. SSE Recovery vs. Push Notification Safety

- **SSE (seconds to minutes)**: stream `TaskStatusUpdateEvent` and `TaskArtifactUpdateEvent`. On socket drops, reconnect via `SubscribeToTask` or poll `GetTask`—never blindly re-send `SendMessage`, which creates duplicate tasks.
- **Push Notifications (hours to days)**: register an HTTPS `PushNotificationConfig` guarded by three checks:
  1. **Outbound SSRF defense**: resolve DNS and reject all private, loopback, link-local (`169.254.169.254`), multicast, and reserved IP ranges, while pinning the validated IP to prevent DNS rebinding.
  2. **Ownership challenge**: send a lightweight challenge probe carrying a `validationToken` before activating delivery.
  3. **Signed deliveries**: authenticate every webhook POST using signed JWT/HMAC tokens verifiable via JWKS and deduplicate deliveries idempotently.

## Four Pillars of A2A Enterprise Security

### Pillar 1: Signed Agent Cards via JWS (RFC 7515)

A2A v1.0 supports `signatures[]` on Agent Cards using JWS over canonicalized JSON (JCS, RFC 8785):

```mermaid
sequenceDiagram
    participant P as Remote Agent Publisher
    participant C as A2A Client
    participant K as Trusted JWKS / Enterprise PKI

    P->>P: Sign canonical Agent Card payload with private key (signatures[])
    C->>P: GET /.well-known/agent-card.json (HTTPS)
    P-->>C: Return Agent Card with signatures[]
    C->>K: Fetch pinned public key by kid
    C->>C: Verify JWS + confirm endpoint domain ownership + protocolVersion == "1.0"
    Note over C: Verification fails -> abort immediately; send zero data or tokens!
```

HTTPS alone protects only the last transport hop. Once Agent Cards are cached in enterprise registries or mirrored across hubs, **JWS object-level signatures** ensure a tampered `url` or forged skill list fails verification immediately.

### Pillar 2: Public Card vs. Authenticated Extended Agent Card

Sensitive internal skills (like `export_payroll_ledger`) should never appear on an anonymous `/.well-known/agent-card.json`. Publish a minimal public card declaring `securitySchemes` and `capabilities.extendedAgentCard: true`, then serve the full role-scoped Extended Agent Card only after OAuth authentication.

### Pillar 3: OAuth 2.0 Least Privilege & Audience Binding

Declare `securitySchemes` (OpenAPI 3.2 style) on the Agent Card and enforce three hard rules:
1. **Strict `aud` validation (RFC 8707)**: a token minted for the Logistics Agent must be rejected if replayed against your Billing Agent.
2. **Token Exchange (RFC 8693), never raw token forwarding**: when `Agent A` acts on a user's behalf to call `Agent B`, exchange the user token for a short-lived, audience-restricted, minimal-scope token carrying an `act` (actor chain) claim.
3. **Zero secrets in prompts**: inject OAuth headers solely in deterministic transport middleware, never inside LLM context windows.

### Pillar 4: Multi-Tenant Isolation

Match the `tenant` declared in `supportedInterfaces[]` against the verified JWT's `tid` claim **and** bind every Task, Context, and Artifact lookup with `WHERE tenant_id = :authenticated_tenant` at the storage layer to make cross-tenant IDOR impossible.

## Practical Code: Push Webhook SSRF Guard & Multi-Tenant Authorization Check

```python
import ipaddress
import socket
from dataclasses import dataclass
from urllib.parse import urlparse


class SecurityPolicyError(PermissionError):
    """Raised when an A2A transport, tenant, or webhook security check fails."""


def validate_push_webhook_url(url: str, *, allowed_hosts: set[str] | None = None) -> None:
    """Defends A2A Push Notification registration against outbound SSRF attacks."""
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise SecurityPolicyError("Push notification callback must use an absolute HTTPS URL")
    if parsed.username or parsed.password:
        raise SecurityPolicyError("Embedded credentials in callback URL are forbidden")

    host = parsed.hostname.lower()
    if allowed_hosts is not None and host not in allowed_hosts:
        raise SecurityPolicyError(f"Callback host {host!r} is not in the enterprise allowlist")

    try:
        addr_infos = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise SecurityPolicyError(f"Cannot resolve callback host {host!r}") from exc

    for info in addr_infos:
        ip = ipaddress.ip_address(info[4][0])
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            raise SecurityPolicyError(f"SSRF blocked: callback host {host!r} resolves to non-public IP {ip}")


@dataclass(frozen=True)
class VerifiedCaller:
    subject: str
    tenant_id: str
    scopes: frozenset[str]
    audience: str


def authorize_a2a_task_access(
    caller: VerifiedCaller,
    *,
    expected_audience: str,
    route_tenant: str,
    required_scope: str,
    task_owner_tenant: str,
) -> None:
    """Enforces audience, multi-tenant isolation, and minimal OAuth scope together."""
    if caller.audience != expected_audience:
        raise SecurityPolicyError("Token audience mismatch (potential token replay / confused deputy)")
    if caller.tenant_id != route_tenant or caller.tenant_id != task_owner_tenant:
        raise SecurityPolicyError("Cross-tenant task access denied")
    if required_scope not in caller.scopes:
        raise SecurityPolicyError(f"Missing required OAuth scope: {required_scope}")
```

> [!warning] Closing the DNS-Rebinding TOCTOU Window
> In production egress proxies, pin the validated public IP directly on the outbound TCP connection (preserving the original `Host` header and TLS SNI) so an attacker using a `TTL=0` DNS record cannot swap the resolved address to `169.254.169.254` between validation and POST delivery.

### Cross-Platform SSRF IP-Filter Sanity Check

```bash
# macOS / Linux (Bash)
python3 -B -c "
import ipaddress
for candidate in ('127.0.0.1', '169.254.169.254', '10.0.0.5', '::1', '93.184.216.34'):
    ip = ipaddress.ip_address(candidate)
    blocked = ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved
    print(f'{candidate:16s} -> blocked={blocked}')
"
```

```powershell
# Windows (PowerShell)
python -B -c "
import ipaddress
for candidate in ('127.0.0.1', '169.254.169.254', '10.0.0.5', '::1', '93.184.216.34'):
    ip = ipaddress.ip_address(candidate)
    blocked = ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved
    print(f'{candidate:16s} -> blocked={blocked}')
"
```

## Enterprise A2A Security Checklist

| Layer | Minimum Production Standard | Common Oversight |
| --- | --- | --- |
| **Discovery** | HTTPS + JWS Agent Card signature check + pinned publisher JWKS | Blindly trusting unsigned JSON fetched from dynamic URLs |
| **Auth & Delegation** | OAuth 2.0 / OIDC (`iss`/`aud`/`exp`/`scope`) + RFC 8693 Token Exchange | Forwarding raw user access tokens straight to third-party agents |
| **Multi-Tenancy** | Align JWT `tid`, route `tenant`, and DB `WHERE tenant_id = ?` | Relying solely on random UUIDs to protect `task_id` endpoints |
| **Push Callbacks** | HTTPS-only + host allowlist + private/metadata IP blocking + IP pinning | Letting callers supply arbitrary unvalidated webhook URLs |
| **Payload Hygiene** | Reject duplicate JSON keys, reject `NaN`/`Infinity`, cap `raw` Base64 size | Unbounded Base64 payloads enabling trivial memory-exhaustion DoS |

## Self-Check

1. When your internal lead agent calls a third-party vendor's A2A agent on behalf of a logged-in employee, why is forwarding the employee's original OAuth access token dangerous, and what standard replaces it?

<details>
<summary>Show Reference Answer & Explanation</summary>

Forwarding a broad internal access token creates a textbook **Confused Deputy / token-replay vulnerability**: the external vendor can replay that token against your internal HR, CRM, or billing services impersonating the employee.

- Use **OAuth 2.0 Token Exchange (RFC 8693)** with **Resource Indicators (RFC 8707)** to mint a short-lived delegated token scoped strictly to `aud = <vendor_agent_uri>`, minimal `scope`, and an `act` actor-chain claim for full auditability.

</details>

2. If `/.well-known/agent-card.json` is already fetched over HTTPS, why does A2A v1.0 still support JWS (RFC 7515) signatures inside the Agent Card?

<details>
<summary>Show Reference Answer & Explanation</summary>

TLS protects only a single network hop. In real enterprises, Agent Cards are cached, mirrored, and redistributed through internal directories, catalogs, and CI pipelines. Object-level JWS signatures bind integrity and publisher identity directly to the card payload so any downstream tampering with endpoints or skills fails verification regardless of how the card was distributed.

</details>

3. If your multi-tenant A2A server generates cryptographically random 256-bit `task_id` values via `secrets.token_urlsafe(32)`, do you still need `WHERE tenant_id = :caller_tenant` on every `GetTask` and `CancelTask` query? Why?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Absolutely yes.** Relying on unguessable IDs for access control is security by obscurity. Task IDs routinely leak via logs, support screenshots, URLs, and traces. Enforcing `tenant_id` predicates derived from the verified OAuth token on every read and write ensures a leaked ID can never expose or cancel another tenant's work.

</details>

## References

- A2A Protocol Specification v1.0 — Transports, Security & Signed Agent Cards: https://a2a-protocol.org/latest/specification/
- RFC 7515, *JSON Web Signature (JWS)*: https://datatracker.ietf.org/doc/html/rfc7515
- RFC 8693, *OAuth 2.0 Token Exchange*: https://datatracker.ietf.org/doc/html/rfc8693
- RFC 8707, *Resource Indicators for OAuth 2.0*: https://datatracker.ietf.org/doc/html/rfc8707
- OWASP Cheat Sheet Series, *SSRF Prevention*: https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
