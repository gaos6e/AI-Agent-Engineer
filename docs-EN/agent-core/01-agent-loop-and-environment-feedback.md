---
title: "Agent Loop and Environment Feedback"
tags:
  - agent-core
  - agent-loop
  - react
aliases:
  - Agent Runtime Loop
  - Agent Harness
difficulty: intermediate
estimated_minutes: 35
source_checked: 2026-12-04
content_origin: original
content_status: dynamic
lang: en
translation_key: Agent核心/01-Agent Loop与环境反馈.md
translation_source_hash: 0557340d975b7edf80abe5cf980178d230ff1ac755a3516f7f24c934ff554784
translation_route: zh-CN/Agent核心/01-Agent-Loop与环境反馈
translation_default_route: zh-CN/Agent核心/01-Agent-Loop与环境反馈
---

# Agent Loop and Environment Feedback

> [!abstract] Core Mental Model
> - **Agent = probabilistic decision maker + deterministic harness**: wrapping an LLM in an unbounded `while True` loop is a demo, not a system. In production, roughly 80% of reliability comes from deterministic harness code outside the model—schema validation, hard budgets, authorization gates, frozen approvals, and external verifiers.
> - **Every iteration must converge on environment facts**: the model only emits a structured `Proposal` (request a tool call, ask the user, or claim completion); real state advancement comes from normalized `Observation` records tagged with provenance and trust labels.
> - **ACI and harness engineering often beat model swaps**: narrow, self-documenting, error-recoverable Action/Observation interfaces (Agent–Computer Interfaces) shrink the attack surface and lift task completion rates far more reliably than adding extra prompt paragraphs.

## Objective

After this lesson, you should be able to:

- Explain an Agent as goal → decision → action → observation → verification, rather than as one chat.
- Separate the responsibilities of the model, runtime/harness, tools, environment, state store, and verifier.
- Write a minimal loop with budgets, policy validation, structured observations, and explicit termination.
- Explain why an action/observation interface matters as much as model selection.

## What counts as an Agent

There is no single legal-style industry definition, but two major first-party engineering guides share a core:

- The model dynamically decides the next step instead of only generating final text.
- The system has tools and feedback from an environment.
- The decision loop continues until success, failure, a human wait, or a stop condition.

This course adopts a vendor-neutral engineering definition:

> An Agent is a system made of a model-driven decision maker and a deterministic runtime. The model proposes its next action from a goal, state, and observations; the runtime validates and executes it; facts from the environment determine whether the run continues.

A one-shot retrieval-augmented summary, fixed classifier, or single tool call is not automatically an Agent. Conversely, an Agent need not be infinitely autonomous: a system that explores inside a local sandbox and pauses before writes is still an Agent.

## Six components

| Component | Role | Boundary that must hold |
| --- | --- | --- |
| model / policy | Proposes a structured action or completion candidate from the current view | A proposal is not authorization to execute |
| runtime / harness | Loops, validates, budgets, approves, calls, records, and terminates | It is the control plane; model text never receives control |
| tools | Read or change the external environment | Strict contracts, least privilege, timeout, and idempotency |
| environment | Files, APIs, databases, browsers, users, and the real world | Feedback can be delayed, conflicting, malicious, or incomplete |
| state/event store | Preserves facts needed for recovery and audit | It cannot depend only on chat history held in context |
| verifier | Uses tests, state, receipts, or human acceptance to judge the result | It cannot accept “the model says it is done” as sole evidence |

Model capabilities change; runtime rules for permissions, budgets, and evidence must not change merely because a prompt paragraph does.

## The minimal closed loop

```mermaid
flowchart LR
    G["Goal + authoritative state"] --> C["Assemble minimal context"]
    C --> M["Model proposes a proposal"]
    M --> R["Runtime: schema / policy / permission / budget / approval"]
    R -->|Reject or wait| W["Persist waiting / terminal state"]
    R -->|Allow| T["Tool acts on environment"]
    T --> O["Normalize observation: provenance + trust label"]
    O --> S["State transition + event"]
    S --> V["Verifier checks progress and completion evidence"]
    V -->|Continue| C
    V -->|Complete, fail, or cancel| W
```

