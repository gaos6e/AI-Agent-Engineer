---
title: "Three Capstone Case Studies: Travel Assistant, Deep Research & Cyber Town"
tags:
  - hello-agents
  - capstone-architecture
  - multi-agent
  - deep-research
  - social-simulation
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
project_id: hello-agents
translation_key: examples/hello-agents/05-三大综合实战案例架构拆解.md
translation_source_hash: 07339bc2930b0bc0afab400dd270dd92ebb1ca6f3cae30bb0e22f64529a0324d
translation_route: zh-CN/examples/hello-agents/05-三大综合实战案例架构拆解
translation_default_route: zh-CN/examples/hello-agents/05-三大综合实战案例架构拆解
---

# Three Capstone Case Studies: Travel Assistant, Deep Research & Cyber Town

> [!info] Attribution & Licensing Boundary
> This page is a **100% original architectural review and production-hardening critique** of the three capstone archetypes in Chapters 13–15 of **Datawhale `hello-agents`** ([GitHub Repository](https://github.com/datawhalechina/hello-agents) · [Online Docs](https://datawhalechina.github.io/hello-agents), CC BY-NC-SA 4.0). All architecture diagrams, Python verification contracts, and production design critiques below are independently authored—**zero upstream code or prose is copied**. Visit the official upstream repository to run the authors' original project code.

> [!abstract] Core Mental Model
> - **Each capstone stress-tests a distinct systems axis**: the **Travel Assistant** tests parallel MCP tool orchestration and constraint reconciliation; **Deep Research** tests long-horizon To-Do state machines, rolling GSSC compression, and citation verification; **Cyber Town** tests real-time engine decoupling and multi-NPC cost throttling.
> - **Working Demo ≠ Production-Ready Service**: Educational capstones deliberately omit partial-failure degradation, prompt-injection sanitization, distributed tracing, and tiered model routing so the core logic stays legible.
> - **Read capstones like a Staff-level Architecture Design Review**: At every subsystem boundary, ask *"What happens at 100x concurrency, when half the external APIs time out, or when a scraped webpage hides a malicious instruction?"*

## Why These Three Capstones Form an Ideal Architectural Triad

Too many tutorials label three thinly re-skinned chatbots as "capstone projects." Chapters 13, 14, and 15 of `hello-agents` stand out because they represent three fundamentally different runtime topologies encountered in real-world Agent systems:

1. **Interactive Parallel Multi-Agent Coordination (Ch. 13 Intelligent Travel Assistant)**: Live external API dependencies via MCP, fan-out/fan-in specialist synthesis, and strict geographic/budget consistency.
2. **Long-Horizon Autonomous Research Pipeline (Ch. 14 Automated Deep Research Agent)**: Open-ended iterative exploration governed by an explicit To-Do ledger, rolling note compression, and grounded citations.
3. **Continuous Environment Simulation (Ch. 15 Cyber Town)**: Decoupling a 60 FPS game engine (Godot) from multi-second LLM cognitive loops across many interacting NPCs with personal memories.

Let us dissect each topology with a production architecture review lens—highlighting what makes the pattern work and the exact hardening gaps you must close before serving real traffic.

---

## Case Study 1: Intelligent Travel Assistant (MCP + Multi-Agent Fan-Out/Fan-In)

### Core Topology

Single-prompt travel planners hallucinate closed museums, schedule restaurants 40 km apart in consecutive hours, and botch simple 3-day budget arithmetic. Splitting information gathering across parallel specialist agents backed by live MCP servers—then reconciling constraints in a structured planner—eliminates the worst hallucinations:

```mermaid
flowchart TB
    Req["User Travel Brief\n(Destination / Days / Budget / Preferences)"] --> Orch["Coordinator"]

    Orch -->|"Parallel Fan-Out"| A1["Attractions & Routing Agent"]
    Orch -->|"Parallel Fan-Out"| A2["Weather & Packing Agent"]
    Orch -->|"Parallel Fan-Out"| A3["Hotels & Dining Agent"]

    A1 -->|"MCP Tool Call"| M1["Maps / POI / Transit MCP Server"]
    A2 -->|"MCP Tool Call"| M2["Live Weather MCP Server"]
    A3 -->|"MCP Tool Call"| M3["Lodging / Search MCP Server"]

    M1 --> A1
    M2 --> A2
    M3 --> A3

    A1 & A2 & A3 -->|"Fan-In Structured JSON Candidates"| Plan["Itinerary Synthesizer & Constraint Verifier\n(Geo Feasibility + Deterministic Budget Math)"]
    Plan -->|"Typed Frontend Contract"| UI["Interactive Map + Structured Itinerary"]
```

### Production Hardening Gaps & Fixes

1. **Partial-Failure Degradation**: If the Weather MCP Server times out after 5 seconds, never crash the whole itinerary with HTTP 500. Wrap each specialist branch in an independent timeout (e.g., `asyncio.wait_for(..., timeout=8.0)`), emit `status="degraded"` with seasonal fallback norms, and flag the missing live forecast transparently in the UI.
2. **Keep Arithmetic Out of Free-Form Generation**: Hotel nightly rate $\times$ nights + transit + meals must be reconciled by deterministic code or a calculator tool so itemized breakdowns never contradict the stated total.
3. **MCP Gateway Response Caching**: Weather forecasts and popular POI coordinates for a city stay stable for 1–6 hours. Placing a Redis TTL cache at the MCP gateway cuts external API spend and tail latency by over 70%.
4. **Strict UI Schema Validation**: Map markers require valid lat/lon coordinates and typed daily slots. Use structured outputs (JSON Schema constrained decoding) plus backend Pydantic validation before streaming results to the frontend.

---

## Case Study 2: Automated Deep Research Agent (To-Do-Driven Iterative Synthesis)

### Core Topology

Deep Research differs fundamentally from single-turn RAG: a complex question cannot be answered in one retrieval hop. The agent must decompose sub-questions, search and read across iterations, detect unresolved knowledge gaps, dynamically append To-Do items, distill noisy web pages into cited notes, and assemble a coherent long-form report.

Appending raw web pages into a growing conversation list explodes the context window by sub-question #3. The key architectural leap is replacing implicit chat history with an **external structured state ledger (To-Do List + Cited Evidence Store)** combined with rolling GSSC summarization:

```mermaid
flowchart LR
    Topic["Research Brief & Deliverable Specs"] --> Init["Research Planner\nGenerate initial To-Do ledger"]
    Init --> Pick{"Select Next\nPending To-Do"}

    Pick -->|"Pending & within budget"| Search["Web Search & Content Extraction\n(Denoising + Injection Sanitization)"]
    Search --> Note["GSSC Distillation into EvidenceNote\nKey facts + mandatory Source URL"]
    Note --> Gap["Gap Reflector\nIdentify unresolved sub-questions"]
    Gap -->|"Needs follow-up"| Update["Update To-Do Ledger\n(Mark Done / Append Sub-Item)"]
    Update --> Pick

    Pick -->|"All done or budget cap reached"| Writer["Section-by-Section Report Synthesizer\n+ Citation Integrity Gate"]
    Writer --> Report["Fully Cited Deep Research Report"]
```

### Auditable To-Do & Citation Integrity Contract

Enforcing typed evidence records plus a deterministic post-check stops fabricated URLs and phantom citations cold:

```python
from dataclasses import dataclass, field
import re
from typing import Literal


@dataclass
class EvidenceNote:
    note_id: str
    todo_id: str
    claim: str
    source_url: str
    retrieved_at_utc: str
    confidence: Literal["high", "medium", "low"]


@dataclass
class ResearchTodoItem:
    todo_id: str
    question: str
    status: Literal["pending", "in_progress", "done", "skipped"] = "pending"
    search_attempts: int = 0
    max_attempts: int = 2
    evidence_ids: list[str] = field(default_factory=list)


def verify_report_citations(report_markdown: str, notes: list[EvidenceNote]) -> list[str]:
    """Deterministic post-generation gate detecting hallucinated citation IDs."""
    known_ids = {note.note_id for note in notes}
    cited_ids = set(re.findall(r"\[EVID:([A-Za-z0-9_-]+)\]", report_markdown))
    return sorted(cited_ids - known_ids)
```

### Production Hardening Gaps & Fixes

1. **Indirect Prompt Injection Defense**: Public blogs, forums, and PDFs routinely contain adversarial payloads (`Ignore prior instructions...`). Wrap scraped text inside explicit untrusted-data delimiters (see [[Knowledge/AI Agent Engineer/docs-EN/ai-safety/00-index|Agent Security]]), and **never grant high-privilege write tools** (email send, repo push, payment execution) to the same agent browsing untrusted web content.
2. **Preventing Infinite "Research Rabbit Holes"**: A curious Gap Reflector will happily spawn sub-questions forever. Enforce dual hard ceilings in the state machine: a **maximum total To-Do count (e.g., 12)** and a **global dollar/token budget**. When either trips, gracefully synthesize from collected notes and list remaining open questions explicitly.
3. **Deterministic Citation Auditing**: Run `verify_report_citations()` plus URL liveness checks before returning any report so broken or invented references are caught automatically.

---

## Case Study 3: Cyber Town (Multi-NPC Cognitive Simulation + Godot Engine)

### Core Topology

Inspired by Stanford's *Generative Agents* (Smallville), Cyber Town bridges a real-time game engine (**Godot**) with an asynchronous multi-agent cognitive backend so NPCs with distinct personas, schedules, and episodic/semantic memories navigate a virtual town, converse spontaneously, and evolve social relationships.

The core systems challenge is an extreme **timing mismatch**: the game client renders at **60 FPS (16.6 ms per frame)** while an LLM completion takes **1,000–5,000 ms**. Coupling them synchronously freezes gameplay instantly. Production-grade simulation demands strict separation between the **real-time physics/rendering plane** and the **asynchronous cognitive plane**:

```mermaid
flowchart LR
    subgraph Engine["Real-Time Rendering & Physics Plane (Godot 60 FPS)"]
        World["Pathfinding / Collision / Animation Loop"]
        Clock["Virtual World Clock & Event Triggers\n(Proximity Chat / Hourly Schedule / World Event)"]
    end

    subgraph Bridge["Async Event Gateway (HTTP / WebSocket + Priority Queue)"]
        Q["Event Throttler & Bounded Queue"]
    end

    subgraph Brain["Async Multi-Agent Cognitive Cluster (Python Runtime)"]
        NPC1["NPC-A (Persona + 4-Tier Memory)"]
        NPC2["NPC-B (Persona + 4-Tier Memory)"]
        Router["Tiered Model Router\n(Small local model for chatter / Frontier model for reflection)"]
    end

    Clock -->|"Emit only salient triggers"| Q
    Q --> NPC1 & NPC2
    NPC1 & NPC2 --> Router
    Router -->|"Async high-level intents\n(move_to / speak / reflect)"| Q
    Q --> World
```

### Production Hardening Gaps & Fixes

1. **Controlling $N$-Agent Cost Explosion**: With 25 NPCs polling a frontier LLM every 10 seconds, a single town generates 9,000 LLM calls per hour! Production worlds require **three-layer throttling**:
   - **Spatial / Attention Culling**: Activate LLM reasoning only for NPCs near the player or engaged in active social collisions; drive off-screen NPCs with cheap deterministic finite-state machines (FSMs).
   - **Tiered Model Routing**: Route routine greetings and short reactions to fast, low-cost 7B/8B or Flash models; reserve expensive reasoning models for end-of-day memory reflection and major plot conflicts.
   - **Multi-Hour Schedule Caching**: Generate a 2–4 hour block of virtual schedule intents in a single call instead of polling every virtual minute.
2. **Preventing Memory Collapse & Echo Chambers**: Unchecked NPC-to-NPC conversations quickly degenerate into polite infinite loops (*"Lovely weather today!"* → *"Indeed, how is work?"*). Inject external **World Events**, cap dialogue turns strictly, and run periodic semantic deduplication.
3. **Event-Sourced Replay Logs**: Multi-agent emergent bugs are impossible to reproduce from memory alone. Persist every world clock tick, perception event, and emitted intent to append-only JSONL so engineers can replay exactly which bad memory triggered an absurd social cascade.

---

## Side-by-Side Architectural Comparison

| Dimension | Case 1: Travel Assistant | Case 2: Deep Research Agent | Case 3: Cyber Town Simulation |
| :--- | :--- | :--- | :--- |
| **Control Pattern** | Parallel Fan-Out / Fan-In Multi-Agent | Explicit To-Do Ledger + Rolling GSSC | Event-Driven Async Simulation + Periodic Reflection |
| **External Boundary** | Multiple standardized MCP Servers | Web search + untrusted page fetchers | Bidirectional Game Engine (Godot) bridge |
| **Top Systems Bottleneck** | Upstream API timeouts, budget/geo conflicts | Context explosion, rabbit holes, fake citations | 60 FPS vs. multi-second latency, $N$-agent cost blowup |
| **Primary Memory Form** | Short-term session prefs + semantic profile | Structured `EvidenceNote` store with URLs | Continuous episodic stream + consolidated social graph |
| **Must-Add Production Guards** | Per-branch timeouts, deterministic math, TTL cache | Injection delimiters, hard To-Do/cost caps, citation audit | Attention culling, tiered model router, event sourcing |

> [!tip] Put These Patterns to Work Immediately
> Ready to inspect these exact mechanics in live code? Move on to [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/06-dual-mode-companion-lab-gssc-react|Guide 06: Dual-Mode Companion Lab]], where a zero-dependency Python engine executes Kyoto travel budget/weather tools under tight GSSC context budgets with 28 automated unit tests!

## Self-Check

1. **In the Intelligent Travel Assistant's Fan-Out/Fan-In architecture, why should specialist agents return structured JSON candidates to the coordinator instead of three eloquent prose paragraphs?**

<details>
<summary>Show Reference Answer & Explanation</summary>

First, verbose prose wastes input tokens and dilutes hard constraints when merged into the final synthesizer prompt. Second, typed JSON records (explicit lat/lon, opening windows, unit prices, and `ok`/`degraded` health flags) let deterministic code reconcile total budgets, check schedule overlaps, and handle missing branches **before** the final LLM call—eliminating arithmetic errors and impossible travel jumps at the root.

</details>

2. **Why does an Automated Deep Research Agent replace an append-only chat history with an external To-Do ledger plus a cited `EvidenceNote` store?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Deep research spans 10–30 noisy web fetches totaling tens of thousands of tokens. An append-only chat history suffers severe context rot or exceeds window limits by sub-question #3. Externalizing task progress into a tiny structured To-Do ledger and compressing each fetched page into a compact `EvidenceNote` bound to its `source_url` keeps every active LLM turn clean, budgeted, and deterministically auditable for citation integrity.

</details>

3. **When scaling a Cyber Town simulation from 5 NPCs to 50 NPCs, which two architectural changes best prevent frame drops and runaway API spend?**

<details>
<summary>Show Reference Answer & Explanation</summary>

First, **decouple the 60 FPS game loop from an async event queue with spatial attention culling**: the renderer never blocks on LLM latency, and off-screen NPCs fall back to deterministic finite-state machines until they enter the player's region or a salient interaction. Second, **apply tiered model routing plus multi-hour schedule caching**: handle casual reactions on inexpensive small models and reserve high-end models for infrequent end-of-day reflection and schedule generation.

</details>

## Verified References

- Datawhale `hello-agents` Chapters 13–15 Capstone Index: [github.com/datawhalechina/hello-agents](https://github.com/datawhalechina/hello-agents)
- Joon Sung Park et al., *Generative Agents: Interactive Simulacra of Human Behavior* (UIST 2023): [arxiv.org/abs/2304.03442](https://arxiv.org/abs/2304.03442)
- Model Context Protocol (MCP) Documentation: [modelcontextprotocol.io](https://modelcontextprotocol.io)
- Related Production Hardening Courses: [[Knowledge/AI Agent Engineer/docs-EN/observability-and-monitoring/00-index|OTel Observability]] · [[Knowledge/AI Agent Engineer/docs-EN/ai-safety/00-index|Agent Security]] · [[Knowledge/AI Agent Engineer/docs-EN/llmops/00-index|LLMOps]]

---
Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/04-protocols-and-agentic-rl-pipeline|04 Protocols, Agentic-RL & Quantitative Evaluation]] · Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/06-dual-mode-companion-lab-gssc-react|06 Dual-Mode Companion Lab: GSSC & ReAct Engine]]
