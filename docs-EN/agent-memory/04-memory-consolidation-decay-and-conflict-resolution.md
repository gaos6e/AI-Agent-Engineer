---
title: "Memory Consolidation, Decay, and Conflict Resolution: Compaction, Reflection, and Dreaming"
tags:
  - ai-agent-engineer
  - agent-memory
  - memory-consolidation
  - decay
  - reflection
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Agent记忆系统/04-记忆整合、衰减与冲突消解.md
translation_source_hash: f49536be6510a82fc16c86af6e53efa7909546687221deffadad3538fbe757c2
translation_route: zh-CN/Agent记忆系统/04-记忆整合、衰减与冲突消解
translation_default_route: zh-CN/Agent记忆系统/04-记忆整合、衰减与冲突消解
---

# Memory Consolidation, Decay, and Conflict Resolution: Compaction, Reflection, and Dreaming

> [!abstract] Core Mental Model
> - **An append-only memory store inevitably collapses under memory entropy**: Without consolidation and decay, stale preferences, duplicate episodes, and noisy fragments crowd Top-K recall until remembering more makes the agent perform worse.
> - **Compaction, Reflection, and Dreaming operate on three distinct timescales**: Compaction keeps live working memory inside context limits; Reflection distills episodic clusters into higher-order semantic insights; Dreaming runs offline during idle windows to deduplicate, resolve subtle contradictions, archive cold items, and precompute briefs.
> - **Decay must model salience and spaced reinforcement—never a flat TTL**: Critical constraints (allergies, compliance rules) should never decay with age, while transient state ("in Tokyo this week") should expire cleanly into cold storage instead of haunting prompts for months.

## 1. The Problem & Intuition: "Why Was Our Memory Crisp in Week 1 and Confused in Week 8?"

Even with disciplined write gates from [[agent-memory/02-memory-write-and-extraction-pipeline|Lesson 02]], a long-lived agent suffers from **memory entropy** within two months:

1. **Episodic clutter**: Over 60 days, the agent debugged 14 timeout incidents and stored 14 separate episodes. Next time a timeout hits, vector recall fills the prompt with 4 verbose incident logs instead of one distilled semantic takeaway: "Every service runs behind an Envoy sidecar with a 15-second idle timeout; cross-region calls require explicit keepalives."
2. **Latent soft conflicts**: Hard slot conflicts (`PG 15` vs. `PG 17`) are easy to catch on write, but many conflicts are implicit. Week 1 recorded "prefers zero-dependency minimal stacks"; Week 5 recorded "standardizing all analytics pipelines on Kafka and ClickHouse." Individually coherent, jointly contradictory.
3. **Zombie transient state**: Three weeks ago the user said, "I'm in Tokyo all week—send my daily digest in JST." Nobody attached an `expires_at` timestamp, so a month later back in San Francisco the agent still schedules alerts on Tokyo time.

Human brains avoid drowning in 30 years of episodic logs through two mechanisms: **offline consolidation (sleep / dreaming)**—distilling raw hippocampal episodes into compact neocortical semantics—and **selective decay with spaced reinforcement**—strengthening frequently recalled facts while letting unused transient details fade out of active recall.

## 2. The Consolidation & Lifecycle Loop

```mermaid
flowchart TB
    Live["Online Hot Path (ms to seconds)"] --> Compact["1. Online Compaction\n(Working Memory Compression & Checkpoints)"]
    Compact --> RawEp["Episodic Ledger"]
    RawEp --> Reflect["2. Reflection Pipeline\n(Episode Clustering -> Candidate Semantics / Draft Skills)"]
    Reflect --> Arbiter["3. Conflict Arbiter & Activation Scorer\n(Slot Supersession / Soft-Conflict Flagging / Decay)"]
    Arbiter --> ActiveSem["Active Semantic Memory (Hot Tier)"]
    Arbiter --> ColdArc["Cold Archive Tier"]
    Dream["4. Offline Dreaming Batch\n(Off-Peak: Semantic Dedup / Zombie Sweep / Contradiction Audit)"] -.-> RawEp
    Dream -.-> ActiveSem
    Dream -.-> ColdArc
```

### Mechanism 1: Online Compaction (Defending Working Memory)

When an active session nears its context budget (for example, >70% occupancy or heavy tool output accumulation), the runtime triggers **Compaction** (introduced in [[context-engineering/00-index|Context Engineering]]). From a memory-systems standpoint, naive "summarize everything above into 300 words" is dangerous—**free-form summaries silently drop exact file paths, error codes, port numbers, and negations**.

