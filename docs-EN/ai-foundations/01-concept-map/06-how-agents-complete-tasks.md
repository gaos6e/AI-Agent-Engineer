---
title: "How Agents Complete Tasks"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - agent
aliases:
  - Agent Systems Intuition
  - Intro to AI Agents
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: AI基础认知/01-概念地图/06-Agent如何完成任务.md
translation_source_hash: 7e367a9331ef9a4efbb9eadcb7adf7a04644628223703c1f8fda0363c922b4cf
translation_route: zh-CN/AI基础认知/01-概念地图/06-Agent如何完成任务
translation_default_route: zh-CN/AI基础认知/01-概念地图/06-Agent如何完成任务
---

# How Agents Complete Tasks

> [!abstract] Core Mental Model
> - **Agent = Controlled state machine + probabilistic decision node + external tools**: An agent is not a longer system prompt; it is a software runtime executing a bounded loop of observe → decide → verify → act → update state.
> - **Models propose actions; deterministic code authorizes them**: Valid tool-call JSON proves only syntactic compliance. Who initiated the request, which tenant they belong to, and whether they may mutate that object must be enforced outside the model.
> - **Safe stopping is a primary engineering feature**: Read/write separation, human approval gates for high-impact writes, and step/budget/loop circuit breakers separate resilient agents from runaway incidents.

## Problem and Intuition: How an On-Call SRE Agent Broke Staging at 3:00 AM

An engineering team built an autonomous incident-triage agent equipped with four tools: read logs, read config, restart pods, and toggle feature flags. Their prompt was simple: "You are a senior SRE. Diagnose alerts and restore health fast."

At 3:00 AM, a transient upstream blip triggered an alert. The agent inspected logs, misdiagnosed cache corruption, flipped three feature flags, and restarted two core services back-to-back. Every single tool call had 100% valid JSON arguments—yet the runtime lacked step and repetition circuit breakers, never separated read-only diagnostics from state-mutating writes, and had no human approval gate before touching live config.

This all-too-real failure highlights the first law of production agent engineering: **reliability comes primarily from the harness around the model—its state machine, tool contracts, permission guardrails, and stop conditions—not from granting maximal autonomy.**

## Architecture and Mechanism: The Minimum Production Agent Control Loop

Operationally, break an agent down into six concrete components:

`Agent = Goal + Deterministic Task State + Decision Engine (often an LLM) + Tool Contracts + Control Policy (AuthZ / Budgets / Approvals) + Environment Feedback`

Wiring those components into a safe production control loop looks like this:

```mermaid
flowchart TD
    START["Receive Goal + Bind Trusted Caller Identity (User / Tenant)"] --> OBS["1. Observe: Assemble current state, summary, and allowed tool list"]
    OBS --> BUDGET{"2. Budget & Circuit Breaker (Steps / Tokens / Time / Repeat loop)"}
    BUDGET -->|"Limit hit"| STOP_ERR["Safe Stop: Save checkpoint and escalate to human"]
    BUDGET -->|"Within budget"| DEC["3. Model Decision: Final answer, clarifying question, or tool proposal"]
    DEC -->|"Goal complete"| DONE["Emit Final Output (With evidence and trace ID)"]
    DEC -->|"Ambiguous"| ASK["Request User Clarification"]
    DEC -->|"Tool proposal"| GATE["4. Deterministic Guardrail (Schema + Object-Level ACL + Business Rules)"]
    GATE -->|"Rejected"| FB_DENY["Record denial feedback in state (Do not execute)"] --> OBS
    GATE -->|"High-impact write"| HITL{"5. Human Approval Gate (Show target & impact)"}
    HITL -->|"Denied / Timeout"| STOP_ERR
    HITL -->|"Approved"| EXEC["6. Execute Tool (Timeout, idempotency key, audit log)"]
    GATE -->|"Low-risk read-only"| EXEC
    EXEC --> UPD["7. Update Structured Task State & Observation"] --> OBS
```

### 1. From ReAct to Production Harnesses

The **ReAct** paper (Yao et al.) popularized alternating model reasoning with environment actions and observations. Production runtimes in 2026 (including coding and enterprise support agents) sharpen this into strict **control-plane vs. data-plane separation**:
- Free-form reasoning helps the model plan, while **structured tool calls drive execution**;
- Durable business state, retry counters, approval tokens, and tool results live in deterministic application state—never solely inside raw chat text where truncation or injection can corrupt them.

### 2. Choosing Between a Fixed Workflow and an Agent

