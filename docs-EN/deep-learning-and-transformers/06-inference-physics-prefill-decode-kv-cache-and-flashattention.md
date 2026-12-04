---
title: "Inference Physics: Prefill/Decode, KV Cache Math, and FlashAttention"
tags:
  - AI-Agent-Engineer
  - inference
  - kv-cache
  - prefill-decode
  - flashattention
  - roofline
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 深度学习与Transformer/06-推理物理学-Prefill-Decode、KV-Cache显存计算与FlashAttention.md
translation_source_hash: 58358bba76b85098837ca93d8199c4dd315298ec1762fe215b6d57df2c2db21f
translation_route: zh-CN/深度学习与Transformer/06-推理物理学-Prefill-Decode、KV-Cache显存计算与FlashAttention
translation_default_route: zh-CN/深度学习与Transformer/06-推理物理学-Prefill-Decode、KV-Cache显存计算与FlashAttention
---

# Inference Physics: Prefill/Decode, KV Cache Math, and FlashAttention

> [!abstract] Core Mental Model
> - **One LLM call consists of two physically opposite regimes**: **Prefill** (ingesting the whole prompt via large matmuls) is **compute-bound** and governs Time-to-First-Token (**TTFT**); **Decode** (streaming weights + KV Cache for 1 token per step) is **memory-bandwidth-bound** and governs Time-Per-Output-Token (**TPOT**).
> - **Memorize one equation to size any model's KV Cache in 30 seconds**:
>   $$\text{KV Bytes} = 2 \times L \times H_{kv} \times d_h \times B \times S \times \text{bytes\_per\_elem}$$
>   It explains why long-context concurrency hits VRAM limits first and why **Prefix Caching** cuts multi-turn agent bills and TTFT by 70%–90%.
> - **FlashAttention is mathematically exact—not an approximation**: By tiling $Q, K, V$ inside ultra-fast on-chip SRAM with Online Softmax, it avoids ever writing the $O(S^2)$ attention matrix to slow HBM, cutting memory from $O(S^2)$ to **$O(S)$** while running 2–4x faster.

## Problem & Intuition: Why a 989 TFLOPS H100 Generates Only ~150 tok/s for One User

Do the hardware physics math on an 8B Dense model (`bf16`, **16 GB** weights) running on an NVIDIA H100 SXM (**989 TFLOPS** `bf16` compute, **3.35 TB/s** HBM3 bandwidth):
- Generating **1 token** at `batch_size=1` needs $\sim 2N \approx 16 \times 10^9$ FLOPs.
  - Pure compute ceiling: $989 \times 10^{12} / (16 \times 10^9) \approx \mathbf{61{,}800\text{ tok/s}}$!
  - Observed single-user speed: ~150–200 tok/s—**300x slower! Where did the compute go?**
