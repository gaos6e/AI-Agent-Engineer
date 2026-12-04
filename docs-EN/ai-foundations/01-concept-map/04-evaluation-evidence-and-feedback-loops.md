---
title: "Evaluation Evidence and Feedback Loops"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - evaluation
aliases:
  - AI Evaluation Evidence Primer
  - Feedback Loops Primer
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: AI基础认知/01-概念地图/04-评测证据与反馈闭环.md
translation_source_hash: 553d129a141708c403968533af177e6cdf701f054eaaa652ad0c891dd47d82b4
translation_route: zh-CN/AI基础认知/01-概念地图/04-评测证据与反馈闭环
translation_default_route: zh-CN/AI基础认知/01-概念地图/04-评测证据与反馈闭环
---

# Evaluation Evidence and Feedback Loops

> [!abstract] Core Mental Model
> - **Evaluation without a baseline and pre-committed gates is theater**: Define your baseline, minimum quality bar, and zero-tolerance red lines *before* running experiments so you never cherry-pick flattering numbers after the fact.
> - **Keep three metric tiers distinct**: Component metrics (Recall / JSON validity) → task metrics (end-to-end grounded accuracy) → system business outcomes (user completion, human rework, safety incidents) must be tracked and traced separately.
> - **User clicks are not ground truth, and LLM-as-a-Judge is not an unbiased oracle**: Both live feedback and model judges carry systematic biases; calibrate them with human blind review and locked regression suites before updating production behavior.

## Problem and Intuition: Why a "+12% Eval Win" Doubled Customer Complaints

A SaaS knowledge-base team shipped an ambitious upgrade: expanding retrieval from Top-3 to Top-15 passages and instructing the model to "provide thorough, comprehensive answers." Offline metrics looked sensational—retrieval Recall@15 jumped 12%, and an LLM-as-a-Judge rated "answer completeness" at 4.6/5.0 (up from 3.9).

Three days after 100% rollout, support leadership forced an emergency rollback:
- Packing 15 chunks into context blended superseded pricing policies with current ones, and the model dutifully included deprecated prices to sound "thorough";
- Mean latency tripled from 1.8 seconds to 5.4 seconds while per-request token cost tripled;
- The LLM judge exhibited classic **verbosity bias**—rewarding longer, nicely formatted answers without verifying whether the cited prices were even still active.

The takeaway is sharp: **evaluation is not collecting one reassuring number; it is assembling a layered, bias-aware evidence chain anchored to real business risk and value.**

## Architecture and Mechanism: Three Metric Tiers and Five Evidence Sources

```mermaid
flowchart TB
    GOAL["Business Goal, Affected Stakeholders, and Risk Tolerance"] --> BASE["Pre-Commit Baseline (Rules / Human / Prior Version) and Launch Gates"]
    BASE --> CAND["Pin Candidate System Bundle (Model + Prompt + Index + Tools + Code)"]

    subgraph EV["Five Complementary Evidence Layers"]
        E1["1. Deterministic Unit Tests (Schema / AuthZ / Edge Bounds)"]
        E2["2. Frozen Offline Eval Set (Quality / Safety / Risk Slices)"]
        E3["3. Expert & Human Blind Review (Rubric Consistency)"]
        E4["4. Shadow Mode & Guarded Canary Rollout"]
        E5["5. Production Telemetry & Incident Signals"]
    end

    CAND --> E1 --> E2 --> E3
    E3 -->|"Passes Offline Gates"| E4 --> E5
    E5 --> AUDIT["Human Review, Redaction, and Root-Cause Attribution"]
    AUDIT -->|"Promote Verified Regression Cases and Fix Root Cause"| CAND
```

### 1. Separating Three Layers of Objectives

| Evaluation Tier | Representative Metrics | Question Answered | Blind Spot If Viewed Alone |
| --- | --- | --- | --- |
| **Component / Model Metrics** | Classifier F1, Retrieval Recall@k, JSON Schema pass rate, tool-argument validity | Did this specific module improve? Is retrieval or generation broken? | Local gains can bloat context or mislead downstream generation |
| **Task-Level Metrics** | Action-item completeness, verbatim citation verification, Pass@k / Pass^k completion | Does the end-to-end AI flow solve representative offline cases? | Misses live user behavior, UI friction, and real dependency outages |
| **System Business Outcomes** | First-contact resolution, human override rate, P95 latency, unit cost, incidents | Does deploying this deliver positive net value at acceptable risk? | Lagging signal; cannot substitute for pre-launch safety gates |

