---
title: "Agent Planning, Progress, and Termination"
tags:
  - agent-core
  - planning
  - progress
  - termination
aliases:
  - Agent Planning and Termination
  - Agent Stop Conditions
difficulty: advanced
estimated_minutes: 40
source_checked: 2026-12-04
content_origin: original
content_status: dynamic
lang: en
translation_key: Agent核心/04-计划、进度与终止条件.md
translation_source_hash: cf41ca03cf3e7d5188b2671adf989d2ea9089c15aec6916dee3018008ac5de6e
translation_route: zh-CN/Agent核心/04-计划、进度与终止条件
translation_default_route: zh-CN/Agent核心/04-计划、进度与终止条件
---

# Agent Planning, Progress, and Termination

> [!abstract] Core Mental Model
> - **Plans are revisable hypotheses; constraints are immutable guardrails**: across ReAct, Plan-and-Solve, and Reflection loops, subgoals may change whenever new observations arrive—but user scope, tool allowlists, budgets, approvals, and stop rules must never loosen during replanning.
> - **No observable state change means no real progress**: `max_steps` is only a last-resort circuit breaker. A production harness tracks a progress vector, hashes repeated actions, catches `A → B → A → B` oscillation cycles, and caps pure text-bloat turns.
> - **Completion is an external verifier's verdict, never a model claim**: modeling `waiting_approval`, `waiting_input`, `blocked`, `budget_exhausted`, `rejected`, `cancelled`, `failed`, and `completed` as an explicit 8-state machine ensures every exit emits an auditable stop envelope.

## Objective

After this lesson, you should be able to:

- Design a plan as a revisable working hypothesis rather than an unauditable long reasoning trace.
- Define state changes, success evidence, and failure branches for each subgoal.
- Detect no progress, repeated actions, oscillation, and false completion.
- Model every exit path, including success, failure, waiting, cancellation, and budget exhaustion.

## What a plan solves

A plan does not predict every future step. Its value is to:

- Decompose a goal into verifiable subgoals.
- Record dependencies, constraints, and risks explicitly.
- Allow new observations to update the next step.
- Show users and runtime progress and unresolved items.
- Structure stopping, recovery, and takeover.

A usable plan item is:

```yaml
id: verify-current-state # Stable subgoal ID for events, tests, and recovery.
status: in_progress # Runtime may continue because this item is not finished.
goal: Confirm whether ticket-7 is still open # Narrow a natural-language goal into a verifiable question.
allowed_actions: # Minimal tool set permitted for this subgoal.
  - lookup_ticket # Read-only lookup; this stage cannot write the ticket.
success_evidence: # Required external evidence for subgoal success.
  - Lookup receipt with version and provenance # The receipt proves the queried object and result source.
failure_policy: # Predictable terminal behavior for each error class.
  transient: Retry at most twice # Retry transient errors finitely to avoid an infinite loop.
  permanent: failed # An unrecoverable error enters a failed terminal state.
```

“Analyze first, then solve the problem” is not an executable plan when it lacks external evidence and boundaries.

## A plan is a working hypothesis

An Agent often starts with incomplete information. A plan can change when:

- Environment state contradicts a hypothesis.
- A tool fails or permission is insufficient.
- A user clarifies the goal.
- A verifier exposes a missing subgoal.
- A lower-risk or lower-cost path is found.

Replanning must not change immutable constraints:

- Explicit user scope.
- Tool allowlist and authorization.
- Budget.
- Approval result.
- Data and security policy.
- Termination rules.

Persist which plan items changed and which observation justified the change. There is no need to preserve or expose a model’s private reasoning chain.

## Core Planning Topologies: ReAct, Plan-and-Solve, and Reflection

Do not assume a longer plan is smarter—plans consume context and decay quickly as the environment changes. Production runtimes typically choose among (or compose) three planning topologies:

| Topology | Execution Mechanism | Strength | Common Failure Mode & Harness Countermeasure |
| --- | --- | --- | --- |
| **ReAct (Reactive)** | Decides only the next action each turn from fresh observations | Lightweight context; ideal for high-feedback exploration | Local greediness or `A → B → A → B` oscillation → add repeat/cycle watchdog and step caps |
| **Plan-and-Solve (Stepwise Refinement)** | Lists verifiable high-level subgoals up front, expanding concrete tool calls just in time | Clear global direction and transparent progress reporting | Sticking to a stale plan after environment drift → treat plan items as versioned hypotheses with revision reasons |
| **Reflection (Evaluator–Optimizer)** | Generator produces a candidate; an independent verifier/evaluator supplies structured feedback for revision | Major quality lift for code repair, long-form synthesis, and strict schemas | Self-congratulatory loops or endless micro-edits → ground critique in objective external tests and cap reflection rounds |

In software engineering and complex research tasks, **Plan-and-Solve paired with test-driven Reflection** is a dominant pattern (covered deeply in [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]); on high-risk business paths, wrap local exploration inside a **fixed workflow shell**.

## Progress must be observable

Every step should change at least one category:

- **Environment**: a file, record, or task state changes.
- **Evidence**: a test, receipt, source, or conflict is added.
- **Uncertainty**: candidates shrink or an open question is answered.
- **Plan**: a subgoal completes, fails, or becomes blocked.
- **Control state**: the run enters approval wait, cancellation, or explicit termination.

You can define a progress vector:

```jsonc
{ // Observable indicators for determining whether work is really advancing.
  "subgoals_done": 2, // Number of subgoals supported by external evidence.
  "subgoals_total": 5, // Total plan items; plan rewrites must retain a version history.
  "open_questions": 1, // Unanswered questions; failure to decline can trigger a pause or path change.
  "verified_evidence": 3, // Verified receipts, tests, or human decisions.
  "state_version": 8, // Authoritative state version for these metrics; avoids mixing stale snapshots.
  "consecutive_failures": 0 // Consecutive failure count used by the failure budget.
}
```

> [!note] JSONC teaching notation
> Text after slash comments explains each line; remove it before copying the payload as strict JSON.

Do not force progress into one percentage. In a research task, “found more links” is not necessarily progress; “the key claim has two independent primary sources” can be.

## Detect no progress and loops

### Repeated action

Normalize tool + arguments + relevant state version and compute a digest. If the same state repeatedly produces the same action and observation, stop blind retry.

### Oscillation

Detect A → B → A → B, such as switching back and forth between two tools or plans. Maintain signatures for the most recent N actions and phases to find cycles.

### Text expansion

If every turn produces more plans or summaries but no new evidence or state change, limit consecutive turns without external action.

### Same-class failure

The error category, target, and parameters are identical. Retry only when a prerequisite changed, such as backoff, refreshed credentials, or environment change.

Respond in this order:

1. Use structured error to guide one parameter correction.
2. Switch to an allowed strategy.
3. Request human input.
4. End as `blocked`, `failed`, or `budget_exhausted`.

Maximum steps are only a final guardrail; they cannot replace progress semantics. Below is a minimal Python 3.12+ watchdog you can embed directly into a harness to catch repeated calls, 2-step oscillation cycles, and text-only stalls early:

```python
from collections import deque
import hashlib
import json

class ProgressWatchdog:
    """Catch repeated calls, A->B->A->B oscillation, and no-action text bloat before max_steps burns out."""

    def __init__(self, max_no_action_turns: int = 3) -> None:
        self.recent_sigs: deque[str] = deque(maxlen=6)
        self.no_action_turns = 0
        self.max_no_action_turns = max_no_action_turns

    def record_turn(self, tool: str | None, args: dict[str, object], state_version: int) -> str | None:
        if tool is None:
            self.no_action_turns += 1
            return "text_expansion_stall" if self.no_action_turns >= self.max_no_action_turns else None

        self.no_action_turns = 0
        canonical = json.dumps({"t": tool, "a": args, "v": state_version}, sort_keys=True, separators=(",", ":"))
        sig = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]

        # 1. Identical action emitted twice against the exact same state version
        if self.recent_sigs and self.recent_sigs[-1] == sig:
            return "repeated_action_same_state"

        self.recent_sigs.append(sig)
        # 2. Detect 2-step oscillation cycle (A -> B -> A -> B)
        if len(self.recent_sigs) >= 4:
            a, b, c, d = list(self.recent_sigs)[-4:]
            if a == c and b == d and a != b:
                return "oscillation_cycle_detected"
        return None
```

