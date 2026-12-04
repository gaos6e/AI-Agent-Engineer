---
title: "ML Generalization: Splits, Baselines, Calibration, and Offline Lab"
tags:
  - AI-Agent-Engineer
  - machine-learning
  - generalization
  - data-leakage
  - calibration
  - capstone
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数学与机器学习直觉/07-机器学习泛化边界-数据划分、基线模型、校准与离线实战.md
translation_source_hash: d132d15a123a290873c23e5bfbd51dd0bb3182b9e92e97d5983be2a3796813ad
translation_route: zh-CN/数学与机器学习直觉/07-机器学习泛化边界-数据划分、基线模型、校准与离线实战
translation_default_route: zh-CN/数学与机器学习直觉/07-机器学习泛化边界-数据划分、基线模型、校准与离线实战
---

# ML Generalization: Splits, Baselines, Calibration, and Offline Lab

> [!abstract] Core Mental Model
> - **Suspiciously high offline accuracy almost always signals data leakage, not a miracle model**: Fitting `TfidfVectorizer` before splitting, leaking duplicate rows, or splitting the same user across train and test silently hands answers to the model.
> - **Raw accuracy without a dummy baseline is meaningless**: On a 92%-majority ticket dataset, a zero-intelligence `DummyClassifier` already scores 92%; always compare against a baseline using **Macro-F1**, confusion matrices, and per-class recall.
> - **Probability calibration determines when an agent can auto-route vs. escalate to an LLM**: A router claiming `confidence = 0.90` should be right ~90% of the time; without calibration checks (Brier Score / ECE), confidence thresholds are wishful thinking.

## Problem & Intuition: Why a Lightweight ML Router Is a Secret Weapon in Agent Stacks

When building multi-path agents (ticket routing, guardrail triage, deciding whether to invoke a pricey reasoning model), many teams instinctively call an LLM for step 0—paying 600–1,500 ms extra latency and steep token bills on every single request.

A tight classical ML baseline—like [[math-and-ml-intuition/examples/ticket_router/ticket_router.py|ticket_router.py]] (`TfidfVectorizer(analyzer="char", ngram_range=(2, 4))` + `LogisticRegression`)—runs in **< 1 ms on CPU** with zero external network calls. When well-calibrated, high-confidence requests ($\ge 0.92$) take the fast deterministic path while only ambiguous edge cases (~10%–15%) escalate to an LLM—capturing both speed and long-tail reasoning.

Yet classical ML obeys strict generalization rules. Break split discipline, baselines, or calibration, and production silently rots.

## Architecture & Mechanism: Leakage-Free Pipelines, Splits, and Calibration

### 1. Eliminating Leakage: Split Strictly Before Any `fit`

```mermaid
flowchart LR
    Raw["Deduplicated Dataset (Validate Unique Rows & Class Counts)"] --> Split["Deterministic Split First (Stratified / Group / Time Split)"]
    Split --> Train["Train Split (All Feature & Model Fitting Stays Here)"]
    Split --> Test["Frozen Test Split (Never Touched During Fit or Tuning!)"]
    Train --> Pipe["sklearn Pipeline: TfidfVectorizer.fit -> LogisticRegression.fit"]
    Train --> Dummy["DummyClassifier Majority Baseline"]
    Pipe --> Eval["Strict transform + predict_proba on Test"]
    Dummy --> Eval
    Eval --> Audit["Report Macro-F1, Confusion Matrix, ECE Calibration & Error Audit"]
```

Match the split method to your data structure:

| Data Structure | Correct Split Strategy | What Random Splitting Breaks |
| --- | --- | --- |
| Independent short texts, mild imbalance | **Stratified Split** | Rare classes vanish from the test split |
| Multiple records per user, session, or document | **Group Split** | Same user's writing style or sibling chunks appear in both train and test |
| Evolving policies, products, or financial series | **Time-Based Split** | Future data trains the model to predict past tickets (temporal leakage) |
| Hyperparameter tuning, thresholding, calibration | **3-Way Split (Train / Val / Test)** | Repeated tuning on Test turns Test into a leaky second training set |

### 2. Probability Calibration: Making `0.85` Actually Mean 85%

