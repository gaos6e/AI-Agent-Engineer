---
title: "AG-UI Human-Agent Protocol and Generative UI: Bidirectional Event Streams, State Sync, and the MCP + A2A + AG-UI Stack"
tags:
  - ag-ui
  - generative-ui
  - mcp
  - a2a
  - human-in-the-loop
  - protocol-stack
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 多Agent协作与互操作协议/07-AG-UI人机协同协议与三协议全景.md
translation_source_hash: ee1a6627521e947fa5140c90cc4ea3de141ce0c1fd040801a579e68b994b8e3d
translation_route: zh-CN/多Agent协作与互操作协议/07-AG-UI人机协同协议与三协议全景
translation_default_route: zh-CN/多Agent协作与互操作协议/07-AG-UI人机协同协议与三协议全景
---

# AG-UI Human-Agent Protocol and Generative UI: Bidirectional Event Streams, State Sync, and the MCP + A2A + AG-UI Stack

> [!abstract] Core Mental Model
> - **Modern agent products have outgrown Markdown chat bubbles**: once an agent streams tool progress, edits a shared canvas, renders an interactive approval form, and updates live tables, the frontend and agent backend need a standardized event bus—that is **AG-UI (Agent-User Interaction Protocol)**.
> - **AG-UI stays lean through typed events plus RFC 6902 JSON Patch state deltas**: roughly a dozen clean event primitives (lifecycle, streamed text, tool progress, state snapshots/deltas, frontend-defined tools) let one React, Vue, or mobile UI connect seamlessly to any agent backend without bespoke SSE glue.
> - **MCP + A2A + AG-UI form an orthogonal 2026 open-agent stack**: MCP wires Agent $\leftrightarrow$ Tools/Data, A2A wires Agent $\leftrightarrow$ Remote Agent, and AG-UI wires Agent $\leftrightarrow$ Human Frontend. They complement rather than replace one another.

> [!info] Dynamic Protocol Boundary
> This lesson reflects the open AG-UI protocol specification (initiated by the CopilotKit community and adopted across major agent frameworks, checked `2026-12-04`). Check official SDK releases for exact wire-field evolution when integrating.

## Why Bespoke SSE Glue Turns Frontend Engineering Into Technical Debt

Almost every team shipping an agentic web app follows the same painful trajectory:
- **Week 1**: stream `data: {"delta": "Hello"}` over SSE and append strings in React. Simple!
- **Week 4**: product asks for live tool-progress steps, an editable expense-approval card injected mid-conversation, and real-time updates to a side-panel table.
- **Week 8**: backend engineers have invented 14 ad-hoc SSE payload shapes (`thinking_v2`, `card_patch_final`). The moment the team swaps orchestration frameworks or plugs in a partner's A2A agent, the entire frontend state layer has to be rewritten.

MCP standardized the tool boundary and A2A standardized the remote-agent boundary; **AG-UI standardizes the final mile between agent runtimes and human-facing user interfaces**.

## The Unified MCP + A2A + AG-UI Architecture

```mermaid
flowchart TB
    subgraph L1["Interaction Layer: Human & Frontend App"]
        UI["Web / Mobile / IDE App (Shared State + Generative UI Registry)"]
    end

    subgraph L2["Orchestration Layer: Host Agent Runtime"]
        HOST["Host Agent (Orchestrator / Memory / Auth / State Machine)"]
    end

    subgraph L3["External Interoperability Ecosystem"]
        MCP_S["MCP Servers (Databases / Git / Jira / Internal APIs)"]
        A2A_S["A2A Remote Agents (Cross-Team / Partner Black-Box Agents)"]
    end

    UI <== "AG-UI (SSE / WebSocket): Lifecycle + Tool Progress + JSON Patch State + Frontend Tools" ==> HOST
    HOST <== "MCP 2026 (stdio / Streamable HTTP): Tools / Resources / Prompts" ==> MCP_S
    HOST <== "A2A v1.0 (JSONRPC / HTTP+JSON / gRPC): Agent Card / 9-State Task / Artifacts" ==> A2A_S
```

Keep the three layers crisp:

| Dimension | **MCP (Model Context Protocol)** | **A2A (Agent2Agent v1.0)** | **AG-UI (Agent-User Interaction)** |
| --- | --- | --- | --- |
| **Endpoints** | Agent Runtime $\leftrightarrow$ Tools & Data | Agent $\leftrightarrow$ Remote Autonomous Agent | Agent Runtime $\leftrightarrow$ Human Frontend App |
| **Core Primitives** | `Tools`, `Resources`, `Prompts` | `Agent Card`, 9-state `Task`, `Message`, `Artifact` | Typed event stream (Run/Step, Text, ToolCall, State Delta) |
| **State Sync** | Tool results + resource subscriptions | Task snapshots + streaming Artifact appends | **Bidirectional shared state (`STATE_SNAPSHOT` + RFC 6902 `STATE_DELTA`)** |
| **Control Flow** | Agent invokes external capabilities | Client delegates long-horizon goals to remote specialist | **Real-time human-agent co-editing**, interruption, and UI forms |

## AG-UI Event Primitives and Safe Generative UI

AG-UI is transport-agnostic (commonly HTTP `POST` + SSE, or WebSockets) and organizes interaction into five lightweight event groups:

```mermaid
sequenceDiagram
    participant U as Frontend Client (AG-UI)
    participant A as Backend Agent (AG-UI Endpoint)

    U->>A: POST /agent/run (threadId, runId, messages, current_state, frontend_tools)
    A-->>U: RUN_STARTED + STATE_SNAPSHOT (sync initial shared state)
    A-->>U: STEP_STARTED("analyze_budget")
    A-->>U: TOOL_CALL_START / ARGS / END ("query_erp")
    A-->>U: STATE_DELTA (RFC 6902 JSON Patch updates table rows)
    A-->>U: TOOL_CALL_START ("render_approval_card", Frontend Tool / Generative UI!)
    A-->>U: RUN_FINISHED (awaits user confirmation)
    Note over U: User reviews card and clicks Approve
    U->>A: POST /agent/run (frontend tool result + updated state)
    A-->>U: TEXT_MESSAGE_START / CONTENT / END + RUN_FINISHED
```

### 1. Five Core Event Categories

1. **Lifecycle events**: `RUN_STARTED`, `RUN_FINISHED`, `RUN_ERROR`, `STEP_STARTED`, `STEP_FINISHED`—driving progress bars, spinners, and retry UI deterministically.
2. **Streamed text**: `TEXT_MESSAGE_START`, incremental `TEXT_MESSAGE_CONTENT` chunks keyed by `messageId`, and `TEXT_MESSAGE_END`.
3. **Tool call transparency & Frontend-Defined Tools**: `TOOL_CALL_START` $\to$ streamed `TOOL_CALL_ARGS` $\to$ `TOOL_CALL_END` $\to$ `TOOL_CALL_RESULT`. Clients can advertise UI-local actions (like `render_approval_card` or `highlight_map_region`) so the backend agent triggers rich client-side interactions and receives structured human results back.
4. **Shared state (`STATE_SNAPSHOT` + `STATE_DELTA`)**: send full snapshots on connect/reconnect, then ship compact **RFC 6902 JSON Patch** operations (`replace`, `add`, `remove`) cutting bandwidth by up to 95% while letting humans edit the exact same state object directly.
5. **Extensibility (`RAW` / `CUSTOM`)**: pass domain-specific signals without breaking core protocol compatibility.

### 2. Three Security Tiers for Generative UI

"Generative UI" does **not** mean calling `eval()` on raw LLM HTML—that is an instant XSS vulnerability. Production teams pick explicitly among three tiers:

| Tier | Mechanism | Security & UX Consistency | Best Fit |
| --- | --- | --- | --- |
| **Level 1: Static Typed Component Registry (Default)** | Agent calls typed tools (`render_approval_card(id, amount)`); frontend maps tool name to pre-audited React/Vue components | **Highest** (zero XSS, 100% design-system & accessibility compliance) | 90% of enterprise apps: approvals, charts, diffs, data tables |
| **Level 2: Restricted Declarative UI Schema** | Agent emits a validated JSON component tree from an allowlist (`Card > Metric + BarChart`) rendered by a safe interpreter | **High** (allowlisted widgets & validated props, zero arbitrary scripts) | Flexible dashboards, dynamic intake forms, comparison grids |
| **Level 3: Sandboxed Code Artifact** | Agent generates standalone HTML/React/SVG rendered in an **origin-isolated `iframe sandbox`** with zero host cookies | **Medium** (strict origin isolation mandatory) | Exploratory data-science plots and disposable interactive prototypes |

## Practical Code: Minimal AG-UI SSE Emitter with RFC 6902 JSON Patch

```python
import json
import time
from typing import Any, Iterator


def format_ag_ui_sse(event: dict[str, Any]) -> str:
    """Wrap a typed AG-UI event as a UTF-8 SSE frame."""
    payload = {"timestamp": int(time.time() * 1000), **event}
    return f"data: {json.dumps(payload, ensure_ascii=False, separators=(',', ':'))}\n\n"


def stream_expense_review_run(
    *,
    thread_id: str,
    run_id: str,
    expense_id: str,
    amount_usd: float,
) -> Iterator[str]:
    """Emit a complete AG-UI stream: snapshot -> tool progress -> JSON Patch -> UI card."""
    yield format_ag_ui_sse({"type": "RUN_STARTED", "threadId": thread_id, "runId": run_id})

    # 1. Sync authoritative initial state snapshot
    yield format_ag_ui_sse(
        {
            "type": "STATE_SNAPSHOT",
            "snapshot": {
                "expenseId": expense_id,
                "amountUsd": amount_usd,
                "policyStatus": "checking",
                "requiresHumanApproval": False,
            },
        }
    )

    # 2. Stream backend tool execution visibility
    yield format_ag_ui_sse({"type": "STEP_STARTED", "stepName": "policy_verification"})
    yield format_ag_ui_sse(
        {
            "type": "TOOL_CALL_START",
            "toolCallId": "tc-policy-1",
            "toolCallName": "verify_expense_policy",
        }
    )
    yield format_ag_ui_sse(
        {
            "type": "TOOL_CALL_ARGS",
            "toolCallId": "tc-policy-1",
            "delta": json.dumps({"expenseId": expense_id, "amountUsd": amount_usd}),
        }
    )
    yield format_ag_ui_sse({"type": "TOOL_CALL_END", "toolCallId": "tc-policy-1"})

    # 3. Push compact RFC 6902 JSON Patch state updates
    needs_approval = amount_usd >= 500.0
    yield format_ag_ui_sse(
        {
            "type": "STATE_DELTA",
            "delta": [
                {"op": "replace", "path": "/policyStatus", "value": "passed_with_gate" if needs_approval else "auto_ok"},
                {"op": "replace", "path": "/requiresHumanApproval", "value": needs_approval},
            ],
        }
    )
    yield format_ag_ui_sse({"type": "STEP_FINISHED", "stepName": "policy_verification"})

    # 4. Trigger a Level-1 typed Generative UI approval card on the frontend
    if needs_approval:
        yield format_ag_ui_sse(
            {
                "type": "TOOL_CALL_START",
                "toolCallId": "tc-ui-approve-1",
                "toolCallName": "render_approval_card",
            }
        )
        yield format_ag_ui_sse(
            {
                "type": "TOOL_CALL_ARGS",
                "toolCallId": "tc-ui-approve-1",
                "delta": json.dumps(
                    {
                        "expenseId": expense_id,
                        "amountUsd": amount_usd,
                        "allowedActions": ["approve", "reject"],
                    }
                ),
            }
        )
        yield format_ag_ui_sse({"type": "TOOL_CALL_END", "toolCallId": "tc-ui-approve-1"})

    yield format_ag_ui_sse({"type": "RUN_FINISHED", "threadId": thread_id, "runId": run_id})
```

### Cross-Platform Preview of an AG-UI `STATE_DELTA` Frame

