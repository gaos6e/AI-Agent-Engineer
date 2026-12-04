---
title: "Garbage In, Garbage Out: Data Contracts and Provenance Lineage for AI Pipelines"
tags:
  - ai-agent-engineer
  - data-engineering
  - data-contracts
  - provenance
  - lineage
difficulty: intermediate
estimated_minutes: 25
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据工程与文档解析/01-AI数据管道的数据契约与血缘.md
translation_source_hash: d3eb7f18c3ea917e2a6be701529a1ccde454d9200aaf7d2e943d37efa5cb1e9f
translation_route: zh-CN/数据工程与文档解析/01-AI数据管道的数据契约与血缘
translation_default_route: zh-CN/数据工程与文档解析/01-AI数据管道的数据契约与血缘
---

# Garbage In, Garbage Out: Data Contracts and Provenance Lineage for AI Pipelines

> [!abstract] Core Mental Model
> - **Traditional software crashes with a 500 error; dirty AI data pipelines fail silently**: Empty parses, scrambled tables, corrupted bytes, and stale drafts do not raise database exceptions—they quietly degrade recall and breed confident, well-cited hallucinations.
> - **A Data Contract is an enforceable boundary between pipeline stages**: Express allowed formats, fail-closed quarantine rules, and required immutable metadata in machine-checked schemas so bad data never slips downstream unnoticed.
> - **Provenance & lineage trace every production citation back to raw source bytes**: A deterministic hash chain (`raw_sha256 -> parse_revision_sha256 -> element_id -> chunk_id`) unlocks instant root-cause debugging, incremental reparsing, and verifiable erasure.

## 1. The Problem & Intuition: A 100K USD Silent Parsing Failure

A fintech team shipped a compliance-advisory RAG agent. Weeks one and two looked spotless. In week three, product uploaded updated risk manuals (PDFs plus CSV exports). Three days later, an advisor reported: "The agent just told a client our cross-border transfer cap is 500K USD—the new policy dropped it to 200K USD!"

Debugging took a full engineering day and exposed a classic chain reaction:
1. The updated PDF used a custom subset font encoding; the parser wrapped extraction in `try ... except: text = ""` and silently emitted zero bytes.
2. Seeing zero chunks for the new file, the incremental syncer skipped replacement, leaving the old "500K USD" chunks live in the vector store.
3. Because nothing tracked `parse_revision` or raw file digests, engineers staring at the "500K USD" chunk in the vector store **had no way to tell which file version, parser version, or page had produced it**.

This is what makes AI data engineering uniquely treacherous: **LLMs are extraordinarily good at papering over missing, misaligned, or stale fragments with fluent prose.** Without enforceable contracts and lineage, pipeline corruption turns into **silent correctness degradation**.

## 2. Core Architecture: Immutable Raw Layer + Deterministic Lineage Chain

Treat ingestion as immutable, content-addressed stages rather than in-place mutations:

```mermaid
flowchart LR
    Src["1. Raw Immutable Bytes\n(source_uri + raw_sha256 + acl)"] --> Gate1["Entry Contract Gate\n(Magic Bytes / Size Budget / Strict UTF-8)"]
    Gate1 -- "Invalid / Malformed" --> Quar["Quarantine Queue\n(Error Codes + Redacted row_sha256)"]
    Gate1 -- "Valid Input" --> Parse["2. Parsed Structural IR\n(parse_revision_sha256 + element_id + Coordinates)"]
    Parse --> Chunk["3. Chunk Artifact Layer\n(chunk_id + element_spans + content_sha256)"]
    Chunk --> Idx["4. Retrieval Index Layer\n(index_entry_id + embedding_revision + acl_hash)"]
    Idx -. "Trace any live citation back" .-> Src
```

Four identity anchors keep the entire chain reproducible:

1. **`raw_sha256` (raw byte digest)**: Identify content by SHA-256 of raw bytes rather than filename or filesystem `mtime`. Renaming an unchanged file skips redundant work; changing a single decimal point always shifts `raw_sha256`.
2. **`parse_revision_sha256` (parse revision digest)**: SHA-256 over canonical JSON of `(raw_sha256, parser_name, parser_version, config_sha256)`. Upgrading from `docling-2.1` to `docling-2.4` or tweaking table-extraction flags shifts `parse_revision_sha256` automatically, triggering clean downstream recomputation without mixing revisions.
3. **`element_id` (structural element digest)**: Binds `(parse_revision_sha256, kind, location, text_sha256)` with an explicit coordinate space (such as `normalized-text-lines-1-based-inclusive-v1` or `pdf-page-bbox-pt-v1`) so every paragraph, list item, and table row maps cleanly back to its source span.
4. **End-to-end provenance propagation**: Downstream chunkers ([[knowledge-base-and-retrieval/02-modern-chunking-and-contextual-retrieval|Modern Chunking Strategies]]) and RAG citation renderers ([[rag/00-index|RAG]]) must preserve `element_id` and `section_path`.

