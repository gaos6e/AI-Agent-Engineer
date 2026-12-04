---
title: "High-Quality Data Annotation and Golden Eval Sets: Guidelines, Cohen's Kappa, and Adjudication"
tags:
  - ai-agent-engineer
  - data-engineering
  - data-annotation
  - cohens-kappa
  - golden-dataset
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据工程与文档解析/05-高质量数据标注与黄金评测集建设.md
translation_source_hash: a668772fc740f54d6672387cb1de99704e187f810457de3d032a061e59c4caca
translation_route: zh-CN/数据工程与文档解析/05-高质量数据标注与黄金评测集建设
translation_default_route: zh-CN/数据工程与文档解析/05-高质量数据标注与黄金评测集建设
---

# High-Quality Data Annotation and Golden Eval Sets: Guidelines, Cohen's Kappa, and Adjudication

> [!abstract] Core Mental Model
> - **Without a high-agreement golden evaluation set, every RAG tweak and fine-tune flies blind**: If two domain experts cannot agree on whether a retrieved passage answers a question, optimizing retrievers or LLM-as-a-Judge against those labels simply fits noise.
> - **Raw percent agreement lies under class imbalance—always measure chance-corrected agreement**: When 90% of items are negative, two annotators guessing blindly achieve >81% raw agreement. **Cohen's Kappa ($\kappa$)** and **Krippendorff's Alpha ($\alpha$)** measure whether your annotation guidelines actually work.
> - **Annotation guidelines are living engineering specs, never one-off docs**: Run a closed loop—double-blind pilot -> measure $\kappa$ -> adjudicate disagreements -> add boundary counterexamples -> freeze versioned golden sets.

## 1. The Problem & Intuition: "88% Annotator Agreement—Why Did Production Accuracy Drop?"

A support-RAG team hired four annotators to label 1,500 `(query, passage, relevant 0/1)` pairs in a week. The PM proudly reported "88% pairwise agreement!" Engineering tuned retrieval up to 94% recall on that dataset—and live user satisfaction dropped.

Opening the spreadsheet revealed why:
1. **92%** of the 1,500 rows were obvious negatives. Even two annotators labeling randomly at 92%/8% margins agree by pure chance $0.92^2 + 0.08^2 = 85.28\%$ of the time! Stripping out chance agreement exposed a dismal **Cohen's Kappa of 0.18**—on the critical 8% positive slice, annotators were basically flipping coins.
2. Why? The guideline said only "mark 1 if relevant, 0 otherwise." Faced with passages mentioning the product name without the numeric fee—or superseded 2024 policies—Annotator A marked `1` while Annotator B marked `0`.

**Key insight: 90% of inter-annotator disagreement is not lazy annotators—it is underspecified engineering guidelines missing concrete boundary rules.**

## 2. Closed-Loop Golden Set Engineering Workflow

```mermaid
flowchart LR
    Sample["1. Stratified Sampling\n(Head Queries + Long Tail + Unanswerable / Denied Cases)"] --> Guide["2. Operational Guidelines v1\n(Rubric + Positives + Boundary Counterexamples + Anchors)"]
    Guide --> Pilot["3. Double-Blind Pilot\n(50-100 Items, >=2 Independent Annotators)"]
    Pilot --> IAA["4. Agreement Check (IAA)\n(Cohen's Kappa / Krippendorff's Alpha)"]
    IAA -- "Kappa < 0.70 (Ambiguous Spec!)" --> Adj["5. Adjudication & Spec Revision\n(Inspect Confusion Matrix -> Add Counterexamples -> v2)"]
    Adj --> Pilot
    IAA -- "Kappa >= 0.75 (Ready)" --> Scale["6. Full Labeling + 10% Gold Honeypots"]
    Scale --> Freeze["7. Freeze Versioned Golden Set\n(dataset_sha256 + Strict Dev/Test Split)"]
```

### Step 1: Stratified Sampling (Never Cherry-Pick Easy Head Queries)

A tight, disciplined golden set of 150–300 items beats 5,000 noisy auto-generated questions. Stratify explicitly across real failure modes:
- **Single-hop factual lookup (~35%)**: Exact error codes, table values, policy thresholds.
- **Multi-hop synthesis (~25%)**: Facts distributed across multiple sections or parent-child chunks.
- **Temporal / version supersession (~15%)**: Confirm retrieval surfaces the active revision rather than stale drafts.
- **Unanswerable & ACL-denied abstention (~15%–20%)**: Queries with zero authorized evidence—measuring honest abstention and zero leakage.
- **Adversarial & messy inputs (~10%)**: Typos, paraphrases, bilingual terms, and prompt-injection decoys.

