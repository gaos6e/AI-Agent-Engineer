---
title: "Collaboration Topologies and Context Isolation: Supervisor, Handoff, Subagent Isolation, Swarm, and Debate"
tags:
  - multi-agent
  - topologies
  - supervisor
  - handoff
  - subagent-isolation
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 多Agent协作与互操作协议/02-主流协作拓扑与上下文隔离.md
translation_source_hash: 505849c87a08165449c020839fdde4ca1f06bdb541fddb78324d8214b126332a
translation_route: zh-CN/多Agent协作与互操作协议/02-主流协作拓扑与上下文隔离
translation_default_route: zh-CN/多Agent协作与互操作协议/02-主流协作拓扑与上下文隔离
---

# Collaboration Topologies and Context Isolation: Supervisor, Handoff, Subagent Isolation, Swarm, and Debate

> [!abstract] Core Mental Model
> - **A multi-agent topology decides two things: who holds control flow, and how context travels across boundaries**.
> - **Two patterns dominate 2026 production systems: Subagent Context Isolation (Agent-as-a-Tool) and Explicit Handoffs**: the former keeps a lead agent in control while absorbing exploration noise in throwaway contexts; the latter hands active conversation ownership directly to a specialist with zero relay latency.
> - **Free-form chat swarms and ungrounded debates look exciting in demos but fail fast in production**: without strict terminators and distinct information sources, they burn tokens on polite hand-waving and echo-chamber reinforcement.

## Why the Wrong Topology Ruins Even Frontier Models

Take the exact same three specialist prompts (Billing, Technical Support, Retention):
- Wire them behind a **Supervisor relay**: every user turn travels User -> Supervisor -> Billing -> Supervisor -> User—**doubling latency and flattening subtle user intent through double paraphrasing**.
- Switch to **Handoff**: Triage identifies a billing issue and transfers active session control straight to Billing, which handles the next five turns directly with zero relay tax.
- Now switch domains to **codebase refactoring or deep research**: you never want to hand session control to a read-only search helper. Instead, the lead agent keeps the wheel and invokes a throwaway **Subagent-as-a-Tool** to grep 50 files and return a tight 300-token structured brief.

Topology selection is not aesthetics—it is matching **control ownership** and **context visibility** to the workload.

## Five Core Multi-Agent Topologies

```mermaid
flowchart TD
    subgraph T1["1. Supervisor (Centralized Hub)"]
        S["Supervisor"] --> W1["Specialist A"]
        S --> W2["Specialist B"]
        W1 --> S
        W2 --> S
    end

    subgraph T2["2. Handoff / Swarm (Control Transfer)"]
        H1["Triage Agent"] -- "transfer_to_billing()" --> H2["Billing Agent"]
        H2 -- "transfer_to_tech()" --> H3["Tech Agent"]
        H3 -- "Direct user turn" --> U["User"]
    end

    subgraph T3["3. Subagent Isolation (Agent-as-a-Tool)"]
        LEAD["Lead Agent (Clean Window)"] -- "Typed Task Brief" --> SUB["Ephemeral Subagent (Fresh Context)"]
        SUB -- "Compact Evidence JSON (Noise Discarded)" --> LEAD
    end
```

```mermaid
flowchart LR
    subgraph T4["4. Debate / Critique (Adversarial Review)"]
        D1["Proponent / Option A"] --> JUDGE["Judge / External Verifier"]
        D2["Red-Team / Counter-View"] --> JUDGE
    end

    subgraph T5["5. Blackboard (Shared Authoritative State)"]
        BB["Typed Task Board & Artifact Store"]
        B1["Agent A (Claims Subtask)"] <--> BB
        B2["Agent B (Claims Subtask)"] <--> BB
        B3["Verifier (Validates Writes)"] <--> BB
    end
```

### 1. Supervisor (Centralized Orchestration)

A central hub dispatches every subtask and synthesizes results.
- **Strength**: single point for policy enforcement, budget auditing, and state convergence.
- **Pitfall**: **hub context bloat and relay latency**. Never dump raw worker tool logs into the Supervisor's prompt; pass only structured summaries and artifact references.

### 2. Handoff (Explicit Control Transfer) and Swarm

