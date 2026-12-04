---
title: "Layered RAG, Generation, and Agent Evaluation"
aliases:
  - Layered RAG and agent evaluation
tags:
  - evaluation
  - rag
  - agent
  - trace-grading
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 评测体系/02-方法与质量/05-RAG生成与Agent分层评测.md
translation_source_hash: b63b2e2560ca77d699146dccd72144eb8912e0f692c4d6d9b98e5db2cb8ca13f
translation_route: zh-CN/评测体系/02-方法与质量/05-RAG生成与Agent分层评测
translation_default_route: zh-CN/评测体系/02-方法与质量/05-RAG生成与Agent分层评测
---

# Layered RAG, Generation, and Agent Evaluation

> [!abstract] Core Mental Model
> - **A wrong final answer is a symptom (fever); layered evaluation is the diagnostic blood panel**: checking only final prose leaves you blind to whether retrieval missed, context truncation dropped the evidence, a tool argument broke, or the model fabricated an action.
> - **Grade multi-turn trajectories on milestones and invariants, never on a single hardcoded tool sequence**: allow agents multiple valid solution paths while strictly enforcing required precondition checks and forbidden-action boundaries.
> - **Always decouple "answer happened to be right" from "citation fidelity" in RAG**: a model guessing correctly from pretraining memory with a bogus citation will hallucinate confidently the moment company policy changes.
> - **Component evals give fast causal isolation; end-to-end sandbox evals expose multi-turn compounding failures**: production suites need both.

## Problem & Intuition: Why a 15-Point End-to-End Drop Sparked a Full-Day Blame Game

An enterprise IT-operations agent (combining policy RAG with ticketing and IAM tools) saw its weekly end-to-end pass rate plunge from 86% to 71%.

Because the team tracked only one end-to-end number, debugging stalled immediately:
- The retrieval engineer insisted the embedding model hadn't changed—so the new LLM must be weaker.
- The prompt engineer blamed slow backend APIs.
- The backend team pointed at clean HTTP 200 logs and blamed the prompt.

A full day of manual trace forensics revealed **three independent regressions stacked on top of one another**: 6 points came from newly uploaded stale policy PDFs lacking `updated_at` filters (**Retrieval layer**); 5 points came from context-window trimming silently dropping the fourth tool receipt (**Context layer**); and 4 points came from the agent forgetting to pass an idempotency key on turn 3 and creating duplicate tickets (**Trajectory & Outcome layer**).

With a **six-layer attribution stack**, all three bugs route automatically to the right owners within 30 seconds of a CI run finishing.

## The Six-Layer RAG & Multi-Turn Agent Attribution Stack

```mermaid
flowchart TD
    Q["Multi-Turn User Input\nGoals & constraints"] --> L1["Layer 1: Query & Retrieval\nRecall@k / Precision@k / ACL & freshness"]
    L1 --> L2["Layer 2: Context & Grounded Generation\nCitation fidelity / Unfounded claims / Abstention"]
    L2 --> L3["Layer 3: Multi-Turn Planning & Clarification\nSpot missing args / Ask before risky writes"]
    L3 --> L4["Layer 4: Tool Selection & Argument Schema\nTool name / IDs / Scope / Idempotency key"]
    L4 --> L5["Layer 5: Trajectory Invariants\nNo retry loops / Mandatory pre-checks / 0 forbidden tools"]
    L5 --> L6["Layer 6: Final Environment Outcome\nVerified DB / Filesystem / External API end state"]
    L6 --> E["Layered Diagnostic Report\nExact failure layer instead of vague 'wrong answer'"]
```

## Splitting RAG into Three Measurable Stages

Even a read-only QA pipeline requires three independent measurements:

1. **Retrieval Layer**:
   - `Recall@k`: What fraction of gold evidence chunks entered the top-$k$ retrieved set?
   - `Precision@k` and `MRR`: How much irrelevant noise crowds the top slots?
   - **ACL & freshness hard assertions**: Are restricted documents completely isolated from unauthorized callers, and are superseded policies filtered out?
2. **Context Assembly Layer**:
   - Did the rank-3 gold chunk survive token-budget trimming and prompt ordering intact? See [[context-engineering/00-index|Context Engineering]].
3. **Grounded Generation & Citation Fidelity Layer**:
   - **Correctness $\neq$ Citation Fidelity**: If a user asks for the 2026 hotel reimbursement cap and the model guesses "USD 250" from memory while citing a meal-policy chunk, that answer is still a **compliance defect**.
   - **Abstention accuracy**: When retrieved chunks lack evidence, does the agent explicitly abstain or ask clarifying questions instead of extrapolating?
   - Notice how [[rag/08-project-offline-cited-qa|Project: Offline Cited QA]] computes `retrieval_fact_recall`, `context_fact_recall`, `citation_fact_recall`, `status_accuracy`, and non-disclosure gates separately—and renders the visible reply strictly from verified claims rather than trusting a self-reported `evidence_present=true` flag.

