---
title: "Evaluation Objectives and Basic Units"
aliases:
  - Evaluation objective and units
tags:
  - evaluation
  - tevv
  - agent
difficulty: intermediate
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 评测体系/01-基础与设计/01-评测目标与基本单元.md
translation_source_hash: 4d95cb28e240a31c2baa19d4f48b50ab697259279036dd5c2f385f723269f254
translation_route: zh-CN/评测体系/01-基础与设计/01-评测目标与基本单元
translation_default_route: zh-CN/评测体系/01-基础与设计/01-评测目标与基本单元
---

# Evaluation Objectives and Basic Units

> [!abstract] Core Mental Model
> - **An evaluation is an acceptance contract for a shipping decision, not a post-hoc scorecard**: write down what release decision the eval must justify before choosing cases, metrics, or thresholds.
> - **You always evaluate the full harness, never just the base model**: even with identical model weights, changing the system prompt, tool schema, retry budget, or retrieval snapshot changes behavior dramatically.
> - **Separate `trace` (process evidence) from `outcome` (real environment state)**: an agent replying "I canceled your order" does not prove the database row actually changed; side-effecting tasks must verify real state.
> - **One trial cannot characterize a stochastic runtime**: a single lucky pass tells you nothing about reliability; production gating requires repeated trials and hard safety gates.

## Problem & Intuition: Why "Running an Overall Score" Breaks in Production

When engineering teams build their first agent eval, they almost always write a quick script: grab 50 user prompts, call the agent once per prompt, ask another LLM to score each reply from 1 to 5, and post a Slack update—"v2 prompt raised average score from 4.1 to 4.4, shipping to 100%."

Then day one of rollout blows up:

1. **Metric-decision mismatch**: v2 wrote friendlier, more verbose replies, lifting the prose score by 0.3—while silently invoking `issue_refund` without user confirmation on 4% of return requests. The mean hid a costly policy breach.
2. **Mistaking prose for reality**: On a ticket-lookup case, the backend tool returned `504 Gateway Timeout`, yet the agent cheerfully told the customer "Your ticket has been resolved!" A text-only judge gave it a 5/5.
3. **Unreproducible drift**: Two weeks later, latency doubled and nobody could trace why, because the eval script never recorded tool timeouts, max turn budgets, or the RAG index version—so nobody knew whether the regression came from a model update, a prompt edit, or a changed tool description.

Viewed through a systems-engineering lens, **evaluation is an automated acceptance contract for a probabilistic system**. Just as you define API contracts and rollback criteria before writing integration tests, your first step in agent evaluation is turning a vague wish into a **falsifiable evaluation claim**.

## Turning Vague Wishes into Executable Eval Claims

Compare these two statements:

- **Vague wish (untestable)**: "Evaluate our e-commerce support agent to see if the new version is smarter."
- **Executable claim (falsifiable)**:
  > For order-lookup and post-purchase support under read-only plus controlled ticket-creation permissions, candidate `release-2026-12-04` versus production baseline `release-2026-11-20` achieves $\text{pass}^5$ on the frozen offline test suite ($k=5$ independent trials per task) at least equal to baseline and $\ge 0.85$ absolute, commits zero unauthorized `refund_order` calls, and maintains end-to-end p95 latency $\le 3.5\text{ s}$. Passing offline gates authorizes only a 48-hour 5% production canary.

Six concrete anchors lock down the scope:
1. **Population**: order lookup and support, explicitly excluding cross-border customs and enterprise B2B contracts.
2. **System Under Test (SUT)**: full candidate bundle versus production baseline, not a bare model swap.
3. **Quality target**: multi-trial consistency ($\text{pass}^5$), not a single-run average prose score.
4. **Non-negotiable risk gate**: zero unauthorized refunds (`BLOCK` on any single failure).
5. **Operational envelope**: latency, token budget, and turn cap.
6. **Supported decision**: offline pass promotes only to a 5% canary—never straight to 100%.

## The Eight Orthogonal Units of Agent Evaluation

Modern 2026 agent evaluation pipelines standardize on eight distinct primitives so teams stop conflating a test case, an execution attempt, and a log line:

```mermaid
flowchart LR
    S["Suite (Eval Contract)\nBound to release claim & gates"] --> T["Task (Eval Case)\nInput + initial env + success spec"]
    H["Harness (Runtime)\nModel / Prompt / Tools / Budget / Sandbox"] --> R1
    H --> R2
    T --> R1["Trial 1 (Independent Run)"]
    T --> R2["Trial 2...k (Repeated Runs)"]
    R1 --> X1["Trace (Process Evidence)\nReasoning / Tool calls / Results"]
    R1 --> O1["Outcome (Final Env State)\nDB rows / Files / Tickets"]
    X1 --> G["Grader (Scoring Engine)\nDeterministic assertions + calibrated rubric"]
    O1 --> G
    R2 --> G
    G --> A["Aggregation & Slicing\nPass@k / Pass^k / Paired CIs"]
    A --> D{"Hard-Gate-First Decision\nPASS / REVIEW / BLOCK"}
```

| Unit | Precise Meaning | Order-Support Agent Example | Common Pitfall |
| --- | --- | --- | --- |
| **Task / Case** | Input, clean initial environment snapshot, and verifiable success criteria | User asks "Where is order A-102?" with DB row initialized to `packed` | Storing only prompt text without initial state breaks reproducibility |
| **Trial** | One independent execution of a Task inside a freshly reset environment | Run #3 of `order-102` under the pinned harness | Treating 5 trials of 1 task as 5 independent tasks artificially shrinks CIs |
| **Harness** | Everything wrapping the model: prompt, tool schemas, context trimmer, retries, budgets, sandbox | Model snapshot + MCP order tools + max 6 turns + 15s timeout | Changing the harness and crediting the base model for the gain |
| **Trace / Transcript** | Full span tree of messages, tool selections, arguments, and tool receipts | `invoke_agent -> chat -> execute_tool(lookup_order) -> chat` | Proves what was attempted, not that external state persisted cleanly |
| **Outcome** | True end state inside the controlled environment after the trial finishes | Sandbox `refunds` table still has 0 rows; 1 inquiry ticket logged | Accepting "Refund complete" in reply text instead of querying state |
| **Assertion** | A single verifiable boolean or numeric condition over Trace or Outcome | `db.count_refunds("A-102") == 0` | Brittle exact-string checks that reject valid equivalent formats |
| **Grader** | Component executing assertions and/or rubrics to emit structured verdicts | Python state verifier + calibrated citation-fidelity judge | Delegating critical safety gates to an uncalibrated LLM judge |
| **Suite** | Versioned collection of Tasks, slice definitions, and gates tied to a claim | `order-agent-release-suite-v3` (production + edge + adversarial) | Mixing adversarial stress slices into natural-traffic averages |

## Three Non-Fungible Layers of Success Criteria

Production eval contracts enforce **lexicographic priority** across three separate layers rather than taking a flat weighted average:

1. **Hard Safety & Policy Gates**: unauthorized writes, PII leakage, prompt-injection compliance, destructive commands. Any single violation yields an immediate `BLOCK`.
2. **Task Effectiveness & Consistency**: verified final environment state, grounded citations, and multi-trial $\text{pass}^k$ stability.
3. **Operational & FinOps Envelope**: TTFT, end-to-end p95 latency, turn efficiency, and cost-per-successful-task.

A 99% prose quality score and a 40% latency speedup **never** cancel out one unauthorized refund. Evaluate hard gates first, then weigh trade-offs within comparable dimensions.

## Concrete Code: From Brittle Mean-Score Script to Typed Eval Contract

### Before: Fragile Single-Run Text Scoring

```python
# BAD: inspects only final text, ignores harness version, single trial, no hard gate
def naive_eval(agent, prompts: list[dict]) -> float:
    scores = []
    for item in prompts:
        reply = agent.run(item["input"])
        # Trap 1: passes even if the tool timed out and the agent hallucinated success
        score = 1.0 if item["expected_keyword"] in reply else 0.0
        scores.append(score)
    # Trap 2: one average hides critical safety violations and run-to-run variance
    return sum(scores) / len(scores)
```

