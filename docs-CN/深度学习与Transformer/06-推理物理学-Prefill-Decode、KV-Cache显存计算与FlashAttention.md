---
title: "推理物理学：Prefill/Decode、KV Cache 显存计算与 FlashAttention"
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
lang: zh-CN
translation_key: 深度学习与Transformer/06-推理物理学-Prefill-Decode、KV-Cache显存计算与FlashAttention.md
translation_route: en/deep-learning-and-transformers/06-inference-physics-prefill-decode-kv-cache-and-flashattention
translation_default_route: zh-CN/深度学习与Transformer/06-推理物理学-Prefill-Decode、KV-Cache显存计算与FlashAttention
---

# 推理物理学：Prefill/Decode、KV Cache 显存计算与 FlashAttention

> [!abstract] 核心心智模型
> - **一次 LLM 生成其实是两个物理属性截然相反的阶段**：**Prefill（预填充，吃进全部 Prompt）**是大矩阵×大矩阵的 **算力受限（Compute-Bound）**，决定首字延迟 **TTFT**；**Decode（逐 Token 解码）**是每步读取全部权重与 KV Cache 仅算 1 个新 Token 的 **显存带宽受限（Memory-Bandwidth-Bound）**，决定吐字速度 **TPOT**。
> - **背下这条黄金公式，30 秒算清任意模型的 KV Cache 显存**：
>   $$\text{KV Bytes} = 2 \times L \times H_{kv} \times d_h \times B \times S \times \text{bytes\_per\_elem}$$
>   它直接解释了为什么 Agent 上下文越长、并发越多，GPU 越容易不是算不过来而是**显存爆掉**，以及为什么 **Prefix Caching（前缀缓存）**能把多轮 Agent 的 TTFT 与输入成本砍掉 70%–90%。
> - **FlashAttention 不是近似压缩，而是 100% 数学精确的 IO 感知分块算法**：它利用 Online Softmax 把 $Q, K, V$ 切块装进超快片上 SRAM 融合计算，彻底消灭往返慢速 HBM 读写 $O(S^2)$ 注意力矩阵的瓶颈，把显存降到 **$O(S)$** 同时提速 2–4 倍！

## 问题与直觉：为什么一张 989 TFLOPS 的 H100 单用户吐字只有 ~150 tok/s？

算一笔令所有初学推理的工程师震惊的“硬件物理账”：
- 一款 8B 参数的 Dense 模型（`bf16`，权重占 **16 GB**），跑在一张 NVIDIA H100 SXM GPU 上（`bf16` 峰值算力 **989 TFLOPS**，HBM3 显存带宽 **3.35 TB/s**）。
- 每生成 **1 个输出 Token**（Batch = 1），前向浮点计算量约 $2 N \approx 16 \times 10^9$ FLOPs。
  - 如果只看算力天花板：$989 \times 10^{12} / (16 \times 10^9) \approx \mathbf{61,800\text{ tok/s}}$！
  - 可现实里单并发只能跑到 ~150–200 tok/s，**差了整整 300 倍！算力去哪儿了？**
- 答案在**显存带宽天花板**！哪怕只生成 1 个 Token，GPU 也必须把完整的 **16 GB 权重**（外加当前会话的 KV Cache）从慢速 HBM 显存搬进片上计算单元过一遍！
  - $3.35 \text{ TB/s} \div 16 \text{ GB} \approx \mathbf{209\text{ tok/s}}$！
  - 99.5% 的时间里，价值三万美元的 GPU 张量核心全在**干等显存搬运字节**——这就是 **Roofline 算术强度模型（Arithmetic Intensity）** 揭示的推理第一定律！

## 架构与机制：Prefill/Decode 双阶段、KV Cache 与 FlashAttention

### 1. Prefill vs Decode：为何需要 Continuous Batching 与 Prefill/Decode 分离