### 2. Five Evidence Types and Their Blind Spots

No single check catches every failure. Mature teams combine five complementary sources:

| Evidence Type | Best at Catching | Core Blind Spot |
| --- | --- | --- |
| **Deterministic Unit Tests** | JSON parse errors, invalid ranges, empty-input crashes, ACL blocks, broken offsets | Cannot judge open-ended semantic accuracy |
| **Frozen Offline Eval Set** | Regressions across releases, slice degradation, multi-trial variance, prompt injection | Historical snapshot; lags emerging live phrasing |
| **Expert / Human Blind Review** | Subtle factual errors, context ambiguity, implicit harm, real usefulness | Expensive, slow, and prone to rater drift without rubrics |
| **Shadow Mode / Canary** | Messy live formatting, concurrency bottlenecks, rate limits, output deltas vs. live | Limited initial volume; still requires data authorization and redaction |
| **Production Monitoring** | Distribution drift, silent vendor changes, novel abuse, long-tail bugs | Observes only instrumented signals; silent hallucinations slip past |

**What is Shadow Mode?** The candidate system asynchronously processes real (or near-real) traffic and logs its outputs, **without showing results to users or executing external writes**. Engineers compare candidate logs side by side against the current production path. Shadow mode eliminates direct user-facing side effects, yet still processes real data—so data authorization, redaction, and retention limits still apply.

### 3. Designing Reproducible Human Rubrics and Calibrating LLM-as-a-Judge

