---
title: "Deep Learning and Transformer Architecture"
tags:
  - AI-Agent-Engineer
  - deep-learning
  - transformer
  - attention
  - kv-cache
  - multimodal
  - learning-path
difficulty: intermediate
estimated_hours: 12-16
content_origin: original
content_status: validated
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: deep-learning
ai_learning_domain: foundations
ai_learning_catalog_order: 600
ai_learning_hard_prerequisites: []
ai_learning_track_agent_platform_order: 190
ai_learning_track_agent_platform_kind: recommended
ai_learning_track_multimodal_realtime_order: 190
ai_learning_track_multimodal_realtime_kind: recommended
lang: en
translation_key: 深度学习与Transformer/00-目录.md
translation_source_hash: 42ecd1680b1646a001b3b40b9efcf7dd015c75723196d4d32b701e9cdee70250
translation_route: zh-CN/深度学习与Transformer/00-目录
translation_default_route: zh-CN/深度学习与Transformer/00-目录
---

# Deep Learning and Transformer Architecture

> [!abstract] Core Mental Model
> - **Understanding Transformer inference physics unlocks massive agent cost, latency, and quality gains**: Why is Time-to-First-Token (TTFT) compute-bound while Time-Per-Output-Token (TPOT) is strangled by GPU HBM bandwidth? Why does Prefix Caching cut multi-turn agent bills by 80%? The answers live in Prefill/Decode mechanics and KV Cache memory math.
> - **Modern 2026 LLMs look very different from the original 2017 paper**: Frontier models standardize on **Pre-Norm + RMSNorm + RoPE + GQA/MLA KV compression + SwiGLU + Sparse MoE**, served with **FlashAttention** and **PagedAttention**.
> - **Multimodal systems converge on one unified sequence bus**: Image patches (ViT), audio frames, and text tokens project into one shared Transformer attention backbone for cross-modal reasoning and autoregressive generation.

## Why Agent Engineers Need First-Principles Transformer Intuition

Treating LLMs as opaque HTTP endpoints works until scale hits—then four costly walls appear:

1. **Spiraling long-context latency and bills**: Without grasping quadratic $O(L^2)$ attention during Prefill and per-step KV Cache streaming during Decode, engineers stick dynamic timestamps at line 1 of the system prompt—silently destroying 100% of KV Prefix Cache hits!
2. **Decoding modern model cards**: Reading `70B-A3B MoE`, `GQA 8:1`, `RoPE YaRN 128K`, `BF16 / FP8`, and `MLA` becomes actionable once you know which knob governs VRAM, long-context stability, or tokens/sec.
3. **Capacity planning for private serving and fine-tuning**: Computing exact weight VRAM and KV Cache footprints across batch sizes and context lengths turns hardware sizing from guesswork into 30-second arithmetic.
4. **Shipping leaky fine-tuning runs**: Without immutable lineage IDs, overlap checks, and a strict "select checkpoint on validation, evaluate test once afterward" gate, fine-tuned routers look awesome offline and break in production.

This eight-lesson curriculum skips legacy CNN/RNN history and goes straight to modern 2026 deep-learning and Transformer engineering—from tensor autograd and Q/K/V math to RoPE, GQA, MoE, Scaling Laws, Prefill/Decode physics, FlashAttention, multimodal encoders, and an offline training-audit lab.

## Course Architecture Overview

```mermaid
flowchart TB
    subgraph Core["Stage 1: Deep Learning Runtime Foundations"]
        L1["01 Tensors, Computation Graphs & Autograd"]
        L2["02 Training Loop: Init, Normalization, Residuals & Regularization"]
    end

    subgraph Arch["Stage 2: Modern Transformer Architecture"]
        L3["03 Attention & Multi-Head Self-Attention (Q/K/V Intuition & Shapes)"]
        L4["04 Modern Evolution: RoPE, GQA, RMSNorm, SwiGLU & MoE"]
        L5["05 Pretraining, Scaling Laws & Post-Training Landscape"]
    end

    subgraph Physics["Stage 3: Inference Physics, Multimodality & Audit Lab"]
        L6["06 Inference Physics: Prefill/Decode, KV Cache Math & FlashAttention"]
        L7["07 Multimodal Encoders & Alignment (ViT, CLIP, Native Multimodal)"]
        L8["08 Capstone: Minimal Attention & Training Run Audit"]
    end

    L1 --> L2 --> L3 --> L4 --> L5 --> L6 --> L7 --> L8
```

## Learning Objectives

By the end of this course, you will be able to:

- Reason accurately about tensor strides, broadcasting, memory views, and dynamic autograd graphs—avoiding view/in-place bugs that corrupt gradients.
- Structure a modern training loop with variance-preserving initialization, Pre-Norm residuals, AdamW, gradient clipping, and early stopping.
- Trace exact tensor shapes through scaled dot-product multi-head causal self-attention and explain the $\frac{1}{\sqrt{d_k}}$ variance-stabilizing factor.
- Explain what each of the five modern architectural upgrades (RoPE, GQA/MLA, RMSNorm, SwiGLU, Sparse MoE) optimizes in VRAM, compute, or stability.
- Map the full model capability pipeline: Pretraining (Chinchilla & inference-optimal overtraining), Mid-training long-context extension, Post-training (SFT / DPO / RLVR-GRPO), and Test-Time Compute.
- Hand-calculate model weight VRAM, KV Cache memory per concurrent session, and Roofline arithmetic intensity (compute-bound vs. memory-bandwidth-bound), and explain how FlashAttention cuts attention VRAM from $O(L^2)$ to $O(L)$ with exact numerical equivalence.
- Compare external ViT adapters against native multimodal architectures for UI screenshots, OCR density, and token pricing.
- Run and extend the offline [[deep-learning-and-transformers/examples/training_audit/training_run_audit.py|training_run_audit.py]] suite to enforce lineage and anti-leakage guardrails.

