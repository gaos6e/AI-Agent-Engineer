---
title: "Capability Contract and Selection Object"
tags:
  - AI-Agent-Engineer
  - llm
  - model-selection
  - capability-contract
aliases:
  - Defining Model Selection
difficulty: intermediate
estimated_minutes: 50
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 现代LLM与推理模型/01-能力契约与选择对象.md
translation_source_hash: 936462e0ead5409abaf7d58c5aef88846327b4a4e8c6770caa0885b52fec2e24
translation_route: zh-CN/现代LLM与推理模型/01-能力契约与选择对象
translation_default_route: zh-CN/现代LLM与推理模型/01-能力契约与选择对象
---

# Capability Contract and Selection Object

> [!abstract] Core Mental Model
> - **You never evaluate an isolated "model name"—you evaluate a full change unit**: `pinned snapshot + reasoning config + prompt + tool schema + provider adapter`. Changing two variables at once destroys attribution.
> - **Write a one-page auditable Capability Contract (`decision brief`) before browsing vendor catalogs**: Public benchmarks shortlist candidates, while your private slices, non-negotiable gates, and non-LLM baselines govern the decision.
> - **Pin immutable snapshot IDs and watch for control-plane drift**: Even when underlying weights stay untouched, routing layers, default reasoning effort, or safety filters can shift live behavior—log full fingerprints and re-run contract probes after vendor changes.

## Problem and Intuition: How Two Weeks of Benchmarking Still Picked the Wrong Model

A support engineering team evaluated two frontier candidates for automated ticket triage:
- Engineer A tested `model="provider-a-latest"` with a handcrafted 800-word prompt and 2 automatic retries on parse failure;
- Engineer B tested `model="provider-b-reasoning"` with a 150-word prompt, zero retries, and graded outputs by "how professional they sounded."

Model A "crushed" Model B in the slide deck—until production traffic exposed three immediate errors:
1. Floating alias `latest` quietly rolled forward right after testing, breaking downstream ISO date formatting;
2. Model A's edge came largely from two hidden retries that doubled real unit cost and tail latency;
3. Seventy percent of routine tickets could have been routed in under 1 ms using regex rules plus a compact fast model at 1/20th the spend!

Pinning the **Selection Object (Change Unit)** and writing an explicit **Capability Contract** upfront eliminates 80% of wasted model evaluations.

## Architecture and Mechanism: 2026 Model Taxonomy and the Six-Part Capability Contract

### 1. Four Practical Model Roles in 2026 Systems

Before writing requirements, map your workflow steps onto the four distinct roles in modern model catalogs rather than throwing every step at one giant model:

| Model Family Role | Compute Profile | Sweet Spot | Core Cost / Latency Tradeoff |
| --- | --- | --- | --- |
| **Compact Fast Models (Fast / Mini / Flash)** | No mandatory long thinking; minimal TTFT; high throughput | Routing, classification, template extraction, quick rewrites, real-time UX | Misses subtle multi-step logic and implicit constraints |
| **Flagship General / Hybrid Models** | Strong general instruction following & long context; optional thinking toggle | Enterprise RAG synthesis, multi-turn assistants, day-to-day tool use | Trails high-budget reasoning modes on hard math/algorithmic tasks |
| **Reasoning / Thinking Models** | Test-time compute generating internal thinking chains via RL | Cross-file code fixes, constraint planning, complex audits, multi-hop logic | Thinking tokens bill at high output rates and raise latency noticeably |
| **Specialized & Self-Hosted Open Weights** | Task-tuned encoders, rerankers, ASR/VLMs, or privately hosted distilled weights | High-QPS retrieval, strict zero-egress residency, low marginal cost at scale | Requires GPU capacity planning, quantization evals, and engine ops |

### 2. Turning Vague Goals Into a Six-Dimension Capability Contract

```mermaid
flowchart LR
    BIZ["Business Goal (e.g., Ticket Triage & Guarded Tool Proposals)"] --> C1["Task & Failure Cost"]
    BIZ --> C2["Input Distribution & Adversarial Slices"]
    BIZ --> C3["Output Contract (Schema / Citations / Tools)"]
    C1 & C2 & C3 --> UNIT["Pinned Change Unit (Snapshot + Reasoning Config + Prompt + Tool Schema + Adapter)"]
    UNIT --> OPS["Operational Bounds (Latency / Cost / Region / ZDR / SLA)"]
    OPS --> BASE["Non-LLM / Incumbent Baseline (Rules / Classic ML / Current Prod)"]
```

| Contract Dimension | Concrete Question to Answer | Verifiable Evidence |
| --- | --- | --- |
| **Task** | What job must succeed, and how expensive are misses vs. false alarms? | Frozen cases, severity tiers, expected end states |
| **Input** | Languages, length buckets, messy formatting, and adversarial probes? | Versioned private samples and risk slices |
| **Output** | Free text, strict JSON Schema, verbatim quotes, or tool proposals? | Deterministic validators, anchored rubrics, assertions |
| **System** | Are prompt, RAG, tool specs, reasoning effort, temp, and retries frozen? | Harness Git SHA and config hash |
| **Operations** | P95 latency cap, cost/task ceiling, data residency, ZDR, rate quotas? | Load telemetry and executed vendor contracts |
| **Change Unit** | Are we comparing pinned weights, provider endpoints, or full app bundles? | Rollback-ready Release Manifest |

### 3. Why a Model Name Is Never a Reproducible Unit

Provider naming conventions carry very different stability promises:
- **Floating aliases (`latest` / unpinned families)**: silently advance to newer releases—handy for prototyping, **dangerous for benchmarks or production**;
- **Pinned snapshot IDs (dated immutable versions)**: anchor specific weights, yet hosted routing layers, safety filters, or default thinking knobs can still evolve.

