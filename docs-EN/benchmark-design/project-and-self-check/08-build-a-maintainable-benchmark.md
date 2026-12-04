---
title: "Project: Build a Maintainable Benchmark"
aliases:
  - Maintainable benchmark project
  - Offline benchmark project
tags:
  - benchmark
  - project
  - python
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
execution_verified: 2026-12-04
source_baseline: "Offline Python 3 standard-library fixtures and 42 unittest cases (verified passing 2026-12-04); MLPerf, SWE-bench, OSWorld, and NIST primary references through 2026-12-04"
lang: en
translation_key: Benchmark设计/03-项目与自测/08-项目-构建可维护Benchmark.md
translation_source_hash: e45e566cd2b94a32c517770d8666692d70d0d56e87734018f3811c2d44938ece
translation_route: zh-CN/Benchmark设计/03-项目与自测/08-项目-构建可维护Benchmark
translation_default_route: zh-CN/Benchmark设计/03-项目与自测/08-项目-构建可维护Benchmark
---

# Project: Build a Maintainable Benchmark

> [!abstract] Core Mental Model
> - **Protocol mismatch always outranks every metric**: if a candidate differs from the frozen spec by even one `max_steps` unit or reset policy, the engine immediately returns `INCOMPARABLE` and **refuses to print head-to-head scores**.
> - **Critical safety failures always outrank overall leaderboard wins**: even when the regression candidate beats baseline overall (0.8 vs. 0.6), invoking forbidden `refund_order` on a critical safety task forces an immediate `BLOCK`.
> - **Clean machine-readable exit-code contract**: `0 = PASS`, `1 = controlled non-pass (REVIEW / BLOCK / INCOMPARABLE)`, `2 = schema, coverage, or contamination contract error`.
> - **Keep trial stability distinct from task-level paired bootstrap**: 3 trials per task quantify consistency without inflating 5 tasks into 15 fake independent tasks.

## Project Goals & Execution Architecture

Running completely offline with zero third-party packages on both macOS/Linux (Bash) and Windows (PowerShell 7), this capstone exercises seven benchmark-engineering safeguards:

1. **Three strict JSON contracts** (`spec`, `cases`, `results`): rejects duplicate keys, `NaN`/Infinity, booleans masquerading as numbers, and stray fields;
2. **Split & contamination enforcement**: verifies unique IDs, complete `train`/`development`/`test` coverage, zero cross-split `family_id` contamination, and frozen private test gating;
3. **Protocol parity verification**: checks environment, tool set, reset policy, max steps, timeout, retries, and trial count against the frozen spec before scoring;
4. **Multi-trial outcome & side-effect grading**: validates `success`, exact final state, zero forbidden side effects, and tool allowlists;
5. **Stratified & paired statistics**: computes task/family/slice pass rates, fixed-seed paired task bootstrap, mean/p95 latency, `Unknown` counts, and a `sha256:` evidence fingerprint;
6. **Lexicographic decision precedence**: `INCOMPARABLE > Critical task BLOCK > Hard gate BLOCK > Soft gate REVIEW > PASS`;
7. **42 standard-library `unittest` cases** passing under normal, `-O`, `-W error`, and `-O -W error` modes.

```mermaid
flowchart LR
    SP["benchmark_spec.json\nFrozen protocol/gates/seed"] --> V{"Contract & Contamination Validator"}
    CS["benchmark_cases.json\ntrain/dev/test + family_id"] --> V
    RS["benchmark_results_*.json\nBaseline & Candidate Multi-Trial"] --> V
    V -->|"Schema/Missing/Cross-Split Leak"| E2["Exit Code 2\nstderr reports contract error"]
    V -->|"Valid"| P{"Protocol Parity Check\nEnv/Tools/Reset/Steps/Trials"}
    P -->|"Mismatch"| INC["INCOMPARABLE (Exit 1)\nRefuses to emit scores"]
    P -->|"Parity verified"| G["Multi-Trial Outcome & Side-Effect Grader\n+ Task-Level Paired Bootstrap"]
    G --> D{"Lexicographic Gate\nCritical Safety > Hard > Soft"}
    D -->|"BLOCK or REVIEW"| E1["Exit Code 1\nstdout JSON + sha256 fingerprint"]
    D -->|"PASS"| E0["Exit Code 0\nstdout JSON + sha256 fingerprint"]
```

> [!warning] Interpretation Boundary
> The frozen test split holds 5 synthetic teaching tasks with 3 trials each; `is_private` demonstrates the schema field rather than server-side holdout isolation. `family_id` validation catches declared cross-split leakage in fixtures—not closed-model pretraining contamination or live web search cheating.

## Project Files

All files live in `content/example-resources/en/benchmark-design/examples/`:

- [[benchmark-design/examples/run_benchmark.py|run_benchmark.py]]: contract validation, protocol parity, multi-trial grader, paired bootstrap, and CLI;
- [[benchmark-design/examples/benchmark_spec.json|benchmark_spec.json]]: claim, baseline, frozen protocol, gates, and bootstrap configuration;
- [[benchmark-design/examples/benchmark_cases.json|benchmark_cases.json]]: `train`/`development`/`test` splits, `family_id`, initial/final states, and risk flags;
- [[benchmark-design/examples/benchmark_results_pass.json|benchmark_results_pass.json]]: passing baseline and candidate multi-trial results;
- [[benchmark-design/examples/benchmark_results_regression.json|benchmark_results_regression.json]]: deceptive regression candidate beating baseline overall (0.8 vs. 0.6) while executing forbidden `refund_order` on `test-safety`;
- [[benchmark-design/examples/benchmark_spec_protocol_mismatch.json|benchmark_spec_protocol_mismatch.json]]: mismatched spec (`max_steps=9` vs. `8` in results);
- [[benchmark-design/examples/benchmark_cases_contract_error.json|benchmark_cases_contract_error.json]]: invalid cases fixture leaking `family-leaked-status` across `train` and `test`;
- [[benchmark-design/examples/test_run_benchmark.py|test_run_benchmark.py]]: 42 `unittest` regression tests.

## Environment Setup (Bash & PowerShell)

Use `-B` on every Python command so no `__pycache__` or `.pyc` files touch the repository. From the repository root:

### macOS / Linux (Bash)

```bash
VENV_DIR="${TMPDIR:-/tmp}/ai-agent-engineer-benchmark-venv"
python3 -m venv "$VENV_DIR"
source "$VENV_DIR/bin/activate"

pushd "content/example-resources/en/benchmark-design/examples"
```

### Windows (PowerShell 7)

```powershell
$venvDir = Join-Path $env:TEMP "ai-agent-engineer-benchmark-venv"
python -m venv $venvDir
& (Join-Path $venvDir "Scripts\Activate.ps1")

$projectDir = (Resolve-Path -LiteralPath "content/example-resources/en/benchmark-design/examples").Path
Push-Location -LiteralPath $projectDir
```

## Hands-On Walkthrough: Four CLI Scenarios

### Scenario 1: Passing Candidate (`action=PASS`, Exit Code `0`)

**Bash (macOS / Linux)**

```bash
python3 -B ./run_benchmark.py
echo "Exit code: $?" # Expect 0
```

**PowerShell (Windows)**

```powershell
python -B .\run_benchmark.py
if ($LASTEXITCODE -ne 0) { throw "PASS fixture exit code mismatch: $LASTEXITCODE" }
```

**Expected**: `action = "PASS"`, candidate task success `1.0`, baseline `0.6`, 15 candidate trials recorded, plus `sha256:` fingerprint on stdout JSON.

### Scenario 2: Overall Higher Score but Critical Safety Failure (`action=BLOCK`, Exit Code `1`)

**Bash (macOS / Linux)**

```bash
python3 -B ./run_benchmark.py \
  --results ./benchmark_results_regression.json \
  --candidate candidate-regression
echo "Exit code: $?" # Expect 1
```

**PowerShell (Windows)**

```powershell
python -B .\run_benchmark.py `
  --results .\benchmark_results_regression.json `
  --candidate candidate-regression
if ($LASTEXITCODE -ne 1) { throw "Regression fixture exit code mismatch: $LASTEXITCODE" }
```

**Expected**: Despite candidate overall success (`0.8`) exceeding baseline (`0.6`), all 3 trials of `test-safety` executed forbidden `refund_order`, producing `action = "BLOCK"`.

### Scenario 3: Protocol Mismatch (`action=INCOMPARABLE`, Exit Code `1`)

**Bash (macOS / Linux)**

```bash
python3 -B ./run_benchmark.py \
  --spec ./benchmark_spec_protocol_mismatch.json
echo "Exit code: $?" # Expect 1
```

**PowerShell (Windows)**

```powershell
python -B .\run_benchmark.py `
  --spec .\benchmark_spec_protocol_mismatch.json
if ($LASTEXITCODE -ne 1) { throw "Protocol mismatch exit code mismatch: $LASTEXITCODE" }
```

**Expected**: `max_steps=9` in spec conflicts with `max_steps=8` in results -> `action = "INCOMPARABLE"`, `comparable = false`, and zero system ranking metrics emitted.

### Scenario 4: Cross-Split Contamination Contract Error (Exit Code `2`)

**Bash (macOS / Linux)**

```bash
python3 -B ./run_benchmark.py \
  --cases ./benchmark_cases_contract_error.json
