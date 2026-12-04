---
title: "Data Cleaning, Deduplication, and Normalization: MinHash/SimHash, Encoding Traps, and Quarantine Triage"
tags:
  - ai-agent-engineer
  - data-engineering
  - data-cleaning
  - minhash
  - simhash
  - unicode
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据工程与文档解析/02-数据清洗、去重与规范化.md
translation_source_hash: 39c9cad0b9ccafbad4cc1d9940b31072e8b48744327193e446c5925f8122f417
translation_route: zh-CN/数据工程与文档解析/02-数据清洗、去重与规范化
translation_default_route: zh-CN/数据工程与文档解析/02-数据清洗、去重与规范化
---

# Data Cleaning, Deduplication, and Normalization: MinHash/SimHash, Encoding Traps, and Quarantine Triage

> [!abstract] Core Mental Model
> - **Normalization is lossy—preserve structural whitespace and exact typography**: Running `" ".join(text.split())` across a corpus destroys Python indentation, YAML hierarchy, and table alignment. Normalize line endings (CRLF -> LF) and Unicode NFC for stored text, reserving NFKC strictly for search-token channels.
> - **Deduplication defends Top-K retrieval diversity**: 20%–45% of real enterprise wikis and email corpora are near-duplicate drafts and forwards. Use exact SHA-256 first, **MinHash + LSH** for long edited documents, and **SimHash** for high-scale short/web corpora—strictly scoped inside tenant and ACL boundaries.
> - **Quarantine triage must never leak raw PII or overwrite source files**: Publish outputs atomically (`tmp` + `os.replace`), log redacted row fingerprints (`row_sha256`) with deterministic reason codes, and keep raw inputs immutable.

## 1. The Problem & Intuition: Three Invisible Data Traps That Ruin RAG

Even when incoming files look like clean `.txt`, `.md`, and `.csv`, three quiet traps routinely break retrieval:

1. **Encoding and invisible-character poisons**: Excel-exported UTF-8 CSVs begin with a **UTF-8 BOM (`\xef\xbb\xbf`)**, turning column `run_id` into `"\ufeffrun_id"` and breaking schema checks; macOS filenames and PDF text streams often use **NFD decomposed sequences** (`e` + combining accent) that look identical to NFC `é` yet fail exact matching and byte hashes; embedded NUL bytes (`\x00`) and zero-width spaces (`\u200b`) silently split tokens or crash native C extensions.
2. **Near-duplicate flooding**: An engineering org indexed Confluence alongside archived backup folders, ingesting 11 copies of the same travel policy differing only by footer export timestamps. When users asked about rail reimbursement, all 5 Top-K slots went to copies of the main policy, crowding out the international exception addendum at rank 12.
3. **Destructive whitespace scrubbing**: Running `re.sub(r"\s+", " ", text)` over technical docs collapses Python snippets, YAML manifests, and Markdown tables into broken single-line strings.

## 2. Cleaning, Normalization, and Two-Stage Deduplication Pipeline

```mermaid
flowchart LR
    Raw["Raw Text / CSV Stream"] --> Decode["1. Strict Decoding & Control Gate\n(Consume BOM / Ban errors='ignore' / Reject NUL)"]
    Decode --> Norm["2. Structure-Preserving Normalization\n(CRLF->LF / Unicode NFC / Keep Code Indents)"]
    Norm --> Exact["3. Exact Deduplication\n(Normalized Content SHA-256)"]
    Exact -- "Hit" --> DedupLog["Link Duplicate to Canonical ID"]
    Exact -- "Miss" --> Near["4. Near-Duplicate Detection\n(MinHash+LSH or SimHash)"]
    Near -- "Jaccard >= 0.85" --> Cluster["Keep Authoritative Revision\n(Scoped Strictly Inside Tenant + ACL!)"]
    Near -- "Unique Content" --> Publish["5. Atomic Publication\n(Cleaned Output + Redacted Issue Report)"]
```

