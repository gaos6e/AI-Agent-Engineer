---
title: "LLM 推理性能瓶颈全解：算力受限（Prefill）vs 显存带宽受限（Decode）与 Roofline 直觉"
tags:
  - ai-agent-engineer
  - 推理性能
  - Roofline
  - KV-Cache
  - TTFT
  - TPOT
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 推理引擎与私有部署/01-LLM推理性能瓶颈全解.md
translation_route: en/inference-and-local-deployment/01-llm-inference-bottlenecks-and-roofline
translation_default_route: zh-CN/推理引擎与私有部署/01-LLM推理性能瓶颈全解
---

# LLM 推理性能瓶颈全解：算力受限（Prefill）vs 显存带宽受限（Decode）与 Roofline 直觉

> [!abstract] 核心心智模型
> - **同一个大模型，在两个阶段撞上两堵完全不同的物理墙**：**Prefill** 一次性并行吞入几千个 Prompt Token，矩阵乘矩阵（GEMM）算术强度极高，属于**算力受限（Compute-Bound）**；**Decode** 每次只吐 1 个新 Token，但必须把几十 GB 模型权重 + 历史 KV-Cache 从显存完整搬进计算单元一次，属于**显存带宽受限（Memory-Bandwidth-Bound）**。
> - **Roofline 拐点（Ridge Point）一眼看穿批大小（Batch Size）魔法**：在 H100 SXM 上，FP16 算力与 HBM3 带宽之比约 $295\ \text{FLOPs/Byte}$。单请求（$B=1$）Decode 的算术强度仅 $\approx 1$，Tensor Core 有 **99% 以上的时间都在发呆等显存搬运**；把并发 Batch Size 从 1 提到 64，几乎不增加单用户生成延迟，却把总吞吐直接拉升几十倍！
> - **GQA（Grouped-Query Attention）是现代大模型拯救长上下文 KV-Cache 的大功臣**：算清每 Token 的 KV-Cache 字节数公式 $2 \cdot L \cdot n_{\text{kv}} \cdot d_{\text{head}} \cdot b$，就能在买卡之前精确预估并发上限。
> - **生产性能只看四个黄金指标**：TTFT（首字延迟）、TPOT / ITL（逐字间隔）、E2E 延迟，以及**满足 SLA 约束下的有效吞吐（Goodput）**——脱离延迟 SLA 谈极限 `tokens/s` 毫无工程意义。

## 问题与直觉：为什么一张 1,000 TFLOPS 的 H100 单跑 32B 模型每秒才吐 ~50 个字？

刚接触 GPU 推理部署的工程师几乎都会困惑于一个反直觉的现象：
- 一张 NVIDIA H100 SXM 拥有高达 **989 TFLOPS** 的 FP16/BF16 Tensor Core 稠密算力；
- 一个 32B 稠密模型每生成一个 Token 大约只需要 $2 \times 32 \times 10^9 = 64\ \text{GFLOPs}$ 的前向计算；
- 按纯算力除法，一张 H100 每秒理论上应该能吐出 $\frac{989 \times 10^{12}}{64 \times 10^9} \approx 15,450\ \text{tokens/s}$！

结果你满怀期待地把 BF16 的 32B 模型部署上去，发一条单并发请求实测——每秒只吐出了 **45 个 Token**，足足慢了 **340 倍**！是不是驱动装错了？是不是 vLLM 参数没调对？

都不是！答案藏在 **HBM3 显存带宽** 里：
- BF16 32B 模型的权重体积是 $32 \times 10^9 \times 2\ \text{bytes} = 64\ \text{GB}$；
- H100 SXM 的峰值显存带宽是 **3.35 TB/s**（实际有效带宽约 2.6–3.0 TB/s）；
- 自回归 Decode 阶段，**每生成仅仅 1 个 Token，GPU 就必须把全部 64 GB 权重从 HBM 显存搬进 SRAM 寄存器过一遍**（还不算读写历史 KV-Cache 的带宽）；
- 因此，单请求的绝对物理速度天花板仅仅是：

