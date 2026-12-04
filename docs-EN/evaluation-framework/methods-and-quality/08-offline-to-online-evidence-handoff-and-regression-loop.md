---
title: "Offline-to-Online Evidence Handoff and Regression Loop"
aliases:
  - Evaluation evidence handoff
  - Offline-to-online evidence chain
tags:
  - evaluation
  - llmops
  - observability
  - regression-loop
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "NIST AI RMF 1.0, NIST SP 800-61 Rev. 3, OpenTelemetry GenAI Semantic Conventions (open-telemetry/semantic-conventions-genai), MLflow 3, and RFC 8785 verified through 2026-12-04"
lang: en
translation_key: 评测体系/02-方法与质量/08-离线到线上证据交接与回归闭环.md
translation_source_hash: 528740974992320c4cb62ca035d34ffcff5f6d7ad968a603cca7bd1878fb2fe7
translation_route: zh-CN/评测体系/02-方法与质量/08-离线到线上证据交接与回归闭环
translation_default_route: zh-CN/评测体系/02-方法与质量/08-离线到线上证据交接与回归闭环
---

# Offline-to-Online Evidence Handoff and Regression Loop

> [!abstract] Core Mental Model
> - **Offline evaluation to production monitoring is a one-way, human-gated evidence chain—never a blind auto-writeback pipe**: monitoring triggers alerts and rollbacks, but **never automatically mutates frozen test sets or production prompts**.
> - **Four artifacts carry full 64-hex SHA-256 lineage across every handoff**: `Offline Eval Evidence -> Release Gate Approval -> Online Monitoring Window -> Human-Triaged Regression Candidate`.
> - **Respect cardinality and privacy boundaries between OTel GenAI traces and Prometheus metrics**: attach `release_id`, `gen_ai.conversation.id`, and `candidate_gate_evidence_sha256` to restricted traces/logs for drill-down—**never** to metric labels.
> - **A clean rollback command does not end an agent incident**: rolling back stops new damage, but side effects already committed to databases, emails, or external APIs still require audit and remediation.

## Problem & Intuition: How a "Fully Automated Data Flywheel" Poisoned Production Evals

Inspired by data-flywheel diagrams, a team built an aggressive auto-feedback cron job: whenever live monitoring logged a user thumbs-down or low LLM-judge score, a worker grabbed the transcript, asked a frontier model to write a "better reference answer," committed it directly into the Git regression suite, and triggered automated prompt optimization.

Within 30 days, the pipeline caused three severe incidents:
1. **Adversarial poisoning of the regression suite**: Malicious users triggered safe refusals with indirect prompt injections; the cron job treated those refusals as "failures," added them to the regression set, and the prompt optimizer dutifully weakened safety guardrails to raise the score.
2. **PII committed into source control**: Unredacted national IDs, account numbers, and private support threads landed straight in Git.
3. **Upstream outage noise corrupted the benchmark**: A 20-minute third-party shipping API outage produced 400 timeouts that flooded the regression suite and distorted slice ratios.

Production-grade regression loops work because of **strict one-way lineage and an explicit human triage gate**, not unsupervised writeback.

## The One-Way Offline-to-Online Evidence Chain

```mermaid
flowchart LR
    A["Immutable Release Bundle\nModel / Prompt / Tool / RAG Snapshot"] --> B["Frozen Offline Evaluation\nMulti-trial per-case verdicts"]
    B --> C["Eval Evidence Digest\nevidence_sha256"]
    C --> D["LLMOps Release Gate & Sign-Off\ncandidate_gate_evidence_sha256"]
    D --> E["Live OTel GenAI Telemetry\ninvoke_agent / execute_tool"]
    E --> F["Monitoring Window & Audit\nmonitor_evidence_sha256"]
    F --> G{"Human Triage Gate\nFilter outage noise / Redact PII / License / Dedup"}
    G -->|"Confirmed product bug"| H["Minimal Repro Regression Case\nNew Versioned Dataset"]
    G -->|"Infra outage or attack log"| I["Route to SecOps / Incident Log\nKeep frozen split clean"]
    H --> B
```

## Four Handoff Artifacts and Their Exact Boundaries

To trace any live incident back to the exact offline evaluation and human sign-off within five minutes, every handoff carries a **human-readable ID, a full 64-hex SHA-256 digest, and a declared digest encoding format**:

1. **Evaluation Evidence**: binds `release_id`, dataset/rubric/grader/harness versions, per-case verdicts, and `evidence_sha256`. Answers: *"What did this candidate score under the frozen offline contract?"*
2. **Release Gate Evidence**: binds candidate vs. baseline, policy checks, rollback checklist, approval record, and `candidate_gate_evidence_sha256`. Answers: *"Who authorized which exact bundle for what canary slice, and under which policy?"*
3. **Monitoring Window Evidence**: binds time window, traffic allocation, control group, sampling coverage, OTel trace references, and window `evidence_sha256` (propagated as `monitor_evidence_sha256` when a non-OK window generates a regression candidate). Answers: *"What happened live, and is telemetry healthy enough to support action?"*
4. **Regression Candidate**: captures minimal symptom description, severity, linked versions, redaction/licensing flags, and deduplication `family_id`. **Until human triage approves it, it is a candidate ticket—not a formal eval case.**

