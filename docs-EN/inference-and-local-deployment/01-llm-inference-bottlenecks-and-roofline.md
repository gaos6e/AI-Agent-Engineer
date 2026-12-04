---
title: "LLM Inference Bottlenecks Explained: Compute-Bound Prefill vs. Memory-Bandwidth-Bound Decode and Roofline Intuition"
tags:
  - ai-agent-engineer
  - inference-performance
  - roofline
  - kv-cache
  - ttft
  - tpot
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 推理引擎与私有部署/01-LLM推理性能瓶颈全解.md
translation_source_hash: ed253df03f9864db50a746803d27a94f444f0cabcd327d068c2287e182c0852c
translation_route: zh-CN/推理引擎与私有部署/01-LLM推理性能瓶颈全解
translation_default_route: zh-CN/推理引擎与私有部署/01-LLM推理性能瓶颈全解
---

# LLM Inference Bottlenecks Explained: Compute-Bound Prefill vs. Memory-Bandwidth-Bound Decode and Roofline Intuition

> [!abstract] Core Mental Model
> - **One model hits two opposite hardware walls across its lifecycle**: **Prefill** processes thousands of prompt tokens in parallel via dense matrix-matrix multiplies (GEMM), making it **compute-bound** (governing TTFT); autoregressive **Decode** generates one token at a time while streaming tens of gigabytes of weights plus KV-cache out of HBM every step, making it **memory-bandwidth-bound** (governing TPOT).
> - **The Roofline Ridge Point explains the magic of batching**: On an H100 SXM, the FP16 compute-to-bandwidth ratio is ~295 FLOPs/Byte. Single-stream ($B = 1$) decode sits around arithmetic intensity $I \approx 1$, leaving Tensor Cores idle over 99% of the time; raising concurrency to $B = 64$ reuses the exact same weight fetch across 64 requests for a massive throughput jump at minimal per-user slowdown.
> - **GQA (Grouped-Query Attention) saves long-context KV-cache capacity**: Mastering $2 \cdot L \cdot n_{\text{kv}} \cdot d_{\text{head}} \cdot b$ per token lets you size GPU fleets accurately before renting a single node.
> - **Judge serving systems by SLA-bounded Goodput—never raw unconstrained tokens/sec**: Track TTFT, TPOT/ITL, end-to-end latency, and maximum req/s that clears your real P95 latency SLOs.

## The Problem and Intuition: Why a 1,000-TFLOPS H100 Outputs Only ~45 Tokens/s on a 32B Model

Almost every engineer deploying their first open-weight model hits the same shock:
- An NVIDIA H100 SXM delivers **989 TFLOPS** of dense BF16 compute.
- A dense 32B model needs roughly $2 \times 32 \times 10^9 = 64\ \text{GFLOPs}$ per generated token.
- Pure compute math promises $\frac{989 \times 10^{12}}{64 \times 10^9} \approx 15,450\ \text{tokens/s}$!

Yet when you send a single request to your BF16 32B deployment, it streams at **45 tokens/s**—340x slower than peak FLOPs. Did you misconfigure CUDA? No—you hit the **Memory Wall**:
- BF16 32B weights occupy $32 \times 10^9 \times 2\ \text{bytes} = 64\ \text{GB}$.
- H100 SXM peak HBM3 bandwidth is **3.35 TB/s** (~2.6–3.0 TB/s sustained).
- Generating **one** autoregressive token requires streaming all 64 GB of weights from HBM into on-chip SRAM (plus reading/writing KV-cache):

$$
\text{Max Single-Stream Decode Speed} \le \frac{3,350\ \text{GB/s}}{64\ \text{GB/token}} \approx 52.3\ \text{tokens/s}
$$

45 tokens/s is already ~86% of achievable hardware memory bandwidth!

## Architecture and Mechanics: The Roofline Model and Prefill vs. Decode

**Arithmetic Intensity ($I$)** measures floating-point operations performed per byte moved from HBM ($\text{FLOPs/Byte}$). Every GPU has a hardware **Ridge Point**:

$$
I_{\text{ridge}} = \frac{\text{Peak Compute (FLOP/s)}}{\text{Peak Memory Bandwidth (Byte/s)}}
$$

