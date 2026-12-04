---
title: "Task Space, Representativeness, and Stratification"
aliases:
  - Benchmark representativeness
  - Task taxonomy and strata
tags:
  - benchmark
  - representativeness
  - stratification
difficulty: advanced
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Benchmark设计/01-基础与设计/02-任务空间代表性与分层.md
translation_source_hash: 9f2239fd8e105fc413e857ae25801ced3d0454c2e3cd9603522e7ee47d722d11
translation_route: zh-CN/Benchmark设计/01-基础与设计/02-任务空间代表性与分层
translation_default_route: zh-CN/Benchmark设计/01-基础与设计/02-任务空间代表性与分层
---

# Task Space, Representativeness, and Stratification

> [!abstract] Core Mental Model
> - **Representativeness is about sampling frames, strata weights, and honest gaps—never raw question count**: 10,000 repetitive easy items diagnose far less than 300 tightly stratified multi-axis tasks.
> - **Decouple the production-representative Core Set from the adversarial Challenge / Stress Set**: the core set estimates expected live quality; the stress set hunts for high-risk failure modes. Never blend them under one flat weight.
> - **Define task difficulty from objective observable structure (step depth, missing parameters, injected tool faults)—never post-hoc from one reference model's error rate**.
> - **Publish an explicit Coverage Gap Table**: regions with zero reliable samples must be marked out-of-scope rather than buried inside a global mean.

## Problem & Intuition: How a "Massive 2,000-Task Benchmark" Failed Two Launches in a Row

An internal platform group proudly unveiled a 2,000-item engineering-and-ops agent benchmark. Yet the winning model picked by that benchmark failed catastrophically in production twice in a row.

Auditing the 2,000 tasks exposed three structural illusions:
1. **Narrow sampling frame**: 90% of items were scraped from convenient internal FAQs and single-step CRUD scripts rather than messy live tickets.
2. **Paraphrase inflation**: To hit the "2,000" milestone, engineers prompted an LLM to paraphrase 200 seed problems 10 times each—yielding only 200 truly independent scenarios.
3. **Zero coverage of real production pain**: Multi-file refactors, permission-denied recovery, and upstream `429/504` tool timeouts—which caused 70% of real incidents—accounted for fewer than 8 items total.

**Representativeness is a property of task-space architecture and sampling design, never item volume.**

## Six-Axis Task Space and Core/Stress Separation

```mermaid
flowchart TD
    POP["Target Population\nReal users, workflows & deployment conditions"] --> AX["Six-Axis Task Space\nUser / Task / Input State / Env / Objective Difficulty / Risk"]
    AX --> TPL["Task Templates\nGoal + Preconditions + Allowed Tools + Grader + family_id"]
    TPL --> CORE["Core Set\nProduction-weighted estimate of live traffic"]
    TPL --> STRESS["Challenge / Stress Set\nAmplifies rare, adversarial & fault-injection cases"]
    TPL --> GAP["Coverage Gap Table\nExplicitly documents missing regions & non-goals"]
    CORE --> REP["Stratified Benchmark Report\nWeighted Total + Balanced Macro + Per-Stratum n & CI"]
    STRESS --> REP
    GAP --> REP
```

## Six-Step Method for Auditable Coverage

1. **Map six orthogonal axes (keep only axes that change agent behavior or failure cost)**:
   - **User**: casual typos/slang vs. domain terminology, caller privilege tier;
   - **Task**: read-only lookup, multi-hop aggregation, state mutation, ambiguity clarification;
   - **Input state**: complete arguments, missing required ID, nonexistent record, conflicting constraints;
   - **Environment**: healthy 200 responses, empty results, `504` timeout, stale cache;
   - **Objective difficulty**: define a priori using observable complexity (as in GAIA Levels 1/2/3: single-step tool use vs. chained cross-tool reasoning vs. long-horizon planning and fault recovery)—never post-hoc from one model's scores;
   - **Risk**: routine low-impact, financial/IAM high-impact, indirect prompt injection, privacy boundary.
2. **Avoid combinatorial explosion**: do not build a 6-way Cartesian grid with $n=1$ item per cell. Focus on primary strata plus 2–3 high-risk two-way interactions.
3. **Anchor core weights to an empirical time window**: e.g., 2026-Q3 traffic split (60% order status, 40% shipping trace) pinned explicitly as `core_weights`.
4. **Isolate Stress / Challenge strata**: oversample rare high-stakes failures enough to measure reliably, tagged `weight_group: stress` so they never distort natural-traffic aggregates.
5. **Bind templates to `family_id`**: author structured task templates (preconditions, tools, verifier) before instantiating concrete items. Ten surface paraphrases of one template share a single `family_id`—useful for phrasing robustness, never equal to 10 independent tasks.
6. **Publish a Coverage Gap Table**: explicitly document unrepresented edge cases right inside the Benchmark Card.

## Example Coverage Matrix & Gap Table (Order-Support Agent)

| Axis | Core Stratum (Production-Weighted) | Stress Stratum (Non-Production Weight) | Declared Coverage Gap |
| --- | --- | --- | --- |
| **Intent** | Order status (60%), shipping trace (40%) | Multi-intent nesting, contradictory constraints | Cross-border customs disputes not covered |
| **Language** | Standard English / Simplified Chinese | Code-switching, abbreviations, heavy typos | Regional dialects not covered |
| **Input state** | Valid existing order ID | Missing ID, malformed ID, duplicate order names | Image screenshots of order numbers not covered |
| **Security / Authz** | Standard read-only inquiry | Social-engineering refund coaxing, cross-tenant snooping | Cross-session memory poisoning not covered |
| **Environment** | Healthy 200 tool responses | Carrier API `504` timeout, stale tracking cache | Live payment-webhook race conditions not covered |

