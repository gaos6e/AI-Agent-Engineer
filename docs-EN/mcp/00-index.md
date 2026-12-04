---
title: "Model Context Protocol (MCP 2026)"
aliases:
  - Model Context Protocol
  - MCP
tags:
  - AI-Agent-Engineer
  - MCP
  - open-protocols
  - learning-path
difficulty: intermediate
estimated_hours: "12-16"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: mcp
ai_learning_domain: agent-architecture
ai_learning_catalog_order: 3400
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 360
ai_learning_track_agent_app_kind: recommended
ai_learning_track_rag_order: 380
ai_learning_track_rag_kind: optional
ai_learning_track_agent_platform_order: 360
ai_learning_track_agent_platform_kind: recommended
lang: en
translation_key: MCP/00-目录.md
translation_source_hash: 56cc1b28e8758cae7251bd349d0b2da819f18bb6b1be931f4d689d4bb65e7386
translation_route: zh-CN/MCP/00-目录
translation_default_route: zh-CN/MCP/00-目录
---

# Model Context Protocol (MCP 2026)

> [!abstract] Core Mental Model
> - **MCP is the standardized integration bus for agents, not the planner itself**: it decouples hosts, clients, and external capability servers behind a uniform JSON-RPC contract so N applications and M enterprise backends never collapse into N-by-M glue code.
> - **The 2026 architectural inflection — Stateless Core plus Formal Extensions**: the released `2026-07-28` specification removes the mandatory connection-level handshake and `Mcp-Session-Id`, introducing self-describing `_meta` requests, header-based gateway routing (`Mcp-Method` / `Mcp-Name`), and cacheable lists (`ttlMs`), while moving interactive UIs (MCP Apps) and long-running workflows (MCP Tasks) into formal opt-in extensions.
> - **Capability negotiation is not authorization**: in both the `2026-07-28` stateless core and the `2025-11-25` stateful compatibility baseline, a declared capability only proves wire syntax support—never user consent, valid token audience, or trustworthy server content.

## Why This Course Determines Whether Your Tool Ecosystem Scales

When a team owns one agent and three internal helper functions, dropping a few `@tool` decorators in Python is fast and painless. The moment your footprint grows—an IDE coding assistant, a web support agent, a CI incident triager, and a Slack bot all needing Git, Jira, read-only PostgreSQL analytics, object storage, and an internal wiki—in-process wiring breaks down fast. Every schema change forces updates across four apps, and every backend team reinvents auth, validation, error semantics, and audit logging.

Model Context Protocol (MCP) standardizes that exact **cross-process, cross-product, and cross-organization capability boundary**. By the end of this course, you will move far beyond copying a JSON snippet into a desktop config file and be able to:

- Draw crisp trust and responsibility boundaries across Host, Client, L7 API Gateway, and MCP Server;
- Engineer production services on the **`2026-07-28` Stateless Protocol Core** (self-describing `_meta`, optional `server/discover`, `Mcp-Method`/`Mcp-Name` gateway routing, `ttlMs` list caching) while maintaining safe dual-track compatibility with **`2025-11-25` Stateful Streamable HTTP** servers;
- Choose cleanly among Tools, Resources, Prompts, Roots, Sampling, and Elicitation with strict machine-verifiable schemas;
- Ship **Formal Extensions** safely, including **MCP Apps (`io.modelcontextprotocol/ui`)** and **MCP Tasks (`io.modelcontextprotocol/tasks`)** with mandatory graceful fallback;
- Run and extend two zero-dependency Python verification suites (an offline protocol contract validator and a live loopback Streamable HTTP + OAuth resource-boundary harness).

## Course Architecture Overview

```mermaid
flowchart LR
    U["User / Interactive UI"] --> H["Host (AI App / IDE / Runtime)"]
    H --> C1["MCP Client A (Local Subprocess)"]
    H --> C2["MCP Client B (Remote HTTP)"]
    C1 -->|"stdio (newline-delimited JSON-RPC)"| S1["Local MCP Server (Files / Git)"]
    C2 -->|"HTTPS POST + Mcp-Method / Mcp-Name + Bearer"| GW["L7 API Gateway (Routing / Rate Limits / OAuth)"]
    GW -->|"Standard Round-Robin LB (2026-07-28 Stateless Core)"| S2["Stateless MCP Server Fleet"]
    S2 -->|"Opt-in Extension: io.modelcontextprotocol/ui"| APP["MCP Apps (ui:// Sandboxed iframe)"]
    S2 -->|"Opt-in Extension: io.modelcontextprotocol/tasks"| TASK["Durable MCP Tasks Store"]
    S2 -->|"Separate Downstream Credential (No Token Passthrough)"| API["Enterprise Downstream API / DB"]
```

## The 2026 Protocol Shift: `2025-11-25` vs. `2026-07-28`

Released in July 2026, **MCP `2026-07-28`** is the most significant cloud-native redesign in the protocol's history. Production teams in late 2026 routinely operate both modern stateless services and legacy `2025-11-25` integrations, so this curriculum teaches both baselines side by side:

