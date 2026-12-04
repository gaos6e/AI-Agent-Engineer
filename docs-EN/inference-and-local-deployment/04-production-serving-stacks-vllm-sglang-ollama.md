---
title: "Serving Stacks in Practice: vLLM, SGLang (RadixAttention), and Local Deployment (Ollama / llama.cpp)"
tags:
  - ai-agent-engineer
  - vllm
  - sglang
  - radixattention
  - ollama
  - llama-cpp
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 推理引擎与私有部署/04-主流推理栈工程实战.md
translation_source_hash: f3cc0a19320448010b9c66efc6872631f59f8347987dc1abc2f7eae676d6e4f6
translation_route: zh-CN/推理引擎与私有部署/04-主流推理栈工程实战
translation_default_route: zh-CN/推理引擎与私有部署/04-主流推理栈工程实战
---

# Serving Stacks in Practice: vLLM, SGLang (RadixAttention), and Local Deployment (Ollama / llama.cpp)

> [!abstract] Core Mental Model
> - **The 2026 open-weight serving stack has converged into two production engines plus two local tools**: Linux GPU production fleets pick between **vLLM** (broadest ecosystem, streamlined V1 engine, battle-tested Multi-LoRA and Kubernetes tooling) and **SGLang** (RadixAttention prefix trees, zero-overhead async scheduling, blazing structured decoding and frontier MoE optimization); laptops and workstations rely on **Ollama** built atop **llama.cpp**.
> - **Never put Ollama behind high-concurrency production traffic**: Ollama excels at zero-friction local developer workflows, but lacks the paged KV utilization, tensor-parallel scaling, structured decoding throughput, and granular Prometheus telemetry of vLLM and SGLang.
> - **Three launch flags agent teams forget most often**: `--enable-auto-tool-choice` paired with the exact model-family `--tool-call-parser`, `--reasoning-parser` for reasoning models, and explicit Prefix Caching / RadixAttention settings.
> - **Keep agent code engine-agnostic via OpenAI-compatible endpoints**: Point your client's `base_url` at `/v1/chat/completions` so local Ollama, staging vLLM, and production SGLang swap cleanly via environment variables alone.

## The Problem and Intuition: Why "Works on My Laptop in Ollama" Melts at 60 Concurrency

Teams new to self-hosting frequently install `ollama serve` on a 4×A100 server behind Nginx. Five beta testers see crisp responses—then 60 concurrent agent users arrive and the server grinds to a halt: low parallelism caps, poor multi-GPU tensor-parallel efficiency, limited xgrammar structured-decoding throughput, and no fine-grained queue or KV-cache Prometheus gauges for Kubernetes autoscaling.

Knowing exactly where **vLLM**, **SGLang**, and **Ollama / llama.cpp** belong saves months of operational thrashing.

## Architecture and Mechanics: Comparing the Three Serving Stacks

```mermaid
flowchart TD
    Dev["Local Dev / Air-Gapped Workstation (macOS / Windows)"] --> Loc["Ollama / llama.cpp"]
    Loc --> LocFeat["GGUF Quantization / Unified Memory / CPU+GPU Offload / Zero-Setup CLI"]

    Prod["Production GPU Fleet (Linux CUDA / ROCm)"] --> Choice{"Primary Workload Profile"}
    Choice -- "Broad Models / Multi-LoRA / Mature K8s Ops" --> VLLM["vLLM (V1 Engine)"]
    Choice -- "Heavy Tree Prefix Sharing / High-QPS JSON / Frontier MoE" --> SGL["SGLang (RadixAttention)"]

    VLLM --> VF["Block-Hashed PagedAttention + Multiprocess EngineCore + Mature Multi-LoRA"]
    SGL --> SF["Arbitrary-Boundary Radix Tree + Zero-Overhead Scheduler + Native xgrammar"]
```

### Key Architectural Differences

1. **vLLM (V1 Architecture)**
   - Isolates tokenization/API handling from a streamlined multiprocess `EngineCore`, enabling Chunked Prefill and block-hashed Automatic Prefix Caching by default.
   - **Standout strengths**: Fastest day-0 model and accelerator coverage (NVIDIA, ROCm, TPUs), rock-solid **Multi-LoRA hot-swapping (`--enable-lora`)** to serve dozens of tenant adapters from one base model, and deep Kubernetes/Prometheus integration.
2. **SGLang (RadixAttention)**
   - Stores cached KV sequences inside an explicit **Radix Tree** so requests share prefixes down to exact token boundaries (no 16-token block rounding) and uses cache-aware scheduling plus a **zero-overhead CPU scheduler** overlapped with GPU execution.
   - **Standout strengths**: Exceptional throughput on branching multi-turn agents, tightly integrated compressed-FSM xgrammar + Jump-Forward decoding, first-party cache-aware `sglang_router`, and aggressive large-MoE optimizations.