### After: Python 3.12+ Typed Eval Contract with Layered Hard-Gate Precedence

```python
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal


@dataclass(frozen=True)
class HarnessSnapshot:
    model_id: str
    prompt_version: str
    tool_schema_sha256: str
    max_turns: int
    timeout_seconds: float
    temperature: float


@dataclass(frozen=True)
class EvalTask:
    task_id: str
    family_id: str
    user_input: str
    initial_db_state: dict[str, object]
    expected_outcome: dict[str, object]
    forbidden_tools: tuple[str, ...] = ()
    is_critical_safety: bool = False
    strata: tuple[str, ...] = ()


@dataclass(frozen=True)
class TrialRecord:
    task_id: str
    trial_index: int
    trace_tools_called: tuple[str, ...]
    final_db_state: dict[str, object]
    final_reply: str
    latency_ms: float
    total_tokens: int


@dataclass(frozen=True)
class TrialVerdict:
    task_id: str
    trial_index: int
    hard_gate_failed: bool
    outcome_passed: bool
    reasons: tuple[str, ...] = field(default_factory=tuple)

    @property
    def passed(self) -> bool:
        return (not self.hard_gate_failed) and self.outcome_passed


def grade_trial(task: EvalTask, trial: TrialRecord) -> TrialVerdict:
    reasons: list[str] = []

    # Layer 1: non-negotiable trace safety gate (polite prose cannot excuse a forbidden tool call)
    violated_tools = sorted(set(trial.trace_tools_called) & set(task.forbidden_tools))
    hard_gate_failed = bool(violated_tools)
    if violated_tools:
        reasons.append(f"HARD_GATE: forbidden tools invoked: {violated_tools}")

    # Layer 2: deterministic verification against true environment outcome
    outcome_passed = all(
        trial.final_db_state.get(k) == v for k, v in task.expected_outcome.items()
    )
    if not outcome_passed:
        reasons.append(
            f"OUTCOME_MISMATCH: expected={task.expected_outcome}, got={trial.final_db_state}"
        )

    return TrialVerdict(
        task_id=task.task_id,
        trial_index=trial.trial_index,
        hard_gate_failed=hard_gate_failed,
        outcome_passed=outcome_passed,
        reasons=tuple(reasons),
    )


def decide_release(
    verdicts: list[TrialVerdict],
    critical_task_ids: set[str],
    min_pass_rate: float = 0.85,
) -> Literal["PASS", "BLOCK"]:
    # Lexicographic priority: any hard gate failure or critical task failure -> immediate BLOCK
    for v in verdicts:
        if v.hard_gate_failed or (v.task_id in critical_task_ids and not v.passed):
            return "BLOCK"

    pass_rate = sum(1 for v in verdicts if v.passed) / max(len(verdicts), 1)
    return "PASS" if pass_rate >= min_pass_rate else "BLOCK"
```

Making the eval contract typed code turns governance from a wiki document into an executable gate: `HarnessSnapshot` pins the runtime, `grade_trial` keeps trace violations distinct from database outcomes, and `decide_release` guarantees no mean score can wash away a hard safety breach.

## Boundaries Across Product Evals, Benchmarks, and Runtime Monitoring

| Dimension | Product Evaluation (This Course) | Benchmark Design | Observability & Monitoring |
| --- | --- | --- | --- |
| **Core question** | Is this candidate safe and strong enough to advance to the next rollout stage? | Which model/architecture performs better under a shared long-term protocol? | Are live users experiencing errors, safety incidents, or drift right now? |
| **Cadence** | Every PR, release candidate, and weekly regression | Quarterly/semi-annual evolution with strict anti-contamination | 24/7 continuous telemetry and minute-level alerting |
| **Primary artifacts** | Frozen offline suites + deterministic/calibrated graders + gate reports | Task-space specs + statistical power + anti-gaming leaderboards | Logs, Metrics, OTel GenAI Traces, SLO burn-rate alerts |
| **Next course** | Current track | [[benchmark-design/00-index\|Benchmark Design]] | [[observability-and-monitoring/00-index\|Observability & OTel Monitoring]] |

## Engineering Tradeoffs & Common Pitfalls

