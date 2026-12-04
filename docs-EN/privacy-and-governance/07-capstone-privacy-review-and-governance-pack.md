---
title: "Capstone Project: Offline Privacy Design Review and AI Governance Compliance Pack Verification"
tags:
  - AI-Agent-Engineer
  - capstone
  - privacy-review
  - governance-pack
  - testing
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 隐私工程与AI治理/07-综合实战：离线隐私评审与AI治理合规包验证.md
translation_source_hash: 4e66d0e6f2866527e4a3f8d35153f84da77c2dd544900c262188d56edd3cf3f4
translation_route: zh-CN/隐私工程与AI治理/07-综合实战：离线隐私评审与AI治理合规包验证
translation_default_route: zh-CN/隐私工程与AI治理/07-综合实战：离线隐私评审与AI治理合规包验证
---

# Capstone Project: Offline Privacy Design Review and AI Governance Compliance Pack Verification

> [!abstract] Core Mental Model
> - **Privacy reviews and AI governance only hold under delivery pressure when encoded as deterministic CI gates**: this capstone pulls Lessons 01–06 together through two zero-dependency Python standard-library suites backed by **149 automated unit tests**.
> - **`privacy_review` demonstrates Privacy Design-as-Code**: declare fields, data flows, trust models, DP ledgers, and retention scopes inside a closed JSON contract, automatically flagging all 12 classic flaws (`PR-001` through `PR-012`) while issuing a fingerprinted `PASS` on hardened MPC + DP designs.
> - **`governance_pack` demonstrates Governance-as-Code**: deterministically derive the System Register, risk tiering, RACI decision rights, version-bound sandbox approval, change triggers, monitoring, incident, and retirement plans from one source scenario—verified against tampering and secret leaks via `validate_pack()`.
> - **Explicit limitation statements are a hallmark of serious compliance engineering**: both tools clearly note that synthetic metadata reviews are neither legal advice nor runtime cryptographic verification.

## 1. Capstone Architecture: Two Offline Compliance Suites

```mermaid
flowchart LR
    subgraph SuiteA["Suite A: Offline Privacy Design Reviewer (privacy_review)"]
        Scen["Scenario JSON (vulnerable / hardened / contract_error)"]
        Rev["privacy_review.py (12 Rules PR-001..PR-012 + Exact Decimal DP Ledger)"]
        OutA["Result: PASS (exit 0) | BLOCK/REVIEW (exit 1) | ContractError (exit 2) + evidence_fingerprint"]
    end

    subgraph SuiteB["Suite B: AI Governance Compliance Pack (governance_pack)"]
        Sys["Synthetic System GOV-EX-001 (advisory_draft_only / sandbox_proposal)"]
        Packer["governance_pack.py (build_pack + validate_pack + Zero-Secret Check)"]
        OutB["Result: Fingerprinted Governance Pack JSON Bound to scenario_sha256 & Expiry"]
    end

    Scen --> Rev --> OutA
    Sys --> Packer --> OutB
    OutA -.->|"Privacy review fingerprint feeds independent privacy sign-off"| ProdGate["Enterprise AI Release & Audit Gate"]
    OutB -.->|"System Card / RACI / versioned approval / kill-switch & retirement archive"| ProdGate
```

### Bundled Files and Test Inventory

| Module | File Link | Responsibility |
| --- | --- | --- |
| Offline Privacy Reviewer | [[privacy-and-governance/examples/privacy_review/privacy_review.py\|privacy_review.py]] | Closed contract validator, 12 threat rules (`PR-001`..`PR-012`), `Decimal` DP ledger, SHA-256 evidence fingerprint |
| Three Scenario Fixtures | [[privacy-and-governance/examples/privacy_review/privacy_scenario_vulnerable.json\|privacy_scenario_vulnerable.json]] (all 12 findings, `BLOCK`), [[privacy-and-governance/examples/privacy_review/privacy_scenario_hardened.json\|privacy_scenario_hardened.json]] (MPC+DP hardened, `PASS`), [[privacy-and-governance/examples/privacy_review/privacy_scenario_contract_error.json\|privacy_scenario_contract_error.json]] (`ContractError`) | Exercises all three CLI exit codes (`0` / `1` / `2`) |
| Privacy Reviewer Tests | [[privacy-and-governance/examples/privacy_review/test_privacy_review.py\|test_privacy_review.py]] | **76 unit tests** (every rule, protocol cross-checks, DP budget math, malformed JSON) |
| Governance Pack Engine | [[privacy-and-governance/examples/governance_pack/governance_pack.py\|governance_pack.py]] | Deterministic risk tiering, RACI, version-bound approval, change/monitoring/incident/retirement builder & validator |
| Governance Pack Tests | [[privacy-and-governance/examples/governance_pack/test_governance_pack.py\|test_governance_pack.py]] | **73 unit tests** (tampering detection, risk overrides, expiry, sandbox lock, secret hygiene) |

## 2. Step 1: Run All Offline Demos and All 149 Hardened Tests

