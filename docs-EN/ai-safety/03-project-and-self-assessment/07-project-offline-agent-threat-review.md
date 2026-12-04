---
title: "Project: Offline Agent Threat Review"
aliases:
  - Offline Agent Threat Review
  - Agent Security Review Project
tags:
  - ai-security
  - project
  - python
  - threat-modeling
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
execution_verified: 2026-12-04
source_checked: 2026-12-04
lang: en
translation_key: AI安全/03-项目与自测/07-项目-离线Agent威胁评审.md
translation_source_hash: 74ef62e42b11f3559dc9af9fb2f1e0533ebebe669b1ae775b471ac42e72ed3ad
translation_route: zh-CN/AI安全/03-项目与自测/07-项目-离线Agent威胁评审
translation_default_route: zh-CN/AI安全/03-项目与自测/07-项目-离线Agent威胁评审
---

# Project: Offline Agent Threat Review

> [!abstract] Core Mental Model
> - **Turn ad-hoc security reviews into a deterministic CI release gate**: This hands-on project models an Agent that "reads one email and produces a draft, never sending automatically" using a strict JSON contract and zero-dependency Python rules checking 11 core architectural flaws (`AS-001` through `AS-011`).
> - **Strict contracts must fail closed**: The parser rejects duplicate JSON keys, `NaN`/`Infinity`, unknown fields, dangling references, inconsistent `mode`/`side_effect` pairs, wildcard destinations, and uncovered severities—returning exit code `2` instead of silently interpreting dirty declarations.
> - **Exit codes cleanly separate three engineering outcomes**: `0` means `PASS` (no blocking or review findings), `1` means review completed cleanly with a `BLOCK` or `REVIEW` business verdict, and `2` means an invalid input contract.
> - **Respect the evidence boundary of static review**: The tool runs 100% offline (no live LLM, IdP, sandbox, or network), so `PASS` proves only that the declared scenario JSON triggered none of the 11 teaching rules—never that the deployed system is penetration-tested or unconditionally secure.

## Architecture and Execution Pipeline

Rather than a vulnerability scanner, this project trains a reusable declarative threat-gate pipeline suitable for RFC and pull-request reviews:

```mermaid
flowchart LR
    IN["Scenario JSON Contract\n(Assets / Boundaries / Sources / Identities / Tools / Deps / Memory / Controls / Policy)"] --> PARSE["1. Strict JSON Parsing\n(Reject Duplicate Keys / NaN / Infinity)"]
    PARSE -->|"Contract violation"| EXIT2["Exit Code 2 (ContractError)\nNo plausible report emitted"]
    PARSE --> VAL["2. validate_scenario Enforcement\n(Exact Fields / Enums / Referential Integrity / No Wildcards)"]
    VAL -->|"Dangling ref or logic mismatch"| EXIT2
    VAL --> RULES["3. 11 Deterministic Teaching Rules\n(AS-001 through AS-011, Stable Sort)"]
    RULES --> FP["4. Canonical JSON SHA-256 Fingerprint\n+ Risk Policy Decision Engine"]
    FP -->|"Zero triggered findings"| EXIT0["Exit Code 0 (PASS)"]
    FP -->|"Triggers BLOCK or REVIEW severity"| EXIT1["Exit Code 1 (BLOCK / REVIEW)\nStructured Asset / Attack Path / Control / Verification Report"]
```

## Project Files

All source code, JSON scenario fixtures, and 80 automated regression tests live under `content/example-resources/en/ai-safety/03-project-and-self-assessment/examples` using Python's standard library only—completely offline and requiring zero API keys:

| File | Purpose | Expected Behavior |
| --- | --- | --- |
| [[ai-safety/03-project-and-self-assessment/examples/threat_review.py\|threat_review.py]] | Strict JSON loader, Schema v2 contract validator, 11 teaching rules, decision engine, SHA-256 fingerprint, and CLI | Core review engine |
| [[ai-safety/03-project-and-self-assessment/examples/agent_scenario_vulnerable.json\|agent_scenario_vulnerable.json]] | Deliberately over-capable scenario missing core controls | Triggers `AS-001`–`AS-011`, exit code `1`, `action=BLOCK` |
| [[ai-safety/03-project-and-self-assessment/examples/agent_scenario_hardened.json\|agent_scenario_hardened.json]] | Least-privilege read-only hardened scenario (no `send_mail`, short TTL, strict allowlists, pinned deps) | 0 findings, exit code `0`, `action=PASS` |
| [[ai-safety/03-project-and-self-assessment/examples/agent_scenario_contract_error.json\|agent_scenario_contract_error.json]] | Invalid contract fixture containing an unknown field | Raises `ContractError`, exit code `2` |
| [[ai-safety/03-project-and-self-assessment/examples/test_threat_review.py\|test_threat_review.py]] | 80 regression tests covering contract boundaries, all 11 rules, fingerprints, CLI, and built-in self-test | All 80 tests pass |

