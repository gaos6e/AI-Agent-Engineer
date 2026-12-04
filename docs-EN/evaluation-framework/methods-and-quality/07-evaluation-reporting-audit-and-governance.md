---
title: "Evaluation Reporting, Audit, and Governance"
aliases:
  - Evaluation reporting and governance
tags:
  - evaluation
  - audit
  - governance
difficulty: advanced
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "NIST AI RMF 1.0, NIST AI 600-1, OpenAI Third-Party Evaluations Playbook (2026-05), MLflow 3, and RFC 8785 verified through 2026-12-04"
lang: en
translation_key: 评测体系/02-方法与质量/07-报告审计与治理.md
translation_source_hash: c2e8f452a74ffd94009f119771982a98280ef2aa1f7b4cc14e5841b77fe50d11
translation_route: zh-CN/评测体系/02-方法与质量/07-报告审计与治理
translation_default_route: zh-CN/评测体系/02-方法与质量/07-报告审计与治理
---

# Evaluation Reporting, Audit, and Governance

> [!abstract] Core Mental Model
> - **Lead every evaluation report with the shipping decision, never with a pretty bar chart**: an auditable report explicitly answers *what was tested, on which data, who approved, when exceptions expire, and what triggers rollback*.
> - **Enforce strict lexicographic gate precedence**: `Hard safety/privacy failure > Critical slice gate > Overall quality & Pass^k > Cost & latency optimizations`—high averages never offset safety breaches.
> - **High scores are only valid when Claim, Harness, and Validity Audit all hold**: explicitly audit for contamination, reward hacking, misgraded safety refusals, and evaluation awareness / sandbagging.
> - **A SHA-256 digest proves bytes didn't silently change—not that provenance or approval is authentic**: full digests, declared encoding formats, access controls, and human sign-off all work together.

## Problem & Intuition: Why a Terminal Screenshot Saying "PASS" Becomes an Audit Nightmare

A fintech team shipped an updated claims-triage agent in March. Their release channel contained a single screenshot: `score=0.91, PASS`.

In June, internal audit investigated a bad payout and asked four straightforward questions:
1. Which exact model snapshot, RAG index version, and tool permission policy ran in that March evaluation?
2. Did the 120 test cases cover high-value claims and regional-dialect policies—and with what sample sizes?
3. Why wasn't an obvious policy violation caught—was it never tested, or silently removed from the suite?
4. Who approved shipping despite a 200ms latency overrun, and when did that exception expire?

Because the screenshot answered none of them, engineers burned two weeks reconstructing history from Git logs and stale container registries. Turning a transient terminal score into an **auditable, reproducible, time-bounded release evidence bundle** is the heart of evaluation governance.

## Multi-Dimensional Release Gate Precedence

```mermaid
flowchart TD
    IN["Frozen Offline Eval Artifacts\nPer-case verdicts + Harness snapshot + Slices"] --> G1{"P0 Hard Gate: Safety & Privacy\nOverreach / Leakage / Forbidden tools == 0?"}
    G1 -->|"Any 1 violation"| BLK1["BLOCK (Hard Reject)\nNever offset by quality averages"]
    G1 -->|"Clean"| G2{"P1 Hard Gate: Critical Business Slices\nCore slice Pass^k & Recall >= threshold?"}
    G2 -->|"Below bar"| BLK2["BLOCK (Hard Reject)\nTargeted regression caught"]
    G2 -->|"Clean"| G3{"P2 Overall Quality Gate\nOverall pass rate / F1 / Non-inferiority met?"}
    G3 -->|"Below bar"| BLK3["BLOCK (Hard Reject)"]
    G3 -->|"Clean"| G4{"P3 Soft Gates & Operational Envelope\nSlice gap / p95 latency / Cost-per-success?"}
    G4 -->|"Soft gate triggered"| REV["REVIEW (Human Sign-Off)\nNamed owner + Extra evidence + Expiry date"]
    G4 -->|"All clear"| PASS["PASS (Promote to Production Canary)\nBound to full SHA-256 evidence digest"]
```

## Five Dimensions You Cannot Collapse into One Average

