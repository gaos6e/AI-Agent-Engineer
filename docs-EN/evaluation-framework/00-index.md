---
title: "Agent Evaluation Framework and Regression Loops"
aliases:
  - AI Evaluation
  - LLM and Agent Evaluation
  - Evaluation Framework
tags:
  - ai-agent-engineer
  - evaluation
  - learning-path
difficulty: intermediate
estimated_hours: "12-16"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "NIST AI RMF, Anthropic Agent Evals, TAU-bench (pass^k), OpenTelemetry GenAI, MLflow 3, and original evaluation papers verified through 2026-12-04; OpenAI's legacy Evals platform retired on 2026-11-30"
ai_learning_stage: "6. Evaluation, Data Flywheels & LLMOps"
ai_learning_order: 51
ai_learning_schema: 2
ai_learning_id: evaluation
ai_learning_domain: evaluation-and-ops
ai_learning_catalog_order: 5100
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 500
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 500
ai_learning_track_rag_kind: core
ai_learning_track_agent_platform_order: 500
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 500
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: 评测体系/00-目录.md
translation_source_hash: f9c54a188d6ef776385c87abcb8ef51d0094df7512f5e1bcb67cfbadc3cd6796
translation_route: zh-CN/评测体系/00-目录
translation_default_route: zh-CN/评测体系/00-目录
---

# Agent Evaluation Framework and Regression Loops

> [!abstract] Core Mental Model
> - **Evaluation is not "running a score on a model"—it is translating a shipping decision into a repeatable verification contract**: define the exact release claim first, then design tasks, graders, and hard risk gates around it.
> - **Agent evaluation must distinguish lucky single-shot capability ($\text{pass}@k$) from enterprise consistency ($\text{pass}^k$)**: in multi-turn tool-using systems, a 70% single-trial success rate collapses to just 16.8% on $\text{pass}^5$.
> - **Anchor with deterministic assertions, scale with calibrated LLM judges, and hold the line with human arbitration**: checking only final prose misses unauthorized tool calls, hidden state side effects, and judge bias.
> - **Offline evals and production monitoring connect through a one-way, auditable evidence chain**: production incidents flow through human triage, redaction, and minimal reproduction before entering a new versioned regression dataset—never auto-written into a frozen test split.

## Course Positioning in 2026 Production Engineering

In deterministic software engineering, unit and integration tests give crisp pass/fail signals: identical inputs produce identical outputs. Production LLM and agent systems break that assumption. You are shipping a **stochastic runtime that plans across multiple turns, calls external tools, and mutates databases or filesystems**. Relying on ad-hoc "vibe checking" over ten sample chats guarantees regressions: fixing one prompt quietly breaks ten workflows, or worse, lets an agent issue unauthorized refunds in production.

This course builds a **vendor-neutral, portable, auditable evaluation stack** designed for 2026 agent engineering, resting on four pillars:

1. **Statistical rigor for stochastic agents**: Master $\text{pass}@k$ vs. $\text{pass}^k$ (from $\tau$-bench), paired family-cluster bootstrap confidence intervals, confusion matrices, and tail-latency reporting so random sampling noise never masquerades as progress.
2. **Layered multi-turn trajectory and outcome grading**: Decompose failures across retrieval, citation fidelity, intent planning, tool arguments, multi-turn trajectory invariants, and real environment outcomes—never mistaking an agent claiming "done" for a verified database write.
3. **LLM-as-a-Judge calibration and adversarial defense**: Tame position bias, verbosity bias, self-preference, and judge prompt injection using blind human gold sets, A/B position swapping, Cohen's $\kappa$, and adversarial calibration suites.
4. **Offline-to-online regression loops**: Link immutable release manifests, SHA-256 evaluation digests, OpenTelemetry GenAI traces, and human-triaged regression suites into a single end-to-end evidence chain.

> [!info] Factual & Tooling Boundary (Verified 2026-12-04)
> Hosted evaluation UIs churn quickly (for example, OpenAI retired its legacy Evals platform and dashboard on 2026-11-30). This curriculum teaches durable, vendor-neutral engineering fundamentals; every hands-on lab uses only the Python 3.12+ standard library and runs completely offline with zero API keys. Where open-source tooling such as MLflow 3 is referenced, we explicitly separate classic ML (`mlflow.models.evaluate()`) from GenAI (`mlflow.genai.evaluate()`) APIs; always pin concrete package versions in production.

