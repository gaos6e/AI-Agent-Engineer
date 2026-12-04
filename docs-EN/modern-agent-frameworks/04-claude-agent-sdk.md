---
title: "Claude Agent SDK: Computer-and-Shell Harness, Deterministic Hooks, and In-Process MCP"
tags:
  - ai-agent-engineer
  - claude-agent-sdk
  - harness-engineering
  - hooks
  - mcp
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 现代Agent框架与SDK/04-Claude-Agent-SDK.md
translation_source_hash: 011e206bd9ac92e5798216b7f54c74ebda1c64621a36466996f7d4b4e4241108
translation_route: zh-CN/现代Agent框架与SDK/04-Claude-Agent-SDK
translation_default_route: zh-CN/现代Agent框架与SDK/04-Claude-Agent-SDK
---

# Claude Agent SDK: Computer-and-Shell Harness, Deterministic Hooks, and In-Process MCP

> [!abstract] Core Mental Model
> - **A paradigm flip: "give the agent a controlled computer rather than 50 brittle custom APIs"**: Extracted from the core runtime powering Claude Code, the Claude Agent SDK treats filesystem operations (`Read`/`Edit`/`Glob`/`Grep`) and sandboxed Bash as universal meta-tools for gathering context, taking action, and verifying results.
> - **Probabilistic reasoning belongs in the model; deterministic enforcement belongs in Hooks**: Never rely solely on prompts begging the model not to touch `.env` or run `rm -rf`. SDK lifecycle **Hooks** (`PreToolUse`, `PostToolUse`, `Stop`) enforce deterministic code-level allow/deny decisions and input rewriting right at the execution boundary.
> - **In-Process MCP removes IPC friction**: Alongside standard external MCP servers, `@tool` + `create_sdk_mcp_server` exposes business tools directly inside your host Python or TypeScript process—no sidecar processes, no IPC serialization lag, direct access to memory pools.
> - **Built-in long-horizon ergonomics**: Ships out of the box with progressive `Agent Skills` loading, automatic context compaction, `session_id` resume, and context-isolated subagents.

## The Problem and Intuition: Why 50 Custom RPC Tools Often Lose to Filesystem + Bash + Hooks

Suppose you are building an "SRE Incident Root-Cause Analysis Agent." The traditional playbook is writing 30 bespoke tools: `get_nginx_log_by_minute`, `filter_json_field`, `diff_k8s_yaml`, `parse_stacktrace`, `count_5xx_by_pod`. On day one in production, an unexpected log format arrives that none of your bespoke tools handle—while the 30 tool schemas alone eat 9,000 prompt tokens and degrade tool selection accuracy.

Now flip to the **computer-centered harness model of the Claude Agent SDK**:
- Mount read-only log snapshots, exported Kubernetes manifests, and historical runbooks into an **ephemeral isolated workspace (container or microVM sandbox)**;
- Give the agent minimal general-purpose meta-tools (`Read`, `Grep`, `Glob`, `Bash`) plus a couple of strongly typed domain tools (e.g., an in-process MCP tool querying your SLO metrics);
- Let the agent compose `jq`, `awk`, or short Python scripts dynamically to cross-check hypotheses and verify claims;
- Enforce strict boundaries via a deterministic **`PreToolUse` Hook** plus OS-level sandboxing so autonomy stays safely inside the cage.

This pattern—deeply explored in [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]—repeatedly outperforms massive rigid tool catalogs on open-ended investigative and engineering workloads.

## Architecture and Mechanics: Runtime Harness, Hook Interception, and In-Process MCP

