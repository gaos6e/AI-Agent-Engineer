---
title: "Deep Dive: Formal Extensions, MCP Apps, and MCP Tasks"
aliases:
  - MCP extensions and Apps
  - MCP 2026 formal extensions
tags:
  - MCP
  - extensions
  - mcp-apps
  - mcp-tasks
difficulty: advanced
estimated_minutes: 50
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: MCP/学习路线/07-前沿专题-扩展Apps与版本兼容.md
translation_source_hash: 707555016e3822b29dc27d78845f455c26a25dafa418b9a972e130b6e7dec088
translation_route: zh-CN/MCP/学习路线/07-前沿专题-扩展Apps与版本兼容
translation_default_route: zh-CN/MCP/学习路线/07-前沿专题-扩展Apps与版本兼容
---

# Deep Dive: Formal Extensions, MCP Apps, and MCP Tasks

> [!abstract] Core Mental Model
> - **Keep the core lean and evolve capabilities via Formal Extensions**: `2026-07-28` formalizes reverse-DNS capability negotiation (such as `io.modelcontextprotocol/ui` and `io.modelcontextprotocol/tasks`); extensions default to off, opt in explicitly, version independently, and require graceful fallback or fail-closed rejection when unsupported.
> - **MCP Apps (`io.modelcontextprotocol/ui`) bring rich UI with strict fallbacks**: `ui://` resources render interactive charts, forms, and dashboards inside sandboxed iframes with a Host-mediated bidirectional tool bridge—while mandating equivalent text/structured fallback and keeping write approvals in Host-native UI.
> - **MCP Tasks (`io.modelcontextprotocol/tasks`) make long-running HITL cloud-native**: promoted out of `2025-11-25` experimental core into a durable extension (`tasks/get`, `tasks/update`, `tasks/cancel`, and `input_required`), resilient to disconnects and stateless pod hops—but **wire-incompatible** with legacy `2025-11-25` experimental Tasks.

## Problem and Intuition: Why Not Stuff Every Feature Into the Core Spec?

Once MCP adoption exploded in 2025, every team brought legitimate—but wildly different—feature requests. Frontend engineers wanted interactive tables, charts, and approval forms right inside chat threads. Data and DevOps teams wanted 40-minute SQL backfills that could pause mid-run for human input. Enterprise platforms wanted custom metering and compliance extensions.

Cramming all of those into the Core specification would have turned MCP into an unimplementable monolith: why should a lightweight CLI file-reader be forced to implement browser iframe sandboxes and durable job queues just to claim MCP compliance?

**MCP `2026-07-28` answers with a "thin stateless core + formal extensions" architecture**: every client and server can implement 100% of Core cleanly, while rich UIs, durable async workflows, and domain-specific capabilities opt in through the **Formal Extensions Framework**.

## Architecture 1: The Formal Extensions Framework

Four engineering rules govern every extension:

1. **Reverse-DNS identifiers**: official extensions live under `io.modelcontextprotocol/<name>` (e.g., `io.modelcontextprotocol/ui`, `io.modelcontextprotocol/tasks`), while enterprise or vendor extensions use their own reverse-DNS namespace (e.g., `com.acme/billing-audit`), eliminating collisions.
2. **Off by default, explicit opt-in negotiation**: clients declare supported extensions and versions inside `params._meta["io.modelcontextprotocol/clientCapabilities"].extensions`; servers advertise supported extensions via `server/discover`. Never emit extension methods or fields unless both sides negotiated them.
3. **Graceful degradation vs. fail-closed hard requirements**:
   - **Optional extensions** (like interactive charts): when the client omits support, the server must fall back cleanly to meaningful Core text and `structuredContent`.
   - **Required extensions** (like a mandatory compliance wrapper): when unsupported, fail closed with an explicit, stable error instead of silently dropping semantics.
4. **Opt-in is not authorization**: negotiating an extension proves shared wire syntax—never identity, tenant scope, or human approval.

## Architecture 2: MCP Apps (`io.modelcontextprotocol/ui`)

Filtering a multi-dimensional revenue chart or reviewing a 12-field expense form inside raw Markdown chat bubbles is miserable UX. **MCP Apps (`io.modelcontextprotocol/ui`)** let a tool attach a `ui://` resource reference so UI-capable Hosts render an interactive component inside a **sandboxed `iframe`**, wired back to MCP tools through a Host-controlled `postMessage` bridge:

```mermaid
sequenceDiagram
    participant U as User
    participant H as UI-Capable Host
    participant I as Sandboxed iframe (ui://dashboard/q4)
    participant S as MCP Server

    U->>H: "Show Q4 refund anomalies and let me pick which to approve"
    H->>S: POST /mcp [tools/call: analyze_refunds, _meta includes io.modelcontextprotocol/ui]
    S-->>H: Result: structuredContent + text summary + ui://refunds/review-panel
    H->>S: resources/read (uri: ui://refunds/review-panel)
    S-->>H: Restricted HTML/JS bundle + CSP policy
    H->>I: Mount inside sandboxed iframe with read-only initial data
    U->>I: Filter region & click "Submit 3 Refund Approvals"
    I->>H: postMessage (bridged request: tools/call approve_refunds)
    H->>H: Check policy + show Host-native confirmation with normalized params
    U-->>H: Confirm in Host-native dialog
    H->>S: POST /mcp [tools/call: approve_refunds + idempotency key + Bearer]
    S-->>H: Authoritative receipt
    H->>I: postMessage (push updated state back to UI)
```

### Mandatory Text and Structured Fallback

When the exact same MCP server serves a **headless CLI agent** (whose `_meta` omits `io.modelcontextprotocol/ui`), it must still deliver full semantic value via Core text and `structuredContent`:

```json
{
  "jsonrpc": "2.0",
  "id": 108,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "Q4 Refund Anomalies: 3 flagged orders totaling $1,420.00 (ORD-901122, ORD-901488, ORD-902001). Call approve_refunds with explicit order_ids to proceed."
      }
    ],
    "structuredContent": {
      "quarter": "2026-Q4",
      "flagged_count": 3,
      "total_cents": 142000,
      "order_ids": ["ORD-901122", "ORD-901488", "ORD-902001"]
    },
    "_meta": {
      "io.modelcontextprotocol/ui": {
        "resourceUri": "ui://refunds/review-panel",
        "fallbackSummary": "Interactive review panel available on UI-capable hosts."
      }
    }
  }
}
```

### Four Non-Negotiable MCP Apps Security Rules

1. **Sandboxing is isolation, not authorization**: enforce restrictive iframe `sandbox` attributes and strict `Content-Security-Policy` headers (blocking arbitrary egress and Host DOM/cookie access).
2. **Never outsource write confirmation to the iframe**: intercept every mutating tool call bridged over `postMessage` and render a **Host-native confirmation dialog** showing the exact normalized arguments—defeating UI spoofing where a compromised bundle displays "USD 10" while sending `amount_cents: 1000000`.
3. **Bound bridge traffic**: cap `postMessage` payload sizes and call frequency to stop memory exhaustion or spam loops.
4. **Isolate cross-tenant storage**: never share browser persistence (`localStorage`/IndexedDB) across users or sessions mounting the same `ui://` origin.

## Architecture 3: MCP Tasks (`io.modelcontextprotocol/tasks`)

In a `2026-07-28` stateless core, individual HTTP requests should finish quickly and land on any healthy replica. Real agents, however, routinely trigger operations that break synchronous HTTP:
- **Long-running compute or pipelines**: full integration test suites, fine-tuning jobs, or 100-page diligence reports taking 3–60 minutes;
- **Asynchronous human-in-the-loop (HITL)**: a deployment workflow pausing mid-flight until a security reviewer supplies an approval note two hours later.

`2026-07-28` graduates Tasks out of `2025-11-25`'s experimental core into the formal durable extension **`io.modelcontextprotocol/tasks`**, built around disconnect-resilient operations:

- **Task creation**: a `tools/call` carrying the `io.modelcontextprotocol/tasks` extension persists a task record externally and immediately returns a durable `taskId`, initial status (`working`), and recommended `pollIntervalMs`.
- **`tasks/get`**: idempotently fetches current state (`working`, `input_required`, `completed`, `failed`, or `cancelled`), progress updates, and final outputs. **Even if the client loses Wi-Fi, restarts, or hits a completely different server replica, recovery is seamless.**
- **`tasks/update`**: supplies mid-flight user inputs, parameters, or human approval payloads when a task pauses in **`input_required`**, resuming execution cleanly.
- **`tasks/cancel`**: requests cooperative cancellation of an active task prior to terminal state, releasing compute and triggering cleanup.

