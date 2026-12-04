---
title: "A2A v1.0 Protocol Deep Dive: Agent Card Discovery, the 9-State Task Machine, and Artifact Lifecycle"
tags:
  - a2a
  - interoperability
  - agent-card
  - task-lifecycle
  - protocol
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 多Agent协作与互操作协议/05-A2A-v1.0协议深度解析.md
translation_source_hash: 911874c15d6e882c8ab428739d57eeaa4ad3e859abf99db0b7bd84fc7c36ee23
translation_route: zh-CN/多Agent协作与互操作协议/05-A2A-v1.0协议深度解析
translation_default_route: zh-CN/多Agent协作与互操作协议/05-A2A-v1.0协议深度解析
---

# A2A v1.0 Protocol Deep Dive: Agent Card Discovery, the 9-State Task Machine, and Artifact Lifecycle

> [!abstract] Core Mental Model
> - **A2A (Agent2Agent) is not "MCP with another name"—it is an opaque cross-vendor agent interoperability protocol**: remote agents keep their prompts, internal tools, private memory, and frameworks completely hidden while collaborating through four standardized primitives: **Agent Card, Message, Task, and Artifact**.
> - **A2A v1.0 introduces three critical structural upgrades over early v0.3 drafts**: `supportedInterfaces[]` replaces top-level `url`/`preferredTransport`, **member-based mutually exclusive `Part`** fields (`text` / `raw` / `url` / `data`) replace the legacy `kind` discriminator, and the task lifecycle standardizes on **9 Protobuf-style `TASK_STATE_*` enum values**.
> - **Terminal immutability and artifact grounding protect production reliability**: once a Task enters `COMPLETED`, `FAILED`, `CANCELED`, or `REJECTED`, delayed or replayed events must never regress it back to `WORKING`, and completed tasks deliver verifiable structured `Artifacts`.

> [!info] Dynamic Protocol Baseline Note
> This lesson reflects the A2A Protocol v1.0 specification (Linux Foundation open standard, checked `2026-12-04`). When integrating with external partner agents, verify negotiated `protocolVersion` compatibility against the official specification and Technology Compatibility Kit (TCK).

## Why You Need A2A Even When You Already Use MCP

A common first question is: "I can expose remote services as MCP tools—why introduce A2A?"

Consider a concrete enterprise workflow: your procurement agent needs an external logistics partner's customs-clearance agent to process a cross-border shipment. Four properties immediately break simple tool-calling abstractions:
1. **Long-running, interruptible execution**: clearance may span 20 minutes or 2 days, pausing mid-flight to ask for a missing certificate (`INPUT_REQUIRED`) or secondary OAuth consent (`AUTH_REQUIRED`).
2. **Opaque autonomy**: your partner will never expose its internal compliance prompts, private rules, or customs APIs as raw tools—they only accept a goal and manage execution internally.
3. **Structured multimodal deliverables (Artifacts)**: results arrive as versioned, stream-appendable `Artifacts` carrying stable `artifactId`s and typed `Parts` (structured JSON `data`, PDF `url` references, or inline `raw` bytes).
4. **Dynamic capability discovery**: clients inspect a standardized **Agent Card** to negotiate protocol bindings (`HTTP+JSON`, `JSONRPC`, `GRPC`), streaming support, authentication schemes, and discrete `skills`.

In one sentence: **MCP is vertical (Agent $\leftrightarrow$ Tools & Data), while A2A is horizontal (Agent $\leftrightarrow$ Autonomous Agent)**.

## The Four A2A v1.0 Primitives and 9-State Task Lifecycle

```mermaid
flowchart LR
    C["A2A Client (Caller Agent)"] -- "1. GET /.well-known/agent-card.json" --> CARD["Agent Card (Capabilities / Interfaces / Skills / Auth)"]
    C -- "2. SendMessage / SendStreamingMessage (Message + Parts)" --> S["A2A Server (Remote Agent)"]
    S -- "3. Create or Advance Task (stable id + contextId)" --> TASK["Task State Machine (9 TASK_STATE_* Enums)"]
    TASK -- "4. Incremental or Final Output" --> ART["Artifacts (unique artifactId + exclusive Parts)"]
    ART --> C
```