```mermaid
flowchart TD
    Host["Host Application Service (Python / TypeScript)"] --> Opt["ClaudeAgentOptions (allowed_tools / permission_mode / hooks / mcp_servers)"]
    Opt --> Harness["Claude Agent SDK Runtime Harness"]

    subgraph Loop["Autonomous Loop (Auto-Compaction & Session Resume)"]
        Harness --> Model["Claude Reasoning + Progressive Agent Skills"]
        Model --> Call["Emit Tool Request"]
        Call --> Pre{"PreToolUse Hooks (Deterministic Code Gate)"}
        Pre -- "permissionDecision='deny'" --> FeedErr["Return Structured Denial for Self-Correction"]
        Pre -- "allow / updatedInput" --> Dispatch{"Tool Dispatch"}
        Dispatch --> Builtin["Built-In Computer Tools (Read / Edit / Grep / Glob / Sandboxed Bash)"]
        Dispatch --> InProc["In-Process MCP Server (Host-Memory Business Tools)"]
        Dispatch --> ExtMCP["External Standard MCP Server (stdio / Streamable HTTP)"]
        Dispatch --> Sub["Isolated Subagent (Dedicated Context Window)"]
        Builtin --> Post["PostToolUse Hooks (Audit Log / Linter / Redaction)"]
        InProc --> Post
        ExtMCP --> Post
        Sub --> Post
        Post --> Model
        FeedErr --> Model
    end

    Model -- "Task Complete" --> Stop["Stop Hook (Deterministic Verification Gate)"]
    Stop --> Host
```

### Four Core Primitives to Master

1. **`query()` vs. `ClaudeSDKClient`**
   - For single-shot batch or CI jobs (automated PR review, nightly log audits), iterate over the async generator `query(prompt=..., options=...)`.
   - For multi-turn sessions, mid-run interruption, dynamic user steering, or resuming across reconnects, use the stateful `ClaudeSDKClient` context manager and persist `session_id` for `resume=session_id`.
2. **Deterministic Lifecycle Hooks**
   Prompts are soft probabilistic nudges; Hooks are 100% deterministic code:
   - `PreToolUse`: Matches specific tools (`"Bash"`, `"Edit|Write"`) before execution to return `deny` with an actionable reason or rewrite arguments via `updatedInput`.
   - `PostToolUse`: Runs immediately after tool execution and before the result re-enters context—ideal for auto-running linters/tests, redacting leaked secrets, or writing compliance logs.
   - `Stop`: Gates loop termination; if required verification tests are still failing, the `Stop` hook can reject completion and feed failure details back into the loop.
3. **In-Process MCP (`create_sdk_mcp_server`)**
   Standard external MCP servers require spawning child processes (`stdio`) or running network servers. `create_sdk_mcp_server` registers `@tool` functions directly inside your host Python/TS process so they reuse live database pools, Redis clients, or auth contexts with zero IPC overhead, while preserving standard MCP tool namespacing (`mcp__ops__query_service_slo`).
4. **Isolated Subagents and Progressive Skills**
   Registering read-only specialists via `AgentDefinition` (e.g., a `log-miner` restricted to `Read`/`Grep`/`Glob` running on a fast small model) keeps megabytes of noisy log inspection out of the main agent's context window. Meanwhile, workspace [[agent-skills/00-index|Agent Skills]] load lazily on demand instead of bloating turn one.

## Concrete Code: SRE Triage Agent with `PreToolUse` Guardrail and In-Process MCP

This Python 3.12+ example combines an in-process MCP telemetry tool, a deterministic `PreToolUse` shell guardrail, a read-only subagent, and hard turn/cost caps:

```python
from __future__ import annotations

import asyncio
import os
import re
from typing import Any

from claude_agent_sdk import (
    AgentDefinition,
    AssistantMessage,
    ClaudeAgentOptions,
    ClaudeSDKClient,
    HookMatcher,
    ResultMessage,
    TextBlock,
    create_sdk_mcp_server,
    tool,
)

# 1. Deterministic policy rules: never rely solely on system prompts for safety
FORBIDDEN_SHELL_PATTERNS = (
    re.compile(r"\brm\s+-rf\b"),
    re.compile(r"\bcurl\b|\bwget\b"),          # Block network egress from triage sandbox
    re.compile(r"/etc/shadow|\.env\b"),        # Block credential file access
    re.compile(r"\bgit\s+push\b|\bkubectl\s+(apply|delete)\b"),
)


# 2. In-process MCP tool: zero child processes, direct access to host clients
@tool(
    "query_service_slo",
    "Fetch read-only error rate and P99 latency SLO metrics for a microservice.",
    {"service_name": str, "window_minutes": int},
)
async def query_service_slo(args: dict[str, Any]) -> dict[str, Any]:
    service = str(args["service_name"]).strip()
    window = max(5, min(int(args["window_minutes"]), 1440))
    # Production code queries an existing host Prometheus / OTel client directly
    snapshot = {
        "service": service,
        "window_minutes": window,
        "error_rate_pct": 4.82,
        "p99_latency_ms": 1480,
        "top_error_code": "UPSTREAM_POOL_EXHAUSTED",
    }
    return {"content": [{"type": "text", "text": str(snapshot)}]}


ops_mcp_server = create_sdk_mcp_server(
    name="ops_telemetry",
    version="1.0.0",
    tools=[query_service_slo],
)


# 3. Deterministic PreToolUse hook enforcing shell policy before execution
async def guard_bash_commands(
    input_data: dict[str, Any],
    tool_use_id: str | None,
    context: Any,
) -> dict[str, Any]:
    tool_input = input_data.get("tool_input", {})
    command = str(tool_input.get("command", ""))
    for pattern in FORBIDDEN_SHELL_PATTERNS:
        if pattern.search(command):
            return {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": (
                        f"Policy blocked command matching {pattern.pattern}. "
                        "Use read-only local analysis commands against the workspace snapshot."
                    ),
                }
            }
    return {}


async def run_incident_triage(workspace_dir: str, incident_brief: str) -> None:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("Set ANTHROPIC_API_KEY in your environment before running a live triage run.")
        return

    options = ClaudeAgentOptions(
        cwd=workspace_dir,
        # Least-privilege allowlist: no Write/Edit, only read tools, guarded Bash, and read-only MCP
        allowed_tools=["Read", "Grep", "Glob", "Bash", "mcp__ops__query_service_slo"],
        mcp_servers={"ops": ops_mcp_server},
        # Isolate noisy log scanning inside a fast read-only subagent
        agents={
            "log-miner": AgentDefinition(
                description="Read-only log analyst that deduplicates stack traces across workspace snapshots.",
                prompt="Return only deduplicated root-cause signatures, counts, and exact file:line pointers.",
                tools=["Read", "Grep", "Glob"],
                model="haiku",
            )
        },
        hooks={
            "PreToolUse": [
                HookMatcher(matcher="Bash", hooks=[guard_bash_commands]),
            ]
        },
        max_turns=12,
        max_budget_usd=1.50,
    )

    async with ClaudeSDKClient(options=options) as client:
        await client.query(incident_brief)
        async for message in client.receive_response():
            if isinstance(message, AssistantMessage):
                for block in message.content:
                    if isinstance(block, TextBlock):
                        print(block.text)
            elif isinstance(message, ResultMessage):
                print(
                    f"[SUMMARY] session={message.session_id} "
                    f"turns={message.num_turns} cost_usd={message.total_cost_usd}"
                )


if __name__ == "__main__":
    asyncio.run(
        run_incident_triage(
            workspace_dir="./incident_snapshot",
            incident_brief="checkout-api error rate spiked over the last 30 minutes. Correlate SLO metrics with local logs to isolate the root cause.",
        )
    )
```

### Cross-Platform Setup

```bash
# macOS / Linux (Bash)
uv venv && source .venv/bin/activate
uv pip install claude-agent-sdk
export ANTHROPIC_API_KEY="YOUR_API_KEY"
```

