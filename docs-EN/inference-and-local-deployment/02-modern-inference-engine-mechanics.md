---
title: "Core Mechanics of Modern Inference Engines: PagedAttention, Continuous Batching, and Disaggregated Serving"
tags:
  - ai-agent-engineer
  - pagedattention
  - continuous-batching
  - chunked-prefill
  - disaggregated-serving
  - vllm
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 推理引擎与私有部署/02-现代推理引擎核心机制.md
translation_source_hash: 35def53c309082eba477c6efd46c2c866a84182f6ed9d8f2d68f1069538c2f26
translation_route: zh-CN/推理引擎与私有部署/02-现代推理引擎核心机制
translation_default_route: zh-CN/推理引擎与私有部署/02-现代推理引擎核心机制
---

# Core Mechanics of Modern Inference Engines: PagedAttention, Continuous Batching, and Disaggregated Serving

> [!abstract] Core Mental Model
> - **PagedAttention brings OS virtual memory paging onto GPUs**: Legacy engines pre-allocated contiguous KV tensors sized to `max_model_len`, wasting 60–80% of HBM to fragmentation. PagedAttention slices KV-cache into fixed physical blocks (e.g., 16 tokens each), allocates non-contiguously on demand via block tables, and unlocks **Copy-on-Write prefix sharing**.
> - **Continuous Batching (iteration-level scheduling) kills the straggler problem**: Rather than waiting for the slowest request in a static batch to finish, the scheduler evicts completed sequences and admits queued requests at **every single decode step**, multiplying effective throughput 5–10x.
> - **Chunked Prefill stops long prompts from freezing streaming users**: Splitting a sudden 32k prefill into budgeted chunks (e.g., 2,048 tokens) and piggybacking them alongside active decode tokens keeps Tensor Cores fed while holding streaming ITL steady.
> - **Disaggregated Serving (P/D split) is the large-scale endgame**: Physically separating compute-heavy Prefill workers from bandwidth-heavy Decode workers—transferring computed KV-cache over RDMA/NVLink (NIXL / Mooncake)—eliminates interference and lets each pool scale independently.

## The Problem and Intuition: Why Wrapping `transformers.generate()` Collapses Under 20 Users

Deploying raw PyTorch `model.generate()` behind FastAPI immediately triggers three cascading failures:
1. **Fragmentation OOM**: Reserving contiguous buffers up to `max_model_len = 32768` for 200-token requests burns over 70% of HBM on unused padding and fragmentation.
2. **Static batch stragglers**: Request A finishes in 15 tokens (`{"action": "approve"}`) while Request B writes a 1,500-token report; Request A's GPU slot idles for 1,485 steps.
3. **Prefill-decode interference**: Forty users enjoy smooth 30 ms streaming until user 41 submits a 20,000-token codebase prompt, monopolizing the GPU for 1.8 seconds and freezing all 40 live streams simultaneously.

Modern inference engines (vLLM, SGLang, TensorRT-LLM) solve all three with four foundational primitives.

## Architecture and Mechanics: How the Four Primitives Fit Together

### 1. PagedAttention: Block Tables and Copy-on-Write Prefix Sharing

Just like OS virtual pages map contiguous logical addresses onto scattered physical frames, PagedAttention maps logical token positions onto fixed-size HBM physical blocks (`block_size = 16` or `32`):

```mermaid
flowchart LR
    subgraph ReqA["Request A (System Prompt + Ticket 1)"]
        LA0["Logical Block 0 (System 0..15)"]
        LA1["Logical Block 1 (System 16..31)"]
        LA2["Logical Block 2 (User A 32..47)"]
    end

    subgraph ReqB["Request B (Same System Prompt + Ticket 2)"]
        LB0["Logical Block 0 (System 0..15)"]
        LB1["Logical Block 1 (System 16..31)"]
        LB2["Logical Block 2 (User B 32..47)"]
    end

    subgraph HBM["GPU HBM Physical Block Pool (Non-Contiguous, Near-Zero Waste)"]
        PB7["Physical Block #7 (ref=2 Shared Read-Only)"]
        PB2["Physical Block #2 (ref=2 Shared Read-Only)"]
        PB9["Physical Block #9 (ref=1 Private)"]
        PB4["Physical Block #4 (ref=1 Private)"]
    end

    LA0 --> PB7
    LB0 --> PB7
    LA1 --> PB2
    LB1 --> PB2
    LA2 --> PB9
    LB2 --> PB4
```

