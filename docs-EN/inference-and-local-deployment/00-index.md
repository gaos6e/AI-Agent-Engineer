---
title: "Inference Engines, Constrained Decoding, and Local Deployment"
tags:
  - ai-agent-engineer
  - learning-path
  - inference-engines
  - vllm
  - sglang
  - constrained-decoding
  - local-deployment
content_origin: original
content_status: validated
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: inference-and-local-deployment
ai_learning_domain: frameworks-and-adaptation
ai_learning_catalog_order: 6300
ai_learning_hard_prerequisites:
  - deep-learning
ai_learning_track_agent_platform_order: 630
ai_learning_track_agent_platform_kind: recommended
ai_learning_track_multimodal_realtime_order: 630
ai_learning_track_multimodal_realtime_kind: optional
difficulty: advanced
estimated_hours: "12-14"
lang: en
translation_key: 推理引擎与私有部署/00-目录.md
translation_source_hash: 08d717b6251e9fd6fb40875a7e2c17f9edd6a7e5550f007c478d3ab109f830d1
translation_route: zh-CN/推理引擎与私有部署/00-目录
translation_default_route: zh-CN/推理引擎与私有部署/00-目录
---

# Inference Engines, Constrained Decoding, and Local Deployment

> [!abstract] Core Mental Model
> - **LLM inference consists of two physically opposite bottlenecks**: **Prefill** is **compute-bound** (governing Time-to-First-Token, TTFT), whereas autoregressive **Decode** is **memory-bandwidth-bound** (governing Time-per-Output-Token, TPOT). Without Roofline intuition, serving optimization is pure guesswork.
> - **A modern inference engine is a GPU operating system**: vLLM's PagedAttention borrows virtual memory paging to erase 60%+ KV-cache fragmentation, Continuous Batching eliminates static-batch stragglers, and SGLang's RadixAttention plus Disaggregated Serving push multi-turn prefix reuse and P/D isolation even further.
> - **Prefix Caching and Constrained Decoding are the two highest-ROI serving levers for agents**: Multi-turn tool loops re-send 90%+ identical prefixes every step (prefix caching cuts TTFT 5–10x), while FSM/PDA-driven constrained decoding (xgrammar / Outlines) guarantees 100% schema-valid JSON and tool calls at near-zero overhead.
> - **Quantization and private hosting live or die by tool-calling accuracy and SLA-bounded Goodput**: Never evaluate serving stacks on raw unconstrained tokens/sec alone; size clusters around real P95 latency SLOs, verify quantization against strict tool evals, and build hybrid-cloud failover routing.

## Why Agent Engineers Must Understand Inference Systems

Application engineers often treat LLMs as an opaque `POST /v1/chat/completions` black box until production hits four hard systems walls:
1. **Multi-turn TTFT spikes**: Appending thousands of tool-output tokens every turn drives turn-8 TTFT to 6 seconds—when stabilizing the prompt prefix and enabling Prefix Caching drops it back to 300 ms.
2. **Private-deployment capacity shock**: Renting 8×H100 GPUs for a 70B model still queues out at 30 concurrent users when nobody calculated the KV-cache memory envelope.
3. **Silent quantization regressions**: Switching to aggressive 4-bit weights saves 50% VRAM and sounds fluent in chat—while quietly dropping strict multi-argument tool-calling accuracy by 12 points.
4. **Peak traffic bursts**: Designing hybrid routing where private vLLM/SGLang handles the steady 80% baseline while cloud APIs absorb bursts and failovers smoothly is what keeps platform teams sleeping through the night.

This systems course connects GPU Roofline physics, modern engine internals, constrained decoding, quantization/speculative acceleration, and hybrid capacity planning end to end.

## Course Architecture Overview

```mermaid
flowchart TD
    L1["L01: Inference Bottlenecks (Compute-Bound Prefill vs. Memory-Bound Decode / Roofline)"] --> L2["L02: Modern Engine Mechanics (PagedAttention / Continuous Batching / Disaggregated P-D)"]
    L2 --> L3["L03: Prefix Caching & Long-Context Multi-Turn Agent Optimization"]
    L3 --> L4["L04: Production Serving Stacks (vLLM / SGLang RadixAttention / Ollama & llama.cpp)"]
    L4 --> L5["L05: Constrained Structured Decoding (FSM / xgrammar / Outlines / Valid Tool Schemas)"]
    L4 --> L6["L06: Quantization & Acceleration Tradeoffs (FP8 / INT4 AWQ / GGUF / Speculative Decoding)"]
    L5 --> L7["L07: Hybrid Cloud & Private Routing (Cost Math / Capacity / Load Testing / Failover)"]
    L6 --> L7
```