Run from the repository root under both standard and `-O -W error` modes (proving zero reliance on bare `assert` statements for enforcement and zero runtime warnings):

```bash
# macOS / Linux (Bash)
set -e

(
  cd "content/example-resources/en/privacy-and-governance/examples/privacy_review"
  python3 -B privacy_review.py --self-test
  python3 -B privacy_review.py --scenario privacy_scenario_hardened.json > /dev/null && echo "Hardened scenario -> PASS (exit 0)"
  python3 -B privacy_review.py --scenario privacy_scenario_vulnerable.json > /dev/null || echo "Vulnerable scenario -> BLOCK (exit $?)"
  python3 -B privacy_review.py --scenario privacy_scenario_contract_error.json 2>&1 || echo "Broken contract -> ContractError (exit $?)"
  python3 -B test_privacy_review.py
  python3 -B -O -W error test_privacy_review.py
)

(
  cd "content/example-resources/en/privacy-and-governance/examples/governance_pack"
  python3 -B governance_pack.py --self-test
  python3 -B governance_pack.py > /dev/null && echo "Governance pack built & verified (exit 0)"
  python3 -B test_governance_pack.py
  python3 -B -O -W error test_governance_pack.py
)
```

```powershell
# Windows (PowerShell)
Push-Location -LiteralPath "content/example-resources/en/privacy-and-governance/examples/privacy_review"
python -B .\privacy_review.py --self-test
python -B .\privacy_review.py --scenario .\privacy_scenario_hardened.json | Out-Null; Write-Host "Hardened exit=$LASTEXITCODE (expected 0)"
python -B .\privacy_review.py --scenario .\privacy_scenario_vulnerable.json | Out-Null; Write-Host "Vulnerable exit=$LASTEXITCODE (expected 1)"
python -B .\privacy_review.py --scenario .\privacy_scenario_contract_error.json; Write-Host "Contract error exit=$LASTEXITCODE (expected 2)"
python -B .\test_privacy_review.py
python -B -O -W error .\test_privacy_review.py
Pop-Location

Push-Location -LiteralPath "content/example-resources/en/privacy-and-governance/examples/governance_pack"
python -B .\governance_pack.py --self-test
python -B .\governance_pack.py | Out-Null; Write-Host "Governance pack exit=$LASTEXITCODE (expected 0)"
python -B .\test_governance_pack.py
python -B -O -W error .\test_governance_pack.py
Pop-Location
```

### Expected Baseline Verification Checklist

1. `privacy_review.py` cleanly distinguishes all three CLI outcomes:
   - `privacy_scenario_vulnerable.json` → `action: "BLOCK"` (exit `1`), catching all **12 findings** (2 `critical`, 7 `high`, 3 `medium`), including DP budget overspend (`epsilon_used: "1.5" > "1.0"`, `delta_used: "0.0000016" > "0.000001"`);
   - `privacy_scenario_hardened.json` → `action: "PASS"` (exit `0`), `finding_count: 0`, ledger within bounds (`epsilon_used: "0.8"`, `delta_used: "2E-7"`), two-party `mpc_share`, `dp_aggregate` output, `minimum_group_size: 50`, and `backups_in_scope: true`;
   - `privacy_scenario_contract_error.json` → exit `2` (`ContractError`).
2. `governance_pack.py` exits `0`, emits a validated compliance pack for `GOV-EX-001` locked to `production_approved: false`, bound to `scenario_sha256`, and verified clean of secret markers.
3. All **76 + 73 = 149 unit tests pass (`OK`)** under both standard and `-O -W error` runs.

## 3. Step 2: Code Walkthrough — The 12 Privacy Rules & Anti-Tampering Locks

### 1. All 12 Privacy Design Rules in `privacy_review.py`

| Rule ID | Severity | Architectural Flaw Detected | Course Mapping |
| --- | --- | --- | --- |
| `PR-006` | `critical` | DP privacy budget ledger exceeds limits (`epsilon` or `delta`) | Lesson 04 DP Ledgers |
| `PR-009` | `critical` | Raw sensitive/identifying fields flow to an untrusted compute node | Lessons 01 & 03 Trust Boundaries |
| `PR-001` | `high` | Unnecessary data fields collected (minimization breach) | Lessons 01 & 02 Minimization |
| `PR-003` | `high` | Multiple data holders centralize raw plaintext records | Lesson 04 Multi-Party PETs |
| `PR-004` | `high` | Public release allows tiny group sizes (small-cell inference) | Lessons 01 & 04 Output Privacy |
| `PR-005` | `high` | DP adjacency unit or contribution bounds left undefined | Lesson 04 DP Adjacency |
| `PR-007` | `high` | Unapproved release mechanism or missing budget accounting | Lessons 04 & 05 Budget Controls |
| `PR-010` | `high` | Raw federated updates exposed to an honest-but-curious server | Lesson 04 Secure Aggregation |
| `PR-011` | `high` | Malicious client threat model lacks update validation | Lesson 04 FL Robustness |
| `PR-002` | `medium` | Public quasi-identifier dimensions lack linkage evaluation | Lesson 01 LINDDUN Linking |
| `PR-008` | `medium` | Unminimized retention, unverified deletion, or backups excluded | Lesson 01 Erasure & Backups |
| `PR-012` | `medium` | Missing lifecycle controls (access, purpose, output review, provenance, incident plan) | Lessons 05 & 06 Controls |