> [!warning] Hard Security Boundary: Never Deduplicate Across Tenants or ACLs
> If Tenant A (`acl=["finance"]`) and Tenant B (`acl=["engineering"]`) both upload the same industry PDF, merging them globally under Tenant A's ACL makes the document vanish for Tenant B; merging ACLs blindly risks privilege escalation if Tenant A later annotates that document ID. **Rule: partition deduplication buckets strictly by `(tenant_id, acl_canonical_hash)`—or deduplicate only physical content blobs while maintaining separate per-tenant metadata records.**

### Unicode Normalization Tradeoff: NFC vs. NFKC

| Form | Behavior | Example Effect | Where to Use |
| --- | --- | --- | --- |
| **NFC** | Canonical composition (merges combining accents, preserves typography) | `e` + `\u0301` -> `é`; `10²` stays `10²` | **Default for stored canonical text and quoted citations**—consistent hashes without corrupting exponents or formulas |
| **NFKC** | Compatibility composition (flattens full-width digits, ligatures, superscripts) | `ﬁ` -> `fi`; `２０２６` -> `2026`; `10²` -> `102` | **Lexical search/BM25 analyzer channel only**—improves query matching without mutating citable source text |

### Near-Duplicate Detection: MinHash + LSH vs. SimHash

Pairwise edit distance is $O(N^2)$ and unusable beyond a few thousand documents. Production pipelines rely on two locality-sensitive hashing techniques:

1. **MinHash + LSH (Locality-Sensitive Hashing)**:
   - Represent each document as a set of $k$-gram shingles. Apply $m$ independent hash permutations and keep the minimum value per permutation to build a compact signature (e.g., 128 integers). By Broder's theorem, the probability that two MinHash signatures match at any position equals the exact Jaccard similarity of their shingle sets:
     $$P(h_{\min}(A) = h_{\min}(B)) = J(A, B) = \frac{|A \cap B|}{|A \cup B|}$$
   - Partition the signature into $b$ bands of $r$ rows each ($m = b \cdot r$). Any band collision surfaces a candidate pair for exact Jaccard verification, concentrating detection cleanly around threshold $(1/b)^{1/r}$ in near-linear time.
   - **Best for**: Enterprise wikis, PDFs, policies, and code docs—resilient to changed headers, footers, and minor paragraph edits.

2. **SimHash (Random Hyperplane Projection)**:
   - Hash weighted document features into 64-bit vectors, summing `+w` for 1-bits and `-w` for 0-bits, then threshold signs into a single **64-bit fingerprint**. Near-duplicates sit within tiny **Hamming distance** (typically $\le 3$).
   - **Best for**: Multi-million web crawls and ticket streams where 8 bytes per doc matters; less reliable than MinHash on very short text or partial boilerplate insertions in long documents.

| Dimension | Exact SHA-256 | SimHash (64-bit) | MinHash + LSH (128-perm) |
| --- | --- | --- | --- |
| **Target duplicates** | 100% identical bytes/text | Globally similar term distributions | Local edits, revised footers, added paragraphs |
| **Memory per doc** | 32 bytes | 8 bytes (ultra-compact) | ~512 bytes + LSH band buckets |
| **Similarity metric** | Equality | Hamming distance (cosine proxy) | Unbiased Jaccard estimator |
| **Short-text risk** | None | Elevated collision rate (<100 chars) | Fall back to exact/edit distance on tiny spans |
| **Primary RAG role** | Millisecond Stage-1 gate | Web-scale & ticket pre-filtering | **Primary enterprise document deduplication** |

## 3. Code Practice: ACL-Scoped MinHash + LSH Near-Duplicate Detector

This pure Python 3.12+ implementation preserves structural whitespace while detecting near-duplicates strictly inside `(tenant_id, acl)` boundaries:

```python
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
import hashlib
import re
import unicodedata


SHINGLE_WS = re.compile(r"\s+")
MERSENNE_PRIME = (1 << 61) - 1


def normalize_preserve_structure(text: str) -> str:
    """Normalize newlines to LF and Unicode to NFC without flattening code indentation."""
    lf_only = text.replace("\r\n", "\n").replace("\r", "\n")
    return unicodedata.normalize("NFC", lf_only).strip("\n")


def char_shingles(text: str, k: int = 5) -> set[str]:
    """Generate normalized k-gram shingles strictly for similarity comparison."""
    compact = SHINGLE_WS.sub(" ", unicodedata.normalize("NFKC", text).casefold()).strip()
    if len(compact) <= k:
        return {compact} if compact else set()
    return {compact[i : i + k] for i in range(len(compact) - k + 1)}


def _hash_shingle(shingle: str) -> int:
    return int.from_bytes(hashlib.blake2b(shingle.encode("utf-8"), digest_size=8).digest(), "big")


def minhash_signature(shingles: set[str], num_perm: int = 64) -> tuple[int, ...]:
    """Deterministic linear-congruential permutation family for reproducible signatures."""
    if not shingles:
        return (0,) * num_perm
    hashed = [_hash_shingle(s) for s in shingles]
    sig: list[int] = []
    for i in range(1, num_perm + 1):
        a = (i * 0x5BD1E995 + 1) % MERSENNE_PRIME
        b = (i * 0x1B873593 + 7) % MERSENNE_PRIME
        sig.append(min(((a * h + b) % MERSENNE_PRIME) for h in hashed))
    return tuple(sig)


@dataclass(frozen=True)
class CleanDoc:
    doc_id: str
    tenant_id: str
    acl: tuple[str, ...]
    text: str


def find_near_duplicates_scoped(
    docs: list[CleanDoc],
    *,
    num_perm: int = 64,
    bands: int = 16,
    jaccard_threshold: float = 0.75,
) -> list[tuple[str, str, float]]:
    """Tenant- and ACL-scoped MinHash + LSH detector preventing cross-scope merges."""
    assert num_perm % bands == 0
    rows_per_band = num_perm // bands

    shingle_sets: dict[str, set[str]] = {}
    buckets: dict[tuple[str, tuple[str, ...], int, tuple[int, ...]], list[str]] = defaultdict(list)

    for doc in docs:
        acl_key = tuple(sorted(set(doc.acl)))
        sh = char_shingles(doc.text, k=5)
        sig = minhash_signature(sh, num_perm=num_perm)
        shingle_sets[doc.doc_id] = sh
        for band_idx in range(bands):
            start = band_idx * rows_per_band
            band_slice = sig[start : start + rows_per_band]
            buckets[(doc.tenant_id, acl_key, band_idx, band_slice)].append(doc.doc_id)

    candidate_pairs: set[tuple[str, str]] = set()
    for members in buckets.values():
        if len(members) > 1:
            for i in range(len(members)):
                for j in range(i + 1, len(members)):
                    candidate_pairs.add(tuple(sorted((members[i], members[j]))))

    verified: list[tuple[str, str, float]] = []
    for left, right in sorted(candidate_pairs):
        a, b = shingle_sets[left], shingle_sets[right]
        exact_j = len(a & b) / max(1, len(a | b))
        if exact_j >= jaccard_threshold:
            verified.append((left, right, round(exact_j, 4)))
    return verified


if __name__ == "__main__":
    docs = [
        CleanDoc("d1", "acme", ("eng",), "2026 Travel Policy: standard rail tickets reimbursed in full; hotel cap $250/night. Revised 2026-01-01."),
        CleanDoc("d2", "acme", ("eng",), "2026 Travel Policy: standard rail tickets reimbursed in full; hotel cap $250/night. Revised 2026-03-15."),
        CleanDoc("d3", "beta", ("eng",), "2026 Travel Policy: standard rail tickets reimbursed in full; hotel cap $250/night. Revised 2026-01-01."),
        CleanDoc("d4", "acme", ("eng",), "Database DDL Standard: all schema migrations require change tickets and off-peak execution."),
    ]
    print("Scoped near-duplicates:", find_near_duplicates_scoped(docs, jaccard_threshold=0.70))
```

