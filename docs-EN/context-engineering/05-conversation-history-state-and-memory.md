---
title: "Conversation History, State, and Memory"
tags:
  - context-engineering
  - conversation-state
  - memory
  - subagent-isolation
aliases:
  - Agent State and Memory
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 上下文工程/05-对话历史、状态与记忆.md
translation_source_hash: 2a8de2c7b2ba0d8763261d9e88dd216a09827b49680f213f838fc9ae1e715a94
translation_route: zh-CN/上下文工程/05-对话历史、状态与记忆
translation_default_route: zh-CN/上下文工程/05-对话历史、状态与记忆
---

# Conversation History, State, and Memory

> [!abstract] Core Mental Model
> - **Chat transcripts are audit logs, not databases**: Treating 30 turns of back-and-forth chatter, changed minds, and dead-end retries as your sole source of truth invites Context Clash and duplicate side effects; drive multi-step execution from a versioned **structured task state machine**.
> - **Separate working context, task state, and long-term memory cleanly**: Working context (single-turn RAM) and task state (single-task truth) belong here; cross-session episodic, semantic, and procedural memory consolidation belongs in [[agent-memory/00-index|Agent Memory Systems]]—and every recalled memory must pass permission and freshness gates again before entering the window.
> - **Subagent isolation runs on minimal handoff contracts**: Never dump the lead agent's full history into a subagent; send a tight `SubagentTaskBrief` and accept back a structured `SubagentReport` carrying conclusions, citation IDs, and artifact pointers.

## 1. Problem & Intuition: Why Infinite Chat Replay Breaks Real Multi-Turn Tasks

Follow a travel-booking agent over 16 turns:
- Turn 2: User says *"Budget is 3,000, refundable preferred."*
- Turn 6: Agent calls a hotel search tool and dumps five bulky JSON room catalogs into the transcript.
- Turn 9: User changes their mind: *"Raise budget to 4,200, but absolutely no airport hotels."*
- Turn 13: To save tokens, the app summarizes turns 1–10 into one breezy sentence: *"User wants a good-value hotel."*
- Turn 15: A concurrent tool callback silently overwrites the check-in date field.

On turn 16, the agent sees both the old `3,000` budget and the vague summary—books a non-refundable airport hotel, and accidentally re-books a flight that was already confirmed on turn 4!

The model didn't "forget"; the system **blended four fundamentally different data objects with incompatible lifetimes and authority levels into one flat message list.**

## 2. Architecture & Mechanism: Four State Objects, Memory Boundaries, and Subagent Handoffs

### 2.1 Four Distinct Objects You Must Keep Separate

| Object Type | Role | Authority | Lifetime | Proper Use |
| --- | --- | --- | --- | --- |
| Raw Transcript | Immutable audit event log | Historical record only (contains stale plans) | Session (persisted for audit) | Postmortems, replay evals, last 2–4 turns of conversational continuity |
| Structured Task State | **Single source of truth for the active task** | Highest (schema-validated & version-locked) | Task | Goal, hard constraints, confirmed vs. pending slots, completed idempotent actions |
| Derived Summary | Space-saving narrative compression | Derived view (lossy, prone to drift) | Window | Background continuity; **must never overwrite confirmed Task State** |
| Long-Term Memory | Cross-session preferences, facts, and procedures | Requires re-gating on recall | Cross-session (with decay/expiry) | Personalization and durable project knowledge (see [[agent-memory/00-index\|Agent Memory Systems]]) |

```mermaid
flowchart TB
    U["Multi-Turn User & Tool Events"] --> R["Raw Transcript (Audit & Recent Window Only)"]
    U --> S["Structured TaskState Machine (state_version Optimistic Lock)"]
    S --> C["Per-Turn Working Context Pack"]
    M["Long-Term Memory: Episodic / Semantic / Procedural"] -- "Recall + Re-Gate ACL & Freshness" --> C
    S -. "Promote Verified Stable Facts Only" .-> M
    C --> P["Lead Agent"]
    P -- "SubagentTaskBrief (Minimal Objective & Scope)" --> Sub["Isolated Subagent Window"]
    Sub -- "SubagentReport (Findings + Citation IDs + Artifact URIs)" --> S
```

### 2.2 Clean Interface to Agent Memory Systems

A frequent anti-pattern is treating "long-term memory" as dumping every chat turn into a vector database and blindly stuffing top-K matches into future sessions. That creates chronic **Context Poisoning**: one casual remark (*"Book a budget room just for this trip"*) gets stored as a permanent profile trait and silently downgrades executive travel for six months.

