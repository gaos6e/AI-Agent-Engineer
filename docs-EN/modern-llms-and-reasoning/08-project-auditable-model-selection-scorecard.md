---
title: "Project: Auditable Model-Selection Scorecard"
tags:
  - AI-Agent-Engineer
  - llm
  - project
  - model-selection
  - testing
aliases:
  - Offline Model Selection Project
difficulty: intermediate
estimated_minutes: 90
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 现代LLM与推理模型/08-项目-可审计模型选择评分卡.md
translation_source_hash: 07fbe25d3f60bea3669907ec1664e61d2da0f85ed2276571d824935859ddebd0
translation_route: zh-CN/现代LLM与推理模型/08-项目-可审计模型选择评分卡
translation_default_route: zh-CN/现代LLM与推理模型/08-项目-可审计模型选择评分卡
---

# Project: Auditable Model-Selection Scorecard

> [!abstract] Core Mental Model
> - **Encode the complete model-selection discipline as a deterministic, zero-dependency audit pipeline**: Strict input validation → evidence & behavioral hard gates → per-case multi-trial aggregation → budget-headroom scoring on eligible models → Pareto pruning → declared weight sensitivity.
> - **Fail closed on malformed inputs while isolating incomplete compliance proof transparently**: Duplicate JSON keys, unknown keys, `NaN`, contradictory evidence, or inconsistent case repeats exit `2`; valid `blocked` or `evidence_expired` candidates stay isolated in `ineligible` with itemized missing items.
> - **All 20 unit tests must pass even under `python -O`**: Proving zero security or business checks rely on `assert` statements that `-O` strips away!

## Project Goal and Execution Pipeline

Run a completely offline, standard-library Python model-selection scorecard verifying every concept from Lessons 1–7. All candidate labels and metrics inside the fixture are synthetic teaching data representing no real vendor.

```mermaid
flowchart LR
    FIX["Anonymous Fixture (model_candidates.json)"] --> PARSE["1. Strict Parse (Reject duplicate keys / unknown fields / NaN / contradictions)"]
    PARSE --> GATE["2. Hard Gates (Evidence verified/blocked/expired + Privacy + Behavioral rates)"]
    GATE -->|"Failed"| INEL["ineligible (Exact failure reasons; ZERO weighted score)"]
    GATE -->|"Passed"| AGG["3. Multi-Trial Aggregation (Unique trial_id, verify repeats per case)"]
    AGG --> SCORE["4. Headroom Scoring + Pareto Dominance Pruning"]
    SCORE --> SENS["5. Declared Weight Scenarios -> Auditable JSON Decision Report"]
```

Companion files live in `content/example-resources/en/modern-llms-and-reasoning/examples/`:
- Scorecard CLI: [[modern-llms-and-reasoning/examples/model_selection_scorecard.py|model_selection_scorecard.py]]
- Anonymous fixture (5 candidates × 2 cases × 3 trials): [[modern-llms-and-reasoning/examples/model_candidates.json|model_candidates.json]]
- 20 unit tests: [[modern-llms-and-reasoning/examples/test_model_selection_scorecard.py|test_model_selection_scorecard.py]]

## Cross-Platform Run & 20-Test Verification (Bash + PowerShell)

Execute from the repository root with zero API keys or external packages (`-B` and `PYTHONDONTWRITEBYTECODE=1` avoid `.pyc` artifacts; `-W error` treats warnings as failures):

### macOS / Linux (Bash)

```bash
export PYTHONDONTWRITEBYTECODE=1

# 1. Run all 20 unit tests in normal mode (warnings treated as errors)
python3 -B -W error \
  "content/example-resources/en/modern-llms-and-reasoning/examples/test_model_selection_scorecard.py"

# 2. Re-run under -O optimization mode (verifies zero business checks rely on assert!)
python3 -B -O -W error \
  "content/example-resources/en/modern-llms-and-reasoning/examples/test_model_selection_scorecard.py"

# 3. Execute scorecard CLI to print the auditable JSON decision report
python3 -B \
  "content/example-resources/en/modern-llms-and-reasoning/examples/model_selection_scorecard.py" \
  --fixture "content/example-resources/en/modern-llms-and-reasoning/examples/model_candidates.json"
```

### Windows (PowerShell 7)

```powershell
$env:PYTHONDONTWRITEBYTECODE = "1"

# 1. Run all 20 unit tests in normal mode (warnings treated as errors)
python -B -W error `
  "content/example-resources/en/modern-llms-and-reasoning/examples/test_model_selection_scorecard.py"

