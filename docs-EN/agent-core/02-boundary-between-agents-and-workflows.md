---
title: "The Boundary Between Agents and Workflows"
tags:
  - agent-core
  - workflow
  - architecture
aliases:
  - Agent Selection Boundary
  - Agent Autonomy Levels
difficulty: intermediate
estimated_minutes: 30
source_checked: 2026-12-04
content_origin: original
content_status: dynamic
lang: en
translation_key: Agent核心/02-Agent与工作流的边界.md
translation_source_hash: 7e39451c0d730403ad6747108276a8eb0f19a5510aee52f136ddefcc5003ffcc
translation_route: zh-CN/Agent核心/02-Agent与工作流的边界
translation_default_route: zh-CN/Agent核心/02-Agent与工作流的边界
---

# The Boundary Between Agents and Workflows

> [!abstract] Core Mental Model
> - **The dividing line is who controls the execution path, not whether an LLM is called**: predefined code paths and branches remain a **workflow** even if they invoke ten LLM calls; you only need an **agent** when the next step genuinely depends on unknown environment observations and dynamic tool selection.
> - **Autonomy is a graduated spectrum, not a binary switch**: most durable production systems use a **deterministic fixed shell around a constrained autonomous core**—locking authentication, monetary caps, approvals, and commits in deterministic code while delegating unstructured exploration to a local read-only agent.
> - **Never add agent complexity without beating simpler baselines**: unless an evaluation suite proves an agent outperforms deterministic rules and fixed workflows on the same task set, its extra tail latency, cost, and blast radius are pure engineering debt.

## Objective

After this lesson, you should be able to:

- Make an explainable choice among a single call, deterministic program, LLM workflow, and Agent.
- Use task uncertainty, verifiability, risk, cost, and recovery to choose an autonomy level.
- Design a hybrid architecture with a fixed shell and local autonomy.
- Prove through baselines and evaluation that Agent complexity creates real benefit.

## Four structures, not two labels

| Structure | Who controls the path? | Suitable situation | Typical example |
| --- | --- | --- | --- |
| Deterministic program | Code or rules | Inputs and transformations are fully defined | Scheduled file copy, JSON validation |
| Single LLM call | Application calls the model once | Controlled summarization, classification, extraction | Extract fields from a ticket |
| LLM workflow | Code predefines steps and branches; a model makes local judgments | The path is broadly known but needs language understanding | Parse → validate → approve → post |
| Agent | A model dynamically chooses steps and tools from environment feedback | Path and number of steps cannot be preset; exploration and correction are needed | Locate a regression in an unfamiliar repository |

Anthropic’s first-party article describes workflows as predefined code paths and Agents as dynamic model-controlled processes using tools. OpenAI’s guide likewise centers an Agent on model-managed execution, dynamic tool choice, and the ability to stop or hand back control after failure. Both recommend starting simply.

This is not an argument about product names. A flow in an SDK called “Agent” can be fully fixed, while a short framework-free loop can be a genuine Agent.

## Six design questions

### 1. Does the next step depend on an unknown observation?

If design can enumerate most steps and legal branches, prefer a workflow. An Agent has clear value only when it must explore the environment and each observation can change the next action.

### 2. Can success be verified?

Agents amplify error chains. If you cannot define external success evidence, improve the task and verifier before adding autonomous planning.

### 3. Can risk be isolated and recovered?

If an error can create irreversible financial, legal, physical, or public-communication impact, reduce autonomy. Put high-risk steps behind candidate generation, human approval, sandboxes, or a fixed workflow.

### 4. Are rules already too complex to maintain?

Many exceptions, unstructured materials, and contextual judgments may suit a model. But “there are many rules” can also signal a weak domain model or poor data. Compare a rules or classifier baseline first.

### 5. Do latency and cost permit multiple turns?

Every Agent turn can call a model and tools. Tail latency, cost, rate limiting, and compound failure all grow. Quality improvements must be measured on a real task set.

### 6. Can an operator understand and take over?

The operator must see progress, stop reason, effects already produced, and the next approval object. Autonomy that cannot be safely taken over is not a mature design.

## A practical scorecard

Score each dimension from 0 to 2:

| Dimension | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Path uncertainty | Fixed | Few branches | Continuous exploration |
| Environment feedback | None | One or two times | Multiple turns determine the next step |
| Success verification | Deterministic | Partly human | Automatically verifiable but open path |
| Recoverability | Hard to recover | Approval or compensation is available | Sandboxes, idempotency, and checkpoints are complete |
| Rule maintenance | Simple | Moderate | Language and exceptions are highly complex |
| Multi-turn benefit | No evidence | Effective on a small sample | Stable, significant gain in evaluation |