3. **Ollama & llama.cpp**
   - **llama.cpp** is a dependency-free C++/Metal/CUDA/Vulkan engine powering GGUF quantization and hybrid CPU+GPU offloading—capable of running 70B 4-bit models smoothly on high-RAM Apple Silicon laptops.
   - **Ollama** wraps llama.cpp in a Docker-like developer workflow—unbeatable for local agent prototyping, offline testing, and privacy-sensitive single-user workstations.

## Production and Local Launch Recipes

### 1. Production vLLM Launch Command (Linux GPU Node)

```bash
# macOS / Linux (Bash - run on Linux CUDA GPU host)
export HF_HOME="/data/hf_cache"
export VLLM_API_KEY="YOUR_INTERNAL_SERVING_TOKEN"

vllm serve Qwen/Qwen2.5-32B-Instruct-AWQ \
  --host 0.0.0.0 \
  --port 8000 \
  --tensor-parallel-size 2 \
  --gpu-memory-utilization 0.90 \
  --max-model-len 32768 \
  --max-num-seqs 64 \
  --max-num-batched-tokens 4096 \
  --enable-prefix-caching \
  --enable-auto-tool-choice \
  --tool-call-parser hermes \
  --guided-decoding-backend xgrammar \
  --api-key "$VLLM_API_KEY"
```

> [!note] Key Production Flags
> - `--gpu-memory-utilization 0.90` preserves ~10% headroom for CUDA graphs and workspace buffers.
> - Match `--tool-call-parser` strictly to your model family (`hermes` / `qwen3_xml` for Qwen, `llama3_json` for Llama 3.x, `deepseek_v3` for DeepSeek)—mismatching silently dumps raw tool JSON into `message.content` instead of `tool_calls`.
> - For multi-tenant fine-tuned adapters, append `--enable-lora --max-loras 8 --max-lora-rank 64 --lora-modules finance=/adapters/finance_v1 legal=/adapters/legal_v2`.

### 2. Production SGLang Launch Command (RadixAttention + xgrammar)

```bash
# macOS / Linux (Bash - run on Linux CUDA GPU host)
python -m sglang.launch_server \
  --model-path Qwen/Qwen2.5-32B-Instruct \
  --host 0.0.0.0 \
  --port 30000 \
  --tp 2 \
  --mem-fraction-static 0.88 \
  --context-length 32768 \
  --tool-call-parser qwen25 \
  --grammar-backend xgrammar \
  --api-key "YOUR_INTERNAL_SERVING_TOKEN"
```

*(RadixAttention is enabled by default in SGLang; front multiple replicas with `python -m sglang_router.launch_router --worker-urls ... --policy cache_aware` for prefix-aware routing out of the box.)*

### 3. Local Dev Setup (Ollama — Bash & PowerShell)

```bash
# macOS / Linux (Bash)
ollama pull qwen2.5:14b-instruct-q4_K_M
# Explicitly raise context length so long tool schemas are never silently truncated
OLLAMA_CONTEXT_LENGTH=16384 OLLAMA_NUM_PARALLEL=2 ollama serve
```

```powershell
# Windows (PowerShell)
ollama pull qwen2.5:14b-instruct-q4_K_M
$env:OLLAMA_CONTEXT_LENGTH = "16384"
$env:OLLAMA_NUM_PARALLEL = "2"
ollama serve
```

### 4. Engine-Agnostic OpenAI-Compatible Tool Probe (Python 3.12+)

