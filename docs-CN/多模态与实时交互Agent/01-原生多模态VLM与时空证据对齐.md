---
title: "原生多模态 VLM 与时空证据对齐：图文音视频 Token 化、分辨率预算与跨模态幻觉"
tags:
  - AI-Agent-Engineer
  - multimodal
  - vlm
  - grounding
  - tokenization
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 多模态与实时交互Agent/01-原生多模态VLM与时空证据对齐.md
translation_route: en/multimodal-and-realtime-agents/01-native-multimodal-vlms-and-spatiotemporal-grounding
translation_default_route: zh-CN/多模态与实时交互Agent/01-原生多模态VLM与时空证据对齐
---

# 原生多模态 VLM 与时空证据对齐：图文音视频 Token 化、分辨率预算与跨模态幻觉

> [!abstract] 核心心智模型
> - **原生多模态模型不是“把图像变文字再给 LLM”，而是把图像块、声学帧、视频时空立方体全部映射到同一个自回归 Token 空间**：这意味着视觉和音频直接在 KV-Cache 里与文本竞争注意力和显存带宽。
> - **视觉信息密度是非均匀的，盲目拉高分辨率是典型的工程浪费**：把 4K 仪表盘直接塞给 VLM 既会吃掉数千 Token 推高首字延迟（TTFT），又容易因下采样或切块边缘撕裂而漏掉 9pt 的报错代码；工业级方案永远采用**粗定位 + 局部高清裁剪（Coarse-to-Fine Zoom）**。
> - **跨模态幻觉的根源在于语言先验压倒弱视觉/弱听觉证据**：当像素模糊、帧率过低或关键帧恰好落在采样间隙时，解码器不会承认“看不清”，而是用高频文本先验顺滑地编造数字、按钮标签和时间戳。
> - **没有坐标与时间区间的多模态回答无法审计**：生产级 Agent 必须要求输出绑定结构化的时空证据指针（`asset_id`、`bbox`、`page`、`[start_ms, end_ms]`），并由确定性代码校验边界合法性。

## 一、问题与直觉：为什么“直接把图和视频塞进模型”在生产环境必炸？

很多工程师第一次接入多模态 API 时会非常兴奋：把用户的 4K 报错录屏抽成每秒 2 帧的 PNG，或者把 15 页财报 PDF 渲染成高分辨率大图，一次性扔进支持超长上下文的 VLM，然后问一句：“第 3 步为什么提交失败？”。在本地 Demo 里，模型似乎给出了头头是道的解释；但一上线，三个事故会接连爆发：

1. **成本与延迟呈平方级爆炸**：一段 3 分钟、2 FPS 的 1080p 录屏包含 360 张图。即使按每张图消耗约 1,000 个视觉 Token 估算，单次请求就高达 36 万 Token，预填充（Prefill）耗时飙升到十几秒，单次调用费用直逼数美元。
2. **关键细节在切块边缘“人间蒸发”**：用户界面里最关键的信息往往是一个 `14px` 的红色状态码（如 `ERR_4092`）或表格里相差一位的小数点。如果图像在进入视觉编码器前被统一缩放，或者恰好被切块（Tile）边界劈成两半，模型读错一位数字几乎是必然的。
3. **一本正经的跨模态幻觉（Cross-Modal Hallucination）**：当录屏里的弹窗只停留了 0.3 秒、恰好落在 1 FPS 采样的盲区，或者音频背景噪音掩盖了某句口述金额时，模型依然会结合上下文“猜”出一个看似合理的数值——而且语气无比笃定。

要根治这三类问题，不能靠在 Prompt 里反复写“请仔细看清不要编造”，而必须先理解多模态信号在 Transformer 内部究竟如何被 Token 化，以及如何建立一套工程可控的**分辨率预算与时空证据对齐机制**。

## 二、架构与机制：图文音视频如何进入同一个 Token 空间？

从架构演进上看，早期的多模态系统往往采用“独立小模型 + 文本胶水”的模式（例如 OCR 提取文字 + Whisper 转写音频 + CLIP 打标签，最后拼成纯文本喂给 LLM）。这种方案丢掉了空间版面、语气情绪、画音同步关系和未登录视觉细节。

到了 2025–2026 年，主流生产模型普遍走向了**原生多模态架构（Native Multimodal / Omni-Modal）**：视觉、音频与文本共享统一的 Transformer 骨干网络，仅在输入侧通过轻量级投影器（Projector / Tokenizer）将不同模态的连续信号离散化或编码为统一的嵌入向量序列。