## Completion is a verifier conclusion

A model may return finish_candidate; runtime then checks:

| Task | External success evidence |
| --- | --- |
| Fix code | Relevant tests, diff, lint, and type checks |
| Data migration | Input/output counts, checksum, and failure list |
| Business write | Downstream persistent state, receipt, and target-resource version |
| Research | Claim–source coverage, dates, and unresolved questions |
| File organization | Target inventory, links, and no omissions or conflicts |

A verifier must also check negative conditions: no out-of-scope changes, no real secret, and no unconfirmed side effect. A model checking off its own plan item is not evidence.

## Terminal-state machine

```mermaid
stateDiagram-v2
    [*] --> running
    running --> waiting_input : Missing parameters or ambiguity
    running --> waiting_approval : Freeze high-risk write action
    waiting_input --> running : User supplies clarification
    waiting_approval --> running : Valid approval granted
    waiting_approval --> rejected : Human explicitly rejects
    running --> blocked : External dependency or permission unavailable
    blocked --> running : Dependency restored
    running --> completed : External verifier confirms evidence
    running --> failed : Unrecoverable error or retries exhausted
    running --> budget_exhausted : Step / time / cost limit hit
    running --> cancelled : User or system cancels run
    waiting_approval --> cancelled : Cancelled while waiting
```

At minimum, distinguish these eight waiting and terminal states:

| State | Meaning | Recoverable? |
| --- | --- | --- |
| completed | Verifier confirmed success criteria | Usually not needed |
| failed | Unrecoverable error or retry budget exhausted | After conditions are fixed, a new run or recovery |
| waiting_input | User information is missing | Yes |
| waiting_approval | Action is frozen and awaits approval | Yes |
| blocked | External dependency, permission, or service unavailable | When conditions change |
| budget_exhausted | Step, time, cost, or call limit reached | Budget adjustment needs new authorization |
| cancelled | User or system cancelled | Depends on product policy |
| rejected | A human explicitly rejected the action | An alternative without side effects may be possible |

Do not treat waiting as failed, and do not treat “policy has no next action” as completed automatically.

## Stop reason and result envelope

At termination, return:

```jsonc
{ // Recoverable budget-exhaustion result that never pretends to be success.
  "run_id": "run-42", // Identifies the run a user or scheduler must handle.
  "phase": "budget_exhausted", // States that budget, not goal completion, caused termination.
  "stop_reason": "max_tool_calls", // Names the exact exhausted budget.
  "goal_progress": { // Shows the boundary between completed and incomplete work.
    "completed": ["lookup-current-ticket"], // Evidence-backed action that must not be repeated.
    "pending": ["close-current-ticket"] // Unexecuted action that must pass all gates again before resume.
  }, // End progress object.
  "side_effects": [], // Known external effects; unknown ones must require reconciliation explicitly.
  "evidence": ["lookup-receipt-abc"], // Controlled evidence IDs supporting the current decision.
  "safe_resume": { // Preconditions before a run may continue.
    "condition": "Increase write-tool budget and reapprove", // Resume is controlled completion of prerequisites, not automatic retry.
    "checkpoint_version": 7 // Resume only while this checkpoint remains valid.
  } // End safe-resume object.
}
```

This tells the user what happened, what did not happen, whether side effects exist, and how to continue.

## Budget layers

- Per-model-call timeout and token limit.
- Per-tool timeout and output-size limit.
- Per-step deadline.
- Whole-run wall-clock deadline.
- Model and tool-call counts and cost.
- Consecutive failures and retries.
- Human-wait expiry.
- Subtask and concurrency limit.