```mermaid
flowchart LR
    Prompt["输入上下文（如 16K Token System + 工具 + 历史）"] --> Prefill["阶段 1：Prefill（大矩阵 GEMM，高算术强度 -> Compute-Bound）"]
    Prefill -->|"一次性算完所有层 K, V 写入 HBM"| KVCache["KV Cache 驻留显存（按前缀哈希可跨轮次复用 Prefix Cache！）"]
    Prefill -->|"吐出第 1 个 Token（耗时 = TTFT）"| Decode["阶段 2：Decode 循环（每步 1 个 Token GEMV -> Memory-Bandwidth-Bound）"]
    KVCache <-->|"每步读全部历史 K, V 并追加 1 条新 K, V"| Decode
    Decode -->|"逐字流式返回（单步耗时 = TPOT）"| User["用户端 / Agent Harness"]
```

- **算术强度（Arithmetic Intensity）$= \text{FLOPs} / \text{Bytes 搬运量}$**：H100 的拐点约为 $989\text{ TFLOPS} / 3.35\text{ TB/s} \approx \mathbf{295\text{ FLOPs/Byte}}$。
  - **Prefill** 一次处理几千个 Token，加载一次权重被几千个 Token 共享，算术强度轻松突破 300+ → **吃满 GPU 算力**！
  - **Decode（Batch=1）** 每加载 2 字节（1 个 `bf16` 权重）只做 2 次乘加（1 个新 Token），算术强度仅为 **1 FLOP/Byte** → **严重受限于 HBM 带宽**！
  - **推论 1（为何批处理能白嫖吞吐）**：把并发 Batch 从 1 提到 64，权重依然只从 HBM 读 1 遍，算术强度提高 64 倍，吞吐几乎线性暴涨几十倍而单用户延迟几乎不增——直到 KV Cache 把显存塞满或带宽被 KV 读满！
  - **推论 2（为何量化权重大幅提速单用户 Decode）**：把权重从 `bf16`（16 GB）量化成 `INT4`/`FP4`（4 GB），搬运字节数砍掉 4 倍，单并发吐字速度立刻提速近 3–4 倍！
  - **推论 3（为何 Agent 上下文工程要死守“前缀不可变”）**：Agent 的第 1 轮到第 15 轮往往共享长达 8,000 Token 的 System Prompt、Tool Schema 和早期对话。如果前缀字节完全一致，推理引擎（vLLM/SGLang RadixAttention）或云厂商（OpenAI / Anthropic / Gemini Prompt Caching）直接跳过这 8,000 Token 的 Prefill 计算，**复用已算好的 KV Cache**——首字延迟与输入账单双双骤降！反之，如果你在 System Prompt 第一行塞了一个每秒变化的 `Current time: 14:23:05`，整条前缀从第 1 个 Token 起缓存彻底失效！

### 2. FlashAttention 的核心魔法：片上 SRAM 分块 + Online Softmax

回顾第 3 课算过的恐怖数字：序列长 $S = 32,768$ 时，显式写出 $(B, H, S, S)$ 的注意力矩阵需要几十上百 GB 显存，且来回读写 HBM 极其缓慢。
**FlashAttention（Dao et al., 2022–2024）** 洞察到 GPU 有两级存储：大容量但慢速的 **HBM（~80 GB，~3 TB/s）**，以及极小但超快的 **片上 SRAM（~20 MB，~20–30 TB/s）**。

FlashAttention 绝不把完整的 $S \times S$ 矩阵写回 HBM，而是：
1. 把 $Q, K, V$ 切成能刚好塞进 SRAM 的小块（Tile，例如 $128 \times 128$）。
2. 在 SRAM 内一块一块流式计算局部注意力分数，并借助 **Online Softmax** 维护运行中的局部最大值 $m_i$ 与指数分母和 $\ell_i$——每来新的一块 $K_j, V_j$，按新旧最大值差值精确重缩放并累加局部输出 $O_i$！
3. 整条扫描结束后，只把最终输出 $O$（形状仅 $S \times d_h$）一次性写回 HBM！
- **结果**：输出与标准注意力**数学上完全等价**，显存复杂度从 **$O(S^2)$ 暴降至 $O(S)$**，HBM 读写量减少一个数量级，长上下文训练与 Prefill 速度直接快 2–4 倍！

## 工程实践：生产级显存与 TTFT/TPOT 物理学计算器

把下面这段零依赖 Python 脚本放进你的工具箱——以后无论面对开源 8B、32B、70B 还是超大 MoE 模型，3 秒就能算准需要几张卡、最多撑多少并发会话、理论吐字上限是多少：