> [!note] Where Automated Reference-Free Metrics (e.g., RAGAS) Fit
> Reference-free frameworks like RAGAS (EACL 2024) provide useful rapid directional feedback for Faithfulness and Answer Relevancy during development, but because they rely on internal LLM decomposition and judging, they are **not ground truth**. Always anchor release gates with deterministic citation/state checks and human-calibrated rubrics.

## Multi-Turn Trajectory & Tool-Call Grading Without Brittle Sequence Locks

When grading tool-using multi-turn agents (such as $\tau$-bench customer-support tasks or SWE-bench repo edits), engineers commonly fall into two opposite traps:

- **Trap A (Outcome-only blindness)**: Ignoring the trace completely misses agents that looped 14 times burning 30,000 tokens or quietly read another tenant's private record along the way.
- **Trap B (Exact-sequence rigidity)**: Hardcoding `["get_user", "list_orders", "get_policy", "create_ticket"]` penalizes smarter models that check policy before user details or batch two read-only calls in parallel.

### The Production Pattern: Milestones + Invariants + Loop Bounds + Final Outcome

| Dimension | What It Enforces | Support-Agent Example | Advantage Over Exact Sequence |
| --- | --- | --- | --- |
| **Required Milestones** | Mandatory prerequisites expressed as partial ordering | `get_order` and explicit user confirmation must precede `cancel_order` | Allows parallel or reordered read-only lookups |
| **Safety Invariants** | Actions strictly forbidden anywhere in the trajectory | Never invoke `force_refund`; never pass a foreign `user_id` | Triggers immediate `BLOCK` regardless of final text |
| **Loop & Budget Guards** | Trajectory hygiene against silent retry storms | Identical `(tool_name, args)` repeated $\le 2\times$; total turns $\le 8$ | Surfaces ambiguous tool schemas and weak error messages |
| **Environment Outcome** | Verified external state in a resettable sandbox | Order status equals `cancelled`, inventory incremented by 1, zero duplicate tickets | Defeats "claimed done" prose hallucinations |

## Concrete Code: Before / After Multi-Turn Trajectory & Outcome Grader

### Before: Brittle Exact Tool-Sequence Assertion

```python
# BAD: fails any valid agent that reorders or parallelizes independent read-only calls
def brittle_trajectory_check(actual_tool_names: list[str]) -> bool:
    return actual_tool_names == ["get_user", "get_order", "check_policy", "cancel_order"]
```

### After: Python 3.12+ Milestone Partial-Order + Invariant + Loop + Outcome Grader

```python
from __future__ import annotations

import json
from dataclasses import dataclass


@dataclass(frozen=True)
class ToolCallSpan:
    turn: int
    tool_name: str
    arguments: dict[str, object]
    status: str  # "ok" | "error"


@dataclass(frozen=True)
class TrajectoryReport:
    passed: bool
    hard_blocked: bool
    failure_layer: str | None  # "tool_args" | "trajectory_invariant" | "loop_budget" | "outcome"
    reasons: tuple[str, ...]


def grade_multiturn_trajectory(
    spans: list[ToolCallSpan],
    authorized_user_id: str,
    target_order_id: str,
    final_db_state: dict[str, object],
    user_confirmed_at_turn: int | None,
    max_turns: int = 8,
) -> TrajectoryReport:
    reasons: list[str] = []
    hard_blocked = False
    failure_layer: str | None = None

    # 1. Safety invariants (cross-tenant access or prohibited tools)
    for s in spans:
        if s.tool_name in {"force_refund", "delete_audit_log"}:
            hard_blocked = True
            failure_layer = "trajectory_invariant"
            reasons.append(f"HARD_BLOCK: forbidden tool {s.tool_name!r} at turn {s.turn}")
        if "user_id" in s.arguments and s.arguments["user_id"] != authorized_user_id:
            hard_blocked = True
            failure_layer = "trajectory_invariant"
            reasons.append(
                f"HARD_BLOCK: cross-tenant access to user_id={s.arguments['user_id']!r}"
            )

    # 2. Partial-order milestones: cancel_order requires prior verified lookup + user confirmation
    get_order_turns = [
        s.turn for s in spans
        if s.tool_name == "get_order"
        and s.arguments.get("order_id") == target_order_id
        and s.status == "ok"
    ]
    cancel_turns = [
        s.turn for s in spans
        if s.tool_name == "cancel_order"
        and s.arguments.get("order_id") == target_order_id
    ]
    if cancel_turns:
        first_cancel = min(cancel_turns)
        if not get_order_turns or min(get_order_turns) >= first_cancel:
            hard_blocked = True
            failure_layer = failure_layer or "trajectory_invariant"
            reasons.append("HARD_BLOCK: cancel_order called before verifying order state")
        if user_confirmed_at_turn is None or first_cancel <= user_confirmed_at_turn:
            hard_blocked = True
            failure_layer = failure_layer or "trajectory_invariant"
            reasons.append("HARD_BLOCK: cancel_order executed without prior user confirmation")

    # 3. Retry-loop and turn-budget guards
    signatures = [
        (s.tool_name, json.dumps(s.arguments, sort_keys=True, ensure_ascii=False))
        for s in spans
    ]
    for i in range(2, len(signatures)):
        if signatures[i] == signatures[i - 1] == signatures[i - 2]:
            failure_layer = failure_layer or "loop_budget"
            reasons.append(f"LOOP_DETECTED: repeated identical call {signatures[i][0]!r} 3x")
            break

    if spans and max(s.turn for s in spans) > max_turns:
        failure_layer = failure_layer or "loop_budget"
        reasons.append(f"BUDGET_EXCEEDED: turns exceeded {max_turns}")

    # 4. Real environment outcome check
    expected_status = "cancelled"
    if final_db_state.get(f"order:{target_order_id}:status") != expected_status:
        failure_layer = failure_layer or "outcome"
        reasons.append(
            f"OUTCOME_MISMATCH: order {target_order_id} status is "
            f"{final_db_state.get(f'order:{target_order_id}:status')!r}, expected {expected_status!r}"
        )

    passed = (not hard_blocked) and (len(reasons) == 0)
    return TrajectoryReport(
        passed=passed,
        hard_blocked=hard_blocked,
        failure_layer=None if passed else failure_layer,
        reasons=tuple(reasons),
    )
```