### 2. Anti-Privacy-Theater Cross-Validation
Look closely at lines 230–262 of `privacy_review.py`: `validate_scenario()` rejects contradictory claims *before* scoring—for example, claiming `"mpc": true` when zero `data_flows` actually use `"protection": "mpc_share"`, or enabling a privacy protocol while setting `protocol_security: "none"`.

### 3. Anti-Tampering Invariants in `governance_pack.py`
Inspect `validate_pack()` (lines 477–531): it confirms `component_register`, `approved_version_set`, and `scenario_sha256` match the canonical scenario derivation, asserts `approval.expires > as_of`, verifies `pack == build_pack(validated_scenario)`, and scans rendered JSON against credential strings (`api_key`, `access_token`, `bearer `, `password`).

## 4. Step 3: Hands-On Remediation & Tampering Drills

Run both exercises in a temporary scratch directory without editing original course fixtures:

### Exercise A: Remediate All 12 Findings in `privacy_scenario_vulnerable.json`
1. Copy `privacy_scenario_vulnerable.json` to `my_fixed.json`.
2. Remediate each finding systematically: drop unnecessary direct identifiers (`PR-001`/`PR-009`), move multi-holder flows onto `mpc_share` with matched `protocol_participants` (`PR-003`), raise `minimum_group_size`, define DP adjacency + contribution bounds + approved mechanisms within `epsilon_limit`/`delta_limit` (`PR-004`..`PR-007`), enable `backups_in_scope` (`PR-008`), and close lifecycle controls (`PR-002`/`PR-012`).
3. Re-run `python -B privacy_review.py --scenario my_fixed.json` and watch `finding_count` drop from `12` to `0` and exit code flip from `1` (`BLOCK`) to `0` (`PASS`).

### Exercise B: Probe `governance_pack.validate_pack` Tampering Guards

```python
import copy, sys
sys.path.insert(0, "content/example-resources/en/privacy-and-governance/examples/governance_pack")
import governance_pack as gp

pack = gp.build_pack(gp.SCENARIO)
gp.validate_pack(pack)  # Baseline valid

# Tamper 1: flip production_approved to True without re-approval
bad_prod = copy.deepcopy(pack)
bad_prod["approval"]["production_approved"] = True
try:
    gp.validate_pack(bad_prod)
except gp.GovernanceError as e:
    print("Caught unauthorized production flip:", e)

# Tamper 2: silently swap model version inside component_register
bad_ver = copy.deepcopy(pack)
bad_ver["component_register"]["components"][0]["version"] = "unreviewed-v2"
try:
    gp.validate_pack(bad_ver)
except gp.GovernanceError as e:
    print("Caught unapproved version drift:", e)
```

## 5. Self-Check Questions

### Question 1: Why does `privacy_review.py` mandate decimal strings parsed into Python `Decimal` for every DP parameter (`epsilon`, `delta`, limits) instead of standard JSON floats?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Binary IEEE 754 floats introduce rounding errors on common base-10 decimals (`0.1 + 0.2 == 0.30000000000000004`) and lose precision on small `delta` values (`1e-7`), causing boundary budget gates to behave unpredictably or silently overspend. Exact `Decimal` arithmetic parsed from finite strings—rejecting `NaN`/`Infinity`—guarantees deterministic ledger comparisons.

</details>

### Question 2: Why does `privacy_review.py` still include `"A PASS result only means the declared metadata triggered no teaching rule"` even when a hardened scenario passes cleanly with zero findings?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
An offline design reviewer checks **self-consistency and policy compliance of declared metadata**—it cannot inspect live production code, verify actual cloud IAM/encryption configurations, confirm vendor ZDR enforcement, or audit cryptographic library implementations. Design-time gating is Step 1 and must pair with runtime tests, infrastructure audits, cryptographic review, and red-teaming.

</details>

### Question 3: In `governance_pack.py`, why does `validate_scenario()` explicitly assert `facts["sensitive_or_personal_data"] == any(item["personal_data"] or item["sensitive_data"] for item in raw["data"])`?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
This cross-field consistency invariant catches accidental or deliberate under-reporting: teams often update the data register to add a personal data source (`personal_data: true`) while forgetting to flip `risk_facts.sensitive_or_personal_data` to `true`, which would silently bypass mandatory independent privacy review. Enforcing cross-table agreement in code eliminates contradictory governance paperwork.

</details>

## References

- [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance Course Index]]
- [[privacy-and-governance/examples/privacy_review/privacy_review.py|privacy_review.py Source Code]]
- [[privacy-and-governance/examples/governance_pack/governance_pack.py|governance_pack.py Source Code]]
- [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]
- [[llmops/00-index|LLMOps, Release Governance, and FinOps]]