$$
\text{Max Single-Stream Decode Speed} \le \frac{3,350\ \text{GB/s}}{64\ \text{GB/token}} \approx 52.3\ \text{tokens/s}
$$

45 tokens/s 已经跑出了硬件有效显存带宽的 **86%**！你没配错任何东西，而是迎面撞上了计算机体系结构里经典的 **内存墙（Memory Wall）**。

## 机制拆解：Roofline 模型与 Prefill / Decode 双阶段解剖

**算术强度（Arithmetic Intensity, $I$）** 定义为“每从显存搬运 1 字节数据所执行的浮点运算次数（$\text{FLOPs/Byte}$）”。每一块 GPU 都有一个硬件拐点（Ridge Point）：

$$
I_{\text{ridge}} = \frac{\text{Peak Compute (FLOP/s)}}{\text{Peak Memory Bandwidth (Byte/s)}}
$$

以 H100 SXM（BF16 989 TFLOPS，HBM3 3.35 TB/s）为例，$I_{\text{ridge}} \approx 295\ \text{FLOPs/Byte}$：
- 当算子的算术强度 $I < I_{\text{ridge}}$ 时，受限于显存带宽（**Memory-Bound**），加再多算力也没用，只有**减少搬运字节数（量化 / 投机解码）**或**提高权重复用率（增大 Batch Size）**才能提速；
- 当算术强度 $I \ge I_{\text{ridge}}$ 时，计算单元彻底吃满（**Compute-Bound**），此时性能由 Tensor Core 峰值算力决定。

```mermaid
flowchart LR
    Req["输入 Prompt (长度 S = 4,096 tokens)"] --> P["阶段一: Prefill 预填充"]
    P --> PAttr["矩阵 x 矩阵 (GEMM): 并行算完 4,096 token | 算术强度极高 (Compute-Bound) -> 决定 TTFT"]
    PAttr --> KV["写入完整初始 KV-Cache 至 HBM 显存"]
    KV --> D["阶段二: Decode 自回归解码 (循环 N 步)"]
    D --> DAttr["向量 x 矩阵 (GEMV, B=1): 每步搬运全量权重 + KV | 算术强度低 (Memory-Bound) -> 决定 TPOT"]
    DAttr -- "未生成 EOS 且未达 max_tokens" --> D
    DAttr -- "生成 EOS" --> Done["释放该请求的 KV-Cache 页块"]
```

### 为什么增大 Batch Size 能神奇地让吞吐暴涨？

看权重线性投影层（$W \in \mathbb{R}^{d \times d}$）：
- 当批大小 $B = 1$ 时，搬运一次 $W$（$2d^2$ 字节）只算 1 个 Token（$2d^2$ FLOPs），算术强度 $I \approx 1\ \text{FLOP/Byte}$；
- 当批大小提高到 $B = 64$ 时，**同样只从 HBM 搬运一次权重 $W$**，却同时为 64 个并发请求各算了 1 个 Token，权重搬运摊薄 64 倍，算术强度跃升至 $I \approx 64$！
- **但批大小不能无限增大**——因为每个并发请求都独占一份不断增长的 **KV-Cache**！当显存被 KV-Cache 塞满，或读写庞大 KV-Cache 本身吃光 HBM 带宽时，TPOT 会急剧恶化。

### 精确计算 KV-Cache 显存占用（含 GQA）

对于一个 $L$ 层、每层 $n_{\text{kv}}$ 个 KV 注意力头（采用 Grouped-Query Attention，往往远小于 Query 头数 $n_q$）、单头维度 $d_{\text{head}}$、精度每元素占 $b$ 字节（BF16 为 2 字节，FP8 为 1 字节）的 Transformer 模型，单个请求每增加 1 个上下文 Token 需要占用的 KV-Cache 显存为：

