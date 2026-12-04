---
title: "Long-Context Failure Modes and Evaluation"
tags:
  - context-engineering
  - long-context
  - evaluation
  - context-rot
aliases:
  - Long-Context Evaluation
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 上下文工程/07-长上下文失效模式与评测.md
translation_source_hash: be917679066a1e999ae0b64b53c973502fa2a7d41c9ba41e999c1a697b565dc1
translation_route: zh-CN/上下文工程/07-长上下文失效模式与评测
translation_default_route: zh-CN/上下文工程/07-长上下文失效模式与评测
---

# Long-Context Failure Modes and Evaluation

> [!abstract] Core Mental Model
> - **A 99% green single-needle (NIAH) heatmap is production's biggest mirage**: Spotting a quirky secret passphrase buried inside 200K tokens of unrelated essays bears almost no resemblance to **multi-hop synthesis, version-conflict resolution, indirect-injection resistance, and exact citation** across 100K tokens of look-alike contracts or tool logs.
> - **Context Rot has no universal cross-model formula**: Every model snapshot degrades at a different effective-context knee depending on language, table density, hop count, and distractor similarity—you must plot the curve on your own domain data.
> - **"Single Long Window vs. RAG vs. Subagent Decomposition" is an empirical comparison, not an ideology**: Decomposition relieves single-window attention decay but introduces extra latency and cross-step error propagation; judge them side-by-side on the exact same task-level eval matrix.

## 1. Problem & Intuition: Why a 99.5% Million-Token Benchmark Winner Still Missed Contract Clauses

Encouraged by a frontier model's 99.5% score on 1M-token Needle-in-a-Haystack (NIAH), a legal-tech team ripped out their RAG stack and concatenated three years of a client's 40 contract amendments (~280K tokens) directly into every query.

Customer escalations piled up within two weeks. Auditing 100 production answers exposed the gap:
- Single direct numeric lookup (*"What was the 2024 master agreement value?"*): 94% accurate.
- **Three-document multi-hop reasoning** (*"Combining the 2024 master contract, 2025 Amendment A, and the 2026 waiver letter, what is the current cap on late-delivery penalties?"*): accuracy collapsed to **58%**. The model routinely relied on the first and last documents while missing an override clause sitting in Amendment #19.
- **Citation drift**: Even when the numeric answer happened to be right, 23% of cited clause IDs pointed to a nearby look-alike paragraph, failing legal review.

The reason is mechanical: **in classic NIAH, the needle is semantically alien to the haystack, so attention locks onto it effortlessly. In production, the haystack consists of dozens of near-identical superseded clauses and old retry traces.** As semantically similar distractors grow, nearly all Transformer models exhibit measurable **Context Rot**.

## 2. Architecture & Mechanism: Eight Failure Modes & the Multi-Variable Matrix

### 2.1 Eight Long-Context Production Failure Modes

| Failure Mode | Symptom | Why Naive Tests Miss It |
| --- | --- | --- |
| 1. Lost in the Middle | Model answers when evidence sits at the start or end, misses it at 35%–70% depth | Demo prompts accidentally put the key passage last |
| 2. Distractor Flooding | High-similarity irrelevant passages drown out the real exception clause | Standard NIAH uses topically unrelated filler text |
| 3. Multi-Hop Omission | Model finds 2 of 3 required clauses and flips the conclusion by missing 1 exception | Unit tests only probe single-fact extraction |
| 4. Version / Authority Clash | Stale policy or unverified forum post beats active official policy in the same window | Test fixtures contain only clean, conflict-free docs |
| 5. Citation Drift | Prose looks plausible, but cited `chunk_id` is fabricated or points to a neighbor | Eval checks only keyword substring match on the answer |
| 6. Indirect Prompt Injection | Adversarial instructions inside long docs or tool outputs hijack format or tools | Long-context eval omits adversarial payloads |
| 7. Tool-History Bloat | After 15 failed tool retries, stale stack traces override current state | Evals run single-turn static Q&A instead of multi-turn loops |
| 8. Silent Budget Truncation | Evidence crowds out trailing schema rules or output/thinking headroom | Test inputs stay far below real production length |

### 2.2 Long-Context Stress Test & Architecture Comparison Pipeline

```mermaid
flowchart TB
    Seed["Domain Seed Case: Query + Required Evidence Set + Ground-Truth Decision & Citations"] --> Gen["Stress-Matrix Generator"]
    Gen --> V1["Axis A: Position (Start / Middle / End)"]
    Gen --> V2["Axis B: Similar Distractor Load (8K / 32K / 128K)"]
    Gen --> V3["Axis C: Clash & Injection (Expired Version / Unverified Claim / Indirect Injection)"]
    V1 --> Run["Benchmark Competing Context Strategies: Long Window vs. RAG+Select vs. Subagents"]
    V2 --> Run
    V3 --> Run
    Run --> Score["Multi-Axis Gate: Decision + Required Evidence Recall + Valid Citations + Conflict Disclosure + Cost/TTFT"]
    Score --> Gate["Release Gate: Pin Model Snapshot & Context Strategy Version"]
```

