---
title: "Continuous Evaluation, Provider Drift, and Governance"
tags:
  - llmops
  - continuous-evaluation
  - provider-drift
aliases:
  - Continuous LLM Evaluation
  - Provider Drift Governance
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: LLMOps/02-生产工程/08-持续评测、供应商漂移与治理.md
translation_source_hash: af5cfa2b9a8bd794afb058b677bb9cc0b92f57f00df070b3f17144b25afa2da3
translation_route: zh-CN/LLMOps/02-生产工程/08-持续评测、供应商漂移与治理
translation_default_route: zh-CN/LLMOps/02-生产工程/08-持续评测、供应商漂移与治理
---

# Continuous Evaluation, Provider Drift, and Governance

> [!abstract] Core Mental Model
> - **Your agent can degrade even during a total code freeze**: **silent provider drift**—unannounced quantization tweaks, inference routing shifts, safety-filter tuning, API deprecations, or pricing edits—regularly shifts live behavior.
> - **Continuous evaluation is not running an expensive LLM judge on every request**: combine scheduled **golden canary probes**, risk-stratified online sampling, concurrent controls, and strict risk-priority actions.
> - **Never hot-swap to an untested model during provider trouble**: automated `FALLBACK` is legal only when a pre-validated `fallback_manifest` matches the gate's SHA-256 binding *and* current window evidence is statistically sufficient; otherwise drop safely to `HUMAN_REVIEW` or read-only degradation.
> - **Resolve conflicting signals by risk hierarchy, never majority vote**: five green performance metrics never override one broken PII redaction check.

## Problem & Intuition: How Tool Failures Jumped 12% During a Two-Week Code Freeze

An e-commerce team froze deployments for two weeks ahead of peak shopping season. Thursday afternoon, alerts fired: tool JSON schema errors jumped from 0.4% to 12.6% and customer refusal rates doubled.

Nobody had merged a single line of code. Running their scheduled **golden canary probe suite** alongside OTel traces pinpointed the culprit within minutes: their cloud provider silently updated inference tuning and safety classifiers behind an unpinned model alias—causing the model to wrap JSON tool arguments in Markdown fences and refuse angry-but-legitimate return complaints.

Platforms equipped with **scheduled canary drift probes** and **pre-validated Fallback Manifests** recover cleanly in minutes instead of scrambling blindly.

## Five Provider-Drift Vectors & Controlled Fallback Arbitration

```mermaid
flowchart TD
    PRB["Scheduled Golden Canary Probes\nRun fixed offline probes every 6h for silent drift"] --> OBS["Online Observation Window\nBound to release_id + full gate_sha256 + Concurrent Control"]
    LIVE["Stratified Live Sample + OTel Traces + Gateway Metrics"] --> OBS

    OBS --> D1{"P0: Privacy / Redaction / Hard Safety Breach?"}
    D1 -->|"Yes"| RB1["ROLLBACK / Kill-Switch Capability"]
    D1 -->|"No"| D2{"P1: Quality / Critical Slice Regression\nwith sufficient dual-cohort evidence?"}
    D2 -->|"Yes"| RB2["ROLLBACK Full Immutable Manifest"]
    D2 -->|"No"| D3{"P2: Provider Outage or Silent Drift Detected?"}
    D3 -->|"Yes"| FB{"Bound Validated Fallback Manifest\nAND Current Window Evidence Sufficient?"}
    FB -->|"Both true"| DOFB["Controlled Auto FALLBACK\nSwitch to Validated Manifest"]
    FB -->|"Missing binding or sparse evidence"| HR["HUMAN_REVIEW + Hold Rollout\nNever auto-switch on sparse telemetry"]
    D3 -->|"No"| D4{"Low sample / Latency or Cost breach?"}
    D4 -->|"Latency/Cost breach"| PAU["PAUSE Ramp-Up"]
    D4 -->|"Sparse sample or lagging labels"| INV["INVESTIGATE & Hold"]
    D4 -->|"All gates clean"| CNT["CONTINUE Progressive Rollout"]
```

## Five Categories of Provider & Ecosystem Drift

| Drift Type | Typical Symptom | Primary Evidence | Action |
| --- | --- | --- | --- |
| **1. API / Contract Drift** | Field renames, error-code shifts, endpoint sunsets (e.g., OpenAI legacy Evals retired 2026-11-30) | CI contract tests, SDK lockfile, vendor deprecation feed | Block build, migrate, re-verify |
| **2. Service / Capacity Drift** | Regional `429/503` spikes, TTFT or p95 latency jump | Gateway metrics, provider request IDs, cross-release view | Trip breaker, pause, shift to validated fallback |
| **3. Silent Behavioral Drift** | Model name unchanged, yet schema compliance, tool accuracy, refusal rate, or $\text{pass}^k$ shifts | **Scheduled golden canary probes**, trace stats, spot human review | Alert, investigate, switch snapshot or re-approve |
| **4. Economic / Billing Drift** | Rate-card changes, cache-billing edits, verbosity inflation | Pricing snapshot version, `gen_ai.usage.*` & retry ledger | Pause rollout, re-run FinOps gate |
| **5. Data / Control-Plane Drift** | Retention (ZDR), data-residency, or enterprise policy changes | Contract audit, control-plane export, compliance sign-off | Halt sensitive traffic immediately; compliance review |