## Course Architecture Map

```mermaid
flowchart TD
    A["01 Objectives & Basic Units\nClaim / Harness / Trace / Outcome"] --> B["02 Cases, Datasets & Stratification\nProd Slices / Stress Sets / Family Isolation"]
    B --> C["03 Deterministic Assertions & Rubrics\nCode Graders / Anchored Rubrics / Hard Gates"]
    C --> D["04 Human & Model-Based Review\nJudge Calibration / Bias / Injection Defense"]
    D --> E["05 Layered RAG & Agent Evaluation\nRetrieval / Citations / Trajectory / Final State"]
    E --> F["06 Offline, Online, Stats & Regression\nPass@k vs Pass^k / Cluster Bootstrap"]
    F --> G["07 Reporting, Audit & Governance\nMulti-Dim Gates / Validity Audit / Sign-Off"]
    G --> H["08 Offline-to-Online Regression Loop\nSHA-256 Lineage / OTel Correlation / Triage"]
    H --> I["09 Project: Offline Layered Eval Pipeline\n43 Unittests / 3 Exit-Code Contracts"]
```

## Where This Course Fits in the Curriculum

This course opens the **Evaluation, Data Flywheels & LLMOps** domain and is a **core requirement** across all four engineering tracks (Agent Application & Coding, RAG & Knowledge, Agent Platform & Reliability, and Multimodal & Real-Time):

- **Helpful background**: Quantitative intuition ([[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]]), retrieval-generation pipelines ([[rag/00-index|Reranking, Agentic RAG, and GraphRAG]]), and agent runtimes ([[agent-core/00-index|Agent Core Runtime]], [[tool-calling/00-index|Tool Calling and ACI Tool Design]]).
- **Downstream connections**:
  - [[benchmark-design/00-index|Benchmark Design and Contamination-Resistant Evals]]: Step up from product release gating to long-lived, cross-system, contamination-resistant public or internal benchmarks.
  - [[synthetic-data-and-flywheel/00-index|Synthetic Data and Production Data Flywheels]]: Generate controlled edge-case coverage when rare production scenarios are scarce, while validating real-world utility.
  - [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]: Continuously monitor production traces, SLOs, and cost signals using OpenTelemetry GenAI semantic conventions and [[observability-and-monitoring/production-monitoring/05-dashboards-and-diagnostic-views|Dashboards and Diagnostic Views]].
  - [[llmops/00-index|LLMOps, Release Governance, and FinOps]]: Wire offline eval gates directly into immutable release bundles, canary rollouts, and automated rollback triggers.

## Recommended Learning Sequence

| # | Lesson | Core Engineering Problem Solved | Est. Time |
| --- | --- | --- | --- |
| 1 | [[evaluation-framework/foundations-and-design/01-evaluation-objectives-and-basic-units\|01 Objectives and Basic Units]] | Turn release decisions into verifiable eval claims; separate task, trial, harness, trace, and outcome | 25 min |
| 2 | [[evaluation-framework/foundations-and-design/02-cases-datasets-and-stratification\|02 Cases, Datasets, and Stratification]] | Build representative plus high-risk datasets and enforce `family_id` split isolation | 30 min |
| 3 | [[evaluation-framework/methods-and-quality/03-deterministic-assertions-metrics-and-scoring-rules\|03 Deterministic Assertions & Rubrics]] | Build the grader pyramid: normalized code assertions, anchored rubrics, and hard-gate precedence | 30 min |
| 4 | [[evaluation-framework/methods-and-quality/04-human-review-and-model-based-evaluation\|04 Human & Model-Based Evaluation]] | Mitigate position, verbosity, self-preference, and injection bias in LLM-as-a-Judge workflows | 35 min |
| 5 | [[evaluation-framework/methods-and-quality/05-layered-rag-generation-and-agent-evaluation\|05 Layered RAG & Agent Evaluation]] | Attribute failures across 6 layers: retrieval, citations, planning, tool args, trajectories, and outcomes | 35 min |
| 6 | [[evaluation-framework/methods-and-quality/06-offline-online-statistics-and-regression\|06 Offline, Online, Stats & Regression]] | Master $\text{pass}@k$ vs. $\text{pass}^k$, paired cluster bootstrap CIs, and continuous regression cadence | 40 min |
| 7 | [[evaluation-framework/methods-and-quality/07-evaluation-reporting-audit-and-governance\|07 Reporting, Audit & Governance]] | Ship auditable multi-dimensional release reports and run contamination/sandbagging validity audits | 30 min |
| 8 | [[evaluation-framework/methods-and-quality/08-offline-to-online-evidence-handoff-and-regression-loop\|08 Offline-to-Online Regression Loop]] | Connect evals, release gates, OTel traces, and human triage via full SHA-256 lineage digests | 35 min |
| 9 | [[evaluation-framework/project-and-self-check/08-offline-layered-evaluation-pipeline\|09 Project: Offline Layered Eval Pipeline]] | Run a zero-dependency deterministic eval CLI with 43 tests and strict exit-code contracts | 45 min |

