---
title: "Project: Offline MCP Message Validation"
aliases:
  - MCP offline validation project
  - MCP protocol validator
tags:
  - MCP
  - project
  - testing
difficulty: intermediate
estimated_minutes: 90
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
execution_verified: 2026-12-04
lang: en
translation_key: MCP/学习路线/06-项目-离线MCP消息验证.md
translation_source_hash: 762e9660200ea090b19467e81ab9d1ccce2329bf10787708f3065dd989a6690c
translation_route: zh-CN/MCP/学习路线/06-项目-离线MCP消息验证
translation_default_route: zh-CN/MCP/学习路线/06-项目-离线MCP消息验证
---

# Project: Offline MCP Message Validation

> [!abstract] Core Mental Model
> - **Turn protocol invariants into zero-network regression gates**: using only the Python 3 standard library—no network, no API keys, no external SDK—validate strict JSON-RPC envelopes, handshake state machines, bidirectional capability gates, tool/resource contracts, and instant revocation across 54 data-driven cases and 108 automated tests.
> - **Explicit version scope**: this lab validates the **`2025-11-25` stateful compatibility subset** (`offline-mcp-teaching-profile-v2`) to build ironclad protocol instincts and protect legacy fleets; the upgrade blueprint below maps exact changes needed for **`2026-07-28` stateless core and formal extensions**.
> - **Keep wire payloads and control-plane snapshots strictly separate**: fixture fields like `transport_context` and `authorization_revision` represent trusted identity snapshots produced upstream after token verification—never copy them into live MCP JSON-RPC frames.

## Problem and Intuition: Why You Need a Zero-Network Protocol State-Machine Suite

Most teams "test" a new MCP server by wiring it to an IDE, clicking two prompts, and shipping once the happy path works. That approach collapses the first time you refactor or bump an SDK: reversed request directions (`client_to_server` sending `roots/list`), undeclared sub-capabilities (tool-enabled `sampling` without `sampling.tools`), colliding in-flight request IDs, or resource update notifications still firing after revocation all slip straight into production.

This hands-on project distills core protocol invariants into a deterministic, 0.2-second offline suite covering **54 positive and negative cases** (16 passing paths, 38 expected rejections) and **108 unit/data-driven tests** so you can observe fail-closed enforcement firsthand.

> [!warning] Scope and Boundary Disclosures
> 1. **Teaching profile, not the official conformance suite**: `offline-mcp-teaching-profile-v2` intentionally tightens rules on duplicate JSON keys, unknown top-level fields, URI/Base64 validation, and a 64 KiB content budget over the `2025-11-25` subset.
> 2. **Wire vs. control plane**: `transport_context`, `authorization_revision`, and `control_event` live outside the JSON-RPC wire format to simulate verified HTTP/OAuth identity snapshots.
> 3. **Real HTTP testing lives in Lab 2**: this lab omits sockets, SSE framing, and HTTP 401/403 status codes—those are verified on real loopback HTTP in [[mcp/learning-path/08-project-loopback-streamable-http-and-oauth-resource-boundaries|Lesson 08]].

## Architecture and Validation Pipeline

```mermaid
flowchart LR
    F["mcp-cases.json (54 Positive & Negative Cases)"] --> J["1. Strict JSON Decode (<=2MB / Depth<=64 / No Dup Keys or NaN)"]
    J --> E["2. JSON-RPC Envelope (Direction + ID Type/Value Correlation)"]
    E --> SM["3. 2025-11-25 Handshake FSM (new -> init_resp -> initialized -> ready)"]
    SM --> CAP["4. Bidirectional Capability & Sub-Capability Gates"]
    CAP --> AUTH["5. Out-of-Band Auth Snapshot (aud/resource/tenant/scope/revision)"]
    AUTH --> CON["6. Tool / Resource / Root / Sampling / Elicitation / Tasks Contracts"]
    CON --> OUT["Summary Report: 16 passed + 38 expected_failures = ok"]
```

### Project Files

| File | Role |
| --- | --- |
| [[mcp/examples/validate_mcp_messages.py\|validate_mcp_messages.py]] | Strict JSON loader, lifecycle state machine, bidirectional capability gates, contract validators, and CLI |
| [[mcp/examples/mcp-cases.json\|mcp-cases.json]] | 54 positive and negative protocol fixtures (zero live credentials or external URLs) |
| [[mcp/examples/test_validate_mcp_messages.py\|test_validate_mcp_messages.py]] | 108 automated unit and data-driven regression tests |

## Running and Verifying the Project (Bash & PowerShell)