### Shared Digest Profile Across This Repository's Three Offline Projects

The Evaluation, LLMOps, and Observability projects in this repository share one versioned teaching profile (`python-json-sorted-utf8-v1`) locked by identical golden-vector tests (teaching profile only—not RFC 8785 JCS and not a cryptographic signature):

| Linked Hands-On Project | Digest Format & Fields | Handoff Boundary |
| --- | --- | --- |
| [[evaluation-framework/project-and-self-check/08-offline-layered-evaluation-pipeline\|Offline Layered Eval Pipeline]] | `evidence_digest_format`, `evidence_sha256`, and 16-hex short fingerprint | Covers evaluator version, dataset, rubric, predictions, and candidate; offline fixtures do not prove live sandbox execution |
| [[llmops/project-and-self-check/08-offline-release-gate-project-and-self-check\|Offline Release Gate Project]] | `artifact_digest_format`, `evidence_digest_format`, and `candidate_gate_evidence_sha256` | Verifies digest/fingerprint binding without recomputing external artifact bodies |
| [[observability-and-monitoring/project-and-self-check/08-offline-monitoring-audit-project-and-self-check\|Offline Monitoring Audit Project]] | `release_evidence.candidate_gate_evidence_digest_format`, `evidence_digest_format`, and `monitor_evidence_digest_format` | Preserves upstream gate digest references, computes window digest, and emits pending regression candidates on non-OK windows |

## OTel GenAI Correlation, Metric Cardinality, and Privacy Red Lines

In 2026 observability stacks, **OpenTelemetry GenAI Semantic Conventions** (`open-telemetry/semantic-conventions-genai`) standardize `invoke_agent`, `chat`, `execute_tool`, `gen_ai.provider.name`, and `gen_ai.conversation.id` across vendors (full instrumentation guide in [[observability-and-monitoring/foundations/02-instrumentation-collector-and-correlation|Instrumentation, Collector, and Correlation]]).

Enforce three hard boundaries when bridging eval artifacts to live telemetry:

1. **High-cardinality correlation keys go in Traces/Logs—never in Metric Labels**:
   - **Safe in Trace Span Attributes / Resource**: `service.version`, `deployment.release_id`, `eval.gate_evidence_sha256`, `gen_ai.conversation.id`, `gen_ai.tool.call.id`. Drilling from an alert into one trace immediately surfaces the exact release and eval lineage.
   - **Safe in Prometheus / OTel Metric Labels**: bounded low-cardinality enums only (`service`, `env`, `gen_ai.provider.name`, `gen_ai.operation.name`, `canary_cohort`, `status`).
   - **Forbidden in Metric Labels**: `trace_id`, `gen_ai.conversation.id`, `user_id`, 64-hex `evidence_sha256`, raw prompts, or model replies. Putting unbounded values into metric labels triggers **cardinality explosion**, crashing time-series storage and inflating bills.
2. **W3C `traceparent` carries correlation—never authentication or authorization**: propagating `traceparent` across agent hops or MCP servers links spans; every downstream boundary still requires signed tokens and least-privilege scopes.
3. **Opt-in content capture by default**: OTel GenAI conventions omit raw prompts, completions, and tool payloads unless explicitly opted in. When content capture is required for triage, confine it to an access-controlled domain with automated PII redaction, RBAC, and short TTL retention.

## Concrete Code: Human-Gated Regression Candidate Promotion Check

```python
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

TriageStatus = Literal["pending", "approved_for_regression", "rejected_infra_noise", "rejected_attack_log"]


@dataclass(frozen=True)
class RegressionCandidate:
    candidate_id: str
    release_id: str
    candidate_gate_evidence_sha256: str
    monitor_evidence_sha256: str
    otel_trace_id: str
    conversation_id: str
    symptom_layer: str  # e.g. "retrieval" | "tool_args" | "trajectory_invariant" | "outcome"
    severity: Literal["low", "medium", "high", "critical"]
    pii_redacted: bool
    licensing_cleared: bool
    reproduced_offline: bool
    dedup_family_id: str
    triage_status: TriageStatus
    reviewer_id: str | None = None


def can_promote_to_regression_dataset(cand: RegressionCandidate) -> tuple[bool, list[str]]:
    """Enforce human triage, privacy clearance, offline repro, and full lineage before dataset promotion."""
    blockers: list[str] = []

    if cand.triage_status != "approved_for_regression":
        blockers.append(f"triage_status is {cand.triage_status!r}, not approved_for_regression")
    if not cand.reviewer_id:
        blockers.append("missing human reviewer_id sign-off")
    if not cand.pii_redacted:
        blockers.append("PII redaction not completed")
    if not cand.licensing_cleared:
        blockers.append("customer data retention/licensing clearance missing")
    if not cand.reproduced_offline:
        blockers.append("failure not minimally reproduced in offline sandbox")
    if len(cand.candidate_gate_evidence_sha256) != 64 or len(cand.monitor_evidence_sha256) != 64:
        blockers.append("full 64-hex SHA-256 lineage digests required")

    return len(blockers) == 0, blockers
```

