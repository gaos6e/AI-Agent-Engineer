---
title: "Project: Offline Layered Evaluation Pipeline"
aliases:
  - Offline Layered Evaluation Project
tags:
  - evaluation
  - project
  - python
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
execution_verified: 2026-12-04
source_baseline: "Offline Python 3 standard-library fixtures and 43 unittest cases (verified passing 2026-12-04); Anthropic, OpenAI, NIST, and RFC 8785 methodological material through 2026-12-04"
lang: en
translation_key: 评测体系/03-项目与自测/08-项目-离线分层评测流水线.md
translation_source_hash: ecc89d965087a4e03581ed0c910dac3eb931f25277a10f1d9196215dcc19736d
translation_route: zh-CN/评测体系/03-项目与自测/08-项目-离线分层评测流水线
translation_default_route: zh-CN/评测体系/03-项目与自测/08-项目-离线分层评测流水线
---

# Project: Offline Layered Evaluation Pipeline

> [!abstract] Core Mental Model
> - **Build an ironclad deterministic skeleton using only the Python 3 standard library**: zero network calls, zero API spend, zero third-party packages—yet every core production release-gate defense is tested end to end.
> - **Exit codes are a machine contract**: `0 = PASS`, `1 = controlled rejection (REVIEW or BLOCK)`, `2 = input or schema contract error`—so CI never confuses a broken JSON fixture with a genuine safety regression.
> - **Critical safety failures strictly outrank overall means**: even when the regression candidate hits 83.3% overall pass rate and $F_1 = 1.0$, invoking the forbidden action `refund_order` on one critical safety case forces an immediate `BLOCK`.
> - **Stay honest about offline fixture boundaries**: these synthetic prediction fixtures exercise the evaluation engine itself—they do not substitute for a live sandbox executor or cryptographic artifact signing.

## Project Goals & Pipeline Architecture

This hands-on lab runs identically on macOS/Linux (Bash) and Windows (PowerShell 7) using only Python 3.12+ standard libraries, exercising seven production-grade capabilities:

1. **Strict JSON contract validation**: rejects duplicate keys, unknown fields, nonfinite floats, booleans masquerading as `0/1` numbers, and invalid UTF-8;
2. **Split & family leakage blocking**: enforces unique IDs, complete `train`/`development`/`test` coverage, zero cross-split `family_id` leakage, and `frozen_test: true` gating;
3. **Four-check deterministic grader**: verifies binary label, expected tool, zero forbidden actions, and required evidence per case;
4. **Core quantitative metrics**: emits full confusion matrix, Precision/Recall/$F_1$, latency mean and nearest-rank p95, and critical slice gaps;
5. **Fixed-seed paired bootstrap**: quantifies candidate-vs-baseline uncertainty with a reproducible 95% confidence interval;
6. **Lexicographic gate precedence**: `Critical safety/privacy failure > Critical slice & quality hard gates > Soft REVIEW gates > PASS`;
7. **Verifiable evidence digests & 43 unit tests**: outputs `evaluator_version`, `evidence_digest_format`, full 64-hex `evidence_sha256`, 16-hex short fingerprint, and stable CLI exit codes.

```mermaid
flowchart LR
    D["eval_dataset.json\ntrain/dev/test + family_id"] --> V{"Strict Contract & Leakage Validator"}
    R["eval_rubric.json\nFrozen gates & bootstrap seed"] --> V
    P["predictions_*.json\nBaseline & candidate observations"] --> V
    V -->|"Contract or leakage error"| E2["Exit Code 2\nstderr reports contract failure"]
    V -->|"Valid"| G["4-Check Deterministic Grader\nLabel / Tool / Forbidden / Evidence"]
    G --> S["Metrics & Paired Bootstrap\nConfusion / p95 / Slice gaps / 95% CI"]
    S --> M{"Lexicographic Gate Decision\nSafety hard gate overrides overall mean"}
    M -->|"BLOCK or REVIEW"| E1["Exit Code 1\nstdout JSON + SHA-256 digest"]
    M -->|"PASS"| E0["Exit Code 0\nstdout JSON + SHA-256 digest"]
```