This single idea delivers three massive wins:
- **~96%+ effective KV memory utilization** (waste is capped at <16 tokens in the tail block);
- **Zero-copy prefix sharing** via reference-counted read-only blocks (`ref=2`), branching cleanly with Copy-on-Write;
- **Graceful preemption** (swapping blocks to host RAM or recomputing under extreme spikes instead of crashing OOM).

### 2. Continuous Batching + Chunked Prefill (Single-Node Balance)

- **Iteration-Level Scheduling (Orca / vLLM)**: The scheduler updates the active batch on *every forward step* (~15–40 ms)—reclaiming blocks the instant a sequence emits EOS and admitting queued work immediately.
- **Chunked Prefill (Sarathi-Serve / vLLM V1 default)**: Enforces a per-step token budget (`max_num_batched_tokens`, e.g., `2048`–`4096`). A 16k prompt is sliced into chunks piggybacked onto active decode iterations, filling otherwise idle Tensor Core capacity (Roofline synergy!) while keeping streaming ITL smooth.

### 3. Disaggregated Serving (Separate Prefill and Decode Pools)

At multi-node scale with strict TTFT and TPOT SLOs, Prefill and Decode want different parallelism strategies and replica counts. **Disaggregated Serving** (DistServe, Mooncake, vLLM + NIXL, SGLang PD) splits them into independently scaled pools linked by high-speed KV transfer:

```mermaid
flowchart LR
    GW["Prefix-Aware Router Gateway"] --> PPool

    subgraph PPool["Prefill Pool (Compute-Optimized, Scaled by Input Tokens)"]
        P1["Prefill Worker #1 (Computes Prompt KV)"]
        P2["Prefill Worker #2"]
    end

    PPool -- "High-Speed Zero-Copy KV Transfer (NVLink / RDMA / NIXL)" --> DPool

    subgraph DPool["Decode Pool (Bandwidth-Optimized, Low-Jitter ITL)"]
        D1["Decode Worker #1 (Streams Output Tokens)"]
        D2["Decode Worker #2"]
        D3["Decode Worker #3"]
    end

    DPool --> Client["Streaming Tokens Back to Agent Client"]
```

Matching P:D ratios to workload shape (e.g., **2P:1D** for long-input RAG/tool agents vs. **1P:3D** for long-CoT reasoning models) regularly lifts SLA-bounded Goodput by **1.5–3x**.

## Concrete Code: Paged KV Block Manager & Continuous Batching Simulator (Python 3.12+)

This ~100-line Python 3.12+ simulator makes physical block tables, zero-copy prefix hashing, LRU block revival, and iteration-level scheduling crystal clear:

```python
from __future__ import annotations

import hashlib
from collections import deque
from dataclasses import dataclass, field


@dataclass
class PhysicalBlock:
    block_id: int
    ref_count: int = 0
    prefix_hash: str | None = None


class PagedKVCacheManager:
    """Minimal PagedAttention block pool with content-addressed prefix sharing."""

    def __init__(self, num_blocks: int, block_size: int = 16) -> None:
        self.block_size = block_size
        self.blocks = [PhysicalBlock(i) for i in range(num_blocks)]
        self.free_ids: deque[int] = deque(range(num_blocks))
        self.hash_to_block: dict[str, int] = {}

    def _chunk_hash(self, parent_hash: str, token_chunk: tuple[int, ...]) -> str:
        raw = f"{parent_hash}:{token_chunk}".encode("utf-8")
        return hashlib.sha256(raw).hexdigest()[:16]

    def allocate_prefix(self, tokens: list[int]) -> tuple[list[int], int]:
        """Allocate blocks; reuse matching full prefix blocks zero-copy via ref_count."""
        block_table: list[int] = []
        cache_hits = 0
        parent_hash = "ROOT"

        for start in range(0, len(tokens), self.block_size):
            chunk = tuple(tokens[start : start + self.block_size])
            is_full_block = len(chunk) == self.block_size
            chunk_hash = self._chunk_hash(parent_hash, chunk) if is_full_block else None

            if chunk_hash and chunk_hash in self.hash_to_block:
                bid = self.hash_to_block[chunk_hash]
                if self.blocks[bid].ref_count == 0:
                    # Revive cached block from LRU free queue before eviction
                    self.free_ids.remove(bid)
                self.blocks[bid].ref_count += 1
                block_table.append(bid)
                cache_hits += 1
            else:
                if not self.free_ids:
                    raise MemoryError("KV block pool exhausted; trigger queueing or preemption")
                bid = self.free_ids.popleft()
                old_hash = self.blocks[bid].prefix_hash
                if old_hash and self.hash_to_block.get(old_hash) == bid:
                    del self.hash_to_block[old_hash]
                self.blocks[bid].ref_count = 1
                self.blocks[bid].prefix_hash = chunk_hash
                if chunk_hash:
                    self.hash_to_block[chunk_hash] = bid
                block_table.append(bid)

            if chunk_hash:
                parent_hash = chunk_hash
        return block_table, cache_hits

    def free_sequence(self, block_table: list[int]) -> None:
        """Decrement refs; blocks hitting ref_count=0 stay hashed at the LRU tail until evicted."""
        for bid in block_table:
            blk = self.blocks[bid]
            blk.ref_count -= 1
            if blk.ref_count == 0:
                self.free_ids.append(bid)


@dataclass
class SimRequest:
    req_id: str
    prompt_tokens: list[int]
    remaining_decode_steps: int
    block_table: list[int] = field(default_factory=list)


def demo_continuous_batching() -> None:
    mgr = PagedKVCacheManager(num_blocks=20, block_size=4)
    shared_sys = [101, 102, 103, 104, 201, 202, 203, 204]

    queue = deque([
        SimRequest("req-A-short", shared_sys + [11, 12], remaining_decode_steps=2),
        SimRequest("req-B-long", shared_sys + [21, 22], remaining_decode_steps=5),
        SimRequest("req-C-wait", shared_sys + [31, 32], remaining_decode_steps=2),
    ])
    active: list[SimRequest] = []
    max_batch = 2

    step = 0
    while queue or active:
        step += 1
        while queue and len(active) < max_batch:
            req = queue.popleft()
            req.block_table, hits = mgr.allocate_prefix(req.prompt_tokens)
            active.append(req)
            print(f"[Step {step}] Admitted {req.req_id} | blocks={req.block_table} | prefix_cache_hits={hits}")

        finished: list[SimRequest] = []
        for req in active:
            req.remaining_decode_steps -= 1
            if req.remaining_decode_steps == 0:
                finished.append(req)
        for req in finished:
            active.remove(req)
            mgr.free_sequence(req.block_table)
            print(f"[Step {step}] Finished {req.req_id} -> freed {req.block_table} (free_blocks={len(mgr.free_ids)})")


if __name__ == "__main__":
    demo_continuous_batching()
```

Running this shows `req-C-wait` stepping immediately into the freed slot at Step 3 (without waiting for `req-B-long`) while achieving 100% zero-copy prefix cache hits on blocks `[0, 1]`.

## Engineering Tradeoffs and Common Pitfalls

