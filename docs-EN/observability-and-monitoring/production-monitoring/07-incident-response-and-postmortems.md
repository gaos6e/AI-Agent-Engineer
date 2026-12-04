---
title: "Incident Response and Postmortems"
tags:
  - observability
  - incident-response
  - postmortem
aliases:
  - Monitoring Incident Response
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
source_baseline: "NIST SP 800-61 Rev. 3 (2025-04) and Google SRE Incident Management & Blameless Postmortem guides verified through 2026-12-04"
lang: en
translation_key: 运行监控与OTel可观测性/02-生产监控/07-事件响应与复盘.md
translation_source_hash: 5a1ca234b611453ca6e2b9b0c69e6f8e40f4d38cd1628b36b75179302a3ac1ea
translation_route: zh-CN/运行监控与OTel可观测性/02-生产监控/07-事件响应与复盘
translation_default_route: zh-CN/运行监控与OTel可观测性/02-生产监控/07-事件响应与复盘
---

# Incident Response and Postmortems

> [!abstract] Core Mental Model
> - **Priority #1 in an incident is stopping user and asset harm fast—not debating a perfect root cause under pressure**: contain first (roll back, kill-switch write tools, fall back to read-only), preserve forensic evidence second, diagnose cleanly third.
> - **For tool-using agents, "rollback succeeded" does NOT close the incident**: rollback halts *new* bad actions, but duplicate orders, unauthorized writes, erroneous emails, or exposed data created before rollback must be enumerated via OTel `trace_id` and remediated.
> - **Severity depends on reversibility and blast impact, never raw QPS**: 10 unauthorized financial writes outrank 10,000 retryable transient 5xx responses.
> - **Blameless postmortems produce verifiable engineering action items, never "be more careful next time"**: every item carries an owner, deadline, and testable acceptance proof (offline regression case, idempotency contract test, or alert drill).

## Problem & Intuition: How a "Clean 5-Minute Rollback" Turned into a Major Escalation

After a support-agent release accidentally stripped the idempotency key from a retry wrapper, a 12-minute shipping-API hiccup caused the agent to create 114 duplicate return orders across 37 customers and kick off duplicate refunds.

On-call rolled back the deployment within five minutes, watched error charts flatten to zero, posted "Fully resolved—closing incident," and went back to sleep. Next morning, Finance and Support erupted: rollback had stopped *new* duplicates, yet nobody had enumerated, canceled, or reconciled the 77 dirty records already written during those 12 minutes!

## Agent Incident Lifecycle with External Side-Effect Remediation

```mermaid
flowchart LR
    ALT["Alert or Escalation"] --> DEC["1. Declare & Classify\nSeverity by reversibility/safety/scope\nAssign IC / Ops / Scribe / Comms"]
    DEC --> CON["2. Rapid Containment\nHalt rollout / Roll back / Kill-switch write tools\nDegrade to read-only or human queue"]
    CON --> EVD["3. Preserve Evidence & Scope\nPin release/config/OTel traces\nSeparate: Confirmed / Hypothesis / Unknown"]
    EVD --> FIX["4. Single-Variable Diagnosis\nCompare Canary vs Baseline & Span trees"]
    FIX --> REM["5. Recovery + Side-Effect Remediation\nVerify SLIs + Collector health + Reconcile dirty writes"]
    REM --> PM["6. Blameless Postmortem & Flywheel\nRedacted regression case / Alert fix / Runbook / Drill"]
```

## Alerts vs. Incidents vs. Problems & Explicit Roles

- **Alert**: rule firing (real outage, transient blip, or broken telemetry).
- **Incident**: active or imminent harm to users, data, security, compliance, or budget requiring structured response.
- **Problem**: underlying systemic defect tracked after service recovery (e.g., missing tool idempotency).

| Role | Accountability | Why Even Small Teams Assign Explicitly |
| --- | --- | --- |
| **Incident Commander (IC)** | Sets objectives, assigns owners, manages severity & escalation | Prevents everyone diving into one log while nobody approves rollback |
| **Operations / Tech Lead** | Executes containment, single-variable triage, fixes, recovery checks | Avoids risky keyboard mistakes under chat distraction |
| **Scribe** | Maintains UTC timeline with links to OTel traces & decisions | Eliminates fuzzy post-hoc memory reconstruction |
| **Communications Lead** | Sends rhythmic, factual updates to stakeholders & affected users | Prevents premature root-cause guesses or false "all clear" notes |

## Five Non-Negotiable Agent Incident Rules