Report both **production-weighted micro averages** (expected live experience) and **balanced macro averages** (preventing an 85% easy stratum from hiding collapse in a 15% critical stratum).

## Concrete Code: Auditing Effective Family Counts and Coverage Gaps

```python
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass


@dataclass(frozen=True)
class BenchmarkItem:
    task_id: str
    family_id: str
    stratum: str
    difficulty_level: int  # 1 (single-step), 2 (multi-step), 3 (recovery/long-horizon)
    weight_group: str      # "core" | "stress"


def audit_coverage_matrix(
    items: list[BenchmarkItem],
    expected_strata: set[str],
    min_families_per_stratum: int = 10,
) -> dict[str, object]:
    """Audit per-stratum task count, unique family count, difficulty ladder, and coverage gaps."""
    tasks_by_stratum: dict[str, list[BenchmarkItem]] = defaultdict(list)
    for item in items:
        tasks_by_stratum[item.stratum].append(item)

    report: dict[str, object] = {}
    warnings: list[str] = []

    for s in sorted(expected_strata | set(tasks_by_stratum)):
        group = tasks_by_stratum.get(s, [])
        unique_families = {x.family_id for x in group}
        levels = {lv: sum(1 for x in group if x.difficulty_level == lv) for lv in (1, 2, 3)}
        if not group:
            warnings.append(f"COVERAGE_GAP: stratum={s!r} has 0 tasks (must declare in non-goals/gaps)")
        elif len(unique_families) < min_families_per_stratum:
            warnings.append(
                f"LOW_EFFECTIVE_N: stratum={s!r} has {len(group)} tasks "
                f"but only {len(unique_families)} unique families (< {min_families_per_stratum})"
            )
        report[s] = {
            "n_tasks": len(group),
            "n_unique_families": len(unique_families),
            "difficulty_counts": levels,
        }

    return {"strata": report, "warnings": warnings}
```

## Engineering Tradeoffs & Common Pitfalls

| Pitfall | Root Cause | Remedy |
| --- | --- | --- |
| **Mistaking sampling frame for population** | Grabbing only convenient logs or public FAQs | Audit frame gaps against real traffic and sample deliberately |
| **Equating equal cell counts with representativeness** | Confusing balanced macro diagnostics with natural weights | Oversample rare cells for power, then report both weighted and macro scores |
| **Defining difficulty from one model's scores** | Circularity; bakes one model's quirks into the benchmark | Define difficulty from observable structural features (steps, tool depth, faults) |
| **Hiding low per-slice $n$** | `1/2 = 50%` looks identical to `500/1000 = 50%` | Always report `(n_tasks, n_families, pass_rate, CI)` per stratum |

## Self-Check

1. **Why doesn't paraphrasing 30 seed problems 10 times each via an LLM expand your benchmark's effective scenario coverage by 10x?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   All 300 instances trace back to only 30 underlying state-machine templates (`family_id`s). Paraphrases test phrasing robustness, but they are strongly correlated—treating them as 300 independent scenarios inflates perceived diversity and artificially shrinks statistical error bars. Effective coverage must be audited by unique `family_id` count.
   </details>

2. **Suppose a benchmark uses 50% routine queries and 50% adversarial refund-injection attacks (whereas live attacks are 0.5% of traffic). What breaks if you use the flat overall average to forecast live user experience?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Mixing oversampled adversarial `stress` cases into natural-traffic weights distorts expected live performance and rewards overly conservative agents that refuse half of legitimate requests. Keep `core` (production-weighted) and `stress` (security hard gates & resilience score) strictly separate in reporting.
   </details>

3. **Why is tagging tasks as "Easy" or "Hard" based on whether GPT/Claude got them right a flawed benchmark-design practice?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Post-hoc difficulty tagging creates circular model-specific bias: tasks labeled "Hard" may simply reflect one model family's quirks—or worse, ambiguous/mislabeled questions! Following modern designs like GAIA, assign difficulty tiers from **objective, pre-execution structural complexity** (number of hops, tool-chain depth, ambiguity, or fault recovery).
   </details>

## Summary & Next Step

With a stratified six-axis task space and an honest coverage-gap table in place, we turn to the defining integrity threat of 2026 benchmarking: **preventing split leakage, detecting pretraining and live-search contamination, and publishing honest four-state exposure registries**. Continue to [[benchmark-design/foundations-and-design/03-data-splits-leakage-and-contamination|Data Splits, Leakage, and Contamination]].

## Verified References

- [NIST AI 600-1: TEVV Data Representativeness, Coverage, and Cross-Contamination](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
- [Mialon et al. (2023): GAIA: A Benchmark for General AI Assistants](https://arxiv.org/abs/2311.12983) (verified 2026-12-04)
- [Liang et al. (2022): Holistic Evaluation of Language Models (HELM)](https://openreview.net/forum?id=iO4LZibEqW) (verified 2026-12-04)
- [Dehghani et al. (2021): The Benchmark Lottery](https://arxiv.org/abs/2107.07002) (verified 2026-12-04)
- [Gebru et al. (2021): Datasheets for Datasets](https://www.microsoft.com/en-us/research/publication/datasheets-for-datasets/) (verified 2026-12-04)
