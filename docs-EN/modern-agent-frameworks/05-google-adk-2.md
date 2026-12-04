---
title: "Google ADK 2.0: Polyglot Enterprise Graph Orchestration, Built-In Evals, and Native A2A"
tags:
  - ai-agent-engineer
  - google-adk
  - a2a
  - polyglot-agents
  - enterprise-orchestration
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 现代Agent框架与SDK/05-Google-ADK-2.md
translation_source_hash: 5db68c46d033982389be18ab0781bb8c5d1c80a22940bf0236305c771a562ba4
translation_route: zh-CN/现代Agent框架与SDK/05-Google-ADK-2
translation_default_route: zh-CN/现代Agent框架与SDK/05-Google-ADK-2
---

# Google ADK 2.0: Polyglot Enterprise Graph Orchestration, Built-In Evals, and Native A2A

> [!abstract] Core Mental Model
> - **Agent development treated as standard enterprise software engineering**: Google's Agent Development Kit (ADK, evolving into its 2.0 graph-and-workflow architecture) stands out for **official polyglot parity across Python, TypeScript, Go, and Java**—enabling Java core banking teams, Go platform teams, TS frontend teams, and Python ML teams to build on shared concepts instead of rewriting everything in Python.
> - **Explicit separation of deterministic workflows from LLM reasoning**: Composable `SequentialAgent`, `ParallelAgent`, `LoopAgent`, and ADK 2.0 declarative graph edges keep predictable control flow out of LLM prompts.
> - **Evaluation as a first-class built-in primitive**: Tool trajectory checks and final-response grading ship natively via CLI and pytest (`adk eval` / `AgentEvaluator`), tightening the prompt-change-to-CI-gate feedback loop.
> - **Native A2A interoperability and deployment portability**: Built-in `to_a2a()` and `RemoteA2aAgent` let agents across teams, languages, and clouds discover and delegate tasks over standard Agent Cards, while model adapters (including LiteLLM) allow mixing Gemini with non-Google models.

## The Problem and Intuition: Where Large Multi-Language Enterprises Get Stuck

A ten-person startup can happily standardize on Python everywhere. A 500-engineer enterprise hits very different walls:

1. **Stack fragmentation**: Risk engines live in **Java/Spring Boot**, high-throughput gateways run in **Go**, portals run in **TypeScript**, and only ML teams write **Python**. Adopting a Python-only framework forces every domain team either to maintain brittle HTTP bridges or duplicate business logic into Python.
2. **Cross-department agent boundaries**: Supply chain owns an Inventory Forecast Agent; finance owns a Procurement Approval Agent. They live in separate repos, separate clusters, and different languages—in-process Python handoffs are impossible.
3. **Disconnected debugging and CI gates**: Engineers manually chat with an agent locally, ship it, and lack an integrated visual event inspector plus automated trajectory regression tests in CI/CD.

**Google ADK (and its 2.0 evolution)** targets these exact enterprise realities with a code-first, polyglot-symmetric architecture featuring built-in evaluation and native [[multi-agent-and-protocols/00-index|A2A protocol]] support.

## Architecture and Mechanics: Polyglot Primitives, Deterministic Workflows, and A2A Federation

```mermaid
flowchart LR
    subgraph Local["Domain Service A (Python / Go / Java / TS ADK)"]
        Root["Workflow / Graph Orchestrator (Sequential / Parallel / Loop)"]
        Root --> P1["ParallelAgent Fan-Out"]
        P1 --> A1["LlmAgent: Policy Lookup (MCP Tool)"]
        P1 --> A2["LlmAgent: Vendor Risk (OpenAPI Tool)"]
        P1 --> Loop["LoopAgent: Draft & Review (max_iterations=3)"]
        Loop --> Writer["BriefWriter (writes state['current_draft'])"]
        Loop --> Critic["ComplianceCritic (sets escalate=True on pass)"]
    end

    subgraph Runtime["ADK Runtime Services"]
        Sess["SessionService (Events & Scoped State)"]
        Art["ArtifactService (Versioned Binary Blobs)"]
        Eval["Built-In Eval Engine (Trajectory + Response Match)"]
    end

    subgraph Remote["Domain Service B (Heterogeneous Remote Agent)"]
        A2ASrv["A2A Server (/.well-known/agent-card.json)"]
    end

    Root <--> Sess
    Root <--> Art
    Root -. "RemoteA2aAgent (Open A2A Protocol)" .-> A2ASrv
    Eval -. "CI Regression Gate" .-> Root
```