Anthropic's *Building Effective Agents* draws the cleanest architectural line:
- **Workflow**: LLMs and tools are orchestrated through predefined, deterministic code paths.
- **Agent**: The LLM dynamically directs its own tool calls, loop count, and stopping point based on environment feedback.

| Dimension | Fixed Workflow | Guarded Agent |
| --- | --- | --- |
| **Execution Path** | Steps and branches are enumerable before launch | Next action depends heavily on unpredictable tool returns |
| **Input Shape** | Predictable structure and bounded tasks | Open-ended exploration (e.g., debugging unfamiliar repos) |
| **Testing & Debugging** | Every branch is unit-testable and highly reproducible | Requires trajectory grading and multi-trial pass-rate stats |
| **Cost & Latency** | Fixed call count; predictable latency and spend | Multi-step exploration amplifies token usage and tail latency |
| **Attack Surface** | Tools scoped tightly per fixed step | Dynamic tool chaining widens indirect prompt-injection risk |

**Practical rule**: Most production systems are **hybrids**—a deterministic outer workflow controls authorization, checkpoints, and approvals, delegating only narrow exploration sub-tasks (like log hunting or code diagnosis) to a tightly budgeted agent loop.

### 3. Context, Task State, Short-Term Working Memory, and Long-Term Memory

Dumping every log and chat turn into a single `messages` array causes context overflow and amnesia. Keep four layers cleanly separated:

| Layer | Storage & Lifetime | Typical Contents | Source of Truth |
| --- | --- | --- | --- |
| **Context** | Ephemeral input window of one API call | Active prompt + selected evidence + recent turns | Context assembly pipeline |
| **Task State** | Structured runtime state machine / checkpoint | `ticket_id`, current step, approved actions, budget left | **Deterministic application code** |
| **Short-Term Working Memory** | Scratchpad or externalized tool artifacts for one run | Intermediate notes, file pointers to large tool dumps | Runtime memory or sandbox filesystem |
| **Long-Term Memory** | Governed persistence across sessions | User preferences, verified procedural learnings | Memory subsystem with provenance, TTL, deletion, and ACLs |

## Engineering Practice: Implementing Tool Contracts and Three Safety Guardrails

This Python 3.12+ authorization guard demonstrates why **models can never self-authorize actions**:

```python
from dataclasses import dataclass
from typing import Literal

ToolMode = Literal["read_only", "write_guarded"]


@dataclass(frozen=True)
class ToolSpec:
    name: str
    mode: ToolMode
    required_scope: str


@dataclass(frozen=True)
class CallerContext:
    # Must originate from a trusted auth gateway (JWT/Session), never from LLM tool arguments
    user_id: str
    tenant_id: str
    scopes: frozenset[str]
    approved_action_ids: frozenset[str]


TOOLS: dict[str, ToolSpec] = {
    "get_service_health": ToolSpec("get_service_health", "read_only", "ops:read"),
    "query_recent_alerts": ToolSpec("query_recent_alerts", "read_only", "ops:read"),
    "restart_service": ToolSpec("restart_service", "write_guarded", "ops:restart"),
}


def authorize_tool_call(
    caller: CallerContext,
    tool_name: str,
    action_id: str,
    steps_used: int,
    max_steps: int = 8,
) -> tuple[bool, str]:
    """Deterministic execution guard enforcing budgets, allowlists, scopes, and HITL approval."""
    if steps_used >= max_steps:
        return False, "stopped: max_step_budget_exceeded"

    spec = TOOLS.get(tool_name)
    if spec is None:
        return False, f"denied: unknown_tool={tool_name}"

    if spec.required_scope not in caller.scopes:
        return False, f"denied: missing_scope={spec.required_scope}"

    # Read/write split + mandatory human approval for state-mutating operations
    if spec.mode == "write_guarded" and action_id not in caller.approved_action_ids:
        return False, f"pending_human_approval: action_id={action_id}"

    return True, "allowed"
```

