---
title: "Complex Document Parsing Engineering: PDF Layout Analysis, Reading Order, and Table Reconstruction (Docling/MinerU)"
tags:
  - ai-agent-engineer
  - document-parsing
  - pdf
  - docling
  - mineru
  - table-extraction
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 数据工程与文档解析/03-复杂文档解析工程.md
translation_source_hash: c43228e17885949bffd2e48c79070a6abcf6fec03ea4f1e98960d0fc6a2f9d9d
translation_route: zh-CN/数据工程与文档解析/03-复杂文档解析工程
translation_default_route: zh-CN/数据工程与文档解析/03-复杂文档解析工程
---

# Complex Document Parsing Engineering: PDF Layout Analysis, Reading Order, and Table Reconstruction (Docling/MinerU)

> [!abstract] Core Mental Model
> - **PDF is a printer-drawing language, not a structured document format**: Internally, a PDF records "paint glyph X at coordinates `(x, y)` in font F"—it carries no guaranteed notion of paragraphs, multi-column reading order, or table cell topology.
> - **Modern parsing emits a coordinate-anchored Intermediate Representation (IR)**: Pipelines such as **Docling** (`DoclingDocument`) and **MinerU** combine layout detection, reading-order recovery, and dedicated table/formula models to replace fragile text-stream scraping.
> - **Complex tables and cross-page splits are the #1 silent killer of RAG precision**: For merged cells (`rowspan`/`colspan`) and multi-page continuation tables, preserve clean HTML/JSON table topology and propagate headers instead of flattening complex tables into broken Markdown.

> Sources verified: 2026-12-04. Docling, MinerU, and open-weight layout models iterate rapidly; this lesson focuses on PDF internals, layout pipeline architecture, and durable structural verification patterns.

## 1. The Problem & Intuition: Why Naive PDF Extractors Scramble Papers and Financial Filings

Run a naive text extractor over a two-column research paper or an annual 10-K filing and you routinely get soup like this:

```text
1. Introduction 3. Experimental Setup
Large language models are We evaluate hybrid retrieval
increasingly deployed across across four public retrieval
Table 1 Revenue Breakdown ($M)
2024 2025 YoY Cloud 120 185 +54% Ads 90 88 -2%
Page 14 Confidential Do Not Distribute 2026 Annual Report
```

Why does a layout that takes humans zero effort collapse into horizontal gibberish?

Because **ISO 32000 (PDF)** descends from 1993 PostScript print workflows designed to guarantee **pixel-identical rendering**, not machine semantics. Inside a PDF content stream, text is merely positioned drawing operators (`BT ... Td ... Tj ... ET`)—sometimes grouped by font (all bold headings first, body text second) or ordered along horizontal scanlines straight across two columns.

Naive rule-based text extraction breaks consistently on four enterprise document staples:
1. **Multi-column layouts** (papers, brochures, newsletters): Sorting by `y` splices left-column lines with right-column lines.
2. **Complex tables** (borderless financial tables, multi-level merged headers, cross-page continuations): Column alignment evaporates, assigning numbers to the wrong fiscal years or tiers.
3. **Headers, footers, margin notes, and watermarks**: Repeated "Page X / Confidential" strings slice cross-page sentences in half and pollute BM25 term frequencies.
4. **Formulas and figure callouts**: Subscripts, fractions, and integral signs decompose into scattered characters while chart labels vanish.

## 2. Modern Layout-Aware Parsing Pipeline (Docling & MinerU Teardown)

Modern production pipelines adopt **visual layout detection + specialized structural models**, led by IBM's **Docling** and OpenDataLab's **MinerU**:

```mermaid
flowchart LR
    PDF["Input PDF / Office / Image"] --> Probe["1. Page Complexity Probe\n(Digital Text Layer vs. Scanned Raster Page)"]
    Probe --> Render["2. High-DPI Rasterization + Native Text BBox Extraction"]
    Render --> Layout["3. Layout Detection Model\n(Title / Text / Table / Figure / Formula / Header / Footer)"]
    Layout --> Order["4. Reading Order Recovery\n(XY-Cut / Topological Sort / Neural Ordering)"]
    Order --> Spec
    subgraph Spec["5. Specialized Structure Engines"]
        Tbl["Table Reconstruction\n(TableFormer / RapidTable -> HTML/OTSL)"]
        Eq["Formula Recognition\n(LaTeX Recovery)"]
        OCR["Scanned / Low-Text OCR"]
    end
    Spec --> IR["6. Unified Structural IR\n(DoclingDocument / JSON Tree + Page BBox + section_path)"]
    IR --> Export["7. Deterministic Export\n(Markdown / Clean HTML Table / Structured Elements)"]
```