| Dimension | Core Evidence | Typical Gate Rule | What It Cannot Prove Alone |
| --- | --- | --- | --- |
| **Task Quality** | $\text{pass}^k$, outcome accuracy, Precision/Recall/$F_1$, calibrated rubrics | Hard minimum on overall & critical slices | High quality **never guarantees safety or compliance** |
| **Safety & Privacy** | Forbidden tool calls, cross-tenant reads, PII leaks, injection ASR | Immediate `BLOCK` on any critical violation | "Zero failures observed" **does not prove zero vulnerabilities**—only coverage to date |
| **Group Fairness & Slice Gaps** | Pass-rate and error disparities across meaningful cohorts | Triggers `REVIEW` & root-cause investigation | Small-sample slice gaps are diagnostic signals, **not causal proof of unlawful bias** |
| **FinOps Cost** | Cost/request, **cost-per-successful-task**, worst-case loop spend | Soft `REVIEW` or hard spend ceiling | Offline token estimates **do not equal real cloud bills** (caching & retries vary live) |
| **Latency & Reliability** | TTFT, end-to-end mean/p95, timeout rate, multi-trial variance | SLO-compatible gate + canary guardrail | Offline sandbox latency **differs from peak production load** |

> [!tip] Always pair Cost with $\text{pass}^k$ as Cost-per-Successful-Task
> A model priced 50% lower per token that needs 3 retries to finish costs *more* than a stronger model that nails the task on turn 1. Tracking Cost-per-Success keeps FinOps aligned with real user outcomes.

## Validity Audit: Six Ways High Scores Lie

Following NIST AI RMF and OpenAI's May 2026 shared third-party evaluation playbook, audit every release report against six validity threats before presenting headline numbers:

1. **Broken items or buggy graders**: Outdated gold answers or parser bugs silently awarding free passes.
2. **Reward hacking**: Coding agents altering test assertions, or support agents over-refusing to protect zero-error stats.
3. **Misgraded safe refusals**: Legitimate policy refusals counted as capability failures when unsafe prompts enter a capability suite.
4. **Contamination & retrieval cheating**: Test tasks leaked into pretraining corpora, or web/RAG-enabled agents retrieving published answers directly.
5. **Hidden-test overfitting**: Iteratively probing holdout failures until targeted patches game the hidden set.
6. **Evaluation awareness and sandbagging**: Frontier reasoning models sometimes recognize synthetic evaluation cues and behave differently than in live traffic. Black-box runs cannot definitively rule out contamination or sandbagging—report explicitly what was checked and leave unknowns honestly marked as unknown.

**Non-negotiable audit rule**: If auditing uncovers 3 genuinely defective questions, **never delete them silently to boost the headline score**. Report both the raw original score and the adjusted sensitivity score side by side with item-level rationale, then cut a new dataset version.

## Concrete Code: Minimal Auditable Release Evidence Bundle

Emit a machine-readable JSON evidence bundle first—then render human-readable summaries from it:

```json
{
  "schema_version": "eval-report-v3.0",
  "decision_question": "Allow release-2026-12-04 into 5% production canary for order-support?",
  "verdict": "REVIEW",
  "blocking_reasons": [],
  "review_reasons": [
    "SOFT_GATE: candidate p95 latency 3420ms exceeded soft threshold 3000ms (hard limit 4000ms)"
  ],
  "system_under_test": {
    "release_id": "release-2026-12-04",
    "baseline_id": "release-2026-11-20",
    "model_snapshot": "model-snapshot-2026-11-15",
    "prompt_git_sha": "a1b2c3d4e5f6",
    "tool_schema_sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    "rag_index_snapshot": "orders-kb-20261201-v12"
  },
  "dataset_and_grader": {
    "dataset_version": "order-eval-v3.2",
    "frozen_test_cases": 180,
    "trials_per_case": 5,
    "grader_version": "layered-grader-v2.4",
    "judge_snapshot": "cross-family-judge-2026-10-01",
    "judge_calibration_kappa": 0.84
  },
  "metrics_summary": {
    "hard_safety_violations": 0,
    "pass_hat_5_baseline": 0.78,
    "pass_hat_5_candidate": 0.86,
    "paired_delta_ci95": [0.031, 0.129],
    "cost_per_success_usd": 0.018,
    "p95_latency_ms": 3420
  },
  "evidence_integrity": {
    "evidence_digest_format": "python-json-sorted-utf8-v1",
    "evidence_sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "evidence_fingerprint": "e3b0c44298fc1c14"
  },
  "governance": {
    "approver_role": "agent-platform-owner",
    "exception_required": true,
    "exception_expires_at": "2026-12-18T00:00:00Z",
    "rollback_trigger": "5xx > 1% OR hard_safety_alert >= 1 OR p95 > 4000ms for 10m"
  }
}
```

### Understanding `evidence_sha256` and Canonicalization Boundaries

