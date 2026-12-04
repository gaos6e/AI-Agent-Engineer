---
title: "Capstone: Minimal Training and Attention Audit"
tags:
  - AI-Agent-Engineer
  - capstone
  - transformer
  - kv-cache
  - training-audit
  - testing
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 深度学习与Transformer/08-综合实践-最小训练与注意力实验审计.md
translation_source_hash: 2df5f8e32ee95fef423f06d299ece7b51ffb671942ddfb092414680e6e9a4d25
translation_route: zh-CN/深度学习与Transformer/08-综合实践-最小训练与注意力实验审计
translation_default_route: zh-CN/深度学习与Transformer/08-综合实践-最小训练与注意力实验审计
---

# Capstone: Minimal Training and Attention Audit

> [!abstract] Core Mental Model
> - **Production deep-learning rigor stands on two legs**: verifying **model operator invariants** (such as incremental RoPE + KV Cache decoding matching full-sequence Prefill to $< 10^{-12}$ with zero future leakage) AND automating **training-run evidence gates** (immutable lineage IDs, zero cross-split overlap, validation-only checkpoint selection, and sliced post-selection test reports).
> - **Mutable aliases (`latest`, `main`, `production`) invalidate experiment lineage**: Three months later, a run pinned only to `source_revision: "main"` cannot be reproduced or audited.
> - **Treat audit guardrails like production software**: Test every failure path with adversarial unit tests, just as [[deep-learning-and-transformers/examples/training_audit/training_run_audit.py|training_run_audit.py]] and [[deep-learning-and-transformers/examples/training_audit/test_training_run_audit.py|test_training_run_audit.py]] do completely offline.

## Scenario and Dual-Track Verification Architecture

Imagine wrapping up a lightweight fine-tuning run (e.g., an intent router or domain adapter) and preparing a release-readiness review. Before approving deployment, verify two orthogonal tracks offline:

1. **Operator Invariant Track (Prefill vs. Incremental KV Cache Decode Equivalence)**:
   Assemble Lesson 3's causal attention, Lesson 4's RoPE rotations, and Lesson 6's KV Cache into one tiny zero-dependency module, and assert that **token-by-token cached decoding matches full-sequence Prefill to $< 10^{-12}$**—catching off-by-one position bugs immediately.
2. **Training Evidence Gate Track (`training_run_audit.py`)**:
   Run and audit the course's offline guardrail blocking mutable aliases, split overlaps, test-set checkpoint selection, non-finite metrics, and missing slice breakdowns.

```mermaid
flowchart TB
    subgraph TrackA["Track A: Attention & KV-Cache Operator Invariants"]
        Seq["Input Sequence X[0..T-1]"] --> Full["Full Prefill Recompute (RoPE + Causal Mask)"]
        Seq --> Step["Token-by-Token Decode (RoPE at pos + Append KV Cache)"]
        Full --> Diff{"max|Y_full - Y_cached| < 1e-12 ?"}
        Step --> Diff
        Diff -->|"PASS"| OpOK["Proves Zero RoPE Offset or KV-Cache Drift"]
    end

    subgraph TrackB["Track B: Training-Run Evidence Gate (training_run_audit.py)"]
        Rec["Training Run Record JSON"] --> Lin["1. Stable Lineage IDs (Reject latest/main/head/production)"]
        Lin --> Overlap["2. Deduplicated IDs & Zero Overlap Across train/validation/test"]
        Overlap --> Sel["3. selection.used_split == 'validation' (Never 'test'!)"]
        Sel --> Rep["4. evaluated_after_selection is True + Finite Global & Slice Metrics"]
        Rep --> Summary["Emit Minimal Non-Sensitive evidence_summary JSON"]
    end
```

## Offline Asset Walkthrough: Five Guardrails in `training_run_audit.py`

Inspect [[deep-learning-and-transformers/examples/training_audit/training_run_audit.py|training_run_audit.py]]—under 150 lines of standard-library Python enforcing five crisp boundaries:

| Guardrail | Implementation Rule | Real Failure Prevented |
| --- | --- | --- |
| 1. Immutable Lineage IDs | Rejects `MUTABLE_ALIASES = {"current", "head", "latest", "main", "production"}` | Upstream data/scripts shift silently, destroying reproducibility |
| 2. Zero Intra-/Cross-Split Overlap | Rejects duplicates within any split and checks pairwise intersections across `(train, val, test)` | Identical rows leaking across train and test inflate scores |
| 3. Validation-Only Selection | Requires `selection.get("used_split") == "validation"` | Cherry-picking checkpoints on `test` contaminates the holdout benchmark |
| 4. Post-Selection Final Test | Requires `report.get("evaluated_after_selection") is True` | Mixing hyperparameter tuning and final evaluation order |
| 5. Finite Global + Slice Metrics | Rejects `bool`/`NaN`/`inf` and mandates non-empty `slice_metrics` (e.g., `billing`) | Overall averages hiding catastrophic regression on high-risk business slices |