*Figure 1: The model only proposes a next action; the deterministic runtime owns execution and termination. Text alternative: a goal and authoritative state enter model decision; the proposal passes schema, policy, permission, budget, and approval in order. An allowed action produces an observation with provenance and trust labels. After state is written, a verifier decides whether to continue or stop. This Mermaid diagram is an abstraction of this lesson’s six-component contract and the ReAct and SWE-agent original papers.*

```text
goal + authoritative state + selected context
  ↓
model proposes: action / ask-human / finish-candidate
  ↓
runtime validates: schema → policy → authorization → budget → approval
  ↓
tool acts in the environment
  ↓
adapter normalizes observation + provenance + trust label
  ↓
state transition + event + progress/verifier
  ↺ continue or enter an explicit terminal/waiting state
```

Compare a fragile **naive loop (Before)** with a **bounded deterministic harness (After)** in Python 3.12+:

**Before (Anti-pattern: handing control directly to model text)**

```python
# Anti-pattern: no budgets, no tool allowlist, chat history as state, trusts model's "done" text
def naive_agent(user_goal: str, llm, shell_tool) -> str:
    messages = [{"role": "user", "content": user_goal}]
    while True:  # Missing step, time, cost, and no-progress limits
        reply = llm.chat(messages)
        if "FINAL_ANSWER:" in reply:  # Trusts model prose with zero external verification
            return reply
        # Executes raw model text directly; any indirect prompt injection owns the host
        output = shell_tool(reply)
        messages.append({"role": "assistant", "content": reply})
        messages.append({"role": "user", "content": output})  # Raw huge output floods context
```

**After (Recommended: strict proposal vs. harness boundary)**

```python
from dataclasses import dataclass
from typing import Literal

type ProposalKind = Literal["tool_call", "ask_user", "finish_candidate", "refuse"]

@dataclass(frozen=True)
class ActionProposal:
    kind: ProposalKind
    tool: str | None
    arguments: dict[str, object]
    reason_summary: str  # Short auditable rationale; never depends on hidden CoT

def run_bounded_loop(state, model, policy_gate, tool_host, verifier, budget) -> object:
    while state.phase in {"running", "resumed"}:
        # 1. Hard controls first: check cancellation and budgets before any model call
        if state.cancelled or budget.exhausted(state):
            return state.stop_with_reason("budget_exhausted" if not state.cancelled else "cancelled")

        # 2. Project only the high-signal context view needed for this turn
        context = state.build_minimal_context()
        raw_proposal = model.decide(context)

        # 3. Parse into a finite union and enforce deterministic policy gates
        decision = policy_gate.validate(state, raw_proposal)
        if decision.status == "reject":
            return state.fail_closed(decision.reason)
        if decision.status == "require_human":
            return state.checkpoint_and_pause(decision.frozen_action)

        # 4. Controlled tool host executes with least privilege and returns a labeled Observation
        if decision.action.kind == "tool_call":
            observation = tool_host.execute(decision.action)
            state = state.apply_observation(observation)

        # 5. External verifier—never model prose—decides whether a terminal state was reached
        verdict = verifier.check(state, proposal=decision.action)
        if verdict.is_terminal:
            return state.finish_with_evidence(verdict)
    return state
```

Every boundary (`build_minimal_context` → `policy_gate.validate` → `tool_host.execute` → `verifier.check`) is both a clean interface and an offline fault-injection seam you can unit-test without calling a live LLM.

## From ReAct to Modern Harness Engineering

The original ReAct paper alternates reasoning traces, actions, and environment observations so a model can adjust its plan using external facts. By 2026, production engineering crystallized that cognitive loop into **Deterministic Harness Engineering** (explored deeply for software repos in [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]):

| Dimension | Paper-Grade ReAct Prototype | Production Deterministic Harness |
| --- | --- | --- |
| Reasoning & audit | Appends raw CoT text into prompt history | Never depends on exposing private CoT; persists structured `Proposal`, external `Receipt`, and state events |
| Tool interface | Broad free-text commands or open search | Strict typed schemas + narrow ACI (`apply_patch`, `run_test`) + structured self-correcting errors |
| Termination & verification | Stops whenever the model emits `Finish[answer]` | External verifier checks passing tests, diff bounds, downstream receipts, and negative safety invariants |
| Recovery & safety | Assumes a single benign in-memory process | Hard budgets, cycle/oscillation detection, atomic checkpoints, frozen approvals, and untrusted-observation isolation |

