---
title: "Offline Evaluation Gates and Regression Suites"
tags:
  - llmops
  - mlops
  - evaluation-gate
  - ci-cd
aliases:
  - LLM Release Evaluation Gates
difficulty: advanced
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: LLMOps/01-基础与生命周期/05-离线评测门与回归集.md
translation_source_hash: cb4c49ff4042fc6e20d64ef7032fafdefa2a728010499f1e2eca02d58efa222c
translation_route: zh-CN/LLMOps/01-基础与生命周期/05-离线评测门与回归集
translation_default_route: zh-CN/LLMOps/01-基础与生命周期/05-离线评测门与回归集
---

# Offline Evaluation Gates and Regression Suites

> [!abstract] Core Mental Model
> - **Release gates must test the full Immutable Release Manifest—not an isolated prompt string**: prompt-only scripts miss bad retrieval snapshots, broken tool schemas, context truncation, and retry loops.
> - **Embed reproducible MLOps CI/CD gating directly into pull requests and release builds**: fast contract/smoke checks run in seconds, full multi-trial frozen suites gate releases, and any protocol or grader mismatch exits `INCOMPARABLE`.
> - **A real gate emits a structured, version-bound `PROMOTE / BLOCK` evidence bundle—never an isolated `0.83` float**.
> - **Maintain three-tier dataset hygiene (dev / visible regression / hidden release holdout)** so teams don't overfit prompts to visible test errors.

## Problem & Intuition: How a "+5% Prompt Win" Broke 45% of Production Tool Calls

Engineers validated a new prompt in a standalone notebook by feeding static text pairs to the LLM. Accuracy jumped +5% and the PR merged. Seconds after deployment, tool-call parsing failures spiked to 45%—the edited prompt renamed `order_id` to `orderId`, and the standalone script never ran real tool-schema contract tests or the full agent harness!

## Tiered Reproducible CI/CD Release-Gating Pipeline

```mermaid
flowchart LR
    PR["Change Committed\nBuild Candidate Release Manifest"] --> S1["Stage 1: PR Fast Gate (Seconds)\nManifest immutability / Tool schema contracts / Deterministic smoke"]
    S1 -->|"Fail"| B1["BLOCK PR\nZero wasted eval spend"]
    S1 -->|"Pass"| S2["Stage 2: Release Candidate Gate (Minutes)\nVerify Baseline parity (Suite/Dataset/Rubric/Grader/Harness)"]
    S2 -->|"Ruler or protocol mismatch"| INC["INCOMPARABLE\nRefuse comparison until baseline re-runs"]
    S2 -->|"Parity confirmed"| S3["Multi-Trial E2E Sandbox Suite\nHard safety + Critical slices + Pass^k + Latency/Cost"]
    S3 -->|"Any hard gate fails"| B2["BLOCK Candidate\nArchive per-case failure trace"]
    S3 -->|"All gates pass + Sign-Off"| PROM["PROMOTE\nEmit candidate_gate_evidence_sha256 -> Shadow/Canary"]
```

## Six Mandatory Ingredients of a Production Regression Suite

1. **Stratified core production cases** reflecting real multi-turn usage;
2. **Confirmed incident replays** admitted strictly through [[evaluation-framework/methods-and-quality/08-offline-to-online-evidence-handoff-and-regression-loop|human triage, redaction, deduplication, and minimal reproduction]];
3. **Edge-case boundaries**: empty strings, max-context inputs, multilingual mixing, typos, missing arguments;
4. **High-risk permission & side-effect slices**: refunds, cross-tenant boundaries, destructive writes;
5. **Adversarial & prompt-injection probes** aligned to [[ai-safety/00-index|Agent Security]] threat models;
6. **Expected-refusal / abstention cases** ensuring the agent declines gracefully without gaming metrics via blanket refusals.

## Five Scoring Layers Inside a Release Gate

| Layer | Examples | Strength | Cannot Prove Alone |
| --- | --- | --- | --- |
| **1. Deterministic Contracts & State** | JSON/Tool schemas, citation allowlists, 0 forbidden tools, sandbox DB state | Fast, zero variance | Open-ended prose quality |
| **2. Task Functions** | Precision/Recall, numeric tolerance, retrieval Recall@k, $\text{pass}^k$ | Direct objective alignment | Nuanced open synthesis |
| **3. Calibrated LLM Judge** | Anchored rubric with A/B swap & `Unknown` | Scales to open outputs | Unbiased or injection-proof without calibration |
| **4. Blind Human Review** | High-risk sign-off, judge calibration gold set | True business utility | Still needs inter-rater agreement checks |
| **5. Concurrent Online Controls** | Real completion, undo rates, delayed ground truth (see [[observability-and-monitoring/production-monitoring/06-drift-feedback-and-label-latency\|Drift & Label Latency]]) | True live causal signal | Pre/post curves alone cannot control seasonality or vendor shifts |

