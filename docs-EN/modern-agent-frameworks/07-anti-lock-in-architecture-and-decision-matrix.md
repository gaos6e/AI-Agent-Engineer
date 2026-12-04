---
title: "Anti-Lock-In Architecture and Selection Matrix: Six-Axis Comparison, Adapter Isolation, and Low-Cost Migration"
tags:
  - ai-agent-engineer
  - architecture
  - anti-lock-in
  - adapter-pattern
  - decision-matrix
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 现代Agent框架与SDK/07-反锁定架构与选型决策矩阵.md
translation_source_hash: 947449b1ac702f8e6837ce240841b3c3e8ad77a1bfc075dbe2b899d5337af188
translation_route: zh-CN/现代Agent框架与SDK/07-反锁定架构与选型决策矩阵
translation_default_route: zh-CN/现代Agent框架与SDK/07-反锁定架构与选型决策矩阵
---

# Anti-Lock-In Architecture and Selection Matrix: Six-Axis Comparison, Adapter Isolation, and Low-Cost Migration

> [!abstract] Core Mental Model
> - **There is no single "best" framework—only the minimal tool that matches your constraints**: Placing 2026's major runtimes on a six-axis engineering matrix usually makes the right choice obvious in five minutes.
> - **Picking the wrong SDK is cheap; letting SDK types invade your business logic is expensive**: The moment domain validators accept `AIMessage`, `RunContextWrapper`, or `ToolContext` directly, any future migration turns into a multi-month rewrite.
> - **Hexagonal anti-lock-in architecture (Domain Core + Thin Adapters)**: Keep domain schemas, tool executors, authorization checks, idempotent ledgers, prompt templates, and eval fixtures in a **zero-framework core**; treat LangGraph, OpenAI SDK, ADK, or PydanticAI as a thin replaceable shell.
> - **Invest durable engineering equity in open protocols**: Speak [[mcp/00-index|MCP]] for tools, [[agent-skills/00-index|Agent Skills]] for procedural runbooks, [[multi-agent-and-protocols/00-index|A2A]] for cross-service delegation, and OpenTelemetry for traces—frameworks rotate, open protocol assets compound.

## The Problem and Intuition: Why Some Migrations Take Three Months and Others Take Three Days

Between 2024 and 2026, almost every production AI team migrated runtimes at least once—moving off legacy `AgentExecutor` chains onto LangGraph, adopting Claude Agent SDK for coding harnesses, or moving off hosted proprietary assistants onto self-hosted vLLM plus PydanticAI.

Why does the same migration cost 10x more for one team than another? Open both repos and the answer jumps off the page:
- **Locked-in repository (2–3 months to migrate)**:
  - Domain tools directly import framework internals (`from some_sdk import Message, ToolContext, Memory`);
  - Approval rules, database writes, and prompt assembly live tangled inside framework callbacks;
  - Unit tests break the moment you remove the framework's mock harness.
- **Adapter-isolated repository (3–5 days to migrate)**:
  - `domain/` uses only the standard library and Pydantic—owning state invariants, tool logic, policy gates, idempotent ledgers, and offline contract tests;
  - `adapters/` holds one sub-150-line glue file per runtime registering domain tools onto the chosen SDK;
  - Switching runtimes means writing a fresh 150-line adapter and verifying the exact same offline regression suite.

## 2026 Agent Framework Six-Axis Comparison Matrix

