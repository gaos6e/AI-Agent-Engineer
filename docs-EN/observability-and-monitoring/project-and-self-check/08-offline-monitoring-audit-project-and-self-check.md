---
title: "Project: Offline Monitoring Audit and Self-Check"
tags:
  - observability
  - opentelemetry
  - project
  - python
aliases:
  - Offline Monitoring Audit Project
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
execution_verified: 2026-12-04
source_baseline: "Offline Python 3 standard-library fixtures and 45 unittest cases (verified passing 2026-12-04); W3C Trace Context, OpenTelemetry, and Google SRE primary material through 2026-12-04"
lang: en
translation_key: 运行监控与OTel可观测性/03-项目与自测/08-离线监控审计项目与自测.md
translation_source_hash: ad95192cd00c6334a788c885b0a6b4a5498e810df8b00439e354a508a76a21a0
translation_route: zh-CN/运行监控与OTel可观测性/03-项目与自测/08-离线监控审计项目与自测
translation_default_route: zh-CN/运行监控与OTel可观测性/03-项目与自测/08-离线监控审计项目与自测
---

# Project: Offline Monitoring Audit and Self-Check

> [!abstract] Core Mental Model
> - **Exercise a full `Telemetry Contract -> W3C Trace Validation -> RED/USE/SLI -> Dual-Window Burn Rate -> Triage Candidate` pipeline using only the Python 3 standard library**: zero cloud accounts, zero third-party deps, 45 strict unit tests covering real production failure edges.
> - **Audit Collector export age and business-event age independently**: a healthy Collector exporting stale traffic still fires `PAGE`.
> - **Enforce low-cardinality metric label allowlists and opt-in content capture in code**: attempting to stuff `request_id`, 64-hex digests, or raw prompts into metric labels fails fast with exit code `2`.
> - **Never auto-mutate frozen eval suites from monitoring**: non-`OK` windows emit `raw_content_included=false` triage candidates carrying full 64-hex `monitor_evidence_sha256` digests for human review.

## Project Goals & Audit Pipeline Architecture

Running identically on macOS/Linux (Bash) and Windows (PowerShell 7), this offline lab validates seven production observability pillars:

1. **Strict JSON & UTF-8 contract validation**: rejects duplicate keys, `NaN`/Infinity, oversized ints unrepresentable as finite `float`, invalid UTF-8, and unpaired Unicode surrogates;
2. **W3C `traceparent` & acyclic span-tree checks**: enforces `00-<32hex>-<16hex>-<00|01>`, non-zero IDs, single root span, acyclic parent links, and root-span event correlation;
3. **Low-cardinality metric labels & privacy policy**: blocks high-cardinality labels, verifies raw content capture is disabled, and checks redaction/retention contracts;
4. **Dual-window burn rate & dual-age freshness**: anchored to explicit `window_end`, evaluates 5m short and 60m long burn rates (deliberately refusing to fabricate 28-day remaining budget), plus separate business-event age vs. Collector export age;
5. **Six-dimensional AI signal audit**: combines RED, USE, quality (+ label coverage), safety (+ check coverage & contradiction blocking), cost estimates, and agent steps/tokens;
6. **Precedence arbitration & SHA-256 lineage**: orders `OK < TICKET < PAGE`, outputs full `evidence_sha256` (`python-json-sorted-utf8-v1`), and generates human-triage regression candidates on non-`OK` windows;
7. **45 standard-library `unittest` cases** verified across normal, `-O`, `-W error`, and `-O -W error` interpreter modes.

```mermaid
flowchart LR
    TW["telemetry_windows.json\npolicy + slo + release_evidence + events + traces"] --> V{"Strict Contract Validator\nJSON / W3C traceparent / Acyclic Spans / Label Allowlist"}
    V -->|"Contract violation"| E2["Exit Code 2\nstderr reports contract error"]
    V -->|"Valid"| M["Signal Computation\nRED / USE / p95 / 5m&60m Burn / Dual Age / Coverage"]
    M --> D{"Precedence Gate\nOK < TICKET < PAGE"}
    D -->|"OK"| E0["Exit Code 0\nPrint OK + 16-hex short fingerprint"]
    D -->|"TICKET or PAGE"| H["Emit Human-Triage Regression Candidate\nraw_content_included=false + 64-hex SHA-256"]
    H --> E1["Exit Code 1\nControlled escalation exit"]
```

## Project Files

All files live in `content/example-resources/en/observability-and-monitoring/examples/`:

