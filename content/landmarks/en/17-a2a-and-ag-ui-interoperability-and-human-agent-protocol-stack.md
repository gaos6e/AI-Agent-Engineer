---
title: "A2A and AG-UI: completing the open multi-agent and human-agent protocol stack"
aliases:
  - A2A and AG-UI specification guide
  - Open Agent Protocol Triad guide
tags:
  - ai-agent
  - landmark-readings
  - a2a
  - ag-ui
  - multi-agent
  - protocols
content_origin: original
content_status: validated
source_type: official-specification
source_title: "Agent2Agent (A2A) Protocol Specification v1.0 & AG-UI Protocol Specification"
source_url: https://a2a-protocol.org/
source_version: A2A v1.0 (2026-03-12) & AG-UI Spec
source_date: 2026-03-12
source_checked: 2026-12-04
lang: en
translation_key: "landmarks/17-A2A与AG-UI-多Agent互操作与人机协同协议栈.md"
translation_source_hash: acff53257f9faa24e04fa8434c9f1ee0af2ec15421238eb0c3299bdd55fb8698
translation_route: zh-CN/landmarks/17-A2A与AG-UI-多Agent互操作与人机协同协议栈
translation_default_route: zh-CN/landmarks/17-A2A与AG-UI-多Agent互操作与人机协同协议栈
---

# A2A and AG-UI: completing the open multi-agent and human-agent protocol stack