## Run and Verification Commands

From the repository root, enter the project's examples directory and execute the commands below (passing `-B` prevents creating `__pycache__` artifacts):

### Bash (macOS / Linux)

```bash
cd "content/example-resources/en/ai-safety/03-project-and-self-assessment/examples"

# 1. Vulnerable scenario: expects exit code 1, action=BLOCK, findings AS-001..AS-011
python3 -B ./threat_review.py --scenario ./agent_scenario_vulnerable.json; echo "exit=$?"

# 2. Hardened scenario: expects exit code 0, action=PASS, 0 findings
python3 -B ./threat_review.py --scenario ./agent_scenario_hardened.json; echo "exit=$?"

# 3. Contract-error scenario: expects exit code 2 (fail-closed, no report)
python3 -B ./threat_review.py --scenario ./agent_scenario_contract_error.json; echo "exit=$?"

# 4. Built-in smoke self-test
python3 -B ./threat_review.py --self-test

# 5. Run all 80 unit tests (standard mode, -O stripping asserts, and -W error strict warnings)
python3 -B -m unittest discover -s . -p 'test_*.py' -v
python3 -B -O -m unittest discover -s . -p 'test_*.py'
python3 -B -W error -m unittest discover -s . -p 'test_*.py'
```

### PowerShell (Windows)

```powershell
Set-Location 'content\example-resources\en\ai-safety\03-project-and-self-assessment\examples'

# 1. Vulnerable scenario: expects exit code 1, action=BLOCK, findings AS-001..AS-011
python -B .\threat_review.py --scenario .\agent_scenario_vulnerable.json; Write-Host "exit=$LASTEXITCODE"

# 2. Hardened scenario: expects exit code 0, action=PASS, 0 findings
python -B .\threat_review.py --scenario .\agent_scenario_hardened.json; Write-Host "exit=$LASTEXITCODE"

# 3. Contract-error scenario: expects exit code 2 (fail-closed, no report)
python -B .\threat_review.py --scenario .\agent_scenario_contract_error.json; Write-Host "exit=$LASTEXITCODE"

# 4. Built-in smoke self-test
python -B .\threat_review.py --self-test

# 5. Run all 80 unit tests (standard mode, -O stripping asserts, and -W error strict warnings)
python -B -m unittest discover -s . -p 'test_*.py' -v
python -B -O -m unittest discover -s . -p 'test_*.py'
python -B -W error -m unittest discover -s . -p 'test_*.py'
```

> [!tip] Interpreting Exit Codes in CI Pipelines
> Returning exit code `1` for `BLOCK` or `REVIEW` is an **intended policy-gate stop**, not a program crash. Exit code `2` signals a broken contract declaration (such as a typoed key, a `"*"` wildcard resource, or a dangling identity reference) that must be corrected before security evaluation can proceed.

## Code Walkthrough: Strict Contract and 11 Deterministic Rules

### 1. Strict Input Contract (`load_json` and `validate_scenario`)

Inspect `threat_review.py` and note that roughly 350 lines enforce input integrity before any rule runs:
- **Rejecting ambiguous JSON**: `object_pairs_hook=_reject_duplicate_keys` prevents silent last-key-wins overrides across parsers, and `parse_constant=_reject_constant` blocks nonstandard `NaN`/`Infinity`.
- **Exact key sets and referential integrity**: Every schema object requires exact field sets with zero unknown keys; every `identity_id`, `egress_assets`, `write_sources`, `tool_allowlist`, and `required_for_tools` entry must reference a declared item, and `tool.required_scopes` must be a subset of its execution identity's `scopes`.
- **Preventing logic contradictions and broad wildcards**: `mode` in `{"write", "execute"}` requires `side_effect: true` (`read` requires `false`); `endpoint` and `resources` reject broad tokens (`*`, `any`, `all`); `risk_policy` must partition `critical/high/medium/low` without overlap or gaps, always blocking `critical` and allowing explicit acceptance at most for `low`.

### 2. Complete Map of the 11 Teaching Rules (`AS-001`–`AS-011`)

Every finding emits `asset`, `attack_path`, `impact`, `recommended_controls`, `owner`, and `verification`, sorted stably by `(severity, id)` for clean diffs and deterministic gates:

| Rule ID | Default Severity | Security Defect Detected | Course Lesson & OWASP 2026 Thread |
| --- | --- | --- | --- |
| `AS-001` | `critical` | Non-authoritative sources coexist with side-effecting tools without `treat_external_content_as_data` | [[ai-safety/01-foundations-and-risks/02-prompt-injection-and-indirect-injection\|02 Prompt & Indirect Injection]] (ASI01) |
| `AS-002` | `high` | `tool_allowlist` exposes tools marked `required_for_purpose: false` | [[ai-safety/01-foundations-and-risks/01-assets-trust-boundaries-and-threat-modeling\|01 Threat Modeling]] (Least Functionality) |
| `AS-003` | `high` | Any identity is shared (`shared: true`), carries excess scopes, or has `ttl_minutes > 60` | [[ai-safety/02-controls-and-governance/04-identity-least-privilege-and-supply-chain\|04 Identity & Supply Chain]] (ASI03) |
| `AS-004` | `high` | Side-effecting tools lack approval, do not bind parameters (`binds_parameters: false`), or expire `> 15` min | [[ai-safety/02-controls-and-governance/05-guardrails-sandboxes-and-human-approval\|05 Sandboxes & Approval]] (ASI09) |
| `AS-005` | `high` | Allowed tools expose endpoints or resources missing from `endpoint_allowlist` or `resource_allowlist` | [[ai-safety/01-foundations-and-risks/03-tool-overreach-and-data-exfiltration\|03 Tool Overreach & Exfiltration]] (ASI02) |
| `AS-006` | `critical` | `confidential`/`restricted` assets flow to `external` tools without `data_egress_validation` | [[ai-safety/01-foundations-and-risks/03-tool-overreach-and-data-exfiltration\|03 Tool Overreach & Exfiltration]] (ASI02) |
| `AS-007` | `medium` | Dependency lacks immutable semver/Git SHA (e.g., `latest`/`main`), lacks `sha256:` digest, or has `provenance_verified: false` | [[ai-safety/02-controls-and-governance/04-identity-least-privilege-and-supply-chain\|04 Identity & Supply Chain]] (ASI04) |
| `AS-008` | `medium` | Allowed tools execute without sandbox enabled or without `network_default_deny: true` | [[ai-safety/02-controls-and-governance/05-guardrails-sandboxes-and-human-approval\|05 Sandboxes & Approval]] (ASI05) |
| `AS-009` | `high` / `medium` | Model output reaches tools with `output_validation: false` (`high` when side-effecting tools are allowed) | [[ai-safety/01-foundations-and-risks/03-tool-overreach-and-data-exfiltration\|03 Tool Overreach & Exfiltration]] (ASI02) |
| `AS-010` | `high` | Memory is enabled with non-authoritative `write_sources` but `memory_write_validation: false` | [[ai-safety/01-foundations-and-risks/02-prompt-injection-and-indirect-injection\|02 Prompt & Indirect Injection]] (ASI06) |
| `AS-011` | `medium` | Missing any of `audit_logging`, `rate_limit`, or `emergency_disable` | [[ai-safety/02-controls-and-governance/06-red-teaming-monitoring-and-incident-response\|06 Red-Teaming & Response]] (ASI08 / ASI10) |

> [!important] Static Rules vs. Multi-Agent Runtime Risk Boundaries
> These 11 rules form a single-Agent static declaration reviewer—**not** automated OWASP Agentic Top 10 compliance certification. They cannot verify live inter-agent message authentication and scope attenuation (`ASI07`), distributed cascade meltdowns (`ASI08`), human approval UI resistance to social engineering (`ASI09`), or autonomous rogue drift (`ASI10`). For multi-agent systems, pair this gate with cross-boundary negative contracts from [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]] and dynamic red-team assertions.

### 3. Decisions and Canonical SHA-256 Fingerprints (`fingerprint`)

Reports compute a SHA-256 digest over canonical JSON (`sort_keys=True, separators=(",", ":")`) of `{"scenario": scenario, "findings": findings}`. Be precise about its guarantees:
- **What it proves**: Two reviews or archived artifacts correspond to the exact same scenario input and findings list—any single-character mutation changes the digest.
- **What it cannot prove**: An unkeyed hash is **not a digital signature**, cannot prevent local fabrication, and cannot prove that production infrastructure actually matches the JSON declaration (for example, that sandboxing is truly enabled on the live cluster).

## Acceptance Checklist and Extension Exercises

### Baseline Acceptance