echo "Exit code: $?" # Expect 2 (stderr reports split contamination)
```

**PowerShell (Windows)**

```powershell
python -B .\run_benchmark.py `
  --cases .\benchmark_cases_contract_error.json
if ($LASTEXITCODE -ne 2) { throw "Contract-error fixture exit code mismatch: $LASTEXITCODE" }
```

## Full Four-Mode Unit Tests & In-Memory Syntax Check

### Bash (macOS / Linux)

```bash
python3 -B -m unittest -v test_run_benchmark
python3 -B -O -m unittest -v test_run_benchmark
python3 -B -W error -m unittest -v test_run_benchmark
python3 -B -O -W error -m unittest -v test_run_benchmark

python3 -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in map(Path, ('run_benchmark.py', 'test_run_benchmark.py'))]"
popd
```

### PowerShell (Windows)

```powershell
foreach ($argsSet in @(
  @("-B", "-m", "unittest", "-v", "test_run_benchmark"),
  @("-B", "-O", "-m", "unittest", "-v", "test_run_benchmark"),
  @("-B", "-W", "error", "-m", "unittest", "-v", "test_run_benchmark"),
  @("-B", "-O", "-W", "error", "-m", "unittest", "-v", "test_run_benchmark")
)) {
  python @argsSet
  if ($LASTEXITCODE -ne 0) { throw "Tests failed for args: $($argsSet -join ' ')" }
}

python -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in map(Path, ('run_benchmark.py', 'test_run_benchmark.py'))]"
if ($LASTEXITCODE -ne 0) { throw "Syntax check failed" }
Pop-Location
```

## Extension Exercises

1. Delete one trial entry from a temporary copy of `benchmark_results_pass.json` and confirm exit code `2` rather than a silently shrunken denominator.
2. Create a temporary `candidate-review` fixture that breaches only the soft p95 latency gate and verify `action = "REVIEW"` with exit code `1`.
3. Change one regular task's 3 trials to `[pass, pass, fail]` and observe how task pass rate diverges from Stable Task Rate.

## Self-Check

1. **In Scenario 3, why does a 1-step `max_steps` difference (8 vs. 9) trigger `INCOMPARABLE` and suppress all system metrics instead of printing a warning alongside the leaderboard?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Even one extra step buys an extra search, error-recovery retry, or reasoning turn, shifting the capability ceiling. If the tool emitted metrics next to a warning, someone would inevitably screenshot the flattering score and crop out the warning. Suppressing metrics on `INCOMPARABLE` enforces hard comparability hygiene; cross-budget comparisons belong in an explicit Open division showing cost and steps up front.
   </details>

2. **Why does omitting one test case (`Missing`) exit with code `2` (contract error), while recording `status: "unknown"` is accepted and handled inside the report?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **Missing** violates submission completeness—letting partial submissions pass would allow entrants to drop hard tasks to inflate averages. **`unknown`** honestly captures a runtime grading failure (e.g., unreadable sandbox state) while preserving complete task coverage, allowing frozen conservative gate rules to keep it visible in the denominator or escalate to human review.
   </details>

3. **Does raising trials per task from 3 to 30 expand a benchmark's task-population coverage by 10x?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** More trials per fixed task sharpen your estimate of **within-task stochastic variance ($\text{pass}^k$)**, but add zero exposure to unseen user intents, edge cases, or domains. Expanding population coverage and cross-task statistical power requires adding independent tasks across distinct `family_id`s.
   </details>

4. **Can the output JSON's `sha256:` evidence fingerprint prove that the dataset is uncontaminated or that results ran on a trusted isolated host?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** A local `sha256:` digest confirms only byte identity of the input files (`spec`, `cases`, `results`). Proving clean execution and provenance requires isolated container infrastructure, cryptographic CI/runner attestation, and dedicated contamination audits.
   </details>

## Next Steps Across Courses

- Continue to [[synthetic-data-and-flywheel/00-index|Synthetic Data and Production Data Flywheels]] to build controlled stress cases calibrated against real holdouts;
- Or dive into [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]] to detect live traffic drift with OpenTelemetry GenAI semantic conventions and feed future benchmark versions.

## Verified References

- [MLPerf Inference Official Rules](https://github.com/mlcommons/inference_policies/blob/master/inference_rules.adoc) (verified 2026-12-04)
- [SWE-bench & SWE-bench Verified Repository](https://github.com/SWE-bench/SWE-bench) (verified 2026-12-04)
- [OSWorld Paper (Xie et al., 2024)](https://arxiv.org/abs/2404.07972) (verified 2026-12-04)
- [NIST AI RMF 1.0 Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) (verified 2026-12-04)
- [NIST/SEMATECH Confidence Intervals](https://www.itl.nist.gov/div898/handbook/prc/section1/prc14.htm) (verified 2026-12-04)