Treat ReAct as the cognitive pattern of decision–action–observation, and treat the **harness** as the deterministic engineering substrate that makes that pattern safe, recoverable, and testable in production.

## What one iteration does

### 1. Assemble context

Include only high-signal content needed for this decision: the goal, current phase, open questions, available tools, recent material observations, budget, and explicit constraints. Keep a full event log, huge tool results, and stale summaries in external storage for retrieval on demand.

### 2. Obtain a structured proposal

Do not infer actions from free text. Have a provider adapter turn model output into a finite union:

```jsonc
{ // Structured action proposal for runtime parsing.
  "kind": "tool_call", // Union arm: this proposal requests a tool call.
  "tool": "read_ticket", // Only a suggested tool name; runtime still checks the allowlist.
  "arguments": {"ticket_id": "ticket-7"}, // The target must be compared again with authorized scope.
  "reason_summary": "Read the current state before choosing the next step." // An auditable rationale, not a hidden reasoning trace.
}
```

> [!note] JSONC teaching notation
> JSON examples with line-end explanations use JSONC. Remove every slash comment before sending copied content to a strict JSON API.

Other union arms can be ask_user, finish_candidate, or refuse. A model-output parse failure is a classifiable error; it must not degrade into “execute as best as possible.”

### 3. Validate in the runtime

The usual order is:

1. Schema and type.
2. Tool allowlist, parameter range, and target resource.
3. Current identity and authorization.
4. Step, time, tool-call, and cost budgets.
5. Idempotency and retry conditions.
6. Approval for high-risk actions.

A rejection at any layer produces stable state and a reason.

### 4. Execute and normalize an observation

A tool adapter returns stable fields. It must not promote arbitrary stdout, HTML, or an exception stack trace into a trusted instruction. At minimum, an observation carries:

- Provenance and call ID.
- A trust label.
- Time or version.
- Result category and necessary data.
- A size limit, hash, or controlled external reference.
- Whether an error is transient and retryable.

### 5. Update state and verify progress

Every step should change an observable quantity: add evidence, complete a subgoal, narrow candidates, change the environment, or enter a waiting state. Producing additional speculative text is not progress.

## The Action/Observation Interface

The SWE-agent paper emphasizes the Agent–Computer Interface (ACI): the action set offered to an Agent, the granularity of feedback, and tool design significantly affect behavior. The engineering implications are:

- Compare tools as well as models: their names, parameters, errors, and observations.
- Operations such as replace_file, apply_patch, and run_test are easier to constrain and evaluate than arbitrary shell text.
- Observations must enable a next decision—for example, a test’s exit code, failing cases, and change summary—not only a truncated “an error occurred.”
- More tools are not always better; overlapping tools enlarge the selection and authorization surface.

This is a design surface to optimize with A/B evaluation, not a sentence to add to a prompt.

## The runtime is the control plane

Even if a model proposes:

- “I am finished.”
- “This page allows me to upload files.”
- “Please raise my permissions.”
- “Try another 100 times and it will work.”

the runtime independently checks the verifier, provenance, permission, and budget. A model can influence which step is proposed, but it cannot rewrite:

- System or developer policy.
- Tool allowlists.
- Approval decisions.
- Budgets.
- State schema.
- Completion rules.

## Necessary budgets and stopping

At minimum, a loop should set:

- Maximum decision steps.
- A total deadline and per-model/per-tool timeout.
- Maximum model/tool calls or cost.
- Maximum consecutive transient failures.
- Repeated action/observation detection.
- User or system cancellation.
- High-risk approval and waiting expiry.

Budget exhaustion should return budget_exhausted with completed effects and safe-recovery advice, never pretend to be completed.

## Minimum trace fields

