---
title: "Capstone Project: Multi-Format Document Parsing and Data Cleaning Verification Pipeline"
tags:
  - ai-agent-engineer
  - data-engineering
  - document-parsing
  - data-cleaning
  - capstone
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据工程与文档解析/07-综合实战-多格式文档解析与清洗验证流水线.md
translation_source_hash: 3b986cda9d1864d544bbc2c3d6348ce3785ec31adeccd7b3a35c7d17927717e4
translation_route: zh-CN/数据工程与文档解析/07-综合实战-多格式文档解析与清洗验证流水线
translation_default_route: zh-CN/数据工程与文档解析/07-综合实战-多格式文档解析与清洗验证流水线
---

# Capstone Project: Multi-Format Document Parsing and Data Cleaning Verification Pipeline

> [!abstract] Core Mental Model
> - **Two verified offline engines working end to end**: This capstone brings together the repository's two zero-dependency Python standard-library labs—the **Deterministic Agent Run Cleaner (10 tests)** and the **Offline Document Manifest Inspector (27 tests)**—forming a complete intake, triage, parsing, and provenance pipeline.
> - **Every contract violation fails closed with an auditable fingerprint**: Invalid UTF-8 bytes, HTML masquerading as `.pdf`, OOXML containers, symlinks, duplicate JSON keys, and budget overflows all emit deterministic error codes, non-zero exit statuses, and reproducible SHA-256 parse revisions.
> - **All 37 unit tests run offline in milliseconds**: Verify every invariant locally today, then extend the pipeline with custom downstream adapters and deduplication checks.

## 1. Bundled Lab Inventory and End-to-End Architecture

Both offline labs live inside `content/example-resources/en/data-and-document-engineering/examples/` and can be opened directly via the links below:

| Module | Source Files | Verified Engineering Invariants | Unit Tests |
| --- | --- | --- | --- |
| **Module A: Deterministic Log Cleaning & Redacted Triage** | [[data-and-document-engineering/examples/data_cleaning/clean_agent_runs.py\|clean_agent_runs.py]], [[data-and-document-engineering/examples/data_cleaning/dirty_agent_runs.csv\|dirty_agent_runs.csv]], [[data-and-document-engineering/examples/data_cleaning/test_clean_agent_runs.py\|test_clean_agent_runs.py]] | Exact header contract, UTC ISO-8601 normalization, preserved internal whitespace, first-occurrence ID reservation, `row_sha256` redacted issue report, atomic temp-file publication | **10 tests** |
| **Module B: Multi-Format Document Parsing & Provenance Manifest** | [[data-and-document-engineering/examples/document_parsing/inspect_documents.py\|inspect_documents.py]], [[data-and-document-engineering/examples/document_parsing/document-manifest.schema.json\|document-manifest.schema.json]], [[data-and-document-engineering/examples/document_parsing/test_inspect_documents.py\|test_inspect_documents.py]] | Bounded byte reads (anti-TOCTOU), magic-byte spoofing rejection, strict UTF-8/NFC, HTML/MD/CSV/JSON structural extraction, `parse_revision_sha256`, tri-state gates (`pass` / `review_required` / `fail`) | **27 tests** |

```mermaid
flowchart LR
    subgraph ModA["Module A: Run Log Cleaner (clean_agent_runs.py)"]
        CSV["dirty_agent_runs.csv\n(BOM / Mixed TZs / Dup IDs / Bad Latency)"] --> CleanRow["Deterministic Row Contract\n(ID Reservation + UTC Normalization)"]
        CleanRow -- "Valid Rows" --> Stage1["Atomic Publish\ncleaned_runs.csv"]
        CleanRow -- "Invalid Rows" --> Stage2["Redacted Triage Report\nissues.csv (with row_sha256)"]
    end

    subgraph ModB["Module B: Document Manifest Inspector (inspect_documents.py)"]
        Dir["Multi-Format Intake Dir\n(.md / .html / .csv / .json / .pdf / .docx)"] --> Gate["Bounded Read + Magic Bytes + Reject Symlinks"]
        Gate -- "Supported Text Formats" --> IR["Strict Decode + Structural Elements\n(section_path + line coords + element_id)"]
        Gate -- "PDF / OOXML / Images" --> Ext["Mark external_adapter_required\n(Route to Isolated Sandbox)"]
        Gate -- "Mismatch / Corrupt / Oversize" --> Rej["Mark rejected + Exact Issue Code"]
        IR & Ext & Rej --> Manifest["Deterministic JSON Manifest\n(document-manifest.schema.json)"]
    end
```

## 2. Step 1: Run All 37 Bundled Offline Unit Tests

From the repository root, run both suites to verify all **10 + 27 = 37 tests** pass locally:

**Bash (macOS / Linux)**

