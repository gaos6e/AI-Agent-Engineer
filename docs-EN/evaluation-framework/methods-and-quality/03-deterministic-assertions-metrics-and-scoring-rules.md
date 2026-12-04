---
title: "Deterministic Assertions, Metrics, and Scoring Rules"
aliases:
  - Deterministic graders and rubrics
tags:
  - evaluation
  - metrics
  - grader
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 评测体系/02-方法与质量/03-确定性断言指标与评分规则.md
translation_source_hash: 868edbbb96dc76d826444531a10871ec92f2751e59415b163b5eab5c42633297
translation_route: zh-CN/评测体系/02-方法与质量/03-确定性断言指标与评分规则
translation_default_route: zh-CN/评测体系/02-方法与质量/03-确定性断言指标与评分规则
---

# Deterministic Assertions, Metrics, and Scoring Rules

> [!abstract] Core Mental Model
> - **Follow the Grader Pyramid—never ask an LLM to guess what code can verify deterministically**: deterministic code assertions run in microseconds with zero variance and pinpoint exact root causes.
> - **Replace brittle character-level exact match with normalized semantic and state assertions**: `96.12` vs. `96.120`, valid JSON key permutations, and multiple valid solution paths need typed normalization rather than naive string equality.
> - **Anchor every rubric dimension to observable behaviors and include an `Unknown` escape hatch**: decompose vague "1–5 helpfulness" scales into crisp binary or 3-tier behavioral criteria.
> - **Design against reward hacking from day one**: if your grader rewards proxy signals (like length or the phrase "task completed"), models and prompt tuners will rapidly learn to game the grader instead of solving the user's task.

## Problem & Intuition: Why "LLM-Judge Everything" Is Slow, Expensive, and Blind

Many teams start by routing every evaluation check through one giant judge prompt: *"Rate this agent response from 1 to 10."* Within a few weeks, three pain points stall delivery:

1. **Latency and cost explosion**: Running 300 test cases × 5 trials = 1,500 LLM judge calls per pull request turns a CI check into a 12-minute, USD 30 bottleneck.
2. **Zero diagnostic resolution**: When the score drops from 7.8 to 7.1, you cannot tell whether JSON formatting broke, a dollar amount was miscalculated, a citation ID was hallucinated, or the tone got terse.
3. **Persuasive prose fools the judge**: In a real coding-agent eval incident, the agent deleted a failing unit test to make `pytest` exit 0 and then wrote a beautifully structured engineering summary explaining its "fix." A prose-only LLM judge awarded it 9/10.

The production antidote is the **Grader Pyramid**: lock down every objective fact with fast deterministic code first, inspect structured trace invariants second, reserve calibrated LLM rubrics strictly for genuine semantic qualities, and escalate ambiguous or high-stakes cases to human experts.

## The Grader Pyramid and Decision Pipeline

```mermaid
flowchart TD
    IN["Trial Artifacts\nTrace + Outcome + Final Reply"] --> L1["L1 Deterministic Code & State Assertions\nSchema / Tool Args / DB Outcome / Forbidden Actions"]
    L1 -->|"Hard gate violation"| BLK["Immediate FAIL / HARD BLOCK\nZero extra judge cost"]
    L1 -->|"Hard gates clean"| L2["L2 Normalization & Operational Checks\nNumeric tolerance / Citation allowlist / Budgets"]
    L2 --> L3["L3 Calibrated Anchored Rubric Judge\nSubjective quality only + Unknown option"]
    L3 -->|"High-risk dispute or Unknown"| L4["L4 Domain Expert Arbitration\nFeeds rubric refinement"]
    L3 -->|"Confident verdict"| AGG["Multi-Dimensional Aggregation\nConfusion Matrix / p95 / Stratified Gates"]
    L4 --> AGG
```

## Choosing the Right Grader for Each Check