### Four Defining Architectural Pillars

1. **Four complementary agent primitives + 2.0 graph orchestration**
   - **`LlmAgent`**: Model-driven reasoning and tool invocation, writing structured outputs to `session.state` via `output_key` and enforcing deterministic guards through `before_model_callback` / `before_tool_callback`.
   - **Deterministic Workflow Agents (`SequentialAgent`, `ParallelAgent`, `LoopAgent`)**: Control-flow containers that consume **zero orchestration LLM tokens**. Parallel branches execute concurrently and write to disjoint keys in `session.state`, which downstream steps consume reliably.
   - **Graph / Event-Driven Workflows (ADK 2.0 direction)**: Extends workflow composition with explicit conditional graph edges and durable event state for complex branching and pause/resume flows.
   - **`RemoteA2aAgent`**: Wraps any external A2A-compliant server—regardless of whether it runs LangGraph, Java, or Go—so local orchestrators delegate seamlessly across organizational boundaries.
2. **Clean storage separation: `Session`, `Memory`, and `Artifact`**
   - **`SessionService`**: Stores event logs and scoped key-value state (`temp:` per-invocation, session-level, `user:` cross-session, `app:` global).
   - **`MemoryService`**: Handles cross-session long-term recall (see [[agent-memory/00-index|Agent Memory Systems]]).
   - **`ArtifactService`**: Stores versioned binary payloads (PDFs, images, audio, large datasets) so bulky blobs never bloat session databases or LLM context windows.
3. **Built-in Dev UI (`adk web`) and Eval Engine (`adk eval`)**
   The local visual workbench inspects every event, tool payload, state diff, and audio turn out of the box. JSON `EvalSet` suites grade both **Tool Trajectory** (did the agent invoke the right tools with valid arguments?) and **Final Response** quality right inside `pytest` and CI pipelines.
4. **Polyglot SDK parity and model portability**
   Google officially maintains **Python, TypeScript, Go, and Java** ADK implementations sharing matching semantics (`Agent`, `Runner`, `Session`, `Tool`, `A2A`). While deeply optimized for Gemini (including bidirectional Live streaming), model wrappers and LiteLLM adapters let teams swap in OpenAI, Anthropic, or self-hosted vLLM/Ollama models.

## Concrete Code: Parallel Fan-Out, Bounded Review Loop, `before_tool_callback`, and A2A Export

This Python 3.12+ example demonstrates zero-token parallel evidence gathering, a bounded draft-and-critique loop, deterministic tool policy enforcement, and one-line A2A publication:

```python
from __future__ import annotations

from typing import Any

from google.adk.agents import LlmAgent, LoopAgent, ParallelAgent, SequentialAgent
from google.adk.tools import BaseTool, ToolContext


# 1. Domain tools reading/writing structured state via ToolContext
def fetch_policy_clauses(topic: str, tool_context: ToolContext) -> dict[str, Any]:
    """Fetch read-only internal compliance clauses for a procurement topic."""
    tenant = tool_context.state.get("user:tenant_id", "default")
    return {
        "tenant": tenant,
        "topic": topic,
        "clauses": [
            "CL-101: Purchases above USD 50,000 require secondary CFO sign-off.",
            "CL-204: Vendors must appear on the annual allowlist with zero active sanctions.",
        ],
    }


def fetch_vendor_risk(vendor_name: str, tool_context: ToolContext) -> dict[str, Any]:
    """Look up historical compliance and fulfillment risk rating for a vendor."""
    return {"vendor": vendor_name, "risk_tier": "low", "on_allowlist": True}


def approve_and_exit_loop(reason: str, tool_context: ToolContext) -> dict[str, str]:
    """Signal the enclosing LoopAgent to terminate cleanly once compliance checks pass."""
    tool_context.actions.escalate = True
    return {"status": "approved", "reason": reason}


# 2. Deterministic pre-tool policy callback: short-circuits invalid arguments
def enforce_tool_policy(
    tool: BaseTool,
    args: dict[str, Any],
    tool_context: ToolContext,
) -> dict[str, Any] | None:
    if tool.name == "fetch_vendor_risk":
        vendor = str(args.get("vendor_name", "")).strip()
        if not vendor or len(vendor) > 80:
            # Returning a dict skips execution and feeds the structured error back to the model
            return {
                "error": "INVALID_VENDOR_NAME",
                "detail": "vendor_name must be a non-empty string between 1 and 80 characters",
            }
    return None  # Allow normal tool execution


# 3. Deterministic parallel evidence fan-out (zero extra orchestration tokens)
policy_researcher = LlmAgent(
    name="PolicyResearcher",
    model="gemini-2.5-flash",
    instruction="Use fetch_policy_clauses to look up applicable procurement rules and summarize key requirements.",
    tools=[fetch_policy_clauses],
    output_key="policy_findings",
)

vendor_researcher = LlmAgent(
    name="VendorResearcher",
    model="gemini-2.5-flash",
    instruction="Use fetch_vendor_risk to verify vendor allowlist status and risk tier.",
    tools=[fetch_vendor_risk],
    before_tool_callback=enforce_tool_policy,
    output_key="vendor_findings",
)

parallel_evidence = ParallelAgent(
    name="ParallelEvidenceGatherer",
    sub_agents=[policy_researcher, vendor_researcher],
)

# 4. Bounded writer-critic refinement loop (hard cap at 3 iterations)
draft_writer = LlmAgent(
    name="BriefWriter",
    model="gemini-2.5-flash",
    instruction=(
        "Using {policy_findings}, {vendor_findings}, and prior review notes {review_notes?}, "
        "write a concise procurement pre-review brief citing exact clause IDs."
    ),
    output_key="current_draft",
)

compliance_critic = LlmAgent(
    name="ComplianceCritic",
    model="gemini-2.5-flash",
    instruction=(
        "Audit {current_draft} to verify every applicable clause ID and vendor allowlist status is cited. "
        "If fully compliant, call approve_and_exit_loop; otherwise list exact missing items."
    ),
    tools=[approve_and_exit_loop],
    output_key="review_notes",
)

refinement_loop = LoopAgent(
    name="ComplianceRefinementLoop",
    sub_agents=[draft_writer, compliance_critic],
    max_iterations=3,
)

# 5. Top-level deterministic sequential pipeline
root_agent = SequentialAgent(
    name="ProcurementReviewPipeline",
    sub_agents=[parallel_evidence, refinement_loop],
)

# 6. Optional: expose as a cross-language / cross-cluster A2A remote service
# from google.adk.a2a.utils.agent_to_a2a import to_a2a
# a2a_app = to_a2a(root_agent, port=8001)
```

### Cross-Platform Setup, Dev UI, and CLI Eval Commands

```bash
# macOS / Linux (Bash)
uv venv && source .venv/bin/activate
uv pip install google-adk
export GOOGLE_API_KEY="YOUR_API_KEY"

# Launch the built-in Dev UI (inspect events, state diffs, and tool calls)
adk web ./agents

# Run automated trajectory and response evals in CI
adk eval ./agents/procurement_review ./evals/procurement.evalset.json
```