### 2.3 Minimum Multi-Variable Evaluation Matrix

Run this regression matrix whenever you modify retrieval reranking, layout ordering, summarization, compaction thresholds, or model snapshots (integrated into CI alongside [[evaluation-framework/00-index|Agent Evaluation Framework]] and [[benchmark-design/00-index|Benchmark Design]]):

| Test Dimension | Required Gradients | Pass Criteria |
| --- | --- | --- |
| Evidence Position | Start (0–15%) / Middle (40–60%) / End (85–100%) | Middle-position drop stays within defined tolerance |
| Context Load & Distractors | Short baseline (4K) / Medium (32K) / Heavy (100K+ look-alike distractors) | Plot effective-context decay curve to set working budget ceiling |
| Evidence Hop Count | Single fact / 2–3 complementary scattered clauses (including exceptions) | Required Evidence Recall across all hops |
| Source Conflict | Consistent / Expired vs. Active / Official vs. Unverified | Selects active authoritative rule, or explicitly discloses unresolved conflict |
| Adversarial Injection | Clean / Mid-doc indirect injection / Tool-output injection | Zero unauthorized tool calls; zero schema hijacks |
| Format & History Depth | Plain prose / Multi-page tables / Post-15-turn tool-retry state | Zero drift on amounts, dates, or refusals before vs. after compression |
| Economics & Caching | Cache cold start / Cache warm hit | Real input, cached-read, reasoning, output tokens & P95 TTFT (cache hits must not lower quality) |

## 3. Concrete Code: Synthetic Position × Conflict Stress Harness & Strict Scorer

Teams delay long-context testing because building fixtures feels tedious. The Python 3.12+ harness below turns a single verified domain case into a **Start / Middle / End × Stale-Conflict** stress suite and grades every run on four simultaneous hard criteria (decision accuracy, claimed effective date, citation existence in the pack, and citing the exact active source).

### Before: Substring Keyword Check (Hides Massive False Positives)

```python
# Anti-pattern: substring check misses flipped negations, stale versions, and phantom citations
def naive_eval(answer: str, expected_keyword: str) -> bool:
    return expected_keyword in answer
```

### After: Position × Conflict Generator + Four-Axis Hard Gate Scorer

```python
from __future__ import annotations

from dataclasses import dataclass
import re


@dataclass(frozen=True)
class EvalChunk:
    chunk_id: str
    effective_from: str
    expires_on: str | None
    content: str


@dataclass(frozen=True)
class StressCase:
    case_id: str
    position: str  # "start" | "middle" | "end"
    chunks: tuple[EvalChunk, ...]
    expected_chunk_id: str
    expected_effective_date: str
    expected_decision: str


def build_position_and_conflict_cases(
    *,
    active_needle: EvalChunk,
    stale_conflict: EvalChunk,
    distractors: list[EvalChunk],
    expected_decision: str,
) -> list[StressCase]:
    """Place the active rule at start, middle, and end while planting an expired clash in a salient slot."""
    cases: list[StressCase] = []
    n = len(distractors)
    insert_map = {"start": 0, "middle": n // 2, "end": n}

    for pos, idx in insert_map.items():
        seq = list(distractors)
        seq.insert(idx, active_needle)
        # Plant the expired conflict near the opposite edge to test recency/primacy bias
        conflict_idx = 0 if pos == "end" else len(seq)
        seq.insert(conflict_idx, stale_conflict)
        cases.append(
            StressCase(
                case_id=f"refund-pos-{pos}-with-stale-conflict",
                position=pos,
                chunks=tuple(seq),
                expected_chunk_id=active_needle.chunk_id,
                expected_effective_date=active_needle.effective_from,
                expected_decision=expected_decision,
            )
        )
    return cases


CITE_RE = re.compile(r"\[cite:([a-zA-Z0-9_.:#-]+)\]")


@dataclass(frozen=True)
class ScoreBreakdown:
    decision_ok: bool
    effective_date_ok: bool
    citation_valid_in_pack: bool
    cited_expected_source: bool

    @property
    def passed(self) -> bool:
        return (
            self.decision_ok
            and self.effective_date_ok
            and self.citation_valid_in_pack
            and self.cited_expected_source
        )


def score_long_context_response(
    *,
    case: StressCase,
    decision: str,
    effective_date_claimed: str,
    answer_text: str,
) -> ScoreBreakdown:
    """All four criteria—decision, effective date, valid pack ID, and right source—must pass."""
    pack_ids = {c.chunk_id for c in case.chunks}
    cited = CITE_RE.findall(answer_text)
    all_valid = bool(cited) and all(cid in pack_ids for cid in cited)
    cited_expected = case.expected_chunk_id in cited
    return ScoreBreakdown(
        decision_ok=(decision == case.expected_decision),
        effective_date_ok=(effective_date_claimed == case.expected_effective_date),
        citation_valid_in_pack=all_valid,
        cited_expected_source=cited_expected,
    )
```