Production memory governance (covered in depth in [[agent-memory/00-index|Agent Memory Systems]]) requires four rules:
1. **Explicit write policy**: Distinguish ephemeral task constraints from durable preferences, and define who confirms writes.
2. **Provenance and expiration**: Stamp every memory with source session, timestamp, confidence, and conflict-resolution rules.
3. **Re-gate on recall**: When a memory is retrieved into a new session, **it enters through the same Select gates as any external evidence**—"remembered last month" does not mean "still valid and permitted today."
4. **User inspection, correction, and deletion**: Honor privacy deletion rights (see [[privacy-and-governance/00-index|Privacy Engineering & AI Governance]]).

### 2.3 Subagent Context Isolation and Handoff Contracts

When an orchestrator delegates a noisy read-heavy subtask (such as hunting down a race condition across 500 source files or comparing 15 vendor docs), forwarding 30K tokens of parent transcript into the subagent—and pasting 40K tokens of subagent trial-and-error back into the parent—pollutes both windows.

Enforce a **two-way slim handoff contract**:
- **Downward (`SubagentTaskBrief`)**: Pass only the sub-objective, active hard constraints, allowed resource URIs, output schema, and step cap—never unrelated parent chatter.
- **Upward (`SubagentReport`)**: The subagent absorbs all search noise inside its own disposable window and returns only structured findings, verified citation IDs, unresolved gaps, and `artifact://` pointers for large artifacts.

### 2.4 Provider Server-Side Conversation Semantics

Major APIs offer both client-side message replay and server-managed state/chaining. Never assume storage, instruction inheritance, and billing move together.

Using OpenAI's Responses API as a concrete reference (checked 2026-12-04):
- Chaining turns with `previous_response_id` **does not automatically inherit the prior top-level `instructions` parameter**—you must pass instructions explicitly on each turn;
- Prior context referenced via a response chain **is still billed as input tokens** (at standard or cached rates), not processed for free;
- Persistent `conversations` objects versus explicit client-managed `input` arrays carry different retention, zero-data-retention (ZDR), and replay-debugging guarantees.

Engineering rule: **storage, instruction inheritance, and token billing are three independent axes.** Verify live semantics for every provider you integrate (see [[llm-api-integration/00-index|LLM API Integration]]).

## 3. Concrete Code: Optimistic-Locked `TaskState` and Subagent Handoff Contracts

### Before: Using a Flat Message List as a Database

```python
# Anti-pattern: hard constraints buried in free text, zero version control, no action log
history = [
    {"role": "user", "content": "Book travel, budget 3000, refundable only"},
    {"role": "assistant", "content": "Sure, please confirm destination airport"},
    {"role": "user", "content": "Update: budget 4200, no airport hotels, flying to SFO"},
]
# Trimming turn 1 or turn 3 silently drops constraints; concurrent callbacks clobber state
```

### After: Versioned `TaskState` with Compare-And-Swap (CAS) + Isolated Subagent Brief

```python
from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Any


class ConcurrencyConflictError(RuntimeError):
    """Reject silent overwrites when a concurrent turn or tool already advanced state."""


@dataclass(frozen=True)
class TaskState:
    goal: str
    constraints: dict[str, Any]
    confirmed: tuple[str, ...]
    pending: tuple[str, ...]
    completed_actions: tuple[str, ...]
    state_version: int = 1


@dataclass(frozen=True)
class SubagentTaskBrief:
    objective: str
    constraints: dict[str, Any]
    allowed_uris: tuple[str, ...]
    max_steps: int = 6


@dataclass(frozen=True)
class SubagentReport:
    summary: str
    evidence_ids: tuple[str, ...]
    unresolved_gaps: tuple[str, ...]
    artifact_uris: tuple[str, ...] = field(default_factory=tuple)


class StateStore:
    """Protect structured task state with optimistic concurrency control (CAS)."""

    def __init__(self, initial: TaskState) -> None:
        self._state = initial

    @property
    def current(self) -> TaskState:
        return self._state

    def apply_event(
        self,
        *,
        expected_version: int,
        constraint_updates: dict[str, Any] | None = None,
        newly_confirmed: list[str] | None = None,
        completed_action_id: str | None = None,
    ) -> TaskState:
        if self._state.state_version != expected_version:
            raise ConcurrencyConflictError(
                f"Expected state_version={expected_version}, "
                f"but current is {self._state.state_version}. Reload before retry."
            )

        merged_constraints = dict(self._state.constraints)
        if constraint_updates:
            merged_constraints.update(constraint_updates)

        confirmed_list = list(self._state.confirmed)
        pending_list = list(self._state.pending)
        for item in newly_confirmed or []:
            if item not in confirmed_list:
                confirmed_list.append(item)
            if item in pending_list:
                pending_list.remove(item)

        actions = list(self._state.completed_actions)
        if completed_action_id and completed_action_id not in actions:
            actions.append(completed_action_id)

        self._state = replace(
            self._state,
            constraints=merged_constraints,
            confirmed=tuple(confirmed_list),
            pending=tuple(pending_list),
            completed_actions=tuple(actions),
            state_version=self._state.state_version + 1,
        )
        return self._state


def build_subagent_brief(state: TaskState, allowed_uris: list[str]) -> SubagentTaskBrief:
    """Send only minimal task constraints to a subagent—never dump the parent transcript."""
    return SubagentTaskBrief(
        objective=f"Verify options matching goal: {state.goal}",
        constraints=dict(state.constraints),
        allowed_uris=tuple(allowed_uris),
    )
```