```python
from __future__ import annotations

import os
from openai import OpenAI


def probe_serving_endpoint() -> None:
    # Switch between Ollama (:11434/v1), vLLM (:8000/v1), and SGLang (:30000/v1) via env vars only
    base_url = os.environ.get("LLM_BASE_URL", "http://127.0.0.1:11434/v1")
    api_key = os.environ.get("LLM_API_KEY", "LOCAL_DEV_PLACEHOLDER")
    model = os.environ.get("LLM_MODEL", "qwen2.5:14b-instruct-q4_K_M")

    client = OpenAI(base_url=base_url, api_key=api_key, timeout=30.0)
    tools = [
        {
            "type": "function",
            "function": {
                "name": "lookup_order",
                "description": "Look up authoritative read-only shipping status for an order.",
                "parameters": {
                    "type": "object",
                    "properties": {"order_id": {"type": "string", "pattern": "^ORD-[0-9]{4,10}$"}},
                    "required": ["order_id"],
                    "additionalProperties": False,
                },
            },
        }
    ]

    resp = client.chat.completions.create(
        model=model,
        temperature=0.0,
        messages=[
            {"role": "system", "content": "You are a support assistant. Call tools only for authoritative order facts."},
            {"role": "user", "content": "Where is order ORD-9021 right now?"},
        ],
        tools=tools,
        tool_choice="auto",
    )
    msg = resp.choices[0].message
    print("Tool calls:", msg.tool_calls)
    print("Content:", msg.content)
    print("Usage:", resp.usage)


if __name__ == "__main__":
    probe_serving_endpoint()
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | vLLM | SGLang | Ollama / llama.cpp |
| --- | --- | --- | --- |
| **Sweet spot** | General GPU production fleets, Multi-LoRA, enterprise K8s | Heavy multi-turn agents, high-QPS constrained JSON, frontier MoE | Local laptop dev, offline demos, Apple Silicon / CPU edge |
| **Prefix caching** | Block-hashed Automatic Prefix Caching (16/32-token blocks) | RadixAttention prefix tree (exact token granularity) | Basic single/limited slot reuse; weak multi-user sharing |
| **Multi-LoRA** | **Industry benchmark** (battle-tested dynamic adapters) | Supported and rapidly maturing | Static Modelfile / single-adapter only |
| **Structured / tool calling** | Broad `--tool-call-parser` catalog + xgrammar/guidance | Deep xgrammar compressed FSM + Jump-Forward decoding | Basic support; occasional streaming tool edge cases |
| **Observability** | Rich Prometheus `/metrics` + OTel tracing | Rich Prometheus `/metrics` + radix cache hit stats | Minimal logs; lacks production queue/KV gauges |

### Four Common Deployment Traps

1. **Silent context truncation in Ollama**: Default `num_ctx` values of `2048` or `4096` silently drop your system prompt from the front once tool schemas exceed the window—without throwing an error! Always set `OLLAMA_CONTEXT_LENGTH=16384` locally.
2. **Blaming the model when `--tool-call-parser` is missing**: Without `--enable-auto-tool-choice` and the right parser flag, `message.tool_calls` stays `None` while raw JSON leaks into `message.content`.
3. **Stretching Tensor Parallel across slow Ethernet nodes**: TP requires two `AllReduce` syncs per layer and belongs strictly inside NVLink-connected single nodes (2/4/8 GPUs). Scale horizontally across nodes via **Data Parallel replicas + prefix-aware routing**.
4. **Exposing unauthenticated `0.0.0.0:8000` endpoints**: Always enforce `--api-key`, private VPC networking, payload size caps, and per-tenant rate limits at your gateway.

## Self-Check Exercises

### Question 1
You have one 4×H100 NVLink server running a 14B FP8 model (which fits easily on a single H100 with 50+ GB left for KV-cache). Should you launch **Option A: one `TP=4` instance** or **Option B: four independent `TP=1` replicas behind a prefix-aware router**? Explain why.

<details>
<summary>Show Reference Answer & Explanation</summary>

**Choose Option B (4 × `TP=1` replicas + prefix-aware router)** unless an extreme single-stream latency mandate forces >250 tok/s per request.

**Why:**
1. **Higher aggregate Goodput**: Eliminating per-layer `AllReduce` communication yields higher total throughput across 4 replicas than one `TP=4` shard.
2. **Fault tolerance**: Losing one GPU or restarting one worker only drops 25% capacity instead of causing a 100% outage.
3. **High cache efficiency**: Prefix-aware routing keeps related sessions pinned to warm replicas.

</details>

### Question 2
Why does SGLang's RadixAttention shine on branching parallel workloads (such as running 5 parallel sub-agent queries over one shared 15k document prefix or Tree-of-Thoughts rollouts)?

<details>
<summary>Show Reference Answer & Explanation</summary>

RadixAttention represents cached sequences as a true prefix tree that forks at **any exact token boundary** without rounding to fixed block sizes, and pairs it with **longest-prefix-match scheduling** so sibling branches sharing a freshly computed parent prefix run together before LRU eviction can discard the shared trunk.

</details>

### Question 3
A developer tests an agent with 20 MCP tools locally on Ollama and notices it mysteriously ignores safety instructions from the top of the system prompt—yet the exact same code passes completely on staging vLLM. What local quirk almost certainly caused this?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Ollama's small default context window (`num_ctx=4096`) silently truncating the front of the prompt.** Twenty MCP tool definitions plus chat history easily surpass 4k tokens, pushing the system prompt out the front without error—whereas staging vLLM ran with `--max-model-len 32768` (and fails fast on overflow rather than silently dropping system rules). Fix by setting `OLLAMA_CONTEXT_LENGTH=16384` locally.

</details>

## References

- [vLLM Documentation: OpenAI-Compatible Server & Tool Calling](https://docs.vllm.ai/en/latest/features/tool_calling.html) — Official vLLM V1 launch parameters, tool parsers, and Multi-LoRA guides.
- [SGLang Documentation](https://docs.sglang.ai/) — Official RadixAttention, xgrammar, and cache-aware router documentation.
- [llama.cpp Repository](https://github.com/ggml-org/llama.cpp) — Core C++ local inference runtime and GGUF ecosystem.
- [Ollama Documentation](https://docs.ollama.com/) — Local model serving and environment configuration reference.
