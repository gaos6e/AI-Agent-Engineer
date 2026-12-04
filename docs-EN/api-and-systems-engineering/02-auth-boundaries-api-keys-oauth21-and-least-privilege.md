---
title: "Auth Boundaries: API Keys, OAuth 2.1, and Least Privilege"
tags:
  - AI-Agent-Engineer
  - authentication
  - authorization
  - oauth21
  - security
  - least-privilege
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: API与系统工程/02-认证鉴权边界-API-Key、OAuth-2.1与最小权限.md
translation_source_hash: 200636e445777b3a6cd097cccea19e92147794312e4d6dca72ac470665271ca6
translation_route: zh-CN/API与系统工程/02-认证鉴权边界-API-Key、OAuth-2.1与最小权限
translation_default_route: zh-CN/API与系统工程/02-认证鉴权边界-API-Key、OAuth-2.1与最小权限
---

# Auth Boundaries: API Keys, OAuth 2.1, and Least Privilege

> [!abstract] Core Mental Model
> - **Authentication (AuthN) proves *who you are*; Authorization (AuthZ) restricts *what you may touch right now***: The deadliest anti-pattern in agent engineering is handing an agent a static admin API key with org-wide write permissions, turning a single prompt injection into full data exfiltration.
> - **The Confused Deputy is the #1 authorization bug in agent systems**: Even when a user may only read their own department's tickets, an agent backend querying with its own superuser service account without intersecting user entitlements lets malicious documents escalate privileges effortlessly.
> - **OAuth 2.1 + PKCE + Audience Binding (RFC 8707 Resource Indicators) defines the modern tool & MCP boundary**: Use short-lived tokens, narrow `scope`s, strict `aud` validation, and strictly forbid naive Token Passthrough across services.

## Problem & Intuition: Why Agents Amplify Privilege Escalation

In a traditional backend, control flow is frozen at compile time: `/api/me/orders` always runs `SELECT * FROM orders WHERE user_id = :current_user`. Even if the database pool holds wide permissions, a caller cannot suddenly instruct the endpoint to run `DELETE FROM invoices`.

In an AI agent, **part of control flow is delegated to a probabilistic model** whose context mixes three distinct trust tiers:
- System instructions (trusted)
- The signed-in end user's prompt (semi-trusted, bounded by that user's permissions)
- Retrieved web pages, emails, tickets, or RAG snippets (**completely untrusted**)

Two failure patterns follow predictably:

1. **God-Mode Static API Keys**: To move fast, a team drops a non-expiring GitHub org-admin token or workspace-wide Slack token into the agent's environment. One day the agent summarizes a public issue containing an indirect prompt injection—and opens a pull request leaking internal config files.
2. **Token Passthrough & Cross-Service Replay**: A gateway receives an end-user Bearer token, skips checking its audience (`aud`), and forwards the raw token straight to multiple internal tool servers. If any downstream plugin is compromised or logs headers carelessly, that token can now access unrelated high-value APIs (email, payroll, cloud admin) the user never granted to the agent.

**Core rule: The LLM must never hold, see, or choose credentials! A deterministic runtime (harness/gateway) injects credentials bounded to the exact intersection of *User Permissions ∩ Agent Scopes*.**

## Architecture & Mechanism: Credential Isolation and OAuth 2.1 Flow

```mermaid
sequenceDiagram
    participant U as End User
    participant A as Agent Runtime (Never Exposes Token to LLM)
    participant AS as OAuth 2.1 Authorization Server
    participant R as Protected Tool / MCP Resource Server

    U->>A: Submit Task (Authenticated User Session)
    A->>AS: Auth Code + PKCE (S256) + resource=https://mcp.tools.internal + scope=notes:read
    AS-->>U: Display Minimal-Scope Consent Screen
    U-->>AS: Approve Narrow Scope
    AS-->>A: Short-Lived Access Token (TTL 15m, aud=mcp.tools.internal, scope=notes:read)
    A->>R: Call Tool with Bearer Token (LLM Emits Args Only)
    R->>R: Verify Signature, exp, aud == Own URI, scope includes notes:read
    R-->>A: Return Minimal User-Entitled Result Slice
```