On an H100 SXM (BF16 989 TFLOPS, 3.35 TB/s), $I_{\text{ridge}} \approx 295\ \text{FLOPs/Byte}$:
- When $I < I_{\text{ridge}}$, execution is **memory-bandwidth-bound**—speeding up requires either **moving fewer bytes** (quantization, speculative decoding) or **amortizing weight reads across more tokens** (batching).
- When $I \ge I_{\text{ridge}}$, Tensor Cores saturate (**compute-bound**).

```mermaid
flowchart LR
    Req["Input Prompt (Length S = 4,096 tokens)"] --> P["Phase 1: Prefill"]
    P --> PAttr["Matrix x Matrix (GEMM): 4,096 tokens in parallel | Compute-Bound -> Governs TTFT"]
    PAttr --> KV["Write Full Initial KV-Cache to HBM"]
    KV --> D["Phase 2: Autoregressive Decode (Loop N Steps)"]
    D --> DAttr["Vector x Matrix (GEMV, B=1): Streams full weights + KV per token | Memory-Bound -> Governs TPOT"]
    DAttr -- "Continue until EOS / max_tokens" --> D
    DAttr -- "EOS Reached" --> Done["Free Request KV-Cache Pages"]
```

### Why Batching Multiplies Throughput—Until KV-Cache Fills HBM

For a weight projection $W \in \mathbb{R}^{d \times d}$, batching $B = 64$ concurrent decode requests loads $W$ from HBM **once** and computes 64 tokens simultaneously, multiplying arithmetic intensity ~64x while barely changing per-step wall time. The catch: every concurrent request owns a growing **KV-Cache** that eventually hits either HBM capacity or KV read bandwidth.

### Exact KV-Cache Sizing Formula (with GQA)

For a model with $L$ layers, $n_{\text{kv}}$ key/value heads (Grouped-Query Attention), head dimension $d_{\text{head}}$, and element size $b$ bytes (`2` for BF16, `1` for FP8), per-token KV-cache storage is:

$$
\text{Bytes}_{\text{KV/token}} = 2 \times L \times n_{\text{kv}} \times d_{\text{head}} \times b
$$

For a typical 32B model ($L = 64$, $n_{\text{kv}} = 8$, $d_{\text{head}} = 128$, BF16 $b = 2$):
- Per token: $2 \times 64 \times 8 \times 128 \times 2 = 256\ \text{KB/token}$;
- One 8,192-token multi-turn agent trace: **$2.0\ \text{GB}$**;
- On an 80 GB H100 serving FP8 32B (~32 GB weights + ~8 GB overhead → 40 GB KV budget), you fit **~20 concurrent unshared 8k contexts** (or ~40 with FP8 KV-cache).

## Concrete Code: LLM Roofline, KV-Cache, and Concurrency Estimator (Python 3.12+)

Run this quick physics calculator before provisioning any inference fleet:

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ModelSpec:
    name: str
    params_b: float
    num_layers: int
    num_kv_heads: int
    head_dim: int
    weight_bytes: float = 2.0  # BF16=2.0, FP8=1.0, INT4=0.55
    kv_bytes: float = 2.0      # BF16=2.0, FP8=1.0


@dataclass(frozen=True)
class GpuSpec:
    name: str
    vram_gb: float
    hbm_bw_tb_s: float
    bf16_tflops: float
    bw_efficiency: float = 0.80