> [!tip] Tri-State Entry Triage (`parsed` / `external_adapter_required` / `rejected`)
> Production entry gates need more than pass/crash. The bundled [[data-and-document-engineering/examples/document_parsing/inspect_documents.py|Offline Document Manifest Inspector]] demonstrates clean tri-state routing:
> - **`parsed`**: Parsed deterministically inside the current stage with full structural elements.
> - **`external_adapter_required`**: Recognized as PDF, OOXML (`.docx`/`.xlsx`/`.pptx`), or raster image; raw bytes and magic signatures are stamped safely and handed off to an isolated parser/OCR sandbox rather than blindly unzipped or read as text.
> - **`rejected`**: Extension/magic-byte mismatch (e.g., an HTML error page disguised as `.pdf`), byte budget overflow, invalid UTF-8, or symlink traversal—fails closed immediately with a deterministic issue code.

## 3. Code Practice: Before / After and Deterministic Provenance Stamping

### Before: Silent Error Swallowing and Filename Keys

```python
# Anti-pattern: swallows decoding & parsing failures, keys by filename, untraceable
from pathlib import Path

def ingest_naive(folder: Path) -> list[dict]:
    docs = []
    for p in folder.rglob("*"):
        if p.is_file():
            try:
                # errors="ignore" silently deletes corrupt bytes and alters meaning!
                text = p.read_text(encoding="utf-8", errors="ignore")
                docs.append({"id": p.name, "text": text})
            except Exception:
                pass  # Caller never learns a critical policy failed to parse
    return docs
```

### After: Bounded Reads, Magic-Byte Checks, and Deterministic Provenance (Python 3.12+)

```python
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
from typing import Any


def canonical_json(obj: Any) -> str:
    """Deterministic JSON serialization preventing key-order or NaN hash drift."""
    return json.dumps(
        obj,
        ensure_ascii=False,
        allow_nan=False,
        sort_keys=True,
        separators=(",", ":"),
    )


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_text(text: str) -> str:
    return sha256_bytes(text.encode("utf-8"))


def compute_parse_revision(
    *,
    raw_sha256: str,
    parser_name: str,
    parser_version: str,
    config: dict[str, Any],
) -> tuple[str, str]:
    """Bind raw bytes, parser identity, and config into one reproducible parse revision."""
    config_sha256 = sha256_text(canonical_json(config))
    revision = sha256_text(
        canonical_json(
            {
                "raw_sha256": raw_sha256,
                "parser": parser_name,
                "parser_version": parser_version,
                "config_sha256": config_sha256,
            }
        )
    )
    return config_sha256, revision


def detect_magic_type(prefix: bytes) -> str | None:
    """Verify file signatures via magic bytes instead of trusting filename suffixes."""
    if prefix.startswith(b"%PDF-"):
        return "application/pdf"
    if prefix.startswith((b"PK\x03\x04", b"PK\x05\x06")):
        return "application/zip"
    if prefix.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    probe = prefix.lstrip().lower()
    if probe.startswith((b"<!doctype html", b"<html")):
        return "text/html"
    return None


@dataclass(frozen=True)
class ProvenanceRecord:
    relative_path: str
    raw_sha256: str
    parser_name: str
    parser_version: str
    config_sha256: str
    parse_revision_sha256: str
    status: str
    issue_code: str | None = None


def verify_and_stamp(
    file_path: Path,
    root: Path,
    *,
    parser_name: str = "contract-inspector",
    parser_version: str = "1.0.0",
    config: dict[str, Any] | None = None,
    max_bytes: int = 2_000_000,
) -> ProvenanceRecord:
    """Fail-closed intake gate: bounded read + magic-byte validation + lineage stamping."""
    rel = file_path.relative_to(root).as_posix()
    cfg = config or {"normalization": "LF+NFC"}

    with file_path.open("rb") as fh:
        raw = fh.read(max_bytes + 1)
    if len(raw) > max_bytes:
        return ProvenanceRecord(rel, "", parser_name, parser_version, "", "", "rejected", "read_budget_exceeded")

    raw_hash = sha256_bytes(raw)
    cfg_hash, rev_hash = compute_parse_revision(
        raw_sha256=raw_hash,
        parser_name=parser_name,
        parser_version=parser_version,
        config=cfg,
    )

    magic = detect_magic_type(raw[:512])
    ext = file_path.suffix.lower()
    if ext == ".pdf" and magic != "application/pdf":
        return ProvenanceRecord(rel, raw_hash, parser_name, parser_version, cfg_hash, rev_hash, "rejected", "media_type_mismatch")
    if magic == "application/pdf":
        return ProvenanceRecord(rel, raw_hash, parser_name, parser_version, cfg_hash, rev_hash, "external_adapter_required", "route_to_pdf_sandbox")

    try:
        raw.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        return ProvenanceRecord(rel, raw_hash, parser_name, parser_version, cfg_hash, rev_hash, "rejected", "invalid_utf8_strict")

    return ProvenanceRecord(rel, raw_hash, parser_name, parser_version, cfg_hash, rev_hash, "parsed")


if __name__ == "__main__":
    cfg = {"normalization": "LF+NFC", "table_mode": "accurate"}
    c_hash, rev1 = compute_parse_revision(
        raw_sha256=sha256_bytes(b"sample content"),
        parser_name="docling",
        parser_version="2.10.0",
        config=cfg,
    )
    _, rev2 = compute_parse_revision(
        raw_sha256=sha256_bytes(b"sample content"),
        parser_name="docling",
        parser_version="2.11.0",
        config=cfg,
    )
    print("Same bytes, parser upgraded -> revision changed:", rev1 != rev2)
    print("config_sha256:", c_hash[:16], "rev1:", rev1[:16], "rev2:", rev2[:16])
```