```mermaid
flowchart TB
    subgraph Modalities["异构原始媒体输入"]
        Img["图像 (W x H x 3)"]
        Aud["音频流 (16kHz/24kHz PCM)"]
        Vid["视频流 (FPS x W x H + 音轨)"]
    end

    subgraph Tokenizers["模态编码与时空 Token 化"]
        Patch["动态分辨率 ViT / NaViT (Patch + 2x2 空间合并)"]
        AudioEnc["音频编码器 / RVQ (约 12.5~50 Token/秒)"]
        Tube["时空采样器 (关键帧抽帧 + 3D Patch / 时间锚点)"]
    end

    subgraph Backbone["统一自回归 Transformer 骨干"]
        Seq["统一多模态 Token 序列 + 多维位置编码 (M-RoPE)"]
        KV["共享 KV-Cache 与跨模态注意力"]
    end

    subgraph Grounding["可审计输出与时空证据层"]
        Ans["业务结论与推理过程"]
        Evid["结构化证据指针 (asset_id / bbox / start_ms..end_ms)"]
        Verify["确定性边界校验器 (越界检查 / 局部高清二次放大)"]
    end

    Img --> Patch --> Seq
    Aud --> AudioEnc --> Seq
    Vid --> Tube --> Seq
    Seq --> KV --> Ans
    KV --> Evid --> Verify
    Verify -->|"置信度低或小字模糊: 触发局部裁剪重试"| Img
```

### 1. 图像 Token 化：固定瓦片 vs. 动态原生分辨率

不同模型家族计算图像 Token 的物理方式略有差异，但都绕不开 **Patch（图块）大小** 与 **空间下采样率** 两个核心参数：

- **固定瓦片切分（Tile-based，如早期高分策略）**：将图像缩放并切分为若干个固定大小（例如 $512 \times 512$）的瓦片，再附带一张全局缩略图。每张瓦片产生固定数量的 Token（如 170 个）。优点是吞吐可预测；缺点是长宽比极端的长截图会被迫切出大量空白边缘，且跨瓦片边界的文字容易被腰斩。
- **动态原生分辨率（Dynamic Native Resolution，如 NaViT / Qwen2-VL 风格）**：保持原始长宽比，将宽高对齐到步长（例如 $28\text{px}$ 或 $32\text{px}$），经 ViT 提取 Patch 后，通过相邻 $2 \times 2$ 合并投影为单个视觉 Token。假设每个合并后的视觉 Token 覆盖 $28 \times 28$ 像素，那么一张 $W \times H$ 图像的视觉 Token 数量近似为：

$$
N_{\text{img}} \approx \left\lceil \frac{W}{28} \right\rceil \times \left\lceil \frac{H}{28} \right\rceil
$$

以一张 $1920 \times 1080$ 的全高清桌面截图为例，直接按原生分辨率编码大约需要 $69 \times 39 \approx 2,691$ 个视觉 Token；如果先缩放到 $1280 \times 720$，Token 数立刻降到 $46 \times 26 \approx 1,196$（压缩 55%）；而若缩放到 $640 \times 360$，仅需约 300 Token——但代价是桌面小号字体彻底失去可读性。

### 2. 音频与视频的时空 Token 膨胀

- **音频 Token 率相对温和且线性**：无论是连续声学特征下采样还是残差矢量量化（RVQ），现代端到端音频编码通常将每 1 秒语音映射为约 **12.5 至 50 个 Token**（具体取决于编解码帧率与多码本堆叠方式）。这意味着 1 分钟对话大约仅占 750–3,000 Token，远低于同长度文本对话之外的视频开销。
- **视频是真正的 Token 吞噬兽**：视频的 Token 成本由空间分辨率、采样帧率（FPS）和时长三者相乘决定：

$$
N_{\text{video}} \approx T_{\text{sec}} \times \text{FPS} \times N_{\text{frame}}(W, H) + T_{\text{sec}} \times R_{\text{audio}}
$$

在没有场景变化检测（Scene Change Detection）的情况下，对一段画面基本静止的 10 分钟会议录屏按 1 FPS、720p 均匀抽帧，会产生 $600 \times 1,200 = 720,000$ 个视觉 Token！而在工程上，利用帧间像素差异（或感知哈希）去重后，真正发生 PPT 翻页或代码滚动的关键帧可能不到 35 帧，总预算直接缩减 **94%**。