### 1. Agent Card Discovery (v1.0 vs. v0.3 Migration Traps)

Remote agents publish their **Agent Card** at well-known URI `https://<host>/.well-known/agent-card.json` (or an enterprise registry). A production-compliant A2A v1.0 card looks like this:

```json
{
  "name": "Research Brief Agent",
  "description": "Produces source-bounded research briefs.",
  "version": "2.3.1",
  "supportedInterfaces": [
    {
      "url": "https://agents.example.com/research/a2a",
      "protocolBinding": "HTTP+JSON",
      "protocolVersion": "1.0",
      "tenant": "research-workspace"
    }
  ],
  "capabilities": {
    "streaming": true,
    "pushNotifications": false
  },
  "defaultInputModes": ["text/plain", "application/json"],
  "defaultOutputModes": ["application/json"],
  "skills": [
    {
      "id": "research-brief",
      "name": "Research brief",
      "description": "Builds a cited brief from an approved source set.",
      "tags": ["research", "citations"]
    }
  ]
}
```

**Critical v0.3 $\to$ v1.0 breaking changes to validate**:
- Top-level `url` and `preferredTransport` are gone; **v1.0 consolidates endpoints inside `supportedInterfaces[]`**, supporting multiple bindings (`JSONRPC`, `GRPC`, `HTTP+JSON`, or custom absolute URIs) plus optional `tenant` scoping.
- Production policy enforces **absolute HTTPS URLs** on every interface endpoint, rejecting plaintext HTTP and ambiguous relative paths.
- `skills[].id` must be unique within the card, and `defaultInputModes`, `defaultOutputModes`, and `skills[].tags` must be non-empty string lists.

### 2. The 9-State `TASK_STATE_*` Machine

A2A v1.0 models long-running task lifecycles through **9 explicit enum values** across active, interrupted-waiting, and immutable terminal groups:

```mermaid
stateDiagram-v2
    [*] --> TASK_STATE_SUBMITTED: "Task accepted"
    TASK_STATE_SUBMITTED --> TASK_STATE_WORKING: "Execution started"
    TASK_STATE_SUBMITTED --> TASK_STATE_REJECTED: "Pre-flight policy deny"
    TASK_STATE_SUBMITTED --> TASK_STATE_CANCELED: "Canceled before start"

    TASK_STATE_WORKING --> TASK_STATE_INPUT_REQUIRED: "Needs additional user/caller input"
    TASK_STATE_WORKING --> TASK_STATE_AUTH_REQUIRED: "Needs extra OAuth / authorization"
    TASK_STATE_INPUT_REQUIRED --> TASK_STATE_WORKING: "Caller supplies follow-up Message on same taskId"
    TASK_STATE_AUTH_REQUIRED --> TASK_STATE_WORKING: "Authorization granted"

    TASK_STATE_WORKING --> TASK_STATE_COMPLETED: "Finished with verifiable Artifacts"
    TASK_STATE_WORKING --> TASK_STATE_FAILED: "Unrecoverable execution error"
    TASK_STATE_WORKING --> TASK_STATE_CANCELED: "CancelTask invoked"
    TASK_STATE_WORKING --> TASK_STATE_REJECTED: "Runtime policy rejection"

    TASK_STATE_INPUT_REQUIRED --> TASK_STATE_CANCELED: "Timeout or caller cancel"
    TASK_STATE_AUTH_REQUIRED --> TASK_STATE_CANCELED: "Auth declined or canceled"
```