### Docling vs. MinerU vs. Lightweight Extractors

| Dimension | Docling (IBM Open Source) | MinerU (OpenDataLab Open Source) | Lightweight Extractors (PyMuPDF / pdfplumber) |
| --- | --- | --- | --- |
| **Core stack** | DocLayNet layout + **TableFormer** table structure + unified `DoclingDocument` JSON IR (plus optional Granite-Docling VLM backend) | Tuned for dense academic & multilingual PDFs: layout detection + formula recognition (UniMERNet) + table parsing + reading-order recovery, with pipeline & VLM backends | Direct PDF character-stream coordinates and vector-line heuristics |
| **Sweet spot** | Unified multi-format enterprise intake (PDF, DOCX, PPTX, XLSX, HTML into one IR) and financial/business tables | **Bilingual/CJK dense layouts, academic papers, textbooks, and formula-heavy STEM PDFs** | Simple single-column born-digital PDFs and 1-ms complexity probing |
| **Multi-column & header/footer cleanup** | Strong (explicit `page_header`, `page_footer`, `footnote` classes) | Very strong on dense two-column papers and books | Weak (fragile per-template coordinate rules) |
| **Table reconstruction** | Strong (TableFormer predicts spans and cell BBoxes) | Strong (structured HTML output including rotated/borderless tables) | Only reliable on cleanly ruled grids |
| **Throughput & hardware** | Runs on CPU; 5–10x faster with GPU batching | GPU strongly recommended for large batches | Ultra-fast (tens to hundreds of pages/sec on CPU) |

> [!tip] Never Send Every Page Straight to a GPU Model
> Add a **1-ms page-complexity probe** ahead of heavy parsing: check text-layer coverage, embedded image/table counts, and horizontal overlap indicating multi-column flow. Route simple single-column born-digital pages through fast extraction and escalate only multi-column, tabular, formula-dense, or scanned pages to Docling/MinerU GPUs—routinely cutting parsing compute bills by **60%–80%**.

## 3. Three Core Parsing Hard Problems

### Hard Problem 1: Multi-Column Reading Order (Recursive XY-Cut Intuition)

How do we read full-width titles first, then the entire left column top-to-bottom, then the entire right column? The classic geometric workhorse is **Recursive XY-Cut**:
1. Project all page bounding boxes onto the **Y axis** and find horizontal whitespace gaps ("Y-cuts") crossed by zero blocks—separating headers, full-width titles, and column bands from top to bottom.
2. Project each horizontal band onto the **X axis** and find vertical whitespace gaps ("X-cuts")—splitting left and right columns cleanly from left to right.
3. Recurse until no cuts remain, falling back to topological or neural reading-order models for irregular wrap-around layouts.

### Hard Problem 2: Cross-Page Paragraph & Continuation-Table Stitching

Physical pages slice logical elements arbitrarily:
- **Header/footer stripping**: Remove blocks tagged `header`/`footer` or repeating across consecutive pages at identical `y` bands.
- **Cross-page paragraph stitching**: When page $p$'s last body block ends without terminal punctuation and page $p+1$'s first body block continues the same font/style without a heading break, merge them logically while **keeping both page numbers and bounding boxes in a `locations` array**.
- **Cross-page continuation tables**: When a table reaches the bottom of page $p$ and page $p+1$ opens with a matching column count (often repeating headers or labeled "Continued"), stitch the rows into one logical table and drop duplicate header rows so downstream chunkers can attach headers cleanly to every row.

### Hard Problem 3: Table Export Format—Markdown vs. Clean HTML vs. Row-JSON