```bash
python3 -m unittest discover -s "content/example-resources/en/data-and-document-engineering/examples/data_cleaning" -v
python3 -m unittest discover -s "content/example-resources/en/data-and-document-engineering/examples/document_parsing" -v
```

**PowerShell (Windows)**

```powershell
python -m unittest discover -s "content\example-resources\en\data-and-document-engineering\examples\data_cleaning" -v
python -m unittest discover -s "content\example-resources\en\data-and-document-engineering\examples\document_parsing" -v
```

Expect `Ran 10 tests ... OK` and `Ran 27 tests ... OK`.

## 3. Step 2: Execute Both CLIs and Inspect Their Outputs

### 3.1 Clean Dirty Agent Run Logs with `clean_agent_runs.py`

Notice the CLI refuses overlapping paths and requires `--overwrite` before replacing existing files:

**Bash (macOS / Linux)**

```bash
mkdir -p /tmp/aae_data_lab
python3 "content/example-resources/en/data-and-document-engineering/examples/data_cleaning/clean_agent_runs.py" \
  --input "content/example-resources/en/data-and-document-engineering/examples/data_cleaning/dirty_agent_runs.csv" \
  --output /tmp/aae_data_lab/cleaned.csv \
  --report /tmp/aae_data_lab/issues.csv \
  --overwrite
cat /tmp/aae_data_lab/issues.csv
```

**PowerShell (Windows)**

```powershell
New-Item -ItemType Directory -Force -Path "$env:TEMP\aae_data_lab" | Out-Null
python "content\example-resources\en\data-and-document-engineering\examples\data_cleaning\clean_agent_runs.py" `
  --input "content\example-resources\en\data-and-document-engineering\examples\data_cleaning\dirty_agent_runs.csv" `
  --output "$env:TEMP\aae_data_lab\cleaned.csv" `
  --report "$env:TEMP\aae_data_lab\issues.csv" `
  --overwrite
Get-Content "$env:TEMP\aae_data_lab\issues.csv"
```

Verify three behaviors:
1. Stdout prints `accepted=3 rejected=5 reasons=...`, assigning one primary deterministic reason code per rejected row.
2. `issues.csv` contains only `line,run_id,reason,row_sha256`—never copying potentially sensitive user queries into issue logs.
3. `cleaned.csv` standardizes every `started_at` timestamp to UTC (`Z`), normalizes `status` into `success` / `error` / `cancelled`, and preserves internal whitespace inside multiline queries.

### 3.2 Inspect a Mixed Multi-Format Directory with `inspect_documents.py`

Create a sample intake directory containing valid Markdown, HTML with an embedded `<script>` and table, and an HTML 502 page disguised as `.pdf`:

**Bash (macOS / Linux)**

```bash
mkdir -p /tmp/aae_doc_input
printf '# Expense Policy\n\n## Rail Travel\n\nStandard rail fares are reimbursed in full.\n' > /tmp/aae_doc_input/policy.md
printf '<html><script>alert(1)</script><h1>Caps</h1><table><tr><th>Tier</th><th>Max</th></tr><tr><td>Tier-1</td><td>250</td></tr></table></html>' > /tmp/aae_doc_input/rates.html
printf '<!doctype html><html><body>502 Bad Gateway</body></html>' > /tmp/aae_doc_input/fake.pdf

python3 "content/example-resources/en/data-and-document-engineering/examples/document_parsing/inspect_documents.py" \
  /tmp/aae_doc_input \
  --output /tmp/aae_data_lab/manifest.json
echo "Exit code: $?"
```

**PowerShell (Windows)**

```powershell
$inDir = Join-Path $env:TEMP "aae_doc_input"
New-Item -ItemType Directory -Force -Path $inDir | Out-Null
"# Expense Policy`n`n## Rail Travel`n`nStandard rail fares are reimbursed in full.`n" | Set-Content -Path (Join-Path $inDir "policy.md") -Encoding utf8 -NoNewline
"<html><script>alert(1)</script><h1>Caps</h1><table><tr><th>Tier</th><th>Max</th></tr><tr><td>Tier-1</td><td>250</td></tr></table></html>" | Set-Content -Path (Join-Path $inDir "rates.html") -Encoding utf8 -NoNewline
"<!doctype html><html><body>502 Bad Gateway</body></html>" | Set-Content -Path (Join-Path $inDir "fake.pdf") -Encoding utf8 -NoNewline

python "content\example-resources\en\data-and-document-engineering\examples\document_parsing\inspect_documents.py" `
  $inDir `
  --output "$env:TEMP\aae_data_lab\manifest.json"