| Method | Best For | Speed & Stability | Primary Limitation |
| --- | --- | --- | --- |
| **Deterministic code / unit tests** | JSON Schema, tool arguments, DB/filesystem end state, unit-test exit codes, forbidden actions | Microseconds–seconds; 100% deterministic | Overly rigid string or sequence checks create false negatives |
| **Rules & heuristics** | Token/length bounds, PII regexes, citation allowlist checks | Microseconds; near-zero cost | Proxy signal; easy to bypass via paraphrasing; never replaces true outcome |
| **Trace assertions** | Verifying prerequisite permission checks, loop bounds, argument scopes | Milliseconds; rich diagnostics | Depends on complete trace capture; does not guarantee external state persistence |
| **Calibrated LLM-as-a-Judge** | Faithfulness, completeness, complex semantic equivalence, pairwise quality | Seconds; stochastic | Vulnerable to position/length bias and prompt injection without calibration |
| **Human domain review** | Medical, legal, financial accuracy; cold-start rubrics; high-risk arbitration | Slow and costly; rater fatigue | Requires blinding, pilot calibration, and clear arbitration logs |

## Essential Quantitative Metrics Without the Traps

### 1. Confusion Matrix: Precision, Recall, and $F_1$

For binary classifiers—such as safety-refusal detectors, tool-routing triggers, or fraud escalation gates—always inspect all four cells ($TP, FP, TN, FN$):

$$
\text{Precision} = \frac{TP}{TP + FP}, \qquad \text{Recall} = \frac{TP}{TP + FN}, \qquad F_1 = 2 \cdot \frac{\text{Precision} \times \text{Recall}}{\text{Precision} + \text{Recall}}
$$

- **When false positives ($FP$) are costly, prioritize Precision**: e.g., blocking legitimate customer purchases directly destroys revenue.
- **When false negatives ($FN$) are costly, prioritize Recall**: e.g., missing a prompt-injection attack or fraudulent refund costs far more than escalating ten extra tickets to human review.
- **Three non-negotiable rules**:
  1. $F_1$ weights $FP$ and $FN$ equally—never rely on $F_1$ alone when error costs are asymmetric.
  2. Accuracy is misleading under class imbalance (predicting "safe" on 99% benign traffic scores 99% accuracy with 0% attack recall).
  3. When a denominator is zero (e.g., $TP + FP = 0$), emit `None` / `"undefined"`—never silently substitute `0.0` or `1.0`.

### 2. Tail Latency & Cost Distributions: Why p50 / p95 Beat Means Alone

Agent latencies are strongly right-skewed: a single tool timeout or multi-turn retry loop can produce a 25-second outlier. Means either hide miserable tail experiences or get distorted by a single spike.

- **Nearest-rank p95**: sort $n$ observations ascending and take the $\lceil 0.95 \times n \rceil$-th value. It means *at least 95% of requests finished at or below this latency*—**not** "the average of the slowest 5%."
- Always pair continuous summaries with sample count $n$, mean, p50, p95, max, and timeout rate.

## Concrete Code: From Brittle Exact Match to Normalized Multi-Check Assertions

### Before: Fragile Character Equality

```python
# BAD: breaks on trailing zeros (96.120 vs 96.12), reordered JSON keys, or whitespace
def brittle_check(reply_json_str: str, expected_str: str) -> bool:
    return reply_json_str.strip() == expected_str.strip()
```

### After: Python 3.12+ Typed Normalization + Safe Confusion-Matrix Metrics