## Hands-On Practice & Linked Projects

- **Capstone Lab**: [[evaluation-framework/project-and-self-check/08-offline-layered-evaluation-pipeline|Project: Offline Layered Evaluation Pipeline]]. Uses only the Python 3 standard library to demonstrate strict JSON contract validation, `family_id` leakage blocking, deterministic multi-check graders, safety-first `BLOCK` precedence, fixed-seed paired bootstrap, full SHA-256 evidence digests, and 43 unit tests.
- **Layered RAG Companion**: [[rag/08-project-offline-cited-qa|Project: Offline Cited QA]] computes retrieval, context, and citation fact recall alongside abstention accuracy and non-disclosure gates rather than trusting a self-reported `evidence_present=true` boolean.
- **Cross-Course Lineage Walkthrough**: Pair this project with [[llmops/project-and-self-check/08-offline-release-gate-project-and-self-check|Project: Offline Release Gate]] and [[observability-and-monitoring/project-and-self-check/08-offline-monitoring-audit-project-and-self-check|Project: Offline Monitoring Audit]] to trace one versioned digest profile across offline evals, release gating, and online window audits.

## Mastery Checklist

- [ ] Write an executable eval contract specifying decision, population, baseline, hard risk gates, and evidence sources—and clearly separate `trace` from `outcome`.
- [ ] Partition datasets by `family_id` into train, development, and frozen test splits while reporting production-weighted metrics separately from stress slices.
- [ ] Combine deterministic code assertions, calibrated rubric judges, and human arbitration without averaging hard safety violations into quality means.
- [ ] Calibrate an LLM-as-a-Judge against blind human gold labels using A/B position swapping and injection adversarial sets, while retaining human sign-off on high-risk decisions.
- [ ] Explain the exact mathematical and product distinction between $\text{pass}@k$ and $\text{pass}^k$, and compute paired family-cluster bootstrap intervals.
- [ ] Convert production OTel trace anomalies into versioned regression cases through human triage, PII redaction, and minimal offline reproduction without mutating frozen test splits in place.

## Verified References

All sources below are official specifications, engineering guides, or original papers (verified 2026-12-04):

- [NIST AI Risk Management Framework (AI RMF 1.0) Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/)
- [NIST AI 600-1: Artificial Intelligence Risk Management Framework: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1)
- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- [Yao et al. (2024): $\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045)
- [Zheng et al. (2023): Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena](https://arxiv.org/abs/2306.05685)
- [OpenAI: Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) (methodological reference; legacy Evals platform retired 2026-11-30)
- [Google Cloud: Evaluate a judge model](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/evaluate-judge-model)
- [MLflow GenAI Evaluation and Monitoring](https://mlflow.org/docs/latest/genai/eval-monitor/index.html)
- [Es et al. (2024): RAGAS: Automated Evaluation of Retrieval Augmented Generation (EACL 2024)](https://aclanthology.org/2024.eacl-demo.16/)
- [RFC 8785: JSON Canonicalization Scheme (JCS)](https://www.rfc-editor.org/rfc/rfc8785.html)
- [NIST/SEMATECH e-Handbook of Statistical Methods: Confidence Intervals](https://www.itl.nist.gov/div898/handbook/prc/section1/prc14.htm)