| Option | Core Abstraction Unit | Durable Persistence & HITL | Polyglot & Open Protocols | Observability & Debugging | Vendor / Ecosystem Lock-In | Best-Fit Workload |
| --- | --- | --- | --- | --- | --- | --- |
| **Plain Python + Native API** | Explicit `while` loop | DIY DB state (or external Temporal) | 100% open (DIY MCP / OTel) | Maximum transparency (raw wire JSON) | **Lowest** | Simple tool assistants, latency-critical routers, day-0 baseline for every project |
| **LangGraph + LangChain 1.x** | Typed `StateGraph` + `Checkpointer` | **Strongest** (Postgres/SQLite snapshots, time-travel, `interrupt()`) | Python + JS/TS; MCP support | Excellent (state history, fork replay, LangSmith / OTel) | Low–Medium (model-neutral, checkpoint format coupled) | Multi-day approval flows, branching/looping state machines, time-travel debugging |
| **OpenAI Agents SDK** | `Agent` + `Handoff` + `Guardrail` | Moderate (Sessions persist turns, no multi-day graph snapshots) | Python + TS; native MCP; OpenAI-compatible models | Good (built-in tracing + swappable OTel) | Low–Medium (SDK model-swappable; Hosted Tools bind tighter) | Multi-specialist support triage, lightweight async loops, Realtime voice assistants |
| **Claude Agent SDK** | Computer harness + `Hooks` + In-Process MCP | Moderate (`session_id` resume + permission callbacks) | Python + TS; native MCP & Agent Skills | Good (event stream + `PostToolUse` audits) | **High** (tightly coupled to Anthropic Claude via API/Bedrock/Vertex) | Coding agents, SRE triage, deep research, autonomous filesystem/shell tasks |
| **Google ADK 2.0** | Workflow/Graph + `LlmAgent` + `Artifact` | Strong (Session/Artifact split + 2.0 graph workflows) | **Strongest** (Python / TS / Go / Java + native A2A & MCP) | Excellent (`adk web` + built-in `adk eval`) | Medium (open-source + LiteLLM; richest managed ops on GCP/Vertex) | Large polyglot enterprises, cross-department A2A federation, CI-eval-heavy teams |
| **CrewAI (`Flows` + `Crews`)** | Event `Flow` + Role `Crew` | Moderate–Strong (`@persist` + separate idempotent ledger) | Python-first; MCP support | Moderate (explicitly disable noisy default telemetry/stdout) | Low–Medium (model-neutral) | Research synthesis, drafting, multi-role content pipelines |
| **PydanticAI** | Generic `Agent[Deps, Output]` | Light–Moderate (stateless loop; pair with Temporal/DBOS for durability) | Python (FastAPI ecosystem); native MCP | Excellent (native OTel / Logfire + `TestModel` tests) | **Very Low** (completely provider-neutral) | Strongly typed Python microservices, structured decisions, test-driven backend teams |
| **Vercel AI SDK / Mastra** | `streamText` + Zod `Workflow` | Moderate–Strong (Mastra supports workflow `suspend`/`resume`) | **Native TypeScript full-stack**; MCP support | Good (streaming UI devtools + OTel) | Low (provider-neutral gateway) | Next.js / React SaaS products and interactive generative UI copilots |

### 30-Second Selection Decision Tree

```mermaid
flowchart TD
    Start["New Agent Project"] --> Q1{"Multi-hour human approvals / crash resume / complex retry loops?"}
    Q1 -- "Yes" --> A1["LangGraph (or Temporal + Thin Agent Core)"]
    Q1 -- "No" --> Q2{"Autonomous repo editing / filesystem / shell tasks?"}
    Q2 -- "Yes" --> A2["Claude Agent SDK + Isolated MicroVM Sandbox"]
    Q2 -- "No" --> Q3{"What is the team's primary stack?"}
    Q3 -- "TypeScript Full-Stack / Generative UI" --> A3["Vercel AI SDK (+ Mastra for durable workflows)"]
    Q3 -- "Polyglot Enterprise (Go / Java / TS / Py) + A2A" --> A4["Google ADK 2.0"]
    Q3 -- "Python Backend" --> Q4{"Heavy specialist handoffs or real-time voice?"}
    Q4 -- "Yes" --> A5["OpenAI Agents SDK"]
    Q4 -- "No" --> Q5{"Simple 1-2 step tool loop or strict structured output?"}
    Q5 -- "Yes" --> A6["Plain Python Native API or PydanticAI"]
    Q5 -- "No (Role-based research/writing flow)" --> A7["CrewAI Flows (with deterministic verification gates)"]
```

## Anti-Lock-In Architecture: Domain Core + Thin Adapters

Organize your repository as three concentric rings so swapping frameworks stays a days-long refactor rather than a quarterly rewrite:

```mermaid
flowchart LR
    subgraph Outer["Outer Ring: Thin Framework Adapters (Replaceable Shells)"]
        AD1["adapters/langgraph_runner.py"]
        AD2["adapters/openai_agents_runner.py"]
        AD3["adapters/pydantic_ai_runner.py"]
    end

    subgraph Core["Inner Ring: Framework-Free Domain Core (Pure Python + Pydantic)"]
        Contract["domain/contracts.py (I/O, State & Fingerprint Schemas)"]
        Tools["domain/tools.py (Pure Business Tools & Auth Checks)"]
        Policy["domain/policies.py (Budgets, Approval Rules & Gates)"]
        Ledger["domain/receipt_ledger.py (Separate Idempotent Receipt Store)"]
    end

    subgraph Standards["Foundation: Open Protocols & Telemetry (Compounding Assets)"]
        MCP["MCP Servers & Agent Skills"]
        OTel["OpenTelemetry GenAI Traces"]
        Eval["Offline Golden Evals & Contract Tests"]
    end

    AD1 --> Core
    AD2 --> Core
    AD3 --> Core
    Core --> Standards
```