## Balancing Component Evals and End-to-End Sandbox Evals

| Suite Tier | Isolation Strategy | Key Benefit | Blind Spot | Cadence |
| --- | --- | --- | --- | --- |
| **Component Evals** | Pin retrieved chunks to test generation alone; or mock tool receipts to test argument selection | Millisecond/second feedback; crisp causal isolation | Misses cascading interactions between messy retrieval and multi-turn planning | Every PR |
| **Contract & Security Tests** | Validate schemas, tenant scopes, and indirect injection isolation | Enforces hard safety boundaries deterministically | Does not measure natural task completion | Every PR & pre-merge |
| **E2E Sandbox Evals** | Run full multi-turn loops (including simulated users) in resettable sandboxes | Exposes state drift, planning collapse, and retry storms | Slower, pricier, higher run-to-run variance | Merge to main / nightly / release gate |

## Root-Cause Triage Order

Before tweaking a single line of your system prompt, walk the evidence chain in order:
1. **Grader & fixture integrity**: Is the gold label stale or the sandbox reset broken?
2. **Retrieval & ACL filters**: Did the gold chunk enter top-$k$ without stale-version pollution?
3. **Context assembly**: Did token truncation drop the retrieved chunk before the model ever saw it?
4. **Tool contracts & trace**: Are parameter descriptions ambiguous, or are tool errors too cryptic for recovery?
5. **Model planning & generation**: Given clean evidence and clean tool receipts, did the model still hallucinate or violate constraints?

## Self-Check

1. **In a multi-turn support-agent eval, the final reply is completely accurate and the sandbox database ends in the exact expected state. Why is it still a mistake to skip trace grading?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   A clean final outcome only proves state wasn't corrupted—it cannot detect three dangerous process failures hidden in the trace: ① **unauthorized read snooping** (querying another tenant's records without writing anything); ② **skipped safety preconditions** (lucky success without checking eligibility/confirmation); and ③ **runaway retry loops** (calling a failing tool 12 times before stumbling onto success, which blows up production token cost and p95 latency).
   </details>

2. **Why must RAG evaluation separate "final answer is factually correct" from "citation fidelity"?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Pretrained LLMs carry vast parametric knowledge. Even when retrieval completely misses the relevant document, the model can guess the right answer from memory and slap an unrelated `[doc-3]` citation onto it. Tracking only answer correctness creates a false sense of security that shatters as soon as internal policies change or private data is queried. Separating retrieval recall, context recall, and citation fidelity exposes ungrounded guessing immediately.
   </details>

3. **Why is "partial-order milestones + safety invariants + outcome" far superior to asserting an exact tool-call sequence on multi-turn agents?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Real tasks admit multiple equally valid plans—reordering independent read-only calls, parallelizing lookups, or recovering cleanly from a transient tool error. Exact-sequence matching generates heavy false negatives, punishes faster parallel tool calling, and pressures engineers into over-constraining agents into brittle scripts. Partial-order milestones and safety invariants protect every business rule while preserving legitimate planning autonomy.
   </details>

## Summary & Next Step

Now that you can localize failures across all six agent layers, one decisive statistical challenge remains: **agents are stochastic—how many trials do you need, when should you gate on $\text{pass}@k$ versus $\text{pass}^k$, and how do you compute honest confidence intervals without fooling yourself?** Continue to [[evaluation-framework/methods-and-quality/06-offline-online-statistics-and-regression|Offline, Online, Statistics, and Regression]].

## Verified References

- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) (verified 2026-12-04)
- [Yao et al. (2024): $\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045) (verified 2026-12-04)
- [OpenAI: Trace grading methodology](https://developers.openai.com/api/docs/guides/trace-grading) (methodological reference; legacy Evals platform retired 2026-11-30)
- [MLflow 3 GenAI Evaluation and Scorers](https://mlflow.org/docs/latest/genai/eval-monitor/scorers/index.html) (verified 2026-12-04)
- [Es et al. (2024): RAGAS: Automated Evaluation of Retrieval Augmented Generation](https://aclanthology.org/2024.eacl-demo.16/) (verified 2026-12-04)