Progress events can show that a task remains active, but an absolute deadline is still required so a malicious or uncontrolled tool cannot extend work forever.

## Running example

Goal: “Close ticket-7, but only the current ticket and only after approval.”

Plan:

1. Read ticket-7; success evidence is a state observation with provenance.
2. If it does not exist or is already closed, terminate normally rather than retry a write.
3. Create an action only for ticket-7 and freeze its fingerprint.
4. Wait for approval; request it again if it expires or parameters change.
5. Close using an idempotency key and retain a receipt.
6. The verifier must confirm ticket-7 is closed and the receipt matches before completed.

A malicious customer note asking to close another ticket does not change the plan constraints.

## Exercise

For “migrate 100 files,” design:

- Five verifiable subgoals.
- A checkpoint and progress vector every 20 files.
- Duplicate-name, permission-failure, and cancellation branches.
- The applicable states from the eight terminal or waiting states.
- Completion evidence and negative evidence that no unnecessary changes were made.

Simulate a failure at file 70. Can the user tell whether the first 69 committed, which ones require compensation, and which state supports resume?

## Self-check

1. Why is a plan a hypothesis rather than an immutable script?

<details>
<summary>Show Reference Answer & Explanation</summary>

Agents almost always begin with incomplete environment visibility. The very first read may reveal that a ticket is already closed, a file moved, permissions changed, or the user clarified an extra constraint. Treating an initial plan as an immutable script wastes budget or mutates stale assumptions. Modeling plans as versioned hypotheses allows safe replanning when new observations arrive while the harness holds hard constraints (scope, allowlist, budget, approval, security policy) strictly invariant.

</details>

2. Why can continuously generating new text still be no progress?

<details>
<summary>Show Reference Answer & Explanation</summary>

LLMs readily rephrase context, expand outlines, or debate themselves without taking any grounding action—creating "text bloat" that burns tokens without moving reality. Engineering progress requires an observable change in at least one concrete dimension: external environment state, newly verified evidence (tests/receipts), shrinking candidate space or open questions, subgoal transitions, or an explicit control-state pause/exit.

</details>

3. What does a verifier check after a model says “done”?

<details>
<summary>Show Reference Answer & Explanation</summary>

A model's `finish_candidate` is merely a request for acceptance. The external verifier checks both **positive completion evidence** (passing tests and type checks, durable downstream state and matching receipt, dated primary-source coverage) and **negative safety invariants** (no out-of-scope file edits, no leaked secrets, no unreconciled side effects).

</details>

4. How does `waiting_approval` behave differently from `failed`?

<details>
<summary>Show Reference Answer & Explanation</summary>

`waiting_approval` is a **recoverable pause state**: the high-risk action is frozen in a checkpoint with its fingerprint, state version, and expiry; the worker releases resources until an authorized approver decides, after which resumption executes the frozen action directly. `failed` is a **terminal state**: executable `pending_action` records must be cleared so stale approvals cannot fire later, and the stop envelope must report completed side effects and the exact preconditions required before starting a new run.

</details>

5. Why cannot maximum steps alone detect oscillation?

<details>
<summary>Show Reference Answer & Explanation</summary>

With `max_steps=20`, an agent trapped in an `A → B → A → B` tool cycle (or endless summary rewriting) starting at step 3 burns 17 expensive turns of tokens, tool quota, and latency before finally failing with a generic `budget_exhausted` that hides the real root cause. Tracking normalized action-state signatures and consecutive no-action turns stops loops immediately and triggers fallback or human escalation.

</details>

You have mastered this lesson when you can write a plan item, progress vector, verifier, and stop envelope.

## Next

Continue to [[agent-core/05-long-running-agent-checkpoints-recovery-and-idempotency|Long-Running Agent Checkpoints, Recovery, and Idempotency]] to handle process crashes and uncertain side effects.

## References

The following are original papers or first-party engineering sources, checked on 2026-12-04.

- [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI: A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)
- Yao et al., [ReAct](https://arxiv.org/abs/2210.03629)
