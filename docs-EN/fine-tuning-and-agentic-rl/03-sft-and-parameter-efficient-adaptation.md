---
title: "Supervised Fine-Tuning and PEFT: LoRA, QLoRA, Hyperparameter Intuition, and Guarding Against Catastrophic Forgetting"
tags:
  - ai-agent-engineer
  - sft
  - lora
  - qlora
  - peft
  - catastrophic-forgetting
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 模型微调与Agentic RL/03-监督微调与参数高效适配.md
translation_source_hash: 296ad76d99ff4f8166066efd4b1ea2ae3e794109e2fa1013e580b1f7a668e15a
translation_route: zh-CN/模型微调与Agentic-RL/03-监督微调与参数高效适配
translation_default_route: zh-CN/模型微调与Agentic-RL/03-监督微调与参数高效适配
---

# Supervised Fine-Tuning and PEFT: LoRA, QLoRA, Hyperparameter Intuition, and Guarding Against Catastrophic Forgetting

> [!abstract] Core Mental Model
> - **LoRA freezes the massive base model and learns only low-rank weight deltas**: Pairing frozen weights $W_0 \in \mathbb{R}^{d \times k}$ with trainable matrices $B A$ turns the forward pass into $h = W_0 x + \frac{\alpha}{r} B A x$. Cutting gradients and optimizer states by 95%+ slashes VRAM by 70%+, merges cleanly for zero inference overhead, or enables dynamic Multi-LoRA serving in vLLM.
> - **Adapting all linear projections (Attention + MLP) matters far more than cranking up rank $r$**: Setting `target_modules="all-linear"` (`q/k/v/o_proj` plus `gate/up/down_proj`) at moderate rank $r = 16\text{--}32$ routinely approaches full SFT quality, whereas adapting only `q_proj`/`v_proj` underfits complex tool protocols.
> - **QLoRA unlocks single-GPU 14B–32B tuning via 4-bit NF4 base weights + BF16 compute + paged optimizers**: Ideal on 24–48 GB GPUs; switch back to standard BF16 LoRA whenever GPU memory allows for faster throughput and cleaner numerics.
> - **Defeating catastrophic forgetting requires three controls together**: disciplined learning rates, short epochs (1–3), and a 10–20% general + safety replay mix.

## The Problem and Intuition: Why a 14B Model OOMs an 80 GB H100 During Full SFT

Software engineers doing back-of-the-envelope VRAM math often ask: "14B parameters in BF16 is only 28 GB—why did full fine-tuning crash immediately on an 80 GB H100?"

Because **mixed-precision AdamW static memory is roughly 8x the BF16 weight footprint**:
- **BF16 weights**: $2\ \text{bytes} \times P \approx 28\ \text{GB}$
- **BF16 gradients**: $2\ \text{bytes} \times P \approx 28\ \text{GB}$
- **FP32 master weights + AdamW first/second moments ($m, v$)**: $(4 + 4 + 4)\ \text{bytes} \times P = 12\ \text{bytes} \times P \approx 168\ \text{GB}$
- **Total static VRAM**: ~$16\ \text{bytes} \times P \approx 224\ \text{GB}$—*before* allocating a single byte for long multi-turn trajectory activations!

By restricting trainable parameters to 1–3% via **LoRA**, that 196 GB of gradients and optimizer states collapses to under **4 GB**.

## Architecture and Mechanics: LoRA, QLoRA, and the Memory Budget

```mermaid
flowchart LR
    X["Input Activations x (dim=k)"] --> W0["Frozen Pretrained Weights W0 (BF16 LoRA or 4-bit NF4 QLoRA)"]
    X --> A["Low-Rank Down-Proj A (r x k, Gaussian Init, Trainable)"]
    A --> B["Low-Rank Up-Proj B (d x r, Zero Init, Trainable)"]
    B --> Scale["Scaling Factor alpha / r"]
    W0 --> Add(("+"))
    Scale --> Add
    Add --> H["Output h = W0 x + (alpha/r) B A x"]
```

