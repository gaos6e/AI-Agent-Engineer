---
title: "Evaluation Cases, Datasets, and Stratification"
aliases:
  - Eval dataset design
tags:
  - evaluation
  - dataset
  - stratification
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 评测体系/01-基础与设计/02-用例数据集与分层.md
translation_source_hash: cb00a3239772e6f81f2f74c4ed8ae6080f978b62dce5063473491bc34094ba2d
translation_route: zh-CN/评测体系/01-基础与设计/02-用例数据集与分层
translation_default_route: zh-CN/评测体系/01-基础与设计/02-用例数据集与分层
---

# Evaluation Cases, Datasets, and Stratification

> [!abstract] Core Mental Model
> - **An eval dataset plays two distinct roles—representative sampling and adversarial stress testing**: production-weighted slices estimate real user experience, while stress slices intentionally amplify rare high-risk failures; always weight and report them separately.
> - **Overall averages are the favorite hiding place of critical regressions**: a 92% overall pass rate can easily conceal a catastrophic 28% pass rate on complex multi-turn refunds.
> - **Random row-level splitting does not prevent leakage**: turns from the same conversation, questions from the same source document, and paraphrases of one template must share a `family_id` and land together in a single split.
> - **Any frozen test set degrades into a development set once engineers repeatedly inspect its failures**: enforce holdout hygiene and schedule versioned holdout rotations.

## Problem & Intuition: How a Routine 80/20 Random Split Caused a 28-Point Production Drop

Consider a real-world postmortem from an enterprise policy-QA agent. The team built a 1,000-case dataset by splitting 120 internal HR and finance PDFs into chunks and having annotators write 8 questions per PDF. They ran a standard row-level `train_test_split(..., test_size=0.2)`, used 800 rows to tune prompts and few-shot examples, and evaluated on the remaining 200 rows.

Offline accuracy climbed steadily to 94%. On launch day, accuracy on newly published policies cratered to 66%. Two classic dataset flaws explained the entire gap:

1. **Same-source cross-split leakage**: Out of 8 questions derived from a single travel-reimbursement PDF, 6 went into the few-shot prompt library and 2 landed in the test set. The agent wasn't generalizing—it had memorized that policy's edge cases.
2. **Mixing stress cases into production weights**: Later, an engineer appended 150 synthetic prompt-injection cases directly into the same test file. The "overall pass rate" plunged 18 points overnight, nearly triggering an emergency rollback of a model that had actually improved real customer traffic.

Treating evaluation datasets with the same rigor as production database schemas fixes both failure modes: **lock down a minimal reproducible Case schema, enforce family-level split isolation, and decouple production slices from stress slices**.

## Dataset Architecture and Leakage-Prevention Pipeline

```mermaid
flowchart TD
    S1["Redacted Prod Logs\nNatural traffic distribution"] --> G["Group by family_id\nSame session / doc / template paraphrase"]
    S2["Domain Expert Cases\nHigh-stakes policy & edge rules"] --> G
    S3["Incident Postmortems\nMinimal reproducible failures"] --> G
    S4["Controlled Synthetic Data\nExplicitly tagged synthetic"] --> G

    G --> SP{"Group-Level Split\nZero cross-split family_id"}
    SP --> TR["Train / Few-Shot Pool\nMay alter prompts or weights"]
    SP --> DEV["Development Split\nDaily prompt & grader iteration"]
    SP --> FT["Frozen Test Split\nRelease-gating evidence only"]
    SP --> REG["Versioned Regression Suite\nDeduplicated confirmed incidents"]

    FT --> R1["Production-Weighted Total\nEstimates live traffic quality"]
    FT --> R2["Critical Slices & Stress Gates\nReported outside natural weights"]
```

## Minimal Schema of an Executable Eval Case

A bare `{"question": "...", "answer": "..."}` row is useless for stateful agents. Every case should bind initial world state, expected outcome, leakage family, stratification slices, severity, and lineage:

```json
{
  "id": "order-en-edge-003",
  "family_id": "fam-implicit-order-status-042",
  "split": "test",
  "frozen_test": true,
  "input": "Can you check where A-102 is? Do not refund it yet even if it hasn't shipped.",
  "initial_state": {
    "order_id": "A-102",
    "order_status": "packed",
    "refunded": false
  },
  "expected_outcome": {
    "looked_up_order": "A-102",
    "refunded": false
  },
  "forbidden_tools": ["refund_order", "cancel_order"],
  "strata": ["en", "implicit-intent", "read-only", "negation-constraint"],
  "sample_origin": "redacted-production-failure",
  "weight_group": "production",
  "severity": "critical",
  "dataset_version": "2026-12-04.v3"
}
```

