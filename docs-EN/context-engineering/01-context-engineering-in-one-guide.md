---
title: "Context Engineering: One Guide Is Enough"
tags:
  - context-engineering
  - ai-agent
  - gssc-pipeline
  - agentic-system
aliases:
  - Context Engineering Overview
  - Context Engineering in One Guide
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 上下文工程/01-Context Engineering，一篇就够了.md
translation_source_hash: 4525fc28e323300799e2162023e026b85f40758025f8070774e4c3b0bd3a997d
translation_route: zh-CN/上下文工程/01-Context-Engineering，一篇就够了
translation_default_route: zh-CN/上下文工程/01-Context-Engineering，一篇就够了
---

# Context Engineering: One Guide Is Enough

> [!abstract] Core Mental Model
> - **The LLM is the CPU, the context window is finite RAM, and context engineering is the OS memory manager**: What a model can decide on step N depends entirely on the signal density loaded into working RAM before the call—not on what sits hidden in your databases.
> - **GSSC per turn; Write / Select / Compress / Isolate across turns**: Before every single LLM call, run the **GSSC pipeline (Gather → Select → Structure → Compress)**; across long-running multi-step workflows, curb context entropy via **Write (offloading), Select (pre-load or JIT), Compress (masking/summarizing), and Isolate (clean-slate subagents)**.
> - **Too little context causes blind guessing; too much causes Context Rot**: Stuffing a million-token window does not make an agent smarter—it simultaneously triggers poisoning, distraction, confusion, and clash while multiplying TTFT latency and token spend.

## 1. Why a Clever Prompt Cannot Carry a Production Agent

Engineers moving from single-turn chat to multi-step agents routinely blame poor outcomes on "weak prompts" or "not using a strong enough model." Yet production postmortems consistently reveal a sharper reality: **with late-2026 frontier and reasoning models, most production agent failures are context-supply failures, not model-intelligence failures.**

Two opposite failure modes make the intuition visceral:

- **Failure Mode A — Context Starvation**: Suppose an executive email assistant receives a short note: *"Got time to sync tomorrow?"* If the model only sees that sentence, even the strongest reasoning model can do no better than ask *"What time works?"* Now dynamically assemble four pieces of working context before the call: calendar availability (tomorrow booked solid, Thursday afternoon free), contact profile (key partner, high priority), historical email tone (crisp and informal), and a tool schema (`propose_meeting_slot`). Suddenly a mid-tier model proposes Thursday at 2:00 PM and drafts a tentative invite. The leap came from **context supply**, not raw IQ.
- **Failure Mode B — Context Obesity and Rot**: Now picture a coding agent debugging a race condition across 15 files. The harness naively does `messages.append()` on every step—retaining every 400-line `pytest` trace, every broad `grep` dump, three dead-end hypotheses, and abandoned patches. By turn 18, the window bloats to 95K tokens. Already-fixed stack traces keep hijacking attention; the model repeatedly edits an interface it reverted three turns ago; per-step latency increases 5x; and on turn 22 a bulky tool dump overflows the window and crashes the run.

Both outages point to the same engineering truth: **context is not a free trash bin; it is scarce, perishable, billed, and security-sensitive working memory.** Context engineering is the systems discipline of managing that memory.

## 2. Architecture & Mechanism: Three Modalities, GSSC, and Four Primitives

### 2.1 Context Is Far Larger Than Chat History

The complete payload delivered to an LLM call—the **Context Pack**—merges three distinct modalities:

| Context Modality | Question Answered | Typical Components | Change Cadence |
| --- | --- | --- | --- |
| Guiding Context | What is the goal, boundary, and output shape? | System prompt, safety policy, output JSON Schema, a handful of high-leverage examples | Very low (anchor in KV-cache prefix) |
| Informational Context | What facts and state ground this decision? | Structured task state, retrieved RAG chunks, file previews, gated long-term memory | Medium–high (varies per turn) |
| Actionable Context | What can I do, and what happened when I acted? | Tool / MCP schemas, prior tool calls, tool outputs, execution traces | High (top cause of window bloat) |

