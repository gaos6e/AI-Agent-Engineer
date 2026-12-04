---
title: "First Principles of Framework Selection: When to Build in Plain Python vs. Adopt an SDK"
tags:
  - ai-agent-engineer
  - agent-frameworks
  - first-principles
  - architecture
  - python
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 现代Agent框架与SDK/01-框架选型第一性原理.md
translation_source_hash: 954fe704a95664c17e834bd1f0b91834fbc239d3f03cc6aa3753f5beb6384be0
translation_route: zh-CN/现代Agent框架与SDK/01-框架选型第一性原理
translation_default_route: zh-CN/现代Agent框架与SDK/01-框架选型第一性原理
---

# First Principles of Framework Selection: When to Build in Plain Python vs. Adopt an SDK

> [!abstract] Core Mental Model
> - **A working agent is fundamentally ~50 lines of code**: a `while` loop, a model call, tool dispatch, and explicit stop conditions. You do not need any framework to ship a production agent.
> - **The "Hello-Agents" philosophy prioritizes visibility first**: build your initial loop directly against the provider's official HTTP SDK so you see every message, token cost, and retry policy before outsourcing mechanical work to a framework.
> - **The only valid reason to adopt an SDK is genuinely hard infrastructure**: durable cross-process state recovery, hours- or days-long human approval pauses, standardized polyglot/multi-agent interoperability, or org-wide tracing and evaluation tooling.
> - **Premature framework adoption carries the steepest hidden tax**: the moment product requirements diverge from a heavy framework's happy path, working around its abstractions takes multiples longer than writing an explicit state machine yourself.

## The Problem and Intuition: Why Teams Pay "Framework Tuition"

Consider a failure story that plays out repeatedly across production engineering teams.

A SaaS team sets out to build a "support ticket triage and refund pre-approval agent." On day one, the lead adopts whichever all-in-one multi-agent framework is trending that month because its README promises "a full autonomous team in five lines of code." Within two weeks, the demo looks magical in stakeholder reviews.

Then, two weeks before launch, real production requirements arrive:
1. Refunds over USD 500 must pause the workflow until a finance manager approves them in an internal console—potentially 18 hours later.
2. If containers redeploy during those 18 hours, in-flight workflows must neither disappear nor trigger duplicate refunds.
3. Risk compliance requires shipping redacted raw LLM JSON payloads to the company's OpenTelemetry Collector.
4. On 3% of tickets, the model loops repeatedly on the same lookup tool; the system must trip a circuit breaker on the second identical call and escalate to a human.

Everything unravels. The framework's default `Memory` is an in-process dictionary with no crash recovery. Intercepting the raw wire payload requires subclassing two private internals. Its callback manager drops async context variables under concurrency. Worst of all, to "help developers," the framework silently prepends 1,800 tokens of generic English roleplay boilerplate—shattering the team's carefully tuned prompt prefix cache hit rate. A week before launch, the team rips the framework out and ships the whole feature in under 300 lines of plain Python backed by a PostgreSQL state table.

This exposes the first principle of agent engineering: **an abstraction pays rent only when it hides complexity you genuinely should not care about. When it hides the prompt, state transitions, and failure recovery that determine whether your product works, it is negative leverage.**

## Architecture and Mechanics: What Actually Lives Inside an Agent Runtime

Strip away the marketing diagrams, and every tool-using agent runtime boils down to six orthogonal responsibilities. The diagram below draws the practical dividing line between what plain Python handles effortlessly and where modern SDKs actually earn their keep:

```mermaid
flowchart LR
    subgraph Core["Core Control Loop (80 Lines of Plain Python)"]
        U["User Input / Event"] --> M["Assemble Messages & Context"]
        M --> L["Call Native LLM API"]
        L --> D{"Response Has Tool Call?"}
        D -- "No (Final Answer)" --> Out["Validate Schema & Respond"]
        D -- "Yes (Tool Needed)" --> G["Budget Check / Arg Validation / Policy Gate"]
        G --> T["Execute Tool & Capture Structured Error"]
        T --> M
    end

    subgraph Infra["Hard Infrastructure (Real Reasons to Adopt an SDK)"]
        P["Durable State Checkpointer & Crash Resume"]
        H["Long-Running Human Interrupts & External Wakeups (HITL)"]
        X["Cross-Agent Handoffs / A2A / Real-Time Streaming"]
        O["Standardized Tracing, Time-Travel Replay & Eval Harness"]
    end

    G -. "Needs multi-hour human approval" .-> H
    M -. "Needs crash recovery & versioned state" .-> P
    L -. "Needs org-wide tracing & replay" .-> O
    D -. "Needs delegation across services" .-> X
```