- **Memory bandwidth ceiling**: Even for 1 token, the GPU must stream all **16 GB of weights** (plus the session's KV Cache) from HBM into tensor cores:
  - $3.35\text{ TB/s} \div 16\text{ GB} \approx \mathbf{209\text{ tok/s}}$!
  - Over 99% of the time, the tensor cores sit idle waiting for HBM bytes. That is the **Roofline Model** in action.

## Architecture & Mechanism: Prefill vs. Decode, Prefix Caching, and FlashAttention

```mermaid
flowchart LR
    Prompt["Input Context (e.g., 16K System + Tools + History)"] --> Prefill["Phase 1: Prefill (Large GEMM, High Arithmetic Intensity -> Compute-Bound)"]
    Prefill -->|"Compute All Layer K, V Once into HBM"| KVCache["KV Cache in VRAM (Reusable Across Turns via Prefix Cache!)"]
    Prefill -->|"Emit Token 1 (Latency = TTFT)"| Decode["Phase 2: Decode Loop (1-Token GEMV -> Memory-Bandwidth-Bound)"]
    KVCache <-->|"Stream All Past K, V + Append 1 New K, V Per Step"| Decode
    Decode -->|"Stream Tokens (Step Latency = TPOT)"| User["User / Agent Harness"]
```

### Three Direct Consequences for Agent Engineers

1. **Why batching is nearly "free" up to the Roofline ridge (~295 FLOPs/Byte on H100)**: Serving 64 concurrent decode users reads the model weights from HBM *once* per step, multiplying throughput ~50x with barely any extra per-user latency—until KV Cache fills VRAM or saturates bandwidth.
2. **Why weight quantization speeds up low-batch Decode directly**: Shrinking weights from `bf16` (16 GB) to `INT4`/`FP4` (4 GB) quarters HBM bytes read per token, boosting single-user speed ~3–4x.
3. **Why Context Engineering obsesses over immutable prefixes**: Multi-turn agents resend the same 8,000-token system prompt and tool definitions on every turn. Keeping that prefix byte-identical lets vLLM/SGLang RadixAttention and cloud Prompt Caching skip 8,000 tokens of Prefill completely. Putting a changing timestamp (`Current time: 14:23:05`) on line 1 destroys **100%** of prefix cache hits!

### How FlashAttention Eliminates the $O(S^2)$ HBM Bottleneck

Standard attention computes $QK^\top$ (writing a massive $S \times S$ tensor to slow HBM), reads it back for Softmax (writing it to HBM again), and reads it a third time to multiply by $V$. **FlashAttention** tiles $Q, K, V$ into fast on-chip SRAM (~20–30 TB/s), computing dot products, causal masking, and **Online Softmax** (incrementally tracking running row maxima $m_i$ and denominators $\ell_i$ to rescale partial outputs cleanly) completely inside SRAM before writing only the compact $(S \times d_h)$ output once to HBM—exact math, $O(S)$ memory, 2–4x faster!

## Engineering Practice: Production VRAM & TTFT/TPOT Physics Estimator

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ModelConfig:
    name: str
    total_params_b: float       # Total params in billions (governs weight VRAM)
    active_params_b: float      # Active params in billions (same as total for dense; smaller for MoE)
    num_layers: int             # L
    num_kv_heads: int           # H_kv (after GQA reduction)
    head_dim: int               # d_h


@dataclass(frozen=True)
class GpuSpec:
    name: str
    vram_gb: float
    hbm_bandwidth_tb_s: float
    bf16_tflops: float


def kv_cache_bytes_per_token(model: ModelConfig, *, kv_dtype_bytes: int = 2) -> int:
    """KV Cache bytes per session per token: 2 * L * H_kv * d_h * bytes."""
    return 2 * model.num_layers * model.num_kv_heads * model.head_dim * kv_dtype_bytes


def estimate_serving_physics(
    model: ModelConfig,
    gpu: GpuSpec,
    *,
    weight_bytes: float = 2.0,    # bf16=2.0, fp8=1.0, int4=0.5
    kv_bytes: int = 2,            # bf16=2, fp8_kv=1
    batch_size: int = 16,
    seq_len: int = 8_192,
) -> None:
    weight_gb = model.total_params_b * weight_bytes
    active_weight_gb = model.active_params_b * weight_bytes
    per_tok_kv = kv_cache_bytes_per_token(model, kv_dtype_bytes=kv_bytes)
    total_kv_gb = (per_tok_kv * batch_size * seq_len) / (1024**3)
    total_vram_gb = weight_gb + total_kv_gb

    # Each decode step streams active weights + full concurrent KV Cache from HBM
    bytes_read_per_step_gb = active_weight_gb + total_kv_gb
    max_steps_per_sec = (gpu.hbm_bandwidth_tb_s * 1000.0) / bytes_read_per_step_gb
    est_tpot_ms = 1000.0 / (max_steps_per_sec * 0.7)
    est_total_tok_s = batch_size * max_steps_per_sec * 0.7

    # Prefill TTFT (compute-bound approximation: FLOPs ≈ 2 * active_params * seq_len)
    prefill_flops = 2.0 * (model.active_params_b * 1e9) * seq_len
    est_ttft_ms = (prefill_flops / (gpu.bf16_tflops * 1e12 * 0.5)) * 1000.0

    fits = "OK" if total_vram_gb <= gpu.vram_gb * 0.90 else "OOM (needs multi-GPU / quantization!)"
    print(f"=== {model.name} on {gpu.name} (B={batch_size}, S={seq_len}) ===")
    print(f"  Weight VRAM: {weight_gb:.1f} GB | KV/tok: {per_tok_kv/1024:.1f} KB | Total KV: {total_kv_gb:.2f} GB")
    print(f"  Total VRAM:  {total_vram_gb:.1f} / {gpu.vram_gb:.0f} GB -> {fits}")
    print(f"  Est TTFT (single {seq_len} prompt): ~{est_ttft_ms:.0f} ms")
    print(f"  Est Decode TPOT: ~{est_tpot_ms:.1f} ms/tok/user | Total throughput: ~{est_total_tok_s:.0f} tok/s\n")


if __name__ == "__main__":
    h100 = GpuSpec("H100 80GB SXM", vram_gb=80.0, hbm_bandwidth_tb_s=3.35, bf16_tflops=989.0)
    llama_8b = ModelConfig("8B-Dense (GQA 32Q:8KV)", total_params_b=8.0, active_params_b=8.0, num_layers=32, num_kv_heads=8, head_dim=128)
    llama_70b = ModelConfig("70B-Dense (GQA 64Q:8KV)", total_params_b=70.0, active_params_b=70.0, num_layers=80, num_kv_heads=8, head_dim=128)

    estimate_serving_physics(llama_8b, h100, weight_bytes=2.0, batch_size=32, seq_len=8_192)
    estimate_serving_physics(llama_70b, h100, weight_bytes=1.0, batch_size=8, seq_len=16_384)
```

## Engineering Tradeoffs and Common Pitfalls

| Optimization | Bottleneck Targeted | Payoff | Practical Caveat |
| --- | --- | --- | --- |
| **Prefix Caching / RadixAttention** | Prefill FLOPs, TTFT & input bill | Cuts multi-turn TTFT & input spend 70%–90% | **Keep static system prompt, tool schemas, and reference docs at the top; place timestamps/UUIDs at the end!** |
| **Weight Quantization (FP8 / AWQ INT4)** | Decode HBM bandwidth & VRAM | Fits larger models per GPU; speeds low-batch Decode 1.8–3x | Evaluate 4-bit impact on strict JSON & coding benchmarks |
| **KV Cache Quantization (FP8 KV)** | High-concurrency long-context VRAM | Doubles concurrent sessions / context length | Verify needle-in-a-haystack recall on ultra-long prompts |
| **Speculative Decoding** | Idle compute during low-batch Decode | Draft model proposes $K$ tokens verified in parallel (exact distribution, 1.5–2.5x speedup) | Gains shrink at huge batch sizes where compute is already saturated |
| **PagedAttention (vLLM)** | 60%–80% KV memory fragmentation | Dynamic OS-page block allocation lifts concurrency 2–4x | Standard in modern engines ([[inference-and-local-deployment/00-index\|Inference Engines and Local Deployment]]) |

## Self-Check

1. **A 32B model has $L = 64$ layers, $H_{kv} = 8$ KV heads, and $d_h = 128$ in `bf16` (2 bytes). Hand-calculate: (a) KV Cache KB per token per session; (b) total KV Cache GB across 20 concurrent 16,384-token agent sessions.**

<details>
<summary>Show Reference Answer & Explanation</summary>

(a) Per-token KV Cache:
$$2 \times 64 \times 8 \times 128 \times 2\text{ B} = 262{,}144\text{ B} = \mathbf{256\text{ KB/token}}$$
(b) Per 16,384-token session: $16{,}384 \times 256\text{ KB} = \mathbf{4.0\text{ GB}}$. Across 20 concurrent sessions: $20 \times 4.0\text{ GB} = \mathbf{80.0\text{ GB}}$ just for KV Cache! Plus 64 GB of `bf16` weights (144 GB total), this requires multi-GPU TP or FP8 weight + KV quantization.

</details>

2. **Your coding agent's 12,000-token system prompt + tool schema shows a `0%` Prompt Cache hit rate in production. Line 1 reads: `You are a coding assistant. Current UTC time: 2026-12-04T08:15:33Z`. Why did those 30 characters wipe out 100% of caching, and how do you fix it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Because causal attention makes every token $i$'s K/V depend strictly on all tokens $0..i-1$, prefix caching hashes from token 0 forward. A per-second timestamp on line 1 invalidates the hash at token ~10, forcing recomputation of all 12,000 static tokens on every turn! Move all immutable system rules, tool definitions, and static context to the top, and place dynamic timestamps/IDs inside the latest user turn to restore 90%+ cache hit rates.

</details>

3. **How does FlashAttention reduce memory from $O(S^2)$ to $O(S)$ *and* accelerate attention 2–4x with zero numerical approximation?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Standard attention is throttled by reading and writing the massive $(S \times S)$ score and probability matrices repeatedly between slow HBM and on-chip SRAM. FlashAttention tiles $Q, K, V$ into fast on-chip SRAM, fuses matmul, masking, **Online Softmax** rescaling, and value accumulation in one pass, and writes only the final $(S \times d_h)$ output back to HBM—producing mathematically identical output with $O(S)$ VRAM and far fewer HBM round trips.

</details>

## References

- [FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness (Dao et al., NeurIPS 2022)](https://arxiv.org/abs/2205.14135) — Foundational paper on IO-aware tiling and Online Softmax.
- [Efficient Memory Management for LLM Serving with PagedAttention (vLLM, Kwon et al., SOSP 2023)](https://arxiv.org/abs/2309.06180) — Paged KV memory management eliminating fragmentation.
- [SGLang: RadixAttention for Structured LLM Programs (Zheng et al., NeurIPS 2024)](https://arxiv.org/abs/2312.07104) — Tree-structured prefix caching for multi-turn agents.
- [Transformer Inference Arithmetic (Kipply / EleutherAI)](https://kipp.ly/transformer-inference-arithmetic/) — Crisp breakdown of Roofline math and KV Cache sizing.
- Next in depth: [[context-engineering/00-index|Context Engineering]] and [[inference-and-local-deployment/00-index|Inference Engines and Local Deployment]].