### 3. 时空证据对齐（Spatiotemporal Grounding）

为了让多模态 Agent 的结论像 RAG 引用一样可核查，我们需要在“输入”和“输出”两端显式锚定坐标系：

- **空间坐标系**：统一采用归一化坐标 $[x_{\min}, y_{\min}, x_{\max}, y_{\max}]$（常见约定为 $[0, 1000]$ 整数网格或 $[0.0, 1.0]$ 浮点区间，注意不同 VLM 家族存在 `[ymin, xmin, ymax, xmax]` 与 `[xmin, ymin, xmax, ymax]` 顺序差异，必须在适配层显式转换！）。
- **时间坐标系**：向模型传入抽帧视频时，**不要只传裸图数组**，而应在每一帧之前插入显式的时间锚点标签（例如 `[FRAME_TS=00:01:14.500]`），同时对音轨转写段落保留 `[start_ms, end_ms]`，使视觉帧与语音内容在同一时间轴上对齐。

## 三、代码与工程实践：从“盲目高分塞图”到“预算感知 + 两阶段定位”

### Before：脆弱的原始多模态调用（无预算、无抽帧去重、无证据校验）

```python
# 反例：盲目按原始分辨率和固定 FPS 全量发送，极易爆上下文与幻觉
def naive_analyze_screen_recording(frames: list[dict], question: str) -> dict:
    # frames 中每帧可能是 3840x2160 原图，且连续 120 帧画面毫无变化
    payload = {
        "model": "multimodal-vlm",
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": question},
                    *[{"type": "image_url", "url": f["raw_4k_data_uri"]} for f in frames],
                ],
            }
        ],
    }
    # 1) 没有估算 Token 预算，直接撞上上下文上限或 15s+ TTFT
    # 2) 没有插入帧时间戳，模型无法准确定位错误出现在第几秒
    # 3) 返回自由文本，无法用程序校验模型是不是编造了不存在的按钮或数值
    return payload
```

### After：确定性视觉预算规划 + 粗细两阶段放大与证据校验（Python 3.12+）

下面的独立模块展示了生产环境中多模态预处理器和证据校验层的核心模式：先按预算约束计算最优缩放尺寸与自适应帧率，再强制所有模型输出绑定规范化的空间边界框与时间区间，并对低置信度细节自动生成二次高清裁剪任务。