Viewed through this split, the engineering principle popularized by Anthropic's *Building Effective Agents* and the "Hello-Agents" minimalist school becomes crystal clear:
- **The core loop (left) is tiny and tightly coupled to your product**: prompt construction, tool schemas, error formatting, step budgets, and loop circuit breakers directly govern intelligence, latency, and cost. Keeping this layer transparent lets you diagnose bugs in minutes.
- **Durable execution and open protocols (right) are genuine systems engineering**: building a schema-versioned checkpoint store, a time-travel graph debugger, safe interrupt-and-replay semantics, or a polyglot A2A protocol stack from scratch means reinventing hard infrastructure. That is where focused 2026 SDKs justify their dependency footprint.

## Before and After: Black-Box Wrapper vs. 80-Line Plain Python Baseline

Before evaluating any framework, every agent engineer should be able to write a transparent, zero-framework production baseline from memory. Compare the hidden risks of a black-box wrapper against an explicit control loop:

### Before: Black-Box Wrapper Hiding Critical Controls

```python
# Anti-pattern: looks concise, but conceals the real system prompt, tool error handling,
# loop budgets, approval gates, and cache boundaries.
from hypothetical_heavy_framework import AutoAgent, MagicMemory

agent = AutoAgent(
    role="Senior Support Specialist",
    goal="Resolve refund requests quickly",
    tools=[query_order, issue_refund],
    memory=MagicMemory(),  # How much history gets injected? Does it bust the prompt cache?
    verbose=True,          # Human-readable stdout only, no machine-checkable trace
)
result = agent.run("Order #9021 never arrived, please refund it in full")
```

This snippet plants four production landmines: you cannot verify whether `AutoAgent` can call `issue_refund` without human approval; you do not know the retry limit; you do not know if a network timeout can trigger a double refund; and you cannot tell if `MagicMemory` mutates the prefix and wrecks KV-cache reuse.

### After: Explicit Plain Python Loop (Hello-Agents Baseline)

```python
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from typing import Any, Callable, Literal

from pydantic import BaseModel, Field, ValidationError


class OrderLookupArgs(BaseModel):
    order_id: str = Field(pattern=r"^ORD-\d{4,10}$")


@dataclass(frozen=True)
class ToolDef:
    name: str
    schema: type[BaseModel]
    handler: Callable[[BaseModel], dict[str, Any]]
    requires_approval: bool = False


@dataclass
class AgentRunState:
    messages: list[dict[str, Any]]
    status: Literal["running", "awaiting_approval", "completed", "stopped"] = "running"
    tool_calls_used: int = 0
    seen_fingerprints: set[str] = field(default_factory=set)
    trace: list[dict[str, Any]] = field(default_factory=list)
    final_answer: str = ""


def call_fingerprint(name: str, args: dict[str, Any]) -> str:
    canonical = json.dumps({"name": name, "args": args}, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def run_plain_agent(
    user_query: str,
    *,
    llm_step: Callable[[list[dict[str, Any]]], dict[str, Any]],
    tools: dict[str, ToolDef],
    max_steps: int = 6,
    max_tool_calls: int = 4,
) -> AgentRunState:
    """Explicit framework-free loop with clear budgets, validation, dedup, and approval stops."""
    state = AgentRunState(
        messages=[
            {
                "role": "system",
                "content": "You are a support assistant. Use registered tools for facts; never fabricate order states.",
            },
            {"role": "user", "content": user_query},
        ]
    )

    for step in range(1, max_steps + 1):
        reply = llm_step(state.messages)
        if reply["type"] == "final":
            state.status = "completed"
            state.final_answer = reply["content"]
            state.trace.append({"step": step, "event": "final"})
            return state

        tool_name = reply["name"]
        raw_args = reply.get("arguments", {})
        call_id = reply["id"]

        if state.tool_calls_used >= max_tool_calls:
            state.status = "stopped"
            state.final_answer = "Tool call budget exhausted; escalating to human support."
            state.trace.append({"step": step, "event": "budget_exhausted", "tool": tool_name})
            return state

        fp = call_fingerprint(tool_name, raw_args)
        if fp in state.seen_fingerprints:
            state.status = "stopped"
            state.final_answer = "Repeated identical tool call detected; circuit breaker tripped."
            state.trace.append({"step": step, "event": "loop_detected", "tool": tool_name})
            return state
        state.seen_fingerprints.add(fp)

        tool = tools.get(tool_name)
        if tool is None:
            observation = {"ok": False, "error": f"UNKNOWN_TOOL:{tool_name}"}
        elif tool.requires_approval:
            # High-risk write action: fail closed and hand state to persistent approval queue
            state.status = "awaiting_approval"
            state.trace.append({"step": step, "event": "approval_required", "tool": tool_name})
            return state
        else:
            try:
                parsed = tool.schema.model_validate(raw_args)
                observation = {"ok": True, "data": tool.handler(parsed)}
            except ValidationError as exc:
                observation = {"ok": False, "error": f"INVALID_ARGS:{exc.error_count()}"}

        state.tool_calls_used += 1
        state.messages.append(
            {
                "role": "tool",
                "tool_call_id": call_id,
                "name": tool_name,
                "content": json.dumps(observation),
            }
        )
        state.trace.append({"step": step, "event": "tool_executed", "tool": tool_name, "ok": observation["ok"]})

    state.status = "stopped"
    state.final_answer = "Maximum reasoning step limit reached."
    return state
```