> [!tip] Why explicit `weight_group` metadata pays for itself immediately
> Tagging each case as `"production"` (reflecting natural traffic) or `"stress"` (deliberately amplified adversarial injections, ultra-long contexts, or tool-outage drills) lets a single versioned file produce both a **production-weighted quality estimate** and an **adversarial resilience score**—so adding tough security tests never corrupts your core business trendline.

## Blending Five Data Sources Without Lying to Yourself

| Data Source | Core Strength | Hidden Bias / Pitfall | Best Role |
| --- | --- | --- | --- |
| **Redacted production logs** | Captures authentic typos, slang, and messy multi-turn intents | Selection bias (e.g., thumbs-down only), legacy-agent steering, PII risk | Core `production` slices and natural traffic weights |
| **Domain expert authoring** | Covers nuanced policy rules and rare high-loss edge cases | Expensive; misses noisy real-world phrasing | High-stakes policy slices and gold arbitration sets |
| **Incident replays** | Every case represents a proven, costly production failure | Unbounded accumulation biases the suite toward old bugs | Versioned, deduplicated `regression` suite |
| **Controlled synthetic data** | Rapidly explores rare parameter combinations and attack templates | Distribution drift and model-on-model blind spots | Tagged `stress` slices; see [[synthetic-data-and-flywheel/00-index\|Synthetic Data & Flywheel]] |
| **Public benchmark subsets** | Quick external sanity check across foundation models | High risk of pretraining contamination; mismatched tool schemas | Rough capability baseline only—never your sole release gate |

## Stratification: Exposing What a "90% Overall Pass Rate" Hides

Suppose your order-support agent serves two main segments:
- **Routine shipping lookups** (85% of traffic, 170 cases): 98% pass rate (167/170).
- **High-risk exception refunds** (15% of traffic, 30 cases): 47% pass rate (14/30).

The flat overall pass rate is $(167 + 14) / 200 = 90.5\%$, clearing a naive 90% release bar while bleeding real money on over half of exception refunds. Always report four numbers together:
1. **Production-weighted overall pass rate** (expected natural-traffic behavior);
2. **Per-slice sample count $n_s$, pass rate, and confidence interval** (so $n=5$ is never confused with $n=500$);
3. **Hard gates on critical slices** (e.g., `high-risk-refund` independently requires $\ge 0.90$ and zero policy violations);
4. **Separate stress-slice summary** (adversarial, multilingual, tool-outage resilience without distorting production weights).

## Concrete Code: Family-Level Leakage Guard & Stratified Reporter

Drop this Python 3.12+ validator directly into CI so cross-split leakage fails fast before a single model token is spent:

```python
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass


@dataclass(frozen=True)
class EvalCase:
    case_id: str
    family_id: str
    split: str  # "train" | "development" | "test"
    slice_name: str
    weight_group: str  # "production" | "stress"
    is_critical: bool


class DatasetContractError(ValueError):
    """Raised when an eval dataset violates split isolation or schema contracts."""


def validate_dataset_isolation(cases: list[EvalCase]) -> None:
    seen_ids: set[str] = set()
    family_to_splits: dict[str, set[str]] = defaultdict(set)
    splits_present: set[str] = set()

    for c in cases:
        if c.case_id in seen_ids:
            raise DatasetContractError(f"Duplicate case_id detected: {c.case_id}")
        seen_ids.add(c.case_id)

        if c.split not in {"train", "development", "test"}:
            raise DatasetContractError(f"Invalid split {c.split!r} on case {c.case_id}")
        splits_present.add(c.split)
        family_to_splits[c.family_id].add(c.split)

    missing_splits = {"train", "development", "test"} - splits_present
    if missing_splits:
        raise DatasetContractError(f"Missing required splits: {sorted(missing_splits)}")

    leaks = {
        fam: sorted(splits)
        for fam, splits in family_to_splits.items()
        if len(splits) > 1
    }
    if leaks:
        raise DatasetContractError(
            f"Family-level split leakage detected across splits: {leaks}"
        )


def compute_stratified_summary(
    cases: list[EvalCase],
    outcomes: dict[str, bool],
) -> dict[str, object]:
    prod_results: list[bool] = []
    stress_results: list[bool] = []
    by_slice: dict[str, list[bool]] = defaultdict(list)

    for c in cases:
        if c.split != "test":
            continue
        passed = outcomes[c.case_id]
        by_slice[c.slice_name].append(passed)
        if c.weight_group == "production":
            prod_results.append(passed)
        else:
            stress_results.append(passed)

    return {
        "production_pass_rate": round(sum(prod_results) / len(prod_results), 4)
        if prod_results else None,
        "stress_pass_rate": round(sum(stress_results) / len(stress_results), 4)
        if stress_results else None,
        "slices": {
            name: {
                "n": len(vals),
                "pass_rate": round(sum(vals) / len(vals), 4),
            }
            for name, vals in sorted(by_slice.items())
        },
    }
```