```python
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Literal

Modality = Literal["image", "audio", "video", "document"]


@dataclass(frozen=True)
class MediaAsset:
    asset_id: str
    modality: Modality
    width: int = 0
    height: int = 0
    duration_ms: int = 0
    scene_change_timestamps_ms: tuple[int, ...] = ()


@dataclass(frozen=True)
class ResolutionPlan:
    asset_id: str
    target_width: int
    target_height: int
    sampled_timestamps_ms: tuple[int, ...]
    estimated_tokens: int
    strategy: str


@dataclass(frozen=True)
class SpatiotemporalEvidence:
    asset_id: str
    claim: str
    confidence: float
    # 统一内部约定：归一化 [xmin, ymin, xmax, ymax] in [0, 1000]
    bbox_norm_1000: tuple[int, int, int, int] | None = None
    start_ms: int | None = None
    end_ms: int | None = None


def estimate_image_tokens(width: int, height: int, patch_stride: int = 28) -> int:
    """按动态分辨率 ViT 步长估算单帧视觉 Token（工程近似值）。"""
    if width <= 0 or height <= 0:
        raise ValueError("width and height must be positive")
    return math.ceil(width / patch_stride) * math.ceil(height / patch_stride)


def fit_resolution_to_token_cap(
    width: int,
    height: int,
    max_tokens: int,
    patch_stride: int = 28,
) -> tuple[int, int, int]:
    """保持纵横比缩放图像，使其视觉 Token 不超过单帧预算上限。"""
    current = estimate_image_tokens(width, height, patch_stride)
    if current <= max_tokens:
        return width, height, current

    scale = math.sqrt(max_tokens / current)
    # 向下对齐到 patch_stride 倍数，避免边界向上取整后超预算
    new_w = max(patch_stride, (int(width * scale) // patch_stride) * patch_stride)
    new_h = max(patch_stride, (int(height * scale) // patch_stride) * patch_stride)
    est = estimate_image_tokens(new_w, new_h, patch_stride)
    while est > max_tokens and (new_w > patch_stride or new_h > patch_stride):
        new_w = max(patch_stride, new_w - patch_stride)
        new_h = max(patch_stride, new_h - patch_stride)
        est = estimate_image_tokens(new_w, new_h, patch_stride)
    return new_w, new_h, est


def plan_multimodal_budget(
    asset: MediaAsset,
    token_budget: int,
    audio_tokens_per_sec: float = 25.0,
) -> ResolutionPlan:
    """为图像/音频/视频分配确定性 Token 预算；视频优先抽关键帧。"""
    if asset.modality == "audio":
        est = math.ceil((asset.duration_ms / 1000.0) * audio_tokens_per_sec)
        if est > token_budget:
            raise ValueError(f"Audio asset {asset.asset_id} requires {est} > {token_budget} tokens")
        return ResolutionPlan(
            asset_id=asset.asset_id,
            target_width=0,
            target_height=0,
            sampled_timestamps_ms=(0, asset.duration_ms),
            estimated_tokens=est,
            strategy="full_audio_stream",
        )

    if asset.modality == "image":
        tw, th, est = fit_resolution_to_token_cap(asset.width, asset.height, token_budget)
        return ResolutionPlan(
            asset_id=asset.asset_id,
            target_width=tw,
            target_height=th,
            sampled_timestamps_ms=(0,),
            estimated_tokens=est,
            strategy="coarse_full_frame_fit",
        )

    if asset.modality == "video":
        audio_reserve = math.ceil((asset.duration_ms / 1000.0) * audio_tokens_per_sec)
        visual_budget = max(256, token_budget - audio_reserve)
        # 优先采用场景变化关键帧；若缺失则按最小间隔均匀抽样
        if asset.scene_change_timestamps_ms:
            timestamps = asset.scene_change_timestamps_ms
            strategy = "scene_keyframe_adaptive"
        else:
            max_frames = max(1, visual_budget // 256)
            step = max(1000, asset.duration_ms // max_frames)
            timestamps = tuple(range(0, max(1, asset.duration_ms), step))[:max_frames]
            strategy = "uniform_budget_capped_fps"

        per_frame_cap = max(64, visual_budget // len(timestamps))
        tw, th, per_frame_est = fit_resolution_to_token_cap(
            asset.width, asset.height, per_frame_cap
        )
        return ResolutionPlan(
            asset_id=asset.asset_id,
            target_width=tw,
            target_height=th,
            sampled_timestamps_ms=timestamps,
            estimated_tokens=per_frame_est * len(timestamps) + audio_reserve,
            strategy=strategy,
        )

    raise ValueError(f"Unsupported modality for budget planner: {asset.modality}")


@dataclass
class EvidenceValidationResult:
    valid: bool
    errors: list[str] = field(default_factory=list)
    requires_high_res_crop: bool = False
    crop_box_px: tuple[int, int, int, int] | None = None


def validate_and_plan_zoom(
    evidence: SpatiotemporalEvidence,
    asset: MediaAsset,
    min_confidence: float = 0.80,
) -> EvidenceValidationResult:
    """校验模型返回的时空坐标合法性，并对低置信度小目标规划二次高清放大。"""
    errors: list[str] = []

    if evidence.asset_id != asset.asset_id:
        errors.append(f"asset_id mismatch: {evidence.asset_id} != {asset.asset_id}")

    crop_box_px: tuple[int, int, int, int] | None = None
    needs_zoom = False

    if evidence.bbox_norm_1000 is not None:
        x1, y1, x2, y2 = evidence.bbox_norm_1000
        if not (0 <= x1 < x2 <= 1000 and 0 <= y1 < y2 <= 1000):
            errors.append(f"invalid normalized bbox: {evidence.bbox_norm_1000}")
        else:
            # 映射回原始高分像素坐标，并加 10% 上下文边距用于二次放大
            pad_x = int((x2 - x1) * 0.10)
            pad_y = int((y2 - y1) * 0.10)
            px1 = int(max(0, x1 - pad_x) / 1000 * asset.width)
            py1 = int(max(0, y1 - pad_y) / 1000 * asset.height)
            px2 = int(min(1000, x2 + pad_x) / 1000 * asset.width)
            py2 = int(min(1000, y2 + pad_y) / 1000 * asset.height)
            crop_box_px = (px1, py1, px2, py2)
            # 面积占比小于 4% 或置信度不足时，触发二阶段高清裁剪核验
            area_ratio = ((x2 - x1) * (y2 - y1)) / 1_000_000
            if evidence.confidence < min_confidence or area_ratio < 0.04:
                needs_zoom = True

    if evidence.start_ms is not None or evidence.end_ms is not None:
        if evidence.start_ms is None or evidence.end_ms is None:
            errors.append("start_ms and end_ms must both be set")
        elif not (0 <= evidence.start_ms <= evidence.end_ms <= asset.duration_ms):
            errors.append(
                f"time interval [{evidence.start_ms}, {evidence.end_ms}] "
                f"outside [0, {asset.duration_ms}]"
            )

    return EvidenceValidationResult(
        valid=not errors,
        errors=errors,
        requires_high_res_crop=needs_zoom and not errors,
        crop_box_px=crop_box_px if not errors else None,
    )


if __name__ == "__main__":
    recording = MediaAsset(
        asset_id="VID-BUG-4092",
        modality="video",
        width=2560,
        height=1440,
        duration_ms=90_000,
        scene_change_timestamps_ms=(0, 12_400, 31_200, 58_700, 79_100),
    )
    plan = plan_multimodal_budget(recording, token_budget=6_000)
    print("Budget plan:", plan)

    ev = SpatiotemporalEvidence(
        asset_id="VID-BUG-4092",
        claim="Modal toast displays ERR_4092 at top-right corner",
        confidence=0.72,
        bbox_norm_1000=(760, 40, 960, 130),
        start_ms=58_500,
        end_ms=59_800,
    )
    print("Evidence check:", validate_and_plan_zoom(ev, recording))
```