## Step-by-Step Lab Instructions

### Step 1: Run the Offline Training-Run Audit Suite

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/en/deep-learning-and-transformers/examples/training_audit"
python3 training_run_audit.py
python3 -m unittest test_training_run_audit.py -v
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\en\deep-learning-and-transformers\examples\training_audit"
python training_run_audit.py
python -m unittest test_training_run_audit.py -v
```

### Step 2: Run the Zero-Dependency Prefill vs. Incremental RoPE + KV Cache Equivalence Lab

Notice the critical detail: **`k_t` must receive its absolute `pos` RoPE rotation *before* appending to `k_cache`!**

```python
from __future__ import annotations

import math
import random


def apply_rope(vec: list[float], pos: int, *, base: float = 10_000.0) -> list[float]:
    d = len(vec)
    out = [0.0] * d
    for i in range(0, d, 2):
        angle = pos * (base ** (-i / d))
        c, s = math.cos(angle), math.sin(angle)
        out[i] = vec[i] * c - vec[i + 1] * s
        out[i + 1] = vec[i] * s + vec[i + 1] * c
    return out


def matvec(vec: list[float], mat: list[list[float]]) -> list[float]:
    """Row vector (d,) times matrix (d, d_out) -> (d_out,)."""
    d_out = len(mat[0])
    return [math.fsum(vec[i] * mat[i][j] for i in range(len(vec))) for j in range(d_out)]


def softmax_scores(scores: list[float]) -> list[float]:
    m = max(scores)
    exps = [math.exp(s - m) for s in scores]
    total = math.fsum(exps)
    return [e / total for e in exps]


class SingleHeadRoPEAttention:
    """Demonstrates exact numerical equivalence between full Prefill and incremental KV-Cache Decode."""

    def __init__(self, d_model: int = 8, *, seed: int = 2026) -> None:
        self.d_model = d_model
        rng = random.Random(seed)
        scale = 1.0 / math.sqrt(d_model)
        self.w_q = [[rng.gauss(0.0, scale) for _ in range(d_model)] for _ in range(d_model)]
        self.w_k = [[rng.gauss(0.0, scale) for _ in range(d_model)] for _ in range(d_model)]
        self.w_v = [[rng.gauss(0.0, scale) for _ in range(d_model)] for _ in range(d_model)]
        self.inv_sqrt_d = 1.0 / math.sqrt(d_model)

    def forward_full_prefill(self, xs: list[list[float]]) -> list[list[float]]:
        """Uncached full causal recomputation across the entire sequence."""
        t_len = len(xs)
        qs = [apply_rope(matvec(xs[t], self.w_q), t) for t in range(t_len)]
        ks = [apply_rope(matvec(xs[t], self.w_k), t) for t in range(t_len)]
        vs = [matvec(xs[t], self.w_v) for t in range(t_len)]

        outputs: list[list[float]] = []
        for i in range(t_len):
            scores = [
                math.fsum(a * b for a, b in zip(qs[i], ks[j])) * self.inv_sqrt_d
                for j in range(i + 1)
            ]
            weights = softmax_scores(scores)
            out_i = [
                math.fsum(weights[j] * vs[j][c] for j in range(i + 1))
                for c in range(self.d_model)
            ]
            outputs.append(out_i)
        return outputs

    def decode_step_with_cache(
        self,
        x_t: list[float],
        pos: int,
        k_cache: list[list[float]],
        v_cache: list[list[float]],
    ) -> list[float]:
        """Incremental decode: project 1 token, apply RoPE at `pos`, append to KV cache."""
        q_t = apply_rope(matvec(x_t, self.w_q), pos)
        k_t = apply_rope(matvec(x_t, self.w_k), pos)  # Must rotate at exact `pos` before caching!
        v_t = matvec(x_t, self.w_v)

        k_cache.append(k_t)
        v_cache.append(v_t)

        scores = [
            math.fsum(a * b for a, b in zip(q_t, k_past)) * self.inv_sqrt_d
            for k_past in k_cache
        ]
        weights = softmax_scores(scores)
        return [
            math.fsum(weights[j] * v_cache[j][c] for j in range(len(v_cache)))
            for c in range(self.d_model)
        ]