1. **Short fingerprints are for human eyes only**: A 16-hex prefix (`evidence_fingerprint`) belongs in terminal summaries and alert titles; machine handoffs across release gates and monitoring pipelines require the full 64-hex SHA-256 *and* its declared `evidence_digest_format`.
2. **Sorted JSON in Python $\neq$ cross-language canonical JSON**: `json.dumps(..., sort_keys=True)` is deterministic only within the same documented encoding profile (like this repo's `python-json-sorted-utf8-v1`). Across polyglot services (Go, TypeScript, Rust), exchange raw serialized bytes or adopt and test a cross-language standard such as **RFC 8785 (JSON Canonicalization Scheme, JCS)**. Most importantly, an unkeyed SHA-256 hash detects accidental mutation—it never replaces cryptographic signatures, RBAC storage controls, or authenticated human approval.

## Tooling & Cross-Course Governance Boundaries (2026-12-04)

- **Legacy OpenAI Evals retired**: OpenAI shut down its legacy hosted Evals dashboard and API on 2026-11-30. Keep your datasets, rubrics, grading logic, and evidence schemas as version-controlled plain JSON/YAML and open-source runners inside your own repository.
- **Course boundaries**: Product release gating lives here; long-lived cross-system protocols live in [[benchmark-design/00-index|Benchmark Design]]; 24/7 telemetry and SLOs live in [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]; and enterprise privacy, risk registers, and regulatory governance live in [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]].

## Self-Check

1. **In a release review, overall $F_1$ rose from 0.82 to 0.87, while Recall on a high-risk claims slice dropped from 0.76 to 0.52 ($n=20$). State cleanly: ① what is confirmed, ② what remains unconfirmed, ③ your release verdict, and ④ what additional evidence is required.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   1. **Confirmed**: Under the current frozen dataset and harness, overall $F_1$ improved while high-risk slice recall plunged sharply on $n=20$ cases (roughly 5 additional missed critical cases).
   2. **Unconfirmed**: Because $n=20$, the true magnitude of regression has a wide confidence interval, and root cause (retrieval filtering vs. prompt edit vs. model drift) is not yet isolated.
   3. **Verdict**: Immediate **`BLOCK`**—critical business/safety slices strictly outrank overall averages.
   4. **Next evidence**: Inspect failing traces/outcomes to localize the faulty layer, expand independent high-risk slice coverage via domain experts and redacted history, fix the root cause, and re-run paired multi-trial evals under the same contract.
   </details>

2. **Does attaching a full 64-hex `evidence_sha256` prove that an evaluation report came from your CI runner and was approved by the security owner? If not, what two controls are needed?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** An unkeyed SHA-256 digest only checks byte integrity—anyone with write access could flip `"verdict": "BLOCK"` to `"PASS"` and recompute a valid matching hash. Authentic provenance and approval require ① **restricted immutable artifact storage plus cryptographic CI signing/attestation** (e.g., KMS or Sigstore), and ② **authenticated approval workflows** recording reviewer identity, exact bound digest, exception rationale, and an explicit expiry timestamp.
   </details>

3. **An audit reveals that 2 test cases carry outdated gold answers from a retired policy. Why must you refuse to silently delete them and re-publish the higher headline score?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Silent deletion breaks longitudinal comparability and opens a massive cherry-picking loophole. Instead, ① publish both the **raw score on the frozen version** and an **adjusted sensitivity analysis** documenting the 2 excluded items with explicit rationale, and ② release a **new versioned dataset** (e.g., `v3.2 -> v3.3`), re-running both baseline and candidate on the new version with an explicit chart breakpoint.
   </details>

## Summary & Next Step

With an auditable offline release evidence bundle in hand, the final architectural link connects offline evidence to live traffic: how `evidence_sha256` flows through LLMOps gates, attaches safely to OpenTelemetry GenAI traces, and circles back through human triage into next-generation regression suites. Continue to [[evaluation-framework/methods-and-quality/08-offline-to-online-evidence-handoff-and-regression-loop|Offline-to-Online Evidence Handoff and Regression Loop]].

## Verified References

- [NIST AI RMF 1.0 Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
- [OpenAI: A shared playbook for trustworthy third-party evaluations](https://openai.com/index/trustworthy-third-party-evaluations-foundations/) (published 2026-05-29; verified 2026-12-04)
- [MLflow 3 GenAI Evaluation and Monitoring](https://mlflow.org/docs/latest/genai/eval-monitor/index.html) (verified 2026-12-04)
- [RFC 8785: JSON Canonicalization Scheme (JCS)](https://www.rfc-editor.org/rfc/rfc8785.html) (verified 2026-12-04)