Notice the bounded read pattern `fh.read(max_bytes + 1)`: checking `stat().st_size` alone is vulnerable to TOCTOU races when a file grows between check and read. Reading at most `max_bytes + 1` enforces the memory cap deterministically regardless of concurrent writers.

## 4. Engineering Tradeoffs: Strict Fail-Closed vs. Best-Effort Ingestion

| Dimension | Strict Fail-Closed + Quarantine | Best-Effort (`errors="ignore"` + Swallowed Exceptions) |
| --- | --- | --- |
| **Day-1 setup effort** | Requires explicit schemas and quarantine alerting | Quick 5-minute script |
| **Long-term ops burden** | Low (malformed inputs fail fast with exact reason codes) | High (chasing silent downstream hallucinations) |
| **Index integrity risk** | Low (bad files isolate without corrupting live indexes) | High (dropped sections, garbled digits, stale ghosts) |
| **Recommended fit** | **All production RAG, compliance, and enterprise knowledge bases** | Throwaway exploratory scripts only |

## 5. Self-Check

1. **Why must `parse_revision_sha256` hash `parser_version` and `config_sha256` alongside `raw_sha256`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Identical source bytes yield different structural elements, tables, and coordinates across parser upgrades (e.g., Docling 2.1 vs. 2.4) or config changes (OCR thresholds, table mode). Hashing only `raw_sha256` tricks caches into skipping needed reparses after a parser fix and allows mismatched element schemas to mix inside downstream indexes. Combining `(raw_sha256, parser, parser_version, config_sha256)` guarantees deterministic incremental rebuilds and reproducible audits.

</details>

2. **An upstream scraper accidentally saves an HTML 502 error page as `policy_2026.pdf`. What happens if your ingestion pipeline routes purely by `.pdf` extension without magic-byte verification?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Three cascading failures: (1) wasted GPU/CPU compute (or native C/C++ parser crashes) inside the PDF cluster; (2) silent document drop or empty-text replacement if errors are swallowed, leaving outdated policies live; and (3) painful debugging. Microsecond magic-byte inspection detects `declared=application/pdf, detected=text/html`, immediately emits `media_type_mismatch`, and quarantines the file before downstream damage occurs.

</details>

3. **Why should intake readers enforce size limits via `fh.read(max_bytes + 1)` rather than relying exclusively on `os.stat(path).st_size`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Relying only on `st_size` exposes a TOCTOU (Time-of-Check to Time-of-Use) race if another process appends to the file between `stat()` and `read()`, and fails on special files or streams reporting zero size. Reading at most `max_bytes + 1` bytes enforces an exact upper bound in memory and rejects oversized files deterministically.

</details>

## 6. Verified References

- JSON Schema Specification, [JSON Schema Draft 2020-12](https://json-schema.org/draft/2020-12/json-schema-core)
- W3C Recommendation, [PROV-DM: The PROV Data Model](https://www.w3.org/TR/prov-dm/)
- Bundled course lab: [[data-and-document-engineering/examples/document_parsing/inspect_documents.py|Offline Document Manifest Inspector]] and [[data-and-document-engineering/examples/document_parsing/document-manifest.schema.json|Document Manifest Schema]]