If a classifier outputs `confidence = 0.90` across 100 tickets yet only gets 65 right, it is severely **overconfident**—any auto-execution threshold like `if conf >= 0.85` will misfire constantly. Measure calibration with:
- **Brier Score** ($\frac{1}{N}\sum (\hat{p}_i - y_i)^2$, lower is better): penalizes both wrong answers and overconfident mistakes.
- **ECE (Expected Calibration Error)**: bins predictions by confidence and averages $|\text{accuracy}_b - \text{confidence}_b|$ weighted by bin size. Fix poor calibration on a held-out validation split via **Temperature Scaling**, **Platt Scaling**, or **Isotonic Regression** (`CalibratedClassifierCV`).

## Engineering Practice: Leakage Fix + Running All Three Offline Course Labs

### Before vs. After: Spotting Preprocessing Leakage

```python
# Before (LEAKY!): Fitting TF-IDF vocabulary & IDF weights across all rows before splitting
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.model_selection import train_test_split

# Wrong! Test vocabulary and inverse-document-frequency stats leak into training features!
# X_all = TfidfVectorizer().fit_transform(all_texts)
# X_train, X_test, y_train, y_test = train_test_split(X_all, all_labels, stratify=all_labels)

# After (LEAKAGE-RESISTANT, matching ticket_router.py): Split first, wrap everything in a Pipeline!
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline

pipe = Pipeline([
    ("tfidf", TfidfVectorizer(analyzer="char", ngram_range=(2, 4))),
    ("classifier", LogisticRegression(solver="lbfgs", max_iter=1_000, random_state=42)),
])
# pipe.fit(split.train_texts, split.train_labels)
# probs = pipe.predict_proba(split.test_texts)  # transform() only — zero test leakage!
```

Study three careful engineering touches in [[math-and-ml-intuition/examples/ticket_router/ticket_router.py|ticket_router.py]]:
1. **Character n-grams (`analyzer="char", ngram_range=(2, 4)`)**: captures subword signals robustly with zero external tokenizer dependencies.
2. **Duplicate-text rejection before splitting (`validate_samples`)**: stops identical rows from straddling train and test.
3. **Mandatory `DummyClassifier(strategy="most_frequent")` baseline** paired with `macro_f1`, confusion matrix, and explicit `PredictionError` inspection.

### Run All Three Offline Course Suites Locally

**Bash (macOS / Linux):**

```bash
# Suite 1: Ordinary Least Squares & Orthogonality (stdlib only)
cd "content/example-resources/en/math-and-ml-intuition/examples/least_squares"
python3 least_squares.py
python3 -m unittest test_least_squares.py -v

# Suite 2: Paired Bootstrap Eval Uncertainty (stdlib only)
cd "../bootstrap_eval"
python3 bootstrap_eval.py
python3 -m unittest test_bootstrap_eval.py -v

# Suite 3: Offline Ticket Intent Router (isolated venv with scikit-learn)
cd "../ticket_router"
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
python3 ticket_router.py
python3 -m unittest test_ticket_router.py -v
```

**PowerShell (Windows):**

```powershell
# Suite 1: Ordinary Least Squares & Orthogonality (stdlib only)
Set-Location "content\example-resources\en\math-and-ml-intuition\examples\least_squares"
python least_squares.py
python -m unittest test_least_squares.py -v

# Suite 2: Paired Bootstrap Eval Uncertainty (stdlib only)
Set-Location "..\bootstrap_eval"
python bootstrap_eval.py
python -m unittest test_bootstrap_eval.py -v

# Suite 3: Offline Ticket Intent Router (isolated venv with scikit-learn)
Set-Location "..\ticket_router"
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python ticket_router.py
python -m unittest test_ticket_router.py -v
```

### Compact Calibration Audit Helper (Stdlib ECE)

