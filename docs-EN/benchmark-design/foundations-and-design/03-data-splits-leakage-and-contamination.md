---
title: "Data Splits, Leakage, and Contamination"
aliases:
  - Benchmark leakage and contamination
tags:
  - benchmark
  - data-leakage
  - contamination-detection
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
source_baseline: "NIST AI 600-1, OpenAI Third-Party Evaluations Playbook (2026-05), Datasheets, Jacovi et al. (2023), Oren et al. (ICLR 2024), and contamination literature through 2026-12-04"
lang: en
translation_key: Benchmark设计/01-基础与设计/03-数据划分泄漏与污染.md
translation_source_hash: c9c789bec34a63bc1f41991f45f078b0cff01fe7420be4da961d22475fbcc3d7
translation_route: zh-CN/Benchmark设计/01-基础与设计/03-数据划分泄漏与污染
translation_default_route: zh-CN/Benchmark设计/01-基础与设计/03-数据划分泄漏与污染
---

# Data Splits, Leakage, and Contamination

> [!abstract] Core Mental Model
> - **2026 agent benchmarks face four independent contamination chains**: pretraining/post-training corpus leakage, **runtime discoverability** (web/RAG agents finding published answers live), developer adaptive overfitting, and maintainer-pipeline leaks.
> - **Always split by the true generative unit (Group or Temporal Split)**: turns from one conversation, chunks from one document, issues from one repo, or paraphrases of one template (`family_id`) never cross splits.
> - **Contamination detection yields risk evidence—never proof of innocence**: `not-detected` means only that a chosen detector fired no alert, and `unknown` must never be quietly rewritten as "clean."
> - **Uploading plaintext test sets to public repos invites scraper ingestion**: combine canary GUIDs, encrypted archives, post-cutoff temporal splits, and perturbation sensitivity tests.

## Problem & Intuition: Why a 92% Public Score Collapses to 54% on Fresh Tasks

Between 2024 and 2026, the same cautionary tale repeated across leaderboards: a newly released model scored an astonishing 92% on a popular static benchmark—beating frontier models—yet the instant evaluators renamed variables, altered numeric inputs, or swapped in fresh post-cutoff GitHub issues, its score plummeted to 54%.

Tool-using agents add an even sneakier failure mode—**runtime discoverability**: an agent equipped with web search or internal RAG solves a benchmark question not through reasoning, but by locating the merged GitHub PR or blog walkthrough live during execution.

Trustworthy benchmarks defend all four layers: **group/temporal split isolation**, **distribution hygiene**, **multi-signal contamination detection**, and **four-state exposure registries**.

## Four Contamination Chains and Defense-in-Depth

```mermaid
flowchart TD
    B["Benchmark Test Assets"] --> C1["Chain 1: Training / Post-Training Contamination\nItems enter pretraining, SFT, or distillation corpora"]
    B --> C2["Chain 2: Runtime Discoverability\nAgent retrieves published answers via web/RAG/git log"]
    B --> C3["Chain 3: Developer Adaptive Overfitting\nIterative prompt/weight tuning against test feedback"]
    B --> C4["Chain 4: Maintainer-Pipeline Leakage\nPrivate items, graders, or logs leak from infra"]

    C1 --> D1["Defense: Canary GUID + Encrypted Archives\nPost-Cutoff Temporal Splits + Perturbation Checks"]
    C2 --> D2["Defense: Offline Containers / Frozen Snapshots\nDomain Allowlists + Query Trace Audits"]
    C3 --> D3["Defense: Hidden Holdout + Submission Budgets\nCoarse Aggregate Feedback + Rotation"]
    C4 --> D4["Defense: Least-Privilege RBAC + Audit Logs\nNo Plaintext Web Uploads"]

    D1 & D2 & D3 & D4 --> REG["Exposure Registry\nconfirmed / evidence-of-risk / not-detected / unknown"]
```

## First Defense: Split by the True Generative Unit

| Domain | Broken Split | True Generative Unit (Group Key) | Essential Hardening |
| --- | --- | --- | --- |
| **RAG Document QA** | Random 80/20 over chunks | Source document / version family (`doc_family_id`) | Split first; apply data augmentation only inside train/dev |
| **Multi-Turn Support** | Random split across turns | Full conversation / ticket cluster (`session_id` / `user_id`) | Temporal cutoff—test split uses strictly later dates |
| **Coding Agents** | Random split across issues | Repository + PR temporal cutoff (`created_at > cutoff`) | Strip future commits, remote branches & `git reflog` from sandbox |
| **Template Synthesis** | Random split across rows | Seed template ID (`family_id`) | Spot-check paraphrases and cross-language translations |