- [[observability-and-monitoring/examples/monitor_audit.py|monitor_audit.py]]: contract validation, W3C trace verifier, RED/USE/SLI/burn-rate engine, and CLI;
- [[observability-and-monitoring/examples/telemetry_windows.json|telemetry_windows.json]]: versioned local teaching policy `local-monitor-policy-v3`, SLO, and `stable-window` / `incident-window` fixtures;
- [[observability-and-monitoring/examples/test_monitor_audit.py|test_monitor_audit.py]]: 45 standard-library `unittest` cases.

## Environment Setup (Bash & PowerShell)

No third-party dependencies are required. Always pass `-B` (or `PYTHONDONTWRITEBYTECODE=1`) to keep `.pyc` artifacts out of the repo. From the repository root:

### macOS / Linux (Bash)

```bash
VENV_DIR="${TMPDIR:-/tmp}/ai-agent-engineer-monitoring-venv"
python3 -m venv "$VENV_DIR"
source "$VENV_DIR/bin/activate"

pushd "content/example-resources/en/observability-and-monitoring/examples"
```

### Windows (PowerShell 7)

```powershell
$venvDir = Join-Path $env:TEMP "ai-agent-engineer-monitoring-venv"
python -m venv $venvDir
& (Join-Path $venvDir "Scripts\Activate.ps1")

$projectDir = (Resolve-Path -LiteralPath "content/example-resources/en/observability-and-monitoring/examples").Path
Push-Location -LiteralPath $projectDir
```

## Signal Definitions & Honest Boundaries

| Metric / Contract | Definition in This Lab | Explicit Boundary |
| --- | --- | --- |
| **RED Rate / Errors / Duration** | Events / `window_minutes`; `status == error` ratio; nearest-rank p95 | Teaching window calculation, not a specific TSDB bucket engine |
| **SLI & Burn Rate** | `status in good_statuses` AND `latency_ms <= objective`; `bad_ratio / (1 - target)` | Measures current 5m/60m velocity—**does not fabricate full-window remaining budget** |
| **Business-Event Age vs. Export Age** | `window_end - latest_event_ts` vs. `collector.last_export_age_seconds` | Checked independently so healthy Collector heartbeats never hide stalled business traffic |
| **Quality & Safety Coverage** | `quality_passed` allows `true/false/null`; blocks `safety_violated` when unchecked | `null` stays explicitly unknown—never coerced to pass or zero |
| **Digest Profile** | `python-json-sorted-utf8-v1` (64-hex `evidence_sha256` + 16-hex display prefix) | Local Python teaching profile only; not RFC 8785 JCS or cryptographic signing |

## Hands-On Walkthrough: Healthy & Incident Scenarios

### Scenario 1: Healthy Window `stable-window` (`OK`, Exit Code `0`)

**Bash (macOS / Linux)**

```bash
python3 -B ./monitor_audit.py --scenario stable-window
echo "Exit code: $?" # Expect 0
```

**PowerShell (Windows)**

```powershell
python -B .\monitor_audit.py --scenario stable-window
if ($LASTEXITCODE -ne 0) { throw "stable-window exit code mismatch: $LASTEXITCODE" }
```

**Expected**: First line `OK: stable-window`, short/long burn rates `0.00/0.00`, `event_age=60s`.

### Scenario 2: Incident Window `incident-window` (`PAGE`, Exit Code `1`)

**Bash (macOS / Linux)**

```bash
python3 -B ./monitor_audit.py --scenario incident-window
echo "Exit code: $?" # Expect 1 (controlled PAGE escalation, not crash)
```

**PowerShell (Windows)**

```powershell
python -B .\monitor_audit.py --scenario incident-window
if ($LASTEXITCODE -ne 1) { throw "incident-window exit code mismatch: $LASTEXITCODE" }
```

**Expected**: First line `PAGE: incident-window`, short/long burn rates `5.00/2.50`, detailed reasons across SLO, safety, Collector, Trace, quality, cost, and USE signals, plus `regression_candidate=needs_human_triage` (`raw_content_included=false`, carrying both upstream `candidate_gate_evidence_sha256` and `monitor_evidence_sha256`).

CLI exit-code contract: `0 = OK`, `1 = TICKET / PAGE`, `2 = file, JSON, or schema/contract error`.

## Four-Mode 45-Test Suite & In-Memory Syntax Check

### Bash (macOS / Linux)