In fewer than 90 lines of plain Python, you already get every foundational safeguard beginners assume requires a framework:
1. **Strict Pydantic argument validation** (returning structured errors so the model can self-correct);
2. **Explicit step and tool budgets** (capping cost and latency);
3. **Canonical fingerprint loop detection** (breaking infinite tool retries);
4. **Fail-closed approval gates** for risky writes;
5. **100% offline unit testability** via an injected `llm_step` stub (see the full stdlib reference implementation shipped in this repo: [[modern-agent-frameworks/examples/langgraph_contracts/offline_agent_loop.py|offline_agent_loop.py]]).

Run the repository's stdlib offline loop self-test right now to see how fast and deterministic a framework-free contract test is:

```bash
# macOS / Linux (Bash)
python "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/offline_agent_loop.py" --self-test
```

```powershell
# Windows (PowerShell)
python "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/offline_agent_loop.py" --self-test
```

## Five Concrete Thresholds: When an SDK Actually Pays Off

Starting in plain Python does not mean rejecting SDKs forever. Once your workload crosses one of the five engineering inflection points below, hand-rolling infrastructure becomes more expensive than adopting a disciplined modern SDK:

| Dimension | Plain Python + Native API Sweet Spot | Concrete Trigger to Adopt an Agent SDK | Natural SDK Fit |
| --- | --- | --- | --- |
| **Duration & Crash Recovery** | Request completes in 5–60 seconds; full retry on failure is acceptable | Multi-hour/multi-day runs needing durable checkpoints across redeploys and time-travel state debugging | LangGraph (Lesson 02), Temporal + thin agent loop |
| **Human-in-the-Loop (HITL)** | Single client-side confirmation modal without durable suspension | Multi-stage approvals, rejection feedback loops that rewind/revise state, parallel branch interrupts | LangGraph `interrupt()`, CrewAI Flows |
| **Multi-Agent Topology & Routing** | One agent with 5–15 well-designed tools, or a 2-step sequential pipeline | Clear specialist handoffs (Triage → Billing/Tech) or cross-team polyglot (Go/Java/TS/Python) A2A federation | OpenAI Agents SDK (Lesson 03), Google ADK 2.0 (Lesson 05) |
| **Computer & Shell Autonomy** | Calling a handful of REST/SQL APIs | Autonomous repo edits, shell/test execution, local Skills loading, and deterministic Pre/PostToolUse policy hooks | Claude Agent SDK (Lesson 04) |
| **Full-Stack UX & Type Safety** | Backend batch jobs or plain text SSE | Coordinated TypeScript streaming UI components, interruptible bidirectional voice pipelines, or DI-heavy type safety | Vercel AI SDK / Mastra, OpenAI Realtime, PydanticAI (Lesson 06) |

### Two Classic Selection Traps

1. **Trap A: "It might get complex someday, so let's start with the heaviest framework on day one."**
   Model capabilities jump every six months. A four-agent workflow that seemed mandatory six months ago often collapses into one frontier reasoning model with three clean tools today. Baking product logic into twelve framework-specific nodes makes simplification painful when models improve.
2. **Trap B: "Never touch third-party SDKs—we'll build our own internal mega-framework."**
   The opposite extreme is equally dangerous. When a 50-engineer org builds its own distributed checkpoint engine, DAG runner, multimodal streaming protocol, and eval UI from scratch, it usually ships a buggier, undocumented private clone that only one author dares maintain. The sweet spot is keeping **business logic in plain Python** while delegating genuinely hard cross-cutting infrastructure to a bounded SDK behind a thin adapter (covered in detail in Lesson 07).

## Engineering Tradeoffs and Pitfalls