### Step 2: Operational Guidelines & Strategy-Agnostic Evidence Anchors

Replace vague adjectives ("helpful and accurate") with testable decision rubrics and explicit boundary counterexamples for graded relevance (`0`–`3`):

| Grade | Operational Criterion | Boundary Counterexample Rule |
| --- | --- | --- |
| **3 (Complete Direct Evidence)** | Passage alone completely and unambiguously answers the query from an active revision | A table row missing its header so column meaning is ambiguous **cannot score 3** |
| **2 (Essential Partial Evidence)** | Supplies a required hop or core figure while missing conditions/exceptions | Background intros mentioning only the entity name **cannot score 2** |
| **1 (Weak Topical Context)** | Same topic domain, provides context, does not answer the question | Superseded historical revisions score at most 1 (or 0) unless history is explicitly asked |
| **0 (Irrelevant / Forbidden)** | Unrelated, homonym confusion, or unauthorized for the caller's ACL | High-overlap unauthorized docs go into `must_not_return`, never `qrels` |

**Anchor evidence to `(element_id, exact_quote)` instead of `chunk_id`** (demonstrated in [[knowledge-base-and-retrieval/examples/chunking/queries.json|Chunking Lab Queries]]). `chunk_id` breaks the moment you change chunk size or overlap; source-anchored `(element_id, quote)` labels survive every chunking experiment for years.

### Step 3: Measuring Chance-Corrected Agreement

For two independent annotators on categorical labels, **Cohen's Kappa ($\kappa$)** is:

$$\kappa = \frac{p_o - p_e}{1 - p_e}$$

where $p_o$ is observed agreement and $p_e = \sum_c P(\text{A}=c) P(\text{B}=c)$ is expected chance agreement from marginal distributions.
- For **ordered scales** (`0 / 1 / 2 / 3`), pair unweighted $\kappa$ with **Quadratic Weighted Kappa (QWK)**, which penalizes `3` vs. `0` nine times harder than `3` vs. `2`.
- For **3+ annotators or incomplete overlap**, use **Krippendorff's Alpha ($\alpha$)**.

Practical engineering gates:
- $\kappa < 0.40$: **Stop immediately** and rewrite the guidelines.
- $0.40 \le \kappa < 0.65$: Inspect top confusion pairs, add counterexamples, re-pilot.
- $0.65 \le \kappa < 0.80$: Solid for iterative retrieval/QA evals; double-review high-stakes slices.
- $\kappa \ge 0.80$: Release-gate quality suitable for calibrating LLM-as-a-Judge (see [[evaluation-framework/00-index|Evaluation Framework]] and [[benchmark-design/00-index|Benchmark Design]]).

## 3. Code Practice: Computing Cohen's Kappa, QWK, and Disagreement Matrices

```python
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import Sequence


@dataclass(frozen=True)
class AgreementReport:
    sample_count: int
    raw_agreement: float
    expected_chance: float
    cohens_kappa: float
    quadratic_weighted_kappa: float | None
    top_disagreements: tuple[tuple[tuple[object, object], int], ...]


def compute_cohens_kappa(
    annotator_a: Sequence[int | str],
    annotator_b: Sequence[int | str],
    *,
    ordinal_levels: Sequence[int] | None = None,
) -> AgreementReport:
    """Compute raw agreement, Cohen's Kappa, optional Quadratic Weighted Kappa, and top conflicts."""
    if len(annotator_a) != len(annotator_b) or not annotator_a:
        raise ValueError("annotator sequences must be non-empty and equal length")

    n = len(annotator_a)
    labels = sorted(set(annotator_a) | set(annotator_b))
    count_a = Counter(annotator_a)
    count_b = Counter(annotator_b)

    observed = sum(a == b for a, b in zip(annotator_a, annotator_b)) / n
    expected = sum((count_a[c] / n) * (count_b[c] / n) for c in labels)
    kappa = (1.0 if observed == 1.0 else 0.0) if expected >= 1.0 else (observed - expected) / (1.0 - expected)

    qwk: float | None = None
    if ordinal_levels is not None:
        levels = list(ordinal_levels)
        k = len(levels)
        if k < 2:
            raise ValueError("ordinal_levels requires at least 2 levels")
        idx = {lv: i for i, lv in enumerate(levels)}
        obs_mat = [[0] * k for _ in range(k)]
        for a, b in zip(annotator_a, annotator_b):
            obs_mat[idx[a]][idx[b]] += 1
        hist_a = [sum(obs_mat[i][j] for j in range(k)) for i in range(k)]
        hist_b = [sum(obs_mat[i][j] for i in range(k)) for j in range(k)]

        num = 0.0
        den = 0.0
        for i in range(k):
            for j in range(k):
                w = ((i - j) ** 2) / ((k - 1) ** 2)
                exp_ij = (hist_a[i] * hist_b[j]) / n
                num += w * obs_mat[i][j]
                den += w * exp_ij
        qwk = 1.0 if den == 0.0 else round(1.0 - num / den, 4)

    disagreements = Counter((a, b) for a, b in zip(annotator_a, annotator_b) if a != b)
    return AgreementReport(
        sample_count=n,
        raw_agreement=round(observed, 4),
        expected_chance=round(expected, 4),
        cohens_kappa=round(kappa, 4),
        quadratic_weighted_kappa=qwk,
        top_disagreements=tuple(disagreements.most_common(5)),
    )


if __name__ == "__main__":
    # Case 1: Severe class imbalance (88% raw agreement, dismal 0.1848 Kappa)
    a_imbalanced = [0] * 92 + [1] * 8
    b_imbalanced = [0] * 86 + [1] * 6 + [0] * 6 + [1] * 2
    print("Imbalanced trap:", compute_cohens_kappa(a_imbalanced, b_imbalanced))

    # Case 2: Graded relevance (0..3) — unweighted Kappa vs. Quadratic Weighted Kappa
    a_graded = [0, 0, 1, 2, 2, 3, 3, 1, 0, 2, 3, 2, 1, 0, 3, 2]
    b_graded = [0, 0, 1, 2, 3, 3, 3, 2, 0, 2, 3, 2, 1, 0, 2, 2]
    print("Graded relevance:", compute_cohens_kappa(a_graded, b_graded, ordinal_levels=[0, 1, 2, 3]))
```

