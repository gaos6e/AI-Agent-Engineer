---
title: "When to Use AI and System Shape Selection"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - engineering-decisions
aliases:
  - AI Architecture Selection
  - Should We Use AI
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: AI基础认知/02-工程决策/08-何时使用AI与系统形态选择.md
translation_source_hash: 3b5af256845fe0dbad06ddceb72d4e80a495fcb5b3077a22e25ffd4fca90db7a
translation_route: zh-CN/AI基础认知/02-工程决策/08-何时使用AI与系统形态选择
translation_default_route: zh-CN/AI基础认知/02-工程决策/08-何时使用AI与系统形态选择
---

# When to Use AI and System Shape Selection

> [!abstract] Core Mental Model
> - **Define verifiable business outcomes before choosing technology**: "Add an Agent" is a slogan, not a requirement. Selection only becomes rational once success criteria, forbidden actions, affected stakeholders, and error costs are written down.
> - **Autonomy is a risk-and-cost dial, not a maturity trophy**: Climb the Autonomy Ladder deliberately (read-only info → draft → action proposal → sandboxed run → low-risk auto → high-impact human decision) instead of jumping straight to unsupervised production writes.
> - **Optimize for Net Value, not leaderboard hype**: Compare quality lift over simple baselines against tail latency, engineering and ops overhead, human review time, and vendor portability.

## Problem and Intuition: Why Many Million-Dollar AI Projects Lose to a 50-Line Script

Nothing sparks executive excitement faster than a pitch like "Let's deploy a multi-agent system to screen resumes and email interview invites automatically!" or "Let's automate all 20 finance approval forms with an LLM!"

Three months into execution, teams routinely get stuck in three avoidable traps:
- **Handing deterministic logic to probabilistic models**: Checking degree requirements or verifying that invoice line items equal the subtotal takes 100%-accurate standard code; pushing it to an LLM pays API bills just to debug arithmetic hallucinations.
- **No shared definition of right vs. wrong**: When stakeholders cannot agree on what makes a "great candidate," engineers cannot build an eval set and end up tuning prompts by gut feel.
- **Jumping straight to irreversible side effects**: One misrouted rejection email or missed compliance flag creates real legal, financial, and reputational harm.

A senior AI engineer's sharpest skill is knowing **when not to use AI—and choosing the lightest system shape that gets the job done reliably**.

## Architecture and Mechanism: Five-Question Decision Tree and the Autonomy Ladder

Filter every new proposal through this decision sequence before picking frameworks or models:

```mermaid
flowchart TD
    Q0["Define Business Outcome, Baseline, Error Cost, and Affected Users"] --> Q1{"1. Can process fixes or deterministic rules solve it?"}
    Q1 -->|"Yes"| S1["Process Fix / Deterministic Code (Lowest cost, zero hallucination)"]
    Q1 -->|"No"| Q2{"2. Do we have representative samples, clear grading, and survivable errors?"}
    Q2 -->|"No"| S0["Pause AI Automation: Clarify scope, collect data, keep human fallback"]
    Q2 -->|"Yes"| Q3{"3. Is this structured numerical/tabular prediction (no open text)?"}
    Q3 -->|"Yes"| S2["Classic ML Model (Tree / Linear: millisecond latency, low spend)"]
    Q3 -->|"No"| Q4{"4. Can steps and branches be enumerated before deployment?"}
    Q4 -->|"Yes (single step)"| S3["Single LLM Call + Deterministic Schema/Evidence Verification"]
    Q4 -->|"Yes (multi-step fixed)"| S4["Fixed Workflow (Deterministic graph + bounded LLM nodes)"]
    Q4 -->|"No (runtime feedback drives path)"| S5["Guarded Agent (Least privilege + step caps + HITL approvals)"]
```

### Comparing Six System Shapes

| System Shape | Best-Fit Signal | Core Strength | Main Operational Cost |
| --- | --- | --- | --- |
| **Process Fix / No AI** | Root pain is bad forms, unclear ownership, or redundant sign-offs | Zero model maintenance or probabilistic failure | Adds no unstructured-data intelligence |
| **Deterministic Rules** | Stable conditions, clean inputs, 100% precision required | Millisecond latency, exhaustive unit tests, deterministic | Brittle on open-ended human phrasing |
| **Classic ML** | Rich tabular history for classification, scoring, or ranking | Lightweight serving, stable latency, interpretable features | Data drift and feature-pipeline maintenance |
| **Single LLM Call** | One-shot summarization, extraction, rewriting, or tagging | Fast iteration, unified interface, strong multilingual reach | Requires grounding checks, schemas, and token budgets |
| **Fixed Workflow** | Multi-step pipeline with known paths (parse → retrieve → verify → review) | Per-node permissions, easy debugging, predictable cost | Needs human fallback on unanticipated edge branches |
| **Guarded Agent** | Open exploration where tool results dictate next steps (debugging / triage) | Solves high-uncertainty, multi-step dynamic problems | Higher cost/latency variance and wider injection surface |

### The Autonomy Ladder: Open the Valve One Click at a Time

Even after selecting an LLM or workflow, **how much autonomy to grant** is a separate, decisive call. Advance one level only when live evidence proves the current level reliable and the next level's blast radius is bounded:

1. **L1 Read-Only Information**: Search, rank, and highlight verbatim source passages without making decisions.
2. **L2 Reviewable Drafts**: Produce structured drafts with exact source quotes; humans decide whether to accept, edit, or discard.
3. **L3 Action Proposals**: Suggest a concrete tool call with exact arguments and visible impact; execute only on human click.
4. **L4 Sandboxed Execution**: Execute code or tests inside ephemeral containers or feature branches with zero production blast radius.
5. **L5 Low-Risk Allowlisted Automation**: Auto-execute reversible actions under hard rate/dollar caps, idempotency keys, and live alerts.
6. **L6 High-Impact Decisions**: Medical, hiring rejection, credit, legal, or major financial actions **must retain qualified human final authority**.