### Four Security Pillars of OAuth 2.1 and Modern MCP Auth

Compared with legacy OAuth 2.0, **OAuth 2.1** (the authorization foundation of 2025–2026 MCP servers) locks down four critical boundaries:

1. **Mandatory PKCE (S256)**: Drops the unsafe Implicit and Resource Owner Password grants. The client generates a high-entropy `code_verifier`, sends only its SHA-256 `code_challenge` upfront, and proves possession when exchanging the authorization code—blocking local code-interception attacks.
2. **Audience Binding (RFC 8707 Resource Indicators / `aud` verification)**: The client declares the target resource URI (`resource=https://api.notes.internal`), and the resource server **strictly checks that `aud` matches itself**. That stops cross-service replay and Token Passthrough cold.
3. **Short Lifetimes + Granular `scope`s**: Keep access-token TTLs in the 5–15 minute range and split read vs. write scopes (`docs:read` vs. `docs:write`, `email:draft` vs. `email:send`). Never grant write scopes to a read-only research agent.
4. **Never place credentials in URLs, model prompts, or plain logs**: RFC 6750 and OAuth 2.1 forbid passing `?access_token=...` in query strings—URLs end up verbatim in proxy logs, error trackers, and browser histories. Just like [[api-and-systems-engineering/examples/reliable_client.py|reliable_client.py]], reject any `base_url` with embedded `user:pass@` credentials at client initialization.

## Engineering Practice: Before vs. After Credential & Scope Enforcement

### Before: Admin Key in URL + Unredacted Debug Logs + Zero Audience Check

```python
import os
import requests

# Before: Three critical vulnerabilities — god-mode key, secret in URL, secret logged to stdout
ADMIN_TOKEN = os.environ.get("SUPER_ADMIN_API_KEY", "")

def call_tool_naive(endpoint: str, query: str) -> dict:
    url = f"{endpoint}?api_key={ADMIN_TOKEN}&q={query}"  # Hazard: leaks key to proxy logs!
    print(f"DEBUG requesting: {url}")                   # Hazard: leaks key to stdout/log shipper!
    return requests.get(url, timeout=10).json()         # Hazard: no user-entitlement intersection
```

### After: Deterministic Token Guard + Header Redaction + Entitlement Intersection

