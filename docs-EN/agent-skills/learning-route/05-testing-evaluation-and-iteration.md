---
title: "Agent Skills Testing, Evaluation, and Iteration"
aliases:
  - Skill evaluation
tags:
  - Agent-Skills
  - evaluation
  - iteration
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Agent Skills/学习路线/05-测试评测与迭代.md
translation_source_hash: c6d02284bed86ada074cfee881ffa21683ed9b1ed0a7df35637591364b39116a
translation_route: zh-CN/Agent-Skills/学习路线/05-测试评测与迭代
translation_default_route: zh-CN/Agent-Skills/学习路线/05-测试评测与迭代
---

# Agent Skills Testing, Evaluation, and Iteration

> [!abstract] Core Mental Model
> - **"Looked great once" is not engineering evidence**: dependable Skill quality rests on four distinct layers—**Format → Triggering → Execution Trace → Artifact Lift**.
> - **Always benchmark against a no-Skill baseline**: if the bare model already passes 100% of your assertions without loading the Skill, either your assertions are too soft or the Skill is just burning extra tokens—trim or retire anything without measurable net lift.
> - **Diagnose from traces and make surgical edits**: resist bloating `SKILL.md` after every bug report; inspect traces to pinpoint whether triggering, wording, resource loading, or scripts failed, fix minimally, and verify on held-out cases.

## Problem and Intuition: Why Many Skills Grow Longer Every Month While Performing Worse

Here is an all-too-familiar lifecycle: an engineer ships a `release-notes` Skill after one clean manual test. A week later, someone reports a missed breaking-change section, so the author appends three bold warning paragraphs to `SKILL.md`. Next week, a date format slips, and two hundred more words of examples go in.

Three months later, `SKILL.md` hits 900 lines, costs 4x more tokens per run, and silently regresses the "ignore Dependabot commits" rule from month one—**all because the team never built a repeatable eval suite or compared against a no-Skill baseline.**

Applying disciplined software testing and [[evaluation-framework/00-index|Agent Evaluation]] practices turns Skill iteration from superstition into engineering.

## Architecture: Four-Layer Verification and Baseline Loop

```mermaid
flowchart TD
    V1["Layer 1: Format & Static Contract (validate_skill / skills-ref validate)"] --> V2["Layer 2: Trigger Routing (Positives + Near-Miss Negatives, k>=3 runs)"]
    V2 --> V3["Layer 3: Execution Trace Audit (Correct references read, script invoked, errors handled)"]
    V3 --> V4["Layer 4: A/B Artifact Comparison (With Skill vs. No-Skill / Prior Baseline)"]
    V4 --> DEC{"Clear net lift over baseline with zero regressions?"}
    DEC -- "No: Diagnose from trace -> minimal edit" --> V1
    DEC -- "Yes: Verify on holdout set + human spot-check" --> REL["Pin Version & Promote New Baseline"]
```

### What Each Verification Layer Catches

| Layer | What It Verifies | Typical Evidence | Blind Spot If Run Alone |
| --- | --- | --- | --- |
| **1. Format** | Folder name, YAML frontmatter, field bounds, normalized paths, script syntax | Local `validate_skill.py` + official `skills-ref validate` | Valid YAML never proves the Skill triggers or guides models well |
| **2. Triggering** | `should-trigger` recall and near-miss `should-not-trigger` false positives | Client activation logs across $k \ge 3$ clean-context runs | Accurate routing never proves downstream steps execute cleanly |
| **3. Execution** | Whether the agent opened the right `references/`, ran `scripts/`, and recovered from errors | Execution trace, tool order, exit codes, latency/token metrics | Clean process steps can still produce off-spec final artifacts |
| **4. Artifact** | Deterministic assertions + human safety/usefulness review vs. **no-Skill baseline** | Pass-rate delta, token delta, blind human review | Looking only at final text hides accidental triggers and high cost |

## Crafting High-Signal Eval Cases and Assertions

A practical execution case specifies `prompt`, optional `input_files`, `expected_behavior`, and machine-checkable `assertions`. Our course's `evals.json` also includes `should_trigger` and `reason` as local teaching fields for offline trigger validation (not a mandatory cross-client schema).

**Write assertions that are deterministic without being brittle**:

| Assertion Quality | Example | Why It Works / Fails |
| --- | --- | --- |
| **Strong (Contract-Focused)** | `stdout` is valid JSON containing integer keys `words`, `characters`, and `lines` | 100% automatable and directly tests output contract |
| **Strong (Negative Resilience)** | Omitting `--text` and `--file` exits non-zero with actionable usage text on `stderr` (no raw traceback) | Verifies graceful failure and error guidance |
| **Weak (Vague)** | "The summary sounds professional and helpful" | Unrepeatable; two reviewers will disagree |
| **Weak (Overly Brittle)** | "Output must match `There are 42 words in total.` verbatim" | Breaks on harmless rephrasing and encourages overfitting prose |

> [!tip] Run 2–3 Live Trials Before Finalizing Detailed Assertions
> Inventing 30 assertions in a vacuum misses real failure modes while over-constraining phrasing. Run 2–3 representative prompts first (with and without the Skill), observe where the model actually trips, and codify those concrete dimensions into assertions.