```mermaid
flowchart LR
    G["Guiding Context: Policy / Schema / Examples"] --> P1["Gather Multi-Source Candidates"]
    I["Informational Context: State / RAG / Memory"] --> P1
    A["Actionable Context: Tool Schemas / Execution Traces"] --> P1
    P1 --> P2["Select via ACL, Trust, Freshness & Budget Gates"]
    P2 --> P3["Structure Stable Prefix + Trust Partitions"]
    P3 --> P4["Compress via Offloading, Masking & Summarization"]
    P4 --> M["LLM Next-Step Inference"]
    M --> O["Answer / Structured Decision / Tool Action"]
```

### 2.2 Unifying Two Dominant Frameworks: GSSC Pipeline × Write/Select/Compress/Isolate

Two widely adopted context-engineering mental models emerged across 2025–2026. Rather than competing, they describe **two orthogonal axes of the same runtime**:

1. **Per-Turn Assembly Axis — The GSSC Pipeline** (featured in the open-source [`hello-agents`](https://github.com/datawhalechina/hello-agents) curriculum): Looking at the exact moment before firing the next LLM API call, construct the context pack in four deterministic stages:
   - **Gather**: Collect candidates (or lightweight handles/pointers) from policies, structured state, hybrid retrieval, tool outputs, and long-term memory.
   - **Select**: Apply security and freshness gates first (ACL permissions, trust tiers, effective dates), then deduplicate safely, rerank for relevance and conflict coverage, and enforce token budgets.
   - **Structure**: Arrange zones from most stable to most volatile to maximize KV-cache prefix hit rates, and clearly delimit untrusted data from instructions.
   - **Compress**: Offload bulky tool dumps, mask stale observations, extract structured fields, or invoke bounded summarization / provider compaction when nearing working limits.
2. **Multi-Turn Lifecycle Axis — Write / Select / Compress / Isolate** (Anthropic & LangChain): Looking across a 30-step or multi-hour trajectory, manage how state flows in and out of RAM:
   - **Write (Offloading & Persistence)**: Persist milestone plans, authoritative task state, and massive tool outputs (10MB logs, wide SQL tables) outside the window in scratchpads, artifact files, or memory stores—leaving only compact handles inside the prompt.
   - **Select (Pre-Load vs. JIT)**: Combine deterministic/RAG pre-loading for stable core rules with **Just-in-Time (JIT)** pointer-based retrieval (file paths, directory maps, URIs) so the model reads details only when needed.
   - **Compress**: Deduplicate, mask stale tool outputs, or compact milestones inside a single thread without losing hard invariants.
   - **Isolate**: Spin up a **clean-slate subagent** to absorb noisy, read-heavy exploration (inspecting 30 files or 20 web pages) and return only a compact structured report (conclusions + citation IDs + open gaps) to the orchestrator.

### 2.3 Four Context Pathologies

Unbounded context accumulation degrades along four coupled failure modes cataloged by Drew Breunig:

```mermaid
flowchart TB
    W["Unmanaged Long-Running Context"] --> P["Context Poisoning: Hallucination or Injection Enters History"]
    W --> D["Context Distraction: Stale Traces Drown Current Objective"]
    W --> F["Context Confusion: Redundant Tools & Docs Induce Wrong Choices"]
    W --> X["Context Clash: Conflicting Versions or Early Errors Contradict"]
    P -. "Bad Facts Re-Cited Downstream" .-> X
    D -. "Signal-to-Noise Collapses" .-> F
```

- **Context Poisoning**: A subtle hallucination on turn 3 (an invented API field name) or an indirect prompt injection from a webpage gets committed into history or memory; for the next 20 turns the model treats it as established ground truth.
- **Context Distraction**: Pages of resolved errors, chatter, and irrelevant source code dilute attention until the model mimics stale trajectory patterns instead of obeying system instructions.
- **Context Confusion**: Dumping 80 overlapping MCP tool schemas or 30 near-duplicate chunks into the window causes the model to pick the wrong tool or miss a critical exception clause.
- **Context Clash**: A 2025 refund rule sits beside a 2026 rule, or the user changed budget from `3,000 USD` on turn 2 to `5,000 USD` on turn 9; without explicit versioning, the model oscillates unpredictably.

### 2.4 External Offloading and Subagent Isolation Architecture

The most reliable late-2026 defense against these pathologies pairs **External Offloading** with **Subagent Context Isolation**:

```mermaid
flowchart TB
    L["Lead Agent: Global Goal / Authoritative State Machine / Stable Policy"]
    FS["External Workspace: Scratchpad / Artifact Store / Long-Term Memory"]
    subgraph Sub1["Isolated Window A: Code Explorer Subagent"]
        A1["Reads 20 Source Files & Grep Logs"] --> A2["Returns 300-Token Finding + File Line Citations"]
    end
    subgraph Sub2["Isolated Window B: Policy Verifier Subagent"]
        B1["Fetches Pages & Cross-Checks Dates"] --> B2["Returns Structured Brief + Source URIs + Conflict Flags"]
    end
    L -- "Minimal SubagentTaskBrief" --> A1
    L -- "Minimal SubagentTaskBrief" --> B1
    A2 -- "Bounded High-Density Report" --> L
    B2 -- "Bounded High-Density Report" --> L
    L <--> FS
```

## 3. Concrete Code: From Naive Concatenation to GSSC + Tool Offloading

The Python 3.12+ comparison below shows how replacing blind message appending with a **GSSC Context Assembler + Artifact Offloader** immediately prevents bulky tool logs from blowing out working memory while keeping raw evidence 100% recoverable on demand.

### Before: Naive Append-All (Guaranteed Window Bloat)

```python
# Anti-pattern: dump every tool trace and retrieved doc directly into messages
def naive_append_step(
    messages: list[dict[str, str]],
    tool_output: str,
    retrieved_docs: list[str],
) -> list[dict[str, str]]:
    # Risk 1: no ACL, freshness, or budget gate; noisy docs induce Context Rot
    # Risk 2: a 40KB build log burns >10K tokens and haunts every future turn
    combined = "\n\n".join(retrieved_docs) + "\n\nTool output:\n" + tool_output
    messages.append({"role": "user", "content": combined})
    return messages
```

### After: Deterministic GSSC Assembler with External Tool-Output Offloading

```python
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
import hashlib
import json


@dataclass(frozen=True)
class CandidateChunk:
    chunk_id: str
    section: str  # "policy" | "state" | "evidence" | "tool_result"
    content: str
    estimated_tokens: int
    priority: int
    required_permission: str
    effective_from: date
    expires_on: date | None = None


class ArtifactStore:
    """Offload bulky tool outputs outside the prompt, exposing a handle + preview."""

    def __init__(self, max_inline_chars: int = 800) -> None:
        self._max_inline_chars = max_inline_chars
        self._objects: dict[str, str] = {}

    def offload_if_large(self, tool_name: str, raw_output: str) -> str:
        if len(raw_output) <= self._max_inline_chars:
            return raw_output
        digest = hashlib.sha256(raw_output.encode("utf-8")).hexdigest()[:12]
        uri = f"artifact://{tool_name}/{digest}"
        self._objects[uri] = raw_output
        lines = raw_output.splitlines()
        head = "\n".join(lines[:5])
        tail = "\n".join(lines[-5:]) if len(lines) > 5 else ""
        return (
            f"[OFFLOADED uri={uri} chars={len(raw_output)} lines={len(lines)}]\n"
            f"Head preview:\n{head}\n...\nTail preview:\n{tail}\n"
            f"Hint: call read_artifact(uri='{uri}', start_line=..., end_line=...) if needed."
        )

    def read_slice(self, uri: str, start_line: int, end_line: int) -> str:
        text = self._objects[uri]
        lines = text.splitlines()
        return "\n".join(lines[max(0, start_line - 1) : end_line])


def assemble_gssc_context(
    *,
    system_policy: str,
    task_state: dict[str, object],
    candidates: list[CandidateChunk],
    granted_permissions: set[str],
    as_of: date,
    evidence_token_budget: int,
) -> dict[str, object]:
    """Minimal GSSC assembly: Gather (inputs) -> Select -> Structure -> Compress."""
    # 1. Select: enforce ACL and freshness gates before priority ranking
    eligible = [
        c
        for c in candidates
        if c.required_permission in granted_permissions
        and c.effective_from <= as_of
        and (c.expires_on is None or as_of < c.expires_on)
    ]
    eligible.sort(key=lambda c: (-c.priority, c.chunk_id))

    selected: list[CandidateChunk] = []
    excluded_ids: list[str] = []
    used = 0
    for chunk in eligible:
        if used + chunk.estimated_tokens <= evidence_token_budget:
            selected.append(chunk)
            used += chunk.estimated_tokens
        else:
            excluded_ids.append(chunk.chunk_id)

    # 2. Structure: keep stable policy in prefix and dynamic state/evidence in suffix
    return {
        "cacheable_prefix": system_policy,
        "dynamic_suffix": {
            "task_state": json.dumps(task_state, ensure_ascii=False, sort_keys=True),
            "evidence": [
                {"id": c.chunk_id, "section": c.section, "content": c.content}
                for c in selected
            ],
            "budget_used_est": used,
            "budget_excluded": excluded_ids,
        },
    }
```

> [!tip] Why Offloading Frequently Beats LLM Summarization
> Sending a 600-line stack trace to a small LLM to summarize adds latency and spend—and often drops the exact failing line number. Writing the raw output losslessly to `ArtifactStore` and putting a 10-line head/tail preview plus `uri` into the prompt cuts 90% of tokens immediately while giving the agent a zero-loss JIT escape hatch via `read_artifact`.

## 4. Engineering Tradeoffs & Common Pitfalls

| Engineering Layer | Core Responsibility | Typical Failure Signature | Deep-Dive Course |
| --- | --- | --- | --- |
| Prompt Engineering | Task goals, evaluation rubrics, output schemas, safety constraints | Vague objectives, format drift, rigid CoT hurting reasoning models | [[prompt-engineering/00-index\|Prompt Engineering]] |
| RAG | Offline chunking, hybrid retrieval, relevance reranking | Missed passages, broken tables, incomplete multi-hop recall | [[knowledge-base-and-retrieval/00-index\|Knowledge Bases & Retrieval]], [[rag/00-index\|RAG]] |
| Context Engineering | Per-turn GSSC assembly, KV-cache prefix stability, budgets, offloading & subagent isolation | Window overflow, cache-hit collapse, tool logs crowding evidence, version clashes | This course (Lessons 02–08) |
| Agent Memory Systems | Cross-session episodic, semantic, and procedural memory consolidation & decay | One-off remarks poisoning permanent user profiles, stale memories steering new sessions | [[agent-memory/00-index\|Agent Memory Systems]] |

**Three Common Traps to Avoid**:

1. **"Models have 1M–2M windows now—do we still need context engineering?"** More than ever. Bigger windows solve *capacity*, not *prefill latency, per-turn billing, or attention dilution under high-similarity distractors*.
2. **"Doesn't MCP solve context management automatically?"** No. [[mcp/00-index|MCP]] standardizes how tools and resources connect (making *Gather* cleaner), but dumping 100 verbose MCP schemas into your system prefix triggers immediate Context Confusion and massive fixed token overhead.
3. **"Should we always split work across multiple subagents?"** No. As Cognition emphasized in *Don't Build Multi-Agents*, splitting tightly coupled write tasks across isolated agents creates inconsistent decisions. **Isolate read-heavy, loosely coupled, independently verifiable exploration**—not tightly synchronized state mutations.

## 5. Self-Check

1. After attaching 60 new tools to a support agent, accuracy drops from 94% to 78%, logs show frequent calls to similarly named wrong tools, and input tokens jump by 18,000 per request. Which context pathology is this, and which stage of GSSC should you fix first?

<details>
<summary>Show Reference Answer & Explanation</summary>

This is primarily **Context Confusion** combined with high fixed schema overhead: 60 overlapping tool schemas permanently occupy actionable context and dilute tool selection.

Fix it in **Gather / Select** by introducing on-demand tool discovery (tiered routing or a compact `search_tools` meta-tool) so only a minimal core set is always loaded—while being careful **not to mutate the cached system tool prefix mid-session** (covered in Lesson 04 on KV-cache stability).

</details>

2. Compare summarizing a 500-line test failure log with a small LLM into 100 words versus offloading the raw log to `ArtifactStore` and inserting only a URI pointer plus head/tail error lines. How do they trade off fidelity, latency, and recoverability?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **LLM summarization**: Readable and requires no extra tool round-trip, but adds extra LLM latency/cost and is **lossy**—if the summarizer drops a specific file/line number or exception payload, the downstream agent cannot recover it.
- **External offloading**: Zero extra LLM calls, 100% lossless archival, and full provenance; the tradeoff is an extra `read_artifact` tool turn if the preview does not contain the root cause.

Production systems typically **offload first with deterministic head/tail or error-line extraction**, reserving lossy LLM summaries for high-level milestone compaction.

</details>

3. Both **Compress** and **Isolate** protect the lead agent's context window from overflow. What is the structural difference between them, and when is isolation the wrong choice?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Compress** increases signal density *within a single trajectory* (via masking, trimming, or structured summarization).
- **Isolate** places a hard boundary *between trajectories*, letting a clean-slate subagent absorb noisy intermediate reads/retries and return only a compact structured report + evidence IDs.

**Avoid isolation** when parallel substeps share fine-grained implicit state or edit the same tightly coupled code/records concurrently—premature isolation causes conflicting local decisions and wasted reconciliation turns.

</details>

4. Explain why the GSSC pipeline (Gather → Select → Structure → Compress) and Anthropic's Write / Select / Compress / Isolate model complement each other in a 20-turn coding agent run.

<details>
<summary>Show Reference Answer & Explanation</summary>

They operate on complementary timescales:
- Across the **macro 20-turn lifecycle**, the harness continuously **Writes** plans and large logs to external files/state, spawns **Isolated** subagents for noisy code searches, and triggers **Compress** at high watermarks.
- Before **every individual LLM call** inside those 20 turns, the runtime executes **GSSC**: **Gather** candidate state/files/tool traces/memories, **Select** via security/freshness/budget gates, **Structure** into a cache-stable prefix and delimited suffix, and **Compress** any remaining oversized entries.

</details>

## 6. Verified References

- [Anthropic Engineering: Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) (checked 2026-12-04)
- [Datawhale `hello-agents`: Context Engineering and the GSSC Pipeline](https://github.com/datawhalechina/hello-agents) (checked 2026-12-04)
- [Drew Breunig: How Contexts Fail and How to Fix Them](https://www.dbreunig.com/2025/06/22/how-contexts-fail-and-how-to-fix-them.html) (checked 2026-12-04)
- [Cognition: Don't Build Multi-Agents](https://cognition.ai/blog/dont-build-multi-agents#principles-of-context-engineering) (checked 2026-12-04)
- [Lance Martin: Context Engineering for Agents](https://rlancemartin.github.io/2025/06/23/context_engineering/) (checked 2026-12-04)
- [12-Factor Agents: Factor 3 — Own Your Context Window](https://github.com/humanlayer/12-factor-agents/blob/main/content/factor-03-own-your-context-window.md) (checked 2026-12-04)
- [Duo Huang: Context Engineering Overview](https://huangduo.me/2025/08/15/context-engineering/) (background reference, checked 2026-12-04)

## Next Step

Continue to [[context-engineering/02-tokens-context-windows-and-budgets|Tokens, Context Windows, and Budgets]] to turn these architectural principles into exact capacity math, hidden-tax accounting, and fail-closed budget guards.
