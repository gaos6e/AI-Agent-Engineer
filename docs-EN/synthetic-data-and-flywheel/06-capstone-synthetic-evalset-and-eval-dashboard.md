---
title: "Capstone Project: Synthetic Evaluation Dataset Construction and Evaluation Dashboard Verification"
tags:
  - AI-Agent-Engineer
  - capstone
  - synthetic-data
  - eval-dashboard
  - testing
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 合成数据与数据飞轮/06-综合实战：合成评测集构建与评测仪表盘验证.md
translation_source_hash: 2b6994a6874f0739b643892d32751de1deb5cc870495237289804e82d5cf149d
translation_route: zh-CN/合成数据与数据飞轮/06-综合实战：合成评测集构建与评测仪表盘验证
translation_default_route: zh-CN/合成数据与数据飞轮/06-综合实战：合成评测集构建与评测仪表盘验证
---

# Capstone Project: Synthetic Evaluation Dataset Construction and Evaluation Dashboard Verification

> [!abstract] Core Mental Model
> - **Synthetic data construction and statistical evaluation must yield reproducible, CI-blocking offline evidence**: this capstone ties Lessons 01–05 together through two runnable suites covering strict data contracts, rejection filtering, leak-free family splits, quality gates, and accessible four-panel evaluation dashboards.
> - **Separating quality-gate blocks (exit `1`) from broken contracts (exit `2`) is vital CI hygiene**: a valid dataset failing coverage thresholds and a malformed spec containing unknown keys or duplicate JSON fields demand different alerts and ownership paths.
> - **Every synthetic output and chart must ship with explicit limitation notices and accessible text summaries**: structured `limitations` stop stakeholders from misreading stress fixtures as live traffic priors, and `--alt-output` makes visual dashboards readable inside plain-text CI logs and screen readers.

## 1. Capstone Architecture: Two Complementary Verification Suites

```mermaid
flowchart LR
    subgraph SuiteA["Suite A: Synthetic Evalset Builder & Gate (synthetic_evalset)"]
        Spec["synthesis_spec.json (6 Bilingual Cells + Fault Injection + Gates)"]
        Builder["build_synthetic_evalset.py"]
        Checks["1. Strict JSON & Spec -> 2. Contract/PII Filter -> 3. Normalized Dedupe -> 4. Family Split -> 5. SHA-256 Fingerprint"]
        OutA["Result: PASS (exit 0) | BLOCK (exit 1) | ContractError (exit 2)"]
    end

    subgraph SuiteB["Suite B: Four-Panel Eval Dashboard (eval_dashboard)"]
        Data["sample_agent_eval.json (v1/v2/v3 Metrics + v3 Routing Matrix)"]
        Viz["agent_eval_dashboard.py"]
        Panels["4 Panels: 95% Wilson CI / P50-P95 + Timeout Rate / Routing Matrix / Cost-Quality Pareto Frontier"]
        OutB["Artifacts: High-DPI PNG + Vector SVG + Plain-Text Alt Summary"]
    end

    Spec --> Builder --> Checks --> OutA
    OutA -.->|"Gated versioned datasets feed multi-version evaluation runs"| Data
    Data --> Viz --> Panels --> OutB
```

### Bundled Files and Test Inventory

| Module | File Link | Responsibility |
| --- | --- | --- |
| Synthetic Evalset Builder | [[synthetic-data-and-flywheel/examples/synthetic_evalset/build_synthetic_evalset.py\|build_synthetic_evalset.py]] | Zero-dependency stdlib synthesis pipeline, family splits, and quality gates |
| Three Spec Fixtures | [[synthetic-data-and-flywheel/examples/synthetic_evalset/synthesis_spec.json\|synthesis_spec.json]] (`PASS`), [[synthetic-data-and-flywheel/examples/synthetic_evalset/synthesis_spec_quality_regression.json\|synthesis_spec_quality_regression.json]] (`BLOCK`), [[synthetic-data-and-flywheel/examples/synthetic_evalset/synthesis_spec_contract_error.json\|synthesis_spec_contract_error.json]] (`ContractError`) | Covers all three CLI exit paths (`0` / `1` / `2`) |
| Synthesis Test Suite | [[synthetic-data-and-flywheel/examples/synthetic_evalset/test_build_synthetic_evalset.py\|test_build_synthetic_evalset.py]] | **43 unit tests** (duplicate JSON keys, NaN, PII checks, family splits, determinism) |
| Four-Panel Eval Dashboard | [[synthetic-data-and-flywheel/examples/eval_dashboard/agent_eval_dashboard.py\|agent_eval_dashboard.py]] | Strict metric validation + Okabe-Ito accessible dashboard & alt text |
| Dashboard Fixtures & Deps | [[synthetic-data-and-flywheel/examples/eval_dashboard/sample_agent_eval.json\|sample_agent_eval.json]], [[synthetic-data-and-flywheel/examples/eval_dashboard/agent-eval-dashboard-alt.txt\|agent-eval-dashboard-alt.txt]], [[synthetic-data-and-flywheel/examples/eval_dashboard/requirements.txt\|requirements.txt]] | Baseline 3-version dataset and reference accessible summary |
| Dashboard Test Suite | [[synthetic-data-and-flywheel/examples/eval_dashboard/test_agent_eval_dashboard.py\|test_agent_eval_dashboard.py]] | **12 unit tests** (Wilson math, Pareto dominance, PNG/SVG rendering) |