Production compaction uses **Structured Checkpoint Compaction**:
- **Pinned invariants (non-compressible)**: Active objective, verified hard constraints ("never modify prod tables"), open checklist items, and modified file paths remain structured JSON—never paraphrased.
- **Collapsible history**: Completed exploratory tool calls and stack traces compress into compact stubs carrying `episode_id` pointers; if the agent later needs raw details, it calls `read_episode(episode_id)` on demand.

### Mechanism 2: Reflection (Episodic-to-Semantic Promotion)

Popularized by Stanford's *Generative Agents* and hardened into async worker pipelines in production systems, Reflection runs when an entity or topic accumulates enough fresh episodic mass (e.g., `importance_sum >= 5.0` or 8 related episodes). A background job synthesizes durable patterns from the cluster.

**Non-negotiable lineage invariant**: Every reflected memory must record `derived_from_episode_ids: list[str]`.
- If a source episode is later retracted as a misdiagnosis—or erased under a compliance request—the engine traces the lineage graph and immediately invalidates or recomputes derived reflections (see [[agent-memory/06-memory-security-and-governance|Lesson 06]]).
- If a reflection proposes a **Procedural** rule change, it lands in `status = "pending_review"` and cannot activate until it passes offline evaluation gates ([[evaluation-framework/00-index|Evaluation Framework]]).

### Mechanism 3: Decay, Spaced Reinforcement, and Activation Scoring

Deleting everything older than 30 days is a classic rookie bug: a user's peanut allergy or a 7-year legal retention mandate mentioned once last year must never expire. Instead, assign each memory a **volatility class** with a matching half-life and combine relevance, recency, spaced reinforcement, salience, and trust:

- **Pinned invariants** (allergies, compliance mandates, security guardrails): half-life = $\infty$ (never decays naturally; only explicit override or deletion).
- **Stable preferences & world facts** (tech stack, org ownership): half-life = 180–365 days, reinforced logarithmically on every confirmed recall.
- **Ephemeral state** (travel timezone, sprint goal): explicit `expires_at` TTL or short half-life (7–14 days), demoting smoothly into cold storage upon expiry.

Interpretable activation and ranking equations:

$$\text{Recency}(t) = \exp\left(-\frac{\ln 2 \cdot \Delta t}{H_{\text{eff}}}\right), \quad H_{\text{eff}} = H_0 \cdot \left(1 + \beta \cdot \ln(1 + n_{\text{access}})\right)$$

$$\text{Score}(q, m) = w_{\text{rel}} \cdot \text{Sim}(q, m) + w_{\text{act}} \cdot \text{Recency}(t) \cdot \text{Salience}(m) + w_{\text{trust}} \cdot \text{TrustWeight}(m)$$

Because effective half-life $H_{\text{eff}}$ grows logarithmically with access count $n_{\text{access}}$, repeatedly useful memories self-stabilize while unused transient trivia gracefully drops below the hot-tier cutoff and moves to cold archive—**demote and archive first; reserve hard deletion for explicit erasure**.

### Mechanism 4: Dreaming (Offline Sleep-Time Consolidation)

**Dreaming**—exemplified by Letta's sleep-time compute architecture and nightly consolidation jobs—moves expensive global reasoning **off the latency-sensitive chat path into off-peak batch compute**.

A production nightly Dreaming pass executes four deterministic phases:
1. **Semantic deduplication**: Cluster active memories in the same scope with cosine similarity $> 0.92$ and merge them into one canonical statement preserving all `derived_from` pointers.
2. **Cross-memory contradiction audit**: Pass all active semantic facts for an entity to a reasoning model to catch soft contradictions. Clear supersessions update bi-temporal bounds; genuinely ambiguous conflicts get stamped `conflict_flag = true` so the agent politely asks the user to clarify next time instead of guessing.
3. **Zombie TTL sweep & cold tiering**: Evict expired or low-activation records from hot vector indexes into cold relational archives, keeping ANN recall tight and fast.
4. **Pre-computed working briefs**: Materialize a crisp 300–500 token user/project core brief that plugs stably into the prompt prefix for near-100% KV-cache hits on turn one.

## 3. Code Practice: Tunable Activation Decay, Conflict Arbitration, and Dreaming Sweep

Below is a runnable Python 3.12+ engine implementing spaced-reinforcement decay, trust-ordered conflict arbitration, and hot-to-cold dreaming sweeps:

```python
from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from enum import StrEnum
import math


class VolatilityClass(StrEnum):
    PINNED = "pinned"          # Never decays naturally (safety rules, allergies)
    STABLE = "stable"          # Long-term preferences / org facts (180-day half-life)
    EPHEMERAL = "ephemeral"    # Transient state (7-day half-life + explicit TTL)


HALF_LIFE_DAYS: dict[VolatilityClass, float | None] = {
    VolatilityClass.PINNED: None,
    VolatilityClass.STABLE: 180.0,
    VolatilityClass.EPHEMERAL: 7.0,
}


class ConflictOutcome(StrEnum):
    KEEP_EXISTING = "keep_existing"
    SUPERSEDE_WITH_NEW = "supersede_with_new"
    FLAG_FOR_USER_CLARIFICATION = "flag_for_user_clarification"


@dataclass(frozen=True)
class MemoryRecord:
    memory_id: str
    subject: str
    predicate: str
    obj_value: str
    volatility: VolatilityClass
    trust_rank: int                    # 3=verified_system, 2=user_explicit, 1=inferred
    salience: float                    # 0.1 to 1.0 intrinsic importance
    access_count: int
    event_time: datetime
    last_accessed_at: datetime
    expires_at: datetime | None = None
    archived: bool = False


def compute_activation(
    rec: MemoryRecord,
    now: datetime,
    *,
    reinforcement_beta: float = 0.35,
) -> float:
    """Compute memory activation (0.0 to 1.0) with spaced reinforcement and TTL."""
    if rec.expires_at is not None and now >= rec.expires_at:
        return 0.0

    base_half_life = HALF_LIFE_DAYS[rec.volatility]
    if base_half_life is None:
        return rec.salience  # Pinned memories never decay with age

    elapsed_days = max(0.0, (now - rec.last_accessed_at).total_seconds() / 86400.0)
    effective_half_life = base_half_life * (
        1.0 + reinforcement_beta * math.log1p(max(0, rec.access_count))
    )
    decay = math.exp(-math.log(2.0) * elapsed_days / effective_half_life)
    return round(rec.salience * decay, 6)


def arbitrate_conflict(
    existing: MemoryRecord,
    incoming: MemoryRecord,
) -> tuple[ConflictOutcome, str]:
    """Three-tier arbitration: trust rank -> event time -> escalate ambiguous ties."""
    if incoming.trust_rank < existing.trust_rank:
        return (
            ConflictOutcome.KEEP_EXISTING,
            f"blocked_downgrade:trust_{incoming.trust_rank}_lt_{existing.trust_rank}",
        )

    if incoming.trust_rank > existing.trust_rank:
        return (
            ConflictOutcome.SUPERSEDE_WITH_NEW,
            f"higher_trust_override:{incoming.trust_rank}_gt_{existing.trust_rank}",
        )

    delta_seconds = (incoming.event_time - existing.event_time).total_seconds()
    if delta_seconds >= 3600:
        return (
            ConflictOutcome.SUPERSEDE_WITH_NEW,
            "newer_event_time_supersedes",
        )
    if delta_seconds <= -3600:
        return (
            ConflictOutcome.KEEP_EXISTING,
            "older_event_time_ignored",
        )

    return (
        ConflictOutcome.FLAG_FOR_USER_CLARIFICATION,
        "ambiguous_same_window_conflict",
    )


def run_dreaming_tier_sweep(
    records: list[MemoryRecord],
    now: datetime,
    *,
    archive_threshold: float = 0.15,
) -> tuple[list[MemoryRecord], list[MemoryRecord]]:
    """Offline dreaming sweep demoting expired or low-activation facts to cold archive."""
    hot: list[MemoryRecord] = []
    cold: list[MemoryRecord] = []
    for rec in records:
        if rec.archived:
            cold.append(rec)
            continue
        act = compute_activation(rec, now)
        if act < archive_threshold:
            cold.append(replace(rec, archived=True))
        else:
            hot.append(rec)
    return hot, cold


if __name__ == "__main__":
    now = datetime(2026, 12, 4, tzinfo=timezone.utc)
    records = [
        MemoryRecord(
            memory_id="m_allergy",
            subject="user:42", predicate="allergy", obj_value="peanuts",
            volatility=VolatilityClass.PINNED, trust_rank=2, salience=1.0,
            access_count=0,
            event_time=now - timedelta(days=400),
            last_accessed_at=now - timedelta(days=400),
        ),
        MemoryRecord(
            memory_id="m_tokyo_trip",
            subject="user:42", predicate="timezone", obj_value="Asia/Tokyo",
            volatility=VolatilityClass.EPHEMERAL, trust_rank=2, salience=0.8,
            access_count=1,
            event_time=now - timedelta(days=25),
            last_accessed_at=now - timedelta(days=25),
            expires_at=now - timedelta(days=18),
        ),
        MemoryRecord(
            memory_id="m_editor_old",
            subject="user:42", predicate="editor", obj_value="VSCode",
            volatility=VolatilityClass.STABLE, trust_rank=2, salience=0.9,
            access_count=12,
            event_time=now - timedelta(days=90),
            last_accessed_at=now - timedelta(days=10),
        ),
    ]

    for r in records:
        print(f"{r.memory_id}: activation={compute_activation(r, now)}")

    hot, cold = run_dreaming_tier_sweep(records, now)
    print("Hot IDs:", [r.memory_id for r in hot])
    print("Archived IDs:", [r.memory_id for r in cold])

    inferred_override = replace(
        records[2],
        memory_id="m_editor_guess",
        obj_value="Emacs",
        trust_rank=1,
        event_time=now,
    )
    print("Arbitration:", arbitrate_conflict(records[2], inferred_override))
```