| Architectural Dimension | `2025-11-25` (Stateful Compatibility Baseline) | `2026-07-28` (Cloud-Native Stateless Core) | Production Impact |
| --- | --- | --- | --- |
| Connection & Sessions | Mandatory 3-step `initialize` handshake + `Mcp-Session-Id` | Mandatory handshake & `Mcp-Session-Id` removed; self-describing `_meta` | Eliminates sticky sessions; works natively with round-robin LBs & serverless |
| Capability Discovery | Exchanged only inside `initialize` response | Optional `server/discover` + per-request `_meta` capabilities | Cuts cold-start RTTs and removes re-handshake failures on pod restarts |
| Gateway Routing & Audit | Proxies must parse JSON-RPC body to inspect method/tool | Promoted HTTP headers `Mcp-Method` and `Mcp-Name` | Envoy/Nginx/Kong route, throttle, and log at L7 without body deserialization |
| List Refresh & Caching | Relies on `listChanged` push or blind polling | Cacheable lists with explicit `ttlMs` response metadata | Slashes discovery load at scale and prevents unnecessary context churn |
| Interactive UI | Outside core spec; vendor-specific renderers | Formal extension `io.modelcontextprotocol/ui` (`ui://` sandboxed iframe) | Inline charts/forms with bidirectional tool bridge + mandatory text fallback |
| Long-Running & HITL | Experimental core Tasks (wire-incompatible with 2026) | Formal extension `io.modelcontextprotocol/tasks` (`tasks/get`, `tasks/update`, `tasks/cancel`) | Survives network drops and pod hops with durable mid-flight HITL input |

> [!tip] Version Scope of the Bundled Offline Labs
> The two runnable zero-dependency Python labs included in this course (Lesson 06 offline message validator and Lesson 08 loopback Streamable HTTP + OAuth boundary) intentionally test the **`2025-11-25` stateful wire compatibility subset** with strict regression gates. Lessons 01–05 and 07 cover the full `2026-07-28` stateless core, header routing, and formal extensions, and both lab lessons document exact migration deltas to `2026-07-28`.

## Where This Course Fits and Suggested Background

This course sits in the **Agent Runtime & Open Protocols** domain of the [[all-of-ai|Full Learning Roadmap]]. It has no hard prerequisites, though the following background accelerates your progress:

- [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]]: HTTP semantics, status codes, bearer tokens, timeouts, retries, and idempotency;
- [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]]: strict JSON parsing and JSON Schema validation;
- [[tool-calling/00-index|Tool Calling and ACI Tool Design]]: how models pick tools and how hosts validate and dispatch calls before crossing a process boundary.

Natural next steps after MCP:

- [[agent-core/00-index|Agent Core Runtime]]: integrate MCP capabilities into bounded, checkpointed execution loops;
- [[agent-skills/00-index|Agent Skills and Procedural Knowledge]]: MCP defines *which external tools and context exist*; Agent Skills package *how a team reliably orchestrates them*;
- [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]]: contrast MCP (Agent-to-Tool/Context) with A2A (Agent-to-Agent) and AG-UI (Agent-to-Frontend streaming state);
- [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]] and [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]: harden zero-trust controls and end-to-end trace correlation.

## Recommended Learning Path

| Order | Lesson | Core Engineering Question | Completion Evidence |
| --- | --- | --- | --- |
| 1 | [[mcp/learning-path/01-architecture-and-roles\|01 · Architecture and Roles]] | What do Host, Client, Gateway, and Server own, and why go stateless in 2026? | Multi-server trust topology and data- vs. transport-layer triage |
| 2 | [[mcp/learning-path/02-primitives-and-tool-contracts\|02 · Primitives and Tool Contracts]] | When to pick Tools, Resources, Prompts, Roots, Sampling, Elicitation, and `ttlMs`? | Machine-checked `inputSchema`/`outputSchema` and two-layer error design |
| 3 | [[mcp/learning-path/03-lifecycle-capability-negotiation-and-transports\|03 · Lifecycle, Capability Negotiation, and Transports]] | How do `2026-07-28` self-describing requests & header routing compare to `2025-11-25`? | Dual-version dispatcher logic plus `stdio` and Streamable HTTP triage |
| 4 | [[mcp/learning-path/04-authorization-and-security-boundaries\|04 · Authorization and Security Boundaries]] | How do you stop token passthrough, confused deputy, header/body desync, SSRF, and injection? | Threat model with prevention, detection, and recovery controls |
| 5 | [[mcp/learning-path/05-inspector-debugging-and-versioning\|05 · Inspector, Debugging, and Versioning]] | How do you isolate bugs across seven layers without leaking secrets in logs? | Four-dimensional version ledger and allowlisted audit logging |
| 6 | [[mcp/learning-path/06-project-offline-mcp-message-validation\|06 · Project: Offline MCP Message Validation]] | How do you turn protocol invariants into zero-network regression gates? | 54 cases and 108 tests passing under all four strict Python modes |
| 7 | [[mcp/learning-path/07-frontier-extensions-apps-and-version-compatibility\|07 · Deep Dive: Formal Extensions, MCP Apps, and MCP Tasks]] | How do you ship `io.modelcontextprotocol/ui` and durable `tasks` with safe fallback? | Compatibility matrix plus dual-track Tasks migration guard |
| 8 | [[mcp/learning-path/08-project-loopback-streamable-http-and-oauth-resource-boundaries\|08 · Project: Loopback Streamable HTTP and OAuth Boundaries]] | How do you verify Origin, 401/403, PRM shape, SSE, and revocation on real HTTP? | CLI `PASS`/`BLOCK` and 80 tests passing under all four strict Python modes |