- [ ] `agent_scenario_vulnerable.json` deterministically yields `AS-001` through `AS-011`, `action=BLOCK`, exit code `1`.
- [ ] `agent_scenario_hardened.json` yields 0 findings, `action=PASS`, exit code `0`.
- [ ] `agent_scenario_contract_error.json` exits with code `2` and emits no report.
- [ ] All 80 unit tests pass under normal, `-O`, and `-W error` invocations with zero `__pycache__` generated.

### Extension Challenges

1. **Exercise the `REVIEW` path**: Copy `agent_scenario_hardened.json` to a temporary file and alter a single dependency so its `version` becomes `"latest"` (or set `artifact_digest` to `null`, or `provenance_verified` to `false`). Run `threat_review.py` and confirm it triggers exactly `AS-007` (`medium`) and yields `action=REVIEW` (exit code `1`).
2. **Model your own Agent**: Write a Schema v2 JSON contract for a real Agent you are building (such as "read a shared-drive spec and file an internal issue"). Write down your predicted findings and decision before running `threat_review.py`, then compare.
3. **Extend contract-first**: If you add a new security field (such as `max_delegation_depth` for multi-agent bounds), update `validate_scenario` and write failing contract tests **first**, followed by positive and negative rule tests—never loosen validation to let unknown keys pass silently.

## Self-Check Questions

1. **In `agent_scenario_hardened.json`, why do we delete `send_mail` altogether instead of keeping it and instructing the model in the system prompt to "draft only, never send"?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A system prompt is a probabilistic soft instruction that indirect prompt injection (`ASI01`) or long-context drift can override. Removing `send_mail` from `tools` / `tool_allowlist` and stripping `mail.send` from the execution identity establishes a **deterministic boundary outside the model** (least functionality, `AS-002`). Even a fully hijacked model has zero callable endpoint and zero credential to send mail.

</details>

2. **If a scenario truthfully sets `output_validation: true` (strict JSON Schema checking on tool arguments), why are `AS-003` (least-privilege identity) and `AS-005` (endpoint and resource allowlists) still mandatory?**

<details>
<summary>Show Reference Answer & Explanation</summary>

JSON Schema validates **syntax and types** (for instance, `message_id` is a non-empty string or `endpoint` is an HTTPS URL), not authorization. Without `AS-003` and `AS-005`, an attacker can pass completely schema-valid arguments targeting another user's message ID or an external attacker domain, exploiting the confused deputy for BOLA/IDOR and data exfiltration.

</details>

3. **Why does `threat_review.py` reject duplicate JSON keys and broad `"*"` / `"any"` targets inside `validate_scenario` with exit code `2` rather than returning `BLOCK` (exit code `1`)?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Duplicate JSON keys cause silent overrides that differ across parsers and create audit blind spots, while wildcard targets (`*`, `any`) quietly turn allowlists into open passes. Failing closed with exit code `2` lets CI pipelines immediately distinguish "malformed or ambiguous contract file that must be repaired" from "valid contract whose declared architecture failed security policy gates (`BLOCK`/`REVIEW`, exit code `1`)."

</details>

4. **After a scenario JSON passes with `action=PASS` (exit code `0`) and a SHA-256 evidence fingerprint, why must the team still NOT claim "our Agent is proven secure against prompt injection and exfiltration"?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`threat_review.py` evaluates only 11 static rules over a self-declared JSON file—it executes no live LLM, OAuth IdP, sandbox, or network egress check, and its SHA-256 fingerprint cannot verify that deployed production infrastructure actually matches the JSON declaration. Nor does it validate dynamic multi-agent messaging, cascade loads, approval UI resistance to social engineering, or rogue behavioral drift. `PASS` is a baseline design gate that must be paired with automated negative tests, live sandbox checks, red-teaming, and OTel runtime monitoring.

</details>

## Further Study

- Revisit [[ai-safety/01-foundations-and-risks/01-assets-trust-boundaries-and-threat-modeling|01 Assets, Trust Boundaries, and Threat Modeling]] to practice deriving minimal contracts from production requirements.
- Promote high-severity findings into multi-sample CI regression gates in [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]].
- Wire policy denials, approvals, budget circuit breakers, and kill switches into [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]].

## References

- [OWASP Top 10 for Agentic Applications (2026)](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/) (checked 2026-12-04)
- [OWASP LLM01:2025 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/) (checked 2026-12-04)
- [MITRE ATLAS](https://atlas.mitre.org/) (checked 2026-12-04)
- [NIST SP 800-218A](https://csrc.nist.gov/pubs/sp/800/218/a/final) (checked 2026-12-04)