## 4. Engineering Tradeoffs and Pitfalls

| Dimension | Aggressive Auto-Consolidation (Auto-Overwrite + Short TTL) | Conservative Auditable Consolidation (Cold Archive + Trust Guards) |
| --- | --- | --- |
| **Hot index footprint** | Tiny | Slightly larger, though archived items leave the hot ANN index |
| **Risk of silent critical loss** | High (rare but critical user constraints vanish) | Very low (pinned invariants never decay; cold items remain recoverable) |
| **Recursive summary drift** | High (summarizing summaries blurs exact constraints) | Low (reflections always regenerate from first-order episodes/facts) |
| **Best suited for** | Short-lived consumer chat demos | Long-running personal & enterprise agents |

> [!warning] Beware Recursive Summary Drift (Photocopy Decay)
> Never summarize last week's summary into this week's summary on an infinite loop. After five recursive compression passes, every exact version number, exception clause, and numeric threshold gets smoothed into generic platitudes. **Always synthesize reflections and pre-computed briefs directly from first-order structured episodes or active atomic facts.**

## 5. Self-Check

1. **Why is a uniform 30-day TTL across all memories an engineering anti-pattern? How should decay be stratified instead?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Knowledge volatility varies by orders of magnitude: allergies, legal retention mandates, and production safety rules remain valid for years despite infrequent access, whereas a business-trip timezone goes stale in seven days. A flat 30-day TTL simultaneously destroys rare critical constraints and keeps expired transient state alive three weeks too long. Stratify records by `VolatilityClass`: infinite half-life for `PINNED`, long half-life with logarithmic spaced reinforcement for `STABLE`, and explicit `expires_at` / short half-life for `EPHEMERAL`, demoting decayed entries to cold archive rather than hard-deleting them.

</details>

2. **In `arbitrate_conflict`, why does the engine reject a newer `INFERRED` fact (trust rank 1) attempting to overwrite an older `USER_EXPLICIT` preference (trust rank 2)?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Recency does not outrank authority. Extractors regularly over-infer preferences from jokes, hypothetical discussions, or pasted third-party code snippets. Allowing low-trust inferences to silently supersede explicit user declarations lets model guesses gradually overwrite ground truth. Require equal-or-higher trust to overwrite; if a low-trust signal repeats across sessions, surface a lightweight clarification prompt instead ("I noticed your last three repos use Rust—want me to update your default language preference?").

</details>

3. **What is a Dreaming (sleep-time consolidation) pipeline, and what three concrete benefits does it deliver over doing all consolidation synchronously in the chat hot path?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Dreaming shifts expensive global maintenance—semantic deduplication, cross-entity contradiction audits, cold-tier sweeping, and working-brief precomputation—into off-peak asynchronous batch jobs. Its three major wins are: (1) keeping online chat TTFT and P99 latency fast, (2) evaluating full multi-day trajectories at ~50% lower batch-API cost with fewer mid-session false positives, and (3) precomputing stable core briefs that maximize prompt prefix KV-cache hit rates on turn one.

</details>

## 6. Verified References

- Park et al., [Generative Agents: Interactive Simulacra of Human Behavior](https://arxiv.org/abs/2304.03442) (arXiv:2304.03442, introducing recency/importance/relevance scoring and reflection trees)
- Letta / MemGPT Engineering Blog, [Sleep-time Compute for Stateful Agents](https://www.letta.com/blog/sleep-time-compute) (offline consolidation and pre-computation patterns for stateful agents)
- OpenAI API Documentation, [Conversation State and Compaction](https://platform.openai.com/docs/guides/conversation-state)