### Three Under-the-Hood Mechanics Worth Knowing

1. **Why initialize $A$ randomly and $B$ to exact zeros?**
   At step zero, $B A = 0$, so $h = W_0 x$—preserving the pretrained model's exact distribution on step one instead of scrambling activations with random noise. Scaling by $\frac{\alpha}{r}$ decouples rank experiments from learning-rate retuning (common baseline: $\alpha = 2r$, or rsLoRA scaling $\frac{\alpha}{\sqrt{r}}$ when pushing $r \ge 64$).
2. **The three pillars of QLoRA (Dettmers et al., 2023)**
   - **NF4 (4-bit NormalFloat)**: Information-theoretically optimal 4-bit bins for zero-mean normally distributed neural weights, dynamically dequantized to BF16 during matmul.
   - **Double Quantization**: Quantizes the per-block quantization constants themselves, shaving another ~0.37 bits per parameter.
   - **Paged Optimizers**: Leverages CUDA unified memory to spill optimizer state spikes cleanly to host RAM on unusually long trajectories instead of crashing mid-run.
3. **Long-context activation memory and sequence packing**
   Multi-turn agent trajectories regularly span 4k–16k tokens. Production SFT pairs **FlashAttention-2 / SDPA** ($O(L)$ attention memory), **gradient checkpointing** (60–70% activation savings for ~25% extra compute), and **sample packing with block-diagonal attention masks** (eliminating pad waste while strictly preventing cross-example attention leakage).

## Concrete Code: VRAM Sizing Calculator + Production PEFT/TRL Config

Before spinning up GPU nodes, verify your memory envelope with this Python 3.12+ estimator, then check the production LoRA/TRL blueprint below:

```python
from __future__ import annotations


def estimate_sft_vram_gb(
    params_b: float,
    mode: str = "lora_bf16",
    trainable_ratio: float = 0.02,
    activation_overhead_gb: float = 10.0,
) -> dict[str, float]:
    """Estimate static and total VRAM footprint (GB) for Full SFT, BF16 LoRA, and 4-bit QLoRA."""
    p = params_b * 1e9
    gb = 1024 ** 3

    if mode == "full_bf16":
        base_bytes = 2.0 * p
        trainable_p = p
    elif mode == "lora_bf16":
        base_bytes = 2.0 * p
        trainable_p = p * trainable_ratio
    elif mode == "qlora_nf4":
        # 4-bit NF4 + double quantization constants ~ 0.55 bytes/param
        base_bytes = 0.55 * p
        trainable_p = p * trainable_ratio
    else:
        raise ValueError(f"Unsupported mode: {mode}")

    # Trainable params: BF16 weights(2B) + BF16 grads(2B) + FP32 master & AdamW m/v(12B) = 16B
    opt_and_grad_bytes = (14.0 if mode == "full_bf16" else 16.0) * trainable_p

    base_gb = base_bytes / gb
    opt_gb = opt_and_grad_bytes / gb
    total_gb = base_gb + opt_gb + activation_overhead_gb
    return {
        "base_weights_gb": round(base_gb, 2),
        "trainable_grad_opt_gb": round(opt_gb, 2),
        "activations_est_gb": round(activation_overhead_gb, 2),
        "total_estimated_gb": round(total_gb, 2),
    }


if __name__ == "__main__":
    for size in (8.0, 14.0, 32.0):
        print(f"=== {size:.0f}B Model (8k context + gradient checkpointing estimate) ===")
        for m in ("full_bf16", "lora_bf16", "qlora_nf4"):
            print(f"  {m:10s} -> {estimate_sft_vram_gb(size, m)}")
```

### Production LoRA / TRL `SFTTrainer` Blueprint

