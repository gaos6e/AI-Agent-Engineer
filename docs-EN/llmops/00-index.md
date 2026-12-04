---
title: "LLMOps, Release Governance, and FinOps"
tags:
  - ai-agent-engineer
  - llmops
  - finops
  - learning-path
aliases:
  - LLMOps
  - Large Language Model Operations
  - LLMOps Learning Path
difficulty: advanced
estimated_hours: "12-16"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "OpenAI Production Best Practices, MLflow 3, OpenTelemetry GenAI Semantic Conventions, NIST AI 600-1, NIST SP 800-61 Rev. 3, and Kubernetes Rollout docs verified through 2026-12-04; OpenAI's legacy Evals platform retired on 2026-11-30"
ai_learning_stage: "6. Evaluation, Data Flywheels & LLMOps"
ai_learning_order: 55
ai_learning_schema: 2
ai_learning_id: llmops
ai_learning_domain: evaluation-and-ops
ai_learning_catalog_order: 5500
ai_learning_hard_prerequisites:
  - evaluation
ai_learning_track_agent_app_order: 560
ai_learning_track_agent_app_kind: optional
ai_learning_track_agent_platform_order: 560
ai_learning_track_agent_platform_kind: core
lang: en
translation_key: LLMOps/00-目录.md
translation_source_hash: cdf5b91e9b50839048650d2b0158e1bb1e89da7b270dd36290ac0bf26763fe1d
translation_route: zh-CN/LLMOps/00-目录
translation_default_route: zh-CN/LLMOps/00-目录
---

# LLMOps, Release Governance, and FinOps

> [!abstract] Core Mental Model
> - **LLMOps absorbs classic MLOps artifact registries and reproducible CI/CD pipelines, expanding the release unit into an Immutable Release Bundle**: editing any single piece—model snapshot, prompt, tool schema, RAG index snapshot, or guardrail policy—creates a brand-new system.
> - **Direct provider calls scattered across microservices fail in production**: centralize auth, hierarchical RPM/TPM/budget quotas, cascading timeout deadlines, circuit breakers, validated fallbacks, and OTel telemetry inside an **AI Gateway**.
> - **Measure FinOps strictly by Cost-per-Successful-Task**: KV prefix caching, tenant-isolated exact caching, and semantic caching carry vastly different safety and leakage tradeoffs—and swapping to a cheaper model that triggers 2x retries actually raises total spend.
> - **Govern live changes with shadow sandboxing, sticky-session canaries, and automated rollback gates**: against silent provider drift, switch only to pre-validated Fallback Manifests—never ad-hoc model swaps in `except` blocks.

## Course Positioning: Unifying Classic MLOps & 2026 LLMOps

In v3.0, proven MLOps production engineering—**model/artifact registries, immutable lineage, reproducible evaluation gates, shadow/canary progressive delivery, and automated rollbacks**—is unified directly inside this course alongside LLM-native **AI Gateways, KV/semantic caching FinOps, OTel GenAI privacy boundaries, and silent provider drift detection**.

If [[evaluation-framework/00-index|Agent Evaluation Framework]] teaches how to measure accurately and [[observability-and-monitoring/00-index|Observability & OTel Monitoring]] teaches how to see clearly, this course solves the hardest final mile: **shipping every change safely, cost-effectively, and reversibly into live traffic**.

## Course Architecture & Release-Governance Loop

```mermaid
flowchart TD
    A["01 Immutable Release Bundles & Registry\nModel + Prompt + Tool + RAG + Guardrail Lineage"] --> B["02 AI Gateway, Quotas & Resilience\nRPM/TPM Isolation / Deadline Budgets / Circuit Breakers"]
    B --> C["03 Caching, Latency & FinOps\nKV Prefix Cache / Exact & Semantic Safety / Ledger"]
    C --> D["04 Traces & Privacy Boundaries\nOTel GenAI Metadata / 5-Step Redaction / Lineage"]
    D --> E["05 Reproducible Offline Eval Gates\nCI/CD Gating / Anti-Overfitting Regression Suites"]
    E --> F["06 Shadow, Canary & Rollback Governance\nSide-Effect Isolation / Sticky Routing / Full Rollback"]
    F --> G["07 Continuous Eval & Silent Provider Drift\nCanary Probes / 5 Drift Types / Validated Fallbacks"]
    G --> H["08 LLM Incident Response & Improvement\nNon-5xx Triage Matrix / Side-Effect Cleanup / Review"]
    H --> I["09 Project: Offline Release Gate & Audit\n74 Unittests / 7 Online Canary Decisions"]
```

## Where This Course Fits in the Curriculum

This course caps the **Evaluation, Data Flywheels & LLMOps** domain (hard prerequisite: [[evaluation-framework/00-index|Evaluation Framework]]) and is **core** for Agent Platform, Safety & Reliability Engineers:

- **Upstream building blocks**: [[llm-api-integration/00-index|LLM API Integration]], [[prompt-engineering/00-index|Prompt Engineering]], [[rag/00-index|RAG]], [[tool-calling/00-index|Tool Calling]], and [[evaluation-framework/00-index|Evaluation Framework]].
- **Adjacent courses**:
  - [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]: Powers the OTel GenAI traces, burn-rate alerts, and [[observability-and-monitoring/production-monitoring/05-dashboards-and-diagnostic-views|Diagnostic Dashboards]] feeding automated canary rollbacks.
  - [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]]: Integrates self-hosted vLLM / SGLang clusters into your AI gateway and KV-cache routing tier.
  - [[ai-safety/00-index|Agent Security]] and [[privacy-and-governance/00-index|Privacy Engineering & AI Governance]]: Define threat controls, data residency, and approvals enforced here as hard release gates.

## Recommended Learning Sequence

| # | Lesson | Core Engineering Problem Solved | Est. Time |
| --- | --- | --- | --- |
| 1 | [[llmops/foundations-and-lifecycle/01-release-units-and-version-lineage\|01 Release Units & Version Lineage]] | Unify MLOps registries into 10-component immutable Release Manifests blocking floating aliases | 30 min |
| 2 | [[llmops/production-engineering/02-gateways-quotas-and-resilience\|02 Gateways, Quotas & Resilience]] | Engineer AI Gateways with priority RPM/TPM lanes, deadline propagation, circuit breakers, and safe retries | 35 min |
| 3 | [[llmops/production-engineering/03-caching-latency-and-cost\|03 Caching, Latency & FinOps]] | Optimize KV prefix caches, isolate exact cache keys by tenant/ACL, avoid semantic-cache leaks, track FinOps | 35 min |
| 4 | [[llmops/production-engineering/04-traces-and-privacy-boundaries\|04 Traces & Privacy Boundaries]] | Bind release digests onto OTel GenAI traces under fail-closed redaction and opt-in content rules | 30 min |
| 5 | [[llmops/foundations-and-lifecycle/05-offline-evaluation-gates-and-regression-suites\|05 Offline Eval Gates & Regression]] | Build reproducible CI/CD release gates with `INCOMPARABLE` protection and regression hygiene | 30 min |
| 6 | [[llmops/production-engineering/06-canary-rollback-and-change-management\|06 Canary, Rollback & Change Mgmt]] | Ship sandboxed shadow traffic, sticky-session canaries, automated rollback gates, and full-manifest rollbacks | 35 min |
| 7 | [[llmops/production-engineering/08-continuous-evaluation-provider-drift-and-governance\|07 Continuous Eval & Provider Drift]] | Catch silent provider drift via scheduled canary probes and enforce validated Fallback Manifests | 35 min |
| 8 | [[llmops/production-engineering/07-incident-response-and-continuous-improvement\|08 Incident Response & Improvement]] | Triage non-5xx agent failures by component, reconcile side effects, and turn postmortems into CI gates | 30 min |
| 9 | [[llmops/project-and-self-check/08-offline-release-gate-project-and-self-check\|09 Project: Offline Release Gate]] | Run zero-dependency candidate gates, 7 online canary outcomes, and 74 strict unit tests | 45 min |

## Quick-Start Hands-On Check

Jump straight into [[llmops/project-and-self-check/08-offline-release-gate-project-and-self-check|Project: Offline Release Gate and Self-Check]] (`content/example-resources/en/llmops/examples/`, zero external dependencies, 74 standard-library `unittest` cases):

### macOS / Linux (Bash)

```bash
python3 -B "content/example-resources/en/llmops/examples/release_gate.py" \
  audit --release-id release-safe --observation-id obs-healthy
```

### Windows (PowerShell 7)

```powershell
python -B "content/example-resources/en/llmops/examples/release_gate.py" `
  audit --release-id release-safe --observation-id obs-healthy
```

## Mastery Checklist

- [ ] Define an immutable Release Manifest pinning code, model snapshot, prompt SHA, tool schemas, RAG snapshot, guardrails, routing, and pricing policy.
- [ ] Design an AI Gateway enforcing RPM/TPM/concurrency/budget quotas, priority lanes, cascading deadlines, and pre-validated fallbacks.
- [ ] Compare KV prefix caching, tenant/ACL-keyed exact caching, and semantic caching tradeoffs without creating cross-tenant leaks.
- [ ] Orchestrate offline `PROMOTE`, side-effect-isolated shadow traffic, sticky-session canaries, and full-manifest rollbacks.
- [ ] Detect silent provider drift via scheduled golden canary probes and concurrent controls rather than blind model swapping.
- [ ] Run all 74 tests across normal, `-O`, `-W error`, and `-O -W error` modes and explain every gate decision boundary.

## Verified References

All references verified 2026-12-04 (always verify current provider APIs, pricing, retention policies, and package versions prior to deployment):

- [OpenAI Production Best Practices](https://developers.openai.com/api/docs/guides/production-best-practices)
- [OpenAI Prompt Caching & Latency/Cost Optimization](https://developers.openai.com/api/docs/guides/prompt-caching)
- [OpenAI Data Controls](https://developers.openai.com/api/docs/guides/your-data)
- [MLflow 3 for GenAI Applications & Model Registry](https://mlflow.org/docs/latest/genai/overview/)
- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai)
- [Kubernetes Deployments & Canary Rollout Concepts](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1)
- [NIST SP 800-61 Rev. 3: Incident Response](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- [RFC 8785: JSON Canonicalization Scheme (JCS)](https://www.rfc-editor.org/rfc/rfc8785.html)