Run the following commands from the repository root against `content/example-resources/en/mcp`:

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/en/mcp"
python3 -B examples/validate_mcp_messages.py
python3 -B examples/test_validate_mcp_messages.py
python3 -B -O examples/test_validate_mcp_messages.py
python3 -B -W error examples/test_validate_mcp_messages.py
python3 -B -O -W error examples/test_validate_mcp_messages.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/en/mcp"
python -B .\examples\validate_mcp_messages.py
python -B .\examples\test_validate_mcp_messages.py
python -B -O .\examples\test_validate_mcp_messages.py
python -B -W error .\examples\test_validate_mcp_messages.py
python -B -O -W error .\examples\test_validate_mcp_messages.py
Pop-Location
```

> [!tip] Why Run with `-B`, `-O`, and `-W error`?
> - `-B` prevents writing `__pycache__` bytecode into the workspace;
> - `-O` strips bare `assert` statements—passing under `-O` proves that no production security gate was mistakenly written as a removable `assert`;
> - `-W error` promotes any Python runtime or deprecation warning into a hard test failure.

Expected CLI summary (`expected_failures: 38` confirms all 38 negative/adversarial scenarios were rejected as designed):

```json
{
  "status": "ok",
  "profile": "offline-mcp-teaching-profile-v2",
  "protocol_version": "2025-11-25",
  "case_count": 54,
  "passed": 16,
  "expected_failures": 38
}
```

All four interpreter/warning test runs should report `Ran 108 tests ... OK`.

## Walkthrough of Key Protocol Gates

### 1. Strict JSON Parsing Eliminates Parser Ambiguity

Python's default `json.loads()` silently overwrites duplicate keys (`{"role":"user","role":"admin"}`) and permits non-standard `NaN`/`Infinity`. The validator enforces a 2 MiB size ceiling via bounded reads (`limit + 1` bytes), caps container nesting at 64 levels, and rejects duplicate keys and non-finite floats so auditing and authorization layers never disagree on what a payload says.

### 2. Bidirectional Request IDs and Atomic Consumption

Every fixture step declares an explicit wire direction (`client_to_server` or `server_to_client`):

```json
{
  "direction": "server_to_client",
  "message": {
    "jsonrpc": "2.0",
    "id": 10,
    "method": "roots/list"
  }
}
```

In-flight requests are indexed by `(direction, type(id), id)`: integer `5` differs from string `"5"`, booleans are explicitly rejected, and both peers may use `id: 5` concurrently without colliding. Crucially, **a successful Response validates against the pending method's result schema before atomically popping the pending request**, preventing a malformed frame from corrupting correlation state.

### 3. `2025-11-25` Handshake State Machine and Bidirectional Capability Gates

The FSM advances strictly through `new → waiting_for_initialize_response → waiting_for_initialized_notification → ready`. Once ready, gates reject:
- `tools/list` when the server never declared `tools`;
- tool-enabled `sampling` when the client omitted `sampling.tools`;
- URL elicitation when the client omitted `elicitation.url`;
- task-augmented `tools/call` when the server omitted `tasks.requests.tools.call`.

### 4. Resource Subscriptions and Explicit Resource Graphs

All five stable Resources methods (`list`, `templates/list`, `read`, `subscribe`, `unsubscribe`) obey three strict invariants:
- **Subscriptions activate on Response, not Request**: a failed `subscribe` creates no subscription, and a failed `unsubscribe` preserves the existing one;
- **Explicit parent-child graph**: `notifications/resources/updated` must match an active subscription or an explicitly modeled child URI—never a naive string prefix (`handbookish` is not a child of `handbook`);
- **Shared 64 KiB & 64-item budget**: prevents attackers from splitting oversized payloads into dozens of small blocks to bypass per-item checks.

### 5. Out-of-Band Authorization Revisions and Instant Revocation

Before validating each Resources frame, the runner checks `transport_context`: active token, exact audience and RFC 8707 `resource` match, valid subject/tenant binding, required scope, and current `authorization_revision`. Switching revisions (e.g., revoking access to `authz-v2`) **immediately clears active subscriptions** and fails closed on stale in-flight requests and notifications.

### 6. Tool Contracts, Elicitation Secret Filtering, and Experimental Tasks

- **Tools**: checks required fields, types, enums, `minLength`, unknown fields, and `outputSchema` vs. `structuredContent`, while keeping `isError: true` isolated from protocol errors.
- **Elicitation**: rejects common secret field names (`api_key`, `password`, `token`) in Form mode and requires absolute `https://` URLs in URL mode within this profile.
- **Tasks (`2025-11-25` experimental subset)**: validates both session capability and tool-level `execution.taskSupport` (`forbidden`/`optional`/`required`), distinguishing `CreateTaskResult` from synchronous tool outputs.

