---
title: "From Prototype to Launch and Exit"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - engineering-lifecycle
aliases:
  - AI Engineering Lifecycle Primer
  - AI Launch Gates
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: AI基础认知/02-工程决策/09-从原型到上线与退出.md
translation_source_hash: ff451db3fd8101648f3d31ffc3260aadb7db20758a2670ffd39fcd092a56f77b
translation_route: zh-CN/AI基础认知/02-工程决策/09-从原型到上线与退出
translation_default_route: zh-CN/AI基础认知/02-工程决策/09-从原型到上线与退出
---

# From Prototype to Launch and Exit

> [!abstract] Core Mental Model
> - **Three hard gates stand between a demo and production**: a Value Gate (real net lift over baseline), a Quality Gate (core and adversarial slices verified reproducibly), and a Risk Gate (least privilege, human oversight, telemetry, and tested rollback in place).
> - **Third-party dependencies are part of your release version**: Model snapshots, tool APIs, retrieval indexes, content filters, and vendor data terms can all drift silently—pin versions, track changelogs, and treat updates as regression triggers.
> - **Degradation, rollback, containment, and retirement are four distinct actions**: Mature teams document and rehearse how to turn an AI feature off *before* day one of traffic.

## Problem and Intuition: Why Impressive Local Demos Hit Minefields in Production

Building an AI prototype takes an afternoon: connect an API key, iterate on a prompt, and run three handcrafted samples. Pushing that prototype straight to thousands of users is where operational debt collects with interest:

- The prototype hard-coded `model="xxx-latest"`; two weeks later the provider silently updated safety filters, causing 15% of benign support requests to be falsely refused;
- The vector database blipped at 2:00 AM, and with no timeout or fallback path, the support portal hung for 30 seconds;
- A prompt tweak spiked complaint rates, yet nobody versioned the previous prompt and index together—forcing engineers to reconstruct the old prompt from memory at midnight.

**A prototype proves an idea has potential; production engineering proves the system stays controllable under faults, vendor drift, and active abuse.**

## Architecture and Mechanism: Eight Lifecycle Stages and Three Launch Gates

Mapping NIST AI RMF's continuous governance loops (**Govern, Map, Measure, Manage**—iterative dimensions, not a rigid waterfall) into an actionable delivery pipeline gives eight concrete stages protected by **three non-negotiable launch gates**:

```mermaid
flowchart LR
    P1["1. Context & Ownership"] --> P2["2. Scope & Boundaries"] --> P3["3. Data & Evidence"] --> P4["4. Prototype & Baseline"]
    P4 --> P5["5. Offline Eval & Handoff Pack"]
    P5 --> GATE{"Three Launch Gates (Value / Quality / Risk)"}
    GATE -->|"Fail: Narrow scope or add controls"| P2
    GATE -->|"Pass"| P6["6. Shadow Mode & Guarded Pilot"]
    P6 --> P7["7. Canary Rollout & Live Telemetry"]
    P7 --> P8["8. Degrade / Rollback / Post-Mortem / Retirement"]
    P8 -. "Promote audited regressions & fixes" .-> P3
```

### Eight Stages and Their Tangible Artifacts

| Stage | Core Focus | Required Versioned Artifacts |
| --- | --- | --- |
| **1. Context & Ownership** | Identify beneficiaries, affected users, approvers, and on-call owners | RACI / ownership matrix, applicable policies, risk tolerance |
| **2. Scope & Boundaries** | Freeze I/O contracts, non-goals, tool scopes, and stop triggers | Requirement card, trust-boundary diagram, output & tool schemas |
| **3. Data & Evidence** | Verify provenance, licensing, redaction, and split independence | Data inventory, retention/deletion rules, versioned eval sets |
| **4. Prototype & Baseline** | Validate feasibility on redacted/synthetic data against a simple baseline | Reproducible prototype, rule/human baseline score, initial failure log |
| **5. Offline Evaluation** | Run sliced holdout benchmarks and produce an explicit handoff pack | Eval report, baseline delta, uncovered risks, release recommendation |
| **6. Shadow & Pilot** | Validate live formats, latency, and human workflows safely | Pilot plan, user disclosure, override tracking, daily review cadence |
| **7. Rollout & Monitoring** | Pin full-stack release bundles; ramp traffic with OTel traces and alerts | Release checklist, SLO/cost/safety dashboards, incident runbook |
| **8. Incident & Exit** | Rehearse degradation, rollback, containment, and clean retirement | Severity tiers, rollback drill logs, sunset & data-cleanup plan |

