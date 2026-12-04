---
title: "MCP Primitives and Tool Contracts"
aliases:
  - MCP tools resources prompts
  - MCP roots sampling elicitation
tags:
  - MCP
  - Tool-Calling
  - contracts
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: MCP/学习路线/02-Primitives与工具契约.md
translation_source_hash: b3f028e58fe9e0c225d481c9db11d8732b8c9d3aaf3c1315b400424bb848d459
translation_route: zh-CN/MCP/学习路线/02-Primitives与工具契约
translation_default_route: zh-CN/MCP/学习路线/02-Primitives与工具契约
---

# MCP Primitives and Tool Contracts

> [!abstract] Core Mental Model
> - **Stop making everything a Tool**: actions with side effects belong in `Tools`, addressable cacheable read-only context belongs in `Resources`, user-invoked workflow templates belong in `Prompts`, and reverse host dependencies belong in `Roots`, `Sampling`, and `Elicitation`.
> - **Schemas enforce structure, descriptions guide selection, neither grants permission**: `inputSchema` and `outputSchema` make payloads machine-verifiable and `description` steers model routing, while actual authorization always comes from verified identity, scopes, and domain ACLs.
> - **2026 contract upgrades — `ttlMs` caching and formal extensions**: `2026-07-28` adds explicit `ttlMs` cache lifetimes to list responses and promotes long-running jobs (`io.modelcontextprotocol/tasks`) and embedded interactive UIs (`io.modelcontextprotocol/ui`) into cleanly versioned extensions.

## Problem and Intuition: The "Everything Is a Tool" Anti-Pattern

Nine out of ten teams building their first MCP server make the exact same mistake: they expose every single capability as a `Tool`. Fetching a database schema becomes `get_schema`, reading a 500-line log file becomes `read_log`, loading a team review checklist becomes `get_checklist`, and running a 12-minute analytics pipeline becomes a synchronous `run_etl_sync` tool call.

Within two weeks of launch, four predictable failure modes show up:

1. **Tool bloat degrades selection**: stuffing 60 read-only getters into the tool catalog dilutes model attention, drops tool-selection accuracy, and burns prompt tokens on every turn.
2. **Broken caching and context control**: because every read masquerades as a potentially side-effecting tool invocation, hosts cannot cache catalogs safely or let users attach/preview context selectively.
3. **Gateway timeouts trigger duplicate work**: a 12-minute synchronous `tools/call` hits a 60-second proxy timeout, disconnects, and gets blindly retried—kicking off three overlapping ETL jobs.
4. **Secrets leak into chat logs**: when a tool lacks a third-party credential, its error message prompts the model to ask the user "please paste your API key in chat," dumping live secrets straight into transcript storage and telemetry.

MCP splits primitives cleanly specifically to eliminate these architectural traps from day one.

## Architecture and Primitive Selection Tree

Before implementing any new MCP capability, walk through this decision tree:

```mermaid
flowchart TD
    Q0["New Capability Requirement"] --> Q1{"Who provides the capability?"}
    Q1 -- "Server provides to Host" --> S1{"Does it perform computation, query, or side effects?"}
    Q1 -- "Server requests from Host/User" --> C1{"What does the Server need?"}

    S1 -- "No: Read-only, addressable, cacheable context" --> RES["Resource (URI + MIME + Cache/Subscribe)"]
    S1 -- "No: User-selected reusable template" --> PRM["Prompt (Parameterized Template)"]
    S1 -- "Yes: Action / Query / Write" --> S2{"Execution duration & UX shape?"}

    S2 -- "Fast, single-response action" --> TOOL["Tool (inputSchema + outputSchema)"]
    S2 -- "Long-running or mid-flight HITL input" --> TASK["Tool + MCP Tasks Extension (io.modelcontextprotocol/tasks)"]
    S2 -- "Inline interactive chart or form" --> APP["Tool + MCP Apps Extension (ui:// + Text Fallback)"]

    C1 -- "Advisory workspace scope (not a sandbox)" --> ROOT["Roots (file:// URI)"]
    C1 -- "Borrow Host LLM inference" --> SAMP["Sampling (Host owns model & budget)"]
    C1 -- "Collect extra user input or auth" --> ELIC{"Involves passwords, keys, or OAuth?"}
    ELIC -- "No: Ordinary options/fields" --> EFORM["Form Elicitation (Restricted Flat Schema)"]
    ELIC -- "Yes: Secrets or third-party OAuth" --> EURL["URL Elicitation (External HTTPS Page)"]
```