> [!warning] The Classic Coding-Agent "Time-Machine Cheat"
> When building SWE-bench-style repository environments, forgetting to strip future Git commits, remote tags, or `git reflog` lets clever coding agents run `git log --all` and copy the exact upstream fix directly out of repository history. Always truncate history at the base commit and disable outbound network access.

## Second Defense: Multi-Signal Contamination Detection & Its Limits

No single detector proves a closed-weight model is clean. Stack complementary checks and state their error boundaries honestly:

1. **Canary GUIDs**: Embed a globally unique random canary string (as popularized by BIG-bench) in benchmark headers and metadata so responsible crawlers exclude the archive—and to catch accidental ingestion in internal corpora or model completions.
2. **Normalized n-gram overlap**: Lowercase, strip punctuation, and compute 8-gram / 13-gram overlap against open training corpora, SFT sets, or internal RAG indexes.
3. **Functional-equivalence perturbation sensitivity**: Rename entities, swap numbers, or permute choices while preserving task logic (`order-A102` -> `ord-K987`). A sharp drop from 95% on originals to 70% on functionally equivalent perturbations provides strong `evidence-of-risk` of memorization shortcuts.
4. **Black-box order/likelihood tests (e.g., Oren et al., ICLR 2024)**: Test whether a model assigns systematically higher log-likelihood to canonical dataset ordering than random permutations (where logprobs are exposed).
5. **Post-cutoff temporal splits**: Compare scores on pre-cutoff public items versus freshly curated post-cutoff items of equal difficulty—the hardest-to-game contamination check available in 2026.

## Concrete Code: Python 3.12+ Canary + n-gram Scanner & Perturbation Gap Auditor

```python
from __future__ import annotations

import re
from dataclasses import dataclass


CANARY_GUID = "aae-benchmark-canary:9e4b2c71-8f30-4a12-b6d9-3c77e1a50f22"


def normalize_tokens(text: str) -> list[str]:
    cleaned = re.sub(r"[^\w]+", " ", text.lower())
    return cleaned.split()


def extract_ngrams(tokens: list[str], n: int = 8) -> set[tuple[str, ...]]:
    if len(tokens) < n:
        return {tuple(tokens)} if tokens else set()
    return {tuple(tokens[i : i + n]) for i in range(len(tokens) - n + 1)}


@dataclass(frozen=True)
class ContaminationScanResult:
    task_id: str
    canary_matched: bool
    max_ngram_overlap: float
    status: str  # "confirmed" | "evidence-of-risk" | "not-detected"


def scan_corpus_contamination(
    task_id: str,
    task_text: str,
    corpus_docs: list[str],
    n: int = 8,
    risk_threshold: float = 0.25,
) -> ContaminationScanResult:
    """Scan training or RAG corpora for benchmark canary strings or high n-gram overlap."""
    task_ngrams = extract_ngrams(normalize_tokens(task_text), n=n)
    canary_hit = any(CANARY_GUID in doc for doc in corpus_docs)

    max_overlap = 0.0
    if task_ngrams:
        for doc in corpus_docs:
            doc_ngrams = extract_ngrams(normalize_tokens(doc), n=n)
            overlap = len(task_ngrams & doc_ngrams) / len(task_ngrams)
            if overlap > max_overlap:
                max_overlap = overlap

    if canary_hit or max_overlap >= 0.80:
        status = "confirmed"
    elif max_overlap >= risk_threshold:
        status = "evidence-of-risk"
    else:
        # Strict wording: not-detected NEVER implies proven clean
        status = "not-detected"

    return ContaminationScanResult(
        task_id=task_id,
        canary_matched=canary_hit,
        max_ngram_overlap=round(max_overlap, 4),
        status=status,
    )


def evaluate_perturbation_gap(
    original_pass_rate: float,
    perturbed_pass_rate: float,
    alert_drop: float = 0.10,
) -> dict[str, object]:
    """Compare original vs functionally equivalent perturbed scores to flag memorization risk."""
    drop = round(original_pass_rate - perturbed_pass_rate, 4)
    return {
        "original_pass_rate": original_pass_rate,
        "perturbed_pass_rate": perturbed_pass_rate,
        "perturbation_drop": drop,
        "memorization_risk": "evidence-of-risk" if drop >= alert_drop else "not-detected",
    }
```