## Engineering Practice: Writing an Auditable Architecture Decision Record (ADR)

Endless "workflow vs. agent" debates end in 15 minutes when teams put eight net-value dimensions into a concise, versioned Architecture Decision Record. Here is our capstone Meeting Action Item Assistant decision modeled in Python 3.12+:

```python
from dataclasses import dataclass


@dataclass(frozen=True)
class ArchitectureDecision:
    project_name: str
    selected_shape: str
    autonomy_level: str
    baseline: str
    rejected_alternatives: dict[str, str]
    non_goals: tuple[str, ...]
    exit_criteria: tuple[str, ...]


MEETING_ASSISTANT_ADR = ArchitectureDecision(
    project_name="meeting-action-item-assistant",
    selected_shape="workflow (deterministic_check -> single_llm_extract -> offset_verify -> human_review)",
    autonomy_level="L2_draft_only",
    baseline="regex_date_and_owner_keyword_extractor",
    rejected_alternatives={
        "autonomous_agent": "Steps are fixed with zero dynamic tool selection; an agent adds permission and cost overhead.",
        "rules_only": "Kept as our benchmark baseline, but misses conversational assignments and open vs. committed nuance.",
    },
    non_goals=(
        "Never auto-send emails or chat messages",
        "Never auto-create Jira or Linear issues",
        "Never guess unstated owners or missing calendar years",
    ),
    exit_criteria=(
        "Evidence offset verification failure rate exceeds 2% for two consecutive weeks",
        "Net recall lift over the regex baseline falls below 10%, failing to justify API and maintenance spend",
    ),
)
```

Notice `exit_criteria`: **documenting why you rejected an agent—and the exact threshold where you would retire AI altogether—is just as valuable as documenting why you adopted an LLM.**

## Engineering Tradeoffs and Common Pitfalls

| Evaluation Dimension | Sharp Question for Design Reviews |
| --- | --- |
| **Net Quality Lift** | How much real value does this add over a regex baseline or existing human template? |
| **Edge & Long-Tail Coverage** | How does it hold up on missing fields, code-switching, broken tables, contradictions, and attacks? |
| **Risk & Reversibility** | Who gets hurt on failure, and can mistakes be spotted and undone in under 5 minutes? |
| **Total Cost of Ownership** | Beyond token bills, have you priced data prep, eval maintenance, monitoring, security, and human review? |
| **Vendor Portability** | If the primary model raises prices, degrades, or changes terms next quarter, how fast can you swap or fall back? |

## Practice and Self-Check

Hands-on exercise: Reshape a risky stakeholder ask—"Have AI screen resumes and pick the top candidates"—by writing: (1) 5 mandatory scoping questions; (2) affected stakeholders and unacceptable legal/fairness harms; (3) a safer L2 alternative (structured summary of candidate-authorized fields with source citations, no automated scoring or rejection); and (4) recruiter verification duties and appeal paths.

Self-check questions:

1. Why is "successfully integrated an LLM" never a valid engineering acceptance criterion?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Calling an LLM is an implementation detail, not a business win—it can easily add latency, cost, and subtle failure modes without improving outcomes.
- Acceptance criteria must specify observable net gains over a baseline (such as reduced triage time, error rates below explicit caps, and 100% human approval on high-impact writes).
</details>

2. For customer email responses, why is L2 (evidence-backed drafts for human review) usually a far stronger v1 architecture than L5 (fully automatic replies)?
<details>
<summary>Show Reference Answer & Explanation</summary>

- L2 captures most of the productivity gain (cutting research and drafting time) while blocking hallucinations, unauthorized promises, and injection exploits behind human sign-off.
- Every human edit also feeds audited real-world failure leads back into your offline evaluation set, giving you empirical proof before considering narrow automation later.
</details>

3. What is the fundamental architectural difference between a fixed workflow and a guarded agent?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Who owns control flow**: In a fixed workflow, deterministic code defines the exact graph of steps and branches, while LLMs execute scoped sub-tasks inside nodes. In an agent, the model dynamically decides which tools to invoke, how many loops to run, and when to stop—demanding additional circuit breakers, loop detection, and tighter tool-level authorization.
</details>

4. Why should vendor portability enter the design conversation at kickoff instead of six months after launch?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Model ecosystems move rapidly: snapshot retirements, rate-limit changes, pricing shifts, regional compliance rules, and silent quality drift happen routinely.
- Tightly coupling business logic to proprietary state hosting or vendor-specific tool schemas makes emergency migration slow and costly. A thin provider adapter plus an independent eval suite keeps switching cheap from day one.
</details>

## Next Steps and Related Courses

- Compare production workflow and agentic orchestration patterns in [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]].
- Build auditable model-selection scorecards and Pareto analyses in [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]].
- Continue to [[ai-foundations/02-engineering-decisions/09-from-prototype-to-launch-and-exit|09 From Prototype to Launch and Exit]] to shepherd your chosen architecture through launch gates, shadow runs, monitoring, and rollback.

## References

- [Anthropic: Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OECD: Explanatory Memorandum on the Updated OECD Definition of an AI System](https://oecd.ai/en/ai-publications/explanatory-memorandum-on-the-updated-oecd-definition-of-an-ai-system)
- [NIST: AI Risk Management Framework 1.0](https://doi.org/10.6028/NIST.AI.100-1)
- [NIST: Generative AI Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
