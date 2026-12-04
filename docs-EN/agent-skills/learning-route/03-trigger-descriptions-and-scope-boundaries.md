---
title: "Agent Skills Trigger Descriptions and Scope Boundaries"
aliases:
  - Skill description triggering
tags:
  - Agent-Skills
  - evaluation
  - routing
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Agent Skills/学习路线/03-触发描述与范围边界.md
translation_source_hash: 0f7af9230bdfdcd988c5202f9ec37786d89386fd45f80d7a039fb27ca2f471c6
translation_route: zh-CN/Agent-Skills/学习路线/03-触发描述与范围边界
translation_default_route: zh-CN/Agent-Skills/学习路线/03-触发描述与范围边界
---

# Agent Skills Trigger Descriptions and Scope Boundaries

> [!abstract] Core Mental Model
> - **`description` is a discovery-tier router**: in progressive-disclosure hosts, the model sees only `name` and `description` before deciding whether to load a Skill—so it must specify *what* the Skill delivers, *when* to activate it, and *what adjacent tasks to exclude*.
> - **Test boundaries with near-miss negatives, not unrelated fluff**: asking "what's the weather?" tests nothing on a text-counting Skill; real calibration comes from neighboring prompts sharing domain words ("polish this paragraph" or "plot a word-frequency bar chart").
> - **Triggering is probabilistic, not a deterministic `if/else`**: one successful test run proves nothing; separate auto-triggering from explicit `/skill` calls, maintain a frozen holdout set, and measure activation rates across repeated runs.

## Problem and Intuition: Why Skills Either Never Fire or Hijack Everything

Treating `description` as a casual one-line tagline reliably produces one of two failure modes:

- **Failure Mode A (Over-broad, constant false triggers)**: writing `description: Helps with text and documents.` causes the client to activate your word-counting Skill every time a user asks to translate an email or summarize a PDF—wasting context and confusing the model.
- **Failure Mode B (Implementation-centric, chronic missed triggers)**: writing `description: Executes scripts/text_stats.py via argparse on UTF-8 buffers.` tanks recall because real users never ask for `argparse`; they ask "how many words and lines are in these release notes? Give me JSON."

The fix is to engineer those ≤1,024 characters like a **high-precision zero-shot classifier**.

## Architecture: Trigger Evaluation and Anti-Overfitting Loop

```mermaid
flowchart LR
    Q["Real User Query Pool"] --> SPLIT{"Freeze 50/50 Split"}
    SPLIT --> DEV["Dev Set (Positives + Near-Miss Negatives)"]
    SPLIT --> HOLD["Holdout Validation Set (Never Peek During Tuning)"]

    DESC["Draft / Refine description (What + When + Exclusions)"] --> RUN1["Run k>=3 Clean-Context Trials per Query"]
    DEV --> RUN1
    RUN1 --> LOG["Inspect Client Activation Trace (Exclude Explicit /skill Calls)"]
    LOG --> MET{"Compute Recall (TPR) & False Trigger Rate (FPR)"}
    MET -- "Missed matches or near-miss collisions" --> DESC
    MET -- "Dev target met (typically <=5 rounds)" --> FINAL["Single Final Pass on Holdout Set"]
    HOLD --> FINAL
    FINAL --> GATE{"Generalizes cleanly?"}
    GATE -- "Yes" --> SHIP["Pin Version & Ship"]
    GATE -- "No (Overfit to Dev)" --> REF["Redefine Scope or Split Skill"]
```

## Three Building Blocks of a High-Signal `description`

Compare three drafts side by side:

### Before (Anti-Pattern 1: Way Too Broad)

```yaml
description: "Helps with text processing and document analysis."
```

### Before (Anti-Pattern 2: Leaking Internal Implementation)

```yaml
description: "Runs scripts/text_stats.py to compute UTF-8 line and word counters via CLI flags."
```

### After (High Signal: Capability + User-Intent Triggers + Explicit Exclusions)

```yaml
description: "Count words, characters, and lines with deterministic JSON output. Use when a user asks for text-size statistics, word counts, character budgets, or a machine-readable length summary. Do not use for rewriting, translation, summarization, or frequency-chart visualization."
```

Notice the three crisp elements:
1. **What it delivers**: `Count words, characters, and lines with deterministic JSON output.`
2. **When to trigger (in user language)**: text-size statistics, word counts, character budgets, machine-readable length summaries.
3. **Explicit scope fence**: rules out the closest neighboring tasks (rewriting, translation, summarization, frequency charts) while staying well under the 1,024-character limit.

## Building Positive + Near-Miss Negative Trigger Sets

Start with roughly **20 realistic prompts** (8–10 positive, 8–10 negative). Near-miss negatives do the heavy lifting:

| Prompt Example | Label | Category | Why It Matters |
| --- | --- | --- | --- |
| "Count the words in these release notes and return JSON" | `should-trigger` | Explicit positive | Direct match to core capability and output |
| "Does this PR description stay under 280 chars? How many lines is it?" | `should-trigger` | Implicit natural positive | Never names the Skill, yet matches intent cleanly |
| "Check total word count on this draft, then translate the title to Spanish" | `should-trigger` | Multi-step sub-task | Verifies activation inside compound workflows |
| "Rewrite this product intro to sound sharper and more concise" | `should-not-trigger` | **Near-miss negative** | Shares text terminology, but goal is editing, not counting |
| "Plot a bar chart of the top 10 most frequent words in this report" | `should-not-trigger` | **Near-miss negative** | Closely adjacent domain, outside Skill scope |
| "Will it rain in Seattle tomorrow?" | `should-not-trigger` | Weak negative (use sparingly) | Trivial rejection that reveals almost nothing about boundaries |