## Third Defense: Four-State Exposure Registry

Never reduce contamination reporting to a single boolean `contaminated: false`. Report each of the four chains independently using **`confirmed`**, **`evidence-of-risk`**, **`not-detected`**, or **`unknown`**, alongside sensitivity analysis on post-cutoff or lower-exposure subsets:

| Exposure Chain | Disclosure Question | Reporting Standard |
| --- | --- | --- |
| **Training / Post-Training** | Could prompts or answers have entered pretraining, SFT, or distillation? | Mark `unknown` honestly when closed-vendor corpora are unaudited and no post-cutoff split exists |
| **Runtime Discoverability** | Did the agent have live web search, unstripped Git history, or an unfiltered RAG store? | Disclose network isolation, snapshot hash, and query-trace audit coverage |
| **Developer Overfitting** | Did submitters inspect test feedback or iterate against the holdout? | Disclose submission count, feedback granularity, and one-shot hidden-holdout verification |
| **Maintainer Leakage** | Were private items, graders, or logs ever exposed beyond authorized runners? | Document RBAC scope, access audit, and rotation history |

## Self-Check

1. **After running a local n-gram scanner against a closed-source commercial API and finding zero hits, a report claims "Verified zero contamination." What two errors does that statement commit?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Wrong target**: a closed commercial API's training corpus is not available locally, so local n-gram scanning never inspected its training data at all (and n-grams miss paraphrases and translations anyway); ② **Conflating `unknown` / `not-detected` with proven innocence**: unaudited closed-model training exposure must be reported as `unknown`, supported only by indirect signals such as post-cutoff temporal splits and perturbation-sensitivity drops.
   </details>

2. **Suppose you evaluate a web-browsing research agent (like GAIA) whose underlying LLM has a knowledge cutoff *earlier* than the benchmark's publication date. How can severe contamination still occur?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Through **runtime discoverability**: if the benchmark prompts, gold answers, or solution walkthroughs are published in plaintext on GitHub, Hugging Face, or arXiv, a web-enabled agent can simply search the prompt verbatim during evaluation and read the published answer live—completely bypassing multi-step reasoning. Mitigate this with non-plaintext distribution, domain blocklists, and query-trace auditing.
   </details>

3. **A team applies LLM paraphrase augmentation to 100 source documents (expanding them to 500) and *then* performs an 80/20 split into dev and test. Why does this order corrupt the benchmark?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **Augment-then-split** scatters paraphrases of the exact same source document across both dev and test splits, allowing models or few-shot prompts tuned on dev to memorize facts needed on test. Always **group-split by source document first**, freeze the test split, and restrict augmentation strictly to train/dev.
   </details>

## Summary & Next Step

With splits isolated and contamination chains tracked honestly, your tasks are clean. Next, we ensure every candidate runs under strictly equivalent budgets, tools, and denominator rules—and learns when to refuse ranking with `INCOMPARABLE`. Continue to [[benchmark-design/methods-and-quality/04-baselines-metrics-and-comparable-runs|Baselines, Metrics, and Comparable Runs]].

## Verified References

- [NIST AI 600-1: Documenting Training-Test Cross-Contamination](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
- [Jacovi et al. (2023): Stop Uploading Test Data in Plain Text (EMNLP 2023)](https://aclanthology.org/2023.emnlp-main.308/) (verified 2026-12-04)
- [Oren et al. (2024): Proving Test Set Contamination in Black-Box Language Models (ICLR 2024)](https://proceedings.iclr.cc/paper_files/paper/2024/hash/46e624c244cff669223d488defd4e835-Abstract-Conference.html) (verified 2026-12-04)
- [Deng et al. (2024): Investigating Data Contamination in Modern Benchmarks (NAACL 2024)](https://aclanthology.org/2024.naacl-long.482/) (verified 2026-12-04)
- [OpenAI: A shared playbook for trustworthy third-party evaluations](https://openai.com/index/trustworthy-third-party-evaluations-foundations/) (published 2026-05-29; verified 2026-12-04)
- [Gebru et al. (2021): Datasheets for Datasets](https://www.microsoft.com/en-us/research/publication/datasheets-for-datasets/) (verified 2026-12-04)