## Recommended Learning Path

| Order | Lesson | Core Engineering Question | Est. Time |
| --- | --- | --- | --- |
| 1 | [[deep-learning-and-transformers/01-tensors-computation-graphs-and-autograd\|01 Tensors, Computation Graphs, and Autograd]] | How do strides, broadcasting, views, and dynamic autograd work under the hood? | 70 min |
| 2 | [[deep-learning-and-transformers/02-neural-training-loop-init-normalization-residuals-and-regularization\|02 Neural Training Loop: Init, Normalization, Residuals, and Regularization]] | Why did Pre-Norm replace Post-Norm, and what makes a clean modern training loop? | 75 min |
| 3 | [[deep-learning-and-transformers/03-attention-and-multi-head-self-attention-qkv-intuition\|03 Attention and Multi-Head Self-Attention (Q/K/V Intuition)]] | What do Q, K, and V compute, why divide by $\sqrt{d_k}$, and how do causal masks block future tokens? | 80 min |
| 4 | [[deep-learning-and-transformers/04-modern-transformer-architecture-rope-gqa-rmsnorm-swiglu-moe\|04 Modern Transformer Architecture: RoPE, GQA, RMSNorm, SwiGLU, and MoE]] | Which five architectural upgrades separate 2026 LLMs from the 2017 Transformer paper? | 80 min |
| 5 | [[deep-learning-and-transformers/05-pretraining-scaling-laws-and-post-training-landscape\|05 Pretraining, Scaling Laws, and the Post-Training Landscape]] | What capability comes from pretraining, long-context mid-training, SFT/DPO/GRPO, and test-time compute? | 75 min |
| 6 | [[deep-learning-and-transformers/06-inference-physics-prefill-decode-kv-cache-and-flashattention\|06 Inference Physics: Prefill/Decode, KV Cache Math, and FlashAttention]] | How do you calculate KV Cache VRAM, Roofline bottlenecks, and IO-aware FlashAttention tiling? | 85 min |
| 7 | [[deep-learning-and-transformers/07-multimodal-encoders-and-cross-modal-alignment-vit-clip-native\|07 Multimodal Encoders and Cross-Modal Alignment (ViT, CLIP, Native)]] | Why does one screenshot burn 1,000+ tokens, and how do native multimodal models improve precision? | 70 min |
| 8 | [[deep-learning-and-transformers/08-capstone-minimal-training-and-attention-audit\|08 Capstone: Minimal Training and Attention Audit]] | Build a zero-dependency causal attention trace and run the offline training-run audit suite | 90 min |

## Offline Example Suite

| File | Role & Audit Guardrails |
| --- | --- |
| [[deep-learning-and-transformers/examples/training_audit/training_run_audit.py\|training_run_audit.py]] | Offline training-run evidence gate: rejects mutable aliases (`latest`, `main`), detects train/validation/test overlap, requires validation-only checkpoint selection, and verifies sliced test reports |
| [[deep-learning-and-transformers/examples/training_audit/test_training_run_audit.py\|test_training_run_audit.py]] | Regression suite testing stable IDs, cross-split overlaps, test-set selection leakage, and non-finite metrics |

## Prerequisites and Downstream Links

- **Suggested background**: [[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]] (dot products, matrix transforms, chain rule, AdamW, Softmax/cross-entropy).
- **Where this leads next**:
  - [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]]: pair post-training and test-time compute intuition with model selection.
  - [[context-engineering/00-index|Context Engineering]]: apply KV Prefix Caching, positional decay, and attention budget rules directly.
  - [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]] (hard prerequisite: this course): go deep on vLLM/SGLang PagedAttention, continuous batching, quantization, and constrained decoding.
  - [[fine-tuning-and-agentic-rl/00-index|Model Fine-Tuning and Agentic RL (SFT / DPO / GRPO)]] and [[multimodal-and-realtime-agents/00-index|Multimodal and Real-Time Voice Agents]].

## Mastery Checklist

- [ ] Trace exact tensor shapes from `(B, T, d_model)` through Q/K/V projections, multi-head splits, causal masking, Softmax, and output projection.
- [ ] Explain why RoPE encodes relative positions naturally and how GQA shrinks KV Cache by $H / H_{kv}$.
- [ ] Hand-compute per-session KV Cache VRAM given layer count $L$, KV heads $H_{kv}$, head dim $d_h$, precision bytes, and sequence length $S$.
- [ ] Explain via the Roofline model why Prefill is compute-bound while small-batch Decode is memory-bandwidth-bound.
- [ ] Contrast external ViT adapters with native multimodal backbones on dense UI/chart OCR tasks.
- [ ] Run and extend the offline `training_run_audit.py` test suite.