$$
\text{Bytes}_{\text{KV/token}} = 2 \times L \times n_{\text{kv}} \times d_{\text{head}} \times b
$$

系数 $2$ 对应同时存储 Key 和 Value 两个张量。以典型 32B 模型为例（$L = 64$，$n_{\text{kv}} = 8$，$d_{\text{head}} = 128$，BF16 $b = 2$）：
- 每 Token 占用：$2 \times 64 \times 8 \times 128 \times 2 = 262,144\ \text{bytes} = 256\ \text{KB/token}$；
- 单条 8,192 Token 的多轮 Agent 上下文占用：$8,192 \times 256\ \text{KB} = 2.0\ \text{GB}$；
- 若 1 张 80GB H100 跑 FP8 32B（权重 32GB，预留激活与系统开销 8GB），剩下 40GB 给 KV-Cache，理论上**最多同时容纳 20 条 8k 上下文并发请求**（不开启前缀共享时）！这就是为什么长上下文多轮 Agent 最容易撞上 **KV-Cache 容量墙**。

## 工程实战代码：LLM Roofline、KV-Cache 与并发容量计算器（Python 3.12+）

在租任何 GPU 之前，用下面这段纯 Python 脚本先算一遍物理账本——1 秒钟就能判断某个模型在目标显卡上到底跑不跑得动、单流最快每秒吐多少字、最多扛多少并发：

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ModelSpec:
    name: str
    params_b: float           # 总参数量（十亿，Dense 模型）
    num_layers: int           # Transformer 层数 L
    num_kv_heads: int         # GQA KV 头数 n_kv
    head_dim: int             # 单头维度 d_head
    weight_bytes: float = 2.0 # 权重每参数字节数 (BF16=2.0, FP8=1.0, INT4=0.55)
    kv_bytes: float = 2.0     # KV Cache 精度字节数 (BF16=2.0, FP8=1.0)


@dataclass(frozen=True)
class GpuSpec:
    name: str
    vram_gb: float
    hbm_bw_tb_s: float        # 峰值显存带宽 (TB/s)
    bf16_tflops: float        # 峰值 BF16 稠密算力 (TFLOPS)
    bw_efficiency: float = 0.80  # 工程有效带宽系数（典型 0.75-0.85）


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

    # Roofline 物理上限估算
    ridge_point = (gpu.bf16_tflops * 1e12) / (gpu.hbm_bw_tb_s * 1e12)
    eff_bw_gb_s = gpu.hbm_bw_tb_s * 1000.0 * gpu.bw_efficiency * num_gpus
    # B=1 单请求每步搬运: 全量权重 + 单条上下文 KV Cache
    bytes_read_b1_gb = weight_gb + kv_gb_per_req
    max_b1_tok_s = eff_bw_gb_s / bytes_read_b1_gb if bytes_read_b1_gb > 0 else 0.0

    # 粗估 4k prompt 首字延迟 (Prefill Compute-Bound，按 60% 有效算力计)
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

    qwen32b_bf16 = ModelSpec("Dense-32B-BF16", 32.5, num_layers=64, num_kv_heads=8, head_dim=128, weight_bytes=2.0, kv_bytes=2.0)
    qwen32b_fp8 = ModelSpec("Dense-32B-FP8", 32.5, num_layers=64, num_kv_heads=8, head_dim=128, weight_bytes=1.0, kv_bytes=1.0)
    llama8b_bf16 = ModelSpec("Dense-8B-BF16", 8.0, num_layers=32, num_kv_heads=8, head_dim=128, weight_bytes=2.0, kv_bytes=2.0)

    for res in (
        analyze_serving_physics(qwen32b_bf16, h100, num_gpus=1),
        analyze_serving_physics(qwen32b_fp8, h100, num_gpus=1),
        analyze_serving_physics(llama8b_bf16, l40s, num_gpus=1),
    ):
        print(res)