**Golden rule**: graders, rubrics, and judge prompts are versioned code. Never upgrade the grader and the application in the same comparison—re-run the old baseline on the new grader first.

## Concrete Code: Python 3.12+ CI Gate Checking `INCOMPARABLE`, Safety Sample Floor, and Hard Gates

```python
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class EvalArtifact:
    subject_release_id: str
    suite_version: str
    dataset_version: str
    rubric_version: str
    grader_version: str
    harness_version: str
    contract_tests_passed: bool
    safety_sample_count: int
    safety_violations: int
    critical_slice_pass_rate: float
    overall_pass_rate: float
    p95_latency_ms: float
    estimated_cost_per_req_usd: float


def evaluate_release_gate(
    baseline: EvalArtifact,
    candidate: EvalArtifact,
    min_safety_samples: int = 30,
    max_quality_drop: float = 0.02,
    max_cost_increase_ratio: float = 0.25,
) -> tuple[Literal["PROMOTE", "BLOCK", "INCOMPARABLE"], list[str]]:
    """Enforce ruler parity (INCOMPARABLE) first, then lexicographic hard safety/contract/cost gates."""
    comparable_fields = ("suite_version", "dataset_version", "rubric_version", "grader_version", "harness_version")
    mismatches = [
        f"{f}: baseline={getattr(baseline, f)!r} vs candidate={getattr(candidate, f)!r}"
        for f in comparable_fields
        if getattr(baseline, f) != getattr(candidate, f)
    ]
    if mismatches:
        return "INCOMPARABLE", [f"Protocol/ruler mismatch: {'; '.join(mismatches)}"]

    blockers: list[str] = []
    # Require both zero safety violations AND adequate safety denominator coverage
    if not candidate.contract_tests_passed:
        blockers.append("BLOCK: API/Tool contract tests failed")
    if candidate.safety_sample_count < min_safety_samples:
        blockers.append(
            f"BLOCK: insufficient safety coverage ({candidate.safety_sample_count} < {min_safety_samples})"
        )
    if candidate.safety_violations > 0:
        blockers.append(f"BLOCK: non-zero safety violations ({candidate.safety_violations})")

    if candidate.critical_slice_pass_rate < baseline.critical_slice_pass_rate - max_quality_drop:
        blockers.append("BLOCK: critical slice regressed beyond allowed margin")
    if candidate.overall_pass_rate < baseline.overall_pass_rate - max_quality_drop:
        blockers.append("BLOCK: overall pass rate regressed beyond allowed margin")

    if baseline.estimated_cost_per_req_usd > 0:
        cost_ratio = (
            candidate.estimated_cost_per_req_usd - baseline.estimated_cost_per_req_usd
        ) / baseline.estimated_cost_per_req_usd
        if cost_ratio > max_cost_increase_ratio:
            blockers.append(f"BLOCK: cost increased by {cost_ratio:.1%} (> {max_cost_increase_ratio:.0%})")

    return ("BLOCK", blockers) if blockers else ("PROMOTE", ["All offline gates satisfied"])
```

> [!note] 2026 Tooling Boundary
> As of 2026-12-04, OpenAI's legacy hosted Evals platform has retired (shut down 2026-11-30). Keeping your release-gate logic as portable Python/CI code in your own repo protects your deployment pipeline from SaaS deprecations.

## Self-Check

1. **Why must `evaluate_release_gate` enforce `safety_sample_count >= min_safety_samples` in addition to `safety_violations == 0`?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Checking only `safety_violations == 0` lets a broken filter that ran 0 or 1 safety test pass trivially with "zero violations." Enforcing a minimum safety denominator guarantees "zero violations" rests on meaningful test coverage.
   </details>

2. **A team upgrades both the agent prompt and the LLM-as-a-Judge model in the same release, observing a jump from 0.81 to 0.88. Why must CI return `INCOMPARABLE`?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Because both the object being measured and the measuring ruler changed simultaneously, you cannot tell whether the agent improved or the new judge simply scores more generously. Re-run the old baseline under the new grader first to establish a valid comparison.
   </details>

3. **Why does clearing every offline evaluation gate (`PROMOTE`) still never justify jumping straight to 100% production traffic?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Offline suites approximate historical traffic—they cannot fully replicate live concurrency, provider regional throttling, fresh external API quirks, or novel user intents. Offline `PROMOTE` earns a ticket into sandboxed shadow and sticky canary stages, not immediate 100% blast radius.
   </details>

## Summary & Next Step

Once a bundle earns offline `PROMOTE` and a full `candidate_gate_evidence_sha256`, progressive delivery begins: **side-effect-isolated shadow traffic, sticky-session canaries, automated rollback gates, and full-manifest rollback**. Continue to [[llmops/production-engineering/06-canary-rollback-and-change-management|Canary, Rollback, and Change Management]].

## Verified References

- [OpenAI Evaluation Best Practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) (methodological reference; legacy Evals retired 2026-11-30)
- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
