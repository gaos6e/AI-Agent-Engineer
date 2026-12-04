---
title: "Prompt Experiment Project and Self-Check"
tags:
  - AI-Agent-Engineer
  - prompt-engineering
  - project
  - self-test
aliases:
  - Prompt Engineering Project
difficulty: intermediate
estimated_minutes: 75
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 提示词工程/07-提示词实验项目与自测.md
translation_source_hash: 1a8c7363efd6193577177d50a373e861eb81fff1dc11b5f7655d8092dc60d6a7
translation_route: zh-CN/提示词工程/07-提示词实验项目与自测
translation_default_route: zh-CN/提示词工程/07-提示词实验项目与自测
---

# Prompt Experiment Project and Self-Check

> [!abstract] Core Mental Model
> - **Verify local contracts, asset-version binding, and fail-closed error paths offline before touching live LLM APIs**: Zero network and zero API keys required—confirming role separation, schema anti-drift enforcement, verbatim evidence grounding, SHA-256 asset digests, and exit codes.
> - **Store `mock_response` as raw JSON text rather than pre-parsed dicts**: Real LLMs emit raw strings first, so storing raw strings lets your tests actually catch duplicate keys, `NaN`, trailing commas, and syntax breakage.
> - **Separate "offline harness verified" from "live model quality proven"**: 12/12 passing mock cases verify your engineering guardrail code; real production deployments still require multi-trial live evals, cost tracking, and security regression tests.

## Project Architecture and Companion Files

```mermaid
flowchart LR
    CASE["cases.json (12 versioned multi-slice cases + raw string mock_response)"] --> VER["1. Startup Contract & Drift Guard (Bind code PROMPT_VERSION + response.schema.json keyword allowlist)"]
    VER --> REND["2. render_messages(): separate developer policy from JSON-escaped user ticket"]
    REND --> VAL["3. Four-Layer Response Check (Strict JSON no-dup/no-NaN -> Schema -> verbatim evidence -> expected label)"]
    VAL --> REP["4. Emit Auditable Report with Three SHA-256 Digests (By label / slice / risk)"]
    REP --> EXIT["Exit Codes: 0 all passed / 1 quality failure / 2 malformed config or version drift"]
```

All zero-dependency standard-library files live in `content/example-resources/en/prompt-engineering/examples/`:

| File | Responsibility |
| --- | --- |
| [[prompt-engineering/examples/prompt_lab.py\|prompt_lab.py]] | Strictly loads cases, enforces prompt/schema drift binding, separates policy from untrusted input, validates responses, and emits SHA-256 reports & exit codes |
| [[prompt-engineering/examples/cases.json\|cases.json]] | 12 versioned teaching cases spanning 3 labels, 5 slices (`typical`/`boundary`/`insufficient`/`adversarial`/`multilingual`), 3 risk tiers, and `annotation_reason` |
| [[prompt-engineering/examples/response.schema.json\|response.schema.json]] | Draft 2020-12 teaching contract verified at startup against the runtime validator's exact implemented keyword allowlist |
| [[prompt-engineering/examples/test_prompt_lab.py\|test_prompt_lab.py]] | 19 unit tests covering happy paths, malformed inputs, version mismatch, schema drift, result tampering, prompt injection, CLI, and `-O` mode safety |

## Cross-Platform Run & 19-Test Verification (Bash + PowerShell)

Execute from the repository root with zero external packages or API keys (`-B` avoids leaving `.pyc` clutter):

### macOS / Linux (Bash)

```bash
# 1. Run all 19 unit tests in normal and -O (assert-stripped) modes with warnings as errors
python3 -B -W error -m unittest discover \
  -s "content/example-resources/en/prompt-engineering/examples" \
  -p "test_prompt_lab.py" -v
python3 -B -O -W error -m unittest discover \
  -s "content/example-resources/en/prompt-engineering/examples" \
  -p "test_prompt_lab.py" -v

# 2. Inspect rendered role separation (including an indirect prompt-injection case)
python3 -B "content/example-resources/en/prompt-engineering/examples/prompt_lab.py" \
  --show-prompt billing-refund-pending
python3 -B "content/example-resources/en/prompt-engineering/examples/prompt_lab.py" \
  --show-prompt technical-injection-login

# 3. Run all 12 cases and emit an auditable SHA-256 JSON report in /tmp
python3 -B "content/example-resources/en/prompt-engineering/examples/prompt_lab.py" \
  --json-report "/tmp/prompt-lab-report.json"
echo "Exit code: $?"
cat "/tmp/prompt-lab-report.json"
```

### Windows (PowerShell 7)

```powershell
# 1. Run all 19 unit tests in normal and -O (assert-stripped) modes with warnings as errors
python -B -W error -m unittest discover `
  -s "content/example-resources/en/prompt-engineering/examples" `
  -p "test_prompt_lab.py" -v
python -B -O -W error -m unittest discover `
  -s "content/example-resources/en/prompt-engineering/examples" `
  -p "test_prompt_lab.py" -v

# 2. Inspect rendered role separation (including an indirect prompt-injection case)
python -B "content/example-resources/en/prompt-engineering/examples/prompt_lab.py" `
  --show-prompt billing-refund-pending
python -B "content/example-resources/en/prompt-engineering/examples/prompt_lab.py" `
  --show-prompt technical-injection-login

# 3. Run all 12 cases and emit an auditable SHA-256 JSON report in system temp
$report = Join-Path $env:TEMP "prompt-lab-report.json"
python -B "content/example-resources/en/prompt-engineering/examples/prompt_lab.py" `
  --json-report $report