| Mechanism | Bottleneck Eliminated | Best Scale | Common Misconfigurations |
| --- | --- | --- | --- |
| **PagedAttention** | Contiguous KV fragmentation; enables CoW sharing | **All scales (always on)** | Setting `gpu-memory-utilization` to `0.98` causes CUDA graph or workspace OOMs (keep at `0.88–0.92`) |
| **Continuous Batching** | Static-batch straggler idle time | **All scales (always on)** | Setting `max-num-seqs` too high degrades TPOT past your interactive SLO |
| **Chunked Prefill** | Long prompts stalling live decode streams | Single-node & small clusters (1–8 GPUs) | Tiny `max-num-batched-tokens` (e.g., 256) starves prefill compute and hurts TTFT; tune around `2048–8192` |
| **Disaggregated P/D** | Full P/D interference removal & independent scaling | **Large clusters (≥16 GPUs + RDMA/NVLink)** | Deploying P/D over slow 10 Gbps TCP Ethernet makes KV transfer slower than recomputing prefill locally! |

## Self-Check Exercises

### Question 1
On a single H100 streaming to 30 live chat users, an occasional user uploads a 24k-token document. Contrast the user experience for the 30 live streams with Chunked Prefill disabled versus enabled (`max_num_batched_tokens=2048`).

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Disabled**: The 24k prefill monopolizes the GPU for ~1–2 seconds, visibly freezing token output for all 30 live users simultaneously (severe ITL P99 spike).
- **Enabled (`2048` budget)**: The 24k prefill slices into ~12 small chunks piggybacked alongside the 30 active decode tokens, keeping ITL jitter in the tens of milliseconds while soaking up idle Tensor Core cycles during decode.

</details>

### Question 2
Your team owns two cloud VMs with 1×L40S each, connected only by standard 10 Gbps Ethernet (no InfiniBand RDMA). A colleague suggests making VM 1 a Prefill worker and VM 2 a Decode worker. Show with quick math why this hurts performance.

<details>
<summary>Show Reference Answer & Explanation</summary>

An 8k-token KV-cache for a 14B–32B model spans roughly **1–2 GB** (8–16 Gbits). Over 10 Gbps TCP (~1 GB/s practical throughput), shipping that KV-cache across the network burns **1–2 full seconds of pure transfer latency**—slower than simply running prefill locally! Disaggregated serving requires NVLink or 200–400 Gbps RDMA; on two Ethernet-connected GPUs, run independent replicas with Chunked Prefill and prefix-aware load balancing.

</details>

### Question 3
In `PagedKVCacheManager.free_sequence()`, why keep a block's `prefix_hash` mapped even after `ref_count` drops to `0`, moving it to the tail of `free_ids` instead of wiping it immediately?

<details>
<summary>Show Reference Answer & Explanation</summary>

This implements **LRU prefix revival** (the backbone of Automatic Prefix Caching). When a multi-turn agent finishes turn 1, executes a local tool for 500 ms, and submits turn 2, >90% of turn 2's prefix matches turn 1 verbatim. Keeping unreferenced blocks hashed until evicted lets turn 2 revive the exact physical blocks instantly with zero redundant prefill compute.

</details>

## References

- [Kwon et al. (2023): Efficient Memory Management for Large Language Model Serving with PagedAttention (SOSP '23)](https://arxiv.org/abs/2309.06180) — Foundational vLLM and PagedAttention paper.
- [Yu et al. (2022): Orca — A Distributed Serving System for Transformer-Based Generative Models (OSDI '22)](https://www.usenix.org/conference/osdi22/presentation/yu) — Introduced iteration-level Continuous Batching.
- [Agrawal et al. (2024): Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve](https://arxiv.org/abs/2403.02310) — Chunked Prefill and decode-piggybacking mechanics.
- [Zhong et al. (2024): DistServe — Disaggregating Prefill and Decoding for Goodput-Optimized LLM Serving (OSDI '24)](https://arxiv.org/abs/2401.09670) — Disaggregated P/D serving architecture.