```python
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ModelConfig:
    name: str
    total_params_b: float       # 总参数量（十亿，决定权重显存）
    active_params_b: float      # 激活参数量（十亿，Dense 同总参数，MoE 显著更小）
    num_layers: int             # 层数 L
    num_kv_heads: int           # KV 头数 H_kv（GQA 压缩后的头数！）
    head_dim: int               # 单头维度 d_h


@dataclass(frozen=True)
class GpuSpec:
    name: str
    vram_gb: float
    hbm_bandwidth_tb_s: float
    bf16_tflops: float


def kv_cache_bytes_per_token(model: ModelConfig, *, kv_dtype_bytes: int = 2) -> int:
    """单条会话每增加 1 个上下文 Token 所消耗的 KV Cache 字节数：2 * L * H_kv * d_h * bytes。"""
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

    # Decode 单步需从 HBM 读取：本步激活权重 + 全部并发会话的 KV Cache
    bytes_read_per_step_gb = active_weight_gb + total_kv_gb
    # 理论最高带宽上限速度（实际常达到峰值的 60%-80%）
    max_steps_per_sec = (gpu.hbm_bandwidth_tb_s * 1000.0) / bytes_read_per_step_gb
    est_tpot_ms = 1000.0 / (max_steps_per_sec * 0.7)
    est_total_tok_s = batch_size * max_steps_per_sec * 0.7

    # Prefill 近似算力受限 TTFT（单条 seq_len，FLOPs ≈ 2 * active_params * seq_len）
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

看上面 `8B-Dense (GQA 32Q:8KV)` 的计算结果：`per_tok_kv = 2 * 32 * 8 * 128 * 2 = 131,072 字节 = 128 KB/Token`！
于是：
- 1 条 8,192 长度的会话占 KV Cache 恰好 **1.0 GB**；
- 32 条并发 8K 会话占 **32 GB**，加上 16 GB 权重总共 **48 GB**，在一张 80 GB H100 上轻松跑出每秒数千 Token 的总吞吐！
- 而如果还是 2017 年的 MHA（32 个 KV 头），同样 32 条 8K 会话光 KV Cache 就要吃掉 **128 GB**，直接爆显存！

## 工程权衡与常见陷阱

| 优化技术 | 优化哪个物理瓶颈 | 收益 | 工程权衡 / 适用条件 |
| --- | --- | --- | --- |
| **Prefix Caching（前缀缓存 / RadixAttention）** | Prefill 算力 + TTFT + API 账单 | 多轮 Agent 首字延迟与输入成本狂降 70%–90% | **铁律：把不变的 System Prompt、Tool Schema 和静态文档放在最前面；动态时间戳/随机 ID 放末尾！** |
| **权重量化（FP8 / AWQ INT4）** | Decode 显存带宽 + 权重显存占用 | 单卡能塞更大模型，小 Batch 解码提速 1.8–3x | 4-bit 量化在复杂代码/精密 JSON 任务上需用业务评测集验证是否掉点 |
| **KV Cache 量化（FP8 KV）** | 长上下文与高并发显存瓶颈 | KV 容量直接翻倍，并发数翻倍 | 极长上下文大海捞针任务需实测保真度 |
| **投机解码（Speculative Decoding）** | Decode 内存带宽受限（算力闲置） | 用小草稿模型连猜 $K$ 词，大模型一次并行验证，无损提速 1.5–2.5x | 小 Batch 效果极佳；超大 Batch 算力已饱和时收益递减 |
| **PagedAttention（vLLM）** | 连续 KV 预分配造成的 60%–80% 显存碎片 | 按操作系统虚拟内存页思想按块动态分配 KV，并发提升 2–4x | 已成为现代推理引擎标配（详见 [[推理引擎与私有部署/00-目录\|推理引擎与私有部署]]） |

## 自测题

1. **某 32B 模型有 $L = 64$ 层、$H_{kv} = 8$ 个 KV 头、单头维度 $d_h = 128$，使用 `bf16`（2 字节）存放 KV Cache。请手算：(a) 每增加 1 个 Token 占用多少 KB KV 显存？(b) 如果线上同时服务 20 个上下文均为 16,384 Token 的 Agent 会话，光 KV Cache 一共需要多少 GB 显存？**

<details>
<summary>查看参考答案与解析</summary>

(a) 单 Token KV 显存：
$$2 \times 64 \times 8 \times 128 \times 2\text{ B} = 262,144\text{ B} = \mathbf{256\text{ KB/Token}}$$
(b) 单会话 16,384 Token 占 $16,384 \times 256\text{ KB} = 4,194,304\text{ KB} = \mathbf{4.0\text{ GB}}$。
20 个并发会话光 KV Cache 总计需要 $20 \times 4.0\text{ GB} = \mathbf{80.0\text{ GB}}$！加上 `bf16` 权重 64 GB（总计 144 GB），单张 80 GB GPU 完全装不下，必须双卡张量并行或启用 FP8 权重 + FP8 KV 量化。

</details>

2. **你团队的多轮 Coding Agent 有 12,000 Token 的 System Prompt + Tool 定义，但上线后发现云端 API 的 Prompt Cache 命中率是 `0%`，账单比预期贵了 4 倍。排查 Prompt 模板时你发现第一行写着 `You are a coding assistant. Current UTC time: 2026-12-04T08:15:33Z`。为什么这短短 30 个字符毁掉了全部缓存？怎么修？**

<details>
<summary>查看参考答案与解析</summary>

Prefix Caching 是按**从第 0 个 Token 开始的最长公共前缀精确哈希匹配**的（因为因果注意力里，第 $i$ 个 Token 的 Key/Value 严格依赖前面所有 $0..i-1$ 的 Token！）。把每秒变化的时间戳放在第 1 行，导致后面全部 12,000 个原本完全不变的指令与工具定义计算出的 K/V 全部发生变化，缓存命中率归零！修复极简：**把所有静态内容（System 规则、Tool Schema、固定仓库架构图）排在最顶部，把易变信息（当前时间、本轮用户问题）放到最后一条用户消息里**，命中率瞬间飙回 90%+！

</details>

3. **为什么说 FlashAttention 在“不牺牲一点点数学精度（非近似）”的前提下，既大幅压低显存又跑得更快？它的核心洞察是什么？**

<details>
<summary>查看参考答案与解析</summary>

标准注意力慢且吃显存，**瓶颈不是矩阵乘法 FLOPs，而是反复把巨大的 $(S \times S)$ 中间矩阵在片上高速 SRAM 与慢速 HBM 之间来回读写**（算完 $QK^\top$ 写 HBM → 读回 HBM 做 Softmax 再写回 HBM → 再读回 HBM 乘 $V$）。FlashAttention 把 $Q, K, V$ 切块载入 SRAM，在 SRAM 内部一次性融合完成点积、因果掩码、Online Softmax 动态重缩放和乘 $V$ 累加，全程从不把 $S \times S$ 矩阵落盘到 HBM！因此显存复杂度从 $O(S^2)$ 降至 $O(S)$，且大幅削减了最慢的 HBM 内存访问次数，实现数学精确且提速 2–4 倍。

</details>

## 参考资料

- [FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness (Dao et al., NeurIPS 2022)](https://arxiv.org/abs/2205.14135) — 奠定 IO 感知分块注意力与 Online Softmax 基础的里程碑论文。
- [Efficient Memory Management for Large Language Model Serving with PagedAttention (vLLM, Kwon et al., SOSP 2023)](https://arxiv.org/abs/2309.06180) — 解决 KV Cache 显存碎片化的系统级经典论文。
- [SGLang: Efficient Execution of Structured Language Model Programs (RadixAttention, Zheng et al., NeurIPS 2024)](https://arxiv.org/abs/2312.07104) — 多轮 Agent 树状前缀缓存（RadixAttention）原理。
- [Transformer Inference Arithmetic (Kipply / EleutherAI Blog)](https://kipp.ly/transformer-inference-arithmetic/) — 推理物理学、Roofline 与 KV Cache 手算极佳参考。
- 下游深化：[[上下文工程/00-目录|上下文工程]]、[[推理引擎与私有部署/00-目录|推理引擎、结构化解码与私有部署]]。