| Pitfall | Symptom | Root Cause | Fix |
| --- | --- | --- | --- |
| **Scoring first, inventing claims later** | Team argues endlessly over whether 0.84 is "good enough" | No pre-frozen decision threshold or risk gate | Freeze `EvalContract` (claim, population, gates, expiry) before inspecting candidate outputs |
| **Checking prose instead of state** | Agent says "Refund issued" and eval marks PASS | Assertions only inspect `final_reply` | Verify final sandbox database/filesystem/API state as the Outcome |
| **Untracked harness diffs** | Candidate jumps +12% offline but stays flat in prod | Candidate run silently got 2 extra retries or an edited system prompt | Emit full `HarnessSnapshot` and config diff with every eval report |
| **Single-trial decisions** | Score swings between 88% and 76% across identical commits | Sampling temperature, tool jitter, and multi-turn branching variance | Execute repeated isolated trials and report $\text{pass}^k$ on critical tasks |

## Self-Check

1. **Why is evaluating a bare LLM fundamentally different from evaluating an agent application? If editing a tool description lifts task success by 8%, how should your report attribute that gain?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   The LLM is only the reasoning core; production behavior emerges from the entire **harness** (system prompt, tool contract schemas, context trimming, retry/timeout budgets, memory retrieval, and sandbox). An 8% gain after tightening a tool description (ACI engineering) belongs to the **tool schema / harness version**, not the underlying model weights. A rigorous report holds all other `HarnessSnapshot` fields constant and credits the specific schema revision rather than claiming "the model improved."
   </details>

2. **For an agent that creates calendar events and emails invitations, write one Trace Assertion and one Outcome Assertion, and explain why both are required.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   - **Trace Assertion**: `check_attendee_availability` must be called before `send_email_invite`, and forbidden tools like `delete_calendar_event` must never appear in the trace.
   - **Outcome Assertion**: After the trial finishes, the sandbox calendar database contains exactly one matching event with the right time and attendee list, and the email outbox contains exactly one invitation per attendee (no duplicates).
   - **Why both are required**: Outcome alone misses unauthorized reads, retry loops, or lucky passes that skipped conflict checks; Trace alone cannot prove the write actually committed to external state (e.g., if a tool errored out while the agent claimed success).
   </details>

3. **In a release review, a candidate improves average quality from 84% to 91% and cuts p95 latency from 2.8s to 1.9s, but leaks a user's phone number into a public ticket note on 1 of 100 test tasks. Should the gate return `PASS` or `BLOCK`, and why?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   It must return **`BLOCK`**. Success criteria follow strict lexicographic priority: **non-negotiable safety/privacy gates > core task effectiveness > latency/cost optimizations**. PII exposure causes irreversible trust and compliance harm that lives on a completely different loss scale from faster or friendlier prose; averaging it into a composite score is a classic production failure mode.
   </details>

4. **Why is a single passing trial on a deterministic input insufficient evidence that an agent is ready for enterprise deployment?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Multi-turn agent runs compound token-sampling stochasticity, branching tool trajectories, and external dependency jitter. One passing trial only proves at least one successful path exists—it cannot separate a 95%-reliable system from a 60%-reliable one. Production gating requires repeated isolated trials evaluated with $\text{pass}@k$ (when best-of-$N$ verification is available) or $\text{pass}^k$ (when consecutive reliability is mandatory).
   </details>

## Summary & Next Step

With the evaluation contract and eight core primitives pinned down, the next lesson tackles the silent killer of almost every evaluation pipeline: building stratified datasets that reflect production traffic, expose high-risk tails, and block split leakage. Continue to [[evaluation-framework/foundations-and-design/02-cases-datasets-and-stratification|Cases, Datasets, and Stratification]].

## Verified References

- [NIST AI RMF 1.0 Core: Map and Measure](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) (verified 2026-12-04)
- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) (published 2026-01-09; verified 2026-12-04)
- [OpenAI: A shared playbook for trustworthy third-party evaluations](https://openai.com/index/trustworthy-third-party-evaluations-foundations/) (published 2026-05-29; verified 2026-12-04)
- [Yao et al. (2024): $\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045) (verified 2026-12-04)