Popularized by the OpenAI Agents SDK, the active agent calls a typed transfer tool (`transfer_to_billing_agent(summary=...)`) that swaps the active system instructions and toolset to the specialist, who speaks directly to the user going forward.
- **Strength**: lowest latency for multi-turn conversational triage and guided customer workflows.
- **Mandatory guardrails**:
  1. **Ping-pong loop prevention**: cap `max_handoffs_per_turn` (e.g., 3) and reject revisiting an agent already in the current turn chain.
  2. **Handoff Input Filter**: strip internal tool call noise from the previous specialist before passing context downstream.

### 3. Subagent Isolation (Agent-as-a-Tool) — The 2026 Production Workhorse

Used heavily in Claude Code, Codex, and deep-research pipelines: **a subagent runs as a scoped async tool call inside a brand-new context window**. It can read 40 files or run 10 search iterations, and when it finishes, **all 50,000 tokens of intermediate scratchpad noise vanish**, returning only a 500-token structured finding to the lead agent.

- Preserves high KV-cache hit rates and clean attention in the lead agent;
- Enforces narrower least-privilege tool allowlists (e.g., a read-only `ExploreSubagent`);
- Scales horizontally via concurrent fan-out with zero cross-branch context contamination.

### 4. Debate (Adversarial Critique)

Multiple agents argue distinct perspectives before a Judge or external verifier decides.
- **Only pays off when** participants bring genuinely distinct evidence, explicit adversarial roles (e.g., security red-team), or different model families—strictly capped at 1–2 rounds.

### 5. Blackboard (Shared Typed State Workspace)