把上面的代码保存为 `grounding_budget.py` 后，可以本地直接验证输出：

```bash
# macOS / Linux (Bash)
python3 grounding_budget.py
```

```powershell
# Windows (PowerShell)
python .\grounding_budget.py
```

注意这个模式的关键工程价值：第一轮只用约 6,000 Token 扫描 5 个场景关键帧并定位出报错弹窗的大致区域（占比仅 1.8%、置信度 0.72）；确定性校验器立刻检测到“小目标 + 低置信度”，于是从原始 2560×1440 帧中按 `crop_box_px` 裁出带边距的原始高清局部图做第二轮精细读取。总 Token 消耗不到全量高分直传的 5%，准确率却反而大幅跃升。

## 四、工程权衡与常见陷阱

| 策略选择 | 适用场景 | 成本与延迟特征 | 典型失败模式 |
| --- | --- | --- | --- |
| **低分辨率单轮直出** | 场景分类、大致内容摘要、物体有无判断 | 极低 Token（200–500/图），TTFT 最低 | 读错密集表格数字、漏掉小图标状态与角标 |
| **全量原生高分直传** | 极少量高密度设计稿/工程图纸一次性分析 | 高 Token（2,000–5,000/图），TTFT 显著增加 | 多图/视频下迅速触发 Context 上限与显存带宽瓶颈 |
| **粗定位 + 局部高清裁剪（二阶段）** | UI 排错、票据/合同复核、长视频精准取证 | 总体 Token 最优，增加一次 RTT 往返 | 第一轮漏检小目标导致永远不会触发第二轮放大 |
| **原生 VLM + 专用 OCR/ASR 双轨校验** | 金融对账、医疗单据、法律合规等零容忍数字场景 | 管线复杂度略升，成本可控 | 两路结果冲突时缺少仲裁规则（应以原始裁剪复查或人工复核为准） |

### 生产中最高频的四个陷阱

1. **坐标系顺序静默错位**：有的模型默认 `[ymin, xmin, ymax, xmax]`（如 Gemini 视觉定位约定），有的模型或前端工具默认 `[xmin, ymin, xmax, ymax]`（如 COCO / Canvas）。如果在适配层不做单元测试锁死方向，你的二次放大裁剪会永远裁到屏幕的错误角落，模型却仍然根据模糊印象给出回答！
2. **忽视 EXIF 方向旋转**：手机拍摄的竖屏照片常常物理像素是横屏，只靠 EXIF Orientation 标记旋转 90 度。如果在送入 VLM 前没有统一做 EXIF 自动矫正（`ImageOps.exif_transpose`），前端画出来的 `bbox` 会和后端裁剪的像素完全错位。
3. **把视频静音抽帧当“看懂了视频”**：用户录屏汇报 Bug 时，关键信息可能一半在屏幕点击里、一半在“我刚才其实没点保存”的口述里。视觉抽帧必须与带时间戳的音轨（或 ASR 时间戳字幕）交错对齐。
4. **把跨模态幻觉归咎于“模型太笨”**：超过一半的 VLM 幻觉本质是**信息缺失导致的被迫补全**——要么目标文字缩放后高度不到 10 像素，要么关键瞬间掉进了采样帧间隔里。先检查“人类看经过同样降采样和抽帧后的输入能不能答对”，再谈换模型或调 Prompt。