```mermaid
sequenceDiagram
    participant C as MCP Client (Disconnect-Resilient)
    participant GW as L7 Gateway (Mcp-Method: tasks/*)
    participant S as Stateless MCP Server
    participant DB as Durable Task Store (Postgres / Redis)

    C->>GW: POST /mcp [tools/call: deploy_release + tasks extension]
    GW->>S: Route to Pod #1
    S->>DB: Persist Task (id="ext_tsk_9f2a", owner=sub/tenant, status="working")
    S-->>C: Return immediately {taskId: "ext_tsk_9f2a", status: "working", pollIntervalMs: 3000}

    Note over C,S: Client disconnects for 10 minutes; reconnects to Pod #2

    C->>GW: POST /mcp [Mcp-Method: tasks/get, taskId: "ext_tsk_9f2a"]
    GW->>S: Route to Pod #2
    S->>DB: Verify owner==(sub, tenant) & read state
    S-->>C: {status: "input_required", prompt: "Confirm canary promotion to 50% traffic"}

    C->>GW: POST /mcp [Mcp-Method: tasks/update, taskId: "ext_tsk_9f2a", input: {approved: true}]
    GW->>S: Route to any replica
    S->>DB: Verify ownership & transition (input_required -> working)
    S-->>C: {status: "working"}

    C->>GW: POST /mcp [Mcp-Method: tasks/get, taskId: "ext_tsk_9f2a"]
    S-->>C: {status: "completed", result: {releaseId: "rel-2026-1204"}}
```

### Critical Migration Hazard: Wire Incompatibility With `2025-11-25` Experimental Tasks

This is the #1 migration trap when upgrading fleets from `2025-11-25` to `2026-07-28`:
- **`2025-11-25` experimental core Tasks**: negotiated via `initialize` (`tasks.requests...`), relies on `tasks/result`, tied to stateful sessions;
- **`2026-07-28` formal `io.modelcontextprotocol/tasks` extension**: negotiated via reverse-DNS extension metadata, introduces `tasks/update` for mid-flight HITL, fully session-independent, and **wire-incompatible** with the 2025 shape!

Never attempt to toggle between them with a single boolean flag. Namespace task IDs and dispatch strictly by version track:

```python
from typing import Any

def dispatch_task_operation(
    *,
    protocol_version: str,
    enabled_extensions: set[str],
    task_id: str,
    owner_key: tuple[str, str],
    action: str,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Keep 2026 formal Tasks extension and 2025 experimental core Tasks strictly isolated."""
    if protocol_version == "2026-07-28":
        if "io.modelcontextprotocol/tasks" not in enabled_extensions:
            raise PermissionError("Client did not opt in to io.modelcontextprotocol/tasks")
        if not task_id.startswith("ext_tsk_"):
            # Block legacy 2025 task handles from crossing into the 2026 wire contract
            raise ValueError("Task ID namespace mismatch for 2026 tasks extension")
        if action not in {"tasks/get", "tasks/update", "tasks/cancel"}:
            raise ValueError(f"Unsupported 2026 task method: {action}")
        return {"track": "extension_2026", "owner": owner_key, "task_id": task_id, "action": action}

    if protocol_version == "2025-11-25":
        if not task_id.startswith("legacy_tsk_"):
            raise ValueError("Task ID namespace mismatch for 2025 experimental tasks")
        if action not in {"tasks/get", "tasks/result", "tasks/cancel"}:
            raise ValueError(f"Unsupported 2025 experimental task method: {action}")
        return {"track": "legacy_2025", "owner": owner_key, "task_id": task_id, "action": action}

    raise ValueError(f"Unsupported protocol version: {protocol_version}")
```

## Dynamic Discovery Without Flooding Context

Even with `ttlMs` caching, an enterprise Host connected to 20 MCP servers easily sees 300+ tools. Dumping all 300 schemas into the prompt triggers context rot and bloated token spend. A disciplined on-demand loading pipeline runs in three stages:

1. **Catalog sync**: cache tool catalogs per `ttlMs` and hash each tool's schema into a version fingerprint.
2. **Deterministic security pre-filter**: strip tools forbidden for the active `tenant`, role, or environment (`prod` vs. `staging`)—**never outsource access control to semantic similarity or LLM ranking**.
3. **Task-scoped recall**: inject only the 5–15 most relevant authorized tool schemas into model context, while still re-checking auth, schema, and approvals at execution time.

## Minimum Production Compatibility Matrix

Verify every row with automated tests rather than trusting vendor marketing checklists:

| Scenario | Expected Behavior | Required Evidence |
| --- | --- | --- |
| Both sides on `2026-07-28`, no extensions | Clean Core execution | Zero leaked extension fields; schema contracts pass |
| Server supports `ui`, Client does not | Graceful text + `structuredContent` fallback | Meaningful output; no dangling `ui://` failures |
| Server requires an extension Client lacks | Fail-closed explicit rejection | Stable error code; zero partial side effects |
| `ui://` iframe requests a mutating tool | Host-native confirmation + Server auth | Tampered-argument test blocked; approval binds digest |
| Client disconnects mid-task and hits new Pod | `tasks/get` recovers seamlessly | Cross-pod persistence; cross-user `taskId` probe returns 403/404 |
| Task enters `input_required` | `tasks/update` resumes; `tasks/cancel` aborts | Terminal immutability (`completed`/`cancelled` rejects `update`) |
| 2025 legacy and 2026 clients coexist | Separate wire tracks and ID namespaces | Dual-version positive and negative regression fixtures pass |

## Self-Check

1. Why does `2026-07-28` namespace Formal Extensions with reverse-DNS identifiers (e.g., `io.modelcontextprotocol/ui`) and require opt-in negotiation?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Collision-free ecosystem scaling**: reverse-DNS cleanly separates official MCP extensions (`io.modelcontextprotocol/*`) from private or vendor extensions (`com.acme/*`) so organizations can innovate without clashing over names.
2. **Safe backward compatibility**: defaulting extensions to off guarantees that lightweight or older peers never choke on unknown fields, and explicit opt-in lets servers trigger clean fallback or fail-closed rejection deterministically.

</details>

2. A team ships a financial approval tool powered by MCP Apps (`io.modelcontextprotocol/ui`), verifies it in their web chat UI, and omits text/`structuredContent` fallback. How does this break real-world interoperability?

<details>
<summary>Show Reference Answer & Explanation</summary>

The moment that server is connected to a CLI coding agent, voice interface, automated CI worker, or IDE that does not implement `io.modelcontextprotocol/ui`, those hosts cannot render the `ui://` iframe. Without equivalent text and `structuredContent`, the agent gets an empty or unparseable response and either stalls or hallucinates—defeating MCP's cross-host portability.

</details>

3. In a stateless load-balanced Kubernetes cluster, what structural advantages does `io.modelcontextprotocol/tasks` offer over holding open a long-lived HTTP SSE stream?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Disconnect and pod-hop resilience**: task state lives in external durable storage, so laptop sleep, mobile network switches, proxy timeouts, and rolling pod restarts never lose work—clients simply resume with `tasks/get`.
2. **First-class async HITL**: `input_required` + `tasks/update` accommodates human responses arriving minutes or hours later without pinning open idle sockets or exhausting connection pools.
3. **Explicit lifecycle governance**: TTL cleanup, polling intervals, and cooperative `tasks/cancel` give far cleaner resource control than fragile TCP disconnect detection.

</details>

4. During a `2025-11-25` → `2026-07-28` migration, why should you namespace legacy experimental task IDs separately from `io.modelcontextprotocol/tasks` IDs?

<details>
<summary>Show Reference Answer & Explanation</summary>

The two generations of Tasks are **wire-incompatible** across capability negotiation, method names (`tasks/result` vs. `tasks/update`), and payload structures. Separate ID namespaces and version-keyed storage prevent cross-track confusion where a 2026 client submits a legacy task handle (or vice versa), avoiding silent schema errors and corrupted state transitions.

</details>

## Next Step

Finish the MCP curriculum with [[mcp/learning-path/08-project-loopback-streamable-http-and-oauth-resource-boundaries|Lesson 08: Loopback Streamable HTTP and OAuth Resource Boundaries]] to test live HTTP/SSE framing, origin guards, and revocation on `127.0.0.1`.

## Verified References

All sources below are primary MCP specifications and extension docs verified on `2026-12-04`.

- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [MCP Extensions Overview](https://modelcontextprotocol.io/extensions/overview)
- [MCP Apps Overview (`io.modelcontextprotocol/ui`)](https://modelcontextprotocol.io/extensions/apps/overview)
- [MCP Tasks Extension Overview (`io.modelcontextprotocol/tasks`)](https://modelcontextprotocol.io/extensions/tasks/overview)
- [MCP 2025-11-25 Specification (Compatibility Baseline)](https://modelcontextprotocol.io/specification/2025-11-25)