- **The Law of Leaky Abstractions bites harder with LLMs**: Traditional web frameworks hide HTTP parsing cleanly, whereas an agent framework that obscures system prompt ordering, tool schema serialization, prompt-caching breakpoints, or `reasoning_effort` parameters directly degrades quality and latency. Your first evaluation test for any SDK should be: **"Can I log the exact wire-level JSON payload sent to the model in one line?"** If not, walk away.
- **Treat dependency pinning as a first-class safety control**: Agent SDKs evolve rapidly. Never ship unpinned specs like `langgraph>=1.0` or `openai-agents` in production images; pin exact hashes via `uv.lock` or `requirements.txt` and gate every upgrade behind your offline regression eval suite (see [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]).
- **Separate orchestration from open protocols**: Frameworks are internal implementation choices, whereas [[mcp/00-index|MCP]] (tools/resources), [[agent-skills/00-index|Agent Skills]] (procedural knowledge), and [[multi-agent-and-protocols/00-index|A2A / AG-UI]] (agent-to-agent and frontend streaming) are open protocols. Always invest durable assets in open protocols rather than proprietary framework plugin APIs.

## Self-Check Exercises

### Question 1
Your team is building an "internal engineering docs Q&A + Jira ticket draft assistant." The user asks a question, the agent runs up to three knowledge-base searches, and returns a structured JSON ticket draft that the user reviews and submits directly from the browser (the agent itself never executes writes). A teammate suggests adopting a heavy multi-agent orchestration framework "to future-proof the architecture." How do you respond?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Recommendation: Decline the heavy orchestration framework and ship using the native provider SDK plus a plain Python control loop (or a minimal typed wrapper such as PydanticAI).**

**Why:**
1. **No durable suspension required**: Requests finish in seconds and can safely retry on transient failure; writes occur explicitly from the frontend outside the agent loop.
2. **Narrow, read-only tool surface**: One or two retrieval tools plus one structured output schema require only 80–150 lines of transparent Python for budgets, citation validation, and retries.
3. **Better latency and cache control**: Direct control over message layout makes prompt prefix caching and citation metadata passthrough straightforward.
4. **Clean upgrade path**: Keeping retrieval and model calls behind a small adapter leaves the door wide open to adopt LangGraph or a durable workflow engine later if multi-day approval flows actually materialize.

</details>

### Question 2
In the plain Python baseline above, `seen_fingerprints` blocks any repeated `(tool_name, raw_args)` call to stop infinite loops. What breaks if a legitimate read-only tool like `check_deployment_status(deploy_id="d-42")` must be polled every 10 seconds while waiting for a CI build? How should you redesign this?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Failure mode:**
Strict exact-match deduplication misclassifies legitimate status polling as an infinite loop and prematurely aborts the run.

**Two-level engineering fix:**
1. **Per-tool policy metadata**: Add `max_identical_calls: int = 1` (or an explicit `pollable` flag) to `ToolDef` so time-varying read tools allow a bounded number of retries with backoff.
2. **Remove polling from the LLM loop altogether (preferred)**: Spending LLM turns every 10 seconds just to decide "check again?" burns tokens and invites drift. Under sound ACI design (see [[tool-calling/00-index|Tool Calling and ACI Tool Design]]), either let the tool perform bounded server-side waiting internally or move asynchronous wait states to a webhook/durable workflow that wakes the agent only when the build finishes.

</details>

### Question 3
Why is "inspecting the exact wire-level payload sent to the LLM" a non-negotiable evaluation gate for any Agent SDK? Name two production bugs that become nearly impossible to diagnose without it.

<details>
<summary>Show Reference Answer & Explanation</summary>

**Two common silent failures:**
1. **Mysterious prompt-cache misses and cost spikes**: Some frameworks inject dynamic timestamps, random request IDs, or non-deterministic tool ordering into the prefix on every turn, dropping server-side prefix cache hit rates to zero and doubling latency/spend. Without seeing the wire payload, you cannot spot the prefix mutation.
2. **Tool-calling regressions and schema drift**: Automatic Python-to-JSON-Schema converters can silently drop `Literal` enums, field descriptions, or `additionalProperties: false`, or inject hidden English system directives that conflict with business instructions.

Wire-level visibility lets you immediately separate "the model got worse" from "the framework silently altered the prompt or schema."

</details>

## References

- [Anthropic Engineering: Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents) — Foundational engineering guidance favoring composable primitives over opaque framework layers.
- [OpenAI API Documentation: Agents Guide](https://platform.openai.com/docs/guides/agents) — Official architecture notes on minimal agent loops and orchestration primitives.
- [LangGraph Documentation: Thinking in LangGraph](https://langchain-ai.github.io/langgraph/concepts/high_level/) — Clear guidance on when lightweight loops suffice versus when explicit stateful graphs pay off.
- Repository reference implementation: [[modern-agent-frameworks/examples/langgraph_contracts/offline_agent_loop.py|offline_agent_loop.py]] (zero-dependency stdlib agent loop).