```bash
# macOS / Linux (Bash)
python3 -B -c "
import json
patch = [{'op': 'replace', 'path': '/policyStatus', 'value': 'passed_with_gate'}]
print('data: ' + json.dumps({'type': 'STATE_DELTA', 'delta': patch}, separators=(',', ':')))
"
```

```powershell
# Windows (PowerShell)
python -B -c "
import json
patch = [{'op': 'replace', 'path': '/policyStatus', 'value': 'passed_with_gate'}]
print('data: ' + json.dumps({'type': 'STATE_DELTA', 'delta': patch}, separators=(',', ':')))
"
```

## Common Pitfalls Across the Three-Protocol Stack

| Pitfall | Production Impact | Correct Architecture |
| --- | --- | --- |
| **Trusting frontend AG-UI state as authoritative approval** | User edits `amount` or `approved: true` in DevTools and bypasses backend checks | **Browser state is always untrusted**: re-verify identity, RBAC, and bound approval fingerprints server-side |
| **Calling A2A endpoints directly from browsers** | Leaks partner credentials and bypasses audit gateways | Browsers speak AG-UI solely to your Backend-for-Frontend / Host Agent, which brokers MCP and A2A calls |
| **Streaming `STATE_DELTA` without reconnect snapshots** | Dropped mobile SSE frames permanently corrupt JSON Patch application | Re-emit a full `STATE_SNAPSHOT` on every reconnect or sequence gap |
| **Rendering Level-3 generated HTML on the primary app origin** | Generated scripts exfiltrate session tokens or fire CSRF actions | Isolate any dynamic HTML/JS in a separate cookieless sandbox domain; default to Level-1 typed components |

## Self-Check

1. In an enterprise travel app, the host agent queries internal travel policies via MCP, negotiates seat holds with an airline's remote agent via A2A, and updates a live itinerary sidebar plus checkout card via AG-UI. Why would collapsing all three into a single protocol hurt the architecture?

<details>
<summary>Show Reference Answer & Explanation</summary>

Each protocol optimizes for a fundamentally different trust boundary and interaction cadence:

- **MCP** standardizes tool discovery, URI-addressed resources, and capability negotiation—unsuited for browser-side UI patching or multi-day external agent workflows.
- **A2A** handles opaque remote autonomy, cross-tenant OAuth, `INPUT_REQUIRED` pauses, and formal Artifacts—far too heavy for sub-second token streaming or micro-patches to a React table.
- **AG-UI** specializes in real-time human-agent UI synchronization and frontend tools—not backend database queries or B2B agent federation. Keeping them orthogonal produces cleaner, swap-friendly boundaries.

</details>

2. When a user clicks "Approve Payout" on an AG-UI Generative UI card and the browser posts back the tool result, why must the backend still verify session auth, RBAC, and the cryptographic `payload_fingerprint`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Everything coming from a browser is **untrusted client input** that can be replayed or edited in DevTools. AG-UI standardizes how approvals are displayed and submitted, while authentication, authorization, amount integrity, and TOCTOU protection must remain strictly enforced on the server.

</details>

3. Why do most production teams prefer **Level 1 Static Component Mapping** over raw LLM-generated HTML/JS for Generative UI?

<details>
<summary>Show Reference Answer & Explanation</summary>

Level 1 wins across four engineering dimensions: **zero XSS surface** (the model emits validated JSON props only), **10x–20x lower output token latency** (60 tokens of JSON vs. 1,200 tokens of UI code), **100% design-system and accessibility fidelity**, and **deterministic frontend unit testability**.

</details>

## References

- AG-UI Protocol Official Documentation: https://docs.ag-ui.com/
- RFC 6902, *JavaScript Object Notation (JSON) Patch*: https://datatracker.ietf.org/doc/html/rfc6902
- Model Context Protocol (MCP): https://modelcontextprotocol.io/
- A2A Protocol Specification v1.0: https://a2a-protocol.org/latest/specification/
- Related Lessons: [[mcp/00-index|Model Context Protocol (MCP 2026)]] and [[multi-agent-and-protocols/08-capstone-multi-agent-simulation-and-a2a-validation|08-Capstone Project]]