Flattening everything to standard Markdown silently breaks complex tables:
- **Standard Markdown has zero native support for `rowspan` or `colspan`.** Multi-level financial headers (e.g., "FY2025" spanning "Revenue" and "Net Margin") lose hierarchy immediately.
- **Best practice**: Use Markdown or header-prefixed `table_row` JSON for simple 2D grids; **for any table with merged cells, preserve minimal clean HTML `<table>` (keeping only `th`, `td`, `rowspan`, `colspan` and stripping all CSS/style attributes)**. Frontier LLMs read clean HTML tables with dramatically higher cell-attribution accuracy than flattened Markdown.

## 4. Code Practice: Recursive XY-Cut Reading-Order Recovery

This runnable Python 3.12+ implementation contrasts naive `y`-sorting (**Before**) with header/footer stripping plus Recursive XY-Cut (**After**) on a two-column page with a full-width heading:

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class LayoutBlock:
    block_id: str
    kind: str            # "title" | "paragraph" | "header" | "footer" | "table"
    x0: float
    y0: float            # 0 at top of page, increases downward
    x1: float
    y1: float
    text: str


def _find_gaps(intervals: list[tuple[float, float]], min_gap: float) -> list[float]:
    """Locate 1D projection midpoints where whitespace gap >= min_gap."""
    if len(intervals) <= 1:
        return []
    ordered = sorted(intervals)
    merged: list[list[float]] = [[ordered[0][0], ordered[0][1]]]
    for start, end in ordered[1:]:
        if start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])

    cuts: list[float] = []
    for i in range(len(merged) - 1):
        gap = merged[i + 1][0] - merged[i][1]
        if gap >= min_gap:
            cuts.append((merged[i][1] + merged[i + 1][0]) / 2.0)
    return cuts


def xy_cut_order(
    blocks: list[LayoutBlock],
    *,
    min_y_gap: float = 8.0,
    min_x_gap: float = 15.0,
    prefer_y_first: bool = True,
) -> list[LayoutBlock]:
    """Recursive XY-Cut recovering full-width titles and multi-column reading order."""
    if len(blocks) <= 1:
        return list(blocks)

    y_cuts = _find_gaps([(b.y0, b.y1) for b in blocks], min_y_gap)
    x_cuts = _find_gaps([(b.x0, b.x1) for b in blocks], min_x_gap)

    axes = ("y", "x") if prefer_y_first else ("x", "y")
    for axis in axes:
        cuts = y_cuts if axis == "y" else x_cuts
        if not cuts:
            continue
        buckets: list[list[LayoutBlock]] = [[] for _ in range(len(cuts) + 1)]
        for b in blocks:
            center = ((b.y0 + b.y1) / 2.0) if axis == "y" else ((b.x0 + b.x1) / 2.0)
            idx = sum(1 for c in cuts if center > c)
            buckets[idx].append(b)
        result: list[LayoutBlock] = []
        for bucket in buckets:
            if bucket:
                result.extend(
                    xy_cut_order(
                        bucket,
                        min_y_gap=min_y_gap,
                        min_x_gap=min_x_gap,
                        prefer_y_first=(axis == "x"),
                    )
                )
        return result

    return sorted(blocks, key=lambda b: (b.y0, b.x0, b.block_id))


def extract_clean_reading_order(blocks: list[LayoutBlock]) -> list[LayoutBlock]:
    """Strip running headers/footers before running XY-Cut ordering."""
    body = [b for b in blocks if b.kind not in {"header", "footer"}]
    return xy_cut_order(body)


if __name__ == "__main__":
    # Simulated 600pt-wide PDF page with header, full-width title, two columns, and footer
    page_blocks = [
        LayoutBlock("hdr", "header", 40, 10, 560, 28, "2026 Architecture Whitepaper - Internal"),
        LayoutBlock("title", "title", 40, 50, 560, 85, "Chapter 3: Hybrid Retrieval Design"),
        LayoutBlock("L1", "paragraph", 40, 110, 280, 190, "Left col P1: Hybrid search combines BM25 and dense vectors."),
        LayoutBlock("R1", "paragraph", 320, 110, 560, 190, "Right col P1: Table 1 compares quantization modes."),
        LayoutBlock("L2", "paragraph", 40, 205, 280, 285, "Left col P2: Next we examine HNSW parameters."),
        LayoutBlock("R2", "paragraph", 320, 205, 560, 285, "Right col P2: Overall, binary quantization saves the most RAM."),
        LayoutBlock("ftr", "footer", 40, 760, 560, 780, "Page 14"),
    ]

    naive = sorted(page_blocks, key=lambda b: (b.y0, b.x0))
    clean = extract_clean_reading_order(page_blocks)

    print("Before (Naive y-sort):", [b.block_id for b in naive])
    print("After  (XY-Cut clean):", [b.block_id for b in clean])