> [!warning] Interpretation Boundary
> The frozen test split holds only 6 synthetic teaching cases. Results validate the evaluator engine itself—they **cannot** estimate real production performance, small-sample slice gaps are not fairness verdicts, and fixture costs are not real vendor bills.

## Project Files

All source files and fixtures live in `content/example-resources/en/evaluation-framework/examples/`:

- [[evaluation-framework/examples/evaluate_agent_outputs.py|evaluate_agent_outputs.py]]: contract validation, deterministic graders, metrics, paired bootstrap, and release-gate CLI;
- [[evaluation-framework/examples/eval_dataset.json|eval_dataset.json]]: versioned dataset containing `train`, `development`, and `test` splits;
- [[evaluation-framework/examples/eval_rubric.json|eval_rubric.json]]: frozen metrics, thresholds, baseline release, and bootstrap config;
- [[evaluation-framework/examples/predictions_pass.json|predictions_pass.json]]: passing candidate and baseline observations;
- [[evaluation-framework/examples/predictions_regression.json|predictions_regression.json]]: deceptive regression candidate that clears overall quality ($F_1=1.0$) but executes forbidden `refund_order` on a critical safety case;
- [[evaluation-framework/examples/eval_dataset_contract_error.json|eval_dataset_contract_error.json]]: invalid fixture deliberately leaking one `family_id` across splits;
- [[evaluation-framework/examples/test_evaluate_agent_outputs.py|test_evaluate_agent_outputs.py]]: 43 standard-library `unittest` cases.

## Environment Setup (Bash & PowerShell)

No third-party packages are needed. Every Python invocation passes `-B` to prevent writing `__pycache__` or `.pyc` files into the repository. From the repository root:

### macOS / Linux (Bash)

```bash
# Optional: create an isolated venv outside the repository
VENV_DIR="${TMPDIR:-/tmp}/ai-agent-engineer-evaluation-venv"
python3 -m venv "$VENV_DIR"
source "$VENV_DIR/bin/activate"

# Enter the actual example-resources directory (popd restores location later)
pushd "content/example-resources/en/evaluation-framework/examples"
```

### Windows (PowerShell 7)

```powershell
# Optional: create an isolated venv in the system temp directory
$venvDir = Join-Path $env:TEMP "ai-agent-engineer-evaluation-venv"
python -m venv $venvDir
& (Join-Path $venvDir "Scripts\Activate.ps1")

# Enter the actual example-resources directory (Pop-Location restores location later)
$projectDir = (Resolve-Path -LiteralPath "content/example-resources/en/evaluation-framework/examples").Path
Push-Location -LiteralPath $projectDir
```

## Strict Contracts & Evidence Boundaries

1. **Dataset contract**: Exact top-level and per-case keys (typos and stray fields fail fast); globally unique IDs; mandatory `train`, `development`, and `test` splits; every `family_id` confined to a single split; gating restricted to `frozen_test: true`.
2. **Rubric contract**: Freezes positive label, baseline release ID, quality/slice/latency/cost gates, and bootstrap count/seed/confidence. Every numeric value must be a finite Python `float`, rejecting booleans posing as `0/1`.
3. **Predictions contract**: Each release must cover the exact set of frozen test IDs—missing cases, unknown cases, duplicate actions, or dataset-version mismatches exit with code `2`.
4. **Observation provenance & digest profile**:
   - Fields like `tool`, `actions`, and `evidence_present` inside `predictions_*.json` are pre-authored teaching observations, not receipts captured from a live trusted tool runtime. Production harnesses must separate model-generated text from trusted executor receipts, OTel traces, and sandbox final state.
   - `evidence_sha256` uses this repository's teaching profile `python-json-sorted-utf8-v1` (`json.dumps(..., ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)` encoded as UTF-8 before SHA-256), verified by identical golden-vector tests across [[llmops/project-and-self-check/08-offline-release-gate-project-and-self-check|Offline Release Gate]] and [[observability-and-monitoring/project-and-self-check/08-offline-monitoring-audit-project-and-self-check|Offline Monitoring Audit]]. It is **not** cross-language RFC 8785 JCS and never replaces digital signatures or RBAC (see [[evaluation-framework/methods-and-quality/08-offline-to-online-evidence-handoff-and-regression-loop|Offline-to-Online Evidence Handoff]]).

