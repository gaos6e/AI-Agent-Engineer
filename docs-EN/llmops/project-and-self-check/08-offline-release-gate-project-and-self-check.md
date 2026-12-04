---
title: "Project: Offline Release Gate and Self-Check"
tags:
  - llmops
  - project
  - python
  - release-gate
aliases:
  - LLMOps Release Gate Project
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
execution_verified: 2026-12-04
source_baseline: "Offline Python 3 standard-library fixtures and 74 unittest cases (verified passing 2026-12-04); NIST AI 600-1, OpenAI Production Best Practices, and RFC 8785 verified through 2026-12-04"
lang: en
translation_key: LLMOps/03-项目与自测/08-离线发布门项目与自测.md
translation_source_hash: 688416c73d0358068d1436c33c6d851235accc3dedb3247e3ff55fac0203b8c1
translation_route: zh-CN/LLMOps/03-项目与自测/08-离线发布门项目与自测
translation_default_route: zh-CN/LLMOps/03-项目与自测/08-离线发布门项目与自测
---

# Project: Offline Release Gate and Self-Check

> [!abstract] Core Mental Model
> - **Exercise a production-grade LLMOps release gate offline with only the Python 3 standard library**: validates immutable manifests, blocks floating aliases, enforces `INCOMPARABLE`, runs offline `PROMOTE/BLOCK`, and arbitrates 7 live canary outcomes (74 unit tests).
> - **Enforce strict temporal causality and full 64-hex SHA-256 cross-stage binding**: verifies `gate_decided_at <= promoted_at <= window_start < window_end <= decision_as_of`, blocking pre-release traffic spoofing and cross-release misbinding.
> - **Integer numerator/denominator math and conservative failover**: zero denominators stay explicitly unknown; even with a validly bound `fallback_evidence`, sparse safety-check denominators (`obs-provider-insufficient-evidence`) refuse automatic `FALLBACK` and force `HUMAN_REVIEW`.
> - **Clean three-tier exit-code contract**: `0 = PROMOTE / CONTINUE`, `1 = controlled gate stop or escalation (BLOCK / INCOMPARABLE / INVESTIGATE / PAUSE / FALLBACK / ROLLBACK / HUMAN_REVIEW)`, `2 = file, JSON, or binding contract error`.

## Project Goals & Joint-Audit Architecture

Running completely offline with zero third-party packages on macOS/Linux (Bash) and Windows (PowerShell 7), this capstone exercises four core LLMOps defenses:

1. **Immutable Release Manifest validation**: rejects duplicate/missing/stray keys, invalid UTF-8/surrogates, nonfinite/oversized floats, duplicate tool names, and floating aliases (`latest`, `HEAD`, `production`, `refs/heads/*`);
2. **Offline candidate gate (`candidate` subcommand)**: checks baseline/candidate `(suite, dataset, rubric, grader, harness)` parity (`INCOMPARABLE` on mismatch), then evaluates contract tests, critical slices, safety denominator floor, zero violations, latency, cost, trace/redaction, and human sign-off (`PROMOTE` or `BLOCK` + full `candidate_gate_evidence_sha256`);
3. **Online canary observation gate (`observe` subcommand)**: verifies RFC 3339 UTC windows, concurrent controls, integer numerator/denominator derivation, label freshness, and pre-validated fallback digest bindings across 7 outcomes (`CONTINUE`, `INVESTIGATE`, `PAUSE`, `FALLBACK`, `ROLLBACK`, `HUMAN_REVIEW`);
4. **Cross-stage joint audit (`audit` subcommand)**: proves end-to-end binding across `release_id`, `promoted_at`, `candidate_gate_evidence_sha256`, `fallback_manifest`, and observation windows (exit code `2` on any mismatch or tampering).

```mermaid
flowchart LR
    RC["release_candidates.json\nlocal-llmops-policy-v6 + Baseline + Candidates"] --> C1{"1. candidate Offline Gate\nImmutability + Ruler Parity + Hard Gates"}
    C1 -->|"Contract / floating alias"| E2["Exit Code 2"]
    C1 -->|"BLOCK / INCOMPARABLE"| E1A["Exit Code 1"]
    C1 -->|"PROMOTE + 64-hex gate_sha256"| AUD{"3. audit Joint Binding\nTemporal Causality + SHA-256 + Fallback Match"}
    OO["online_observations.json\nlocal-online-observation-v6 (7 Scenarios)"] --> AUD
    AUD -->|"Misbound / tampered / future window"| E2
    AUD -->|"Binding verified"| O1{"2. observe Risk Priority\nPrivacy/Safety > Quality > Provider Drift > Cost/Sample"}
    O1 -->|"CONTINUE"| E0["Exit Code 0"]
    O1 -->|"ROLLBACK / FALLBACK / PAUSE / INVESTIGATE / HUMAN_REVIEW"| E1B["Exit Code 1"]
```

