---
title: "Context Pack Project and Self-Test"
tags:
  - context-engineering
  - project
  - self-test
  - context-pack
aliases:
  - Context Engineering Project
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 上下文工程/08-Context Pack项目与自测.md
translation_source_hash: 326a56efcbaf02cdfaa1d2e1040284acf92c211cbbc63400ebb2f9033c32eb93
translation_route: zh-CN/上下文工程/08-Context-Pack项目与自测
translation_default_route: zh-CN/上下文工程/08-Context-Pack项目与自测
---

# Context Pack Project and Self-Test

> [!abstract] Core Mental Model
> - **Turn all seven lessons into unambiguous, unit-tested deterministic code**: This zero-dependency Python standard-library project implements a Context Pack builder enforcing strict JSON parsing, permission, trust, effective-date, boundary-safe deduplication, and budget gates—emitting chunks in canonical `policy → state → evidence → current-input` order.
> - **Every exclusion carries a machine-readable audit reason**: Six explicit codes (`permission_denied`, `trust_denied`, `not_yet_effective`, `expired`, `duplicate`, `budget`) turn *"Why didn't the model see that policy?"* from guesswork into structured telemetry.
> - **Offline algorithmic determinism does not replace live model validation**: Fixture `estimated_tokens` prove the selection engine offline; production systems must still wire real model tokenizers / counting APIs, calibrate against response `usage`, and run Lesson 07's long-context regression matrix.

## 1. Project Goal & Control-Plane Boundary

In too many agent codebases, context assembly is a tangle of ad-hoc `if/else` string concatenations. Shuffle input order, nudge the budget by 5 tokens, or fail an ACL on a mandatory policy and the code either drops safety rules silently or produces unreproducible outputs.

This hands-on project crystallizes the **Select + Structure** critical path into an **order-independent, fail-closed, provenance-preserving** deterministic builder.

```mermaid
flowchart LR
    F["chunks.json (11 Versioned Candidates)"] --> P["1. Strict JSON & Schema Parse (Reject Dup Keys / NaN / Cross-Boundary Dedupe)"]
    P --> G["2. Security & Freshness Gates (ACL -> Trust -> Effective -> Expiry)"]
    G -- "Required Chunk Fails" --> Fail["Fail-Closed: Raise Error, CLI Exit Code 2"]
    G -- "Eligible" --> D["3. Same-Scope Safe Dedupe (Priority -> Date -> Size -> ID)"]
    D --> B["4. Lock Required + Greedy Optional Packing (170 Tokens)"]
    B -- "Required Overflows Budget" --> Fail
    B -- "Fits" --> S["5. Canonical Section Sort: policy -> state -> evidence -> current-input"]
    S --> Out["Deterministic Context Pack JSON + Exclusion Audit Log"]
```

> [!important] Production Control-Plane Boundary
> For zero-dependency offline learning, `chunks.json` bundles the request policy and candidate chunks in one file. In production, those trust sources **must be separated**: `granted_permissions` comes from your authenticated identity/authorization service, `allowed_trust` from application configuration, and each chunk's `trust`, `required_permission`, `required`, and `dedupe_key` from a controlled ingestion pipeline. Untrusted text must never self-assert permissions, trust tiers, or deduplication equivalence; this selector enforces declared policy consistency rather than authenticating upstream claims.

## 2. Project Files

All source files live in `content/example-resources/en/context-engineering/examples/`:

| File | Responsibility |
| --- | --- |
| [[context-engineering/examples/context_budget.py\|context_budget.py]] | Strict JSON loader, five deterministic gates, fail-closed checks, and CLI (`--json-pack`) |
| [[context-engineering/examples/chunks.json\|chunks.json]] | 11 versioned candidate chunks with URIs, versions, ACLs, trust tiers, effective dates, and token estimates |
| [[context-engineering/examples/context-pack.schema.json\|context-pack.schema.json]] | JSON Schema 2020-12 contract for the serialized Context Pack |
| [[context-engineering/examples/test_context_budget.py\|test_context_budget.py]] | 18 offline unit tests covering strict parsing, fail-closed behavior, dedupe security boundaries, order independence, schema fidelity, and CLI |

## 3. Environment & Running the Full Offline Suite

The project uses only the Python standard library (**Python 3.12+** recommended; compatible with 3.11+)—no network access, third-party packages, or API keys required. Run the commands below from the repository root (if you need a clean modern Python setup, see [[python-fundamentals/00-index|Python Foundations]] on `uv` and `venv`).

### Bash (macOS / Linux)

```bash
cd "content/example-resources/en/context-engineering/examples"
python3 --version
python3 -m unittest discover -s . -p "test_context_budget.py" -v
# Re-run under -O to verify fail-closed security gates never depend on stripped bare asserts
python3 -O -m unittest discover -s . -p "test_context_budget.py" -v
```

### PowerShell (Windows)

