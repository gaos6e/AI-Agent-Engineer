---
title: "Observability, OTel GenAI Tracing, and Monitoring"
aliases:
  - Runtime Monitoring
  - AI Application Observability
  - OTel GenAI Observability
tags:
  - ai-agent-engineer
  - observability
  - opentelemetry
  - learning-path
difficulty: intermediate
estimated_hours: "10-12"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "OpenTelemetry GenAI Semantic Conventions (open-telemetry/semantic-conventions-genai), W3C Trace Context, Google SRE, Prometheus, and NIST SP 800-61 Rev. 3 verified through 2026-12-04"
ai_learning_stage: "6. Evaluation, Data Flywheels & LLMOps"
ai_learning_order: 54
ai_learning_schema: 2
ai_learning_id: runtime-monitoring
ai_learning_domain: evaluation-and-ops
ai_learning_catalog_order: 5400
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 540
ai_learning_track_agent_app_kind: recommended
ai_learning_track_agent_platform_order: 540
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 540
ai_learning_track_multimodal_realtime_kind: recommended
lang: en
translation_key: 运行监控与OTel可观测性/00-目录.md
translation_source_hash: 10c7c22eaa42ff1d99a0b85c2c90c84cd197a070ee0d8dc30bc4497f4a8a260b
translation_route: zh-CN/运行监控与OTel可观测性/00-目录
translation_default_route: zh-CN/运行监控与OTel可观测性/00-目录
---

# Observability, OTel GenAI Tracing, and Monitoring

> [!abstract] Core Mental Model
> - **HTTP 200 does not mean success in agent production**: a single call can return 200 OK with valid JSON while missing retrieval, writing unauthorized tool mutations, looping through 40,000 tokens, and fabricating a final reply.
> - **OpenTelemetry GenAI Semantic Conventions are the 2026 lingua franca for vendor-neutral agent tracing**: standardizing `invoke_agent`, `chat`, `execute_tool`, `gen_ai.provider.name`, `gen_ai.conversation.id`, and MCP cross-process propagation turns chaotic agent loops into navigable trace trees.
> - **Privacy by default (opt-in content capture) and low metric cardinality are production survival rules**: raw prompts, completions, and 64-hex SHA-256 digests never belong in metric labels; diagnostic content requires collector-side PII redaction and access-controlled storage.
> - **Always monitor the monitoring system itself**: check business-event age separately from Collector export age so a silent upstream stall never hides behind a green dashboard.

## Course Positioning in 2026 OTel GenAI Engineering

Traditional microservice monitoring focuses on uptime, latency, and CPU/RAM. Production AI agents introduce multi-turn planning loops, cross-process MCP tool calls, variable reasoning latencies, token-driven cost explosions, and delayed business quality labels that arrive days later.

This course combines time-tested SRE discipline (RED/USE, SLIs/SLOs, error-budget burn rates, blameless postmortems) with the **OpenTelemetry GenAI Semantic Conventions** (`open-telemetry/semantic-conventions-genai`) around four production pillars:

1. **Standardized Agent & MCP Tracing**: Master `create_agent`, `invoke_agent`, `chat`, and `execute_tool` spans alongside `gen_ai.provider.name`, `gen_ai.conversation.id`, `gen_ai.usage.input_tokens`/`output_tokens`, and W3C `traceparent` propagation across MCP clients and servers.
2. **Collector Governance & PII Redaction**: Architect production `Receiver -> memory_limiter -> PII Redaction -> Tail Sampling -> Batch -> Exporter` pipelines that enforce opt-in content capture and low-cardinality metric hygiene.
3. **Six-Dimensional AI Signals & Low-Noise Alerting**: Pair technical health with label coverage, safety-check coverage (`fail-open` detection), cost-per-success, and observability completeness using multi-window burn-rate alerts.
4. **Drift Forensics & NIST SP 800-61 Rev. 3 Incident Loops**: Diagnose drift honestly under label latency, execute incident response including post-rollback side-effect remediation, and feed redacted regression candidates back into [[evaluation-framework/00-index|Evaluation Framework]].

## Course Architecture Map

```mermaid
flowchart TD
    A["01 Logs, Metrics & Traces\n3 Signals + OTel GenAI Span Tree + RED/USE"] --> B["02 Instrumentation, Collector & Correlation\nOTel GenAI SemConv / MCP Tracing / PII Redaction / Sampling"]
    B --> C["03 SLIs, SLOs & Error Budgets\nGood-Event Contract / Burn Rate != Remaining Budget"]
    C --> D["04 Quality, Safety & Cost Signals\nHTTP 200 != Success / gen_ai.usage.* / Completeness"]
    D --> E["05 Alert Design & On-Call Ops\nSymptom-First / Inhibition / Meta-Monitoring"]
    E --> F["06 Dashboards & Diagnostic Views\n4-Tier Drilldown / Honest No-Data & Breakpoints"]
    F --> G["07 Drift, Feedback & Label Latency\nData Bug vs Data/Label/Concept Drift"]
    G --> H["08 Incident Response & Postmortems\nContainment / Side-Effect Remediation / Blameless Review"]
    H --> I["09 Project: Offline Monitoring Audit\n45 Unittests / Dual-Age / Burn Rates / Triage Handoff"]
```

## Where This Course Fits in the Curriculum

Located in the **Evaluation, Data Flywheels & LLMOps** domain, this course is **core** for Agent Platform, Safety & Reliability Engineers and **recommended** for Agent Application and Multimodal Real-Time Engineers:

- **Upstream protocols**: [[tool-calling/00-index|Tool Calling]] and [[mcp/00-index|Model Context Protocol (MCP 2026)]] define tool and server boundaries; this course makes every hop observable end to end.
- **Downstream integrations**:
  - [[llmops/00-index|LLMOps, Release Governance, and FinOps]]: Consumes live metrics, canary cohort comparisons, and burn-rate alerts to drive automated rollbacks and FinOps controls.
  - [[evaluation-framework/00-index|Agent Evaluation Framework]]: Uses [[evaluation-framework/methods-and-quality/08-offline-to-online-evidence-handoff-and-regression-loop|Offline-to-Online Evidence Handoff]] to promote human-triaged anomalies into versioned regression cases.
  - [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]: Turns threat boundaries into observable safety coverage metrics and real-time containment alerts.

## Recommended Learning Sequence

| # | Lesson | Core Engineering Problem Solved | Est. Time |
| --- | --- | --- | --- |
| 1 | [[observability-and-monitoring/foundations/01-logs-metrics-and-traces\|01 Logs, Metrics, and Traces]] | Separate the three signals, map OTel GenAI span trees, apply RED/USE, and prevent cardinality explosions | 30 min |
| 2 | [[observability-and-monitoring/foundations/02-instrumentation-collector-and-correlation\|02 Instrumentation, Collector & Correlation]] | Implement OTel GenAI SemConv, MCP W3C `traceparent` tracing, Collector PII redaction, and tail sampling | 40 min |
| 3 | [[observability-and-monitoring/foundations/03-slis-slos-and-error-budgets\|03 SLIs, SLOs, and Error Budgets]] | Write user-centric SLI specs and separate multi-window burn rate from remaining error budget | 30 min |
| 4 | [[observability-and-monitoring/production-monitoring/03-quality-safety-and-cost-signals\|04 Quality, Safety, and Cost Signals]] | See beyond HTTP 200 using `gen_ai.usage.*`, label/safety coverage, and observability completeness | 35 min |
| 5 | [[observability-and-monitoring/production-monitoring/04-alert-design-and-on-call-operations\|05 Alert Design & On-Call Operations]] | Build symptom-first, inhibited, runbook-backed low-noise alerts plus dead-man's-switch meta-monitoring | 30 min |
| 6 | [[observability-and-monitoring/production-monitoring/05-dashboards-and-diagnostic-views\|06 Dashboards & Diagnostic Views]] | Design 4-tier overview-to-trace drilldown views that surface missing data honestly | 25 min |
| 7 | [[observability-and-monitoring/production-monitoring/06-drift-feedback-and-label-latency\|07 Drift, Feedback & Label Latency]] | Separate data bugs from covariate/label/concept drift under label latency and selection bias | 30 min |
| 8 | [[observability-and-monitoring/production-monitoring/07-incident-response-and-postmortems\|08 Incident Response & Postmortems]] | Run NIST SP 800-61 Rev. 3 containment, external side-effect remediation, and blameless postmortems | 30 min |
| 9 | [[observability-and-monitoring/project-and-self-check/08-offline-monitoring-audit-project-and-self-check\|09 Project: Offline Monitoring Audit]] | Execute a zero-dependency Python audit CLI with dual-age checks, burn rates, and 45 tests | 45 min |

## Hands-On Capstone Entry

- **Capstone Lab**: [[observability-and-monitoring/project-and-self-check/08-offline-monitoring-audit-project-and-self-check|Project: Offline Monitoring Audit and Self-Check]]. Runs completely offline with only the Python 3 standard library, validating strict JSON contracts, W3C `traceparent`, acyclic span trees, low-cardinality metric label allowlists, dual-window burn rates, business-event age vs. collector export age, SHA-256 lineage digests, and 45 `unittest` cases.

## Mastery Checklist

- [ ] Sketch a full multi-turn Agent + MCP distributed trace tree using OTel GenAI semantic conventions (`invoke_agent`, `chat`, `execute_tool`, `gen_ai.provider.name`, `gen_ai.conversation.id`).
- [ ] Configure an OTel Collector pipeline with `memory_limiter`, pre-export PII redaction, tail sampling, opt-in content capture, and collector self-telemetry.
- [ ] Author an SLI spec with population, good-event definition, exclusions, and rolling window—and distinguish burn rate from remaining budget.
- [ ] Monitor availability, quality (with label coverage), safety (with `fail-open` coverage), token costs, and telemetry completeness together.
- [ ] Drill from a symptom alert through a 4-tier dashboard to a single OTel trace and structured log, and close incidents only after auditing and remediating external side effects.

## Verified References

All sources below are official specifications or engineering standards (verified 2026-12-04; pin exact semantic-convention revisions and schema URLs in production):

- [OpenTelemetry GenAI Semantic Conventions Repository (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai)
- [OpenTelemetry Observability Primer & Signals](https://opentelemetry.io/docs/concepts/observability-primer/)
- [OpenTelemetry Collector Architecture & Internal Telemetry](https://opentelemetry.io/docs/collector/architecture/)
- [OpenTelemetry Handling Sensitive Data](https://opentelemetry.io/docs/security/handling-sensitive-data/)
- [OpenTelemetry Versioning and Stability](https://opentelemetry.io/docs/specs/otel/versioning-and-stability/)
- [W3C Trace Context Recommendation](https://www.w3.org/TR/trace-context/)
- [Google SRE Book: Service Level Objectives & Monitoring Distributed Systems](https://sre.google/sre-book/service-level-objectives/)
- [Google SRE Workbook: Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/)
- [Prometheus Alerting & Histograms Best Practices](https://prometheus.io/docs/practices/alerting/)
- [NIST SP 800-61 Rev. 3: Incident Response Recommendations](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
