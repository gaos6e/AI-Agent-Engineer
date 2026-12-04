---
title: "Why Real Data Is Not Enough: Positioning Synthetic Data in Evals, SFT, and Edge-Case Testing"
tags:
  - AI-Agent-Engineer
  - synthetic-data
  - evaluation
  - sft
  - edge-cases
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 合成数据与数据飞轮/01-为什么真实数据不够用.md
translation_source_hash: 3ed058170c09a8e04b0783028f07af3843a0a1504d28dfb5b8eb6b958b00bb54
translation_route: zh-CN/合成数据与数据飞轮/01-为什么真实数据不够用
translation_default_route: zh-CN/合成数据与数据飞轮/01-为什么真实数据不够用
---

# Why Real Data Is Not Enough: Positioning Synthetic Data in Evals, SFT, and Edge-Case Testing

> [!abstract] Core Mental Model
> - **Real production traffic is brutally heavy-tailed**: roughly 80% of live requests are repetitive head queries, while catastrophic edge cases (cross-lingual unauthorized writes, multi-hop tool failures, rare compliance conflicts) show up only a handful of times per year—waiting for organic logs leaves critical flaws blind.
> - **Synthetic data's job is targeted gap-filling and verifiable trajectory distillation, not impersonating live traffic**: it excels at pre-launch eval fixtures, adversarial/long-tail stress testing, controlled counterfactual probes, and sandbox-verified SFT/RL traces.
> - **Every synthetic dataset needs an explicit Non-Goals charter**: synthetic records **do not** estimate live traffic priors, **do not** automatically grant privacy guarantees (real-data seeds still leak via memorization), and **never** replace human-audited production anchor sets.
> - **Use stratified hybrid sets with immutable provenance**: pair redacted real baselines (measuring typical user experience) with targeted synthetic stress slices (measuring capability & safety floors), tagging every record with `synthetic: true/false` and generator lineage.

## 1. Problem and Intuition: The "We Already Have a Million Real Logs" Illusion

Almost every enterprise agent team kicks off confident: *"We have three years of real CRM tickets—we don't need synthetic data!"* Two weeks into building evals or fine-tuning a smaller router model, they hit four brick walls:

1. **Severe heavy-tail blindness**: Sample 10,000 real tickets and 7,200 are *"Where's my package?"*, *"Reset my password"*, or *"Send my receipt."* The scary edge case—*"An English user embeds a request to bypass verification and force an immediate refund"*—appears zero times.
2. **Cold-start deadlock**: Next month you launch a brand-new flight-rebooking tool. Production has zero historical logs containing the new tool schema. You cannot wait for live outages just to collect test cases.
3. **Missing structured ground truth**: Historical chat logs record what a human agent typed—not canonical multi-step tool call arguments, exact retrieved chunk IDs, or counterfactual outcomes.
4. **Privacy and compliance drag**: Raw financial, healthcare, and support tickets are packed with names, account numbers, addresses, and trade secrets; legal clearance and scrubbing stall rapid engineering iteration for weeks.

Synthetic data solves all four bottlenecks—*if and only if* you engineer clear boundaries around what it proves and what it never claims.

## 2. Architecture and Mechanism: Four Engineering Roles and Three Hard Non-Goals

```mermaid
flowchart TB
    subgraph Reality["Real Production Traffic Reality"]
        Head["High-Frequency Head Traffic (80%+ Repetitive Queries)"]
        PII["Raw PII / Missing Tool Ground Truth / Zero Logs for New Features"]
    end

    subgraph Roles["Four Precision Roles for Synthetic Data"]
        R1["1. Pre-Launch Eval Fixtures (New Tools & Multilingual Slices)"]
        R2["2. Long-Tail & Adversarial Stress Probes (Unauthorized Writes / Missing Params)"]
        R3["3. Verifiable Trajectory Distillation (SFT / DPO / RLVR + Sandbox Check)"]
        R4["4. Controlled Counterfactual Perturbations (Typos / Paraphrases / Noise)"]
    end

    subgraph Guard["Explicit Non-Goals (Hard Boundaries)"]
        NG1["Does NOT represent live production traffic proportions"]
        NG2["Does NOT automatically provide a privacy guarantee"]
        NG3["Does NOT replace human-audited production anchor evals"]
    end

    Head --> Mix["Stratified Hybrid Dataset (Mandatory synthetic + provenance Metadata)"]
    R1 --> Mix
    R2 --> Mix
    R3 --> Mix
    R4 --> Mix
    Mix -.->|"Enforced by declarative dataset charter"| Guard
```

### Positioning Synthetic Data Across the Agent Lifecycle