Open-ended text cannot be graded by naive string equality. Write explicit **grading rubrics**:
- **Specify the unit of grading**: Score atomic factual claims and individual tool steps rather than holistic paragraphs whenever possible.
- **Prefer binary checks with concrete anchors**: Instead of vague `1–5` scales, use verifiable binary criteria (e.g., "Every extracted item maps verbatim to the source transcript: yes/no"; "No unstated owner or date invented: yes/no").
- **Blind candidates and check agreement**: Hide system names, randomize pairwise presentation order, run dual independent ratings on a sample to measure inter-rater agreement (e.g., Cohen's kappa), and escalate disagreements to domain experts.

**LLM-as-a-Judge** scales preliminary screening effectively, provided you defend against its three well-documented biases: **verbosity bias** (favoring longer outputs), **position bias** (favoring the first or last option in pairwise checks), and **self-preference** (favoring phrasing from the same model family). Calibrate model judges regularly against human-labeled gold samples, swap pairwise order, and pin the judge model snapshot and prompt version.

## Engineering Practice: Single-Variable Attribution and Audited Feedback Triage

Teams lose weeks when they swap a model, rewrite a prompt, and change retrieval chunk sizes in the same pull request—nobody knows what actually helped or hurt. Version-pin every component in a run fingerprint, and gate live user feedback before letting it touch datasets:

```python
from dataclasses import dataclass
from typing import Literal

FeedbackStatus = Literal["raw_signal", "verified_regression_case", "discarded_noise"]


@dataclass(frozen=True)
class EvalRunFingerprint:
    run_id: str
    model_id: str
    prompt_version: str
    retriever_version: str
    eval_dataset_version: str
    baseline_run_id: str


@dataclass(frozen=True)
class OnlineFeedbackEvent:
    event_id: str
    user_clicked_thumbs_up: bool
    human_edited_output: bool
    evidence_verified: bool
    contains_pii_redacted: bool


def triage_feedback_for_dataset(event: OnlineFeedbackEvent) -> FeedbackStatus:
    """Live clicks and edits are leads, not ground truth—redact and audit first."""
    if not event.contains_pii_redacted:
        return "discarded_noise"  # Unredacted user data must never enter offline eval pools

    # Thumbs-up on an ungrounded output: classic automation-bias false positive
    if event.user_clicked_thumbs_up and not event.evidence_verified:
        return "verified_regression_case"

    # Substantial human rewrite of an AI draft: high-signal negative lead
    if event.human_edited_output:
        return "verified_regression_case"

    return "raw_signal"
```

Notice the subtle production insight in that triage logic: **a user thumbs-up does not prove correctness.** Busy reviewers routinely click "accept" on fluent, well-formatted drafts without checking source facts (**automation bias**), only discovering errors days later during audits or customer escalations. Treating raw click acceptance as ground-truth accuracy steers iterations off a cliff.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Operational Risk | Better Engineering Practice |
| --- | --- | --- |
| "Run the experiment first, pick the best-looking metrics afterward" | Confirmation bias hides high-risk slice failures | Freeze baselines, metrics, and release thresholds prior to running |
| "Rank candidates by one weighted composite score" | Single score conceals tail latency, cost spikes, or safety regressions | Report quality slices, failure breakdown, P95 latency, and unit cost side by side |
| "Zero complaints means zero bugs" | Silent hallucinations go unreported when users cannot verify sources | Run periodic blind audits, deterministic runtime checks, and easy dispute channels |
| "Feed raw failure logs straight into fine-tuning" | Injects PII, noisy labels, and selection bias into weights | Redact → attribute root cause → human review → verify against holdout regressions |

## Practice and Self-Check

Hands-on exercise: Design an evaluation plan for an internal expense-policy Q&A assistant. Specify 1 non-AI baseline, 2 metrics per tier (component/task/business), 5 test slices, 2 launch-blocking thresholds, and 2 post-launch rollback triggers.

Self-check questions:

1. How can improving retrieval Recall@10 cause end-to-end user task completion to drop?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Stuffing more candidate chunks into the context to chase Recall@10 pulls in weakly relevant text, superseded policy versions, and contradictory clauses.
- That raises input token cost and time-to-first-token while diluting model attention (Lost in the Middle) and tempting the model to cite outdated rules, hurting end-to-end accuracy.
</details>

2. Why must launch thresholds be declared *before* inspecting evaluation results?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Setting thresholds after seeing scores invites confirmation bias: teams naturally draw the bar just below whatever score they achieved or drop "inconvenient" hard slices.
- Pre-committed gates anchor release decisions to real operational consequences (false-negative harm vs. human review load) and keep sign-off auditable.
</details>

3. What risks does Shadow Mode uncover, and what does it *not* solve?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Uncovers**: messy real-world inputs, live concurrency latency, rate-limit behavior, dependency timeouts, and exact output differences versus the incumbent flow.
- **Does not solve**: how real humans interact with the UI (such as automation bias or follow-up queries); additionally, shadow mode still ingests real data and therefore still requires authorization, redaction, and retention controls.
</details>

4. Why can't you trust raw LLM-as-a-Judge scores blindly? Name two known judge biases and how to mitigate them.
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Known biases**: verbosity bias (preferring longer formatted answers), position bias (favoring the first or last candidate in pairwise grading), and self-preference (favoring stylistic patterns from the same model family).
- **Mitigations**: grade via fine-grained binary rubrics, swap pairwise presentation orders and require consistency, pin the judge model and prompt version, and regularly calibrate agreement against dual-blind human gold sets.
</details>

## Next Steps and Related Courses

- Master Pass@k / Pass^k metrics, statistical significance, and CI eval pipelines in [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]].
- Instrument live traces, token budgets, and anomaly alerts in [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]].
- Continue to [[ai-foundations/01-concept-map/05-how-llms-generate-answers|05 How LLMs Generate Answers]] to build concrete intuition for tokenization, attention, decoding, and test-time reasoning compute.

## References

- [NIST: AI Risk Management Framework 1.0](https://doi.org/10.6028/NIST.AI.100-1)
- [NIST: Generative AI Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
- [Zheng et al.: Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena](https://arxiv.org/abs/2306.05685)
- [Sculley et al.: Hidden Technical Debt in Machine Learning Systems](https://papers.nips.cc/paper/5656-hidden-technical-debt-in-machine-learning-systems)
