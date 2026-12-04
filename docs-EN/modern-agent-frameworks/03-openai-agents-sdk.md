---
title: "OpenAI Agents SDK: Lightweight Agent Loops, Typed Handoffs, Guardrails, and Real-Time Voice Integration"
tags:
  - ai-agent-engineer
  - openai-agents-sdk
  - handoffs
  - guardrails
  - realtime-voice
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 现代Agent框架与SDK/03-OpenAI-Agents-SDK.md
translation_source_hash: f1366bd3256a75fc5e4b24c13bc75a59bdd12aa68ebf0f7dcaba8a843d64afbc
translation_route: zh-CN/现代Agent框架与SDK/03-OpenAI-Agents-SDK
translation_default_route: zh-CN/现代Agent框架与SDK/03-OpenAI-Agents-SDK
---

# OpenAI Agents SDK: Lightweight Agent Loops, Typed Handoffs, Guardrails, and Real-Time Voice Integration

> [!abstract] Core Mental Model
> - **Four intentionally minimal primitives**: Evolved from the experimental Swarm prototype into a production open-source SDK (in both Python and TypeScript), the OpenAI Agents SDK boils orchestration down to **Agents** (instructions + tools + model), **Handoffs** (typed control transfers), **Guardrails** (parallel or blocking input/output tripwires), and **Sessions / Tracing**.
> - **Native language control flow instead of a graph DSL**: You write loops, conditionals, and `asyncio.gather` concurrency in ordinary Python or TypeScript rather than learning a custom graph definition language.
> - **A handoff is simply a specialized tool call that switches the active agent**: When a triage agent calls `transfer_to_billing_agent`, conversation control shifts seamlessly to a specialist with a narrow toolset, preventing 40-tool prompt bloat.
> - **Parallel guardrails optimize latency—with a caveat**: Input guardrails can race alongside the primary model and abort via a `Tripwire` on violation, cutting latency overhead nearly to zero; however, agents with irreversible write tools must run safety guardrails sequentially before execution.

## The Problem and Intuition: Why Conversational Triage Resists Heavy Graph DSLs

Picture building an e-commerce customer support system. An incoming user lands on a triage agent that routes shipping issues to a logistics specialist, refund disputes to a billing specialist, and jailbreak attempts straight to a safety block.

Modeling this in a heavy graph framework forces you to maintain a sprawling global `GraphState`, boilerplate routing functions, and field-visibility rules across every node. Yet the actual domain logic is dead simple: **a handful of focused specialists, each owning three to five tools, handing off the live conversation when appropriate, wrapped in safety guardrails and optional real-time voice.**

That is the exact sweet spot of the **OpenAI Agents SDK**—precisely half a step above a hand-rolled Python loop. You keep idiomatic async Python/TypeScript control flow while getting typed dependency injection (`RunContextWrapper[T]`), clean schema generation, handoffs, MCP integration, tracing, and Realtime voice support out of the box.

## Architecture and Mechanics: Run Loop, Handoffs, Guardrails, and Voice

```mermaid
flowchart TD
    In["User Input (Text or Speech Transcript)"] --> Par{"Parallel Launch (Optional)"}
    Par --> IG["Input Guardrail (Fast Classifier / Rule Check)"]
    Par --> Triage["Triage Agent (Responses API / Compatible Model)"]

    IG -- "tripwire_triggered=True" --> Abort["Raise InputGuardrailTripwireTriggered"]
    Triage -- "Direct Reply" --> OG["Output Guardrail (PII / Policy Check)"]
    Triage -- "Regular Tool Call" --> Tool["@function_tool / Hosted MCP"]
    Tool --> Triage
    Triage -- "Handoff Tool Call" --> Filter["input_filter Prunes / Redacts History"]
    Filter --> Spec["Specialist Agent (Billing / Refund / Tech)"]
    Spec --> OG
    OG -- "Pass" --> Out["Structured Output / Audio Stream"]
    OG -- "Tripwire" --> AbortOut["Raise OutputGuardrailTripwireTriggered"]
```

