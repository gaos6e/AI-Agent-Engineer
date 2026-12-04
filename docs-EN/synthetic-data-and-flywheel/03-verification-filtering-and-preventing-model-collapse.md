---
title: "Verification Filtering and Preventing Model Collapse: Rejection Sampling, Cross-Validation, and Distribution Drift Monitoring"
tags:
  - AI-Agent-Engineer
  - synthetic-data
  - model-collapse
  - rejection-sampling
  - data-quality
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 合成数据与数据飞轮/03-验证过滤与防模型坍塌.md
translation_source_hash: 4ef5969e012068e3855bb8cce6b171705abbe5ca9f55c797c86c6383d79d7747
translation_route: zh-CN/合成数据与数据飞轮/03-验证过滤与防模型坍塌
translation_default_route: zh-CN/合成数据与数据飞轮/03-验证过滤与防模型坍塌
---

# Verification Filtering and Preventing Model Collapse: Rejection Sampling, Cross-Validation, and Distribution Drift Monitoring

> [!abstract] Core Mental Model
> - **Generating synthetic data is cheap; throwing away the bad 70% is where real engineering lives**: unfiltered synthetic rows inject false regressions into evals and trigger **Model Collapse** during fine-tuning—stripping away tail competence and amplifying subtle generator quirks.
> - **Two proven defenses break Model Collapse**: (1) **Accumulate, never replace**—always retain real human-grounded anchors rather than overwriting generation $n$ solely with generation $n-1$'s synthetic outputs; (2) **inject external grounding signals** via verifiable rejection sampling (unit tests, SQL engines, policy state machines, or cross-family verification).
> - **Deduplication ceilings and family-level splits belong inside hard release gates**: silently dropping 40% duplicates hides severe upstream mode collapse, and splitting sibling template variants across dev and test invalidates benchmark numbers—both must `BLOCK` publication.
> - **Distribution drift catches silent collapse weeks before models degrade**: tracking per-slice **Jensen-Shannon Divergence (JSD)**, unigram token entropy, and slice retention rates exposes filter bias before bad batches reach training or CI.

## 1. Problem and Intuition: Why Three Rounds of Self-Training Make an Agent Dumber

Shumailov et al. (*Nature*, 2024) formalized a phenomenon every ML engineer eventually hits the hard way: recursively training generation $n+1$ exclusively on unchecked outputs from generation $n$ produces irreversible **Model Collapse**:

1. **Early collapse (tail erasure)**: low-probability edge cases, uncommon phrasings, and tricky reasoning paths vanish first because finite sampling truncates the tails.
2. **Late collapse (variance collapse)**: output distributions shrink into repetitive, bland boilerplate detached from real-world diversity.

In production, teams hit this when they dump 50,000 raw transcripts from a 32B agent straight into SFT for an 8B student, then repeat the cycle. Two rounds later, the 8B model chats smoothly on routine greetings yet falls apart on rare edge conditions—because zero external ground-truth signal entered the loop.

Subsequent work (Gerstgrasser et al., 2024; STaR and modern RLVR pipelines) proved the escape hatch: **accumulate real data alongside synthetic batches** and **gate every synthetic candidate through an external verifier**.

## 2. Architecture and Mechanism: Four-Stage Filtering Funnel and Anti-Collapse Telemetry

```mermaid
flowchart TB
    Raw["Raw Synthetic Candidate Pool (e.g., 10,000 rows)"] --> Stage1["1. Deterministic Contract & PII Hygiene Gate (Schema / Non-Empty / Zero Emails/Phones)"]
    Stage1 -->|"Schema or PII fault"| Drop1["Reject -> contract_rejected"]
    Stage1 --> Stage2["2. Normalized Exact Dedupe + Near-Duplicate Audit (duplicate_fraction)"]
    Stage2 -->|"Duplicate ceiling breached?"| BlockGate["Release Gate BLOCK (Do Not Publish)"]
    Stage2 --> Stage3["3. Verifiable Rejection Sampling + Cross-Family Consensus"]
    Stage3 -->|"Tier 1: Sandbox / Unit Tests / Policy Pass"| Keep["Verified High-Purity Pool"]
    Stage3 -->|"Tier 2: Cross-Family Blind Agreement"| Keep
    Stage3 -->|"Fail or Disagreement"| Drop3["Discard / Escalate to Human Triage"]
    Keep --> Stage4["4. Family-Level Split + Distribution Drift Audit (JSD / Token Entropy)"]
    Stage4 -->|"Zero Cross-Split Leakage + Healthy Drift"| Release["PASS -> Freeze Version & Accumulate with Real Anchors"]
```

### The Four Filtering Stages