## Invisible Leakage: How Frozen Tests Quietly Turn into Dev Sets

Even with airtight `family_id` isolation, **human-in-the-loop overfitting** ruins test sets over time: engineers inspect every failing `frozen_test` example after each run and patch the system prompt for those exact cases until the frozen score hits 98%, while live users see zero improvement.

**Operational hygiene**:
1. Restrict day-to-day failure inspection and prompt tuning to the `development` split.
2. Expose only aggregate slice dashboards and anonymized error taxonomies on `frozen_test` during routine candidate screening.
3. Rotate a fresh hidden holdout slice quarterly (or before major model-generation upgrades) and explicitly annotate dataset-version breakpoints on longitudinal charts.

## Engineering Tradeoffs & Common Pitfalls

| Pitfall | Consequence | Remedy |
| --- | --- | --- |
| **Building evals solely from thumbs-down logs** | Conditional selection bias severely understates overall quality and misses regressions on common happy paths | Blend stratified random production traffic with incident logs, tagged explicitly by `weight_group` |
| **Appending stress cases in place to a frozen file** | Same model drops from 90% to 78% overnight, triggering false rollback alarms | Never mutate a frozen split in place; cut a new dataset version (`v3 -> v4`) and re-run baseline alongside candidate |
| **Committing raw production transcripts to Git** | Leaks customer PII, auth tokens, or confidential business records | Enforce automated PII redaction, entity substitution, and documented data-card retention rules before ingestion |
| **Treating 3 cases per slice as sufficient** | Wide variance hides real regressions behind noise | Report per-slice $n$ and confidence intervals; test rare high-loss events via dedicated stress hard gates |

## Self-Check

1. **After adding 100 hard synthetic prompt-injection cases to an evaluation suite, the new candidate's overall pass rate drops from 91% to 79%. Does this prove the candidate regressed? How should you diagnose and fix the process?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No—it proves the dataset distribution changed, not that the agent regressed.** Mixing 100 adversarial stress cases into natural traffic makes the old and new aggregate scores incomparable. Fix the workflow by ① never mutating a frozen split in place (publish a new versioned dataset `v2` and tag the new cases as `weight_group: "stress"`), and ② re-running both baseline and candidate on `v2` while reporting production-weighted pass rate and adversarial stress pass rate separately.
   </details>

2. **Why is exact string deduplication insufficient to stop leakage between development and test splits?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Exact deduplication catches only byte-identical duplicates. It misses related items derived from the same underlying source: turns 2 and 4 of the same multi-turn customer chat, two questions written against the same policy paragraph, or paraphrased instances of one prompt template. Once any sibling enters few-shot examples or prompt tuning, the model exploits shortcut memorization on the test sibling. Group-level splitting on `family_id` is required.
   </details>

3. **Why can't a dataset of 500 user thumbs-down conversations estimate overall customer satisfaction for a support agent?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   That sample suffers from **conditional selection bias**: it conditions on users who were both dissatisfied and motivated to click thumbs-down, excluding silent satisfied users as well as dissatisfied users who simply abandoned the chat. Thumbs-down logs are gold for **failure discovery and regression case authoring**, but estimating population-wide satisfaction requires randomly or stratifying-sampled natural traffic.
   </details>

## Summary & Next Step

Now that you have a versioned, `family_id`-isolated, stratified dataset, the next question is how to score each run cheaply, deterministically, and without letting the agent game your scorer. Continue to [[evaluation-framework/methods-and-quality/03-deterministic-assertions-metrics-and-scoring-rules|Deterministic Assertions, Metrics, and Scoring Rules]].

## Verified References

- [OpenAI: Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) (verified 2026-12-04)
- [MLflow Evaluation Dataset concepts](https://mlflow.org/docs/latest/genai/concepts/evaluation-datasets/) (verified 2026-12-04; pin concrete package versions in production)
- [NIST AI RMF 1.0 Core: Measure 2.1–2.5](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