The score does not make the decision automatically:

- Low path and feedback scores favor a deterministic program or single call.
- Medium scores favor an LLM workflow or router.
- High path and feedback scores, with mature verification and recovery, support a local or full Agent.
- High risk with weak recovery should never be fully automated, regardless of total score.

## Fixed shell, autonomous core

In real production systems, unconstrained end-to-end autonomy is rarely optimal. Wrapping a **constrained local agent inside a deterministic shell** delivers flexibility without surrendering safety invariants:

```mermaid
flowchart LR
    E["Deterministic Entry (Auth / Scope / Hard Budget)"] --> A["Constrained Local Agent (Read-Only Explore / Retrieve / Propose)"]
    A --> V["Deterministic Verifier (Rules / Caps / Evidence Check)"]
    V -->|"Above threshold or conflicting evidence"| H["Human Approval and Takeover (HITL)"]
    V -->|"Within low-risk policy"| C["Fixed Commit Step (Idempotency Key + Audit Log)"]
    H -->|"Approved"| C
    H -->|"Rejected or cancelled"| X["Controlled Terminal State + Compensation Record"]
```

Consider a customer refund pipeline in Python 3.12+ using this hybrid structure:

```python
from dataclasses import dataclass
from decimal import Decimal

@dataclass(frozen=True)
class RefundCandidate:
    order_id: str
    reason_code: str
    proposed_amount: Decimal
    evidence_ids: tuple[str, ...]

def handle_refund_hybrid(principal, order_id: str, thread_id: str, explorer_agent, payment_api) -> dict:
    # 1. Fixed shell: non-bypassable auth, ownership, and statutory refund window
    order = payment_api.get_owned_order(principal=principal, order_id=order_id)
    if not order.is_refundable():
        return {"status": "rejected", "reason": "outside_refund_policy"}

    # 2. Constrained local agent: read-only tools gather evidence from unstructured threads
    candidate: RefundCandidate = explorer_agent.investigate_readonly(
        order_id=order.id,
        thread_id=thread_id,
        max_steps=4,
    )

    # 3. Deterministic verifier + graduated approval: the model never overrides caps or audit
    if candidate.proposed_amount > order.paid_amount or not candidate.evidence_ids:
        return {"status": "blocked", "reason": "invalid_candidate_evidence"}
    if candidate.proposed_amount > Decimal("100.00"):
        return {"status": "waiting_approval", "candidate": candidate}

    # 4. Fixed commit step: host mints the idempotency key and records the payment receipt
    receipt = payment_api.submit_refund(
        order_id=order.id,
        amount=candidate.proposed_amount,
        idempotency_key=f"refund:{order.id}:{thread_id}:v1",
    )
    return {"status": "completed", "receipt_id": receipt.id}
```

The model handles what it does best—synthesizing messy human evidence—while never holding direct monetary authority, changing the payout account, or skipping audit. For deeper orchestration patterns and SDK selection, see [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]], [[mcp/00-index|MCP]], and [[modern-agent-frameworks/00-index|Modern Agent Frameworks and SDK Selection]].

## Autonomy is not a switch

Increase it in levels:

1. **Suggestion**: Generate only a plan or candidate; execute no tools.
2. **Read-only Agent**: Explore but cannot write.
3. **Constrained writes**: Approve each write action.
4. **Automatic writes within rules**: Automate low-risk, idempotent, narrow writes; pause outside the boundary.
5. **Long-task autonomy**: Add durable checkpoints, budgets, monitoring, and takeover.

Every level needs matching evaluation, safety, and recovery evidence. “The model became stronger” is not a substitute for risk analysis.

## How typical patterns are classified

| Pattern | Default classification | When it becomes an Agent |
| --- | --- | --- |
| Prompt chaining | Workflow | The model dynamically chooses whether or how to continue |
| Routing | Workflow | The router can loop, explore, and change route |
| Parallelization | Workflow | The model dynamically creates and converges the task set |
| Evaluator–optimizer | Workflow | The model dynamically controls iteration count, tools, and path |
| Planner–executor | Depends on implementation | The plan can freely change from observations and step count is open |

Multiple LLM calls alone do not make something an Agent.

## Evaluate whether complexity is worth it

Build three baselines:

1. A rules-based or deterministic script.
2. A single LLM call or fixed workflow.
3. A constrained Agent.

Compare them on the same task set:

- Task success and critical subgoals.
- Human-intervention rate.
- Illegal actions or safety violations.
- p50 and p95 latency plus model and tool cost.
- Mean steps, repeated actions, and recovery success.
- Explainability and auditability.

If an Agent only makes a small subjective gain in “seems smarter” while greatly expanding cost and failure surface, return to the simpler structure.

## Counterexamples and redesigns

### Fixed report upload

“At 9:00 each day, read a fixed CSV, validate it, and upload it to a fixed location” calls for a scheduler and script. An LLM may explain exceptions, but an Agent need not dynamically choose the path.

### Performance regression in an unfamiliar repository

The system must inspect files, run different tests, and change hypotheses from profiles, so the path is difficult to preset. An Agent may be appropriate, provided that it:

- Restricts the repository and commands.
- Is read-only by default and sends changes through a diff.
- Has time and step limits.
- Requires benchmark evidence for completion.

### Customer refund

Do not let an Agent refund automatically end to end. Use a local Agent for material understanding, and keep identity, amount, account, approval, and payment submission in the fixed shell.

## Exercise

Choose one task and complete an architecture decision record:

- Automatically process customer refunds.
- Migrate 500 Markdown files.
- Investigate elevated production API latency.
- Produce a fixed weekly report.

Your ADR must state the selected autonomy level, why a simpler design was rejected, fixed actions, success evidence, budget, worst failure, human takeover, and fallback.

## Self-check

1. Is the key difference between a workflow and an Agent who controls the execution path, or whether an LLM is used?

<details>
<summary>Show Reference Answer & Explanation</summary>

The deciding factor is **who controls the execution path**, not whether an LLM is called. Any pipeline whose step order, branches, and tool graph are predefined in code remains a **workflow** even if it chains ten LLM calls (chaining, routing, parallelization). It becomes an **agent** only when unknown environment observations drive dynamic model-controlled tool choices and replanning.

</details>

2. Why is “many rules” not enough to justify an Agent?

<details>
<summary>Show Reference Answer & Explanation</summary>

"Too many rules" often reflects messy domain modeling, undocumented edge cases, or dirty upstream data rather than a genuine need for autonomous multi-turn loops. Rule tables, state machines, small classifiers, or a single structured LLM extractor feeding deterministic rules frequently deliver lower cost, lower tail latency, and higher predictability. Upgrade to an agent only after beating simpler baselines on a shared eval set.

</details>

3. Which high-risk steps should remain in the fixed shell?

<details>
<summary>Show Reference Answer & Explanation</summary>

Keep every **irreversible side effect, authorization check, and compliance boundary** in deterministic code: caller authentication and resource ownership, hard monetary/rate/step caps, statutory eligibility rules, outbound egress allowlists, human approval gates, idempotent write commits (payments, deletions, deployments, external messages), and audit/compensation logging.

</details>

4. How do baselines prove the value of a multi-turn Agent?

<details>
<summary>Show Reference Answer & Explanation</summary>

Benchmark three implementations side by side on the exact same representative task set: (1) deterministic rules/scripts, (2) a single LLM call or fixed workflow, and (3) a constrained agent. Compare task success, critical subgoal accuracy, human-intervention rate, policy/safety violations, p50/p95 latency, and total cost per task. Adopt the agent only when net measurable gains clearly outweigh the added latency, spend, and failure modes.

</details>

5. What verification evidence differs between a read-only Agent and an automatic-writing Agent?

<details>
<summary>Show Reference Answer & Explanation</summary>

A **read-only agent** (autonomy level 2) focuses verification on factual accuracy, citation provenance, tenant/resource isolation, privacy containment, and budget bounds. An **automatic-writing agent** (autonomy level 4) additionally requires strict parameter/scope enforcement, pre-write business-state rechecks, idempotent deduplication and crash-recovery receipt reconciliation, compensation/rollback drills, and adversarial tests proving indirect prompt injection cannot break out of write bounds.

</details>

You have mastered this lesson when you can write a selection ADR with a baseline, risk, and fallback.

## Next

Continue to [[agent-core/03-agent-state-context-and-memory|Agent State, Context, and Memory]] so the chosen Agent can preserve facts consistently across turns. For reusable workflow and durable orchestration patterns, see [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]].

## References

The following are first-party engineering sources, checked on 2026-12-04.

- [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI: A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)