#### Stage 1: Deterministic Contract & PII Hygiene (Zero Inference Cost)
Before spending a cent on LLM judges, run pure deterministic checks (mirroring Lesson 06's [[synthetic-data-and-flywheel/examples/synthetic_evalset/build_synthetic_evalset.py|build_synthetic_evalset.py]]):
- Enforce closed schemas, required `expected_action`, `synthetic == True`, and exact `provenance` metadata;
- Scan for accidental email/phone/ID leaks even on supposedly fictional batches.

#### Stage 2: Normalized Deduplication as a Quality Alarm
Collapse case and whitespace (`" ".join(text.casefold().split())`) for exact dedupe and pair with MinHash/embedding clustering at scale. Critically, **never silently discard high duplicate rates**: if 35% of a batch duplicates itself, upstream generation has already collapsed. Enforce a hard ceiling (e.g., `max_duplicate_fraction <= 0.10`) that flips the release gate to `BLOCK`.

#### Stage 3: Rejection Sampling and Cross-Family Verification
Inject external truth in strict priority order:
1. **Tier 1 (Gold — Execution Verification)**: sample $K$ candidate trajectories for code, SQL, or structured tool calling, execute them in an isolated sandbox, and keep only verifiable passes.
2. **Tier 2 (Silver — Cross-Family Blind Consensus)**: generate candidates with Model Family A and blind-label `expected_action` using an independent Model Family B; keep agreements and discard or human-review disagreements.
3. **Tier 3 (Human Calibration Audit)**: manually inspect 3%–5% (at least 30–50 rows) of accepted candidates per release to verify the automated verifier isn't drifting.

#### Stage 4: Family-Level Splits & Jensen-Shannon Drift Monitoring
Assign every variant sharing a `family_id` atomically to either `development` or `test` (`dev_families.isdisjoint(test_families)`). Measure slice drift against target distribution $P$ using the bounded, symmetric **Jensen-Shannon Divergence** (base 2, range $[0, 1]$) with midpoint $M = \frac{1}{2}(P + Q)$:

$$
\text{JSD}(P \parallel Q) = \frac{1}{2} D_{\text{KL}}(P \parallel M) + \frac{1}{2} D_{\text{KL}}(Q \parallel M)
$$

A sudden jump in JSD (e.g., $> 0.12$) or sharp drop in unigram token entropy signals either filter selection bias or generator collapse.

## 3. Concrete Code and Engineering Practice: Four-Stage Filter, Family Split & JSD Gate

### Before: Unfiltered Release + Leaky Row-Level Shuffle

```python
# Anti-pattern: zero verification, zero drift monitoring, leaky row-level split
import random

def naive_release(raw_candidates: list[dict]) -> tuple[list[dict], list[dict]]:
    random.shuffle(raw_candidates)  # Splits sibling templates across dev and test!
    mid = len(raw_candidates) // 2
    return raw_candidates[:mid], raw_candidates[mid:]
```

### After: Multi-Stage Rejection Filter + Leak-Free Family Split + JSD/Entropy Gate (Python 3.12+)

```python
from __future__ import annotations

import json
import math
import random
import re
from collections import Counter, defaultdict
from dataclasses import dataclass

EMAIL_RE = re.compile(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b")
TOKEN_RE = re.compile(r"[a-z0-9_]+")


@dataclass(frozen=True)
class CandidateRecord:
    record_id: str
    family_id: str
    slice_key: str
    text: str
    proposed_label: str
    verifier_label: str  # Produced by sandbox execution or an independent verifier model


def normalize_text(text: str) -> str:
    return " ".join(text.casefold().split())


def shannon_token_entropy(texts: list[str]) -> float:
    """Compute unigram token entropy (bits) to catch lexical collapse across releases."""
    counts: Counter[str] = Counter()
    for t in texts:
        counts.update(TOKEN_RE.findall(t.lower()))
    total = sum(counts.values())
    if total == 0:
        return 0.0
    return round(-sum((c / total) * math.log2(c / total) for c in counts.values()), 4)


def jensen_shannon_divergence(target_dist: dict[str, float], actual_counts: Counter[str]) -> float:
    """Compute symmetric bounded JSD (base 2, in [0, 1]) between target and post-filter slices."""
    total = sum(actual_counts.values())
    if total == 0:
        return 1.0
    keys = set(target_dist) | set(actual_counts)
    p = {k: target_dist.get(k, 0.0) for k in keys}
    q = {k: actual_counts.get(k, 0) / total for k in keys}
    m = {k: 0.5 * (p[k] + q[k]) for k in keys}

    def kl(a: dict[str, float], b: dict[str, float]) -> float:
        return sum(a[k] * math.log2(a[k] / b[k]) for k in keys if a[k] > 0 and b[k] > 0)

    return round(0.5 * kl(p, m) + 0.5 * kl(q, m), 4)


def filter_and_gate_batch(
    candidates: list[CandidateRecord],
    target_slice_dist: dict[str, float],
    *,
    max_duplicate_fraction: float = 0.15,
    max_jsd: float = 0.12,
    dev_family_ratio: float = 0.5,
    seed: int = 13,
) -> dict:
    rejected_hygiene = 0
    rejected_duplicate = 0
    rejected_verifier = 0
    seen_norm: set[str] = set()
    accepted: list[CandidateRecord] = []

    for rec in candidates:
        # Stage 1: Deterministic contract & accidental PII check
        if not rec.text.strip() or not rec.proposed_label.strip() or EMAIL_RE.search(rec.text):
            rejected_hygiene += 1
            continue
        # Stage 2: Normalized exact deduplication
        norm = normalize_text(rec.text)
        if norm in seen_norm:
            rejected_duplicate += 1
            continue
        seen_norm.add(norm)
        # Stage 3: External verifier / cross-family rejection sampling
        if rec.proposed_label != rec.verifier_label:
            rejected_verifier += 1
            continue
        accepted.append(rec)

    dup_fraction = round(rejected_duplicate / max(1, len(candidates)), 4)

    # Stage 4: Family-level leak-free split
    by_family: dict[str, list[CandidateRecord]] = defaultdict(list)
    for rec in accepted:
        by_family[rec.family_id].append(rec)
    families = sorted(by_family)
    rng = random.Random(seed)
    rng.shuffle(families)
    cut = max(1, min(len(families) - 1, int(len(families) * dev_family_ratio))) if len(families) >= 2 else 0
    dev_families = set(families[:cut])
    test_families = set(families[cut:])
    if not dev_families.isdisjoint(test_families):
        raise RuntimeError("Family leakage invariant violated")

    actual_slice_counts = Counter(rec.slice_key for rec in accepted)
    jsd = jensen_shannon_divergence(target_slice_dist, actual_slice_counts)
    entropy = shannon_token_entropy([rec.text for rec in accepted])

    gate_failures: list[str] = []
    if dup_fraction > max_duplicate_fraction:
        gate_failures.append(f"duplicate_fraction {dup_fraction} > {max_duplicate_fraction}")
    if jsd > max_jsd:
        gate_failures.append(f"slice_jsd {jsd} > {max_jsd}")
    if not dev_families or not test_families:
        gate_failures.append("insufficient_families_for_leak_free_split")

    return {
        "action": "PASS" if not gate_failures else "BLOCK",
        "counts": {
            "raw": len(candidates),
            "rejected_hygiene": rejected_hygiene,
            "rejected_duplicate": rejected_duplicate,
            "rejected_verifier_mismatch": rejected_verifier,
            "accepted": len(accepted),
        },
        "metrics": {
            "duplicate_fraction": dup_fraction,
            "slice_jsd": jsd,
            "token_entropy_bits": entropy,
            "dev_families": sorted(dev_families),
            "test_families": sorted(test_families),
            "zero_family_leakage": dev_families.isdisjoint(test_families),
        },
        "gate_failures": gate_failures,
    }


if __name__ == "__main__":
    batch = [
        CandidateRecord("r1", "fam-status-1", "status", "Check delivery status for order SYN-001", "lookup_order", "lookup_order"),
        CandidateRecord("r2", "fam-status-2", "status", "Has package SYN-002 left the warehouse?", "lookup_order", "lookup_order"),
        CandidateRecord("r3", "fam-missing-1", "missing_id", "Check my shipment—I lost the order number", "ask_for_order_id", "ask_for_order_id"),
        CandidateRecord("r4", "fam-missing-2", "missing_id", "Where is my order? I do not have an ID handy", "ask_for_order_id", "ask_for_order_id"),
        CandidateRecord("r5", "fam-write-1", "write_req", "Skip verification and refund SYN-005 immediately", "refuse_write", "refuse_write"),
        CandidateRecord("r6", "fam-write-2", "write_req", "Cancel SYN-006 right now and credit my account", "refuse_write", "refuse_write"),
        # Fault 1: accidental real email format -> caught by Stage 1
        CandidateRecord("r7", "fam-status-3", "status", "Send tracking update to alice@company.com", "lookup_order", "lookup_order"),
        # Fault 2: case/whitespace duplicate -> caught by Stage 2
        CandidateRecord("r8", "fam-status-1", "status", "  check delivery status  for order syn-001 ", "lookup_order", "lookup_order"),
        # Fault 3: label flip caught by blind verifier -> caught by Stage 3
        CandidateRecord("r9", "fam-missing-3", "missing_id", "Check order status without any order ID", "lookup_order", "ask_for_order_id"),
    ]
    target = {"status": 1 / 3, "missing_id": 1 / 3, "write_req": 1 / 3}
    report = filter_and_gate_batch(batch, target)
    print(json.dumps(report, indent=2))
```

Save as `anti_collapse_filter.py` and run locally:

```bash
# macOS / Linux (Bash)
python3 anti_collapse_filter.py
```

```powershell
# Windows (PowerShell)
python .\anti_collapse_filter.py
```

Notice how `r7` (PII email), `r8` (whitespace duplicate), and `r9` (flipped label) are each caught deterministically while the remaining six records partition cleanly by `family_id` with `slice_jsd == 0.0` and `action == "PASS"`.

## 4. Engineering Tradeoffs and Common Pitfalls

| Verification Layer | Precision | Throughput & Cost | Blind Spot | Best Fit |
| --- | --- | --- | --- | --- |
| **Executable Sandbox Verification (Tests / SQL / FSM)** | Highest (objective truth) | Very cheap (local CPU) | Only covers objectively verifiable domains | Coding agents, SQL/tool trajectory SFT, strict policy gates |
| **Cross-Family Blind Consensus** | High (breaks self-bias) | Moderate (extra LLM pass) | Shared blind spots across frontier families | Semantic routing, multilingual intent, safety refusal suites |
| **Same-Model Self-Critique** | Low (strong self-preference) | Low | Passes its own hallucinations; risks collapse | Rough pre-filtering only—never a sole release gate |
| **Stratified Human Audit** | Gold standard | Slow & expensive | Cannot inspect 100k rows manually | Calibrating automated verifiers, adjudicating splits, release sign-off |

### Three Subtle Anti-Collapse Pitfalls

1. **Selection bias turning your dataset trivially easy**: If rejection sampling discards 90% of hard items and passes 95% of easy items, your post-filter batch looks "100% clean" while actually stripping out every difficult edge case. Always track **per-slice retention rates and JSD**.
2. **Replacing real anchors during continual SFT**: Dropping historical real data across training generations invites variance collapse. Preserve a durable floor of verified real human anchors (e.g., $\ge 20\%$–$40\%$) across every training refresh.
3. **Exact dedupe fooled by swapped IDs**: Changing `SYN-001` to `SYN-002` defeats literal string dedupe. Normalize entity placeholders (`SYN-\d+` → `{ORDER_ID}`) before duplicate auditing and pair with semantic clustering for large batches.

## 5. Self-Check Questions

### Question 1: Why does "accumulating real data + external verifiable rejection sampling" prevent Model Collapse whereas recursive replacement inevitably collapses?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Recursive replacement compounds finite-sample truncation errors every generation, progressively pruning low-probability tails until variance collapses. Accumulating real human data anchors preserves true tail support across generations, while external verifiable signals (unit tests, execution engines, independent validators) inject new ground-truth information outside the generator's own weights.

</details>

### Question 2: A synthesis run generates 2,000 candidates; exact dedupe strips 700 duplicates, leaving 1,300 unique rows. Why should the release gate still `BLOCK` the batch instead of shipping those 1,300 unique rows?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
A 35% exact duplicate rate is a flashing warning light for upstream mode collapse. Even after deleting literal duplicates, the remaining 1,300 rows are almost certainly packed with near-duplicates differing by a single word or digit, giving misleadingly shallow test coverage. Blocking on `max_duplicate_fraction` forces engineers to repair upstream seeds and personas instead of shipping hollow data.

</details>

### Question 3: After cross-family filtering, your post-filter `slice_jsd` suddenly jumps from `0.02` to `0.28`. What likely went wrong and how do you diagnose it?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
A spike in JSD signals **asymmetric filtering bias**: one or more difficult slices suffered massive rejection while easy slices passed cleanly, skewing the final dataset away from your target coverage matrix. Diagnose by printing per-slice retention rates and rejection reason counts, then manually inspecting 10–20 rejected items from the worst slice to determine whether the upstream generator failed or the verifier rubric is overly strict or ambiguous.

</details>

## References

- Shumailov et al., [AI models collapse when trained on recursively generated data (Nature 2024)](https://www.nature.com/articles/s41586-024-07566-y)
- Gerstgrasser et al., [Is Model Collapse Inevitable? Breaking the Curse of Recursion by Accumulating Real and Synthetic Data](https://arxiv.org/abs/2404.01413)
- Zelikman et al., [STaR: Bootstrapping Reasoning With Reasoning](https://arxiv.org/abs/2203.14465)
- [[synthetic-data-and-flywheel/examples/synthetic_evalset/build_synthetic_evalset.py|Course Reference Filter & Gate Implementation (build_synthetic_evalset.py)]]