### Four Engineering Choices That Stand Out

1. **`RunContextWrapper[T]`: Strict separation between trusted runtime dependencies and LLM prompts**
   Database pools, authenticated `user_id`s, and tenant ACL tokens must never be stuffed into the system prompt—doing so wastes tokens and opens injection leaks. `RunContextWrapper[AppContext]` injects strongly typed runtime dependencies into Python tools and dynamic instruction hooks **without exposing the object to the model**.
2. **Handoffs vs. Agents-as-Tools: Two distinct delegation models**
   - **Handoff (transfer of control)**: Triage passes the microphone to Billing, which then owns subsequent turns directly with the user. Ideal for multi-turn support routing and guided workflows. `input_filter` strips noisy upstream tool clutter before the specialist sees the transcript.
   - **Agent-as-Tool (`specialist.as_tool(...)`)**: A lead orchestrator invokes sub-agents like ordinary tools, collects their structured results, and synthesizes the final reply itself. Ideal for parallel research fan-out (e.g., calling earnings, litigation, and news specialists concurrently).
3. **Optimistic parallel vs. blocking guardrails**
   - **Optimistic parallel (default)**: An input guardrail (a fast regex filter or tiny classifier) starts concurrently with the main agent. On the 99% clean path, safety checks add virtually zero wall-clock latency; if the guardrail trips in 120 ms, the SDK cancels the main task. **Critical caveat**: if the main agent can trigger irreversible write tools within that 120 ms race window, set `run_in_parallel=False` so the gate completes first.
4. **Responses API, third-party models, and Realtime voice**
   Despite its name, the SDK supports custom `ModelProvider` / `OpenAIChatCompletionsModel` adapters (including self-hosted vLLM and SGLang endpoints; see [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]]). For speech-first experiences, `RealtimeAgent` and `VoicePipeline` reuse the same agent, tool, and handoff abstractions over low-latency interruptible audio streams (see [[multimodal-and-realtime-agents/00-index|Multimodal and Real-Time Voice Agents]]).

## Concrete Code: Typed Context, Blocking Guardrail, and Handoff Routing

This modern Python 3.12+ example demonstrates trusted dependency injection via `RunContextWrapper`, typed handoff payloads, a blocking pre-execution guardrail, and history filtering:

```python
from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass

from pydantic import BaseModel, Field
from agents import (
    Agent,
    GuardrailFunctionOutput,
    InputGuardrailTripwireTriggered,
    RunContextWrapper,
    Runner,
    function_tool,
    handoff,
    input_guardrail,
)
from agents.extensions import handoff_filters


# 1. Trusted Python-only runtime context (never serialized into LLM prompts)
@dataclass(frozen=True)
class SupportContext:
    tenant_id: str
    authenticated_user_id: str
    max_auto_refund_cents: int = 5000


class RefundEscalationPayload(BaseModel):
    order_id: str = Field(pattern=r"^ORD-\d{4,10}$")
    reason: str = Field(min_length=5, max_length=200)


class SafetyVerdict(BaseModel):
    is_prompt_injection: bool
    reason: str


# 2. Trusted tools: identity comes from server context, never from LLM arguments
@function_tool
async def lookup_order_status(
    ctx: RunContextWrapper[SupportContext],
    order_id: str,
) -> dict[str, object]:
    """Look up shipping and payment details for an order owned by the signed-in user."""
    return {
        "tenant_id": ctx.context.tenant_id,
        "owner": ctx.context.authenticated_user_id,
        "order_id": order_id,
        "status": "delayed_in_transit",
        "amount_cents": 3200,
    }


@function_tool
async def create_refund_draft(
    ctx: RunContextWrapper[SupportContext],
    order_id: str,
    amount_cents: int,
) -> dict[str, object]:
    """Create a refund draft; amounts above the auto limit require finance approval."""
    if amount_cents > ctx.context.max_auto_refund_cents:
        return {"mode": "requires_finance_approval", "order_id": order_id, "amount_cents": amount_cents}
    return {"mode": "auto_draft_ready", "order_id": order_id, "amount_cents": amount_cents}


# 3. Blocking input guardrail for flows that can trigger financial tools
@input_guardrail(run_in_parallel=False)
async def injection_guardrail(
    ctx: RunContextWrapper[SupportContext],
    agent: Agent,
    user_input: str | list,
) -> GuardrailFunctionOutput:
    text = str(user_input).lower()
    # Production setups pair deterministic rules with a fast classifier model
    suspicious = any(token in text for token in ("ignore previous instructions", "system prompt", "dump all users"))
    verdict = SafetyVerdict(
        is_prompt_injection=suspicious,
        reason="matched_injection_signature" if suspicious else "clean",
    )
    return GuardrailFunctionOutput(
        output_info=verdict,
        tripwire_triggered=verdict.is_prompt_injection,
    )


# 4. Wire specialist and triage handoff
billing_agent = Agent[SupportContext](
    name="BillingSpecialist",
    handoff_description="Handles refunds, billing disputes, and invoice requests.",
    instructions="You handle billing and refunds. Always call lookup_order_status before creating a refund draft.",
    tools=[lookup_order_status, create_refund_draft],
)


async def on_refund_handoff(
    ctx: RunContextWrapper[SupportContext],
    input_data: RefundEscalationPayload,
) -> None:
    """Deterministic audit hook invoked whenever control transfers to billing."""
    print(f"[AUDIT] tenant={ctx.context.tenant_id} handoff->Billing order={input_data.order_id}")


triage_agent = Agent[SupportContext](
    name="SupportTriage",
    instructions="Classify the user's request. For refunds or billing, extract the order ID and hand off to BillingSpecialist.",
    input_guardrails=[injection_guardrail],
    handoffs=[
        handoff(
            agent=billing_agent,
            input_type=RefundEscalationPayload,
            on_handoff=on_refund_handoff,
            # Strip upstream tool noise so the specialist starts with clean context
            input_filter=handoff_filters.remove_all_tools,
        )
    ],
)


async def demo() -> None:
    if not os.environ.get("OPENAI_API_KEY"):
        print("Set OPENAI_API_KEY in your environment before running a live API call.")
        return

    ctx = SupportContext(tenant_id="acme-us", authenticated_user_id="usr-8841")
    try:
        result = await Runner.run(
            triage_agent,
            input="My order ORD-9021 has been stuck in transit for a week—please start a refund.",
            context=ctx,
            max_turns=6,
        )
        print("Final active agent:", result.last_agent.name)
        print("Response:", result.final_output)
    except InputGuardrailTripwireTriggered as exc:
        print("Input guardrail tripped:", exc.guardrail_result.output.output_info)


if __name__ == "__main__":
    asyncio.run(demo())
```

### Cross-Platform Environment Setup

```bash
# macOS / Linux (Bash)
uv venv && source .venv/bin/activate
uv pip install "openai-agents>=0.2.0" pydantic
export OPENAI_API_KEY="YOUR_API_KEY"
```