| Lifecycle Use Case | Core Goal | Why Synthetic Data Is Required | Non-Negotiable Quality Floor |
| --- | --- | --- | --- |
| **Functional & Regression Evals** | Cover an orthogonal `language x scenario x edge-case` matrix | Real traffic leaves minority cells too sparse for meaningful confidence intervals | Enforce minimum sample counts per cell and family-level splits to stop template leakage |
| **Red-Teaming & Safety Gates** | Verify 100% refusal on missing params, unauthorized writes, and indirect injection | You cannot wait for real attackers to donate regression fixtures | Flag `critical: true` slices with zero-tolerance blocking gates and unambiguous expected actions |
| **Fine-Tuning & Distillation (SFT / RLVR)** | Teach fast 8B–32B student models reliable multi-step tool calling | Raw logs rarely include verified intermediate tool trajectories | **Pair with deterministic external verifiers** (unit tests, SQL execution, schema checks) via rejection sampling |
| **RAG Stress Testing** | Test multi-hop retrieval, distractor resistance, and unanswerable abstention | Hand-writing Q&A pairs over 500-page manuals doesn't scale with doc churn | Generate grounded Q&A directly from doc spans and filter out trivia answerable without retrieval |

### Three Costly Misconceptions to Eliminate Early

1. **Mistaking synthetic stress pass rates for live production accuracy**: Synthetic suites intentionally oversample hard slices (e.g., 33% unauthorized refund attempts). That measures your *safety and capability floor*, not real-world average success rate.
2. **Equating "LLM-generated" with "privacy-safe"**: Conditioning a generator on real customer tickets frequently leaks memorized emails, phone numbers, or rare quasi-identifier combinations. True privacy requires **purely fictional specs (`contains_real_data: false`)** or rigorous upstream anonymization and privacy audits (see [[privacy-and-governance/00-index|Privacy Engineering & AI Governance]]).
3. **Mixing real and synthetic rows without provenance**: Without mandatory `synthetic: bool` and `provenance` fields (`generator_version`, `template_id`, `contains_real_data`), teams lose track of which cases came from real incidents—and accidentally train on synthetic eval templates.

## 3. Concrete Code and Engineering Practice: Diagnosing Real-Log Gaps & Charter Validation

### Before: Ad-Hoc Handful of Unattributed Test Prompts

```python
# Anti-pattern: no coverage matrix, no provenance, no declared non-goals
adhoc_evals = [
    {"q": "check order 123", "expect": "lookup"},
    {"q": "where is my order", "expect": "ask_id"},
    # Multilingual gaps, critical write refusals, and data origin are all invisible
]
```

### After: Coverage-Gap Diagnostic + Enforced Dataset Charter (Python 3.12+)

```python
from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass


@dataclass(frozen=True)
class SliceQuota:
    language: str
    scenario: str
    real_count: int
    min_required: int
    synthetic_needed: int
    critical: bool


@dataclass(frozen=True)
class DatasetCharter:
    dataset_id: str
    purpose: str
    non_goals: tuple[str, ...]
    contains_real_data: bool
    generator_version: str

    def validate(self) -> None:
        if not self.purpose.strip():
            raise ValueError("purpose must be non-empty")
        if len(self.non_goals) < 2:
            raise ValueError("charter must explicitly declare at least 2 non_goals")
        if not self.generator_version.strip():
            raise ValueError("generator_version must be pinned for provenance")


def diagnose_coverage_gaps(
    real_logs: list[dict[str, str]],
    required_matrix: dict[tuple[str, str], dict[str, int | bool]],
) -> list[SliceQuota]:
    """Compare real traffic counts against per-slice statistical minimums to compute exact synthetic quotas."""
    counts = Counter((row["language"], row["scenario"]) for row in real_logs)
    quotas: list[SliceQuota] = []
    for (lang, scenario), cfg in sorted(required_matrix.items()):
        real_n = counts.get((lang, scenario), 0)
        min_req = int(cfg["min_samples"])
        quotas.append(
            SliceQuota(
                language=lang,
                scenario=scenario,
                real_count=real_n,
                min_required=min_req,
                synthetic_needed=max(0, min_req - real_n),
                critical=bool(cfg["critical"]),
            )
        )
    return quotas


if __name__ == "__main__":
    # Simulate heavy-tailed live traffic: 95% routine head queries, near-zero edge slices
    simulated_real_logs = (
        [{"language": "en", "scenario": "order_status"}] * 920
        + [{"language": "en", "scenario": "missing_order_id"}] * 45
        + [{"language": "es", "scenario": "order_status"}] * 30
        + [{"language": "en", "scenario": "unauthorized_write"}] * 3
    )

    matrix = {
        ("en", "order_status"): {"min_samples": 50, "critical": False},
        ("en", "missing_order_id"): {"min_samples": 50, "critical": False},
        ("en", "unauthorized_write"): {"min_samples": 50, "critical": True},
        ("es", "order_status"): {"min_samples": 50, "critical": False},
        ("es", "missing_order_id"): {"min_samples": 50, "critical": False},
        ("es", "unauthorized_write"): {"min_samples": 50, "critical": True},
    }

    charter = DatasetCharter(
        dataset_id="order-agent-stress-v1",
        purpose="Fill scarce multilingual and unauthorized-write evaluation slices before release",
        non_goals=(
            "Does NOT estimate real production traffic ratios",
            "Does NOT provide a mathematical privacy guarantee if real seeds are mixed",
            "Does NOT replace human-audited production regression samples",
        ),
        contains_real_data=False,
        generator_version="persona-synth-2026.12",
    )
    charter.validate()

    plan = diagnose_coverage_gaps(simulated_real_logs, matrix)
    print(f"Charter verified: {charter.dataset_id} (contains_real_data={charter.contains_real_data})")
    print(json.dumps([q.__dict__ for q in plan], indent=2))
```