```powershell
# Windows (PowerShell)
uv venv; .\.venv\Scripts\Activate.ps1
uv pip install claude-agent-sdk
$env:ANTHROPIC_API_KEY = "YOUR_API_KEY"
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | Claude Agent SDK Strengths | Clear Limitations / Companion Requirements |
| --- | --- | --- |
| **Sweet-spot workloads** | Coding/refactoring, SRE triage, deep research, repo & document analysis—any open-ended computer task | Ultra-high-QPS, sub-second single-step classification, or rigid enterprise ETL DAGs |
| **Policy & governance** | `PreToolUse`/`PostToolUse` hooks + `allowed_tools` + `max_budget_usd` give crisp guardrails | **Hooks are NOT an OS sandbox**: production runs must execute inside isolated containers or microVMs (Firecracker/gVisor/E2B; see [[environment-agents-and-sandboxes/00-index\|Environment Agents, Sandboxes, and Computer Use]]) |
| **Vendor lock-in** | Deeply tuned for Claude tool use, prompt caching, and Skills; deployable via Anthropic API, Bedrock, or Vertex AI | **Strong model-family coupling**: unlike LangGraph or OpenAI Agents SDK, you cannot point this runtime at arbitrary open-weight endpoints |
| **Long-horizon workflows** | Supports `session_id` resume and interactive permission callbacks (`can_use_tool`) | Multi-day multi-department approval state machines with checkpoint branching still belong in an outer LangGraph or Temporal orchestrator |

### Three Common Production Pitfalls

1. **Mistaking regex hooks for security isolation**: `guard_bash_commands` catches naive `curl` or `rm -rf`, but an agent (or prompt injection) can trivially bypass string matching via `python3 -c "import urllib.request..."` or shell variable expansion. Regex hooks are a fast safety rail and mistake catcher—real tenant security demands egress-blocked, non-root, read-only-root microVM sandboxes with zero raw secrets mounted.
2. **Configuration drift from ambient user settings**: Leaving ambient `~/.claude/` files enabled in dev while omitting explicit `setting_sources` and `cwd` in production containers causes "works on my laptop, behaves differently in CI" bugs. Pin workspace paths, allowed tools, and config sources explicitly.
3. **Reading huge logs directly into the main conversation**: Dumping multi-megabyte log files into the top-level context triggers early compaction and loses fine details. Delegate raw log trawling to an isolated, cheap read-only subagent (`log-miner`) that returns compact structured findings.

## Self-Check Exercises

### Question 1
Why would a senior security engineer reject deploying the `guard_bash_commands` hook above directly onto a shared production host without extra isolation? Name one concrete bypass and describe the proper defense-in-depth stack.

<details>
<summary>Show Reference Answer & Explanation</summary>

**Bypass example:**
String-based regex hooks on raw Bash commands are trivially bypassed via `python3 -c "import shutil; shutil.rmtree(...)"`, shell concatenation (`c=cu; ${c}rl ...`), or base64-decoded commands.

**Proper three-layer defense in depth:**
1. **OS/microVM boundary**: Execute inside an egress-denied, non-root container or microVM (Firecracker / gVisor / E2B) mounting only the specific read-only snapshot workspace under tight CPU/RAM/disk quotas.
2. **Zero secrets inside the sandbox**: Never inject production DB credentials or cloud admin keys into sandbox env vars; proxy sensitive queries through controlled host-side in-process MCP tools.
3. **Deterministic Hooks**: Layer `PreToolUse`/`PostToolUse` hooks on top for policy enforcement, structured self-correction messages, and complete audit logs.

</details>

### Question 2
When should you expose a tool via an **in-process MCP server (`create_sdk_mcp_server`)** versus deploying a **standalone external MCP server (Streamable HTTP / stdio)**?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Choose in-process MCP** when the tool tightly depends on host-application memory state (DB pools, request auth context, in-memory caches), needs minimal call latency, and serves only this specific agent service without extra deployment overhead.
- **Choose an external MCP server** when the tool must be shared across multiple heterogeneous agents, IDEs, and frameworks org-wide (e.g., an enterprise Jira or warehouse gateway), or requires its own security boundary, OAuth 2.1 auth, and independent release lifecycle (see [[mcp/00-index|Model Context Protocol (MCP 2026)]]).

</details>

### Question 3
Your workflow requires a multi-day cross-department approval process, and once approved, an autonomous coding agent should fix a bug in a Git repository and open a PR. How should you compose frameworks rather than forcing a single SDK to do both?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Use a layered composition (outer durable workflow + inner computer-use harness):**
- **Outer orchestrator**: LangGraph (`PostgresSaver` + `interrupt()`) or Temporal manages multi-day approvals, SLA timeouts, ticket state, and human escalations.
- **Inner execution node**: After approval clears, an outer node spins up an ephemeral sandbox running the Claude Agent SDK with strict `max_turns`, `max_budget_usd`, and a `Stop` hook enforcing passing unit tests. The inner harness returns only the verified Git diff and test report back to the outer state machine for final human PR sign-off.

</details>

## References

- [Anthropic Documentation: Claude Agent SDK Overview](https://platform.claude.com/docs/en/agent-sdk/overview) — Official Python/TypeScript SDK guide covering options, hooks, subagents, and in-process MCP.
- [Anthropic Engineering: Building Agents with the Claude Agent SDK](https://www.anthropic.com/engineering/building-agents-with-the-claude-agent-sdk) — Engineering deep dive into computer-centric agent harnesses.
- Related courses: [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]], [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]], [[mcp/00-index|Model Context Protocol (MCP 2026)]].