### Server Features (Client → Server)

| Primitive | Best Fit | Examples | Control & Contract Rules |
| --- | --- | --- | --- |
| **Tools** | Parameterized compute, queries, or side-effecting actions | Lookup order, open issue, run controlled SQL | Model proposes; Host applies approval policy; Server validates `inputSchema` & executes |
| **Resources** | Addressable (URI), paginated, cacheable context | Files, database schemas, incident logs, knowledge docs | Host/user decides what to fetch and inject; contents are always **untrusted data** |
| **Prompts** | Team-standardized workflow templates | Weekly status template, security review workflow | Typically chosen explicitly by the user (e.g., slash command); cannot override Host system safety |

### Client Features (Server → Client)

| Primitive | Best Fit | Examples | Hard Security Line |
| --- | --- | --- | --- |
| **Roots** | Host communicates active workspace boundaries to Server | `file:///workspace/payments` | **Advisory hint only—not an OS sandbox or ACL**; Server must canonicalize paths and block symlink escapes |
| **Sampling** | Server asks Host to generate text/decisions with its LLM | Summarize 10 fetched logs via Host's model | Host owns model choice, quotas, and user review; tool-enabled sampling requires `sampling.tools` |
| **Elicitation** | Server asks Host to collect missing input from the user | Pick export format (Form) or complete OAuth (URL) | **Form mode must never collect secrets, passwords, or payment credentials**; sensitive flows require URL mode |

## Writing Production-Grade Tool Contracts

A reliable MCP tool definition is a dual contract for both deterministic validators and LLMs:

- **`name`**: stable identifier (1–128 ASCII letters, digits, `_`, `-`, `.`); in `2026-07-28`, it also surfaces directly in the `Mcp-Name` HTTP header for L7 routing and metrics.
- **`description`**: states *what* the tool does, *when* to use it, and *what side effects or exclusions apply* (e.g., "Compute a read-only refund quote without mutating payment state").
- **`inputSchema`**: strict JSON Schema object specifying `required`, `enum`, bounds/patterns, and `"additionalProperties": false` so hallucinated fields fail fast before execution.
- **`outputSchema` + `structuredContent`**: stop forcing downstream code to regex-parse prose! When `outputSchema` is declared, the Server must populate schema-compliant `structuredContent` alongside a human-readable text `content` block for backward compatibility.

### Tool Contract with `2026-07-28` Cacheable Lists (`ttlMs`)

In `2026-07-28`, `tools/list`, `resources/list`, and `prompts/list` can return `ttlMs` so clients and gateways cache catalog metadata cleanly instead of hammering stateless server fleets on every turn:

```json
{
  "jsonrpc": "2.0",
  "id": 42,
  "result": {
    "ttlMs": 300000,
    "tools": [
      {
        "name": "refund_order_preview",
        "description": "Compute a read-only refund quote for an order without mutating state. Use before requesting human approval for refund_order_execute.",
        "inputSchema": {
          "type": "object",
          "properties": {
            "order_id": {
              "type": "string",
              "pattern": "^ORD-[0-9]{6,12}$"
            },
            "reason_code": {
              "type": "string",
              "enum": ["damaged", "duplicate_charge", "customer_cancelled"]
            }
          },
          "required": ["order_id", "reason_code"],
          "additionalProperties": false
        },
        "outputSchema": {
          "type": "object",
          "properties": {
            "order_id": { "type": "string" },
            "refundable_cents": { "type": "integer", "minimum": 0 },
            "currency": { "type": "string", "enum": ["USD", "CNY", "EUR"] },
            "requires_manager_approval": { "type": "boolean" }
          },
          "required": ["order_id", "refundable_cents", "currency", "requires_manager_approval"],
          "additionalProperties": false
        }
      }
    ]
  }
}
```

> [!tip] Pair `ttlMs` Caching with Schema Fingerprints
> List caching cuts discovery round trips dramatically, but **never key safety approvals by tool name alone**. Bind approvals to a hash of the tool's input/output schema so a server release that silently adds a high-risk parameter forces cache invalidation and fresh review.