## Measuring Trigger Stability Quantitatively

Because LLM routing is stochastic, run each prompt $k \ge 3$ times in a **clean context**, bucket **automatic triggering** separately from **explicit `/skill-name` or preloaded runs**, and rely strictly on host diagnostic events/traces—never guess "it probably loaded the Skill" just by reading the final text answer.

Here is a compact Python 3.12+ scorer to surface recall, false triggers, and flaky prompts:

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class TriggerTrial:
    query_id: str
    should_trigger: bool
    auto_triggered_runs: int
    total_runs: int

def summarize_trigger_eval(trials: list[TriggerTrial]) -> dict[str, object]:
    """Aggregate repeated auto-trigger rates and highlight flaky boundary queries."""
    pos = [t for t in trials if t.should_trigger]
    neg = [t for t in trials if not t.should_trigger]

    pos_hits = sum(t.auto_triggered_runs for t in pos)
    pos_total = sum(t.total_runs for t in pos)
    neg_false_hits = sum(t.auto_triggered_runs for t in neg)
    neg_total = sum(t.total_runs for t in neg)

    flaky = [
        t.query_id for t in trials
        if 0 < t.auto_triggered_runs < t.total_runs
    ]
    return {
        "positive_recall": round(pos_hits / pos_total, 3) if pos_total else 0.0,
        "false_trigger_rate": round(neg_false_hits / neg_total, 3) if neg_total else 0.0,
        "flaky_queries": flaky,
    }
```

A long `flaky_queries` list (prompts firing 1 out of 3 runs) signals either vague wording or a collision with a sibling Skill installed in the same repo—tighten mutual boundaries rather than piling on more buzzwords.

## Engineering Tradeoffs and Common Pitfalls

| Pitfall | Symptom | Fix |
| --- | --- | --- |
| Keyword stuffing (SEO-style descriptions) | Bloats startup metadata and hijacks unrelated queries | Keep 2–4 crisp action sentences focused on user intent |
| Tuning directly on the holdout set | 100% dev score, breaks on natural production phrasing | Freeze holdout queries; iterate only on dev (typically ≤5 rounds) |
| Inferring trigger success from final output | Base model guessed the answer without ever opening `SKILL.md` | Check client activation traces, file-read events, or script invocation logs |
| Mixing explicit `/skill` runs into auto-trigger stats | Reports fake 100% trigger accuracy even when discovery is broken | Bucket auto-discovery, explicit slash calls, and preloaded runs separately |

## Self-Check

1. Why are five near-miss negatives far more informative than fifty unrelated queries like "what is the capital of France?" when calibrating `should-not-trigger`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Unrelated prompts sit so far away semantically that even a sloppy, over-broad `description` rejects them—creating a false sense of 0% false positives. Near-miss negatives share vocabulary with the Skill while targeting an adjacent goal (such as polishing text or plotting charts), genuinely stress-testing where the routing boundary sits.

</details>

2. You ask an agent "how many words are in this paragraph?" and it answers `14` accurately. Can you count that run as a confirmed Skill trigger? Why or why not?

<details>
<summary>Show Reference Answer & Explanation</summary>

**No.** Frontier LLMs routinely count short paragraphs accurately on their own without loading `SKILL.md` or running `scripts/text_stats.py`. Trigger verification must read observable client telemetry (skill activation event, file-read trace, or tool-execution log).

</details>

3. Your repo installs both `sql-query-optimizer` and `sql-schema-migrator`, and they keep colliding whenever users ask "fix this slow orders table." How do you resolve the collision?

<details>
<summary>Show Reference Answer & Explanation</summary>

Add that ambiguous query to each Skill's boundary eval suite and sharpen mutually exclusive fences in both descriptions:
- `sql-query-optimizer`: focus on EXPLAIN plan inspection, read-only query rewrites, and index recommendations (explicitly excluding DDL migration generation).
- `sql-schema-migrator`: focus on versioned migration scripts, lock-safety checks, and rollback DDL (explicitly excluding ad-hoc query profiling).
Optionally add a handoff note inside `sql-query-optimizer/SKILL.md` directing the agent to switch to `sql-schema-migrator` once an engineer approves an index recommendation.

</details>

4. Why shouldn't you copy phrasing from failed holdout queries directly into `description`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Copying failed holdout phrases into `description` leaks the test set and overfits to memorized wording—producing artificially high scores that collapse as soon as real users phrase the same intent slightly differently, while inflating false-positive overlap with other Skills.

</details>

## Next Step

Continue to [[agent-skills/learning-route/04-scripts-resources-and-safety|Scripts, Resources, and Safety]] to build deterministic, agent-friendly scripts and vet third-party Skills against supply-chain and prompt-injection risks.

## Verified References

All sources below are primary authoring and evaluation docs verified on `2026-12-04`.

- [Optimizing Skill Descriptions](https://agentskills.io/skill-creation/optimizing-descriptions)
- [Agent Skills Specification](https://agentskills.io/specification)
- [Evaluating Skill Output Quality](https://agentskills.io/skill-creation/evaluating-skills)