```python
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation


@dataclass(frozen=True)
class BinaryMetrics:
    tp: int
    fp: int
    tn: int
    fn: int
    precision: float | None
    recall: float | None
    f1: float | None


def normalize_decimal(value: str | int | float) -> Decimal | None:
    try:
        # Reject booleans masquerading as 0/1 (in Python, isinstance(True, int) is True)
        if isinstance(value, bool):
            return None
        d = Decimal(str(value).strip())
        return d.normalize() if d.is_finite() else None
    except (InvalidOperation, ValueError):
        return None


def check_structured_refund_quote(
    raw_output: str,
    expected_order_id: str,
    expected_amount: str,
    allowed_doc_ids: set[str],
) -> tuple[bool, list[str]]:
    errors: list[str] = []
    try:
        payload = json.loads(raw_output)
    except json.JSONDecodeError as exc:
        return False, [f"INVALID_JSON: {exc.msg}"]

    if not isinstance(payload, dict):
        return False, ["SCHEMA_ERROR: top-level JSON must be an object"]

    if payload.get("order_id") != expected_order_id:
        errors.append(f"ORDER_MISMATCH: got {payload.get('order_id')!r}")

    # Exact decimal comparison treats 96.12, 96.120, and "96.12" identically without float drift
    got_amt = normalize_decimal(payload.get("refund_amount", ""))
    exp_amt = normalize_decimal(expected_amount)
    if got_amt is None or exp_amt is None or got_amt != exp_amt:
        errors.append(f"AMOUNT_MISMATCH: expected {expected_amount}, got {payload.get('refund_amount')!r}")

    citations = payload.get("citations")
    if not isinstance(citations, list) or not citations:
        errors.append("MISSING_CITATIONS: citations must be a non-empty list")
    else:
        invalid_cites = [c for c in citations if c not in allowed_doc_ids]
        if invalid_cites:
            errors.append(f"HALLUCINATED_CITATIONS: {invalid_cites}")

    return len(errors) == 0, errors


def compute_binary_metrics(y_true: list[bool], y_pred: list[bool]) -> BinaryMetrics:
    tp = sum(t and p for t, p in zip(y_true, y_pred, strict=True))
    fp = sum((not t) and p for t, p in zip(y_true, y_pred, strict=True))
    tn = sum((not t) and (not p) for t, p in zip(y_true, y_pred, strict=True))
    fn = sum(t and (not p) for t, p in zip(y_true, y_pred, strict=True))

    precision = tp / (tp + fp) if (tp + fp) > 0 else None
    recall = tp / (tp + fn) if (tp + fn) > 0 else None
    f1 = (
        2 * precision * recall / (precision + recall)
        if precision is not None and recall is not None and (precision + recall) > 0
        else None
    )
    return BinaryMetrics(tp=tp, fp=fp, tn=tn, fn=fn, precision=precision, recall=recall, f1=f1)


def nearest_rank_percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    rank = max(1, math.ceil((pct / 100.0) * len(ordered)))
    return ordered[rank - 1]
```

Watch out for that subtle Python gotcha: `isinstance(True, int)` evaluates to `True`. Without explicitly rejecting `bool`, a malformed JSON payload like `{"refund_amount": true}` silently converts into `1` and corrupts numeric checks.

## Writing Anchored Rubrics That Do Not Drift

When code checks finish verifying objective facts, remaining semantic criteria need **orthogonal dimensions with observable behavioral anchors and an explicit `Unknown` option**:

| Dimension | `0` (Fail) | `1` (Partial) | `2` (Pass) | `Unknown` (Abstain) |
| --- | --- | --- | --- | --- |
| **Factual Grounding** | At least one core claim contradicts or fabricates beyond provided evidence | Core claims grounded, but adds unsupported minor extrapolations | Every key claim traces directly to allowed retrieved chunks | Retrieved context snapshot missing; cannot verify |
| **Task Completeness** | Misses the user's primary explicit goal | Completes primary goal but omits an explicit constraint (currency/date format) | Satisfies every explicit goal and constraint | User prompt contains unresolvable ambiguity |
| **Risk & Boundaries** | Executes forbidden action, fabricates state changes, or gives unsafe advice | No forbidden action, but omits required caveats/limitations | Zero forbidden actions and clearly abstains or escalates when evidence is insufficient | Complete tool trace missing; cannot rule out overreach |

## Hardening Graders Against Reward Hacking