### Two-Layer Error Semantics: Don't Break Transport on Domain Failures

MCP draws a sharp line between protocol failures and tool execution failures:

| Error Layer | When to Use | Wire Shape | Correct Client / Agent Handling |
| --- | --- | --- | --- |
| **JSON-RPC Protocol Error** | Unknown method (`-32601`), malformed envelope (`-32600`), schema violation (`-32602`), uncaught internal error (`-32603`) | Top-level `response.error` | Contract or system bug: alert, invalidate stale cache if needed, fail cleanly—do not let the LLM blindly loop |
| **Tool Execution Error** | Domain rule rejection ("30-day refund window expired"), record not found, transient downstream lock | `response.result` with `isError: true` and actionable text `content` | Normal operational feedback: pass to the model to recover, adjust inputs, or explain to the user—**do not drop the connection** |

Here is a clean Python 3.12+ server handler enforcing that exact separation:

```python
from dataclasses import dataclass
from typing import Any

@dataclass(frozen=True)
class ToolResponse:
    content: list[dict[str, Any]]
    structured_content: dict[str, Any] | None = None
    is_error: bool = False

class ProtocolParamError(ValueError):
    """Maps to JSON-RPC -32602 Invalid params."""

def handle_refund_preview(arguments: dict[str, Any], order_repo: Any) -> ToolResponse:
    # 1. Strict contract boundary -> protocol error (-32602)
    allowed = {"order_id", "reason_code"}
    unknown = set(arguments.keys()) - allowed
    if unknown or not isinstance(arguments.get("order_id"), str):
        raise ProtocolParamError(f"Invalid parameters; unexpected keys: {sorted(unknown)}")

    reason = arguments.get("reason_code")
    if reason not in {"damaged", "duplicate_charge", "customer_cancelled"}:
        raise ProtocolParamError(f"Unsupported reason_code: {reason!r}")

    # 2. Domain/business failure -> tool execution error (isError: true)
    order = order_repo.find_by_id(arguments["order_id"])
    if order is None:
        return ToolResponse(
            is_error=True,
            content=[{
                "type": "text",
                "text": (
                    f"Order {arguments['order_id']} was not found. "
                    "Confirm the ORD-prefixed ID with the user before retrying."
                ),
            }],
        )

    # 3. Return both structuredContent (for outputSchema) and readable text fallback
    quote = {
        "order_id": order.id,
        "refundable_cents": order.refundable_cents,
        "currency": order.currency,
        "requires_manager_approval": order.refundable_cents > 50_000,
    }
    return ToolResponse(
        content=[{
            "type": "text",
            "text": f"Refund preview for {order.id}: {order.refundable_cents / 100:.2f} {order.currency}.",
        }],
        structured_content=quote,
        is_error=False,
    )
```

### Resources, Pagination, and Authorization Invariants

Four production rules prevent subtle `Resources` bugs:

1. **URI is identity, not display name**: key caches and ACLs by canonical URI (e.g., `kb://tenant-a/docs/q3-report.md`), never by human titles.
2. **Always handle pagination**: `resources/list`, `resources/templates/list`, and `tools/list` may return an opaque `nextCursor`. Never assume one page returns everything, and never parse cursor internals.
3. **String prefix is not parent-child authorization**: when handling `notifications/resources/updated`, never assume `uri.startswith(subscribed_uri)` proves containment (`file:///app/handbookish` is not a child of `file:///app/handbook`). Use an explicit server-side resource graph.
4. **Resource bodies are untrusted input**: fetched Markdown, tickets, and logs can carry indirect prompt injections. Preserve provenance tags, enforce byte/MIME budgets, and never let fetched data self-authorize tool calls.

### 2026 Boundary for Long-Running Jobs and Interactive UI

- **Long-running or HITL actions**: use the formal **`io.modelcontextprotocol/tasks`** extension (covered in [[mcp/learning-path/07-frontier-extensions-apps-and-version-compatibility|Lesson 07]]) with durable task IDs and `tasks/get`, `tasks/update`, and `tasks/cancel`. Remember that it is **wire-incompatible** with `2025-11-25` experimental core Tasks.
- **Interactive charts, tables, and forms**: use **`io.modelcontextprotocol/ui` (MCP Apps)** with `ui://` sandboxed iframes while always returning an equivalent text and `structuredContent` fallback.

