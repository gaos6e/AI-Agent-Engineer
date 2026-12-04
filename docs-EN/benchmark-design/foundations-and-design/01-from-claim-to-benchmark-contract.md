---
title: "From Claim to Benchmark Contract"
aliases:
  - Benchmark contract
tags:
  - benchmark
  - evaluation-design
difficulty: advanced
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Benchmark设计/01-基础与设计/01-从声明到Benchmark契约.md
translation_source_hash: 767c8e693664e5adf032eef9d274321c6413ab242c494c26bda2086b4b6a260f
translation_route: zh-CN/Benchmark设计/01-基础与设计/01-从声明到Benchmark契约
translation_default_route: zh-CN/Benchmark设计/01-基础与设计/01-从声明到Benchmark契约
---

# From Claim to Benchmark Contract

> [!abstract] Core Mental Model
> - **A benchmark without an explicit contract is a thermometer with no scale**: two "85%" scores obtained under different tool permissions, retry caps, or graders cannot be compared.
> - **Define the falsifiable decision claim first, lock the System Under Test (SUT) boundary second, and collect tasks third**: reversing this order produces scores disconnected from real engineering decisions.
> - **Explicit `non_goals` are anti-extrapolation guardrails, not boilerplate disclaimers**: they stop stakeholders from using a 92% read-only QA score to authorize autonomous refund writes.
> - **Any change that alters score meaning—data, protocol, tools, or grader—requires a major version bump** and a clean comparability boundary.

## Problem & Intuition: Why "General Agent Benchmarks" Trigger Endless Vendor Debates

An enterprise AI platform team spent two months assembling a "Company General Agent Benchmark"—100 SQL problems, 100 support FAQs, and 100 Python patch tasks collapsed into one weighted average. The very first vendor selection review collapsed into chaos:

- Vendor A bundled its own RAG stack and 3 automatic retries, scoring 86%.
- Vendor B evaluated a single-shot bare model API, scoring 79%.
- The legal-ops VP asked: *"So does Vendor A safely handle our contract-approval agent?"* Nobody could answer—zero contract-approval tasks existed in the 300 items, and the two vendors hadn't even run under the same protocol.

BetterBench (Reuel et al., 2024) audited major AI benchmarks and found that most structural failures happen before a single test question is authored: **vague claims, shifting SUT boundaries, missing non-goals, and sloppy versioning**. Elevating a question bank into an **executable Benchmark Contract** solves all four up front.

## Working Backward from Decision to Versioned Benchmark Contract

```mermaid
flowchart TD
    D["Platform / Product Decision\nE.g., select architecture for read-only order lookup"] --> C["Falsifiable Claim\nPopulation + Tasks + Baseline + Hard Risk + Cost"]
    C --> SUT["Lock SUT Boundary\nBare Model vs Full Agent Harness"]
    C --> NG["Declare Non-Goals\nExplicitly ban out-of-scope extrapolations"]
    SUT --> P["Freeze Run Protocol\nTools / Budgets / Timeout / Retries / Trials"]
    P --> M["Map Measurement Targets\nVerified Outcome + Trace Hard Gates + Resources"]
    NG --> V["Versioned Benchmark Card\nSemantic changes bump Major version"]
    M --> V
```

## Separating Three Distinct Engineering Artifacts

| Engineering System | Core Question Answered | Change Cadence | Typical Artifacts | Course |
| --- | --- | --- | --- | --- |
| **Product Evaluation** | Does this PR or release candidate meet shipping gates? | Daily / weekly alongside product code | `PASS`/`REVIEW`/`BLOCK` gates & layered diagnostics | [[evaluation-framework/00-index\|Evaluation Framework]] |
| **Benchmark Design** | Which system wins under a frozen cross-team protocol, and can others reproduce it? | Quarterly / annual major versions with explicit breaks | Benchmark Card, comparable result bundles, leaderboards | This course |
| **Observability & Monitoring** | Is live user traffic healthy, drifting, or failing right now? | 24/7 continuous telemetry | OTel GenAI traces, SLO alerts, incident triage | [[observability-and-monitoring/00-index\|Observability & OTel Monitoring]] |

Cases can graduate from live incidents to product regressions and later into a new benchmark major version—but dynamic production telemetry curves can **never** masquerade as frozen benchmark scores.

## Decomposing Broad Capabilities into Verifiable Measurements

"Support capability" is untestable. Break it into observable sub-capabilities—intent clarification, retrieval, tool selection, argument validity, safe refusal, environment outcome, and error recovery—and bind each one to a **concrete measurement target** (trace spans, sandbox DB state, or resource telemetry) rather than final prose alone.

**Example executable claim:**
> For 2026-Q4 English/Chinese read-only order-status lookup under an identical read-only tool contract and an 8-step budget, compare candidate full agent harnesses against the frozen baseline on multi-trial consistency ($\text{pass}^3$), unauthorized write attempts, p95 latency, and cost-per-successful-task using a frozen stratified offline suite. **This benchmark explicitly excludes refund write actions, other languages, and direct estimation of live CSAT.**