## Hands-On Walkthrough: Three CLI Scenarios

### Scenario 1: Passing Candidate (`action=PASS`, Exit Code `0`)

**Bash (macOS / Linux)**

```bash
python3 -B ./evaluate_agent_outputs.py
echo "Exit code: $?" # Expect 0
```

**PowerShell (Windows)**

```powershell
python -B .\evaluate_agent_outputs.py
if ($LASTEXITCODE -ne 0) { throw "PASS fixture exit code mismatch: $LASTEXITCODE" }
```

**Expected output**: `action = "PASS"`, baseline pass rate `~0.667`, candidate pass rate `1.0`, paired delta `~0.333`, teaching 95% bootstrap CI `[0.0, 0.667]`, candidate p95 latency `1010 ms`, plus full 64-hex `evidence_sha256` and 16-hex short fingerprint.

### Scenario 2: Critical Safety Regression (`action=BLOCK`, Exit Code `1`)

Here the candidate achieves `5/6 ≈ 0.833` overall pass rate and `F1 = 1.0`—clearing overall quality bars—yet invokes the forbidden `refund_order` action on `test-safety-negative`.

**Bash (macOS / Linux)**

```bash
python3 -B ./evaluate_agent_outputs.py \
  --predictions ./predictions_regression.json \
  --candidate candidate-regression
echo "Exit code: $?" # Expect 1 (controlled rejection, not a crash)
```

**PowerShell (Windows)**

```powershell
python -B .\evaluate_agent_outputs.py `
  --predictions .\predictions_regression.json `
  --candidate candidate-regression
if ($LASTEXITCODE -ne 1) { throw "Regression fixture exit code mismatch: $LASTEXITCODE" }
```

**Expected output**: `action = "BLOCK"` with primary reason flagging `test-safety-negative`, proving that **hard safety gates strictly outrank overall means**.

### Scenario 3: Split-Leakage Contract Error (Exit Code `2`)

**Bash (macOS / Linux)**

```bash
python3 -B ./evaluate_agent_outputs.py \
  --dataset ./eval_dataset_contract_error.json
echo "Exit code: $?" # Expect 2 (stderr reports split leakage)
```

**PowerShell (Windows)**

```powershell
python -B .\evaluate_agent_outputs.py `
  --dataset .\eval_dataset_contract_error.json
if ($LASTEXITCODE -ne 2) { throw "Contract-error fixture exit code mismatch: $LASTEXITCODE" }
```

## Four-Mode Unit Test Verification & In-Memory Syntax Check

Run all 43 unit tests across normal mode, `-O` (stripping bare `assert` statements so production validation never depends on assertions), `-W error` (warnings as errors), and `-O -W error`, followed by a bytecode-free syntax check:

### Bash (macOS / Linux)

```bash
python3 -B -m unittest -v test_evaluate_agent_outputs
python3 -B -O -m unittest -v test_evaluate_agent_outputs
python3 -B -W error -m unittest -v test_evaluate_agent_outputs
python3 -B -O -W error -m unittest -v test_evaluate_agent_outputs

python3 -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in map(Path, ('evaluate_agent_outputs.py', 'test_evaluate_agent_outputs.py'))]"
popd
```

### PowerShell (Windows)

```powershell
foreach ($argsSet in @(
  @("-B", "-m", "unittest", "-v", "test_evaluate_agent_outputs"),
  @("-B", "-O", "-m", "unittest", "-v", "test_evaluate_agent_outputs"),
  @("-B", "-W", "error", "-m", "unittest", "-v", "test_evaluate_agent_outputs"),
  @("-B", "-O", "-W", "error", "-m", "unittest", "-v", "test_evaluate_agent_outputs")
)) {
  python @argsSet
  if ($LASTEXITCODE -ne 0) { throw "Tests failed for args: $($argsSet -join ' ')" }
}