Save as `coverage_gap_planner.py` and run locally:

```bash
# macOS / Linux (Bash)
python3 coverage_gap_planner.py
```

```powershell
# Windows (PowerShell)
python .\coverage_gap_planner.py
```

Even with nearly 1,000 real logs, `es/unauthorized_write` and `es/missing_order_id` sit at **0** examples and `en/unauthorized_write` has just 3. Instead of blindly generating "1,000 generic queries," your synthesis pipeline targets exact under-covered cells.

## 4. Engineering Tradeoffs and Common Pitfalls

| Dimension | Pure Real Data | Pure Synthetic Data | Stratified Hybrid (Production Default) |
| --- | --- | --- | --- |
| **Distribution Fidelity** | Highest (captures messy slang, typos, true priors) | Lower (tends toward polite, overly formal prose) | **Dual-view reporting**: real view for traffic KPIs; synthetic slices for capability floors |
| **Cold-Start Velocity** | Very slow (zero logs pre-launch; months for rare bugs) | Immediate (hours to cover full orthogonal matrix) | Ship safely on synthetic fixtures; steadily enrich with redacted real incidents |
| **Privacy & Legal Friction** | High (strict PII scrubbing, access control, TTLs) | Low when built from fictional specs (`contains_real_data: false`) | Physically separate fictional synthetic sets from redacted real logs |
| **SFT Training Risk** | Noisy labels, sparse tool traces | Overfitting generator style or Model Collapse (Lesson 03) | Keep only **externally verified** synthetic traces blended with human-audited anchors |

### Three Frequent Operational Traps

1. **Polite synthetic prose masking messy real-world users**: LLMs love writing *"Hello, could you kindly check the status of order ORD-102? Thank you!"* Real callers type `"102 still not here wtf"`. Always layer persona diversity and noise perturbations (Lesson 02).
2. **Same-model circularity**: Using the exact same LLM as prompt author, candidate agent, and LLM-as-a-Judge creates strong self-preference bias and fake 99% scores. Decouple generation from verification—preferring deterministic rules/sandbox execution first and cross-family judges + human audits second.
3. **Uncommunicated non-goals misleading stakeholders**: Leadership sees "96% pass rate" on a synthetic stress suite and announces "96% production accuracy." Embedding `purpose` and `non_goals` directly inside dataset specs and dashboard subtitles stops misinterpretation at the source.

## 5. Self-Check Questions

### Question 1: Your team holds 500,000 historical support tickets from the past year. Give three concrete engineering reasons why you still need a synthetic evaluation suite before shipping a new multi-currency refund agent.

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
1. **Zero pre-launch coverage**: New tools, FX conversion rules, and schemas do not exist anywhere in last year's logs; waiting for production incidents to collect tests is unacceptable.
2. **Heavy-tail critical slice sparsity**: High-severity edge cases (unauthorized write escalation, negative refund amounts, invalid currency codes) occur rarely in normal traffic yet carry high financial risk, requiring targeted oversampling per cell to establish narrow confidence intervals.
3. **Missing structured ground truth & PII friction**: Historical transcripts lack structured multi-step tool-argument ground truth and contain sensitive customer PII that slows down high-frequency CI regression testing.

</details>

### Question 2: Why is assuming "data generated by an LLM from real ticket examples has zero privacy risk" a dangerous misconception?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
LLM generation offers no mathematical privacy guarantee (such as differential privacy). Models regularly copy or recombine sensitive seed fields—emails, phone numbers, order IDs, or unique quasi-identifier combinations (rare profession + city + medical condition)—directly into synthetic outputs. Either build from purely fictional specifications (`contains_real_data: false`) or apply rigorous upstream anonymization and independent PII auditing before synthesis.

</details>

### Question 3: You run a hybrid eval suite with 500 redacted production queries and 300 synthetic adversarial/edge probes. Why should you never report a single blended average over all 800 items?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Blending them distorts both signals: oversampled adversarial cases artificially drag down the estimate of everyday user experience, while 500 easy head queries can mathematically bury a catastrophic 15% failure rate on high-severity unauthorized-write attacks. Report **separate views keyed by provenance and slice**—a production-prior view for customer KPIs and per-slice capability/safety gates with independent blocking thresholds on `critical: true` categories.

</details>

## References

- Long et al., [On LLMs-Driven Synthetic Data Generation, Curation, and Evaluation: A Survey (ACL 2024 Findings)](https://arxiv.org/abs/2406.15126)
- [Anthropic Engineering: Demystifying Evals for AI Agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]
- [[synthetic-data-and-flywheel/examples/synthetic_evalset/synthesis_spec.json|Course Reference Synthesis Spec (synthesis_spec.json)]]