`d1` and `d2` (same tenant, same ACL, only footer revision date changed) match immediately, while identical text `d3` in tenant `beta` stays cleanly isolated in its own LSH bucket.

## 4. Quarantine Triage & Atomic Publication Checklist

Echoing the bundled [[data-and-document-engineering/examples/data_cleaning/clean_agent_runs.py|Agent Run Log Cleaner]], enforce five invariants in every cleaning job:

1. **Never overwrite raw inputs**: Reject overlapping `input`, `output`, and `report` paths, and require explicit `--overwrite` before replacing existing outputs.
2. **Atomic publication**: Stage complete output files inside the destination directory (`NamedTemporaryFile`) and swap via `Path.replace()` so killed jobs never publish truncated files.
3. **First-occurrence identity reservation**: If a duplicate primary key (`run_id`) appears twice—even if the first occurrence failed another rule—reserve the ID on first sight so a conflicting second row cannot silently slip through as valid.
4. **PII-safe issue reporting**: Emit line numbers, primary IDs, standardized reason codes (`invalid:started_at`, `duplicate:run_id`), and deterministic `row_sha256` fingerprints without copying sensitive body text into monitoring logs.
5. **Cross-platform byte determinism**: Enforce UTF-8, UTC ISO-8601 timestamps, and deterministic sort keys so Linux CI and Windows workstations produce identical output hashes.

## 5. Self-Check

1. **Why do global `NFKC` or `re.sub(r"\s+", " ", text)` passes routinely break technical documentation, and what is the right alternative?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Collapsing all whitespace destroys Python/YAML indentation, Markdown nesting, and table alignment. Applying `NFKC` directly to canonical text turns `10²` into `102` and flattens chemical/mathematical notation inside quoted citations. Keep stored canonical text at **LF + Unicode NFC**, and apply `NFKC + casefold` strictly inside derived lexical-search or deduplication analyzers.

</details>

2. **When should you pick MinHash + LSH over SimHash, and vice versa?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Pick **MinHash + LSH** for enterprise documents (wikis, PDFs, policies, code) where local edits, updated footers, or inserted paragraphs occur—it estimates Jaccard similarity accurately and supports exact secondary verification with zero false positives. Pick **SimHash** for massive web crawls or ticket streams where ultra-low memory (8 bytes per doc) and fast Hamming-distance lookup dominate.

</details>

3. **In `clean_agent_runs.py`, if row 2 (`run_id=r100`) is rejected for a bad timestamp and row 8 later repeats `run_id=r100` with valid fields, row 8 is still rejected as `duplicate:run_id`. Why is that behavior safer?**

<details>
<summary>Show Reference Answer & Explanation</summary>

When the same `run_id` appears twice in one batch, upstream has already violated primary-key uniqueness—the cleaner cannot safely guess which row represents ground truth. Admitting row 8 would mask upstream corruption and let a retry overwrite an incident record silently. Reserving identity on first sight forces explicit investigation via the issue report.

</details>

## 6. Verified References

- Broder, [On the Resemblance and Containment of Documents](https://ieeexplore.ieee.org/document/666900) (foundational MinHash paper)
- Charikar, [Similarity Estimation Techniques from Rounding Algorithms](https://dl.acm.org/doi/10.1145/509907.509965) (foundational SimHash paper)
- Unicode Consortium, [Unicode Standard Annex #15: Unicode Normalization Forms](https://unicode.org/reports/tr15/)
- Bundled lab: [[data-and-document-engineering/examples/data_cleaning/clean_agent_runs.py|Agent Run Log Cleaner]]