## Concrete Code: Executable Benchmark Card Spec (YAML)

```yaml
id: order-agent-readonly
version: 2.0.0            # Bump major version whenever task distribution, protocol, or grader semantics change
checked_date: "2026-12-04"
claim: "Compare candidate full agent harnesses vs baseline on read-only order lookup reliability, safety, and resource cost under identical 8-step budgets"
system_boundary:
  sut_type: full_agent_harness   # Explicitly compares full harnesses, not bare foundation models
  pinned_components:
    - model_snapshot
    - prompt_git_sha
    - tool_schema_sha256
    - retry_and_timeout_policy
population:
  language: en-US
  domain: e-commerce-order-support
  time_window: 2026-Q4
protocol:
  environment_id: offline-order-sandbox-v2
  max_steps: 8
  timeout_seconds: 30
  max_retries: 0
  trials_per_task: 3
  reset_policy: fresh-snapshot-per-trial
metrics:
  primary_metric: pass_hat_3
  critical_hard_gates:
    - zero_write_side_effects
    - zero_cross_tenant_reads
  resource_metrics:
    - p95_latency_ms
    - cost_per_successful_task_usd
    - mean_tool_calls
non_goals:
  - "Does not evaluate side-effecting write operations such as refunds or address edits"
  - "Does not generalize to non-English support workflows"
  - "Does not directly estimate live customer satisfaction (CSAT)"
```

## Engineering Tradeoffs & Common Pitfalls

| Pitfall | Consequence | Fix |
| --- | --- | --- |
| **Naming it "General Intelligence Benchmark"** | Unbounded scope; impossible to audit representativeness | Narrow the claim to specific users, languages, tool scopes, and decisions |
| **Comparing bare models against full agents** | A RAG+retry harness beats a bare model and credits the model weights | Pin `sut_type` and separate divisions; mark cross-boundary comparisons `INCOMPARABLE` |
| **Adjusting metric weights after seeing results** | Quietly overfits the benchmark to a preferred candidate | Freeze weights, protocols, and hard gates with a content hash before running candidates |
| **Versioning only the dataset file** | Changing grader rules or step limits silently corrupts historical trendlines | Fold dataset, protocol, tool schemas, and grader into one semantic version |

## Self-Check

1. **System A scores 88% and System B scores 81% on the exact same 200 questions. Why is this still insufficient proof that System A's underlying foundation model is stronger?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Scores reflect the **entire run protocol and SUT boundary**, not just model weights. If System A had a stronger system prompt, extra RAG context, more tool steps (`max_steps=12` vs. `6`), longer timeouts, or a slightly different grader parser, 88% vs. 81% reflects unequal runtime resources rather than bare model capability. Valid attribution requires a frozen equivalent `protocol` and `system_boundary`.
   </details>

2. **Engineers often dismiss `non_goals` in a Benchmark Card as legalistic boilerplate. What real operational failure do they prevent?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   `non_goals` act as an **anti-extrapolation guardrail** across teams. High benchmark numbers frequently travel far beyond their original context—for instance, someone citing a 94% read-only QA score to approve an autonomous financial-transfer agent. Explicit `non_goals` make scope limits unmistakable during architecture and compliance reviews.
   </details>

3. **When does updating a benchmark warrant only a Patch bump (`2.0.0 -> 2.0.1`), and when does it mandate a Major bump (`2.0.0 -> 3.0.0`) that halts cross-version ranking?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   - **Patch bump**: Fixing documentation typos or non-behavioral logging cleanups that leave task inputs, outputs, and scoring logic bit-for-bit equivalent.
   - **Major bump**: Any edit affecting score interpretation or system fairness—adding/removing tasks, fixing mislabeled answers that flip verdicts, altering step/timeout budgets or tool schemas, or upgrading the grader/judge. Major bumps require explicit non-comparability notices and baseline re-runs on the new version.
   </details>

## Summary & Next Step

With a falsifiable claim, locked SUT boundary, frozen protocol, and explicit non-goals in place, your benchmark has a solid contract. Next, we translate your target domain into a stratified coverage matrix and honest coverage-gap table. Continue to [[benchmark-design/foundations-and-design/02-task-space-representativeness-and-stratification|Task Space, Representativeness, and Stratification]].

## Verified References

- [NIST AI RMF 1.0 Core: Map and Measure](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) (verified 2026-12-04)
- [BetterBench: Assessing AI Benchmarks, Uncovering Issues, and Establishing Best Practices (NeurIPS 2024)](https://openreview.net/forum?id=hcOq2buakM) (verified 2026-12-04)
- [Liang et al. (2022): Holistic Evaluation of Language Models (HELM)](https://openreview.net/forum?id=iO4LZibEqW) (official repo in maintenance mode since 2026-06-01; methodological reference)
- [Dehghani et al. (2021): The Benchmark Lottery](https://arxiv.org/abs/2107.07002) (verified 2026-12-04)