## Five Distinct Accountability Roles

Even when one engineer wears multiple hats on a lean team, every release and triage record must keep these five responsibilities auditable:

| Role | Accountable For | Never Substitutes For |
| --- | --- | --- |
| **Release / Product Owner** | Claim scope, rollout pace, user impact, rollback tradeoffs | Unilaterally declaring unknown safety risks "acceptable" |
| **Evaluation Owner** | Dataset hygiene, judge calibration, CIs, validity audits | Guaranteeing zero live incidents from an offline `PASS` |
| **SRE / On-Call** | SLOs, alerting, containment, rollback, incident evidence | Treating proxy telemetry signals as business ground truth |
| **Security & Privacy Owner** | Data boundaries, redaction, disclosure, exception limits | Substituting `traceparent` propagation for service authz |
| **Human Triage / Approver** | Regression promotion, exception scope, expiry timestamps | Recording `approved=true` without binding digest & expiry |

Under NIST SP 800-61 Rev. 3, **incident closure for tool-using agents requires post-rollback remediation**: if a faulty release sent 42 erroneous refund notifications or mutated 8 CRM records before rollback completed, use `otel_trace_id` to enumerate affected records and execute cleanup before closing the incident.

## Self-Check

1. **Why is placing `candidate_gate_evidence_sha256` inside an OpenTelemetry Trace Span Attribute best practice, while placing the exact same string in a Prometheus Metric Label is an operational hazard?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Traces store per-request trees indexed for ad-hoc drill-down, making high-cardinality identifiers (`gen_ai.conversation.id`, `trace_id`, 64-hex release digests) ideal span attributes. Prometheus allocates an in-memory and on-disk time series for every unique label-value combination; injecting a fresh 64-hex hash per release into metric labels causes **cardinality explosion**, exhausting RAM, spiking TSDB costs, and risking monitoring outages. Restrict metric labels to small bounded enums (e.g., `canary_cohort="canary"` vs. `"baseline"`).
   </details>

2. **A live quality alert fires during a 15-minute window where the OTel Collector dropped 30% of spans and human satisfaction labels lag by 24 hours. Which actions are justified immediately, and which conclusions must wait?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   - **Justified immediately**: Check deterministic infrastructure and hard safety signals (5xx rate, tool timeouts, forbidden-action alerts), repair collector drops, and conservatively pause canary expansion or roll back if user harm is plausible.
   - **Must wait**: With 30% telemetry loss and delayed ground truth, you **cannot** claim an exact measurement of live quality delta, nor overwrite offline eval baselines or auto-promote noisy logs into regression suites. Record sampling gaps in the monitoring evidence bundle and queue anomalies as `pending` triage candidates.
   </details>

3. **Why must production failures never be auto-appended in place to a frozen test dataset?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Three critical reasons: ① **Poisoning and noise**: live failures mix genuine bugs with transient API outages and adversarial prompt injections—auto-writeback bakes attacks and infra noise into your ground truth; ② **Privacy and licensing**: live transcripts routinely contain PII or confidential customer payloads that require redaction and legal clearance; ③ **Longitudinal comparability**: mutating a frozen split destroys baseline-vs-candidate fairness—always cut a new versioned dataset and re-run baseline on the new version.
   </details>

## Summary & Next Step

You now have the complete end-to-end blueprint—from evaluation contracts and $\text{pass}^k$ statistics to OTel trace correlation and human-gated regression loops. Put it all into practice in the zero-dependency Python capstone lab: [[evaluation-framework/project-and-self-check/08-offline-layered-evaluation-pipeline|Project: Offline Layered Evaluation Pipeline]].

## Verified References

- [NIST AI RMF 1.0 Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) (verified 2026-12-04)
- [NIST SP 800-61 Rev. 3: Incident Response Recommendations and Considerations for Cybersecurity Risk Management](https://csrc.nist.gov/pubs/sp/800/61/r3/final) (2025-04; verified 2026-12-04)
- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai) (verified 2026-12-04)
- [OpenTelemetry Versioning and Stability](https://opentelemetry.io/docs/specs/otel/versioning-and-stability/) (verified 2026-12-04)
- [MLflow 3 Automatic Evaluation](https://mlflow.org/docs/latest/genai/eval-monitor/automatic-evaluations/) (verified 2026-12-04)
- [RFC 8785: JSON Canonicalization Scheme (JCS)](https://www.rfc-editor.org/rfc/rfc8785.html) (verified 2026-12-04)