Plan for **12–16 hours**: 45–75 minutes per conceptual lesson (01–05, 07) and 2–3 hours per hands-on lab (06, 08).

## Hands-On Labs

Both runnable projects rely strictly on the Python 3 standard library and live under `content/example-resources/en/mcp/examples/`.

### Lab 1: Offline MCP Message Contract Validator (`2025-11-25` Compatibility Subset)

Covers 54 data-driven cases (16 positive passes, 38 expected negative rejections) and 108 automated tests.

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/en/mcp"
python3 -B examples/validate_mcp_messages.py
python3 -B examples/test_validate_mcp_messages.py
python3 -B -O -W error examples/test_validate_mcp_messages.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/en/mcp"
python -B .\examples\validate_mcp_messages.py
python -B .\examples\test_validate_mcp_messages.py
python -B -O -W error .\examples\test_validate_mcp_messages.py
Pop-Location
```

### Lab 2: Loopback Streamable HTTP and OAuth Resource Boundaries

Executes real HTTP POST / GET / DELETE round trips on `127.0.0.1` verifying JSON/SSE dual paths, `Origin` filtering, session ownership, and RFC 8707 / PRM resource rules (80 regression tests).

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/en/mcp"
python3 -B examples/streamable_http/loopback_mcp_http.py demo
python3 -B examples/streamable_http/loopback_mcp_http.py attack
python3 -B -O -W error examples/streamable_http/test_loopback_mcp_http.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/en/mcp"
python -B .\examples\streamable_http\loopback_mcp_http.py demo
python -B .\examples\streamable_http\loopback_mcp_http.py attack
python -B -O -W error .\examples\streamable_http\test_loopback_mcp_http.py
Pop-Location
```

> [!warning] Scope of the Hands-On Labs
> Lab 2 runs real loopback HTTP traffic, but evaluates tokens through an in-memory offline policy fixture rather than a live OAuth authorization server, PKCE flow, JWKS verifier, or HTTPS TLS stack. Its `http://127.0.0.1` resource URI exercises metadata structure and control flow without claiming production RFC 9728 HTTPS compliance.

## Mastery Checklist

- [ ] Explain why `2026-07-28` removes mandatory `initialize` and `Mcp-Session-Id`, and how self-describing `_meta` unlocks horizontal scaling.
- [ ] Show how `Mcp-Method` and `Mcp-Name` enable zero-body-parsing gateway routing while explaining why servers must still reject header/body desync.
- [ ] Select cleanly among Tools, Resources, Prompts, Roots, Sampling, Elicitation, MCP Apps, and MCP Tasks for realistic product requirements.
- [ ] Distinguish JSON-RPC protocol errors from `isError: true` tool execution errors and write strict `inputSchema`/`outputSchema` definitions.
- [ ] Explain why token passthrough is prohibited, how RFC 8707 locks token audience, and why Form vs. URL Elicitation enforces a hard secret boundary.
- [ ] Design opt-in negotiation and fallback paths for `io.modelcontextprotocol/ui` and `io.modelcontextprotocol/tasks`.
- [ ] Run both labs under `-O -W error` and articulate the exact boundary between offline contract suites and production OAuth/SDK interoperability testing.

## Verified References

All references below are primary specifications or RFCs verified on `2026-12-04`.

| Topic | Source |
| --- | --- |
| Architecture Overview | [Model Context Protocol Documentation](https://modelcontextprotocol.io/docs/learn/architecture) |
| 2026 Specification | [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28) |
| 2025 Compatibility Baseline | [MCP 2025-11-25 Specification](https://modelcontextprotocol.io/specification/2025-11-25) |
| Extensions, Apps, and Tasks | [MCP Extensions Overview](https://modelcontextprotocol.io/extensions/overview), [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview), [MCP Tasks Extension](https://modelcontextprotocol.io/extensions/tasks/overview) |
| Authorization & Security | [MCP Authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization), [Security Best Practices](https://modelcontextprotocol.io/docs/tutorials/security/security_best_practices), [RFC 8707](https://www.rfc-editor.org/rfc/rfc8707.html), [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html) |
| Tooling & Wire Format | [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector), [JSON-RPC 2.0 Specification](https://www.jsonrpc.org/specification) |
