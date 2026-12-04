---
title: "Alert Design and On-Call Operations"
tags:
  - observability
  - alerting
  - on-call
aliases:
  - AI System Alerting
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 运行监控与OTel可观测性/02-生产监控/04-告警设计与值班运行.md
translation_source_hash: 5a8f2abc6d108aa1c45df4d26010330619f778308bc7f34102b65e6f0971e788
translation_route: zh-CN/运行监控与OTel可观测性/02-生产监控/04-告警设计与值班运行
translation_default_route: zh-CN/运行监控与OTel可观测性/02-生产监控/04-告警设计与值班运行
---

# Alert Design and On-Call Operations

> [!abstract] Core Mental Model
> - **Every `PAGE` that wakes a human must pass four tests**: active/imminent user or asset harm + immediate human action available + waiting until morning compounds loss + clear owner and first-5-minute runbook.
> - **Alert on user-facing symptoms; diagnose with component causes**: page on SLO burn rates, hard safety breaches, and runaway spend—keep individual pod CPU spikes on diagnostic dashboards.
> - **Never fix noisy alerts with permanent silences**: chronic noise trains responders to ignore real emergencies; either repair the rule, downgrade it to a ticket, or delete it.
> - **Monitor the alerting stack end to end**: pair Collector self-metrics with an external Dead Man's Switch heartbeat and quarterly notification drills.

## Problem & Intuition: How 200 Alert Rules Trained On-Call to Ignore a Real Security Incident

At launch, an AI platform team created 200+ threshold alerts to look thorough—vector-DB RAM > 75%, any 500ms provider hiccup, any single HTTP 429 tool retry.

Within two weeks, the on-call channel fired 180 times daily. Engineers muted notifications. One Friday evening, an inverted refund-permission check began executing unauthorized writes—and its critical alert sat buried under 40 transient noise pages for three full hours.

**Great alerting is measured by precision and actionability, never rule count.**

## Alert Routing, Inhibition, and Meta-Monitoring Architecture

```mermaid
flowchart TD
    SIG["Six-Dim Runtime Signals\nSLI Burn / Hard Safety / Runaway Cost / Completeness"] --> EVAL["Rule Evaluator\nDual-window debounce (0 delay on P0 safety)"]
    EVAL --> AM["Routing & Noise Reduction (e.g., Alertmanager)\nGrouping + Deduplication + Inhibition"]
    AM -->|"P0/P1 urgent symptoms"| PG["PAGE On-Call\nScope + SLO window + Runbook + Trace link"]
    AM -->|"Chronic drift / capacity"| TK["TICKET Queue\nBusiness-hours root-cause work"]
    SIL["Time-Bounded Silence (Maintenance)\nMandatory scope + reason + expiry"] -.-> AM

    HB["Synthetic End-to-End Heartbeat\nExternal Dead Man's Switch"] -->|"Heartbeat lost"| META["Independent Backup PAGE\nDetects silent alerting outage"]
```

## Executable Alert Contract (YAML Example)

Ban vague `Alert: latency_high` pages. Version every production alert rule in Git with complete responder context:

```yaml
alert: AgentOrderSupportFastBurn
severity: page
owner: agent-platform-oncall
sli_contract_version: "order-sli-v2.1"
symptom: "Order-support agent error budget burning >= 5x; users experiencing elevated timeouts/errors"
condition:
  short_window: "5m (burn_rate >= 5.0)"
  long_window: "60m (burn_rate >= 2.5)"
inhibited_by:
  - ProviderRegionFullOutage   # Suppress cascading tool/route noise during known regional outage
dashboard_link: "https://obs.internal/d/agent-overview?var-release={{release}}&from={{start}}"
trace_drilldown: "https://obs.internal/traces?service=agent-gateway&status=ERROR"
runbook:
  first_5_minutes:
    - "1. Check for release/prompt/tool rollouts in the last 30m (roll back first to stop bleeding)"
    - "2. Slice by gen_ai.provider.name to spot single-provider 429/5xx (fail over route)"
    - "3. Verify Collector drops and business-event age to rule out telemetry artifacts"
  safe_containment: "Roll back release or switch to read-only degraded mode; never disable safety guardrails blindly"
recovery_criteria: "5m burn rate < 1.0 for 15 consecutive minutes AND trace completeness >= 98%"
```