### Concrete Code: One Framework-Free Domain Core Driving Two Different SDKs

Notice how `domain_core.py` imports zero agent frameworks, while two completely different SDK adapters bind the exact same validated business function in ~15 lines each:

```python
# ==================== 1. domain_core.py (Zero Agent SDK Dependencies) ====================
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import BaseModel, Field


@dataclass(frozen=True)
class TrustedCaller:
    tenant_id: str
    user_id: str
    role: Literal["support", "finance_manager"]


class RefundInput(BaseModel):
    order_id: str = Field(pattern=r"^ORD-\d{4,10}$")
    amount_cents: int = Field(gt=0, le=500_000)
    reason: str = Field(min_length=5, max_length=200)


class RefundResult(BaseModel):
    status: Literal["approved_draft", "requires_manager_approval", "denied"]
    order_id: str
    idempotency_key: str
    message: str


class OrderRepository(Protocol):
    def get_amount_cents(self, tenant_id: str, order_id: str) -> int | None: ...


def evaluate_refund_request(
    caller: TrustedCaller,
    req: RefundInput,
    repo: OrderRepository,
) -> RefundResult:
    """100% framework-agnostic business rule; unit-testable offline in milliseconds."""
    actual = repo.get_amount_cents(caller.tenant_id, req.order_id)
    idem_key = f"{caller.tenant_id}:{req.order_id}:{req.amount_cents}"
    if actual is None:
        return RefundResult(status="denied", order_id=req.order_id, idempotency_key=idem_key, message="Order not found")
    if req.amount_cents > actual:
        return RefundResult(status="denied", order_id=req.order_id, idempotency_key=idem_key, message="Refund exceeds paid total")
    if req.amount_cents > 5_000 and caller.role != "finance_manager":
        return RefundResult(
            status="requires_manager_approval",
            order_id=req.order_id,
            idempotency_key=idem_key,
            message="Exceeds automatic refund limit; finance manager approval required",
        )
    return RefundResult(status="approved_draft", order_id=req.order_id, idempotency_key=idem_key, message="Draft ready")
```

Now wire two different SDKs onto the exact same core without duplicating a single business rule:

```python
# ==================== 2A. adapters/pydantic_ai_adapter.py ====================
from dataclasses import dataclass
from pydantic_ai import Agent, RunContext
# from domain_core import OrderRepository, RefundInput, RefundResult, TrustedCaller, evaluate_refund_request


@dataclass(frozen=True)
class Deps:
    caller: TrustedCaller
    repo: OrderRepository


def build_pydantic_ai_agent(model_name: str = "openai:gpt-4.1-mini") -> Agent[Deps, RefundResult]:
    agent = Agent(model_name, deps_type=Deps, output_type=RefundResult)

    @agent.tool
    def submit_refund_check(ctx: RunContext[Deps], req: RefundInput) -> dict:
        """Validate a refund request against tenant order amount and approval thresholds."""
        return evaluate_refund_request(ctx.deps.caller, req, ctx.deps.repo).model_dump()

    return agent


# ==================== 2B. adapters/langgraph_adapter.py ====================
from langchain_core.tools import StructuredTool


def make_langgraph_refund_tool(caller: TrustedCaller, repo: OrderRepository) -> StructuredTool:
    def _run(order_id: str, amount_cents: int, reason: str) -> dict:
        req = RefundInput(order_id=order_id, amount_cents=amount_cents, reason=reason)
        return evaluate_refund_request(caller, req, repo).model_dump()

    return StructuredTool.from_function(
        func=_run,
        name="submit_refund_check",
        description="Validate a refund request against tenant order amount and approval thresholds.",
        args_schema=RefundInput,
    )
```

## Four-Step Strangler Fig Migration Playbook

Never freeze feature delivery for a three-month big-bang rewrite when migrating off a legacy framework. Use the Strangler Fig pattern:

1. **Step 1 — Lock a framework-agnostic eval baseline**: Sample 50–100 production traces (including edge cases and adversarial inputs) into a black-box eval suite scoring final tool outcomes, schema validity, latency, and token cost.
2. **Step 2 — Extract business logic into `domain_core/`**: Move validation, DB/API handlers, and receipt ledgers out of legacy framework decorators into pure Python/Pydantic modules; turn the old framework into a thin caller. Zero behavioral change in production.
3. **Step 3 — Build the new thin adapter and run dry-run shadow traffic**: Replay production inputs asynchronously through the new SDK with writes mocked/disabled; compare trajectory match, prompt-cache hit rate, token spend, and P95 latency.
4. **Step 4 — Ramp traffic by tenant and drain legacy checkpoints**: Route all *new* workflow threads to the new SDK while letting existing paused legacy threads finish naturally on the old runtime (with an explicit drain SLA) until active legacy count reaches zero.