```bash
python3 -B -m unittest -v test_monitor_audit
python3 -B -O -m unittest -v test_monitor_audit
python3 -B -W error -m unittest -v test_monitor_audit
python3 -B -O -W error -m unittest -v test_monitor_audit

python3 -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in map(Path, ('monitor_audit.py', 'test_monitor_audit.py'))]"
popd
```

### PowerShell (Windows)

```powershell
foreach ($argsSet in @(
  @("-B", "-m", "unittest", "-v", "test_monitor_audit"),
  @("-B", "-O", "-m", "unittest", "-v", "test_monitor_audit"),
  @("-B", "-W", "error", "-m", "unittest", "-v", "test_monitor_audit"),
  @("-B", "-O", "-W", "error", "-m", "unittest", "-v", "test_monitor_audit")
)) {
  python @argsSet
  if ($LASTEXITCODE -ne 0) { throw "Tests failed for args: $($argsSet -join ' ')" }
}

python -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in map(Path, ('monitor_audit.py', 'test_monitor_audit.py'))]"
if ($LASTEXITCODE -ne 0) { throw "Syntax check failed" }
Pop-Location
```

## Extension Exercises

1. Add a `ticket-window` in a temporary copy where only the 60m long burn exceeds the ticket threshold while 5m short burn stays below PAGE, verifying `TICKET` (exit code `1`).
2. Set every event's `quality_passed` to `null` in a temporary copy and confirm quality is reported as unknown (0% coverage) rather than `0.0`.
3. Shift the latest event in `stable-window` two minutes earlier while keeping `collector.last_export_age_seconds` fresh, confirming stale business events still trigger `PAGE`.

## Self-Check

1. **Why does `monitor_audit.py` audit `collector.last_export_age_seconds` and `event_data_age_seconds` separately—and fire `PAGE` if either turns stale?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   They monitor orthogonal failure domains: `collector.last_export_age_seconds` confirms the telemetry pipe is alive, while `event_data_age_seconds` confirms live agent traffic is still producing events. If the upstream agent gateway freezes, the Collector can still export fresh empty batches every second; checking business-event age independently exposes that silent stall immediately.
   </details>

2. **Why does this project intentionally refuse to output `error_budget_remaining_ratio` and output only short/long burn rates?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   A 60-minute fixture lacks cumulative valid/bad totals, approved exclusions, and historical continuity across a full 28-day compliance window. Burn rate honestly measures consumption *velocity* inside the 60-minute slice; fabricating a 28-day remaining balance from a 60-minute snippet would produce false compliance math.
   </details>

3. **Why does exit code `1` on `incident-window` represent a *passing* verification test rather than a script crash?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Under the CLI contract, `0` = healthy (`OK`), `1` = validator ran cleanly and policy escalated (`TICKET`/`PAGE`), and `2` = malformed file, invalid JSON, or contract/cardinality violation. Separating `1` from `2` lets CI and orchestration systems distinguish a real operational incident from a broken telemetry input contract.
   </details>

4. **Even though `regression_handoff` sets `raw_content_included=false` and carries a full `monitor_evidence_sha256`, why must it never be auto-appended directly into [[evaluation-framework/00-index|Evaluation Framework]]'s frozen test split?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   An anomalous monitoring window may stem from an upstream API blip or an adversarial injection probe—not a clean product defect—and still needs human root-cause triage, deep privacy/licensing verification, deduplication, and minimal offline reproduction before entering a newly versioned dataset (see [[evaluation-framework/methods-and-quality/08-offline-to-online-evidence-handoff-and-regression-loop|Offline-to-Online Evidence Handoff]]).
   </details>

## Next Steps Across Courses

- Move into [[llmops/00-index|LLMOps, Release Governance, and FinOps]] to wire OTel telemetry, burn rates, and evidence digests into immutable release bundles, AI gateway caching, canaries, and auto-rollback gates;
- Pair with [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]] to translate OWASP Agentic Top 10 threats into production safety coverage and containment alerts.

## Verified References

- [W3C Trace Context Recommendation](https://www.w3.org/TR/trace-context/) (verified 2026-12-04)
- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai) (verified 2026-12-04)
- [OpenTelemetry Collector Internal Telemetry](https://opentelemetry.io/docs/collector/internal-telemetry/) (verified 2026-12-04)
- [Google SRE Workbook: Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) (verified 2026-12-04)
- [RFC 8785: JSON Canonicalization Scheme (JCS)](https://www.rfc-editor.org/rfc/rfc8785.html) (verified 2026-12-04)