## Learning Path and Syllabus

| Lesson | Topic | Core Engineering Problem Solved | Est. Time |
| --- | --- | --- | --- |
| 01 | [[inference-and-local-deployment/01-llm-inference-bottlenecks-and-roofline\|LLM Inference Bottlenecks: Compute-Bound Prefill vs. Bandwidth-Bound Decode]] | Master FLOPs, HBM bandwidth, arithmetic intensity, GQA KV-cache sizing, and TTFT/TPOT/Goodput | 35 min |
| 02 | [[inference-and-local-deployment/02-modern-inference-engine-mechanics\|Core Mechanics of Modern Inference Engines: PagedAttention, Batching & P/D Split]] | Dissect paged KV memory, iteration-level scheduling, Chunked Prefill, and Disaggregated Serving | 40 min |
| 03 | [[inference-and-local-deployment/03-prefix-caching-and-long-context-agent-optimization\|Prefix Caching and Long-Context Optimization for Multi-Turn Agents]] | Eliminate cache-busting bugs, size KV offloading/quantization, and structure cache-friendly prompts | 35 min |
| 04 | [[inference-and-local-deployment/04-production-serving-stacks-vllm-sglang-ollama\|Production Serving Stacks: vLLM, SGLang (RadixAttention), and Ollama / llama.cpp]] | Compare vLLM vs. SGLang architectures, tune production flags, Multi-LoRA, and local dev setups | 40 min |
| 05 | [[inference-and-local-deployment/05-constrained-structured-decoding\|Constrained Structured Decoding: FSMs, xgrammar/Outlines, and Valid Tool Schemas]] | Understand logit masks, FSM/PDA compilation, async overlap, and syntactic vs. semantic limits | 35 min |
| 06 | [[inference-and-local-deployment/06-quantization-and-acceleration-tradeoffs\|Quantization & Acceleration Tradeoffs: FP8, AWQ/GGUF, and Speculative Decoding]] | Evaluate quantization and draft/EAGLE/MTP speculative decoding against strict tool-calling accuracy | 35 min |
| 07 | [[inference-and-local-deployment/07-hybrid-cloud-and-private-routing-architecture\|Hybrid Cloud & Private Routing: Cost Math, Capacity, Load Testing & Failover]] | Plan GPU fleets, run SLO-driven load tests, and build prefix-aware routers with cloud spillover | 45 min |

## Prerequisites and Connected Courses

- **Hard prerequisite**: [[deep-learning-and-transformers/00-index|Deep Learning and Transformer Architecture]] (familiarity with self-attention $Q, K, V$ projections, GQA, and autoregressive decoding).
- **Recommended companions**: [[context-engineering/00-index|Context Engineering]] (paired with Lesson 03 prefix caching) and [[fine-tuning-and-agentic-rl/00-index|Model Fine-Tuning and Agentic RL]] (deploying your LoRA adapters and post-trained checkpoints).
- **Where to go next**:
  - Pair with [[llmops/00-index|LLMOps, Release Governance, and FinOps]] and [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]] for Prometheus GPU dashboards, SLO alerts, and canary routing.
  - Pair with [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]] for on-prem tenant isolation and compliance audits.

## Mastery Checklist

After completing this course, you should be able to:

- [ ] Compute model weight VRAM, KV-cache footprint per 1k tokens (with GQA), and theoretical peak decode tok/s for any open model on H100 / L40S / A100 hardware.
- [ ] Explain precisely which bottleneck PagedAttention, Continuous Batching, Chunked Prefill, and Disaggregated Serving each remove.
- [ ] Diagnose and fix a production multi-turn agent bug where prefix-cache hit rate drops from 85% to 5%.
- [ ] Launch and tune production vLLM or SGLang deployments with Prefix Caching, native tool-call parsers, and xgrammar structured decoding.
- [ ] Validate FP8/AWQ quantization and speculative decoding against tool-calling regression suites, and design a hybrid-cloud capacity and failover routing plan.

## Back to Main Roadmap

- [[all-of-ai|Return to the AI Agent Engineer Main Roadmap]]