```python
from __future__ import annotations

import math
from collections.abc import Sequence


def compute_ece(
    confidences: Sequence[float],
    correct_flags: Sequence[int],
    *,
    num_bins: int = 5,
) -> float:
    """Compute Expected Calibration Error (0.0 indicates perfect calibration)."""
    if len(confidences) != len(correct_flags) or not confidences:
        raise ValueError("inputs must be non-empty and equal length")
    n = len(confidences)
    ece = 0.0
    for b in range(num_bins):
        lo = b / num_bins
        hi = (b + 1) / num_bins
        indices = [
            i for i, c in enumerate(confidences)
            if (lo <= c <= hi if b == num_bins - 1 else lo <= c < hi)
        ]
        if not indices:
            continue
        avg_conf = math.fsum(confidences[i] for i in indices) / len(indices)
        avg_acc = math.fsum(correct_flags[i] for i in indices) / len(indices)
        ece += (len(indices) / n) * abs(avg_acc - avg_conf)
    return ece


if __name__ == "__main__":
    confs = [0.92] * 10
    hits = [1, 1, 1, 1, 1, 1, 0, 0, 0, 0]
    print(f"Overconfident router ECE = {compute_ece(confs, hits):.3f} (0.32 gap — unsafe to auto-route at 0.90!)")
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | Lightweight ML Router (TF-IDF + LogReg) | Zero-Shot LLM Router | Hybrid Cascade (ML Gate + LLM Fallback) |
| --- | --- | --- | --- |
| Latency | < 1–5 ms | 400–2,000 ms | 85% traffic < 5 ms; 15% edge cases hit LLM |
| Marginal cost | Near zero | Scales linearly with QPS | Slashes token spend by 80%+ |
| Cold start (0 labels) | Weak (needs dozens–hundreds of labels) | Instant via prompt | **Best pattern**: bootstrap with LLM logs → audit → distill to ML router |
| Calibration & auditability | High (`predict_proba` calibrates cleanly) | Verbalized confidence is poor; needs `logprobs` | Deterministic fast path + LLM fallback on low confidence |

**Important reminder**: The 24 rows inside `ticket_router.py` yield only 6 test samples—strictly a teaching fixture verifying leakage-free structure, baselines, and error auditing, never a production benchmark claim!

## Self-Check

1. **Why is running `TfidfVectorizer().fit_transform(all_texts)` before `train_test_split` considered data leakage even though it never touches labels `y`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

It creates **unsupervised preprocessing leakage**: `.fit()` computes vocabulary and IDF weights across the test rows, letting test-set word rarity and distribution statistics bleed into the trained pipeline—information you never have at production inference time. Wrapping preprocessing and classification inside `sklearn.pipeline.Pipeline` and fitting strictly on `train_texts` guarantees honest generalization estimates.

</details>

2. **A support router handles three imbalanced classes: `General (90%)`, `Billing Dispute (7%)`, and `Security Incident (3%)`. Why is reporting `Accuracy = 91%` misleading, and which three metrics should replace it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A `DummyClassifier` predicting `General` on every ticket already achieves 90% accuracy while missing **100% of billing disputes and security incidents**. Report instead: (1) **Macro-F1** (weighing every class equally so minority failures show up immediately); (2) **per-class Precision and Recall** (gating specifically on `Security Incident` recall); and (3) **Confusion Matrix + ECE calibration**, revealing both misrouting patterns and confidence reliability.

</details>

3. **Two weeks after deploying a calibrated "ML Router + LLM Fallback" cascade, high-confidence misroutes spike sharply in week 3. What statistical phenomenon likely occurred, and how do you monitor and mitigate it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

**Distribution / Covariate Drift**—new product launches, terminology, or emerging failure categories shifted incoming traffic out of distribution (OOD), where linear and neural classifiers still emit overconfident probabilities. Monitor OOV feature rates and embedding drift, continuously audit a random 2%–5% slice of high-confidence auto-routed tickets (tracking live accuracy and ECE), raise the escalation threshold whenever ECE degrades, and retrain on fresh labeled drift samples.

</details>

## References

- Offline course labs:
  - [[math-and-ml-intuition/examples/ticket_router/ticket_router.py|ticket_router.py]]
  - [[math-and-ml-intuition/examples/bootstrap_eval/bootstrap_eval.py|bootstrap_eval.py]]
  - [[math-and-ml-intuition/examples/least_squares/least_squares.py|least_squares.py]]
- [scikit-learn User Guide — Common Pitfalls & Prevention of Data Leakage](https://scikit-learn.org/stable/common_pitfalls.html) — Authoritative guide to split hygiene and `Pipeline` patterns.
- [On Calibration of Modern Neural Networks (Guo et al., ICML 2017)](https://arxiv.org/abs/1706.04599) — Seminal paper on overconfidence, ECE, and Temperature Scaling.
- Next courses: [[deep-learning-and-transformers/00-index|Deep Learning and Transformer Architecture]] and [[evaluation-framework/00-index|Agent Evaluation Framework]].