```python
from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from base64 import urlsafe_b64encode
from dataclasses import dataclass
from urllib.parse import urlsplit


@dataclass(frozen=True)
class TokenClaims:
    subject: str          # End-user ID
    audience: str         # RFC 8707 target resource URI, e.g., "https://tools.internal/notes"
    scopes: frozenset[str]
    expires_at: float     # Unix epoch seconds


@dataclass(frozen=True)
class ToolAuthorizationPolicy:
    resource_uri: str
    required_scope: str
    allow_agent_write: bool = False


def generate_pkce_pair() -> tuple[str, str]:
    """Generate a high-entropy RFC 7636 / OAuth 2.1 PKCE verifier and S256 challenge."""
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def validate_safe_base_url(base_url: str) -> str:
    """Reject embedded credentials, query strings, or non-HTTPS remote endpoints."""
    parsed = urlsplit(base_url)
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("base_url must not embed credentials")
    is_loopback = parsed.hostname in {"127.0.0.1", "localhost", "::1"}
    if parsed.scheme != "https" and not (parsed.scheme == "http" and is_loopback):
        raise ValueError("non-loopback endpoints must use https://")
    if parsed.query or parsed.fragment:
        raise ValueError("base_url must not carry query or fragment")
    return base_url.rstrip("/")


def authorize_tool_call(
    claims: TokenClaims,
    policy: ToolAuthorizationPolicy,
    *,
    user_entitled_scopes: frozenset[str],
    now: float | None = None,
) -> None:
    """Resource-server guard enforcing expiry, exact audience match, and user ∩ token intersection."""
    current_ts = time.time() if now is None else now
    if current_ts >= claims.expires_at:
        raise PermissionError("token_expired")
    # Constant-time comparison blocks timing side channels; exact aud match blocks Token Passthrough
    if not hmac.compare_digest(claims.audience, policy.resource_uri):
        raise PermissionError("audience_mismatch")
    # Intersection: a token can never elevate above the signed-in user's live entitlements
    effective_scopes = claims.scopes & user_entitled_scopes
    if policy.required_scope not in effective_scopes:
        raise PermissionError(f"missing_scope:{policy.required_scope}")


def redact_headers(headers: dict[str, str]) -> dict[str, str]:
    """Scrub sensitive auth headers before structured logging or telemetry export."""
    sensitive = {"authorization", "proxy-authorization", "x-api-key", "cookie", "set-cookie"}
    return {
        k: ("[REDACTED]" if k.lower() in sensitive else v)
        for k, v in headers.items()
    }


if __name__ == "__main__":
    verifier, challenge = generate_pkce_pair()
    print("PKCE challenge length:", len(challenge), "| verifier entropy ok:", len(verifier) >= 43)

    policy = ToolAuthorizationPolicy(
        resource_uri="https://tools.internal/notes",
        required_scope="notes:read",
    )
    claims = TokenClaims(
        subject="user-42",
        audience="https://tools.internal/notes",
        scopes=frozenset({"notes:read"}),
        expires_at=time.time() + 600,
    )
    authorize_tool_call(claims, policy, user_entitled_scopes=frozenset({"notes:read", "notes:write"}))
    print("Authorization passed!")
    print("Safe log headers:", redact_headers({"Authorization": "Bearer YOUR_TOKEN", "X-Request-Id": "req-1"}))
```

### Safe Cross-Platform Environment Injection (Never Commit Secrets)

**Bash (macOS / Linux):**

```bash
# Inject per-session from a secret manager; never hardcode in source files
export LLM_API_KEY="YOUR_API_KEY"
# Verify presence without echoing the secret value to terminal or CI logs
python3 -c 'import os; print("key set:", bool(os.environ.get("LLM_API_KEY")))'
```

**PowerShell (Windows):**

```powershell
# Scope to the current process session only
$env:LLM_API_KEY = "YOUR_API_KEY"
# Verify presence without printing the secret
python -c "import os; print('key set:', bool(os.environ.get('LLM_API_KEY')))"
```

> [!info] Evolving Specification Boundary
> OAuth 2.1 (IETF draft) and MCP authorization specs (building on OAuth 2.1, PKCE, RFC 8707 Resource Indicators, and RFC 9728 Protected Resource Metadata) continue evolving in 2026. Before shipping remote MCP auth, verify current details in [[mcp/00-index|Model Context Protocol (MCP 2026)]] and the latest upstream spec.

## Engineering Tradeoffs and Common Pitfalls

| Credential Pattern | Best Fit | Strengths | Key Risks & Mitigations |
| --- | --- | --- | --- |
| Static server-side API Key | Server-to-LLM-provider billing calls (OpenAI, Anthropic, Gemini) | Simple integration, zero interactive redirect | Exposure grants full project quota; keep behind a server gateway, split keys per environment, enforce spend caps, rotate regularly—never ship in browsers |
| Short-lived OAuth 2.1 Access Token (delegated user) | Agent acting on a user's behalf across email, docs, tickets, remote MCP tools | Granular `scope`, auditable per-user identity, short TTL | Requires refresh/revocation handling; resource servers must verify JWT signatures (JWKS rotation) and exact `aud` |
| Short-lived Workload Identity (OIDC / mTLS) | Agent workers connecting to internal DBs, vector stores, object storage | Zero long-lived static secrets; automated rotation | Requires cloud IAM / Kubernetes / SPIFFE platform setup |