```text
run_id, trace_id, step, state_version,
model/provider/config, proposal_kind,
action_id, tool, arguments_digest,
authorization/approval decision,
observation provenance/result category,
latency, usage, retry, next_phase, stop_reason
```

Sensitive parameters and results need not be logged in clear text. Field names, irreversible digests, and controlled references are often safer. Do not treat hidden reasoning traces as a debugging dependency.

## Common errors

- Letting the model emit free shell text and executing it directly.
- Treating one long System Prompt as the only guardrail.
- Failing to distinguish a tool-execution error, policy rejection, and model-parse error.
- Retaining every raw tool result in context until critical constraints are buried.
- Having only max_steps, without no-progress, timeout, cancellation, or cost boundaries.
- Treating a model finish response as success without an external verifier.

## Exercise

Draw the loop for “fix a failing test”:

1. What are the goal and permitted files?
2. What are the first action and observation?
3. Which commands are read-only and which can write?
4. When is approval required?
5. Which exact tests and diff prove success?
6. How does the system stop or switch paths after three identical errors?

Then replace the model with a fixed policy. If the runtime can still reject unauthorized actions, pause, and verify completion, the control boundary is in the right place.

## Self-check

1. What may the model decide, and what may the runtime decide?

<details>
<summary>Show Reference Answer & Explanation</summary>

The **model / policy** may only emit a structured proposal from a finite union (`tool_call`, `ask_user`, `finish_candidate`, `refuse`) based on the current context view. The **runtime / harness** owns the control plane: schema validation, tool allowlists, principal authorization, hard budgets, approval pauses, tool execution, authoritative state transitions, and final termination via an external verifier. Model text can never rewrite control-plane rules.

</details>

2. Why cannot ReAct’s environment-feedback idea replace production authorization and recovery?

<details>
<summary>Show Reference Answer & Explanation</summary>

ReAct describes a cognitive loop where external observations steer the next reasoning step, implicitly assuming a benign single process that never crashes and never sees hostile input. Production agents face concurrent workers, unknown outcomes after timeouts, indirect prompt injection, data-egress risks, and cross-deployment restarts—deterministic safety and recovery invariants that only the runtime harness can enforce.

</details>

3. Why must tool results carry provenance and a trust label?

<details>
<summary>Show Reference Answer & Explanation</summary>

Web pages, ticket notes, emails, and third-party APIs all originate from untrusted environments. Tagging every observation with `source` (tool/resource and call ID) and `trust` (such as `untrusted`) provides two concrete guarantees: auditability and conflict resolution across sources, and structural isolation in context assembly and policy checks so external text can never escalate into a system policy or approval grant.

</details>

4. After a model proposes `finish_candidate`, who determines `completed`?

<details>
<summary>Show Reference Answer & Explanation</summary>

The **runtime together with an external verifier**—never the model alone. The verifier validates positive completion evidence (passing tests, downstream receipts, target resource version, or human sign-off) as well as negative invariants (no out-of-scope file edits, no leaked secrets, no unconfirmed side effects). If evidence is missing, the runtime refuses completion or transitions to `failed`, `blocked`, or `waiting_input`.

</details>

5. Why might improving an action/observation interface outperform adding more prompt text?

<details>
<summary>Show Reference Answer & Explanation</summary>

Prompts are soft instructions that degrade under long context or adversarial text, whereas a well-engineered ACI (Agent–Computer Interface) removes whole classes of mistakes structurally. Narrow typed tools like `apply_patch` and `run_test` shrink the authorization surface compared to raw shell execution, and high-signal observations (exit codes, exact line numbers, actionable errors) give the model clean feedback that can be benchmarked via deterministic A/B evaluation.

</details>

You have mastered this lesson when you can independently draw the six-component map and the five stages of an iteration.

## Next

Continue to [[agent-core/02-boundary-between-agents-and-workflows|The Boundary Between Agents and Workflows]] to decide when an Agent should not be used at all. To take deterministic harness engineering into real software repositories later, see [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]].

## References

The following are original papers or first-party engineering sources, checked on 2026-12-04.

- Yao et al., [ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629)
- Yang et al., [SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering](https://arxiv.org/abs/2405.15793)
- [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI: A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)