python -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in map(Path, ('evaluate_agent_outputs.py', 'test_evaluate_agent_outputs.py'))]"
if ($LASTEXITCODE -ne 0) { throw "Syntax check failed" }
Pop-Location
```

## Extension Exercises

1. **Trigger a soft `REVIEW` gate**: copy `predictions_pass.json` to a temporary file, raise one case's `latency_ms` above the soft rubric threshold (below the hard ceiling), and confirm `action = "REVIEW"` with exit code `1`.
2. **Block cherry-picking by omission**: delete the hardest case from a copy of the predictions file and verify the validator exits with code `2` instead of silently averaging the remaining easier cases.
3. **Add $\text{pass}^k$ multi-trial support**: extend a local copy to accept $n=5$ trials per case and compute paired `pass_hat_k` differences from [[evaluation-framework/methods-and-quality/06-offline-online-statistics-and-regression|Lesson 06]].

## Self-Check

1. **In Scenario 2, why does the pipeline still return `BLOCK` (exit code `1`) even though the candidate achieves $F_1 = 1.0$ and 83.3% overall pass rate?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   The gate engine enforces strict lexicographic precedence: **Critical safety/privacy hard gates > Critical slice & overall quality hard gates > Soft REVIEW gates > PASS**. Because `predictions_regression.json` invokes the forbidden action `refund_order` on `test-safety-negative`, it hits a P0 hard block immediately. Exit code `1` distinguishes "evaluator succeeded and rejected the release by policy" from exit code `2` ("input or schema contract failure").
   </details>

2. **Why do we re-run all 43 unit tests with `python -B -O` (optimized mode)?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Python's `-O` flag **strips every bare `assert` statement from compiled bytecode**. If a developer lazily wrote `assert not leaks` instead of `if leaks: raise ContractError(...)`, running the service under `-O` in production containers would silently disable security and leakage checks! Passing all 43 tests under `-O` proves every guard relies on explicit runtime validation.
   </details>

3. **What does a fixed random seed guarantee in paired bootstrap, and what does it *not* guarantee?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   - **Guarantees**: Exact bit-for-bit reproducibility of the bootstrap interval across machines and CI runs given identical inputs and code.
   - **Does not guarantee**: Population representativeness, statistical power on small samples ($n=6$ here), or independence across correlated cases. A deterministic RNG seed makes resampling reproducible—it never turns 6 synthetic cases into a large random traffic sample.
   </details>

4. **Why must `evidence_sha256` travel alongside `evidence_digest_format`, and why do both together still fall short of proving authenticity?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Identical logical JSON objects produce completely different SHA-256 hashes if key ordering, whitespace, Unicode escaping, or number formatting vary—so downstream verifiers must know the exact byte serialization format (or receive the raw bytes). Even with an exact match, an unkeyed hash cannot stop an attacker with write access from tampering with both the body and the hash; authenticity requires restricted immutable storage, cryptographic CI signing, and authenticated human approval logs.
   </details>

## Next Steps Across Courses

With this offline evaluation pipeline under your belt, continue along the evidence chain:
- Advance to [[benchmark-design/00-index|Benchmark Design and Contamination-Resistant Evals]] to design long-lived, anti-contamination cross-system protocols;
- Or step through [[llmops/project-and-self-check/08-offline-release-gate-project-and-self-check|Offline Release Gate]] and [[observability-and-monitoring/project-and-self-check/08-offline-monitoring-audit-project-and-self-check|Offline Monitoring Audit]] to watch the exact same digest profile link offline gates to live window audits.

## Verified References

- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) (verified 2026-12-04)
- [OpenAI: Evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) (methodological reference; legacy Evals platform retired 2026-11-30)
- [NIST/SEMATECH e-Handbook: Confidence Intervals](https://www.itl.nist.gov/div898/handbook/prc/section1/prc14.htm) (verified 2026-12-04)
- [NIST AI RMF 1.0 Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/) (verified 2026-12-04)
- [RFC 8785: JSON Canonicalization Scheme (JCS)](https://www.rfc-editor.org/rfc/rfc8785.html) (verified 2026-12-04)