Write-Host "Exit code: $LASTEXITCODE"
```

Inspect the generated `manifest.json`:
1. **Exit code is `2` (fail-closed)** and `summary.gate == "fail"` because `fake.pdf` trips `media_type_mismatch` (declared `application/pdf`, detected `text/html`).
2. `rates.html` strips `<script>alert(1)</script>` completely, emits normalized `table_row` JSON with exact line spans, and binds `section_path: ["Caps"]`.
3. `policy.md` stamps every element with an immutable `element_id` (`elm_<sha256>`), `text_sha256`, `location.coordinate_space`, and `section_path: ["Expense Policy", "Rail Travel"]`.
4. Passing an `--output` path located inside the scanned root is explicitly rejected so generated manifests can never recursively feed back into subsequent scans.

## 4. Five Production-Grade Details Worth Studying in the Source

Open [[data-and-document-engineering/examples/document_parsing/inspect_documents.py|inspect_documents.py]] and study five deliberate defensive patterns:

| Location | Engineering Technique | Production Hazard Eliminated |
| --- | --- | --- |
| `_read_bounded_bytes` | `handle.read(maximum + 1)` | Prevents TOCTOU growth races and OOM amplification between `stat()` and `read()` |
| `strict_json_loads` | `object_pairs_hook=_unique_object` + `parse_constant=_reject_constant` | Blocks JSON smuggling via duplicate keys and rejects non-standard `NaN`/`Infinity` |
| `_decode_text` | `errors="strict"` + NUL & C0 control scans | Eliminates silent mojibake; separates fatal corruption (`\x00` -> `error`) from reviewable warnings |
| `_parse_revision_sha256` | Hashes `raw_sha256 + parser + parser_version + config_sha256` | Forces deterministic cache invalidation whenever parser version or flags change |
| `_publish_outputs` (`clean_agent_runs.py`) | Same-directory `NamedTemporaryFile` + `staged.replace(target)` | Atomic file swaps preventing truncated artifacts if a job crashes mid-write |

## 5. Hands-On Extension Challenges

Keeping all 37 baseline tests green, try implementing two practical extensions:

1. **Challenge 1: Bridge Manifest IR to Downstream Chunking**
   Write a 40-line adapter script reading `manifest.json`, filtering `status == "parsed"` documents, stamping `tenant_id` and `acl`, and exporting valid `corpus.json` input for [[knowledge-base-and-retrieval/examples/chunking/chunking_lab.py|Structured Chunking Lab]] so `structured_chunks()` passes validation cleanly.
2. **Challenge 2: Exact Duplicate Detection Summary**
   Without altering per-document `status`, add a `duplicate_raw_sha256_groups` field to `manifest["summary"]` grouping distinct `relative_path` entries that share an identical `raw_sha256`, backed by new unit tests.

## 6. Self-Check

1. **When a valid PDF (starting with `%PDF-`) sits inside the scanned directory, what `summary.gate` and process exit code does `inspect_documents.py` return, and why is it not `pass` (exit code 0)?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A valid PDF is recorded with `status: "external_adapter_required"` and a `warning` issue. With zero errors and at least one external-adapter warning, `summary.gate` becomes `"review_required"` and the CLI exits with status `2` (only `gate == "pass"` exits `0`). This guarantees CI/ingestion orchestrators never mistake a partially scanned directory requiring sandboxed PDF/OCR adapters for a fully parsed, ready-to-publish batch.

</details>

2. **Why does `strict_json_loads` explicitly reject duplicate JSON object keys (like `{"limit": 100, "limit": 999}`) and `NaN`/`Infinity` constants?**

<details>
<summary>Show Reference Answer & Explanation</summary>

RFC 8259 leaves duplicate-key behavior unspecified across parsers (first-wins vs. last-wins vs. error), enabling JSON-smuggling attacks across microservice boundaries. Similarly, Python's default `json.loads` accepts `NaN` and `Infinity`, which break strict JSON consumers like JavaScript, Go, and PostgreSQL JSONB. Failing closed at intake eliminates cross-system parsing mismatches early.

</details>

3. **In `clean_agent_runs.py`, why must `_stage_csv` create temporary files inside `destination.parent` instead of `/tmp` before calling `replace()`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`os.replace()` (`rename`) is only atomic within the same filesystem mount/volume. Staging in `/tmp` (often a separate `tmpfs` mount) and replacing into `/var/data` either fails with `EXDEV` (`Invalid cross-device link`) or degrades into a non-atomic byte copy. Staging in `destination.parent` guarantees same-filesystem atomic publication.

</details>

## 7. Verified References

- RFC 8259, [The JavaScript Object Notation (JSON) Data Interchange Format](https://datatracker.ietf.org/doc/html/rfc8259)
- Bundled course labs: [[data-and-document-engineering/examples/document_parsing/inspect_documents.py|inspect_documents.py]], [[data-and-document-engineering/examples/document_parsing/document-manifest.schema.json|document-manifest.schema.json]], and [[data-and-document-engineering/examples/data_cleaning/clean_agent_runs.py|clean_agent_runs.py]]
- Next course in the track: [[knowledge-base-and-retrieval/00-index|Knowledge Bases, Chunking, and Vector Retrieval]]