def verify_prefill_decode_equivalence() -> None:
    attn = SingleHeadRoPEAttention(d_model=8, seed=2026)
    rng = random.Random(99)
    seq = [[rng.gauss(0.0, 1.0) for _ in range(8)] for _ in range(6)]

    full_out = attn.forward_full_prefill(seq)

    k_cache: list[list[float]] = []
    v_cache: list[list[float]] = []
    cached_out = [
        attn.decode_step_with_cache(seq[pos], pos, k_cache, v_cache)
        for pos in range(len(seq))
    ]

    max_err = max(
        abs(a - b)
        for row_a, row_b in zip(full_out, cached_out)
        for a, b in zip(row_a, row_b)
    )
    print(f"Sequence len={len(seq)} | KV cache entries={len(k_cache)} | max |full - cached| = {max_err:.3e}")
    assert max_err < 1e-12, f"KV cache equivalence broken: {max_err}"
    print("Prefill vs incremental KV-Cache Decode equivalence PASSED!")


if __name__ == "__main__":
    verify_prefill_decode_equivalence()
```

Try deliberately injecting a bug—replace `pos` with `0` inside `decode_step_with_cache`—and watch `verify_prefill_decode_equivalence()` catch the positional-offset corruption instantly!

### Step 3: Hands-On Extension Challenges

In a local copy, add three extensions with matching unit tests:

1. **Group-Leakage Check**: Add optional `sample_groups: dict[str, str]` (mapping `sample_id -> user_id`) to `training_run_audit.py` and reject any run where the same group spans more than one of `train`, `validation`, and `test`.
2. **Baseline Regression Gate**: Require `baseline_metrics` alongside candidate `metrics` in `test_report`, failing the gate whenever overall or worst-slice metrics regress below the baseline.
3. **Upgrade the Attention Lab to GQA**: Expand `SingleHeadRoPEAttention` to 4 Query heads sharing 2 KV heads (2:1 GQA), confirming half the KV cache footprint and `< 1e-12` equivalence against full Prefill.

## Engineering Tradeoffs and Common Pitfalls

| Audit / Verification Axis | Recommended Standard | Common Shortcut Pitfall |
| --- | --- | --- |
| Lineage identifiers | Immutable content hashes or versioned tags (`support-intents-r2`) | Recording `latest`, `main`, or dirty local working trees |
| Selection vs. test evaluation | Strict `validation` selection followed by one final `test` evaluation | Re-tuning hyperparameters after peeking at `test` scores |
| Sliced evaluation | Mandatory critical business slices (billing, safety, low-resource languages) | Reporting only one global average that hides severe slice regressions |
| Inference kernel parity | Automated numerical-equivalence test vs. reference Prefill | Eyeballing "looks fluent" while shipping a silent RoPE/KV offset bug |

## Self-Check

1. **Why does `evidence_summary()` in `training_run_audit.py` return `split_sizes` instead of dumping every raw `sample_id` from `splits`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Data minimization and practical auditability: real training splits can hold hundreds of thousands of IDs that may encode sensitive customer or ticket identifiers. Once `validate_training_run()` proves zero duplicates and zero cross-split overlap, emitting only stable lineage IDs, `split_sizes`, and metrics keeps release summaries compact and non-sensitive while remaining traceable back to the controlled `split_id` store.

</details>

2. **Suppose an engineer forgets to pass the running offset `pos` into `apply_rope` during KV-cached decoding (always rotating new tokens at `pos = 0`). Will a 1-token smoke test catch this bug, and what minimal sequence length catches it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A 1-token test (`pos = 0`) will **not** catch it because `pos` genuinely equals `0` on token 0! Starting at `pos = 1` (sequence length $\ge 2$), relative distances break completely and `verify_prefill_decode_equivalence()` immediately fails. Always test multi-token Prefill followed by multiple Decode steps.

</details>

3. **Why does `training_run_audit.py`'s docstring explicitly state that it validates caller-supplied metadata only and cannot prove the revision exists or matches production traffic? What architectural lesson does that teach?**

<details>
<summary>Show Reference Answer & Explanation</summary>

It models **honest trust boundaries**: a pure-function metadata check guarantees internal consistency and blocks obvious leakage, yet cannot replace content-addressed storage hashes, IAM governance, or canary production monitoring. Reliable ML/Agent delivery layers static metadata gates, immutable artifact digests, and live rollback monitors rather than mistaking one green script for end-to-end safety.

</details>

## References

- Offline course code: [[deep-learning-and-transformers/examples/training_audit/training_run_audit.py|training_run_audit.py]] and [[deep-learning-and-transformers/examples/training_audit/test_training_run_audit.py|test_training_run_audit.py]].
- [NIST AI Risk Management Framework (AI RMF 1.0)](https://www.nist.gov/itl/ai-risk-management-framework) — Governance boundaries for lineage, verification, and release controls.
- [Model Cards for Model Reporting (Mitchell et al., FAccT 2019)](https://arxiv.org/abs/1810.03993) — Foundational sliced evaluation and transparent capability disclosure.
- Next courses: [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]], [[context-engineering/00-index|Context Engineering]], [[inference-and-local-deployment/00-index|Inference Engines and Local Deployment]], and [[fine-tuning-and-agentic-rl/00-index|Model Fine-Tuning and Agentic RL]].