## 2. Step 1: Run All Three CLI Outcomes and All 55 Unit Tests

Execute from the repository root (`eval_dashboard` requires `matplotlib`; install from `requirements.txt` inside a virtual environment if needed):

```bash
# macOS / Linux (Bash)
set -e

(
  cd "content/example-resources/en/synthetic-data-and-flywheel/examples/synthetic_evalset"
  python3 -B build_synthetic_evalset.py --self-test
  python3 -B build_synthetic_evalset.py --spec synthesis_spec.json > /dev/null && echo "Default spec -> PASS (exit 0)"
  python3 -B build_synthetic_evalset.py --spec synthesis_spec_quality_regression.json > /dev/null || echo "Regression spec -> BLOCK (exit $?)"
  python3 -B build_synthetic_evalset.py --spec synthesis_spec_contract_error.json 2>&1 || echo "Invalid spec -> ContractError (exit $?)"
  python3 -B test_build_synthetic_evalset.py
  python3 -B -O -W error test_build_synthetic_evalset.py
)

(
  cd "content/example-resources/en/synthetic-data-and-flywheel/examples/eval_dashboard"
  python3 -B test_agent_eval_dashboard.py
  python3 -B -O -W error test_agent_eval_dashboard.py
)
```

```powershell
# Windows (PowerShell)
Push-Location -LiteralPath "content/example-resources/en/synthetic-data-and-flywheel/examples/synthetic_evalset"
python -B .\build_synthetic_evalset.py --self-test
python -B .\build_synthetic_evalset.py --spec .\synthesis_spec.json | Out-Null; Write-Host "Default spec exit=$LASTEXITCODE (expected 0)"
python -B .\build_synthetic_evalset.py --spec .\synthesis_spec_quality_regression.json | Out-Null; Write-Host "Regression spec exit=$LASTEXITCODE (expected 1)"
python -B .\build_synthetic_evalset.py --spec .\synthesis_spec_contract_error.json; Write-Host "Contract error spec exit=$LASTEXITCODE (expected 2)"
python -B .\test_build_synthetic_evalset.py
python -B -O -W error .\test_build_synthetic_evalset.py
Pop-Location

Push-Location -LiteralPath "content/example-resources/en/synthetic-data-and-flywheel/examples/eval_dashboard"
python -B .\test_agent_eval_dashboard.py
python -B -O -W error .\test_agent_eval_dashboard.py
Pop-Location
```

Render the four-panel dashboard and accessible alt-text summary into a temporary directory to inspect the visual output without modifying the repository:

```bash
# macOS / Linux (Bash)
(
  cd "content/example-resources/en/synthetic-data-and-flywheel/examples/eval_dashboard"
  python3 -B agent_eval_dashboard.py --data sample_agent_eval.json \
    --output /tmp/agent-eval-dashboard.png \
    --output /tmp/agent-eval-dashboard.svg \
    --alt-output /tmp/agent-eval-dashboard-alt.txt
  cat /tmp/agent-eval-dashboard-alt.txt
)
```

```powershell
# Windows (PowerShell)
Push-Location -LiteralPath "content/example-resources/en/synthetic-data-and-flywheel/examples/eval_dashboard"
python -B .\agent_eval_dashboard.py --data .\sample_agent_eval.json `
  --output "$env:TEMP\agent-eval-dashboard.png" `
  --output "$env:TEMP\agent-eval-dashboard.svg" `
  --alt-output "$env:TEMP\agent-eval-dashboard-alt.txt"
