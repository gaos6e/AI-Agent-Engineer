---
title: "Building a Framework from Scratch: HelloAgents Core Design & Three Classic Loops"
tags:
  - hello-agents
  - agent-framework
  - react
  - plan-and-solve
  - reflection
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
project_id: hello-agents
translation_key: examples/hello-agents/02-从零造框架-HelloAgents核心设计剖析.md
translation_source_hash: 41fd4c864e4cd433ca6a983b3704ce5ec3df194b77d854433fdc78702f942ba1
translation_route: zh-CN/examples/hello-agents/02-从零造框架-HelloAgents核心设计剖析
translation_default_route: zh-CN/examples/hello-agents/02-从零造框架-HelloAgents核心设计剖析
---

# Building a Framework from Scratch: `HelloAgents` Core Design & Three Classic Loops

> [!info] Attribution & Licensing Boundary
> This page is a **100% original architectural dissection** of the core design ideas explored in Chapters 4 and 7 of **Datawhale `hello-agents`** ([GitHub Repository](https://github.com/datawhalechina/hello-agents) · [Online Docs](https://datawhalechina.github.io/hello-agents), CC BY-NC-SA 4.0). Every diagram, engineering critique, and Python snippet below is independently authored from first principles—**zero upstream code or prose is copied**. Please consult the official repository to inspect upstream `HelloAgents` source files directly.

> [!abstract] Core Mental Model
> - **Zero-Magic Minimalism**: A maintainable Agent runtime needs only five sharply bounded primitives: `Message` (typed turn contract), `Config` (guardrails), `LLM Adapter` (protocol normalization), `ToolRegistry` (ACI schema and error isolation), and `Agent Loop` (bounded state machine).
> - **Control Loops Encode Cognitive Rhythm**: `ReAct` (interleaved explore-and-act), `Plan-and-Solve` (explicit decomposition before execution), and `Reflection` (draft–critique–revise) are distinct state machines built atop the exact same runtime primitives.
> - **Fold Tool Errors Inward Instead of Crashing Outward**: When a model emits broken JSON or invents an unknown tool name, the registry must convert the failure into a structured observation so the model can self-correct on the next turn.

## Problem & Intuition: Why Heavyweight Wrapper Magic Hurts in Production

Consider a realistic production outage: a team wires a customer order-lookup assistant inside a heavyweight orchestration framework featuring five layers of class inheritance and implicit callback middleware. One morning the upstream model provider rolls a minor checkpoint update. Suddenly, 12% of requests return `500 Internal Server Error` and average token consumption quadruples. The on-call engineer opens the logs and sees only an opaque `ChainExecutionError`—no visibility into the exact `messages` array sent over HTTP, no idea whether a hidden retry decorator fired three times, and no clue whether a regex output parser choked on valid markdown.

The motivation behind building a lightweight framework from scratch (as explored in Chapter 7 of `hello-agents`) is **not** "never adopt an open-source SDK." It is cultivating **anti-black-box engineering intuition**:
1. Stripped to essentials, every Agent runtime is a bounded `while not done:` loop coordinating HTTP completions and deterministic function dispatch.
2. Once you understand the exact contract connecting `Message`, `Config`, `HelloAgentsLLM`-style adapters, `ToolRegistry`, and loop controllers, you can diagnose any modern SDK (LangGraph, OpenAI Agents SDK, Claude Agent SDK, and others) in minutes.

## Architecture & Mechanism: Five Decoupled Core Primitives

Cleanly decoupling a minimal Agent framework yields the following dependency architecture:

```mermaid
flowchart TB
    User["Caller / CLI / Web Service"] --> Agent["Base Agent & Paradigm Controllers"]

    subgraph Core["Zero-Magic Core Primitives"]
        Cfg["Config (timeouts / max_steps / model params)"]
        Msg["Message (role / content / metadata)"]
        LLM["LLM Adapter (unified OpenAI-compatible protocol)"]
        Reg["ToolRegistry (schema export / validation / error isolation)"]
    end

    Agent -->|"reads guardrails"| Cfg
    Agent -->|"assembles history"| Msg
    Agent -->|"1. sends messages + tools"| LLM
    LLM -->|"2. returns text or tool_calls"| Agent
    Agent -->|"3. dispatches execution"| Reg
    Reg -->|"4. returns Ok or structured Error observation"| Agent

    subgraph Paradigms["Three Classic Control Loops"]
        R1["ReActAgent (dynamic thought-action interleaving)"]
        R2["PlanAndSolveAgent (explicit plan + step execution)"]
        R3["ReflectionAgent (draft + critic + bounded revision)"]
    end

    Agent -.-> R1
    Agent -.-> R2
    Agent -.-> R3
```

Let us examine why each primitive matters and where naive implementations break in production.

### 1. `Message` & `Config`: Eliminate Raw Dict Soup and Scattered Magic Numbers

Quick prototypes pass `list[dict[str, str]]` everywhere while burying `max_steps=10`, `temperature=0.7`, and `timeout=30` across helper defaults. As soon as multi-turn tool calling enters the picture, a single missing `tool_call_id` or unbounded retry silently deadlocks worker threads.

Defining immutable `@dataclass(frozen=True)` contracts for `Message` and `AgentConfig` enforces discipline at the boundary:
- Every message carries explicit `role`, `content`, step metadata, and optional priority hints;
- Provider-specific wire dicts are serialized in one place (`to_provider_dict()`) right before network I/O;
- Every runtime guardrail (`max_steps`, `timeout_seconds`, `max_reflections`, `token_budget`) lives in `AgentConfig`, never hard-coded inside loop branches.

### 2. Unified LLM Adapter (`HelloAgentsLLM` Pattern): Provider Portability & Fail-Closed Auth

Real engineering teams run Ollama or vLLM locally, DeepSeek or Qwen in staging, and frontier commercial models in production. A thin adapter layer solves three clean responsibilities:
1. **Predictable Configuration Resolution**: Resolve credentials in explicit precedence order (`explicit arg > environment variable OPENAI_API_KEY / OPENAI_BASE_URL / OPENAI_MODEL > fail-closed error`). Never hard-code secrets, and raise an actionable error before opening a socket if credentials are missing.
2. **Response Normalization**: Translate streaming or non-streaming responses into a single `ModelTurnResponse` distinguishing plain text answers from structured `tool_calls`.
3. **Swappable Transport for Deterministic Testing**: Accept a `MockPolicyClient` or injected transport function so the entire agent runtime runs 100% offline in CI—the exact pattern implemented in our [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/06-dual-mode-companion-lab-gssc-react|Guide 06 dual-mode companion lab]].

### 3. `ToolRegistry`: Turning ACI Principles into Hard Code Contracts

`ToolRegistry` is the highest-leverage safety boundary in the entire framework, yet beginners routinely reduce it to a bare `dict[str, Callable]`. That shortcut fails in three predictable production ways:
- The model emits truncated JSON (missing a closing brace), and raw `json.loads()` crashes the entire HTTP handler with a 500 error;
- The model passes `"3"` instead of integer `3`, or hallucinates an undeclared parameter key;
- A downstream API times out inside the tool handler, unwinding the stack and throwing away all prior reasoning steps.

Compare a **brittle naive dispatcher (Before)** with a **fail-closed registry (After)**:

```python
# === Before (Brittle: one malformed argument kills the entire agent run) ===
import json

TOOLS = {"add": lambda a, b: a + b}

def naive_dispatch(tool_name: str, raw_args: str) -> str:
    # Risk 1: unknown tool_name -> KeyError crash
    # Risk 2: malformed JSON -> JSONDecodeError crash
    # Risk 3: missing/wrong types -> TypeError crash with zero self-correction chance
    args = json.loads(raw_args)
    return str(TOOLS[tool_name](**args))
```

```python
# === After (Production Fail-Closed Contract: fold boundary errors into observations) ===
from dataclasses import dataclass
import json
from typing import Any, Callable


@dataclass(frozen=True)
class ToolResult:
    call_id: str
    name: str
    ok: bool
    output: str = ""
    error: str = ""

    def as_observation(self) -> str:
        return (
            f"[tool:{self.name} ok=true] {self.output}"
            if self.ok
            else f"[tool:{self.name} ok=false error={self.error}]"
        )


class SafeToolRegistry:
    def __init__(self) -> None:
        self._handlers: dict[str, tuple[dict[str, Any], Callable[[dict[str, Any]], str]]] = {}

    def register(self, name: str, schema: dict[str, Any], handler: Callable[[dict[str, Any]], str]) -> None:
        if name in self._handlers:
            raise ValueError(f"Duplicate tool registration: {name}")
        self._handlers[name] = (schema, handler)

    def execute(self, call_id: str, name: str, raw_args: str) -> ToolResult:
        if name not in self._handlers:
            return ToolResult(call_id, name, ok=False, error=f"Unknown tool '{name}'. Available: {sorted(self._handlers)}")
        try:
            payload = json.loads(raw_args)
        except json.JSONDecodeError as exc:
            return ToolResult(call_id, name, ok=False, error=f"Invalid JSON at pos {exc.pos}: {exc.msg}")
        if not isinstance(payload, dict):
            return ToolResult(call_id, name, ok=False, error="Tool arguments must be a JSON object.")

        schema, handler = self._handlers[name]
        missing = [req for req in schema.get("required", []) if req not in payload]
        if missing:
            return ToolResult(call_id, name, ok=False, error=f"Missing required fields: {missing}")

        try:
            return ToolResult(call_id, name, ok=True, output=str(handler(payload)))
        except Exception as exc:  # Intentional isolation so transient tool faults stay recoverable
            return ToolResult(call_id, name, ok=False, error=f"{type(exc).__name__}: {exc}")
```

When a modern LLM receives `[tool:search_knowledge ok=false error=Invalid JSON ...]`, it almost always repairs the JSON payload cleanly on the very next step—you can watch this recovery directly via `--simulate-bad-json` in Guide 06. For deeper Agent-Computer Interface (ACI) design guidance, see [[Knowledge/AI Agent Engineer/docs-EN/tool-calling/00-index|Tool Calling and ACI Tool Design]].

## Dissecting the Three Classic Agent Control Loops

Chapters 4 and 7 of `hello-agents` implement three foundational agent paradigms atop these shared primitives. Think of them as distinct control topologies tuned for different levels of task uncertainty and output criticality:

```mermaid
flowchart LR
    subgraph ReAct["1. ReAct (Dynamic Exploration)"]
        R_T["Thought"] --> R_A["Action (Tool Call)"] --> R_O["Observation"] --> R_D{"Done?"}
        R_D -->|"No & within max_steps"| R_T
        R_D -->|"Yes"| R_F["Final Answer"]
    end

    subgraph Plan["2. Plan-and-Solve (Upfront Decomposition)"]
        P_P["Planner emits step list"] --> P_E["Executor runs step"] --> P_U{"Steps left?"}
        P_U -->|"Yes"| P_E
        P_U -->|"No"| P_S["Synthesizer merges outputs"]
    end

    subgraph Reflect["3. Reflection (Iterative Quality Gate)"]
        F_G["Generator writes draft"] --> F_C["Critic audits defects"] --> F_V{"APPROVED?"}
        F_V -->|"REVISE & within cap"| F_G
        F_V -->|"Yes or cap reached"| F_Out["Emit Final Output"]
    end
```

### Paradigm 1: ReAct (Reasoning + Acting)
- **Mechanism**: Chooses only the next immediate action, observes real environment output, and adapts its next thought accordingly. While early tutorials parsed `Thought:` / `Action:` with regexes, 2026 production systems should strongly prefer **native structured Tool Calling** (JSON Schema + `tool_call_id`), falling back to text parsing only for tiny legacy local models.
- **Classic Failure Mode**: Getting stuck repeating the exact same search query or retrying a permanently broken tool until hitting `max_steps`. Add both a hard step cap and a **duplicate-call detector** that injects a corrective hint whenever `(tool_name, normalized_args)` repeats back-to-back.

### Paradigm 2: Plan-and-Solve
- **Mechanism**: Separates upfront decomposition (`Planner`) from step-by-step tool execution (`Executor`) and final assembly (`Synthesizer`).
- **Production Upgrade (Dynamic Replanning)**: Rigid static plans break whenever Step 1 invalidates assumptions (e.g., a hotel is sold out or an API lacks requested dates). Production systems evolve Plan-and-Solve into a **dynamic To-Do ledger** (as examined in the Chapter 14 Deep Research capstone) allowing steps to be updated or skipped while preserving a global budget ceiling.

### Paradigm 3: Reflection (Draft–Critique–Revise)
- **Mechanism**: Introduces a distinct critic persona (ideally backed by an independent system prompt, stronger reviewer model, or deterministic verifier) to expose missing constraints, arithmetic flaws, or policy violations before final delivery.
- **Critical Warning**: **Never trust pure LLM self-congratulation without external grounding.** Without objective signals (unit tests, schema checks, calculator assertions), ungrounded verbal self-critique frequently degrades a correct first draft into a worse second draft. Always enforce a tight `max_reflections` cap (typically 1–3 rounds).

Here is a compact production-oriented skeleton demonstrating how deterministic gates should always run **before** spending tokens on an LLM critic:

```python
from typing import Callable


def run_bounded_reflection(
    *,
    goal: str,
    draft_fn: Callable[[str, list[str]], str],
    critic_fn: Callable[[str, str], str],
    deterministic_check_fn: Callable[[str], list[str]],
    max_reflections: int = 2,
) -> tuple[str, bool, str]:
    """Run zero-cost deterministic checks before invoking an LLM critic."""
    notes: list[str] = []
    draft = ""
    for attempt in range(max_reflections + 1):
        draft = draft_fn(goal, notes)
        notes.append(f"Draft #{attempt + 1}: {draft}")

        # 1. Zero-token objective verification first (schemas, unit tests, totals)
        rule_errors = deterministic_check_fn(draft)
        if rule_errors:
            notes.append(f"Deterministic Errors: {'; '.join(rule_errors)}")
            continue

        # 2. Semantic and completeness audit via independent critic
        verdict = critic_fn(goal, draft)
        if verdict.startswith("APPROVED"):
            return draft, True, "approved"
        notes.append(f"Critic Feedback: {verdict}")

    return draft, False, "max_reflections_exceeded"
```

## Engineering Trade-Offs & Debugging Pitfalls

| Comparison Axis | ReAct | Plan-and-Solve | Reflection | Production Hybrid Pattern |
| :--- | :--- | :--- | :--- | :--- |
| **End-to-End Latency** | Moderate (1 round-trip per step) | Higher (+2 turns for plan & synthesis) | High (+2 turns per revision cycle) | Use ReAct on interactive paths; Plan + Reflect on async jobs |
| **Token Growth Profile** | Linear to quadratic as observations pile up | High, though sub-steps can isolate context | Multiplies with retry count | Always pair with GSSC budgeting and prefix KV-cache reuse |
| **Dominant Failure Mode** | Short-sighted loops, goal drift | Brittle static plans after surprises | Sycophancy or nitpicking loops | Anchor critics with deterministic verifiers (tests/schemas) |
| **Ideal Workload** | Interactive Q&A, lookup, triage | Multi-source research, travel/report builds | Code generation, compliance writing | Strongest composite: `Dynamic Plan (outer) + ReAct (inner) + Verifier (gate)` |

**Three Production Debugging Lessons**:
1. **Regex `Action Input:` parsers choke on code and nested JSON**: Any tool accepting Python snippets or Markdown tables will break naive line-based regex extractors. Always default to native structured `tool_calls`.
2. **Broken `tool_call_id` pairing causes instant `400 Bad Request` errors**: Both OpenAI and Anthropic APIs enforce strict pairing between an assistant message's `tool_calls` and the immediately following `tool` role responses. If history trimming drops the assistant tool-call turn while keeping the orphan tool result (or vice versa), the provider rejects the entire request.
3. **Separate read-only tools from side-effecting writes**: Mark every `ToolSpec` with `read_only: bool`. Automated model self-repair and retries are safe **only for read-only or idempotent tools**; destructive or external writes (charging cards, sending emails, mutating databases) must pass through an explicit human-approval gate (see [[Knowledge/AI Agent Engineer/docs-EN/agent-core/00-index|Agent Core Runtime]]).

## Self-Check

1. **Why should `ToolRegistry` return `ToolResult(ok=False, error=...)` on malformed JSON or unknown tool names rather than raising an exception straight to the caller?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Inside an Agent runtime, **the LLM itself is an error-handling consumer**. Raising `JSONDecodeError` or `KeyError` aborts the entire task on the first hiccup. Folding the fault into a clear, actionable observation (naming missing fields or listing valid tools) lets modern models self-repair on the very next turn. Pair this with `max_steps` and consecutive-error circuit breakers so broken loops still terminate safely.

</details>

2. **Why does running deterministic verification checks before calling an LLM Critic improve both accuracy and unit economics in a Reflection loop?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Deterministic checks (JSON schema validation, unit tests, required citation matching, exact arithmetic reconciliation) cost zero tokens, run in milliseconds, and provide 100% objective ground truth free of critic hallucinations. Reserving the LLM Critic for drafts that already satisfy hard structural invariants prevents burning expensive reasoning tokens fixing mechanical defects.

</details>

3. **Your custom ReAct runtime succeeds on Steps 1–4, then suddenly fails on Step 5 with `400 Bad Request: invalid message sequence`. Which two runtime bugs should you inspect first?**

<details>
<summary>Show Reference Answer & Explanation</summary>

First, inspect **tool-call message pairing during history trimming**: verify that window eviction never splits an `assistant` message containing `tool_calls` from its matching `tool(tool_call_id=...)` messages. Second, inspect **role alternation and empty content constraints**, as several providers reject consecutive identical roles or empty assistant messages without `tool_calls`.

</details>

## Verified References

- Datawhale `hello-agents` Chapters 4 & 7 Overview: [github.com/datawhalechina/hello-agents](https://github.com/datawhalechina/hello-agents)
- Shunyu Yao et al., *ReAct: Synergizing Reasoning and Acting in Language Models* (ICLR 2023): [arxiv.org/abs/2210.03629](https://arxiv.org/abs/2210.03629)
- Lei Wang et al., *Plan-and-Solve Prompting* (ACL 2023): [arxiv.org/abs/2305.04091](https://arxiv.org/abs/2305.04091)
- Noah Shinn et al., *Reflexion: Language Agents with Verbal Reinforcement Learning* (NeurIPS 2023): [arxiv.org/abs/2303.11366](https://arxiv.org/abs/2303.11366)
- Companion Landmark Guides: [[Knowledge/AI Agent Engineer/content/landmarks/en/01-react-reasoning-and-acting-loop|ReAct]] · [[Knowledge/AI Agent Engineer/content/landmarks/en/04-reflexion-learning-from-verbal-feedback|Reflexion]]

---
Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/01-architecture-and-16-chapter-map|01 Architecture & 16-Chapter Map]] · Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/03-gssc-context-pipeline-and-memory-architecture|03 GSSC Context Pipeline & Memory Architecture]]