## Engineering Tradeoffs and Common Pitfalls

- **Do not invent an internal "Unified Meta-Framework"**: Anti-lock-in means isolating *your business domain*, not wrapping LangGraph's `interrupt()`, OpenAI's `handoff()`, and Claude's `PreToolUse` behind a lowest-common-denominator abstraction. Let each thin adapter use its runtime's idiomatic superpowers directly.
- **Expect wire-level prompt diffs during migration**: Even keeping the same LLM and system prompt, two frameworks serialize tool descriptions, tool error payloads, and retry cues slightly differently. Always diff raw wire payloads and re-tune against your eval baseline.
- **Watch out for hosted-state lock-in**: An open-source SDK still locks you in if all conversation history, files, and evaluation logs live exclusively inside a vendor's proprietary hosted threads or vector store. Keep authoritative state, receipts, and golden eval datasets in databases and Git repos you control.

## Self-Check Exercises

### Question 1
An architect proposes building an internal `UnifiedAgentFramework` that abstracts LangGraph `interrupt()`, OpenAI `handoff()`, Claude `PreToolUse`, and ADK `ArtifactService` behind one common API so product code never touches any vendor SDK directly. What is the fatal flaw in this plan, and where should the real isolation boundary sit?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Fatal flaw (lowest-common-denominator meta-framework trap):**
1. Those primitives have fundamentally different runtime semantics (e.g., `interrupt()` carries cross-process node-replay semantics whereas `handoff()` transfers control in-process). Forcing them behind one unified API produces leaky abstractions riddled with special cases.
2. Every upstream SDK release breaks your internal wrapper, imposing double maintenance debt for an undocumented private framework.

**Correct boundary:**
Keep the **domain core** (Pydantic I/O contracts, pure tool functions, authorization policies, receipt ledgers, prompt templates) 100% framework-free, and write thin (<150-line) SDK-specific adapters that freely leverage the chosen framework's native features.

</details>

### Question 2
Using the six-axis matrix and decision tree, pick a primary stack and justify your choice for each of three distinct projects:
- **Project A**: Multilingual real-time voice airline rebooking assistant with specialist transfer;
- **Project B**: Enterprise procurement contract approval and ERP posting flow requiring multi-day serial/parallel legal and finance sign-offs;
- **Project C**: Internal developer productivity bot that autonomously diagnoses failing CI unit tests and opens verified fix PRs.

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Project A → OpenAI Agents SDK (`RealtimeAgent` + `Handoff` + blocking safety guardrails)**: Built for low-latency interruptible voice sessions and clean specialist routing without multi-day checkpoint graphs.
- **Project B → LangGraph (`PostgresSaver` + `interrupt()` + separate idempotent receipt ledger; or Temporal + PydanticAI if Temporal is already standard)**: Built for durable multi-day pauses, crash-safe resume, approval fingerprinting, and time-travel auditing.
- **Project C → Claude Agent SDK inside an egress-blocked microVM sandbox with a `Stop` unit-test verification hook**: Open-ended repo exploration, code edits, and shell test verification are the exact sweet spot of a computer-centric harness.

</details>

### Question 3
During a Strangler Fig migration, 800 persisted workflows in your legacy framework are currently paused waiting for finance managers to click approve. Why is writing a migration script to convert legacy binary checkpoints into the new framework's checkpoint format dangerously brittle, and what should you do instead?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Why checkpoint format translation is high-risk:**
Frameworks encode internal message envelopes, execution pointers (`next` / pending writes), and serializer internals differently; subtle translation bugs cause silent state corruption, skipped policy checks, or duplicate side effects upon resume.

**Safer approach (dual-run drain):**
Route all *newly created* workflows to the new SDK immediately, keep a minimal maintenance-mode legacy deployment alive solely to process approval callbacks for the remaining 800 in-flight threads until they naturally complete (or hit a bounded SLA timeout), then archive the old database and decommission the legacy service.

</details>

## References

- [Alistair Cockburn: Hexagonal Architecture (Ports and Adapters)](https://alistair.cockburn.us/hexagonal-architecture/) — Foundational pattern for isolating domain logic from replaceable infrastructure shells.
- [Martin Fowler: Strangler Fig Application](https://martinfowler.com/bliki/StranglerFigApplication.html) — Standard incremental migration strategy for replacing legacy runtimes safely.
- Related courses: [[mcp/00-index|Model Context Protocol (MCP 2026)]], [[agent-skills/00-index|Agent Skills and Procedural Knowledge]], [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]].