```powershell
Push-Location -LiteralPath 'content/example-resources/en/context-engineering/examples'
python --version
python -m unittest discover -s . -p 'test_context_budget.py' -v
# Re-run under -O to verify fail-closed security gates never depend on stripped bare asserts
python -O -m unittest discover -s . -p 'test_context_budget.py' -v
```

Both runs should report **18 tests passing** (`Ran 18 tests ... OK`).

## 4. Step-by-Step Lab Walkthrough

### Step 1: Audit Input Contracts & Anti-Privilege-Downgrade Deduplication

Inspect [[context-engineering/examples/chunks.json|chunks.json]] and notice two defensive design patterns enforced in `context_budget.py`:

1. **Strict JSON parsing**: `parse_json_strict()` rejects duplicate object keys via `object_pairs_hook` and rejects `NaN`/`Infinity` via `parse_constant`, eliminating cross-parser ambiguity.
2. **Cross-boundary dedupe rejection**: `load_fixture()` rejects any fixture where chunks sharing a `dedupe_key` cross `section`, `required_permission`, or `trust` boundaries—or include a `required=true` chunk. Otherwise, priority sorting inside a dedupe group could allow a lower-trust or different-permission chunk to replace another security class silently.

### Step 2: Build the Default Context Pack & Inspect All 6 Exclusion Reasons

**Bash (macOS / Linux)**

```bash
python3 context_budget.py
echo "exit_code=$?"
```

**PowerShell (Windows)**

```powershell
python .\context_budget.py
"exit_code=$LASTEXITCODE"
```

Expected output:

```text
budget=170 used=162 remaining=8
selected: policy, task-state, current-refund-policy, refund-faq, current-input
excluded: forum-claim(trust_denied), future-refund-policy(not_yet_effective), legal-note(permission_denied), mirror-refund-policy(duplicate), old-refund-policy(expired), shipping-note(budget)
exit_code=0
```

Key observations:
- Budget is `170` estimated tokens; `162` used, `8` remaining.
- Admitted chunks emit in canonical `policy → state → evidence → current-input` order—aligning directly with Lesson 04's **stable prefix before dynamic suffix** layout.
- All 6 exclusion reasons appear exactly once. Notice how `future-refund-policy` (priority 99) and `legal-note` (priority 85) outrank `refund-faq` (priority 60), yet security and date gates block them *before* priority ranking ever runs.

### Step 3: Export an Inspectable JSON Pack to a Temporary Directory

**Bash (macOS / Linux)**

```bash
PACK_OUT="$(mktemp -t context-pack-XXXXXX.json)"
python3 context_budget.py --json-pack "$PACK_OUT"
cat "$PACK_OUT"
rm -f "$PACK_OUT"
```

**PowerShell (Windows)**

```powershell
$packOut = Join-Path $env:TEMP "context-pack.json"
python .\context_budget.py --json-pack $packOut
Get-Content -LiteralPath $packOut -Raw -Encoding utf8
Remove-Item -LiteralPath $packOut -ErrorAction SilentlyContinue
Pop-Location
```

> [!warning] Production Telemetry Privacy Note
> The teaching pack includes raw `content` so you can verify rendered context visually. In production telemetry, **do not log raw document/user bodies by default**—log `chunk_id`, `source_version`, `used_tokens`, and `excluded` reason codes, governing payload retention separately under [[privacy-and-governance/00-index|Privacy Engineering & AI Governance]].

### Step 4: Verify Fail-Closed Gates & Order Independence

Read [[context-engineering/examples/test_context_budget.py|test_context_budget.py]] and inspect three flagship test groups:

1. `test_required_gate_failure_is_not_silently_dropped` and `test_required_budget_overflow_fails_closed`: Whenever a `required=true` chunk fails ACL, trust, or date gates—or mandatory slices exceed total budget—`build_context_pack` raises `ContextPackError` and the CLI exits with status `2` and a clean message (no raw traceback).
2. `test_selection_is_deterministic_when_input_order_changes`: Shuffles the 11 input chunks under a fixed seed and verifies the serialized `ContextPack.as_dict()` is byte-for-byte identical. Order independence underpins **KV-cache stability** and reproducible CI diffs.
3. `test_output_schema_matches_runtime_contract`: Ensures the runtime output matches [[context-engineering/examples/context-pack.schema.json|context-pack.schema.json]].

## 5. Verification Record (2026-12-04)

Verified locally on 2026-12-04:
- Standard `unittest` run (both CN and EN example suites): **18 / 18 tests OK**.
- `python -O` optimized mode `unittest` run: **18 / 18 tests OK**, confirming no safety gate relies on bare `assert`.
- CLI execution (`context_budget.py`): `budget=170 used=162 remaining=8`, 5 selected, 6 excluded, exit code `0`.

## 6. Extension Challenges

Take this offline engine toward production by implementing these four upgrades:

1. **Wire a Real Token-Counting Adapter & `usage` Drift Check**: Keep offline `estimated_tokens` for fast CI while injecting a live model counter (Lesson 02 and [[llm-api-integration/00-index|LLM API Integration]]) and logging drift against response `usage`.
2. **Go Beyond Greedy Priority Packing**: Add per-subquestion minimum coverage and paired high-authority conflict retention so three top-scoring chunks for subquestion A cannot starve subquestion B.
3. **Add Tool-Output Offloading & Compression Invariants**: Extend `section` with `tool-result`, automatically writing oversized payloads to an external artifact store and leaving compact pointers (Lessons 01 & 06).
4. **Connect Long-Term Memory Admission & End-to-End Long-Context Evals**: Feed recalled items from [[agent-memory/00-index|Agent Memory Systems]] through these exact Select gates, and benchmark competing packing policies on [[evaluation-framework/00-index|Agent Evaluation Framework]] position/conflict/injection suites.

## 7. Comprehensive Self-Check

1. Why can neither character counts nor this project's `estimated_tokens` serve as real token-counting or billing proof?

<details>
<summary>Show Reference Answer & Explanation</summary>

Model families use distinct BPE/SentencePiece vocabularies whose ratios vary 2x–3x across English, CJK, code, and compact JSON—and text heuristics miss tool schemas, multimodal image tiles, and reasoning thinking tokens. `estimated_tokens` is a deterministic offline test stub; production requires matched tokenizers or provider counting APIs before the call and real response `usage` telemetry for billing and calibration.

</details>

2. Why must ACL permission, trust, and effective-date gates always execute *before* relevance ranking and budget packing?

<details>
<summary>Show Reference Answer & Explanation</summary>

Treating security or freshness as soft ranking weights lets a high-similarity expired rule, unverified forum rumor, or restricted legal memo outscore valid evidence—consuming budget or leaking unauthorized data directly into the prompt. Access, trust, and effective dates are **hard boolean gates** that semantic similarity must never bypass.

</details>

3. What silent failure occurs if two conflicting high-authority sources (e.g., global policy vs. regional exception) share the same `dedupe_key`?

<details>
<summary>Show Reference Answer & Explanation</summary>

The selector treats them as interchangeable mirrors, keeping only the higher-priority item and dropping the other as `duplicate`. The model then sees a clean, conflict-free single policy and confidently violates the regional exception. Reserve `dedupe_key` strictly for true semantic mirrors sharing identical `section`, `required_permission`, and `trust`.

</details>

4. Why does a prompt-cache hit neither expand your context window nor guarantee that the assembled Context Pack is correct?

<details>
<summary>Show Reference Answer & Explanation</summary>

Prompt caching reuses computed KV tensors for identical prefixes to cut prefill cost and TTFT, but cached tokens still consume 100% of the window ceiling and still enter attention during decoding. Caching an outdated policy, conflicting state, or bloated tool catalog simply lets you serve wrong answers faster and cheaper.

</details>

5. When `required=true` context exceeds budget, contrast when to **fail closed**, **split tasks / isolate via subagents**, or apply **controlled compression**.

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Fail closed**: Required for compliance, approvals, payments, or core safety rules—never execute a model call with missing mandatory policies; return an explicit error to the caller.
- **Split / Subagent isolation**: Best when mandatory source material naturally exceeds a single window's effective comfort zone (such as auditing 30 large contracts), allowing isolated per-doc extraction before synthesis.
- **Controlled compression / offloading**: Best when bulky tool traces or long conversation histories inflated the required zone—apply observation masking and invariant-checked summarization before re-checking the budget gate.

</details>

6. Even though this selector achieves 100% order-independent determinism, why does that still not guarantee optimal task quality?

<details>
<summary>Show Reference Answer & Explanation</summary>

Determinism guarantees auditability, KV-cache stability, and reproducible regression diffs, but greedy per-chunk priority packing ignores **cross-chunk complementarity** (e.g., multi-hop questions needing Chunk A + Chunk B together) and cannot substitute for live model evaluations covering position sensitivity, multi-hop synthesis, citation validity, and prompt-injection resilience (Lesson 07).

</details>

## 8. Verified References

- [Python 3 Docs: `json`](https://docs.python.org/3/library/json.html) and [`unittest`](https://docs.python.org/3/library/unittest.html) (checked 2026-12-04)
- [JSON Schema 2020-12: Getting Started](https://json-schema.org/learn/getting-started-step-by-step) (checked 2026-12-04)
- [OpenAI API Docs: Compaction](https://developers.openai.com/api/docs/guides/compaction) (checked 2026-12-04)
- [Anthropic Docs: Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows) (checked 2026-12-04)

## Back to Index & Next Courses

Return to [[context-engineering/00-index|Context Engineering]], or continue onward to [[llm-api-integration/00-index|LLM API Integration]] and [[agent-memory/00-index|Agent Memory Systems]].