With `StateStore` anchored in the harness, even if you drop 10 older turns of small talk on turn 12, injecting the compact 120-token `TaskState` JSON into `<state>` preserves every budget cap, explicit refusal, completed idempotent action, and pending slot—while `expected_version` blocks stale concurrent overwrites.

## 4. Engineering Tradeoffs & Common Pitfalls

| State & History Pattern | Benefit | Cost & Risk | Best Fit |
| --- | --- | --- | --- |
| Pure client replay + sliding window | Simple, vendor-agnostic, fully replayable | Early hard constraints silently vanish once they slide out | Very short (< 6 turns) stateless Q&A only |
| Authoritative `TaskState` + recent window | Compact, immune to mind-change clashes, prevents duplicate actions | Requires domain-specific state schema and transition handlers | Orders, approvals, support, coding, and workflow agents |
| Server-managed sessions (`previous_response_id`, etc.) | Less client plumbing; integrates with native compaction | Stronger vendor coupling; verify instruction inheritance & ZDR compliance | Single-provider apps permitted to persist state server-side |
| Subagent isolated windows | Keeps noisy exploration out of the orchestrator's window | Adds orchestration overhead; sloppy handoffs drop citations | Read-heavy code search, multi-source research, independent code review |

## 5. Self-Check

1. Suppose you distill a 10-turn hotel-booking conversation into a structured `TaskState` JSON and drop all 10 raw turns from the next prompt. When is that safe, and when does it break?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Safe when**: Every hard constraint (budget, dates, cancellation policy), explicit refusal (*"no airport hotels"*), completed action ID, pending slot, and candidate source ID is deterministically captured in `TaskState`.
- **Breaks when**: (1) The user mentioned an unmodeled nuance (*"quiet top floor because my elderly parent is joining"*) that the schema dropped; or (2) the user's latest turn uses anaphora referencing the phrasing of turn 10 (*"Let's go with the second option you just described"*). Production systems therefore pair **authoritative `TaskState` + the last 2–3 raw turns** to preserve both invariants and conversational reference resolution.

</details>

2. Why must `TaskState` enforce an optimistic `state_version` check in concurrent multi-tool or multi-agent runtimes? What happens if you replace it with a plain `dict.update()`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Suppose Tool A (rebook flight) and Tool B (update seating preference) both read `version=4`. Tool A finishes first and writes `completed_actions=["rebook_flight"]` as `version=5`. 100ms later, Tool B overwrites the record from its stale `version=4` snapshot, wiping `completed_actions` back to `[]`. On the next turn, the agent believes the flight was never rebooked and **double-books or double-charges the user**. CAS via `expected_version` rejects Tool B's stale write and forces a reload-and-merge against `version=5`.

</details>

3. A long-term memory entry retrieved for an active checkout task states: *"User prefers Legacy Payment Gateway V1 (written 2025-02)."* The company deprecated Gateway V1 in June 2026. How should your runtime handle this recalled memory?

<details>
<summary>Show Reference Answer & Explanation</summary>

Two coordinated defenses apply:
1. **Re-gate on recall**: In the Select stage, recalled memory undergoes the exact same policy/freshness checks as retrieved documents. Because active policy marks V1 deprecated, deterministic gates filter or override it rather than letting stale preference win.
2. **Memory invalidation feedback**: Emit an expiration/correction event back to [[agent-memory/00-index|Agent Memory Systems]] so the stale preference is retired instead of resurfacing on every future session.

</details>

## 6. Verified References

- [OpenAI API Docs: Conversation state](https://developers.openai.com/api/docs/guides/conversation-state) (checked 2026-12-04)
- [Anthropic Engineering: Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) (checked 2026-12-04)
- [Anthropic Docs: Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows) (checked 2026-12-04)
- Follow-on course: [[agent-memory/00-index|Agent Memory Systems]]

## Next Step

Advance to [[context-engineering/06-trimming-summarization-compression-and-caching|Trimming, Summarization, Compression, and Caching]] to master the final GSSC stage (**Compress**): observation masking, tool offloading, fidelity invariants, native compaction, and provider caching.