**Three recurring production pitfalls:**

1. **Parsing a JWT without verifying its signature or pinning `alg`**: Never call `jwt.decode(..., verify=False)` or permit `alg: "none"`. Always use a vetted library (`PyJWT`, `authlib`), allowlist explicit algorithms (`["RS256", "ES256"]`), and validate `exp`, `iss`, `aud`, and `nbf`.
2. **Comparing static webhook signatures or keys with `==`**: Standard string equality short-circuits on the first mismatched byte, leaking timing information. Always use `hmac.compare_digest(a, b)`.
3. **Embedding LLM API keys in frontend JavaScript or mobile bundles**: Anything shipped to a client device is public within seconds. Authenticate users to your own backend gateway, enforce quotas there, and proxy provider calls server-side.

## Self-Check

1. **What is the Confused Deputy vulnerability, why are internal enterprise agents uniquely exposed to it, and how do you eliminate it architecturally?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A Confused Deputy occurs when a privileged component (an agent's tool backend) is tricked by a lower-privilege caller or untrusted input into exercising its own elevated privileges. For instance, if a ticket-search tool queries a database with a service-wide admin credential instead of enforcing the signed-in user's ACLs, an indirect prompt injection inside one public ticket can exfiltrate confidential executive records. Eliminate it by: (1) propagating verified user identity and applying row-level/ACL filters inside every tool; (2) enforcing the intersection of *User Entitlements ∩ Agent Narrow Scopes*; and (3) gating sensitive writes behind explicit human approval.

</details>

2. **Why do OAuth 2.1 and MCP 2026 forbid naive Token Passthrough and mandate strict `aud` (Audience) validation?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Forwarding an incoming user access token blindly to downstream services breaks least privilege in two ways: (1) downstream Service B cannot tell whether the user intended to grant Gateway A access to B, undermining consent and audit boundaries; and (2) any compromised low-trust tool plugin receiving a broad, un-scoped token can replay it directly against unrelated high-value APIs (mail, payroll, cloud admin). Binding every token to a specific target `resource` URI and verifying `aud == self_uri` (or using RFC 8693 Token Exchange to mint a narrower downstream token) strictly contains the blast radius.

</details>

3. **In a code review, you spot `base_url = "https://bot:secretpass@api.internal/v1"` and another call passing `?token=...`. Explain the concrete risks of both and how to remediate them.**

<details>
<summary>Show Reference Answer & Explanation</summary>

Both embed secrets inside URLs, which are routinely recorded verbatim in reverse-proxy access logs, APM traces, exception messages, and `Referer` headers—turning routine debugging into credential leakage. Remediate by rejecting any `base_url` containing `username`, `password`, or `query` at initialization (as `reliable_client.py` does), transmitting tokens exclusively in `Authorization: Bearer <token>` headers over HTTPS, and stripping sensitive headers via `redact_headers` before logging.

</details>

## References

- [IETF Draft: The OAuth 2.1 Authorization Framework](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/) — Consolidated modern OAuth security baseline mandating PKCE and deprecating implicit flows.
- [RFC 7636: Proof Key for Code Exchange (PKCE)](https://datatracker.ietf.org/doc/html/rfc7636) — S256 proof-of-possession spec against code interception.
- [RFC 8707: Resource Indicators for OAuth 2.0](https://datatracker.ietf.org/doc/html/rfc8707) — Target audience binding (`resource` / `aud`) specification.
- [RFC 9728: OAuth 2.0 Protected Resource Metadata](https://datatracker.ietf.org/doc/html/rfc9728) — Protected resource discovery metadata used by modern MCP servers.
- [OWASP API Security Top 10](https://owasp.org/API-Security/) — Guidance on Broken Object Level Authorization (BOLA) and credential boundaries.