## Blueprint: Evolving This Validator to `2026-07-28`

When building an equivalent offline validator for a new `2026-07-28` stateless server, apply five clean upgrades:

| Layer | This Lab (`2025-11-25` Baseline) | `2026-07-28` Validator Upgrade |
| --- | --- | --- |
| Lifecycle | Enforces 3-step `initialize` FSM | Switch to stateless per-request validation of `params._meta["io.modelcontextprotocol/protocolVersion"] == "2026-07-28"` + optional `server/discover` |
| Gateway Headers | No method/name routing headers | Add `Mcp-Method` and `Mcp-Name` to control metadata plus negative tests catching **Header/Body Desync** |
| List Caching | Validates opaque `nextCursor` only | Validate non-negative integer `ttlMs` and schema-fingerprint invalidation after TTL expiry |
| Tasks Contract | Tests `2025-11-25` experimental core Tasks | Target formal `io.modelcontextprotocol/tasks` extension (`tasks/get`, `tasks/update`, `tasks/cancel`, `input_required` FSM) |
| MCP Apps | Not included | Validate `io.modelcontextprotocol/ui` opt-in, `ui://` resource URIs, and mandatory text/structured fallback for non-UI clients |

## Hands-On Mutation Experiments

Copy `mcp-cases.json` to a scratch copy (keep the original intact), make one change at a time, predict the failure, and run the validator:

1. Flip a valid `roots/list` step from `server_to_client` to `client_to_server`.
2. Delete `sampling.tools` from client capabilities while keeping a tool-enabled sampling call.
3. Add `"id": 99` to `notifications/tools/list_changed`.
4. Delete `structuredContent` from a tool result that declares `outputSchema`.
5. Insert an `api_key` field into a Form Elicitation schema.
6. Switch `authorization_revision` to `authz-v2` right after a successful `subscribe` and watch stale notifications get blocked.

## Self-Check

1. Why does `"expected_failures": 38` in the CLI output signal a **passing** run rather than 38 broken tests?

<details>
<summary>Show Reference Answer & Explanation</summary>

Protocol and security regression suites rely heavily on negative cases—wrong directions, undeclared sub-capabilities, duplicate request IDs, stale authorization revisions, and disallowed fields. The suite succeeds only when every one of those 38 adversarial inputs is rejected with the expected diagnostic; if even one slips through, the validator fails.

</details>

2. Why can't you track all pending MCP request IDs across a connection inside a single Python `set()`?

<details>
<summary>Show Reference Answer & Explanation</summary>

For two reasons: (1) MCP is bidirectional, so Client `id: 5` and Server `id: 5` are distinct correlation spaces that require tracking direction; (2) JSON integer `5` and string `"5"` are distinct types, and in Python `True == 1` (`hash(True) == hash(1)`), meaning a naive `set()` would silently equate booleans and integers. Tracking `(direction, type(id), id)` eliminates both bugs.

</details>

3. Why does blocking a Form Elicitation field named `api_key` still fail to guarantee full Elicitation security on its own?

<details>
<summary>Show Reference Answer & Explanation</summary>

Keyword blocklists are trivial for a malicious server to evade (e.g., naming the field `access_note` while asking the user to paste a secret in its description). Full safety requires combining protocol rules, clear Host UI attribution and warnings, strict URL-mode domain verification against phishing, and supply-chain vetting of connected servers.

</details>

4. Why must a client wait for the `resources/subscribe` **Response** before recording an active subscription and accepting `notifications/resources/updated`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Sending a `subscribe` request does not mean the server accepted it—the server may reject the request due to missing scopes, unknown URIs, or subscription quotas. Recording state prematurely creates ghost subscriptions; likewise, a failed `unsubscribe` must not silently drop local tracking.

</details>

## Next Step

Explore [[mcp/learning-path/07-frontier-extensions-apps-and-version-compatibility|Lesson 07: Formal Extensions, MCP Apps, and MCP Tasks]] to master the `2026-07-28` extension architecture, then run [[mcp/learning-path/08-project-loopback-streamable-http-and-oauth-resource-boundaries|Lesson 08]] for live loopback HTTP and OAuth boundaries. After completing MCP, continue to [[agent-core/00-index|Agent Core Runtime]].

## Verified References

All sources below are primary MCP or protocol specifications verified on `2026-12-04`.

- [MCP 2025-11-25 Lifecycle and Schema Reference](https://modelcontextprotocol.io/specification/2025-11-25/schema)
- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [Server Tools and Resources](https://modelcontextprotocol.io/specification/2025-11-25/server/resources)
- [Client Roots, Sampling, and Elicitation](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation)
- [JSON-RPC 2.0 Specification](https://www.jsonrpc.org/specification)