```python
from peft import LoraConfig
from trl import SFTConfig

lora_config = LoraConfig(
    r=32,
    lora_alpha=64,                # Standard 2 * r; enable use_rslora=True if r >= 64
    lora_dropout=0.05,
    bias="none",
    task_type="CAUSAL_LM",
    # Production rule: adapt Attention + MLP projections, not just q_proj/v_proj
    target_modules="all-linear",
)

sft_args = SFTConfig(
    output_dir="./checkpoints/agent-14b-lora-v1",
    bf16=True,
    # Full SFT uses ~5e-6 to 2e-5; LoRA typically requires ~10x higher LR (1e-4 to 2e-4)
    learning_rate=1.5e-4,
    lr_scheduler_type="cosine",
    warmup_ratio=0.05,
    num_train_epochs=2,           # Keep to 1-3 epochs to curb overfitting and forgetting
    per_device_train_batch_size=2,
    gradient_accumulation_steps=16,  # Global effective batch size = 32 (single GPU)
    max_length=8192,
    gradient_checkpointing=True,
    packing=True,
    assistant_only_loss=True,     # Mask system/user/tool turns with -100
    eval_strategy="steps",
    eval_steps=100,
    save_strategy="steps",
    save_steps=100,
    logging_steps=10,
    report_to="none",             # Wire to internal MLflow / W&B / OTel in production
)
```

### Cross-Platform Environment Setup

```bash
# macOS / Linux (Bash - GPU training typically runs on Linux CUDA nodes)
uv venv && source .venv/bin/activate
uv pip install torch transformers peft trl datasets accelerate bitsandbytes
```

```powershell
# Windows (PowerShell - run VRAM sizing & data validation locally; use WSL2/Linux for CUDA training)
uv venv; .\.venv\Scripts\Activate.ps1
uv pip install transformers datasets pydantic
```

## Hyperparameter Intuition and Anti-Forgetting Controls

### Practical Hyperparameter Cheat Sheet

| Hyperparameter | Safe Starting Point | Pushing Higher | Pushing Lower |
| --- | --- | --- | --- |
| **LoRA Rank `r`** | `16–32` (tool/format); `64` (broad distillation) | More capacity; modestly higher memory & overfitting risk | Risks underfitting intricate multi-tool protocols |
| **Learning Rate** | LoRA `1e-4–2e-4`; Full SFT `5e-6–2e-5` | Faster drop, high risk of representation collapse & forgetting | Preserves base model well; may underfit in short runs |
| **Epochs** | `1–3` (often peaks around `1.5–2` on 5k+ traces) | Memorizes training text; spikes catastrophic forgetting | May underfit tiny (<1k) curated datasets |
| **Effective Batch Size** | `32–128` sequences (~128k–512k tokens/step) | Smooth low-variance gradients; fewer updates per epoch | Noisier steps; sometimes aids tiny-dataset generalization |
| **Replay Mix** | **10%–20%** general instruction + safety refusal traces | Strong anchor preserving general chat & safety guardrails | Below 5%, models turn into narrow JSON-only parrots |

### Four Concrete Defenses Against Catastrophic Forgetting

1. **General + Safety Replay Mixing**: Never train on 100% narrow JSON tool traces. Mix 10–20% diverse instruction-following, multi-turn reasoning, and safety-refusal samples into every epoch to anchor pretrained capabilities.
2. **Select checkpoints by end-to-end evals, not lowest token loss**: Validation token loss can tick up slightly even while task execution pass rate keeps improving—or vice versa. Checkpoint every 100–200 steps and select via your full task + anti-forgetting eval harness (Lesson 06), never blindly shipping the final step.
3. **Leverage LoRA's implicit regularization ("LoRA Learns Less and Forgets Less")**: On 1k–50k domain traces, LoRA routinely preserves general capabilities and safety alignment far better than full SFT. Reserve full SFT for massive multi-domain corpora (100k+ traces) where you genuinely need full capacity.
4. **Merge vs. Multi-LoRA serving tradeoffs**:
   - Single dedicated agent cluster → run `model.merge_and_unload()` in BF16, then optionally apply FP8/AWQ quantization for zero LoRA matmul overhead.
   - Multi-tenant cluster serving 20 distinct customer adapters → keep compact ~150 MB adapters unmerged and serve them dynamically via **Multi-LoRA** on vLLM/SGLang, avoiding 20x GPU duplication.