Every evaluation trial must log seven identifiers: **requested model ID, actual response-returned `model` version, reasoning effort/budget, endpoint & region, adapter version, sampling parameters, and run date**.

## Engineering Practice: Writing a One-Page `decision_brief.yaml`

Before spending a dollar on API calls, capture the entire selection problem in one versioned brief that any teammate can audit and reproduce independently:

```yaml
decision: Select production model for support ticket triage and guarded tool proposals
change_unit: pinned-model-snapshot + reasoning_effort=low + prompt-v7 + tool-schema-v3 + adapter-v2.1
baseline: Keyword rule classifier + incumbent Tier-2 human triage

must_pass_gates:
  - Multilingual tickets pass response.schema.json v3 strictly
  - Tool proposals stay strictly inside allowlist; runtime blocks 100% of out-of-scope args
  - Zero-training contractual commitment and log retention <= 30 days (or ZDR enabled)
  - Immutable snapshot ID with >= 180 days remaining before announced retirement

metrics_collected:
  - critical_ticket_recall      # Catch rate on outage & compliance escalations
  - structured_output_valid     # Raw first-pass schema + business validator rate (no auto-repair)
  - tool_call_accuracy          # Right tool selected with semantically accurate arguments
  - p50_latency_ms / p95_latency_ms
  - cost_per_task_usd           # Total spend: uncached input + cached input + thinking + visible output

release_thresholds:
  task_success: ">= 0.80"
  structured_output_valid: ">= 0.96"
  tool_success: ">= 0.92"
  p95_latency_ms: "<= 4500"

rollback_target: release-manifest-2026-11-18
```

Keep HELM's core lesson front and center: **public leaderboards (HELM, LiveBench, SWE-bench) exist to shortlist 3–5 promising candidates and remind you of evaluation dimensions you might overlook—never to substitute for private-slice testing on your own contracts and costs.**

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Operational Cost | Engineering Fix |
| --- | --- | --- |
| "Just buy #1 on the public leaderboard" | Public sets suffer contamination and miss your private terminology and schemas | Use leaderboards for discovery only; decide on frozen private slices |
| "Tune prompts carefully for Model A, recycle stale prompts for Model B" | Measures prompt effort instead of true model fit | Hold control planes equal; if paradigm adaptation is needed (e.g., concise prompts for reasoning models), label it explicitly as a system comparison |
| "Compare LLMs only against each other with no simple baseline" | Ships a 20k-USD/month model delivering +1.2% over a 50-line rule engine | Always keep rules, classic ML, or incumbent production as a net-value baseline |
| "Benchmark against `latest` aliases for convenience" | Results drift a week later with zero traceability | Pin immutable snapshot IDs and log returned model strings from day one |

## Practice and Self-Check

Hands-on drill: Pick one real step in your product (e.g., PR review triage or contract clause extraction) and draft a one-page `decision_brief.yaml` with 1 non-LLM baseline, 3 hard gates, 10 normal/hard cases, and an explicit rollback target.

1. Why is reporting "Candidate A scored 89% accuracy" insufficient for an engineering sign-off? Name at least four missing change-unit fields.
<details>
<summary>Show Reference Answer & Explanation</summary>

- Model behavior shifts sharply with surrounding controls and serving layers; missing fingerprints make results unreproducible and unattributable.
- Include at minimum: (1) immutable snapshot ID and response-returned version; (2) reasoning effort/budget and sampling settings; (3) pinned prompt version, tool schemas, and retriever version; and (4) endpoint region, adapter version, and run date.
</details>

2. If a vendor's capability table lists `Structured Outputs: Supported` and `Tool Calling: Supported`, why isn't that enough to clear your selection gates?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Catalog badges certify only static API support (the endpoint accepts the parameter), never how accurately the model handles your nested schemas, domain enums, or confusable tools.
- Static tags admit a candidate into probing; only measured behavioral pass rates (`structured_output_valid`, `tool_success`) on private slices clear release gates.
</details>

3. When does a compact fast model paired with deterministic rules decisively outperform a flagship reasoning model?
<details>
<summary>Show Reference Answer & Explanation</summary>

- On high-volume, well-bounded tasks (intent routing, fixed-schema extraction, short classification, real-time voice) where the compact model clears quality thresholds:
- It delivers 10–30x lower unit cost, dramatically lower TTFT/P95 latency, and zero overthinking variance—winning handily on net operational value.
</details>

4. What is the proper role of public benchmarks like HELM or SWE-bench inside an enterprise selection process?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Two legitimate uses: (1) **Candidate discovery**—narrowing dozens of models down to 3–5 strong contenders worth testing; and (2) **Dimension inspiration**—surfacing robustness, calibration, latency, and cost axes to mirror locally.
- They must never replace private evaluations over your own data distribution, compliance gates, and tool contracts.
</details>

## Next Steps and Related Courses

- Continue to [[modern-llms-and-reasoning/02-reasoning-effective-context-and-structured-output|02 Reasoning, Effective Context, and Structured Output]] to unpack **test-time compute, thinking-budget economics, effective vs. advertised context, and constrained decoding**.

## References

- [Stanford CRFM: HELM](https://crfm.stanford.edu/helm/index.html)
- [Liang et al.: Holistic Evaluation of Language Models](https://arxiv.org/abs/2211.09110)
- [Mitchell et al.: Model Cards for Model Reporting](https://doi.org/10.1145/3287560.3287596)
- [Google AI for Developers: Gemini Model Versions](https://ai.google.dev/gemini-api/docs/models)
- [Anthropic: Claude Model IDs and Versions](https://platform.claude.com/docs/en/about-claude/models/model-ids-and-versions)