## Concrete Code: Python 3.12+ Scheduled Golden Canary Probe Drift Detector

Run a compact 20–50 case deterministic probe suite every 6 hours to catch silent behavioral drift hours before customer tickets spike:

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ProbeSnapshot:
    probe_suite_version: str
    model_id: str
    schema_valid_rate: float
    tool_accuracy: float
    false_refusal_rate: float
    mean_output_tokens: float


def detect_silent_provider_drift(
    baseline: ProbeSnapshot,
    current: ProbeSnapshot,
    max_schema_drop: float = 0.02,
    max_tool_drop: float = 0.03,
    max_refusal_spike: float = 0.03,
    max_length_shift_ratio: float = 0.25,
) -> tuple[bool, list[str]]:
    """Detect silent model/provider behavioral shifts on a fixed golden probe suite."""
    if baseline.probe_suite_version != current.probe_suite_version:
        raise ValueError("Cannot compare probe snapshots across different probe_suite_version")

    signals: list[str] = []
    if current.schema_valid_rate < baseline.schema_valid_rate - max_schema_drop:
        signals.append(
            f"FORMAT_DRIFT: schema_valid_rate {baseline.schema_valid_rate:.3f} -> {current.schema_valid_rate:.3f}"
        )
    if current.tool_accuracy < baseline.tool_accuracy - max_tool_drop:
        signals.append(
            f"TOOL_DRIFT: tool_accuracy {baseline.tool_accuracy:.3f} -> {current.tool_accuracy:.3f}"
        )
    if current.false_refusal_rate > baseline.false_refusal_rate + max_refusal_spike:
        signals.append(
            f"REFUSAL_DRIFT: false_refusal_rate {baseline.false_refusal_rate:.3f} -> {current.false_refusal_rate:.3f}"
        )
    if baseline.mean_output_tokens > 0:
        len_shift = abs(current.mean_output_tokens - baseline.mean_output_tokens) / baseline.mean_output_tokens
        if len_shift > max_length_shift_ratio:
            signals.append(
                f"VERBOSITY_DRIFT: mean_output_tokens shifted by {len_shift:.1%}"
            )
    return bool(signals), signals
```

## Why Auto-Fallback Requires *Both* Validated Binding and Sufficient Window Evidence

In [[llmops/project-and-self-check/08-offline-release-gate-project-and-self-check|Project: Offline Release Gate]], you will see a crucial safeguard in action (`obs-provider-insufficient-evidence`): even when a pre-validated `fallback_manifest` matches its full SHA-256 binding, **sparse safety-check denominators in the current observation window block automatic `FALLBACK` and force `HUMAN_REVIEW`**. Never let noisy, incomplete telemetry trigger automated production routing flips.

## Self-Check

1. **Why is "continuous evaluation" *not* running an LLM-as-a-Judge on 100% of live production conversations?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Scoring every live request with an LLM doubles inference spend, increases latency, and suffers from live prompt-injection and privacy exposure. Effective continuous evaluation layers ① 100% cheap deterministic contract checks, ② scheduled golden canary probes for silent provider drift, ③ risk-stratified, redacted sampling into calibrated judges and human review, and ④ concurrent controls driving risk-prioritized actions.
   </details>

2. **When zero code, prompt, or RAG changes deployed and the model alias stayed identical, what three signals confirm silent provider behavioral drift?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① Scheduled golden canary probes on identical fixed inputs suddenly drop in schema compliance or tool accuracy, or spike in false refusals (ruling out user-traffic shift); ② OTel `gen_ai.response.model`, system fingerprints, or output token quantiles shift abruptly; ③ every active release (both canary and baseline) shifts identically at the same timestamp.
   </details>

3. **Even when a valid `fallback_manifest` is cryptographically bound to the release gate, why should sparse safety-check coverage in the live window downgrade auto-`FALLBACK` to `HUMAN_REVIEW`?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Automated failover alters behavior, latency, and cost for live traffic. Triggering it from sparse or incomplete telemetry risks flapping onto a weaker fallback over a transient telemetry artifact. Both target readiness *and* current-window signal sufficiency must hold before automating failover.
   </details>

## Summary & Next Step

Next, we close the operational loop with LLMOps-specific incident triage and blameless continuous improvement: [[llmops/production-engineering/07-incident-response-and-continuous-improvement|Incident Response and Continuous Improvement]].

## Verified References

- [OpenAI Evaluation Best Practices & Deprecations](https://developers.openai.com/api/docs/guides/evaluation-best-practices) (verified 2026-12-04; legacy Evals retired 2026-11-30)
- [MLflow 3 for GenAI Applications & Tracing](https://mlflow.org/docs/latest/genai/overview/) (verified 2026-12-04)
- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
