---
title: "Evaluation-Driven Iteration"
tags:
  - AI-Agent-Engineer
  - prompt-engineering
  - evaluation
aliases:
  - Prompt Evaluation
difficulty: intermediate
estimated_minutes: 55
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 提示词工程/05-评测驱动迭代.md
translation_source_hash: a4ac2cc22a9312ab3a9aad0eaf71850a52c0877f15b9ffa5d3e26434b8780416
translation_route: zh-CN/提示词工程/05-评测驱动迭代
translation_default_route: zh-CN/提示词工程/05-评测驱动迭代
---

# Evaluation-Driven Iteration

> [!abstract] Core Mental Model
> - **End "vibes-based" chat-box tweaking**: Treat prompt iteration like controlled engineering—bucket failure slices → form one hypothesis → change one variable → inspect per-case regression diffs → merge only when gates pass.
> - **Keep three eval sets strictly separated**: Dev Set (inspect failures freely to form hypotheses), Regression Set (run on every PR to stop old bugs returning), and Holdout Set (never tune directly on it; measures true unseen generalization).
> - **Guard high-risk slices and unit economics**: A +2% headline accuracy jump that doubles misses on high-risk billing/security cases or triples thinking-token spend must be vetoed automatically.

## Problem and Intuition: Why "Whack-a-Mole Prompting" Makes Systems Worse Over Time

Almost every LLM team eventually hits **Whack-a-Mole Prompting**:
- Monday: a billing ticket gets misclassified, so an engineer appends an emphatic rule to the system prompt, checks that one ticket in chat, and deploys;
- Wednesday: that new rule accidentally drags login-error tickets into `billing`, so the engineer bolts on `"EXCEPT when login fails..."`;
- One month later: the prompt is a 3,000-word patchwork of contradictory disclaimers nobody dares delete—and overall accuracy sits *below* version 1!

Breaking that cycle takes **versioned offline fixtures, single-variable hypothesis tests, and per-case regression diffs**.

## Architecture and Mechanism: Single-Variable Evaluation Loop

```mermaid
flowchart LR
    OBS["Live Failures / Dev Errors (Grouped by Slice & Risk)"] --> HYP["1. Form One Hypothesis (e.g., Missing 'insufficient info' example causes false technical tags)"]
    HYP --> EDIT["2. Change One Variable Only (Pin model snapshot, thinking effort, retriever & temp)"]
    EDIT --> RUN["3. Run Frozen Regression Suite Multi-Trial (Aggregate + Slice + Per-Case Diff)"]
    RUN --> GATE{"4. Three-Way Gate: Net lift? Zero high-risk regressions? Within cost/latency cap?"}
    GATE -->|"Blocked (Whack-a-mole regression or spend spike)"| REV["Revert and inspect root cause (rules / labels / model / data)"]
    GATE -->|"Passed"| HOLD["5. Periodic Blind Holdout Check -> Canary Rollout"]
```

### 1. Separating Dev, Regression, and Holdout Assets

| Dataset | Role | Access Discipline |
| --- | --- | --- |
| **Dev Set** | Diagnose failures and draft targeted hypotheses | Inspect failures freely |
| **Regression Set** | Runs on every prompt/schema/snapshot PR to prevent regressions | Continuously absorbs redacted, verified live failures |
| **Holdout Set** | Unbiased generalization check prior to major launches | **Never tune directly on it**; zero overlap with few-shot examples |

> [!tip] Start lean, grow continuously
> Don't stall waiting for 1,000 perfect labels—start your automated loop with **20–50 sanitized, clearly justified cases spanning key slices**, then expand from audited live errors. This course's [[prompt-engineering/examples/cases.json|12-case fixture]] is intentionally minimal to verify contract checks, slicing (`typical`/`boundary`/`insufficient`/`adversarial`/`multilingual`), risk tiers, and `annotation_reason` (never sent to the model) before scaling to production datasets.

### 2. Keep Eval Fixtures and Graders Inside Your Git Repo

Just like prompts, **fixtures, deterministic graders, rubrics, and CI reports belong in Git**—not exclusively inside a vendor's web dashboard. Industry retirements in 2026 (such as OpenAI sunsetting its standalone Evals platform) underscore why repository-owned code and versioned fixtures must always remain your durable evaluation baseline.

## Engineering Practice: Per-Case Regression Diff Gate in Python 3.12+

Headline accuracy (`84% → 86%`) hides which exact cases flipped. Always inspect **improved IDs, regressed IDs, high-risk regressions, and cost ratio** in CI:

```python
from __future__ import annotations
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class CaseEvalRow:
    case_id: str
    slice_name: str
    risk: str  # "low", "medium", "high"
    passed: bool
    cost_usd: float
    latency_ms: int


@dataclass(frozen=True, slots=True)
class IterationVerdict:
    approved: bool
    improved_ids: tuple[str, ...]
    regressed_ids: tuple[str, ...]
    high_risk_regressions: tuple[str, ...]
    delta_pass_rate: float
    cost_ratio: float
    reason: str


def compare_prompt_versions(
    baseline: list[CaseEvalRow],
    candidate: list[CaseEvalRow],
    *,
    max_cost_ratio: float = 1.25,
) -> IterationVerdict:
    base_map = {r.case_id: r for r in baseline}
    cand_map = {r.case_id: r for r in candidate}
    if set(base_map) != set(cand_map):
        raise ValueError("Baseline and candidate must evaluate the exact same frozen case_id set")

    improved: list[str] = []
    regressed: list[str] = []
    high_risk_reg: list[str] = []

    for cid in sorted(base_map):
        b, c = base_map[cid], cand_map[cid]
        if not b.passed and c.passed:
            improved.append(cid)
        elif b.passed and not c.passed:
            regressed.append(cid)
            if c.risk == "high":
                high_risk_reg.append(cid)

    base_rate = sum(r.passed for r in baseline) / len(baseline)
    cand_rate = sum(r.passed for r in candidate) / len(candidate)
    base_cost = sum(r.cost_usd for r in baseline)
    cand_cost = sum(r.cost_usd for r in candidate)
    cost_ratio = (cand_cost / base_cost) if base_cost > 0 else 1.0

    # Hard gates: zero high-risk regressions + bounded cost growth + non-regressing pass rate
    if high_risk_reg:
        return IterationVerdict(
            False, tuple(improved), tuple(regressed), tuple(high_risk_reg),
            round(cand_rate - base_rate, 4), round(cost_ratio, 3),
            f"blocked: high-risk regressions on {high_risk_reg}",
        )
    if cost_ratio > max_cost_ratio:
        return IterationVerdict(
            False, tuple(improved), tuple(regressed), (),
            round(cand_rate - base_rate, 4), round(cost_ratio, 3),
            f"blocked: cost ratio {cost_ratio:.2f}x exceeds {max_cost_ratio:.2f}x cap",
        )
    if cand_rate < base_rate:
        return IterationVerdict(
            False, tuple(improved), tuple(regressed), (),
            round(cand_rate - base_rate, 4), round(cost_ratio, 3),
            "blocked: overall pass rate regressed",
        )

    return IterationVerdict(
        True, tuple(improved), tuple(regressed), (),
        round(cand_rate - base_rate, 4), round(cost_ratio, 3),
        "approved: net gain with zero high-risk regressions within budget",
    )
```

### Grader Hierarchy (Prefer Deterministic First)

1. **Deterministic assertions**: JSON Schema, exact enum matches, verbatim source substrings, regex/unit tests, tool end states (zero cost, zero variance);
2. **Human blind rubrics**: Binary checklist items audited for inter-rater agreement on open-ended writing or complex synthesis;
3. **Calibrated LLM-as-a-Judge**: As Zheng et al. documented, model judges exhibit **position, verbosity, and self-enhancement biases**. Always calibrate against human gold samples, pin judge snapshot + rubric, swap pairwise order, and never let the same model uncritically grade itself!

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Operational Fallout | Better Engineering Practice |
| --- | --- | --- |
| "Look only at overall accuracy rising 88% → 90%" | Masks 3 newly broken high-risk billing or security cases | Output `improved_ids`, `regressed_ids`, and `high_risk_regressions` in every CI run |
| "Run each case once and ship on a green blip" | Stochastic variance hides flaky prompt wording | Repeat critical slices across multiple trials and log pass distributions |
| "Store live customer emails/phones directly in eval JSON" | Turns test repositories into PII exposure liabilities | Sanitize or synthesize every eval case before committing |
| "Celebrate +1% accuracy while ignoring 3x token spend" | Erodes unit margins and breaches P95 latency SLOs | Gate releases on parse rate, refusal rate, latency, cache hit rate, and cost ratio together |

## Practice and Self-Check

Hands-on drill: Suppose prompt v2 lifts overall accuracy from 85% to 88%, yet pushes missed `risk="high"` duplicate-charge tickets from 2% to 8%. Using `compare_prompt_versions`, list the exact CI gates that should block v2 and draft one testable hypothesis to investigate those missed high-risk cases.

1. Why is reporting only "+2% overall accuracy" dangerous during prompt iteration, and what does a per-case Regression Diff reveal?
<details>
<summary>Show Reference Answer & Explanation</summary>

- A +2% average can easily come from fixing 5 trivial cases while silently breaking 3 high-risk billing or prompt-injection cases (whack-a-mole regression).
- Per-case diffs list exact `improved_ids` and `regressed_ids` alongside slice and risk metadata, enabling automatic veto whenever critical slices regress.
</details>

2. Why shouldn't Dev, Regression, and Holdout eval cases be merged into one shared pool?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Repeatedly reading failures and tweaking prompts across the entire pool causes **prompt overfitting**—producing inflated scores that drop sharply on fresh production inputs.
- Separating all three preserves fast debugging (Dev), guardrails against recurring bugs (Regression), and an honest measure of unseen generalization (Holdout).
</details>

3. Why shouldn't you use the same LLM to both generate answers and grade them without external calibration?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Models display measurable **self-enhancement and style biases**, favoring their own phrasing and failing to catch factual blind spots they share with the generator.
- Calibrate any LLM-as-a-Judge against human gold sets, use binary rubrics, swap pairwise order, and prefer deterministic checks wherever possible.
</details>

4. Is a rejected prompt experiment (blocked by CI for high-risk regressions) wasted effort? How should teams record it?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Never wasted!** Logging the hypothesis, prompt diff, and exact regressed slices in the PR or experiment log stops another engineer from repeating the same dead end three months later.
</details>

## Next Steps and Related Courses

- Go deeper into layered evaluation and contamination-resistant benchmarks in [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]] and [[benchmark-design/00-index|Benchmark Design and Contamination-Resistant Evals]].
- Continue to [[prompt-engineering/06-prompt-injection-and-trust-boundaries|06 Prompt Injection and Trust Boundaries]] to pair adversarial regression slices with six-layer defense in depth!

## References

- [Anthropic: Develop Tests & Evaluation Best Practices](https://platform.claude.com/docs/en/test-and-evaluate/develop-tests)
- [OpenAI: Prompt Engineering](https://developers.openai.com/api/docs/guides/prompt-engineering)
- [Zheng et al.: Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena](https://arxiv.org/abs/2306.05685)