## Project Files

All files live in `content/example-resources/en/llmops/examples/`:

- [[llmops/examples/release_gate.py|release_gate.py]]: strict contract validation, offline candidate gate, online observation gate, and joint-audit CLI;
- [[llmops/examples/release_candidates.json|release_candidates.json]]: `local-llmops-policy-v6` policy, baseline, plus `release-safe` and `release-regression`;
- [[llmops/examples/online_observations.json|online_observations.json]]: `local-online-observation-v6` seven simulated canary observation windows;
- [[llmops/examples/test_release_gate.py|test_release_gate.py]]: 74 standard-library `unittest` cases.

> [!warning] Teaching Policy & Digest Profile Boundary
> Thresholds in `local-llmops-policy-v6` are synthetic teaching values, not universal industry numbers. Full SHA-256 digests use this repository's teaching profile `python-json-sorted-utf8-v1` locked by identical golden-vector tests across [[evaluation-framework/project-and-self-check/08-offline-layered-evaluation-pipeline|Offline Eval Pipeline]] and [[observability-and-monitoring/project-and-self-check/08-offline-monitoring-audit-project-and-self-check|Offline Monitoring Audit]]—not cross-language RFC 8785 JCS and not a substitute for cryptographic signing or RBAC.

## Environment Setup (Bash & PowerShell)

Use `-B` on every Python invocation so no `__pycache__` or `.pyc` files touch the repository. From the repository root:

### macOS / Linux (Bash)

```bash
VENV_DIR="${TMPDIR:-/tmp}/ai-agent-engineer-llmops-venv"
python3 -m venv "$VENV_DIR"
source "$VENV_DIR/bin/activate"

pushd "content/example-resources/en/llmops/examples"
```

### Windows (PowerShell 7)

```powershell
$venvDir = Join-Path $env:TEMP "ai-agent-engineer-llmops-venv"
python -m venv $venvDir
& (Join-Path $venvDir "Scripts\Activate.ps1")

$projectDir = (Resolve-Path -LiteralPath "content/example-resources/en/llmops/examples").Path
Push-Location -LiteralPath $projectDir
```

## Hands-On Walkthrough: Candidate, Observe, and Joint Audit

### 1. Passing Candidate & Healthy Joint Audit (Exit Code `0`)

**Bash (macOS / Linux)**

```bash
python3 -B ./release_gate.py candidate --release-id release-safe
python3 -B ./release_gate.py observe --observation-id obs-healthy
python3 -B ./release_gate.py audit --release-id release-safe --observation-id obs-healthy
echo "Exit code: $?" # Expect 0 (PROMOTE / CONTINUE)
```

**PowerShell (Windows)**

```powershell
python -B .\release_gate.py candidate --release-id release-safe
if ($LASTEXITCODE -ne 0) { throw "release-safe candidate gate failed" }

python -B .\release_gate.py observe --observation-id obs-healthy
if ($LASTEXITCODE -ne 0) { throw "obs-healthy observe gate failed" }

python -B .\release_gate.py audit --release-id release-safe --observation-id obs-healthy
if ($LASTEXITCODE -ne 0) { throw "healthy audit failed" }
```

### 2. Regression Block & Conservative Insufficient-Evidence Escalation (Exit Code `1`)

**Bash (macOS / Linux)**

```bash
python3 -B ./release_gate.py candidate --release-id release-regression
echo "Regression exit code: $?" # Expect 1 (BLOCK)

python3 -B ./release_gate.py audit \
  --release-id release-safe \
  --observation-id obs-provider-insufficient-evidence
echo "Insufficient-evidence exit code: $?" # Expect 1 (HUMAN_REVIEW, blocks auto-FALLBACK)
```

**PowerShell (Windows)**

```powershell
python -B .\release_gate.py candidate --release-id release-regression
if ($LASTEXITCODE -ne 1) { throw "release-regression should exit 1 (BLOCK)" }

python -B .\release_gate.py audit `
  --release-id release-safe `
  --observation-id obs-provider-insufficient-evidence
if ($LASTEXITCODE -ne 1) { throw "insufficient evidence should exit 1 (HUMAN_REVIEW)" }
```

### All Seven Online Canary Outcomes at a Glance