def analyze_serving_physics(
    model: ModelSpec,
    gpu: GpuSpec,
    *,
    num_gpus: int = 1,
    avg_context_tokens: int = 8192,
    vram_utilization: float = 0.90,
    runtime_overhead_gb: float = 4.0,
) -> dict[str, float | int | str]:
    total_vram_gb = gpu.vram_gb * num_gpus * vram_utilization
    weight_gb = (model.params_b * 1e9 * model.weight_bytes) / (1024 ** 3)
    kv_budget_gb = total_vram_gb - weight_gb - runtime_overhead_gb * num_gpus

    kv_bytes_per_token = 2 * model.num_layers * model.num_kv_heads * model.head_dim * model.kv_bytes
    kv_gb_per_req = (kv_bytes_per_token * avg_context_tokens) / (1024 ** 3)
    max_concurrent_reqs = max(0, int(kv_budget_gb // kv_gb_per_req)) if kv_gb_per_req > 0 else 0

    ridge_point = (gpu.bf16_tflops * 1e12) / (gpu.hbm_bw_tb_s * 1e12)
    eff_bw_gb_s = gpu.hbm_bw_tb_s * 1000.0 * gpu.bw_efficiency * num_gpus
    bytes_read_b1_gb = weight_gb + kv_gb_per_req
    max_b1_tok_s = eff_bw_gb_s / bytes_read_b1_gb if bytes_read_b1_gb > 0 else 0.0

    prefill_flops = 2.0 * (model.params_b * 1e9) * avg_context_tokens
    eff_tflops = gpu.bf16_tflops * 1e12 * 0.60 * num_gpus
    est_ttft_ms = (prefill_flops / eff_tflops) * 1000.0

    return {
        "deployment": f"{model.name} on {num_gpus}x {gpu.name}",
        "ridge_point_flops_per_byte": round(ridge_point, 1),
        "weight_vram_gb": round(weight_gb, 2),
        "kv_budget_gb": round(kv_budget_gb, 2),
        "kv_mb_per_1k_tokens": round(kv_bytes_per_token * 1000 / (1024 ** 2), 2),
        "max_concurrent_8k_reqs_no_prefix_cache": max_concurrent_reqs,
        "est_b1_decode_tok_s": round(max_b1_tok_s, 1),
        "est_8k_prefill_ttft_ms": round(est_ttft_ms, 1),
    }


if __name__ == "__main__":
    h100 = GpuSpec("H100-80GB-SXM", vram_gb=80, hbm_bw_tb_s=3.35, bf16_tflops=989)
    l40s = GpuSpec("L40S-48GB", vram_gb=48, hbm_bw_tb_s=0.864, bf16_tflops=362)

    m32_bf16 = ModelSpec("Dense-32B-BF16", 32.5, num_layers=64, num_kv_heads=8, head_dim=128, weight_bytes=2.0, kv_bytes=2.0)
    m32_fp8 = ModelSpec("Dense-32B-FP8", 32.5, num_layers=64, num_kv_heads=8, head_dim=128, weight_bytes=1.0, kv_bytes=1.0)
    m8_bf16 = ModelSpec("Dense-8B-BF16", 8.0, num_layers=32, num_kv_heads=8, head_dim=128, weight_bytes=2.0, kv_bytes=2.0)

    for res in (
        analyze_serving_physics(m32_bf16, h100, num_gpus=1),
        analyze_serving_physics(m32_fp8, h100, num_gpus=1),
        analyze_serving_physics(m8_bf16, l40s, num_gpus=1),
    ):
        print(res)
```

Three immediate engineering insights jump out:
1. **32B BF16 on 1×H100 leaves almost zero KV-cache headroom** (~7.5 GB → barely 3 concurrent unshared 8k sessions).
2. **Switching to FP8 weights + FP8 KV-cache on the exact same GPU** expands unshared 8k concurrency **12x** (3 → 37) while nearly doubling single-stream decode speed.
3. **L40S (0.864 TB/s GDDR6) vs. H100 (3.35 TB/s HBM3)**: L40S excels for cost-effective 8B–14B serving, while 32B+ low-latency decode heavily favors HBM3/HBM3e bandwidth.

## Core Serving Metrics and Tradeoffs

| Metric | Definition | Dominant Bottleneck | Practical Agent SLO Guidance |
| --- | --- | --- | --- |
| **TTFT** | Time from request arrival to first generated token | Prefill (compute + queueing) | Governs perceived responsiveness: `< 500 ms` for chat/voice, `< 1.5 s` for background tool turns |
| **TPOT / ITL** | Mean / P99 interval between consecutive output tokens | Decode (HBM bandwidth) | Human reading wants `< 50 ms` (>20 tok/s); multi-step JSON tool agents benefit strongly from `< 15 ms` |
| **E2E Latency** | $\text{TTFT} + N_{\text{out}} \times \text{TPOT}$ | Both phases combined | Governs non-streaming tool turns where full JSON must finish before tool dispatch |
| **Goodput** | Maximum req/s while **simultaneously meeting TTFT & TPOT SLOs** | Holistic scheduler + VRAM + compute | **The only honest capacity metric**—inflating batch size until TPOT hits 180 ms yields useless throughput |

### Two Classic Hardware Misconceptions

1. **"nvidia-smi says `GPU-Util 98%`, so compute is saturated!"** — False. `GPU-Util` only measures what fraction of time *some* CUDA kernel was active, even if Tensor Cores spent 95% of cycles stalled on HBM reads. Watch batch token count, KV-cache utilization, and TPOT instead.
2. **"Huge MoE models must be slow to decode."** — A 235B-total / 22B-active MoE model requires enough multi-GPU VRAM to store all 235B weights, yet single-stream decode only reads ~22B active parameters per token—matching a 22B dense model in speed!

## Self-Check Exercises

### Question 1
You serve a 14B BF16 model on one 80 GB H100. Raising concurrency from `B=1` to `B=32` barely nudges per-stream speed (`95 tok/s` → `78 tok/s`) while total throughput jumps 26x (`95` → `2,496 tok/s`). Explain why using the Roofline model.

<details>
<summary>Show Reference Answer & Explanation</summary>

At $B = 1$, decode sits deep in the memory-bandwidth-bound regime ($I \approx 1 \ll I_{\text{ridge}} \approx 295$), spending almost all wall time fetching 28 GB of weights from HBM while Tensor Cores sit idle. At $B = 32$, the GPU fetches those exact same 28 GB **once** to compute 32 tokens concurrently—multiplying arithmetic intensity 32x while remaining below the ridge point, so step time rises only modestly from extra KV-cache reads while total throughput scales nearly linearly.

</details>

### Question 2
A 70B model has $L = 80$ layers, $n_q = 64$ query heads, $n_{\text{kv}} = 8$ GQA heads, and $d_{\text{head}} = 128$ with BF16 KV-cache (`2` bytes). (a) How many MB does 1,024 tokens of KV-cache consume? (b) How much larger would KV-cache be under legacy MHA ($n_{\text{kv}} = 64$)?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **GQA KV-cache**:
   - Per token: $2 \times 80 \times 8 \times 128 \times 2 = 327,680\ \text{bytes} = 320\ \text{KB/token}$.
   - Per 1,024 tokens: **$320\ \text{MB}$** (so a single 32k-token context takes 10 GB).
2. **Legacy MHA ($n_{\text{kv}} = 64$)**: Exactly **8x larger** (**2.5 GB per 1,024 tokens**—a single 32k request would fill an entire 80 GB H100!). That is why GQA and MLA are universal in modern long-context LLMs.

</details>

### Question 3
Your infra team celebrates a vLLM tuning tweak that boosts peak cluster throughput from `4,000 tok/s` to `7,200 tok/s`, yet the real-time voice agent team blocks the release. Which two hidden metrics likely degraded?

<details>
<summary>Show Reference Answer & Explanation</summary>

Cranking batch limits or disabling Chunked Prefill inflates raw throughput by sacrificing latency:
1. **TTFT spike**: Long prefills and deep queues push first-token latency past 1.5 s, causing awkward silences in live speech.
2. **TPOT / ITL P99 spike**: Heavy batched KV-cache reads slow per-stream decoding below the TTS playout rate, causing choppy voice audio.
Always evaluate changes by **SLA-bounded Goodput** (throughput under strict TTFT and TPOT ceilings).

</details>

## References

- [Williams, Waterman & Patterson (2009): Roofline — An Insightful Visual Performance Model](https://dl.acm.org/doi/10.1145/1498765.1498785) — Seminal Roofline performance model linking arithmetic intensity, compute, and memory bandwidth.
- [Ainslie et al. (2023): GQA — Training Generalized Multi-Query Transformer Models](https://arxiv.org/abs/2305.13245) — Grouped-Query Attention for compact KV caches.
- [NVIDIA H100 Tensor Core GPU Architecture](https://resources.nvidia.com/en-us-tensor-core) — Hardware HBM3 bandwidth and Tensor Core specifications.
- Related course: [[deep-learning-and-transformers/00-index|Deep Learning and Transformer Architecture]].