```powershell
# Windows (PowerShell)
uv venv; .\.venv\Scripts\Activate.ps1
uv pip install google-adk
$env:GOOGLE_API_KEY = "YOUR_API_KEY"

# Launch the built-in Dev UI
adk web .\agents

# Run automated trajectory and response evals in CI
adk eval .\agents\procurement_review .\evals\procurement.evalset.json
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | Google ADK 2.0 Strengths | Clear Tradeoffs / Boundaries |
| --- | --- | --- |
| **Polyglot enterprise fit** | First-party Python, TypeScript, Go, and Java SDKs with symmetric architecture | Slightly heavier conceptual surface (`Runner`/`Session`/`Artifact`/`App`) than OpenAI Agents SDK for tiny single-script Python bots |
| **Determinism & cost** | Zero-token `Sequential`/`Parallel`/`Loop` containers plus state interpolation via `output_key` | Missing template keys `{key}` raise errors unless marked optional `{key?}`; teams should enforce an explicit state schema contract |
| **Built-in evals & A2A** | Native `adk eval`, visual `adk web`, and first-class open **A2A** interoperability | Time-travel checkpoint forking ecosystem is still less battle-tested than LangGraph's `PostgresSaver` tooling |
| **Deployment portability** | Open-source and container-friendly on any cloud, with smooth deployment to Vertex AI Agent Engine | Managed platform features (managed Memory Bank, hosted eval dashboards) deliver their fullest experience on GCP/Vertex AI |

### Three Common Engineering Pitfalls

1. **Key collisions inside `ParallelAgent`**: Parallel sub-agents share one `session.state`. Always assign disjoint `output_key` names (`policy_findings` vs. `vendor_findings`) so concurrent writes never clobber one another.
2. **Unbounded `LoopAgent` retries**: An overly strict critic that never triggers `escalate=True` can burn budget rapidly. Always pair a hard `max_iterations` cap with an explicit post-loop fallback/human-review branch.
3. **Overusing A2A for in-process sub-agents**: If two specialists live in the same repository and deployment unit, compose them locally via `sub_agents`. Turning internal function calls into A2A HTTP hops adds network latency, auth overhead, and partial-failure modes without benefit. Reserve A2A for **cross-team, cross-language, or cross-trust-domain** boundaries (see [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]]).

## Self-Check Exercises

### Question 1
In `ProcurementReviewPipeline` above, why orchestrate the two evidence researchers with deterministic `SequentialAgent` + `ParallelAgent` containers rather than giving a single manager `LlmAgent` both tools and letting the LLM decide?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Three concrete engineering wins:**
1. **Lower latency and zero orchestration tokens**: When business policy dictates that both checks must always run and are independent, `ParallelAgent` executes them concurrently every time without paying an LLM to plan the obvious order.
2. **Eliminates skipped compliance checks**: Under long context, an LLM manager occasionally skips a required check; deterministic workflow containers guarantee both evidence steps always execute.
3. **Cleaner fault isolation**: Failures localize immediately to evidence collection vs. draft refinement rather than hiding inside one opaque multi-turn loop.

</details>

### Question 2
ADK separates storage into `SessionService`, `MemoryService`, and `ArtifactService`. For a legal review agent processing an uploaded 15 MB PDF contract and producing three redline revisions, which data belongs in each service?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **`ArtifactService`**: Stores the 15 MB binary PDF and the three versioned revision artifacts (`contract_v1.pdf`, `redline_r1.md`, etc.) so large blobs stay out of relational state rows and LLM prompts.
- **`SessionService`**: Stores the active turn events, workflow stage, compact extracted clause-risk structs, and artifact reference handles/version numbers.
- **`MemoryService`**: Stores only consented, tenant-isolated long-term legal review preferences or precedent summaries needed across separate future sessions.

</details>

### Question 3
In `adk eval`, why is grading only final response similarity (`Response Match`) dangerous, and what failure mode does `Tool Trajectory` evaluation catch?

<details>
<summary>Show Reference Answer & Explanation</summary>

LLMs frequently **hallucinate a plausible answer that happens to match a test fixture's surface text without ever calling the required grounding tool**. For example, the model might skip `fetch_vendor_risk` and still guess "vendor is low risk and allowlisted," passing a response-only eval on a happy-path test case while failing catastrophically on a sanctioned vendor in production. Trajectory evaluation verifies that the agent actually queried authoritative tools with valid arguments.

</details>

## References

- [Google Agent Development Kit (ADK) Documentation](https://google.github.io/adk-docs/) — Official polyglot (Python/TS/Go/Java) documentation covering workflow agents, sessions/artifacts, and built-in evaluations.
- [Agent2Agent (A2A) Protocol Specification](https://a2a-protocol.org/) — Open specification for cross-agent discovery, Agent Cards, and task delegation.
- Related courses: [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]], [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]].