## Four Noise-Reduction Primitives (Alertmanager Semantics)

1. **Grouping**: collapse 12 affected pods/tools from one fault into a single structured notification with scope metadata.
2. **Deduplication**: suppress duplicate firings across redundant rule evaluators.
3. **Inhibition**: when a root outage (e.g., upstream provider regional 503) is active, mute predictable downstream timeout pages.
4. **Silence**: time-boxed maintenance suppression requiring scope, rationale, owner, and hard expiry—never an indefinite rug for noisy rules.

## AI-Specific Alerting Tradeoffs

| Scenario | Broken Alert Pattern | Production Design |
| --- | --- | --- |
| **Overreach / PII leak** | Wait for 1% error rate over 15 minutes | **Zero-delay PAGE on single critical violation** + `fail-open` guardrail coverage alert |
| **Distribution drift** | Wake on-call at 3 AM or auto-retrain | Route to **TICKET** for human investigation; never auto-deploy retraining |
| **Delayed quality labels** | Wait 3 days for ground truth | Alert on fast deterministic proxies (schema fails, empty retrieval, takeover spikes) labeled clearly as proxies |
| **Runaway token spend** | Track only daily total spend | Combine total burn + cost-per-success + abnormal turn counts so downtime doesn't look like "savings" |

## Meta-Monitoring: Watching the Watchers

Every process showing `up == 1` still misses broken webhooks, expired API tokens, or saturated collector queues. Pair Collector self-telemetry (`refused`, `dropped`, dual-age) with an **external Dead Man's Switch heartbeat** and quarterly sandbox notification drills.

## Self-Check

1. **One LLM proxy's latency jumps +400ms, yet gateway failover keeps top-level user SLIs completely green. Should this wake on-call at 3 AM?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **Normally no—route to a business-hours TICKET** (unless the fallback provider is itself nearing capacity exhaustion). Automated resilience did its job protecting users; paging at 3 AM when waiting until morning causes no additional user harm erodes on-call health. Investigate the degraded primary route with OTel traces during normal hours.
   </details>

2. **Why should a drift alert never wire directly into an automated "retrain and push to production" webhook?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Input drift often comes from upstream schema bugs, seasonal campaigns, or adversarial bot traffic. Blindly retraining and shipping without human triage, redaction, and offline eval gates risks baking corrupt data or attacks into production weights/prompts and triggering cascading regressions.
   </details>

3. **If Prometheus, OTel Collector, and Alertmanager all pass process liveness checks (`up == 1`), why isn't that proof that real pages will reach responders?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Liveness probes cannot catch misconfigured routing matchers, expired PagerDuty/Slack webhook tokens, firewall changes, or full Collector buffers silently dropping telemetry. Only an **external synthetic Dead Man's Switch heartbeat** plus periodic **end-to-end alert drills** verifies the full delivery path.
   </details>

## Summary & Next Step

Alerts wake the right engineer at the right time; what happens in the next five minutes depends on how cleanly your dashboards guide drill-down. Continue to [[observability-and-monitoring/production-monitoring/05-dashboards-and-diagnostic-views|Dashboards and Diagnostic Views]].

## Verified References

- [Prometheus Alerting Practices](https://prometheus.io/docs/practices/alerting/) (verified 2026-12-04)
- [Prometheus Alertmanager Architecture](https://prometheus.io/docs/alerting/latest/alertmanager/) (verified 2026-12-04)
- [Google SRE Workbook: Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) (verified 2026-12-04)
- [Google SRE Book: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) (verified 2026-12-04)