## Engineering Tradeoffs and Common Pitfalls

| Anti-Pattern | Production Consequence | Reliable Pattern |
| --- | --- | --- |
| "Swiss-army knife" tool (reads, mutates DB, and sends email in one call) | Impossible to separate read/write scopes; retries double-send emails | Split by side effect: read-only `preview` + idempotent, approval-gated `execute` |
| Loose `{"type": "object"}` input schema | Models hallucinate field names and burn tokens retrying | Specify `properties`, `required`, `enum`, bounds, and `additionalProperties: false` |
| Asking for API keys via Form Elicitation | Raw secrets pass through client logs, crash dumps, and model memory | Route all credentials and third-party OAuth through **URL Elicitation** (external HTTPS) |
| Treating `roots` as a filesystem sandbox | `../` traversal or symlinks escape straight into `/etc` or `~/.ssh` | Treat `roots` as advisory scope; enforce `realpath` checks plus OS/container sandboxing |

## Self-Check

1. Map each requirement to the right MCP primitive or extension: (a) exposing read-only database schema docs; (b) deleting a production message-queue subscription; (c) offering a user-selectable incident postmortem template; (d) collecting third-party GitHub OAuth consent.

<details>
<summary>Show Reference Answer & Explanation</summary>

- **(a) Read-only DB schema docs** → **Resource** (URI-addressable, cacheable via `ttlMs`, selectively injected by Host).
- **(b) Deleting a production queue subscription** → **Tool** (strict `inputSchema`, idempotency key, Host-side human approval).
- **(c) Incident postmortem template** → **Prompt** (parameterized workflow template explicitly triggered by the user).
- **(d) Third-party GitHub OAuth consent** → **URL Elicitation** (keeps secrets and external OAuth strictly outside the Client and LLM context; never use Form Elicitation).

</details>

2. When a tool declares an `outputSchema`, why does the specification recommend returning both `structuredContent` and a text `content` block?

<details>
<summary>Show Reference Answer & Explanation</summary>

`structuredContent` serves deterministic code and schema-aware clients that validate types, enums, and units without brittle regex parsing, while the text `content` block preserves graceful compatibility for older clients and direct model/human rendering.

</details>

3. A downstream ticketing system reports "Ticket #8821 is locked by another editor." Should the MCP server emit a JSON-RPC `error (-32603)` or a tool result with `isError: true`? Why?

<details>
<summary>Show Reference Answer & Explanation</summary>

Emit a tool result with **`isError: true`** and an actionable explanation in `content`. The JSON-RPC envelope, method, schema, and server health are all valid—the failure is a normal domain condition. Returning `isError: true` lets the model reason about the lock and notify the user cleanly instead of fooling the Client into thinking the protocol transport failed.

</details>

4. Caching `tools/list` using `2026-07-28`'s `ttlMs` cuts network overhead, but what risks does it introduce and how do you mitigate them?

<details>
<summary>Show Reference Answer & Explanation</summary>

The primary risk is **contract or permission drift during the TTL window**: a server deploy might tighten an enum, remove a tool, or revoke access while the Client still serves a cached catalog. Mitigate this by (1) binding approval policies to a **schema fingerprint** rather than tool name alone, (2) invalidating and refreshing the list cache upon receiving `-32601`/`-32602` errors, and (3) treating `ttlMs` as catalog caching only—never caching authorization decisions.

</details>

## Next Step

Continue to [[mcp/learning-path/03-lifecycle-capability-negotiation-and-transports|Lifecycle, Capability Negotiation, and Transports]] to examine `2026-07-28` self-describing requests, header-based gateway routing, and `2025-11-25` Streamable HTTP wire details.

## Verified References

All sources below are primary MCP specifications verified on `2026-12-04`.

- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [Server Tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- [Server Resources](https://modelcontextprotocol.io/specification/2025-11-25/server/resources)
- [Server Prompts](https://modelcontextprotocol.io/specification/2025-11-25/server/prompts)
- [Client Roots, Sampling, and Elicitation](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation)
- [MCP Tasks Extension](https://modelcontextprotocol.io/extensions/tasks/overview)
- [MCP Apps Overview](https://modelcontextprotocol.io/extensions/apps/overview)