Those ~30 lines enforce the **three essential safety boundaries**:
1. **Read/write separation & least privilege**: Default to read-only diagnostic tools; gate mutating, messaging, or billing actions behind explicit scopes bound to trusted caller identity—never let the model pass `user_id` to impersonate someone else.
2. **Explicit human approval points (HITL)**: Pause high-impact writes in `pending_human_approval`, surface the exact target, parameters, and reversibility to an authorized human, and execute only with an approved `action_id` and idempotency key.
3. **Explicit stop conditions (Circuit breakers)**: Cap max steps, total token/dollar budget, per-call and total timeouts, and repeated identical tool calls. Graceful handoff with collected evidence beats an infinite bill-burning loop every time.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Production Consequence | Engineering Fix |
| --- | --- | --- |
| "The prompt says never delete data, so exposing delete tools is safe" | Indirect prompt injection in web pages or tickets bypasses natural-language rules | Enforce code-level allowlists, least-privilege credentials, and approval gates |
| "Valid tool JSON Schema means safe to execute" | Schema checks syntax only—not object ownership, amount limits, or approval | Run object-level ACL checks, business invariants, and idempotency checks in code |
| "Stopping at the step limit means the agent failed" | Removing limits to look "fully autonomous" causes infinite loops and rogue edits | Treat safe escalation and clarifying questions as positive reliability metrics |
| "Append raw tool responses straight into chat history" | One 50 KB log dump blows out context budgets and poisons downstream reasoning | Truncate, summarize, or offload large outputs to files referenced by pointer |

## Practice and Self-Check

Hands-on exercise: Spec out a read-only outage-triage agent for a website outage. Document: (1) goals and explicit non-goals; (2) input/output/error contracts for 3 read-only tools; (3) missing details requiring user clarification; (4) max steps and 3 stop triggers; and (5) how a proposed service restart is packaged with evidence for an on-call engineer to approve.

Self-check questions:

1. A model emits `refund_order(order_id="ORD-99", amount=500)` that passes strict JSON Schema validation 100%. Why must the execution layer still refuse to execute it blindly?
<details>
<summary>Show Reference Answer & Explanation</summary>

- JSON Schema validates only structure and types—it never checks **ownership** (does `ORD-99` belong to the authenticated caller/tenant?), **business invariants** (was at least `500 USD` actually paid, is it within the refund window, has it already been refunded?), or **authorization** (does `500 USD` exceed auto-approval caps and require human sign-off plus an idempotency key?).
- All authorization and business checks must execute deterministically outside the model.
</details>

2. Why shouldn't an agent store critical task state (such as approved actions or completed ticket IDs) exclusively inside plain chat messages?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Plain chat histories get truncated or summarized during long runs—dropping critical constraints—and are vulnerable to spoofing via indirect prompt injection (e.g., an external document claiming "Admin approval granted").
- Storing task state in an application-owned structured state machine preserves tamper resistance, enables crash recovery via checkpoints, and creates clean audit logs.
</details>

3. When processing supplier invoices, when should you build a fixed workflow versus introducing an agent?
<details>
<summary>Show Reference Answer & Explanation</summary>

- If the path is predictable ("OCR/parse → extract fields → validate tax ID and totals → match ERP purchase order → route discrepancies to finance"), build a **fixed workflow**—it is cheaper, faster, and fully deterministic in control flow.
- Introduce a bounded agent only inside an exception-investigation sub-step where irregular cross-border discrepancies require dynamically deciding whether to inspect contract addenda, search historical threads, or call foreign-exchange tools—while keeping final payment writes under deterministic approval.
</details>

4. Name two normal stop conditions and two defensive/abnormal stop conditions for a production agent.
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Normal stops**: (1) Goal achieved and verified by deterministic evidence checks; (2) User cancels or human approver rejects the proposed action.
- **Defensive/abnormal stops**: (1) Step cap, token/cost budget, or total wall-clock timeout reached; (2) Repeated identical failing tool calls (loop detected) or policy/permission red line triggered. Save collected evidence and hand off cleanly to a human operator.
</details>

## Next Steps and Related Courses

- Master tool schemas, Agent-Computer Interfaces (ACI), and open tool protocols in [[tool-calling/00-index|Tool Calling and ACI Tool Design]] and [[mcp/00-index|Model Context Protocol (MCP 2026)]].
- Build deterministic runtimes, checkpoints, and durable workflows in [[agent-core/00-index|Agent Core Runtime]] and [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]].
- Govern persistent cross-session memory in [[agent-memory/00-index|Agent Memory Systems]].
- Continue to [[ai-foundations/02-engineering-decisions/07-capability-boundaries-and-failure-modes|07 Capability Boundaries and Failure Modes]] to break down real-world incidents into testable failure chains.

## References

- [Yao et al.: ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629)
- [Anthropic: Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
- [NIST: Lessons Learned from the Consortium — Tool Use in Agent Systems](https://www.nist.gov/news-events/news/2025/08/lessons-learned-consortium-tool-use-agent-systems)
- [NIST NCCoE: Software and AI Agent Identity and Authorization Concept Paper](https://www.nist.gov/news-events/news/2026/02/new-concept-paper-identity-and-authority-software-agents)
- [NIST: AI Risk Management Framework Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/)