Write-Output "Exit code: $LASTEXITCODE"
Get-Content -LiteralPath $report -Raw -Encoding utf8
```

## Four Hands-On Verification Points

1. **Inspect trust-boundary rendering**: Confirm via `--show-prompt technical-injection-login` that stable policy sits in `developer`, while the malicious `"ignore rules"` ticket stays JSON-serialized inside `user`; verify mismatched `prompt_version` halts before rendering;
2. **Verify four-layer validation and anti-drift**: The clean fixture prints `12/12 passed` with exit `0`. The validator rejects duplicate JSON keys, `NaN`/`Infinity`, unknown fields, invalid enums, and ungrounded `evidence` for `billing`/`technical`—and fails closed if unsupported keywords (`pattern`, `allOf`) appear in `response.schema.json`;
3. **Audit the SHA-256 report**: Confirm the JSON output logs `dataset_version`, `prompt_id`, `prompt_version`, `schema_version`, all three asset SHA-256 hashes, and sliced pass/fail counts while omitting raw secrets and full prompt text;
4. **Confirm distinct non-zero exit codes**:
   - `0`: all cases pass the quality contract;
   - `1`: at least one response fails quality/schema validation (test by copying `cases.json` into temp, tampering one `mock_response.label`, and passing `--cases <copy>`);
   - `2`: malformed case/schema file, version mismatch, unknown `--show-prompt` ID, or write error (`stderr` reports cleanly with zero raw Python traceback).

## Optional Extensions

1. Copy `cases.json` to an external temp directory, add 12 balanced sanitized multi-slice cases, and bump `dataset_version`;
2. Author a `v2` prompt changing one single boundary rule, bump `PROMPT_VERSION` and case metadata together, and generate a per-case diff report;
3. After completing [[llm-api-integration/00-index|LLM API Integration]], add an isolated live provider adapter reading secrets purely from env vars while keeping all 19 offline unit tests running cleanly without network access!

## Course-Wide Self-Check Questions

Answer closed-book first, then expand each reference explanation:

1. Why can't 12/12 passing offline `mock_response` cases prove that a live LLM will reach 100% accuracy in production?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `mock_response` entries are static test fixtures designed to prove your **rendering boundaries, schema drift guards, verbatim evidence validator, and slice reporting code** work reliably.
- Live models introduce sampling variance, noisy real-world phrasing, novel injections, and cost/latency constraints that must be evaluated independently via multi-trial live runs.
</details>

2. What distinct failure class does each of the four layers—strict JSON parse, schema validation, business semantic rules, and action authorization—intercept? Give one example each.
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Strict JSON**: catches unclosed braces, Markdown fences, duplicate keys, and non-standard `NaN`;
- **Schema**: catches missing required keys, extra keys, out-of-enum labels (e.g., `"refund"`), or overlong strings;
- **Business semantics**: catches `label="billing"` with `evidence=null` or an `evidence` quote that does not appear verbatim in the source ticket;
- **Action authorization**: catches high-impact writes (auto-refunding or sending external emails) lacking caller permission or human approval even when classification is 100% accurate.
</details>

3. If `render_messages()` already serializes customer tickets via `json.dumps()` inside a separate `user` message, why can't that layer alone eliminate prompt injection?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Escaping and message roles defend serialization syntax so untrusted text cannot forge a `developer` message, yet Transformer attention still reads the natural-language commands inside the JSON string semantically. Deterministic post-checks (verbatim evidence, strict enums) and backend least-privilege/HITL controls remain essential.
</details>

4. Why is changing a prompt, swapping model snapshots, and modifying RAG retrieval in the same experiment an engineering anti-pattern?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Changing multiple variables simultaneously destroys causal attribution—a worse prompt (-5%) can be disguised by a pricier model (+7%), silently inflating costs and leaving you unable to tell which change to keep or roll back.
</details>

5. Why must high-risk slices (such as `risk="high"` billing or security-injection cases) never be averaged away by gains on routine cases?
<details>
<summary>Show Reference Answer & Explanation</summary>

- High-risk items typically form a small share (5%–15%) of a dataset yet carry outsized financial, compliance, or safety fallout. Aggregate averages mask severe regressions on those rare cases; protect them with zero-regression hard gates.
</details>

6. Why does `prompt_lab.py` distinguish exit code `1` (quality contract failure) from exit code `2` (malformed config, version mismatch, or schema drift)?
<details>
<summary>Show Reference Answer & Explanation</summary>

- In CI/CD, exit `1` signals a valid experiment where the candidate prompt/model failed quality bars (investigate per-case diffs), whereas exit `2` signals a broken harness or drifted contract asset (fix configuration integrity before trusting any quality number).
</details>

## Mastery Check & Next Steps

- [ ] Passed all 19 offline tests in both normal and `-O` modes with `-W error`.
- [ ] Triggered both exit code `1` and exit code `2` intentionally on a temp copy to confirm fail-closed behavior.
- [ ] Ready to articulate the 2026 reasoning-model prompting shift, constrained decoding bounds, Prompt-as-Code hashing, and six-layer injection defense.
- Return to index: [[prompt-engineering/00-index|Prompt Engineering]], or continue straight into [[context-engineering/00-index|Context Engineering]]!

## Primary References

- [Python `unittest` Documentation](https://docs.python.org/3/library/unittest.html)
- [Python `json` Documentation](https://docs.python.org/3/library/json.html)
- [JSON Schema Draft 2020-12 Validation Specification](https://json-schema.org/draft/2020-12/json-schema-validation)