1. **Classify by harm & reversibility, not traffic volume**: unauthorized writes, credential exposure, or PII leaks affecting 3 tenants warrant P0/P1 security mobilization regardless of low QPS.
2. **Pre-wire three-tier kill switches**: ① instant rollback to last validated immutable release; ② toggle off high-risk write tools (`refund_order`, `delete_resource`) while preserving read-only lookups; ③ full human handoff. Confirm fallback never disables safety guardrails.
3. **Change one variable at a time during live mitigation**: simultaneously tweaking prompts, switching providers, and flushing caches makes it impossible to know what worked or what new risk was introduced.
4. **Verify observability health alongside user SLIs**: confirm Collector drop rates hit zero and trace completeness returns $\ge 98\%$ before declaring recovery.
5. **Recovery $\neq$ Closure**: leave the incident or remediation tracker open until all historical external side effects are audited, reversed, or compensated.

## Blameless Postmortems: Fixing Systems, Not Punishing People

Blamelessness assumes engineers acted in good faith within the tooling and guardrails available—punishing individuals creates concealment, while hardening systems prevents recurrence. Blameless still demands **strict ownership and verifiable closure**:

| Area | Useless Action Item | Verifiable Engineering Action Item |
| --- | --- | --- |
| **Tool Idempotency** | *"Remind engineers to be careful with retries"* | *"Enforce mandatory `idempotency_key` on all write tools and add [[tool-calling/00-index\|Tool Calling]] contract test proving 3 retries write 1 row (Owner: @alice, Due: Dec 18)"* |
| **Eval Regression** | *"Test more support chats before shipping"* | *"Add redacted minimal repro of duplicate-order bug to [[evaluation-framework/00-index\|Evaluation Framework]] v3.4 gate verifying CI returns BLOCK (Owner: @bob, Due: Dec 16)"* |
| **Observability** | *"Improve monitoring"* | *"Add Collector `trace_completeness < 95%` PAGE alert and pass quarterly sandbox drop drill (Owner: @carol, Due: Dec 20)"* |

## Quarterly Game Days

Rehearse five classic agent outages inside a safe sandbox before live customers rehearse them for you: ① primary LLM provider regional 503 failover; ② OTel Collector buffer saturation; ③ write-tool timeout retry storm (idempotency check); ④ guardrail service timeout (`fail-closed` verification); ⑤ runaway agent loop / token-spend circuit breaker.

## Self-Check

1. **Scenario: Tool HTTP success stays at 99.8%, yet customers report duplicate orders—and OTel trace completeness dropped to 40% during the same 20-minute window. Why doesn't 99.8% HTTP success rule out an outage, and what extra hazard does 40% trace completeness create?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Technical 200 OK $\neq$ idempotent business integrity**: without idempotency keys, every retried tool call happily inserts another duplicate row and returns HTTP 200. ② **40% trace completeness means 60% forensic blindness**: you lose both root-cause trace visibility *and* a complete trace list for enumerating affected orders, forcing cross-reconciliation against downstream database audit tables and payment ledgers to ensure zero missed customers.
   </details>

2. **Continuing above: after rollback stops new duplicate orders, what three verifications are required before closing user harm as resolved?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Telemetry recovery check**: confirm OTel Collector health and trace completeness $\ge 98\%$ so silence isn't blindness; ② **Side-effect reconciliation**: enumerate all duplicates created during the window via DB/ledger audits, cancel/refund duplicates, and verify customer notifications; ③ **Systemic prevention**: land a redacted offline regression case and write-tool idempotency contract test verified in CI.
   </details>

3. **Why is "blameless postmortem means nobody is accountable" a complete misunderstanding of Google SRE culture?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Blamelessness removes personal punishment for honest mistakes so engineers surface facts quickly and accurately. It intensifies **systemic accountability**: every postmortem asks why testing, canaries, SLIs, alerts, tool contracts, and runbooks failed to prevent or shorten harm, and tracks concrete engineering fixes with named owners, due dates, and acceptance evidence until verified complete.
   </details>

## Summary & Next Step

Put the entire observability and monitoring stack into hands-on practice with zero external dependencies in Python 3: [[observability-and-monitoring/project-and-self-check/08-offline-monitoring-audit-project-and-self-check|Project: Offline Monitoring Audit and Self-Check]].

## Verified References

- [NIST SP 800-61 Rev. 3: Incident Response Recommendations and Considerations for Cybersecurity Risk Management](https://csrc.nist.gov/pubs/sp/800/61/r3/final) (2025-04; verified 2026-12-04)
- [Google SRE Book: Managing Incidents](https://sre.google/sre-book/managing-incidents/) (verified 2026-12-04)
- [Google SRE Book: Postmortem Culture](https://sre.google/sre-book/postmortem-culture/) (verified 2026-12-04)