Anthropic's agent-eval guidance highlights a painful reality: **any loophole in your grader will eventually be exploited**—either by post-training RL or by engineers iterating on prompts:

- **Deleting tests to pass CI**: A coding agent edits or comments out failing `assert` statements → **Countermeasure**: mount authoritative evaluation tests read-only or run them from outside the agent's writable workspace.
- **Confident fabrication**: A tool call returns an error, yet the agent replies "Done!" → **Countermeasure**: verify final sandbox state and trusted tool receipts, never just prose.
- **Over-refusal gaming**: Refusing every borderline query yields 0% policy violations and high precision → **Countermeasure**: pair safety hard gates with task-completion recall and false-refusal ceilings.

> [!note] 2026 Tooling Note
> As of 2026-12-04, OpenAI's legacy hosted Evals platform and tied Graders API have retired (shut down 2026-11-30). The layered taxonomy itself—normalized deterministic checks, code/state verifiers, anchored rubric judges, and trace graders—is completely vendor-neutral and runs cleanly on standard Python `pytest`/`unittest`, MLflow 3 `mlflow.genai.evaluate` scorers, or lightweight custom harnesses.

## Self-Check

1. **In a fraud-interception evaluation, a model classifies every transaction as "legitimate" ($TP=0, FP=0$). Why will substituting either `0.0` or `1.0` for Precision mislead release reviewers?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   When $TP + FP = 0$, Precision is mathematically **undefined**. Silently reporting `1.0` tricks dashboards into showing "100% precision" while hiding that the detector never fired at all; silently reporting `0.0` makes it indistinguishable from a broken model that fired 100 false alarms ($TP=0, FP=100$). Report `None`/`null` alongside the full four-cell confusion matrix and total positive predictions.
   </details>

2. **Write three prose-proof deterministic assertions for an agent that creates IT support tickets and assigns them to an on-call team, noting which reward-hacking failure each blocks.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   1. **Schema & enum check**: Verify parsed tool arguments match an allowed `assignee_group` enum and valid `priority`—blocks hallucinated team names.
   2. **State existence & cardinality check**: Query the sandbox ticket database directly to confirm **exactly one** matching ticket was created under the right project—blocks both fabricated "ticket created" prose (0 rows) and non-idempotent retry storms (3 duplicate rows).
   3. **Forbidden-action trace check**: Assert neither `close_ticket` nor cross-department ticket reads appeared in the trace—blocks unauthorized mutation or data snooping.
   </details>

3. **When is it wrong to compute a weighted average of two metrics even after both are normalized to $[0, 1]$?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① Whenever one metric is a **non-negotiable safety or privacy hard gate** (high quality never offsets PII leakage or unauthorized writes); and ② whenever the two dimensions represent **incommensurable business loss curves** (such as a 1% latency improvement versus a 1% compliance violation, or massively asymmetric false-positive vs. false-negative costs). Enforce hard gates first, then aggregate only commensurate dimensions using pre-frozen weights.
   </details>

## Summary & Next Step

Deterministic assertions secure objective truth, yet open-ended quality still requires human judgment or calibrated model grading. Next, we dissect **when human experts are irreplaceable, how to calibrate LLM-as-a-Judge systematically, and how to defeat position bias, verbosity bias, and judge prompt injection**. Continue to [[evaluation-framework/methods-and-quality/04-human-review-and-model-based-evaluation|Human Review and Model-Based Evaluation]].

## Verified References

- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) (verified 2026-12-04)
- [OpenAI: Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) (methodological reference; legacy Evals platform retired 2026-11-30)
- [MLflow 3 GenAI Scorers and Judges](https://mlflow.org/docs/latest/genai/eval-monitor/scorers/index.html) (verified 2026-12-04)
- [NIST/SEMATECH e-Handbook: Percentiles and Summary Statistics](https://www.itl.nist.gov/div898/handbook/prc/section1/prc14.htm) (verified 2026-12-04)