| State Enum | Group | Runtime Meaning & Client Behavior |
| --- | --- | --- |
| `TASK_STATE_UNSPECIFIED` | Placeholder | Protobuf zero value; **rejected in live execution baselines** |
| `TASK_STATE_SUBMITTED` | Active | Accepted durably by server, queued for execution |
| `TASK_STATE_WORKING` | Active | Remote agent actively reasoning, calling internal tools, or streaming artifacts |
| `TASK_STATE_INPUT_REQUIRED` | Interrupted | Paused waiting for a follow-up `Message` carrying the same `taskId` and `contextId` |
| `TASK_STATE_AUTH_REQUIRED` | Interrupted | Paused pending secondary OAuth/delegated authorization |
| `TASK_STATE_COMPLETED` | **Terminal (Immutable)** | Succeeded; must include valid non-empty `artifacts` under strict baselines |
| `TASK_STATE_FAILED` | **Terminal (Immutable)** | Terminally failed with diagnostic details; cannot silently re-enter `WORKING` |
| `TASK_STATE_CANCELED` | **Terminal (Immutable)** | Canceled by caller or control plane; immune to stale replay revival |
| `TASK_STATE_REJECTED` | **Terminal (Immutable)** | Explicitly declined by remote policy or guardrails |

### 3. Member-Based v1.0 `Part` and `Artifact` Lifecycle

Every `Part` inside a `Message` or `Artifact` uses **member-based discrimination** (matching Protobuf `oneof` semantics): each object must contain **exactly one of `text`, `raw`, `url`, or `data`**, with the legacy v0.3 `kind` field strictly prohibited:

- `text`: UTF-8 string content (`text/plain`, `text/markdown`).
- `data`: native structured JSON payload (`application/json`) for strict machine-to-machine handoffs.
- `raw`: inline binary bytes encoded as strict valid Base64 in JSON payloads.
- `url`: absolute HTTP(S) URI pointing to large out-of-band blobs (keeping multi-megabyte PDFs out of JSON envelopes).

Two critical Artifact invariants:
1. **Unique `artifactId` + incremental streaming**: large outputs stream across `TaskArtifactUpdateEvent` chunks keyed by `artifactId` (`append` / `lastChunk`).
2. **Immutable `(id, contextId)` identity across snapshots**: neither Task ID nor Context ID may mutate across a task's update stream.

## Practical Code: Before / After v0.3 vs. Strict v1.0 Validator

```python
# Before (Legacy v0.3): deprecated kind discriminator & lowercase state string
legacy_part = {"kind": "text", "text": "report ready"}
legacy_status = {"state": "completed"}  # v1.0 requires TASK_STATE_COMPLETED
```

```python
# After (A2A v1.0 baseline): member-based Part checks & terminal immutability guard
import base64
import binascii
from typing import Any
from urllib.parse import urlparse

CONTENT_MEMBERS = frozenset({"text", "raw", "url", "data"})
TERMINAL_STATES = frozenset(
    {
        "TASK_STATE_COMPLETED",
        "TASK_STATE_FAILED",
        "TASK_STATE_CANCELED",
        "TASK_STATE_REJECTED",
    }
)


def validate_v1_part(part: dict[str, Any]) -> None:
    if "kind" in part:
        raise ValueError("v0.3 'kind' discriminator is forbidden in A2A v1.0")
    present = CONTENT_MEMBERS.intersection(part.keys())
    if len(present) != 1:
        raise ValueError(f"A2A v1.0 Part must have exactly one of {sorted(CONTENT_MEMBERS)}, got {sorted(present)}")

    if "text" in part and not isinstance(part["text"], str):
        raise ValueError("Part.text must be a string")
    if "url" in part:
        parsed = urlparse(str(part["url"]))
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("Part.url must be an absolute HTTP(S) URL")
    if "raw" in part:
        raw_val = part["raw"]
        if not isinstance(raw_val, str) or not raw_val.strip():
            raise ValueError("Part.raw must be a non-empty base64 string")
        try:
            base64.b64decode(raw_val, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("Part.raw contains invalid base64 encoding") from exc


def assert_legal_transition(prev_state: str | None, next_state: str) -> None:
    if next_state == "TASK_STATE_UNSPECIFIED":
        raise ValueError("TASK_STATE_UNSPECIFIED cannot be emitted in runtime snapshots")
    if prev_state in TERMINAL_STATES and next_state != prev_state:
        raise ValueError(f"Illegal terminal regression: {prev_state} -> {next_state}")
```