# 2. Re-run under -O optimization mode (verifies zero business checks rely on assert!)
python -B -O -W error `
  "content/example-resources/en/modern-llms-and-reasoning/examples/test_model_selection_scorecard.py"

# 3. Execute scorecard CLI to print the auditable JSON decision report
python -B `
  "content/example-resources/en/modern-llms-and-reasoning/examples/model_selection_scorecard.py" `
  --fixture "content/example-resources/en/modern-llms-and-reasoning/examples/model_candidates.json"
```

## Six Core Observations to Verify Directly

1. **Behavioral gates veto cheap weak models**: `candidate-d` is fast and cheap, yet falls below required structured-output and tool-success thresholds—landed cleanly in `ineligible` with **no weighted score**.
2. **Blocked & expired proof stay transparent**: `candidate-e` leads on raw accuracy yet has `blocked` compliance evidence, retaining its `missing_items` without scoring; changing a valid `verified` date into the past triggers `evidence_expired`.
3. **Per-case repeat integrity**: Every candidate runs `2 cases × 3 trials` with globally unique `trial_id`s, reporting `trial_count=6` and `min_trials_per_case=3`.
4. **Pareto dominance pruning**: Any eligible candidate outperformed across all objectives by another eligible candidate is dropped from `pareto_frontier`.
5. **Explicit preference sensitivity**: Quality-First and Efficiency-First select different winners, producing `winner_stable_across_declared_weights: false` alongside `sensitivity_scope: declared_weight_sets_only`.
6. **Fail-closed malformed rejection**: Unknown keys, duplicate JSON keys, `NaN`, contradictory evidence, duplicate `trial_id`, mismatched case coverage, or invalid weights fail with exit code `2` and zero raw tracebacks on `stderr`.

## Explicit Implementation Scope (What the Scorecard Intentionally Leaves Out)

- Does not scrape live vendor leaderboards or pricing tables (verify and sign dynamic facts on decision day);
- Does not substitute for expert human grading, red-team testing, or legal contract sign-off;
- Does not treat a 6-trial nearest-rank `p95` as a statistically certified production SLA;
- Never allows weighted composite scores to override any failed hard gate.

## Project Debrief Self-Check

1. Why re-run all 20 unit tests under `python -B -O -W error`? What hidden production bug does that catch?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Python's `-O` flag **completely strips out all `assert` statements** from compiled bytecode!
- If any hard gate or validation rule relied on `assert candidate.privacy_ok`, running production containers with `-O` would silently disable security and schema enforcement. Passing all negative tests under `-O` proves explicit `if ...: raise` checks protect every gate.
</details>

2. What should the scorecard do if `model_candidates.json` accidentally contains two identical `trial_id` values or two duplicate `"avg_cost_usd"` JSON keys inside one object, and why?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Reject the entire fixture immediately with exit code `2`!**
- Duplicate `trial_id`s double-count single runs and corrupt means/quantiles; Python's default `json.loads()` silently lets the last duplicate key win—masking accidental merge bugs or tampering—so a custom `object_pairs_hook` must fail closed on duplicate keys.
</details>

3. How would you integrate this offline scorecard into a real production CI / LLMOps release pipeline?
<details>
<summary>Show Reference Answer & Explanation</summary>

- (1) Feed signed JSON exports from your automated multi-trial eval runner (capturing immutable snapshots, response model strings, real thinking+output `usage` spend, and OTel latency) in place of the synthetic fixture;
- (2) Connect `verified` / `expires_on` evidence blocks to your legal/security governance tracker;
- (3) Gate production rollouts on the scorecard CLI so any candidate failing hard gates or dominated by the incumbent baseline automatically blocks promotion.
</details>

## Next Steps and Related Courses

- Anonymize two real models (plus a cascade candidate) from your own workload, drop them into a custom fixture, and run the scorecard end to end.
- Master modern prompting for reasoning and standard models in [[prompt-engineering/00-index|Prompt Engineering]].
- Connect scorecards to live regression loops and release governance in [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]] and [[llmops/00-index|LLMOps, Release Governance, and FinOps]].
- Return to course index: [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]].

## References

- [Stanford CRFM: HELM](https://crfm.stanford.edu/helm/index.html)
- [NIST: Generative Artificial Intelligence Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
- [Mitchell et al.: Model Cards for Model Reporting](https://doi.org/10.1145/3287560.3287596)