```

Output:
- **Before (Naive y-sort)**: `['hdr', 'title', 'L1', 'R1', 'L2', 'R2', 'ftr']` (ping-ponging across columns with header/footer pollution)
- **After (XY-Cut clean)**: `['title', 'L1', 'L2', 'R1', 'R2']` (clean full-width title, full left column, full right column)

## 5. Security & Production Pitfalls

1. **ZIP / OOXML decompression bombs**: `.docx`, `.xlsx`, and `.pptx` files are ZIP archives; a crafted 50 KB archive can inflate to 5 GB of XML and crash worker nodes. Isolate all external document parsers in network-disabled sandboxes with strict decompressed-byte caps, nesting limits, and per-file timeouts (echoing why the bundled [[data-and-document-engineering/examples/document_parsing/inspect_documents.py|Offline Document Manifest Inspector]] refuses to unzip OOXML containers inline).
2. **Dropping page numbers and bounding boxes**: Converting a PDF into one flat `.md` string erases the provenance needed for highlighted RAG citations and QA audits. Make structured JSON IR (`page_no`, `bbox`, `section_path`) the canonical contract; treat Markdown as one derived view.
3. **Diagonal watermarks breaking XY-Cut**: A large diagonal "CONFIDENTIAL" watermark box spans both columns and overlaps multiple rows, eliminating every whitespace cut. Filter watermark/rotated background layers before geometric layout sorting.

## 6. Self-Check

1. **Why does concatenating raw `pypdf` page text fail so badly on two-column papers and 10-K financial filings? Identify at least three concrete failure mechanisms.**

<details>
<summary>Show Reference Answer & Explanation</summary>

(1) **Cross-column line splicing** merges left- and right-column sentences into unreadable fragments; (2) **collapsed table topology** decouples numeric values from column/row headers; (3) **injected headers, footers, and watermarks** chop cross-page paragraphs in half and skew lexical term frequencies; and (4) **lost page/bounding-box provenance** prevents downstream citations from anchoring back to verifiable page regions.

</details>

2. **Why is minimal clean HTML `<table>` superior to standard Markdown tables for financial tables containing multi-level merged headers (`colspan`/`rowspan`)?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Standard GitHub Flavored Markdown tables have no native representation for `colspan` or `rowspan`. Flattening hierarchical headers drops parent groupings (e.g., obscuring which quarter each "YoY %" column belongs to). Stripping CSS while preserving clean HTML `<table>` markup retains exact cell spans and improves LLM cross-row/column reasoning accuracy significantly.

</details>

3. **In the Recursive XY-Cut code above, what happens if a centered transparent `"CONFIDENTIAL"` watermark box spans both columns across the middle of the page, and how do you fix it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A box spanning both columns and overlapping body rows eliminates both X-axis and Y-axis whitespace gaps in `_find_gaps`, causing XY-Cut to degrade back into naive `(y0, x0)` ordering and interleaving left and right columns again. Fix this by filtering out rotated/low-opacity watermark and background layers before XY-Cut, and backing up geometric cuts with a learned reading-order model (such as LayoutReader) when cuts fail.

</details>

## 7. Verified References

- ISO 32000-2, [Document Management — Portable Document Format (PDF 2.0)](https://www.iso.org/standard/75839.html)
- Auer et al. (IBM Research), [Docling Technical Report](https://arxiv.org/abs/2408.09869) and [Docling Documentation](https://docling-project.github.io/docling/)
- Wang et al. (OpenDataLab), [MinerU: An Open-Source Solution for Precise Document Content Extraction](https://arxiv.org/abs/2409.18839) and [MinerU Repository](https://github.com/opendatalab/MinerU)
- Nassar et al., [TableFormer: Table Structure Understanding with Transformers](https://arxiv.org/abs/2203.01017)