> [!important] Offline Green Lights Need a Formal Handoff Pack
> Passing offline benchmarks is not a blank check to launch. Before pilot traffic begins, publish a **handoff pack** listing the exact release bundle ID, eval dataset version, **high-risk slices that remain uncovered**, the specific live metrics on-call engineers must watch during pilot, and exact auto-pause thresholds. Without that handoff, live incidents cannot be traced back to original launch assumptions.

### The Three Launch Gates (Each Has Veto Power)

1. **Value Gate**: Does the system measurably outperform the simple baseline or current workflow once inference spend, human review time, and maintenance cost are all counted?
2. **Quality Gate**: Do happy-path, missing/conflicting input, prompt-injection, dependency-failure, and key subgroup slices meet pre-committed thresholds reproducibly without leakage?
3. **Risk Gate**: Are named owners, least-privilege scopes, anti-rubber-stamp human oversight, redacted telemetry, alerting, and a rehearsed rollback procedure all verified?

If any gate fails, **narrow autonomy, shrink scope, or hold the launch**—never substitute "we'll watch it in production" for pre-launch verification.

### Treat Third-Party Dependencies as Part of Your Release Bundle

An AI system's release unit is far bigger than a Git SHA. Pin a complete **Release Bundle**:
`App Code + Pinned Model Snapshot ID + Prompt Template Version + Retrieval Index Snapshot + Tool API Version + Guardrail Policy + Vendor Data Terms`.

Treat provider deprecation notices, safety-layer updates, or pricing shifts as **mandatory regression triggers**—even when APIs continue returning `HTTP 200`.

## Engineering Practice: Distinguishing Four Operational Responses in Code

Vague runbooks say "roll back if something looks wrong." Production incidents demand choosing the right tool immediately:

| Action | When to Use It | Concrete Example |
| --- | --- | --- |
| **Degrade** | One advanced component or upstream dependency times out temporarily | Skip reranker after 800 ms timeout; serve hybrid retrieval flagged `degraded=true` |
| **Rollback** | A newly shipped prompt, model snapshot, or index causes quality regression | Atomically revert to the previous pinned Release Bundle |
| **Contain / Throttle** | Prompt-injection wave, abusive traffic spike, or misbehaving write tool | Disable all mutating tools (drop to read-only), tighten tenant rate limits, page security |
| **Retire / Exit** | Net value disappears, data authorization expires, or residual risk stays unacceptable | Shut down AI entry points cleanly, restore human/rule workflow, purge retained data on schedule |

Encoding release fingerprints and automatic runtime guard triggers in Python 3.12+:

```python
from dataclasses import dataclass
from typing import Literal

Action = Literal["continue", "degrade_to_readonly", "rollback_bundle", "halt_service"]


@dataclass(frozen=True)
class ReleaseBundle:
    bundle_id: str
    git_sha: str
    model_snapshot_id: str  # Never use floating aliases like "latest"
    prompt_version: str
    kb_index_version: str
    previous_stable_bundle_id: str


@dataclass(frozen=True)
class LiveHealthSnapshot:
    evidence_verify_fail_rate: float
    p95_latency_ms: int
    guardrail_block_spike: bool
    pii_leak_detected: bool


def evaluate_runtime_guard(health: LiveHealthSnapshot) -> tuple[Action, str]:
    """Evaluate live telemetry against automated safety and SLO tripwires."""
    if health.pii_leak_detected:
        return "halt_service", "critical_pii_exposure_detected"
    if health.guardrail_block_spike:
        return "degrade_to_readonly", "suspected_injection_or_abuse_spike"
    if health.evidence_verify_fail_rate > 0.03 or health.p95_latency_ms > 8000:
        return "rollback_bundle", "slo_or_quality_regression_exceeded"
    return "continue", "healthy"
```

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Hidden Operational Hazard | Engineering Fix |
| --- | --- | --- |
| "Shadow mode is invisible to users, so send unredacted prod data" | Still violates data governance, consent, and privacy minimization | Require lawful purpose, PII redaction, access controls, and log TTLs even in shadow mode |
| "We wrote 'roll back if needed' in the design doc" | During outages, old schemas break or old model snapshots are already retired | Rehearse rollback drills before major launches and monitor provider retirement calendars |
| "Only retire an AI feature if it crashes" | Silent money pits linger even when simpler UI/rules outperform them | Run quarterly net-value reviews with explicit sunset and data-deletion triggers |

## Practice and Self-Check

Hands-on exercise: You are upgrading an internal policy search bar into a citation-grounded LLM Q&A service. Draft: (1) 2 measurable criteria each for the Value, Quality, and Risk gates; (2) explicit degradation paths for empty retrieval, LLM timeout, citation-check failure, and ACL-sync failure; and (3) 2 rollback triggers plus 2 permanent retirement triggers.

Self-check questions:

1. How does Shadow Mode differ from releasing automated execution to 5% of live users?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Shadow Mode** runs the candidate asynchronously on live-like traffic and logs outputs purely for comparison—**zero results reach users and zero external writes execute**.
- **5% automated execution** exposes 5% of real users directly to hallucinations, faulty actions, and bad UX. High-risk changes should clear shadow runs or L2 draft pilots before taking live user impact.
</details>

2. If your frozen offline evaluation suite passed every threshold, why run a shadow or limited pilot before 100% rollout?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Offline suites cannot replicate three live realities: (1) brand-new phrasing, messy formatting, and emerging topics in live traffic; (2) real-world concurrency, rate limits, and upstream tail latency; and (3) how real human reviewers react under time pressure (such as automation bias or unexpected UI workarounds).
</details>

3. Why must model snapshot IDs and retrieval index versions be bundled with your Git commit as one atomic release unit?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Without touching application code, a silent model update, edited prompt template, or corrupted PDF re-index can dramatically shift production behavior.
- Versioning every behavior-shaping artifact together guarantees reproducibility, clear incident attribution, and clean single-command rollbacks.
</details>

4. Contrast degradation, rollback, and retirement—and give one example where a healthy, non-crashing AI feature should still be retired.
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Degradation** preserves core availability during temporary component faults; **rollback** undoes a regression introduced by a recent release; **retirement** shuts down a system that no longer delivers justified net value or compliance.
- Example for retiring a non-crashing system: six months post-launch, audits show staff spend longer double-checking AI drafts (plus API spend) than using an upgraded deterministic form template—or data licensing expires with no lawful replacement.
</details>

## Next Steps and Related Courses

- Operationalize canary releases, prompt registries, and FinOps in [[llmops/00-index|LLMOps, Release Governance, and FinOps]].
- Instrument end-to-end GenAI traces and live alerting in [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]].
- Continue to [[ai-foundations/02-engineering-decisions/10-responsible-use-and-risk-controls|10 Responsible Use and Risk Controls]] to turn responsible AI principles into concrete data, permission, human-oversight, and risk-register controls.

## References

- [NIST: AI Risk Management Framework 1.0](https://doi.org/10.6028/NIST.AI.100-1)
- [NIST: AI RMF Core & Playbook](https://airc.nist.gov/airmf-resources/playbook/)
- [Gebru et al.: Datasheets for Datasets](https://doi.org/10.1145/3458723)
- [Sculley et al.: Hidden Technical Debt in Machine Learning Systems](https://papers.nips.cc/paper/5656-hidden-technical-debt-in-machine-learning-systems)