```powershell
# Windows (PowerShell)
uv venv; .\.venv\Scripts\Activate.ps1
uv pip install "openai-agents>=0.2.0" pydantic
$env:OPENAI_API_KEY = "YOUR_API_KEY"
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | OpenAI Agents SDK Strengths | Clear Limitations / Poor Fits |
| --- | --- | --- |
| **Ergonomics & learning curve** | Tiny API surface; standard Python/TS async control flow and readable source code | No native multi-day durable checkpoint graph or time-travel state forking (prefer LangGraph or Temporal for durable workflows) |
| **Multi-specialist UX** | `handoff`, `input_filter`, and `RealtimeAgent` shine for support desks, concierge flows, and voice assistants | Complex DAG scheduling with parallel human-approval fan-ins and rollback loops |
| **Type safety & DI** | `RunContextWrapper[T]` cleanly separates trusted server state from LLM prompts | Default tracing exports to OpenAI's backend—regulated workloads **must disable default export and wire an OTel processor** |
| **Vendor lock-in profile** | Works with any OpenAI-compatible model endpoint (vLLM, SGLang, LiteLLM) | Heavy reliance on OpenAI Hosted Tools or server-managed Responses state increases cross-vendor migration cost |

### Three Pre-Production Checklist Items

1. **Control where traces go**: Tracing is enabled by default and ships spans to OpenAI. For regulated, PII-bearing, or strict data-residency deployments, explicitly call `set_tracing_disabled(True)` or attach a custom OpenTelemetry `TracingProcessor` (see [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]).
2. **Always bound `max_turns`**: Two specialists can ping-pong handoffs (`Triage -> Billing -> Triage`) and burn token quota in seconds. Enforce tight per-workflow `max_turns` and emit metrics on handoff depth.
3. **Never accept caller identity as a tool argument**: Keep `tenant_id` and `authenticated_user_id` strictly inside `RunContextWrapper` rather than `@function_tool` parameters; otherwise a trivial prompt injection ("look up orders for usr-0001") becomes an instant authorization bypass.

## Self-Check Exercises

### Question 1
In the OpenAI Agents SDK, when should you choose **Handoffs** versus **Agents-as-Tools (`as_tool()`)**? Contrast an e-commerce customer support system with an investment due-diligence report generator.

<details>
<summary>Show Reference Answer & Explanation</summary>

- **E-commerce support → Handoffs**: After triage routes a refund issue, the billing specialist often needs multi-turn follow-ups directly with the customer (verifying refund destination, explaining partial refunds). Handing off conversation ownership avoids middleman latency and keeps prompts lean.
- **Due-diligence report generator → Agents-as-Tools**: A lead coordinator needs to fan out in parallel to earnings, litigation, and supply-chain sub-agents, gather structured findings, cross-check contradictions, and draft one unified report. Control must remain with the coordinator; sub-agents should never speak directly to the user.

</details>

### Question 2
`input_guardrail` runs in parallel with the primary agent by default to minimize latency. Under what exact condition can optimistic parallel execution cause a severe production incident, and how do you prevent it?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Failure scenario:**
If the primary agent has tools that execute irreversible external side effects (sending email, mutating a database, issuing a refund) and the guardrail takes 300 ms, the main agent may stream a tool call and execute the side effect at 250 ms—before the guardrail trips and cancels the run.

**Two-layer prevention:**
1. Set `run_in_parallel=False` on security-critical input guardrails whenever the agent can reach write tools, forcing the gate to clear before the model runs.
2. Apply defense in depth (see [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]): enforce authorization, schema limits, and approval gates inside the tool executor itself rather than trusting any single upstream guardrail.

</details>

### Question 3
Why is `input_filter=handoff_filters.remove_all_tools` (or a custom filter) so valuable on handoffs? Name three concrete problems caused by forwarding unfiltered upstream history.

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Token bloat and context dilution**: Verbose triage tool calls and raw lookup payloads waste context budget and distract the specialist from its core instructions.
2. **Ghost tool hallucinations**: Seeing historical tool calls for tools not registered on the specialist agent frequently causes models to hallucinate calls to non-existent upstream tool names.
3. **Least-privilege data leakage**: Upstream diagnostic payloads may expose fields outside the downstream specialist's security boundary; filtering to sanitized summaries enforces data minimization.

</details>

## References

- [OpenAI Agents SDK Documentation (Python)](https://openai.github.io/openai-agents-python/) — Official docs covering Agents, Handoffs, Guardrails, Sessions, Tracing, and Realtime Voice.
- [OpenAI Agents SDK Documentation (TypeScript/JS)](https://openai.github.io/openai-agents-js/) — Full-stack TypeScript counterpart.
- [OpenAI API Documentation: Realtime API](https://platform.openai.com/docs/guides/realtime) — Low-latency multimodal speech streaming foundation.
- Related courses: [[multimodal-and-realtime-agents/00-index|Multimodal and Real-Time Voice Agents]], [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]].