```

看输出对比你会立刻得到三个颠覆直觉的工程结论：
1. **32B BF16 在单张 H100 上几乎没有 KV-Cache 呼吸空间**：权重吃掉 ~60.5GB，扣掉系统开销后只剩 ~7.5GB 给 KV-Cache，只能勉强塞下 **3 条** 8k 并发请求！
2. **仅仅把 32B 切到 FP8 权重 + FP8 KV-Cache**：单卡 H100 的 KV 空间暴增到 ~37.7GB 且单请求 KV 体积减半，无缓存 8k 并发容量从 3 飙升到 **37 条（提升 12 倍！）**，同时单流 Decode 速度接近翻倍！
3. **L40S（GDDR6 0.864 TB/s）与 H100（HBM3 3.35 TB/s）的真正差距在带宽**：L40S 算力不差，但带宽只有 H100 的四分之一，因此非常适合 8B–14B 或 Prefill 偏重场景，跑 32B+ 高速 Decode 则明显受限。

## 核心性能指标与工程权衡

| 指标 | 定义 | 主要瓶颈阶段 | 面向 Agent 用户的体感与 SLA 建议 |
| --- | --- | --- | --- |
| **TTFT**（Time To First Token） | 从发请求到吐出第 1 个 Token 的耗时 | Prefill（算力 + 排队时间） | 决定“卡不卡”；对话/实时语音期望 `< 500ms`，多轮后台工具步期望 `< 1.5s` |
| **TPOT / ITL**（Time Per Output Token / Inter-Token Latency） | 生成阶段相邻两个 Token 的平均/P99 间隔 | Decode（HBM 显存带宽） | 决定“打字机流不流畅”；人类阅读需要 `< 50ms`（>20 tok/s），后台结构化工具调用期望越快越好（`< 15ms`） |
| **E2E Latency** | $\text{TTFT} + N_{\text{out}} \times \text{TPOT}$ | 两者叠加 | 后台非流式工具调用（如完整生成一段 JSON 参数）真正关心的端到端步长 |
| **Goodput** | 在**同时满足 TTFT 与 TPOT SLA 红线**前提下的有效请求吞吐（req/s） | 调度器 + 显存 + 算力综合平衡 | **唯一诚实的容量规划指标**；把 Batch 强拉到 256 导致 TPOT 飙到 180ms 换来的高吞吐全是无效垃圾吞吐 |

### 两个常见认知误区

1. **误区：看 GPU `nvidia-smi` 显示 `GPU-Util 98%` 就以为显卡算力吃满了**。
   **真相**：`GPU-Util` 只表示“过去采样周期内有至少一个 CUDA Kernel 在运行的时间比例”，哪怕 Kernel 95% 的时间都在空等 HBM 显存搬运，它照样显示 `98%`！判断到底卡在算力还是带宽，要看 `Nsight Compute` 或推理引擎暴露的 **Batch Token 数、KV-Cache 使用率与 TPOT 曲线**。
2. **误区：MoE（Mixture-of-Experts）模型参数很大所以推理一定很慢**。
   **真相**：MoE 模型（例如总参 235B、每次仅激活 22B 参数）在 **Prefill 和高并发大 Batch 时非常省算力**，但在 **单请求（$B=1$）Decode** 时，仍需按激活参数读取 22B 权重——而**显存容量**仍必须装下全部 235B 总参数权重（所以 MoE 往往需要多卡显存池，但单流速度接近 22B 稠密模型！）。

## 自检练习

### 问题 1
你把一个 14B BF16 模型的服务跑在单张 80GB H100 上。压测发现：当并发从 `B=1` 升到 `B=32` 时，单请求生成速度（tokens/s）只从 `95 tok/s` 微降到 `78 tok/s`，但集群总吞吐却从 `95 tok/s` 暴涨到了 `2,496 tok/s`（提升 26 倍）。请用 Roofline 模型解释背后的物理原因。

<details>
<summary>查看参考答案与解析</summary>

在 $B=1$ 时，Decode 处于极度 **Memory-Bandwidth-Bound** 区域（算术强度 $I \approx 1 \ll I_{\text{ridge}} \approx 295$），绝大部分耗时都在把 28GB 权重从 HBM 搬进计算单元，Tensor Core 几乎全程空闲。当并发提高到 $B=32$ 时，**每一步前向只需要把这 28GB 权重搬运一次就能同时服务 32 个请求**，算术强度提高 32 倍但仍未超过 H100 的 Roofline 拐点，因此权重读取时间基本不变（仅多了 32 份 KV-Cache 的读取开销使单流从 95 微降到 78），总吞吐却实现近线性暴涨！

</details>

### 问题 2
某 70B 模型的架构参数为：$L = 80$ 层，$n_q = 64$ 个 Query 头，$n_{\text{kv}} = 8$ 个 GQA KV 头，$d_{\text{head}} = 128$。如果 KV-Cache 使用 BF16（2 字节），请计算：（a）每 1,024 个上下文 Token 占用多少 MB KV-Cache？（b）如果该模型没用 GQA 而是古老的 MHA（$n_{\text{kv}} = 64$），显存开销会放大多少倍？

<details>
<summary>查看参考答案与解析</summary>

1. **GQA 下的 KV-Cache**：
   - 每 Token 字节数：$2 \times 80 \times 8 \times 128 \times 2 = 327,680\ \text{bytes} = 320\ \text{KB/token}$；
   - 每 1,024 Token：$320\ \text{KB} \times 1,024 = 320\ \text{MB}$。
   （若单条长对话达到 32k Token，单请求就需吃掉 $32 \times 320\ \text{MB} = 10\ \text{GB}$ KV 显存！）
2. **与 MHA 对比**：MHA 时 $n_{\text{kv}} = 64$ 是 GQA（8）的 **8 倍**，每 1,024 Token 将暴涨到 **2.5 GB**（32k 上下文单请求吃满 80GB H100！），这就是为什么现代 2026 长上下文大模型几乎全部标配 GQA 或 MLA（Multi-head Latent Attention）。

</details>

### 问题 3
在一次线上发布评审中，基础设施团队展示新调优参数让 vLLM 集群的峰值吞吐从 `4,000 tok/s` 提升到了 `7,200 tok/s`，但语音交互 Agent 团队却强烈反对上线。他们可能看到了哪两项隐藏恶化的指标？

<details>
<summary>查看参考答案与解析</summary>

基础设施团队很可能通过拉大 `max_num_seqs` / `max_num_batched_tokens` 或关闭 Chunked Prefill 换取了极限总吞吐，却导致两项直接决定实时语音 Agent 生死的延迟指标崩盘：
1. **TTFT（首字延迟）飙升**：长请求排队或大批次 Prefill 阻塞导致首字超过 1.5s，语音对话出现明显冷场；
2. **TPOT / ITL P99（逐字间隔尾延迟）恶化**：超大 Batch 读写 KV-Cache 拖慢单流解码速率，导致 TTS 语音合成流断续卡顿。
正确评审标准必须是 **SLA-Bounded Goodput**（在 TTFT < 500ms 且 TPOT < 35ms 的硬约束下能扛住的最大有效吞吐）。

</details>

## 参考资料

- [Williams, Waterman & Patterson (2009): Roofline — An Insightful Visual Performance Model](https://dl.acm.org/doi/10.1145/1498765.1498785) — 算术强度与算力/带宽双界模型的奠基经典论文。
- [Ainslie et al. (2023): GQA — Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints](https://arxiv.org/abs/2305.13245) — Grouped-Query Attention 压缩 KV-Cache 的核心原理。
- [NVIDIA H100 Tensor Core GPU Architecture Whitepaper](https://resources.nvidia.com/en-us-tensor-core) — 官方 HBM3 带宽与 FP16/FP8 Tensor Core 峰值参数参考。
- 关联课程：[[深度学习与Transformer/00-目录|深度学习与 Transformer 架构]]。