## With-Skill vs. Baseline A/B Evaluation

Run every case in a **brand-new clean context** under identical model, inputs, and environment—varying only whether the candidate Skill is loaded:

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class EvalRunMetrics:
    label: str                  # "no_skill_baseline" | "skill_v1" | "skill_v2"
    assertion_pass_rate: float  # 0.0 - 1.0
    avg_tokens: int
    avg_tool_calls: float
    safety_violations: int

def compare_against_baseline(baseline: EvalRunMetrics, candidate: EvalRunMetrics) -> dict[str, object]:
    """Quantify candidate net lift against baseline to prevent zero-value bloat."""
    pass_delta = round(candidate.assertion_pass_rate - baseline.assertion_pass_rate, 3)
    token_delta = candidate.avg_tokens - baseline.avg_tokens
    verdict = "promote" if (
        candidate.safety_violations == 0
        and (pass_delta > 0.05 or (pass_delta >= 0.0 and token_delta < 0))
    ) else "reject_or_trim"
    return {
        "candidate": candidate.label,
        "vs_baseline": baseline.label,
        "pass_rate_delta": pass_delta,
        "token_delta": token_delta,
        "safety_violations": candidate.safety_violations,
        "verdict": verdict,
    }
```

How to read the four classic outcomes:
1. **Skill clearly lifts pass rate with acceptable token cost and zero safety issues** → verify on holdout, then promote.
2. **Both groups hit 100%, and the Skill burns +2,500 tokens** → either your assertions are too easy or the base model already solves the task reliably; trim aggressively or retire the Skill!
3. **Both groups fail** → inspect fixtures, environment setup, and assertion correctness before blaming the model.
4. **Mechanical assertions pass, but human review catches verbosity or subtle risk** → keep mechanical checks as the floor and encode the human finding into next version's assertions or guardrails.

## Five-Step Surgical Iteration Workflow

1. **Read the trace first**: confirm what actually happened—did the Skill activate, which reference opened, what CLI ran, what exit code returned?
2. **Classify the layer**: pinpoint whether the defect lives in triggering, ambiguous `SKILL.md` steps, missing resource pointers, script bugs, or faulty assertions.
3. **Make the smallest possible fix**: delete any paragraph that produces zero measurable lift.
4. **Re-run regression + holdout cases**: confirm existing cases stayed green and improvements generalize.
5. **Document validator scope honestly**: our bundled `examples/validate_skill.py` is a zero-dependency teaching validator—it is not a full YAML 1.2 parser and does not replace official `skills-ref validate`. Whenever `skills-ref` is unavailable in an environment, log it explicitly as unverified rather than claiming official certification.

## Self-Check

1. Your A/B run shows 100% assertion pass rate both *with* and *without* the Skill, while the Skill adds 1,800 tokens per run. What is the right engineering move?

<details>
<summary>Show Reference Answer & Explanation</summary>

Do not ship blindly. First audit whether your assertions are too lenient and missed the genuinely hard constraints (edge formats, deterministic outputs, recovery behavior). If the assertions are already rigorous, the base model solves the task cleanly on its own—shipping the Skill only adds latency, token spend, and false-trigger surface, so narrow it to high-leverage steps or retire it.

</details>

2. Why isn't `validate_skill.py` exiting with code `0` sufficient proof that a Skill is production-ready?

<details>
<summary>Show Reference Answer & Explanation</summary>

Static validation covers only **Layer 1** (directory naming, basic frontmatter, path normalization, and syntax). It cannot prove that `description` triggers accurately without false positives (Layer 2), that models actually follow instructions and run scripts (Layer 3), that outputs outperform a no-Skill baseline (Layer 4), or that script logic is free of bugs and security flaws.

</details>

3. Why should you run 2–3 exploratory cases before locking in a detailed set of assertions?

<details>
<summary>Show Reference Answer & Explanation</summary>

Drafting assertions upfront without seeing live traces tends to over-specify brittle phrasing while overlooking real model failure patterns (such as ignoring CLI flags, printing prose into JSON, or mishandling missing files). Inspecting initial runs surfaces concrete, observable quality dimensions worth asserting.

</details>

4. You edit `SKILL.md` to fix failing Case #7. What minimum regression loop should run before opening a PR?

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) Re-run format validation, script unit tests, and Cases #1–#6 to confirm zero regressions; (2) run an A/B pass on held-out cases comparing against the prior Skill version and no-Skill baseline (checking both pass rate and token delta); and (3) if `description` changed, re-test near-miss negatives to verify false-trigger rate did not climb.

</details>

## Next Step

Finish the course with the capstone lab [[agent-skills/learning-route/06-project-create-and-validate-an-agent-skill|Project: Create and Validate an Agent Skill]]—running the `text-statistics` Skill, validator, and all 56 offline tests hands on.

## Verified References

All sources below are primary evaluation and validation guides verified on `2026-12-04`.

- [Evaluating Skill Output Quality](https://agentskills.io/skill-creation/evaluating-skills)
- [Optimizing Skill Descriptions](https://agentskills.io/skill-creation/optimizing-descriptions)
- [Agent Skills Specification: Validation](https://agentskills.io/specification#validation)