### Run This Course's Built-In A2A v1.0 Contract Validator

```bash
# macOS / Linux (Bash)
python3 -B "content/example-resources/en/multi-agent-and-protocols/examples/a2a/a2a_contract_validator.py" \
  --cases "content/example-resources/en/multi-agent-and-protocols/examples/a2a/a2a_cases.json"
```

```powershell
# Windows (PowerShell)
python -B "content\example-resources\en\multi-agent-and-protocols\examples\a2a\a2a_contract_validator.py" `
  --cases "content\example-resources\en\multi-agent-and-protocols\examples\a2a\a2a_cases.json"
```

## Engineering Tradeoffs: When to Use A2A vs. Simpler Alternatives

| Dimension | In-Process Subagent | MCP 2026 | A2A v1.0 |
| --- | --- | --- | --- |
| **Target Entity** | Scoped helper inside the same repo | Tools, data resources, prompt templates | **Independent opaque remote agent** |
| **Interaction Model** | Fast sync or local async | Predominantly request/response tool calls | **Long-running async tasks, `INPUT_REQUIRED` pauses, typed Artifacts** |
| **Ops Overhead** | Lowest (in-memory call) | Moderate (stdio / Streamable HTTP) | Higher (HTTPS, discovery, cross-tenant auth, durable state) |
| **Common Misuse** | Tightly coupling external vendor logic in-process | Jamming a multi-turn autonomous remote agent into a blocking tool | **Spinning up A2A HTTP servers between 3 local helpers in one Python repo** |

## Self-Check

1. In A2A v1.0, why must each `Part` contain **exactly one** of `text`, `raw`, `url`, or `data` rather than packing `"text"` and `"data"` into the same object?

<details>
<summary>Show Reference Answer & Explanation</summary>

A2A v1.0 models `Part` content as a strict mutually exclusive union (matching Protobuf `oneof`). Allowing multiple content members in one object causes cross-SDK deserialization ambiguity (one runtime reads `text` and drops `data`, another fails parsing). To ship both a human-readable summary and structured JSON in one Artifact, place **two separate `Part` entries** inside `artifact.parts`.

</details>

2. Suppose a client receives `TASK_STATE_COMPLETED` for `task-001`, and 2 seconds later an out-of-order SSE/webhook delivery arrives saying `TASK_STATE_WORKING` for the same `task-001`. Why must the client reject that regression?

<details>
<summary>Show Reference Answer & Explanation</summary>

`COMPLETED`, `FAILED`, `CANCELED`, and `REJECTED` are **irreversible terminal states**. Allowing delayed events to revert a completed task back to `WORKING` hangs user interfaces indefinitely or tricks orchestrators into launching duplicate retries. Clients must enforce terminal monotonicity locally; follow-up work on a finished task opens a **new `Task`** linked under the same `contextId`.

</details>

3. A remote customs-clearance agent discovers that a required commercial invoice PDF is missing. Should it transition the task to `TASK_STATE_FAILED` or `TASK_STATE_INPUT_REQUIRED`, and why?

<details>
<summary>Show Reference Answer & Explanation</summary>

Transition to **`TASK_STATE_INPUT_REQUIRED`** with a clear message describing the missing artifact and accepted MIME types. `FAILED` terminally closes the task and discards completed pre-checks, whereas `INPUT_REQUIRED` suspends the task cleanly so the client can supply the invoice in a follow-up `Message` on the same `taskId` and resume directly into `TASK_STATE_WORKING`.

</details>

## References

- Agent2Agent (A2A) Protocol Specification v1.0 (Linux Foundation): https://a2a-protocol.org/latest/specification/
- A2A Official Repository: https://github.com/a2aproject/A2A
- Companion Validator: [a2a_contract_validator.py](examples/a2a/a2a_contract_validator.py) and [a2a_cases.json](examples/a2a/a2a_cases.json)