## Self-Check Exercises

### Question 1
You have a single 48 GB L40S GPU and want to fine-tune a 14B open model on multi-turn tool traces averaging 6,000 tokens. Explain why full BF16 SFT is impossible here, and compare BF16 LoRA versus 4-bit QLoRA on this exact hardware.

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Why full BF16 SFT fails**: Weights + gradients + FP32 AdamW master/moments require ~$16 \times 14 \approx 224\ \text{GB}$ of static VRAM alone—nearly 5x the 48 GB card capacity.
2. **BF16 LoRA vs. QLoRA**:
   - **BF16 LoRA**: ~28 GB frozen base + ~4.5 GB trainable grads/optimizer = ~32.5 GB static, leaving ~15.5 GB for 6k-token activations. Tight but workable with FlashAttention-2, gradient checkpointing, and `batch_size=1`, delivering faster step speed and cleaner numerics.
   - **4-bit QLoRA**: ~8 GB frozen NF4 base + ~4.5 GB trainable = ~12.5 GB static, leaving 35+ GB headroom for larger micro-batches or 16k trajectories. Choose QLoRA (`paged_adamw_8bit`) whenever BF16 LoRA hits OOM or sequence lengths climb further.

</details>

### Question 2
A team fine-tuned an 8B support agent with `target_modules=["q_proj", "v_proj"]`, `r=8`, and 6 epochs of 100% ticket-JSON data. Post-launch, the model still misses complex multi-arg tools AND responds to casual greetings or unsafe red-team prompts with broken ticket JSON instead of answering normally or refusing. Diagnose both root causes and prescribe fixes.

<details>
<summary>Show Reference Answer & Explanation</summary>

**Root causes:**
1. **Capacity mismatch**: Restricting LoRA to `q_proj/v_proj` at `r=8` starved the MLP layers (`gate/up/down_proj`) needed to internalize complex tool-selection mappings.
2. **Catastrophic forgetting & alignment erosion**: Running 6 epochs on 100% narrow JSON with zero replay overwrote general conversational and safety-refusal behavior.

**Prescription:**
- Expand to `target_modules="all-linear"` with `r=16–32`, `alpha=32–64`.
- Cut training to `1.5–2` epochs and blend in 15% general instruction + safety-refusal replay data.
- Select checkpoints using a combined task + general + safety eval suite rather than taking the last epoch.

</details>

### Question 3
When deploying a merged LoRA model with FP8 or INT4 AWQ quantization, why must you merge the adapter into BF16 weights *first* and calibrate quantization once, rather than merging or re-quantizing directly on top of 4-bit QLoRA weights?

<details>
<summary>Show Reference Answer & Explanation</summary>

Post-training quantization (FP8/AWQ) calibrates per-channel/group scales against actual weight and activation distributions. Stacking a LoRA delta onto already quantized 4-bit weights and re-quantizing introduces **double quantization error**, noticeably hurting precision-sensitive tool calling and reasoning. Always merge cleanly in BF16 ($W_{\text{merged}} = W_0 + \frac{\alpha}{r}BA$) and run a single domain-calibrated quantization pass afterward (see [[inference-and-local-deployment/06-quantization-and-acceleration-tradeoffs|Quantization and Acceleration Tradeoffs]]).

</details>

## References

- [Hu et al. (2021): LoRA — Low-Rank Adaptation of Large Language Models](https://arxiv.org/abs/2106.09685) — Original low-rank adaptation paper.
- [Dettmers et al. (2023): QLoRA — Efficient Finetuning of Quantized LLMs](https://arxiv.org/abs/2305.14314) — NF4, double quantization, paged optimizers, and empirical proof favoring all-linear adaptation.
- [Biderman et al. (2024): LoRA Learns Less and Forgets Less](https://arxiv.org/abs/2405.09673) — Systematic study of LoRA's regularization effect against catastrophic forgetting.
- [Hugging Face PEFT Documentation](https://huggingface.co/docs/peft/index) — Official configuration reference for LoRA, rsLoRA, and DoRA.