> [!info] Original source
> 1. Linux Foundation / Agentic AI Foundation (AAIF), v1.0 released March 12, 2026: [Agent2Agent (A2A) Protocol Specification](https://a2a-protocol.org/) (originally initiated by Google, contributed to the Linux Foundation, and hosted under AAIF).
> 2. CopilotKit and open-source contributors: [AG-UI (Agent-User Interaction) Protocol Specification](https://docs.ag-ui.com/) (repository: [ag-ui-protocol/ag-ui](https://github.com/ag-ui-protocol/ag-ui)).
>
> This is an original learning guide, not a reproduction of either specification. Refer to the official specification portals for normative field definitions and version updates.

> [!abstract] Core Mental Model
> - **A production agent system spans three orthogonal open protocol boundaries.** **MCP** standardizes vertical southbound connectivity (Agent <-> Tools & Context); **A2A v1.0** standardizes horizontal east-west collaboration (Agent <-> independent remote Agents); **AG-UI** standardizes front-facing north-south UX (Agent <-> User Frontend). Each solves a distinct problem and complements—never replaces—the others.
> - **A2A v1.0 decouples heterogeneous agents via signed Agent Cards and a nine-state Task lifecycle.** Remote agents publish capabilities at `/.well-known/agent-card.json` (with JWS signatures), letting callers delegate long-running work without inspecting internal prompts, models, or memory—while cleanly handling resumable pauses like `INPUT_REQUIRED` and `AUTH_REQUIRED`.
> - **AG-UI elevates streaming chat boxes into stateful Generative UIs.** Typed event streams covering run lifecycle, streaming text, frontend/backend tool calls, and **RFC 6902 JSON Patch** `STATE_DELTA` updates let any agent framework drive rich, interruptible, human-in-the-loop frontends without bespoke glue code.

## What you should be able to do after this guide

By the end, you should be able to:

1. Draw the **MCP + A2A v1.0 + AG-UI** open protocol triad and immediately spot when a team applies the wrong protocol to a boundary.
2. Explain A2A v1.0's canonical Protobuf data model (`a2a.proto`) and wire bindings, JWS-signed **Agent Cards**, and all **nine `TaskState` lifecycle states**.
3. Explain why cross-organization collaboration requires A2A's opaque-execution contract—and why tightly coupled in-process subagents usually should **not** be forced over A2A RPCs.
4. Explain AG-UI's core event categories, **RFC 6902 JSON Patch** `STATE_DELTA` synchronization, and the security trade-offs across Controlled, Declarative, and Open/MCP Apps Generative UI.
5. Trace one end-to-end enterprise workflow crossing AG-UI, MCP, and A2A v1.0—including pausing on `TASK_STATE_INPUT_REQUIRED`, rendering an approval card, and resuming the exact remote task.
6. Build a minimal A2A v1.0 task state-machine guard and AG-UI SSE event emitter in modern Python 3.12+.

## Start with the real problem: why MCP alone does not finish a production agent stack

After [[07-mcp-an-open-protocol-for-external-systems|MCP]] arrived in late 2024, teams rapidly converged on how a single agent connects to external data and tools. Yet as soon as engineering teams tried deploying multi-agent enterprise products, two huge gaps emerged that MCP was never meant to solve:

1. **Gap 1: How do autonomous agents across different teams or companies collaborate safely?**
   Suppose your company's internal travel concierge agent (built in LangGraph) must coordinate flight rebooking with an external airline partner's agent (built on a proprietary framework). The partner will never expose its internal reservation database, system prompts, or private memory as raw MCP tools—and rebooking may take minutes, require passenger confirmation on fare differences, or trigger an OAuth flow. Stateful, pausable delegation across trust boundaries goes far beyond stateless tool invocation.
2. **Gap 2: Every backend agent framework and frontend UI kept reinventing fragile custom streaming glue.**
   Swap the backend orchestrator, and every custom SSE parser for streaming tokens, progress steps, human-in-the-loop approval modals, and collaborative canvas state breaks. Plain text chat bubbles simply cannot carry interactive forms, approval cards, and shared live workspace state.

**A2A v1.0** and **AG-UI** close these two boundaries, joining **MCP** to form the 2026 open agent protocol triad.

## The mechanism in one sentence

**MCP connects an agent to its tools and data, A2A v1.0 connects independent opaque agents through signed capability cards and a nine-state task lifecycle, and AG-UI connects any agent backend to user interfaces through typed event streams, JSON Patch state sync, and Generative UI.**

```mermaid
flowchart TB
    USER["User Web / Desktop / Mobile Frontend (React / Vue / Native)"]
    ORCH["Host Orchestrator Agent (Internal, e.g., LangGraph / Custom Harness)"]
    REMOTE["Remote Partner Agent (Separate Framework / External Org, Opaque Execution)"]
    MCP_INT["Internal MCP Servers (Travel Policy DB, ERP, Calendar)"]
    MCP_EXT["Partner MCP Servers (Airline Inventory API, GDS Ticketing)"]

    USER <-->|"AG-UI: SSE Event Stream + STATE_DELTA (RFC 6902) + Frontend Approval Tools"| ORCH
    ORCH <-->|"A2A v1.0: Agent Card + 9-State Task + Artifacts (JSON-RPC / gRPC / HTTP)"| REMOTE
    ORCH <-->|"MCP: Tools / Resources / Prompts"| MCP_INT
    REMOTE <-->|"MCP: Partner Private Tools & Data"| MCP_EXT
```

## Inside mechanism 1: A2A v1.0 for opaque cross-boundary agent interoperability

Originally launched by Google in 2025, contributed to the Linux Foundation, stabilized as **v1.0** on March 12, 2026, and brought under the **Agentic AI Foundation (AAIF)** in August 2026 alongside sister standards like MCP, A2A is built around **opaque execution**: a remote agent behaves like an autonomous external specialist exposing declared skills, input/output modalities, and task states—never leaking its internal prompts, chain of thought, private tools, or memory store.

### 1. Canonical Protobuf model with multi-transport bindings

A2A v1.0 defines one authoritative data schema in **Protocol Buffers (`a2a.proto`)**, mapped cleanly onto three equivalent wire bindings:
- **JSON-RPC 2.0 over HTTP(S)** (paired with Server-Sent Events for streaming);
- **gRPC** (for high-throughput, low-latency enterprise service meshes);
- **HTTP+JSON REST-style binding** (friendly to standard API gateways, WAFs, and cloud proxies).

### 2. Signed Agent Cards (`/.well-known/agent-card.json`)

A remote agent advertises its contract through a machine-readable **Agent Card** typically served at `/.well-known/agent-card.json` (or via a corporate registry), specifying:
- **Identity & endpoints:** name, version, description, supported wire bindings, and service URLs;
- **Capabilities:** support for streaming (`streaming`), asynchronous push webhooks (`pushNotifications`), and extensions;
- **Skills:** structured skill IDs, descriptions, examples, and accepted input/output MIME types (text, structured JSON, PDFs, images);
- **Security schemes:** OAuth 2.0, OIDC, mTLS, or API-key requirements;
- **v1.0 cryptographic signing:** optional **JWS (JSON Web Signature)** signatures allowing callers to verify authenticity before delegating work—defending against card spoofing and man-in-the-middle tampering.

### 3. The nine-state `TaskState` lifecycle

A2A v1.0 replaced earlier lowercase draft strings with nine `proto3`-aligned `SCREAMING_SNAKE_CASE` enum values cleanly separating **active states**, **resumable interrupted states**, and **terminal states**:

```mermaid
stateDiagram-v2
    [*] --> TASK_STATE_SUBMITTED: SendMessage / create task
    TASK_STATE_SUBMITTED --> TASK_STATE_WORKING: Execution begins
    TASK_STATE_SUBMITTED --> TASK_STATE_REJECTED: Policy or scope refusal

    TASK_STATE_WORKING --> TASK_STATE_INPUT_REQUIRED: Needs clarification or user decision
    TASK_STATE_WORKING --> TASK_STATE_AUTH_REQUIRED: Needs OAuth or extra credentials
    TASK_STATE_INPUT_REQUIRED --> TASK_STATE_WORKING: Resume with same taskId & contextId
    TASK_STATE_AUTH_REQUIRED --> TASK_STATE_WORKING: Supply auth token & resume

    TASK_STATE_WORKING --> TASK_STATE_COMPLETED: Final Artifacts produced
    TASK_STATE_WORKING --> TASK_STATE_FAILED: Unrecoverable execution error
    TASK_STATE_WORKING --> TASK_STATE_CANCELED: Caller-initiated cancel
    TASK_STATE_INPUT_REQUIRED --> TASK_STATE_CANCELED: Timeout or caller cancel
    TASK_STATE_AUTH_REQUIRED --> TASK_STATE_CANCELED: Auth declined / canceled

    TASK_STATE_COMPLETED --> [*]
    TASK_STATE_FAILED --> [*]
    TASK_STATE_CANCELED --> [*]
    TASK_STATE_REJECTED --> [*]
```

*(The ninth enum value, `TASK_STATE_UNSPECIFIED`, serves as the `proto3` zero sentinel and is never a valid runtime state transition.)*

Two details make this model genuinely production-ready:
1. **Separation of `contextId` and `taskId`:** Related follow-up tasks share a `contextId` for conversational continuity while each individual delegation carries its own auditable, retryable `taskId`.
2. **First-class interrupted states (`INPUT_REQUIRED` / `AUTH_REQUIRED`):** Real cross-org workflows routinely block waiting for a human confirmation or OAuth consent. Rather than holding an HTTP connection open until timeout, A2A transitions explicitly into a resumable pause, resumes on the exact same `taskId` once input or credentials arrive, and delivers final outputs as immutable **`Artifacts`**.

## Inside mechanism 2: AG-UI for real-time human-agent collaboration

While A2A standardizes backend agent-to-agent delegation, **AG-UI (Agent-User Interaction Protocol)** standardizes the live event wire between *any* agent runtime and *any* user-facing frontend.

### 1. Typed event stream discipline

AG-UI stays intentionally lightweight and framework-agnostic (adopted across LangGraph, CrewAI, Google ADK, Microsoft Agent Framework, and custom runtimes), transmitting categorized events over HTTP + SSE (or optional binary framing) with strict start–delta–end envelopes:

| Event Family | Representative Events | Purpose |
| --- | --- | --- |
| **Run lifecycle** | `RUN_STARTED`, `RUN_FINISHED`, `RUN_ERROR` | Marks the outer boundary and top-level failure status of one agent run |
| **Step granularity** | `STEP_STARTED`, `STEP_FINISHED` | Exposes multi-step plan or graph nodes to live UI progress trackers |
| **Streaming text** | `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`, `TEXT_MESSAGE_END` | Streams incremental assistant text keyed by `messageId` |
| **Tool calls & frontend HITL** | `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`, `TOOL_CALL_RESULT` | Renders live backend tool cards **or hands execution to the frontend** (e.g., an interactive approval dialog returning user consent as tool output) |
| **Shared state sync** | `STATE_SNAPSHOT`, `STATE_DELTA` | Keeps structured workspace state (itineraries, drafts, checklists) synchronized via snapshots plus incremental patches |
| **Extensions & reasoning** | `RAW`, `CUSTOM`, reasoning/subagent events | Streams reasoning summaries, multimodal payloads, or domain-specific UI hooks |

### 2. Low-bandwidth bidirectional state sync with RFC 6902 JSON Patch

In collaborative apps—where user and agent co-edit a trip itinerary, spreadsheet filter, or SQL workspace—resending a 50 KB state object on every tiny tweak wastes bandwidth and causes jarring UI re-renders.

AG-UI adopts **Snapshot + RFC 6902 JSON Patch Delta**:
- Send one full `STATE_SNAPSHOT` on initialization or reconnect to anchor the baseline;
- Emit compact `STATE_DELTA` frames carrying standard RFC 6902 patch ops (`add`, `replace`, `remove`, `move`, `copy`, `test`) as the agent mutates fields;
- When the user edits state directly in the UI, the frontend forwards the updated state on the next run so both sides share one authoritative state tree rather than guessing state from chat prose.

### 3. Three Generative UI patterns

Across the AG-UI ecosystem, teams select from three progressively more open UI patterns based on risk tolerance:

| Pattern | Who Owns Component Code | How It Works | Security & Best Fit |
| --- | --- | --- | --- |
| **Controlled Generative UI** | Frontend engineers author exact React/Vue components | The agent emits typed `TOOL_CALL_*` or `STATE_DELTA` events deciding **which registered component** renders with what props | **Highest determinism & security:** financial approvals, booking confirmations, enterprise dashboards |
| **Declarative Generative UI (e.g., A2UI)** | Frontend maintains an audited catalog of primitive components | The agent outputs a declarative layout schema rendered dynamically from approved primitives | **Balanced flexibility & safety:** dynamic intake forms, adaptive reports, guided troubleshooting |
| **Open / Sandboxed UI (e.g., MCP Apps)** | External agent or MCP server supplies interactive UI fragments | Executed inside strict isolation boundaries (sandboxed `iframe` + tight CSP + scoped message bridge) | **Maximum extensibility, highest isolation bar:** third-party plugins and embedded partner widgets |

## Walk through one scenario: enterprise flight rebooking across all three protocols

Follow one real user action across AG-UI, MCP, and A2A v1.0:

1. **Frontend request (AG-UI):** An employee clicks *"Move tomorrow's CA1831 flight to the afternoon"* inside a React travel app. The browser opens a run against the company's Orchestrator Agent, receiving `RUN_STARTED` and `STEP_STARTED("check_policy")` over SSE.
2. **Internal policy lookup (MCP):** The Orchestrator queries an internal **MCP Server** (`expense_policy.get_rebooking_cap`) and learns the employee's auto-approved fare-delta limit is `USD 150`. It emits an AG-UI `STATE_DELTA` updating the sidebar itinerary card to `"checking_airline"`.
3. **Cross-org delegation (A2A v1.0):** The Orchestrator fetches the external partner's `/.well-known/agent-card.json`, verifies its JWS signature and `flight_rebooking` skill, and sends an A2A `SendMessage` request, receiving `taskId="task_8921"` (`TASK_STATE_SUBMITTED` -> `TASK_STATE_WORKING`).
4. **Bridging an A2A pause into an AG-UI approval card:** The partner agent computes a fare difference of `USD 210` (above the `USD 150` auto-cap) and transitions the task to **`TASK_STATE_INPUT_REQUIRED`** with structured fare details. Catching that pause, the Orchestrator emits:
   - An AG-UI `STATE_DELTA` writing the fare breakdown into shared UI state;
   - An AG-UI frontend tool call (`TOOL_CALL_START("approve_fare_delta")` + args), triggering a Controlled Generative UI approval card with *"Approve & notify manager"* / *"Cancel"* buttons.
5. **Approval -> A2A resume -> completion:** The employee clicks *"Approve."* The browser posts `TOOL_CALL_RESULT(approved=true)` back; the Orchestrator resumes the **exact same `taskId="task_8921"` and `contextId`** over A2A; the partner transitions `TASK_STATE_INPUT_REQUIRED` -> `TASK_STATE_WORKING` -> **`TASK_STATE_COMPLETED`** and returns the confirmed e-ticket `Artifact`. The Orchestrator patches the live itinerary via `STATE_DELTA` and closes with `TEXT_MESSAGE_*` and `RUN_FINISHED`.

Zero brittle regex scraping over prose chat bubbles—and neither organization ever exposed its private internals.

## Minimal engineering implementation: A2A task state guard and AG-UI delta stream

The Python 3.12+ module below implements a strict **A2A v1.0 nine-state lifecycle guard** alongside an **AG-UI SSE / RFC 6902 `STATE_DELTA` emitter**:

```python
from __future__ import annotations

import json
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class A2ATaskState(StrEnum):
    UNSPECIFIED = "TASK_STATE_UNSPECIFIED"
    SUBMITTED = "TASK_STATE_SUBMITTED"
    WORKING = "TASK_STATE_WORKING"
    INPUT_REQUIRED = "TASK_STATE_INPUT_REQUIRED"
    AUTH_REQUIRED = "TASK_STATE_AUTH_REQUIRED"
    COMPLETED = "TASK_STATE_COMPLETED"
    FAILED = "TASK_STATE_FAILED"
    CANCELED = "TASK_STATE_CANCELED"
    REJECTED = "TASK_STATE_REJECTED"


ALLOWED_TRANSITIONS: dict[A2ATaskState, set[A2ATaskState]] = {
    A2ATaskState.SUBMITTED: {
        A2ATaskState.WORKING,
        A2ATaskState.REJECTED,
        A2ATaskState.CANCELED,
    },
    A2ATaskState.WORKING: {
        A2ATaskState.INPUT_REQUIRED,
        A2ATaskState.AUTH_REQUIRED,
        A2ATaskState.COMPLETED,
        A2ATaskState.FAILED,
        A2ATaskState.CANCELED,
    },
    A2ATaskState.INPUT_REQUIRED: {
        A2ATaskState.WORKING,
        A2ATaskState.CANCELED,
        A2ATaskState.FAILED,
    },
    A2ATaskState.AUTH_REQUIRED: {
        A2ATaskState.WORKING,
        A2ATaskState.CANCELED,
        A2ATaskState.FAILED,
    },
    A2ATaskState.COMPLETED: set(),
    A2ATaskState.FAILED: set(),
    A2ATaskState.CANCELED: set(),
    A2ATaskState.REJECTED: set(),
    A2ATaskState.UNSPECIFIED: set(),
}


@dataclass
class A2ATask:
    task_id: str
    context_id: str
    state: A2ATaskState = A2ATaskState.SUBMITTED
    artifacts: list[dict[str, Any]] = field(default_factory=list)

    def transition(self, next_state: A2ATaskState) -> None:
        if next_state not in ALLOWED_TRANSITIONS[self.state]:
            raise ValueError(f"Illegal A2A transition: {self.state} -> {next_state}")
        self.state = next_state


def format_ag_ui_sse(event_type: str, payload: dict[str, Any]) -> str:
    """Encode a typed AG-UI event as a standard Server-Sent Events data frame."""
    frame = {"type": event_type, **payload}
    return f"data: {json.dumps(frame, ensure_ascii=False)}\n\n"


def emit_rebooking_approval_events(
    run_id: str,
    tool_call_id: str,
    fare_delta_usd: int,
    new_flight: str,
) -> list[str]:
    """Emit AG-UI state delta + frontend approval tool when an A2A task pauses for input."""
    return [
        format_ag_ui_sse(
            "STATE_DELTA",
            {
                "runId": run_id,
                "delta": [
                    {"op": "replace", "path": "/booking/status", "value": "awaiting_user_approval"},
                    {"op": "add", "path": "/booking/proposedFlight", "value": new_flight},
                    {"op": "add", "path": "/booking/fareDeltaUsd", "value": fare_delta_usd},
                ],
            },
        ),
        format_ag_ui_sse(
            "TOOL_CALL_START",
            {"toolCallId": tool_call_id, "toolCallName": "approve_fare_delta"},
        ),
        format_ag_ui_sse(
            "TOOL_CALL_ARGS",
            {
                "toolCallId": tool_call_id,
                "delta": json.dumps(
                    {"flight": new_flight, "fareDeltaUsd": fare_delta_usd},
                    ensure_ascii=False,
                ),
            },
        ),
        format_ag_ui_sse("TOOL_CALL_END", {"toolCallId": tool_call_id}),
    ]
```

Inspect a remote A2A Agent Card discovery endpoint from the shell:

```bash
# macOS / Linux (Bash)
curl -fsSL https://partner-agent.example.com/.well-known/agent-card.json | python3 -m json.tool
```

```powershell
# Windows (PowerShell)
Invoke-RestMethod -Uri "https://partner-agent.example.com/.well-known/agent-card.json" | ConvertTo-Json -Depth 6
```

## How to evaluate protocol maturity and evidence

Unlike empirical ML papers, open protocols are evaluated by **governance neutrality, schema discipline, and cross-vendor interoperability**:

- **A2A v1.0:** Contributed to the Linux Foundation, stabilized as v1.0 in March 2026, and moved under **AAIF** governance in August 2026 alongside MCP, backed by an authoritative `a2a.proto` schema, JWS-signed Agent Cards, and official multi-language SDKs (Python, Go, Java, JavaScript, .NET, Rust).
- **AG-UI:** Open, lightweight specification widely adopted across major agent frameworks (LangGraph, CrewAI, Google ADK, Microsoft Agent Framework) that reuses proven Web standards (SSE, RFC 6902 JSON Patch) rather than inventing proprietary transport layers.

> [!warning] Evidence boundaries
> - **Wire compatibility does not guarantee domain semantics:** Two agents that speak valid A2A v1.0 can still fail if they disagree on tax codes, refund windows, or domain error semantics. Protocol standards standardize envelopes and state machines, not business-domain contract testing.
> - **Network protocols carry operational tax:** Do not put in-process subagents inside one team's repository behind A2A RPC servers just for architectural aesthetics; direct SDK subagent calls (see [[18-claude-code-and-modern-coding-agent-architecture|Claude Code]]) have lower latency and simpler debugging.
> - **Open Generative UI raises XSS and privilege risks:** Controlled UI components are tightly bounded, whereas rendering untrusted third-party UI fragments (such as Open / MCP Apps) demands strict sandboxed `iframe` isolation, tight CSP headers, and least-privilege messaging.

## Engineering trade-offs and common failure modes

| Decision / Failure Mode | Surface Symptom | Root Cause | Sound Architectural Boundary |
| --- | --- | --- | --- |
| **Turning internal subagents into A2A microservices** | 5x latency inflation and painful distributed tracing for simple tasks | Using a cross-org interoperability protocol as an internal module boundary | **Keep single-team subagents in-process**; adopt A2A when crossing org boundaries, heterogeneous languages/frameworks, or independent release cycles |
| **Forcing long-running delegation into MCP, or simple CRUD into A2A** | Frequent tool timeouts, or heavy nine-state machinery around a weather lookup | Blurring stateless/short tools (MCP) with stateful/pausable autonomous delegation (A2A) | Use **MCP** for deterministic APIs, DB queries, and data reads; use **A2A** for multi-step autonomous tasks that can pause (`INPUT_REQUIRED`) or run asynchronously |
| **Trusting remote Agent Cards without verification** | Indirect prompt injection or supply-chain spoofing enters orchestrator context | Feeding unsigned third-party card text or remote Artifacts into trusted system instructions | Verify JWS signatures and allowlists; treat remote Artifacts strictly as **untrusted external data** and scope OAuth tokens tightly |
| **Corrupted frontend state after SSE drop** | Approval cards freeze or submit twice after mobile network handoff | Relying solely on `STATE_DELTA` without resyncing `STATE_SNAPSHOT` or idempotent tool IDs | Always resync full `STATE_SNAPSHOT` on reconnect and require idempotent `toolCallId` handling on frontend approval callbacks |

## Historical contribution, modern engineering mapping, and neighboring readings

**A2A v1.0 and AG-UI complete the transformation of AI agents into a layered, interoperable Web-style protocol stack.** Just as HTTP, REST/gRPC, and SSE freed traditional software from monolithic lock-in, **MCP (tools/context) + A2A v1.0 (inter-agent delegation) + AG-UI (human-agent UI)** let teams swap frameworks freely, partner securely across organizational lines, and move users beyond fragile plain-text chat boxes into real collaborative applications.

In our v3 curriculum, these specifications map directly into:
- [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]]: multi-agent topologies, A2A v1.0 contract validation, AG-UI state synchronization, and Generative UI engineering.
- [[mcp/00-index|Model Context Protocol (MCP 2026)]]: southbound tool/resource protocols, OAuth authorization, and Streamable HTTP transports.
- [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]: zero-trust cross-org auth, signed Agent Card verification, indirect prompt-injection defenses, and sandboxed UI isolation.

**Relationship to neighboring readings:** [[06-autogen-multi-agent-conversation-programming|AutoGen]] pioneered in-process multi-agent conversation programming; [[07-mcp-an-open-protocol-for-external-systems|MCP]] standardized southbound connectivity to tools and context; A2A v1.0 and AG-UI extend open standardization horizontally across autonomous agents and upward into real-time collaborative user interfaces.

## Check that you can apply the mechanism

### 1. Assign MCP, A2A v1.0, or AG-UI to each requirement and justify your choice: (a) querying an internal PostgreSQL orders database; (b) delegating a two-day insurance claim to an external logistics partner's autonomous agent that may request follow-up documents; (c) rendering a live progress tracker and e-signature approval modal in the browser.

<details>
<summary>Show Reference Answer & Explanation</summary>

- **(a) Internal PostgreSQL orders query -> MCP:** A deterministic, short-lived southbound data/tool call cleanly modeled via MCP Tools or Resources.
- **(b) External logistics partner's two-day claim agent -> A2A v1.0:** Crosses an organizational trust boundary (opaque partner implementation), spans days asynchronously, and requires resumable document requests—exactly matching signed Agent Cards, `TASK_STATE_INPUT_REQUIRED`, and push webhooks.
- **(c) Browser progress bar and e-signature modal -> AG-UI:** Real-time human-agent UX best driven by `STEP_*`, `STATE_DELTA` (RFC 6902 JSON Patch), and a Controlled Generative UI frontend tool call, decoupled from whichever backend agent framework runs underneath.

</details>

### 2. Why does A2A v1.0 maintain both `TASK_STATE_INPUT_REQUIRED` and `TASK_STATE_AUTH_REQUIRED` as distinct resumable states instead of collapsing them into one generic `PAUSED` state?

<details>
<summary>Show Reference Answer & Explanation</summary>

Because the caller must route them through **completely different security and control paths**:
- **`TASK_STATE_INPUT_REQUIRED`** signals a domain-level decision or missing business input (e.g., approving a fare difference), handled via orchestrator context or a user-facing business prompt.
- **`TASK_STATE_AUTH_REQUIRED`** signals missing authentication or OAuth consent. Credentials and OAuth tokens **must never flow as raw chat prose through an LLM prompt**—the client runtime or auth middleware must fulfill credentials over a secure out-of-band channel before resuming the task. Distinguishing the two states at the protocol level enforces that boundary cleanly.

</details>

### 3. Why does AG-UI combine `STATE_SNAPSHOT` with RFC 6902 JSON Patch `STATE_DELTA` rather than sending full state on every change—or sending deltas alone?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Why not full state every time:** Real workspace state (drafts, filters, nested task plans) can span tens or hundreds of kilobytes. Resending the entire object for single-field tweaks wastes bandwidth, causes unnecessary full-tree UI re-renders, and hides which specific field changed.
- **Why not deltas alone:** RFC 6902 patches are relative operations that corrupt state if even one frame is dropped during initial load, page refresh, or mobile SSE reconnection. Pairing `STATE_SNAPSHOT` as the authoritative anchor/resync baseline with `STATE_DELTA` for low-overhead incremental updates delivers both efficiency and resilience.

</details>

### 4. A startup splits its single-repo coding agent's search, edit, and test-review subagents into separate HTTP/JSON-RPC A2A v1.0 microservices—and immediately suffers higher latency and painful debugging. What went wrong, and when is A2A genuinely warranted?

<details>
<summary>Show Reference Answer & Explanation</summary>

**What went wrong:** Applying a cross-boundary interoperability protocol to tightly coupled modules inside one team's repository introduces serialization, network hops, auth plumbing, and distributed failure modes with zero organizational decoupling benefit.

**When A2A v1.0 pays off:**
1. **Cross-organization or vendor boundaries**, where remote agents are opaque black boxes;
2. **Heterogeneous enterprise teams** running separate languages, frameworks, and independent release cadences;
3. **Long-running asynchronous workflows** requiring durable `taskId` state machines, resumable pauses (`INPUT_REQUIRED` / `AUTH_REQUIRED`), and webhook notifications.
Inside a single codebase, lightweight in-process subagent calls with isolated context are faster, simpler, and easier to test.

</details>

## Verified references

1. Linux Foundation / Agentic AI Foundation (AAIF). *Agent2Agent (A2A) Protocol Specification v1.0*. https://a2a-protocol.org/
2. AG-UI Protocol Contributors / CopilotKit. *AG-UI (Agent-User Interaction) Protocol Documentation & Specification*. https://docs.ag-ui.com/ and https://github.com/ag-ui-protocol/ag-ui
3. IETF RFC 6902. *JavaScript Object Notation (JSON) Patch*. https://datatracker.ietf.org/doc/html/rfc6902

Previous: [[16-tau-bench-tool-agent-user-policy-and-pass-k-evaluation|τ-bench]] · Next: [[18-claude-code-and-modern-coding-agent-architecture|Claude Code and Modern Coding Agent Architecture]] · Back to the [[index|landmark reading index]]