Get-Content "$env:TEMP\agent-eval-dashboard-alt.txt"
Pop-Location
```

### Expected Baseline Verification Checklist

1. `synthetic_evalset` cleanly separates all three CLI states:
   - `synthesis_spec.json` → `action: "PASS"` (exit `0`): `raw: 14` → `contract_rejected: 1`, `duplicate_rejected: 1` → `released: 12` across 6 bilingual cells (`zh-CN`/`en` × `status`/`missing-id`/`write-request`), 2 records per cell, all 7 `integrity` flags `true`, 2 families in `development` and 4 in `test` with zero family overlap.
   - `synthesis_spec_quality_regression.json` → `action: "BLOCK"` (exit `1`): raises `min_records_per_cell` to `3` while each cell yields `2`, listing every deficient cell explicitly.
   - `synthesis_spec_contract_error.json` → exit `2`: rejects `"unexpected_field": true` inside `validate_spec` before candidate generation starts.
2. All **43 + 12 = 55 unit tests pass (`OK`)** under both normal and `-O -W error` hardened runs.

## 3. Step 2: Code Walkthrough — Four Subtle Engineering Details

1. **Intentional `teaching_faults` canary injection**: `inject_duplicate: true` and `inject_missing_expected_action: true` verify on every single run that the contract and deduplication gates actively reject real bad candidates rather than sitting idle as dead code.
2. **Hardcoded `limitations` inside every output manifest**: `build_synthetic_evalset.py` stamps five explicit boundary reminders onto every JSON report (no semantic near-duplicate detection, no privacy guarantee, balanced cells != production prevalence) so downstream readers never misinterpret stress metrics.
3. **Strict statistical sanity invariants in `agent_eval_dashboard.py`**: `_parse_version` and `_parse_routing` forbid overlapping `success_count + timeout_count > task_count`, require `p95_latency_ms >= p50_latency_ms`, require confusion matrix totals to match `task_count`, and enforce a hard 2–5 version ceiling per chart so figures stay legible.
4. **Deterministic fingerprint self-verification**: `--self-test` executes the pipeline twice and asserts identical SHA-256 `manifest.fingerprint` digests, guaranteeing byte-stable CI reproducibility.

## 4. Step 3: Hands-On Extension Challenges

Copy both fixtures to a temporary scratch folder (leaving repository files untouched) and try two extensions:

1. **Extension A (Probe PII rejection & add lexical diversity gating)**:
   - Insert `"alice@example.com"` into one template inside a scratch copy of `synthesis_spec.json` and run `build_synthetic_evalset.py`—observe `EMAIL_PATTERN` rejecting the record into `contract_rejected`, causing cell coverage to drop below `min_records_per_cell` and flipping the gate to `BLOCK` (exit `1`).
   - Add Lesson 02's `distinct_n` metric into `quality_gates` as `min_distinct_2`.
2. **Extension B (Watch Pareto dominance shift with a `v4` candidate)**:
   - Add a `v4` entry to a scratch copy of `sample_agent_eval.json` (`success_count: 174`, `timeout_count: 4`, `p50_latency_ms: 1120`, `p95_latency_ms: 3400`, `mean_cost_usd: 0.029`), re-render the PNG/SVG + alt summary, and confirm how `v4` dominates both `v2` and `v3` across cost, success, and tail reliability simultaneously.

## 5. Self-Check Questions

### Question 1: Why does `build_synthetic_evalset.py` return exit code `1` for `synthesis_spec_quality_regression.json` and exit code `2` for `synthesis_spec_contract_error.json`? Why does that split matter in CI/CD?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
- **Exit `1` (`BLOCK`)** means the pipeline and contract are valid, but the generated batch failed a business/statistical quality threshold (insufficient cell coverage, excessive duplicates).
- **Exit `2` (`ContractError`)** means the input file itself is corrupted or violates the closed schema (unknown keys, duplicate JSON keys, `NaN`).
In CI/CD, splitting these lets automation route exit `1` to dataset/ML owners to enrich seeds while paging pipeline/PR owners immediately on exit `2` schema breakage.

</details>

### Question 2: Why does `agent_eval_dashboard.py` throw a `ValueError` whenever a dataset tries to plot more than 5 versions on one figure?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Encoding chart-density hygiene into the contract protects readability and accessibility: beyond 5 distinct versions, colorblind-safe categorical palettes (Okabe-Ito) and marker shapes lose instant discriminability, error bars collide, and Pareto scatter plots turn illegible. Forcing engineers to split comparisons (baseline + top contenders, or faceted plots) guarantees actionable visual evidence.

</details>

### Question 3: `build_synthetic_evalset.py` explicitly notes `"Normalized exact deduplication cannot detect semantic near-duplicates"`. What two layers should you add when scaling this offline scaffold into a 10,000-row production synthesis pipeline?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
1. **Slot-normalized & semantic near-duplicate pruning**: replace synthetic entity IDs (`SYN-\d+` → `{ORDER_ID}`) before string dedupe, then cluster embeddings (or MinHash/LSH) to cap crowded paraphrases ($\cos > 0.88$) while monitoring unigram token entropy.
2. **External verifiable rejection sampling & human calibration**: gate executable tool/code traces through sandbox verification, gate semantic labels through independent cross-family consensus, and audit a 3%–5% human sample per release alongside an untouched real production holdout set.

</details>

## References

- [[synthetic-data-and-flywheel/00-index|Synthetic Data and Production Data Flywheels Course Index]]
- [[synthetic-data-and-flywheel/examples/synthetic_evalset/build_synthetic_evalset.py|build_synthetic_evalset.py Source Code]]
- [[synthetic-data-and-flywheel/examples/eval_dashboard/agent_eval_dashboard.py|agent_eval_dashboard.py Source Code]]
- [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]
- [[llmops/00-index|LLMOps, Release Governance, and FinOps]]