## 4. Adjudication & Anti-Contamination Discipline

1. **Adjudicate disagreements—never drop hard items**: Dropping disputed rows inflates metrics artificially by removing the exact edge cases that break production. Route disputes to a senior domain adjudicator and fold every resolved edge case back into the guidelines appendix.
2. **Gold honeypots for quality drift**: Inject 5%–10% hidden known-answer checks into large labeling queues to catch annotator fatigue early.
3. **Avoid LLM self-preference contamination**: Pre-labeling with a strong model can accelerate human review, but never let the evaluated model self-label your holdout test set without independent human adjudication, and keep test sets strictly isolated from few-shot prompts and training pipelines (see [[benchmark-design/00-index|Benchmark Design]]).

## 5. Self-Check

1. **Why is raw percent agreement dangerously misleading when 95% of retrieved candidates are negative and only 5% are positive?**

<details>
<summary>Show Reference Answer & Explanation</summary>

At a 95%/5% split, two random guessers matching marginal frequencies agree by chance $0.95^2 + 0.05^2 = 90.5\%$ of the time. A 91% raw agreement looks healthy on paper while masking near-zero consensus ($\kappa \approx 0$) on the 5% positive class that actually drives retrieval quality. Always evaluate chance-corrected metrics ($\kappa$ / $\alpha$) plus minority-class confusion matrices.

</details>

2. **Why should RAG golden sets anchor ground truth to `(element_id, exact_quote)` rather than `chunk_id`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`chunk_id` changes every time you tune chunk size, overlap, or splitting strategy, invalidating chunk-ID labels instantly. Source-anchored `(element_id, exact_quote)` spans remain invariant across every chunker—allowing automated calculation of exact Anchor Recall@K and MRR for any downstream experiment without relabeling.

</details>

3. **When evaluating 0–3 graded relevance labels, why pair Quadratic Weighted Kappa (QWK) with unweighted Cohen's Kappa?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Unweighted Kappa penalizes a minor boundary call (`3` vs. `2`) identically to a complete reversal (`3` vs. `0`). QWK weights disagreements by squared distance across ordinal levels, distinguishing gentle calibration differences from severe conceptual misunderstandings (while the confusion matrix pinpoints exact conflicting level pairs).

</details>

## 6. Verified References

- Cohen, [A Coefficient of Agreement for Nominal Scales](https://journals.sagepub.com/doi/10.1177/001316446002000104) (1960)
- Krippendorff, [Computing Krippendorff's Alpha-Reliability](https://repository.upenn.edu/handle/20.500.14332/2089)
- Landis & Koch, [The Measurement of Observer Agreement for Categorical Data](https://www.jstor.org/stable/2529310) (Biometrics, 1977)
- Bundled evidence-anchor example: [[knowledge-base-and-retrieval/examples/chunking/queries.json|Chunking Lab Queries]]