## 五、自测与反思

### 问题 1：为什么给 VLM 发送一张 4K 截屏前先缩放成 720p，然后再按模型返回的 bbox 从原 4K 图裁剪放大，比直接传 4K 全图在工程上更优？什么情况下这种策略会失效？

<details>
<summary>查看参考答案与解析</summary>

**参考答案**：
- **更优的原因**：注意力计算的预填充开销与输入 Token 数强相关（线性到二次项），720p 粗定位将单帧 Token 压缩 60%–85%，显著降低成本与 TTFT；随后仅对感兴趣的局部区域以原生 4K 像素裁剪送入第二轮，既保留了原始文字锐度，又把总视觉 Token 控制在原图的零头。
- **失效场景**：当待查找的目标本身在 720p 下已经完全不可见（例如 4K 屏幕上某个仅有 2 像素宽的红点告警、或者满屏 6pt 小字且没有明显视觉区块标志），第一轮粗定位无法给出正确候选区域，从而导致“召回漏检”。此时需结合专用文本/版面 OCR 索引先定位候选区，或采用网格分片扫描。

</details>

### 问题 2：一段 10 分钟、1080p 的线上演示录屏，产品经理让你以最低成本定位“主讲人演示报错弹窗的确切错误码”。你会如何设计预处理和证据返回契约？

<details>
<summary>查看参考答案与解析</summary>

**参考答案**：
1. **双轨粗定位**：先用音频轨（低成本流式 ASR 带毫秒时间戳）检索“报错 / error / 失败”等语义片段，同时对视频做轻量级场景变化检测（像素差分或感知哈希）去除静止帧，将 600 秒视频压缩为几十个关键帧及其精确 `[ts_ms]` 锚点。
2. **时间窗口聚焦**：优先在音轨命中片段前后 $\pm 5$ 秒内提高抽帧密度（如 2 FPS），防止短暂闪现的 Toast 弹窗落入采样盲区。
3. **局部高清取证与校验**：定位到报错帧和 `bbox_norm_1000` 后，从原视频对应时间戳抽取原始 1080p 帧并裁剪弹窗区域，执行高清二次识别（必要时交叉比对 OCR），最终返回 `{asset_id, start_ms, end_ms, bbox_norm_1000, error_code, crop_artifact_uri}` 供确定性边界检查与人工一键跳转复核。

</details>

### 问题 3：如何用确定性测试区分“视觉编码信息丢失导致的幻觉”和“模型推理阶段编造”？

<details>
<summary>查看参考答案与解析</summary>

**参考答案**：
实施**人类可解性基线检查（Human Solvability Check）**：把真正送入模型的预处理产物（经过同样缩放、JPEG 压缩、抽帧和裁剪后的图像/音频片段）直接落盘，让测试人员或高精专用 OCR 仅凭这些预处理产物作答。如果连人类都看不清数字或根本没抽到关键帧，说明这是**输入管线信息损失**（应调预算、抽帧或二阶段放大）；如果预处理产物清晰可读而模型仍答错，才是**模型理解/语言先验幻觉**（应调整提示约束、要求先引用原文坐标再作答，或更换更高能力模型）。

</details>

## 参考资料

- Dosovitskiy et al., [An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale (ViT)](https://arxiv.org/abs/2010.11929)
- Dehghani et al., [Patch n' Pack: NaViT, a Vision Transformer for any Aspect Ratio and Resolution](https://arxiv.org/abs/2307.06304)
- Wang et al., [Qwen2-VL: Enhancing Vision-Language Model's Perception of the World at Any Resolution](https://arxiv.org/abs/2409.12191)
- [OpenAI Vision & Multimodal Input Documentation](https://platform.openai.com/docs/guides/images-vision)
- [Google Gemini Multimodal Understanding (Images, Audio, Video)](https://ai.google.dev/gemini-api/docs/vision)