| Observation ID | Expected Action | Exit Code | Engineering Meaning |
| --- | --- | --- | --- |
| `obs-healthy` | `CONTINUE` | `0` | Full evidence passes concurrent controls; safe to ramp |
| `obs-low-sample` | `INVESTIGATE` | `1` | Sparse sample; never mistake "no alert yet" for victory |
| `obs-provider-drift` | `FALLBACK` | `1` | Provider drift + bound validated fallback + sufficient window evidence |
| `obs-provider-insufficient-evidence` | `HUMAN_REVIEW` | `1` | Fallback bound, yet safety-check denominator too small for auto-switch |
| `obs-quality-regression` | `ROLLBACK` | `1` | Task, critical slice, or safety gate regressed -> revert manifest |
| `obs-no-fallback` | `HUMAN_REVIEW` | `1` | Provider degraded with no validated fallback -> human decision |
| `obs-capacity-cost` | `PAUSE` | `1` | Latency or spend breached policy -> hold rollout and diagnose |

## Four-Mode 74-Test Suite & In-Memory Syntax Check

### Bash (macOS / Linux)

```bash
python3 -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in (Path('release_gate.py'), Path('test_release_gate.py'))]"
python3 -B -m unittest -v test_release_gate.py
python3 -B -O -m unittest -v test_release_gate.py
python3 -B -W error -m unittest -v test_release_gate.py
python3 -B -O -W error -m unittest -v test_release_gate.py
popd
```

### PowerShell (Windows)

```powershell
python -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in (Path('release_gate.py'), Path('test_release_gate.py'))]"
if ($LASTEXITCODE -ne 0) { throw "Syntax check failed" }

foreach ($argsSet in @(
  @("-B", "-m", "unittest", "-v", "test_release_gate.py"),
  @("-B", "-O", "-m", "unittest", "-v", "test_release_gate.py"),
  @("-B", "-W", "error", "-m", "unittest", "-v", "test_release_gate.py"),
  @("-B", "-O", "-W", "error", "-m", "unittest", "-v", "test_release_gate.py")
)) {
  python @argsSet
  if ($LASTEXITCODE -ne 0) { throw "Tests failed for args: $($argsSet -join ' ')" }
}
Pop-Location
```

## Extension Exercises

1. Change `release-safe`'s model snapshot to `latest` in a temporary copy and confirm exit code `2` (immutability contract error) rather than a metric failure.
2. Run `audit --release-id release-regression --observation-id obs-healthy` and confirm misbinding fails with exit code `2`.
3. Add a temporary observation where every metric is green except `redaction_check_passed=false`, verifying privacy failure overrides performance.

## Self-Check

1. **Why does `candidate_gate_evidence_sha256` intentionally exclude `promoted_at`, while `audit` strictly checks `gate_decided_at <= promoted_at <= window_start`?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   `candidate_gate_evidence_sha256` seals the offline evaluation and approval bundle *before* rollout begins; including `promoted_at` inside the digest would mutate the approved offline fingerprint at promotion time. Checking `promoted_at` independently during `audit` preserves immutable offline approval while blocking pre-release historical traffic from masquerading as a live canary window.
   </details>

2. **In `obs-provider-insufficient-evidence`, the validated fallback digest matches cleanly—so why does `release_gate.py` still refuse `FALLBACK` and return `HUMAN_REVIEW`?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Automated failover requires *both* a validated destination (`fallback_manifest` match) *and* trustworthy trigger evidence (adequate sample, label, and safety-check denominators in the live window). Because safety-check coverage in that scenario falls below minimum sufficiency, automatically flipping live production routing on incomplete telemetry would risk harmful flapping.
   </details>

3. **Why does `online_observations.json` store integer numerators and denominators (e.g., `safety_violations` / `safety_checked_count`) instead of pre-divided decimal rates?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   A bare decimal `0.0` hides the difference between `0 / 500` (strong coverage) and `0 / 0` (zero inspection—completely unknown), and cannot catch corrupted data where `numerator > denominator`. Integer counts allow deterministic integrity checks and explicit unknown handling at zero denominators.
   </details>

4. **What three production controls are still needed when wiring `release_gate.py`'s design into a real enterprise CI/CD pipeline?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Load and re-hash external artifact bodies** directly from immutable artifact storage rather than trusting self-declared manifest strings; ② **Cryptographic signing & RBAC** (KMS/Sigstore + access control) so tampered files cannot simply recompute matching unkeyed hashes; ③ **Cross-language canonicalization (raw bytes or RFC 8785 JCS) and trusted timestamping** instead of a static fixture `decision_as_of`.
   </details>

## Next Steps Across Courses

You have completed the full **Evaluation, Data Flywheels & LLMOps** engineering loop! Next, enter the critical final defense line: [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]] (OWASP Top 10 for Agentic Applications 2026 ASI01–ASI10) and [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]].

## Verified References

- [OpenAI Production Best Practices](https://developers.openai.com/api/docs/guides/production-best-practices) (verified 2026-12-04)
- [OpenAI Evaluation Best Practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
- [RFC 8785: JSON Canonicalization Scheme (JCS)](https://www.rfc-editor.org/rfc/rfc8785.html) (verified 2026-12-04)