Agents do not chat free-form with each other; they read and update a **typed authoritative task graph and artifact store** governed by a deterministic coordinator (the exact architecture implemented in Lesson 08's `CollaborationSimulator`).

## Practical Code: Isolated Subagent Wrapper & Anti-Ping-Pong Handoff Router

```python
from dataclasses import dataclass, field
from typing import Any, Callable, Literal


@dataclass(frozen=True)
class SubagentReport:
    """Compact structured contract allowed back into the lead agent's context."""

    task_id: str
    status: Literal["completed", "budget_exhausted", "blocked"]
    summary: str
    evidence_refs: tuple[str, ...]
    discarded_scratch_tokens: int  # Logged for telemetry only, never injected into prompt


def run_isolated_subagent(
    *,
    task_id: str,
    task_brief: str,
    allowed_tools: frozenset[str],
    worker_fn: Callable[[str, frozenset[str]], tuple[str, list[str], int]],
) -> SubagentReport:
    """Agent-as-a-Tool: starts in a clean window and discards raw exploration noise."""
    summary, refs, scratch_tokens = worker_fn(task_brief, allowed_tools)
    return SubagentReport(
        task_id=task_id,
        status="completed",
        summary=summary[:1200],  # Hard truncation protects the lead context window
        evidence_refs=tuple(refs[:20]),
        discarded_scratch_tokens=scratch_tokens,
    )


class HandoffLoopError(RuntimeError):
    """Raised when a ping-pong cycle or per-turn handoff cap is breached."""


@dataclass
class HandoffRouter:
    """Runtime handoff guard with cycle blocking and input filtering."""

    max_handoffs_per_turn: int = 3
    active_agent: str = "triage"
    turn_chain: list[str] = field(default_factory=lambda: ["triage"])

    def transfer(
        self,
        *,
        target_agent: str,
        raw_messages: list[dict[str, Any]],
        handoff_summary: str,
    ) -> list[dict[str, Any]]:
        if target_agent == self.active_agent:
            raise HandoffLoopError(f"self-handoff to {target_agent!r} is forbidden")
        if target_agent in self.turn_chain:
            raise HandoffLoopError(
                f"ping-pong handoff loop detected: {' -> '.join(self.turn_chain + [target_agent])}"
            )
        if len(self.turn_chain) > self.max_handoffs_per_turn:
            raise HandoffLoopError(f"exceeded max_handoffs_per_turn={self.max_handoffs_per_turn}")

        self.active_agent = target_agent
        self.turn_chain.append(target_agent)

        # Handoff Input Filter: strip raw upstream tool outputs; keep user turns + summary
        filtered = [m for m in raw_messages if m.get("role") in {"user", "assistant"}]
        filtered.append(
            {
                "role": "system",
                "content": f"[Handoff Context from {self.turn_chain[-2]}]: {handoff_summary}",
            }
        )
        return filtered
```

### Cross-Platform Ping-Pong Detection Sanity Check

```bash
# macOS / Linux (Bash)
python3 -B -c "
chain = ['triage', 'billing']
target = 'triage'
assert target in chain, 'should detect ping-pong cycle'
print('Blocked ping-pong cycle:', ' -> '.join(chain + [target]))
"
```

```powershell
# Windows (PowerShell)
python -B -c "
chain = ['triage', 'billing']
target = 'triage'
assert target in chain, 'should detect ping-pong cycle'
print('Blocked ping-pong cycle:', ' -> '.join(chain + [target]))
"
```

## Comparing the Five Topologies

| Topology | Control Ownership | Context Isolation | Latency Profile | Best Fit | Signature Failure Mode |
| --- | --- | --- | --- | --- | --- |
| **Supervisor** | Retained centrally | Medium (needs summaries) | Higher (hub relay) | Centralized approvals and multi-source synthesis | Hub window overflow; lossy paraphrasing |
| **Handoff** | Transferred to active specialist | Medium-High (with Input Filter) | Very low (direct replies) | Multi-domain support, triage, guided onboarding | Ping-pong loops; leaking upstream tool clutter |
| **Subagent Isolation** | Always retained by lead | **Highest (ephemeral window)** | Low when fanned out in parallel | Repo exploration, breadth research, untrusted-data isolation | Over-aggressive summarization dropping exact line numbers/IDs |
| **Debate** | Judge / External Verifier | High (adversarial roles) | Very high (multi-round) | High-stakes security/architecture design review | Same-family sycophancy; ungrounded cycling |
| **Blackboard** | Shared state machine + scheduler | High (contract reads/writes) | Medium | Recoverable multi-role task pipelines | Missing version checks or conflict escalation causing silent overwrites |

## Self-Check

1. In a coding agent that searches a repository, edits files, and runs tests, why should "repository-wide search to locate relevant symbols" be modeled as **Subagent Isolation (Agent-as-a-Tool)** rather than a **Handoff**?

<details>
<summary>Show Reference Answer & Explanation</summary>

Searching is a **high-noise, read-only helper step**, not a transfer of primary session ownership.

- With **Subagent Isolation**, the explorer can open 30 candidate files in an ephemeral window, discard 30,000 tokens of dead ends, and return a crisp 200-token pointer (`auth/jwt.py:42-88`) to the lead agent—keeping the lead's context focused for surgical edits and test runs.
- A **Handoff** would require transferring control back and forth while the read-only search agent cannot execute edits or run verification anyway.

</details>

2. Why should a production Handoff router almost always apply an **Input Filter** rather than forwarding the raw `messages` array verbatim from Agent A to Agent B?

<details>
<summary>Show Reference Answer & Explanation</summary>

Two critical reasons:

1. **Tool-schema mismatch and hallucination**: Agent A's past `tool_call` history references tools outside Agent B's allowlist, which can break strict provider APIs or tempt Agent B into hallucinating calls to tools it does not possess.
2. **Cost and security containment**: stripping raw upstream tool payloads prevents untrusted content or verbose debug dumps from inflating Agent B's token bill or propagating indirect prompt injections across privilege boundaries.

</details>

3. Your security review Debate loop keeps letting an obvious SQL injection slip through because the red-team and blue-team agents politely agree after two turns. What two changes fix this?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Ground the red-team with deterministic tools or heterogeneous models**: attach static analyzer findings (e.g., Semgrep/Bandit) as mandatory evidence, or run a distinct model family required to enumerate concrete exploit hypotheses with line numbers.
2. **Replace free-form multi-turn negotiation with independent blind review + rule-based adjudication**: keep red-team and blue-team outputs isolated so persuasive prose cannot talk the reviewer out of a real finding, then pass both structured reports to an objective Judge or human security gate.

</details>

## References

- OpenAI Agents SDK Documentation, *Handoffs & Agents as Tools*: https://openai.github.io/openai-agents-python/handoffs/
- Anthropic Engineering, *How We Built Our Multi-Agent Research System* (2025): https://www.anthropic.com/engineering/multi-agent-research-system
- Next Lesson: [[multi-agent-and-protocols/03-delegation-contracts-shared-state-and-conflict-resolution|03-Task Delegation Contracts, Shared State, and Conflict Resolution]]
