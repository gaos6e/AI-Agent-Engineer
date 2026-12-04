---
title: "Benchmark Design and Contamination-Resistant Evals"
aliases:
  - AI Benchmark Design
  - Benchmark Design
tags:
  - ai-agent-engineer
  - benchmark
  - learning-path
difficulty: advanced
estimated_hours: "8-12"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "NIST AI 600-1, MLPerf Inference, HELM, BetterBench, SWE-bench Verified, TAU-bench, OSWorld, and GAIA literature verified through 2026-12-04; Stanford CRFM HELM entered maintenance mode on 2026-06-01"
ai_learning_stage: "6. Evaluation, Data Flywheels & LLMOps"
ai_learning_order: 52
ai_learning_schema: 2
ai_learning_id: benchmark-design
ai_learning_domain: evaluation-and-ops
ai_learning_catalog_order: 5200
ai_learning_hard_prerequisites:
  - evaluation
ai_learning_track_agent_platform_order: 520
ai_learning_track_agent_platform_kind: core
lang: en
translation_key: Benchmark设计/00-目录.md
translation_source_hash: 68f152de20e449367bf4dd736cd792f16f10daf2c937d4b7e508aaa860491442
translation_route: zh-CN/Benchmark设计/00-目录
translation_default_route: zh-CN/Benchmark设计/00-目录
---

# Benchmark Design and Contamination-Resistant Evals

> [!abstract] Core Mental Model
> - **A benchmark is a versioned, auditable, long-lived comparison contract—not "500 questions plus a mean score"**: it freezes task space, execution protocol, budgets, state resets, and reporting semantics across systems and quarters.
> - **2026 agent benchmarks live inside real executable environments**: moving beyond static Q&A to **SWE-bench Verified** (real Git repos & unit tests), **$\tau$-bench** (database end states & $\text{pass}^k$), **OSWorld** (full desktop VMs), and **GAIA** (tiered multi-step assistant tasks).
> - **Contamination and saturation are the twin killers of static test sets**: without canary guards, n-gram/perturbation detection, temporal cutoffs, and difficulty ladders, public benchmarks turn into memorization contests within a year.
> - **Rankings without statistical power and protocol parity are theater**: 50 tasks cannot distinguish 82% from 85%, and giving one candidate an extra retry breaks comparability altogether.

## Course Positioning in 2026 Engineering

Once you master [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]], you can gate individual product PRs and canary rollouts. Platform and reliability engineers soon face a harder challenge: *"How do we fairly compare six foundation-model vendors, three agent architectures, or fine-tuned models over the next 12 months—making sure high scores reflect real generalization rather than leaked answers or hidden retries?"*

This course builds durable, **contamination-resistant, saturation-resistant benchmark engineering** around four pillars:

1. **Real-environment agent benchmarks**: Dissect how **SWE-bench Verified**, **$\tau$-bench**, **OSWorld**, and **GAIA** structure reproducible environments, state resets, execution-based verifiers, and difficulty tiers.
2. **Contamination & exposure governance**: Separate pretraining leakage, **runtime discoverability** (web/RAG agents searching published solutions live), and developer adaptive overfitting using canary GUIDs, n-gram/perturbation checks, and post-cutoff temporal splits.
3. **Statistical power & saturation resistance**: Calculate Minimum Detectable Effect (MDE) before authoring tasks, and fight ceiling saturation with multi-tier difficulty ladders and living-benchmark versioning.
4. **Anti-gaming leaderboards & protocol parity**: Enforce `INCOMPARABLE` ahead of any ranking whenever budgets, tools, or reset policies diverge.

> [!info] Factual & Version Boundary (Verified 2026-12-04)
> Public leaderboard rankings churn weekly; this curriculum focuses on timeless methodology rather than ephemeral SOTA numbers. Note that Stanford CRFM officially placed **HELM into maintenance mode on 2026-06-01**—we retain HELM's holistic scenario-design concepts as methodological references rather than recommending it as an actively expanding default framework.

## Course Architecture Map

```mermaid
flowchart TD
    A["01 From Claim to Benchmark Contract\nSUT Boundary / Protocol / Non-Goals"] --> B["02 Task Space & Stratification\nCore Set / Stress Set / Coverage Gaps"]
    B --> C["03 Splits, Leakage & Contamination\nCanary / n-gram / Live Search / Exposure Log"]
    C --> D["04 Baselines & Comparable Runs\nParity Budgets / Missing vs Unknown / INCOMPARABLE"]
    D --> E["05 Reproducibility & Statistical Power\nMDE Sizing / Paired Bootstrap / Report Card"]
    E --> F["06 Leaderboards & Saturation Resistance\nGoodhart Risk / Difficulty Ladders / Sunsetting"]
    F --> G["07 Real Agent Environments & Trials\nSWE-bench Verified / TAU-bench / OSWorld / GAIA"]
    G --> H["08 Project: Maintainable Benchmark\n42 Unittests / 4 CLI Scenarios"]
```

## Where This Course Fits in the Curriculum

This is an advanced core module in **Evaluation, Data Flywheels & LLMOps** with [[evaluation-framework/00-index|Agent Evaluation Framework]] as its hard prerequisite:

- **Upstream foundations**: [[evaluation-framework/00-index|Evaluation Framework]] (task, trial, grader, outcome) and [[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]] (sampling and power).
- **Adjacent courses**:
  - [[synthetic-data-and-flywheel/00-index|Synthetic Data and Production Data Flywheels]]: Generate targeted combinatorial edge cases while keeping synthetic labels explicit and calibrated against real holdouts.
  - [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]: Surface live distribution drift and emerging failures that trigger new benchmark versions.
  - [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]]: Govern public disclosure boundaries, data licensing, and sign-off on high-stakes claims.

## Recommended Learning Sequence

| # | Lesson | Core Engineering Problem Solved | Est. Time |
| --- | --- | --- | --- |
| 1 | [[benchmark-design/foundations-and-design/01-from-claim-to-benchmark-contract\|01 From Claim to Benchmark Contract]] | Lock claims, SUT boundaries, non-goals, and semantic versioning in an executable Benchmark Card | 25 min |
| 2 | [[benchmark-design/foundations-and-design/02-task-space-representativeness-and-stratification\|02 Task Space & Stratification]] | Map a six-axis coverage matrix and gap table while separating core vs. stress slices | 25 min |
| 3 | [[benchmark-design/foundations-and-design/03-data-splits-leakage-and-contamination\|03 Splits, Leakage & Contamination]] | Enforce group/temporal splits, canary/n-gram/perturbation checks, and four-chain exposure logs | 35 min |
| 4 | [[benchmark-design/methods-and-quality/04-baselines-metrics-and-comparable-runs\|04 Baselines & Comparable Runs]] | Freeze equivalent run protocols and enforce Missing vs. Unknown vs. `INCOMPARABLE` | 30 min |
| 5 | [[benchmark-design/methods-and-quality/05-reproducibility-statistics-and-results-reporting\|05 Reproducibility & Statistical Power]] | Size benchmarks via MDE/power math and publish verifiable SHA-256 report cards | 35 min |
| 6 | [[benchmark-design/methods-and-quality/06-leaderboard-mechanics-anti-gaming-and-maintenance\|06 Leaderboards & Saturation Resistance]] | Defend against Goodhart gaming and ceiling saturation using ladders, submission budgets, and sunsets | 30 min |
| 7 | [[benchmark-design/methods-and-quality/07-agent-environment-state-and-repeated-runs\|07 Agent Environments & Repeated Runs]] | Dissect SWE-bench Verified, $\tau$-bench, OSWorld, and GAIA resets, verifiers, and $\text{pass}^k$ | 40 min |
| 8 | [[benchmark-design/project-and-self-check/08-build-a-maintainable-benchmark\|08 Project: Maintainable Benchmark]] | Run a zero-dependency offline benchmark engine exercising `INCOMPARABLE`, `BLOCK`, and 42 tests | 45 min |

## Hands-On Capstone Entry

- **Capstone Lab**: [[benchmark-design/project-and-self-check/08-build-a-maintainable-benchmark|Project: Build a Maintainable Benchmark]]. Uses only the Python 3 standard library to demonstrate `PASS`, critical safety `BLOCK`, protocol `INCOMPARABLE`, and split-contamination contract error (exit code `2`) backed by 42 `unittest` cases.

## Mastery Checklist

- [ ] Author a complete Benchmark Card covering claim, SUT boundary, critical hard gates, resource metrics, and $\ge 3$ explicit non-goals.
- [ ] Size a benchmark using paired Minimum Detectable Effect (MDE) and statistical power math before writing tasks.
- [ ] Enforce group/temporal splits plus canary, n-gram, perturbation, and runtime-discoverability contamination audits.
- [ ] Contrast the harness, reset, verification, and failure modes of SWE-bench Verified, $\tau$-bench, OSWorld, and GAIA.
- [ ] Reject mismatched execution protocols as `INCOMPARABLE` rather than ranking unequal budgets side by side.
- [ ] Design difficulty ladders, submission budgets, Pareto leaderboards, major-version boundaries, and sunset criteria.

## Verified References

All sources below are official specifications, rulesets, or seminal papers (verified 2026-12-04):

- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1)
- [Jimenez et al. (2024) & OpenAI (2024): SWE-bench & SWE-bench Verified](https://github.com/SWE-bench/SWE-bench)
- [Yao et al. (2024): $\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045)
- [Xie et al. (2024): OSWorld: Benchmarking Multimodal Agents for Open-Ended Tasks in Real Computer Environments](https://arxiv.org/abs/2404.07972)
- [Mialon et al. (2023): GAIA: A Benchmark for General AI Assistants](https://arxiv.org/abs/2311.12983)
- [Reuel et al. (2024): BetterBench: Assessing AI Benchmarks, Uncovering Issues, and Establishing Best Practices](https://openreview.net/forum?id=hcOq2buakM)
- [Liang et al. (2022): Holistic Evaluation of Language Models (HELM)](https://openreview.net/forum?id=iO4LZibEqW) (repository in maintenance mode since 2026-06-01)
- [Dehghani et al. (2021): The Benchmark Lottery](https://arxiv.org/abs/2107.07002)
- [MLPerf Inference Rules & MLCommons Policies](https://github.com/mlcommons/inference_policies/blob/master/inference_rules.adoc)
- [Gebru et al. (2021): Datasheets for Datasets](https://www.microsoft.com/en-us/research/publication/datasheets-for-datasets/)
- [Mitchell et al. (2019): Model Cards for Model Reporting](https://research.google/pubs/model-cards-for-model-reporting/)