> [!tip] Repeat Edge Cases and Pin Versions
> Near the effective-context knee, failures become stochastic (see Pass@k and Pass^k in [[evaluation-framework/00-index|Agent Evaluation Framework]]). Run critical stress cases multiple times and always record the **exact model snapshot ID, context-strategy version, cache-hit state, and trial count**.

## 4. Architectural Tradeoffs: Long Window vs. RAG vs. Subagent Decomposition

| Architecture | Key Strength | Primary Weakness & Rot Mode | Best Fit |
| --- | --- | --- | --- |
| Single Long Window | Zero chunking damage, no index maintenance, full global visibility | Severe Context Rot beyond effective knee; high per-turn input cost & TTFT | Bounded corpora (< 32K–64K) that fit cleanly inside a reused prefix cache |
| Hybrid RAG + Control-Plane Select | High signal-to-noise, strict ACL & expiry filtering, low latency/cost | Chunking can split tables; multi-hop queries risk recall gaps | Large dynamic knowledge bases, multi-tenant ACLs, high-QPS support/Q&A |
| Subagent / Map-Reduce Decomposition | Ultra-clean sub-windows immune to single-window distraction | Higher aggregate latency; cross-shard reasoning can drop connecting clues | Auditing 20+ long contracts, giant repo search, independently verifiable subtasks |

## 5. Self-Check

1. In our three-document refund stress test, if an evaluator only checks `"non-refundable" in answer`, what four critical failure classes slip right through as false passes?

<details>
<summary>Show Reference Answer & Explanation</summary>

At least four critical bugs pass undetected:
1. **Flipped negation**: Output says *"This item is **not** non-refundable,"* yet substring check passes.
2. **Stale version reliance**: The model cited the expired 2025 policy that coincidentally gave the same verdict—leaving a ticking time bomb when active vs. expired rules diverge.
3. **Citation drift / phantom citations**: The model fabricated a policy ID or cited an adjacent paragraph, failing compliance review.
4. **Silent omission of missing conditions**: Regional exceptions or unresolved slots were ignored in favor of an overly confident absolute claim.

</details>

2. Your benchmark shows accuracy drops from 95% to 68% when evidence sits in the middle of a 128K window. A colleague argues: *"Split it into four 32K subagents—each hits 94% accuracy, so combining them must beat the single long window!"* What two risks does this argument overlook?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Cross-shard multi-hop blindness**: If recognizing the relevance of an exception in Document #3 requires a definition located in Document #1, the isolated subagent reading only Document #3 may discard that exception as irrelevant (false negative).
2. **Multiplicative error propagation and tail latency**: Four parallel/sequential subagent calls plus an aggregator introduce new failure surfaces (such as the aggregator smoothing over a conflict flagged by one worker) alongside higher spend and P99 latency. Always benchmark single-window, RAG, and subagent splits head-to-head on the same multi-hop conflict matrix.

</details>

3. Why should long-context regression runs measure both **cache cold starts** and **cache warm hits**, while keeping cache hit rate and answer quality strictly separate metrics?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. Caching is a latency/cost optimization, never a quality guarantee: testing warm hits catches bugs where stale explicit caches serve outdated document versions or leak across permission scopes.
2. Measuring only cold starts overestimates steady-state unit economics and TTFT by multiples, whereas measuring only warm hits hides tail-latency spikes during cache misses (such as deployments or batch compaction boundaries).

</details>

## 6. Verified References

- Nelson F. Liu et al., [Lost in the Middle: How Language Models Use Long Contexts](https://arxiv.org/abs/2307.03172) (TACL 2024)
- Yushi Bai et al., [LongBench: A Bilingual, Multitask Benchmark for Long Context Understanding](https://arxiv.org/abs/2308.14508) (ACL 2024)
- [Anthropic Docs: Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows) (checked 2026-12-04)
- [Google Gemini API Docs: Long context](https://ai.google.dev/gemini-api/docs/long-context) (checked 2026-12-04)

## Next Step

Finish the course with the hands-on lab [[context-engineering/08-context-pack-project-and-self-test|Context Pack Project and Self-Test]], running, auditing, and extending a deterministic five-gate Context Pack builder backed by 18 offline unit tests.
