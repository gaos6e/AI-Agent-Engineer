---
title: "Agent 轨迹数据工程：从强模型蒸馏工具调用轨迹、多轮纠错样本与格式清洗"
tags:
  - ai-agent-engineer
  - 数据工程
  - 模型蒸馏
  - Agent轨迹
  - Loss-Masking
  - 拒绝采样
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 模型微调与Agentic RL/02-Agent轨迹数据工程.md
translation_route: en/fine-tuning-and-agentic-rl/02-agent-trajectory-data-engineering
translation_default_route: zh-CN/模型微调与Agentic-RL/02-Agent轨迹数据工程
---

# Agent 轨迹数据工程：从强模型蒸馏工具调用轨迹、多轮纠错样本与格式清洗

> [!abstract] 核心心智模型
> - **数据工程决定 80% 的微调成败**：给 8B 模型喂 10 万条杂乱且没过验证的合成问答，效果远不如喂 3,000 条经过环境执行验证、包含完整多轮纠错过程的高保真轨迹。
> - **绝对不要只喂“一帆风顺的完美轨迹”**：如果训练集中 100% 是“调一次工具就成功”，微调后的 Agent 一旦在线上遇到 `HTTP 400`、`FileNotFound` 或空搜索结果就会瞬间发懵甚至瞎编参数。必须刻意混入 15–30% 的**多轮失败-诊断-自我修正（Recovery）轨迹**。
> - **Assistant-Only Loss Masking 是 Agent SFT 的生死线**：在多轮工具轨迹里，`system`、`user` 以及**外部 `tool` 返回的观察结果**都必须把标签设为 `-100` 跳过梯度计算——否则模型会拼命背诵数据库返回内容、甚至学会“自己伪造工具输出”！
> - **Chat Template 比特级对齐与防污染（Decontamination）**：训练用的特殊 Token（如 `<tool_call>`、`</tool_call>`、`<|im_end|>`）必须与线上推理引擎 100% 一致，且必须用 MinHash / N-gram 严格剔除与评测集重叠的样本。

## 问题与直觉：为什么“看起来很干净”的 SFT 数据把模型越训越傻

很多工程团队第一次微调工具调用小模型时，都会踩进三个极其典型的坑：

1. **事故 A：模型学会了“自己扮演工具”**。工程师把多轮 JSON 对话拼成一整段纯文本直接扔进普通 Causal LM 训练脚本，没做分角色 Loss Masking。训练完上线后，模型发出一条 `<tool_call>lookup_order(...)</tool_call>` 后居然不输出停止符（EOS），而是自己接着生成 `<tool_response>{"status": "delivered"}</tool_response>` 凭空编造了订单状态！根源正是训练时把 `tool` 角色的 Token 也算进了交叉熵 Loss。
2. **事故 B：遇到报错立刻复读死循环**。团队用强模型蒸馏了 20,000 条样本，清洗脚本写了一行 `if any(step.error for step in trace): drop()`——把所有包含过工具报错的轨迹全删光了。结果微调出来的小模型只见过顺风局，线上碰到一次参数错误就彻底失去纠错分布，原样重复调用同一个错误参数直到耗尽预算。
3. **事故 C：训练和推理模板差了一个换行符**。训练脚本用自己手拼的 `FunctionCall:` 模板，线上 vLLM 却用了基座模型原生的 Jinja Chat Template。结果模型在评测集上直接掉点 25%。

这三类事故说明：**Agent SFT 的核心不是炼丹调学习率，而是把轨迹采集、环境验证、多轮掩码与格式清洗做成一条滴水不漏的数据流水线。**

## 架构与机制：端到端 Agent 轨迹蒸馏与清洗管线

```mermaid
flowchart LR
    Src["任务种子池 (线上匿名日志 + 合成边缘难题)"] --> Roll["强教师模型采样 (Best-of-N Rollout in Sandbox)"]
    Roll --> Ver{"环境验证器 (拒绝采样 Rejection Sampling)"}
    Ver -- "终态失败 / 幻觉引用 / 越权" --> Drop["归档至负样本库 (供 DPO / KTO 使用)"]
    Ver -- "终态通过" --> Cat{"轨迹分类平衡"}
    Cat -- "一次成功 (Happy Path ~70%)" --> Hyg["格式与质量清洗"]
    Cat -- "遇错自愈 (Recovery Trace ~20%)" --> Hyg
    Cat -- "正当拒答 / 澄清 (~10%)" --> Hyg
    Hyg --> Decontam["MinHash 去重 + 评测集 N-gram 防污染"]
    Decontam --> Mask["原生 Chat Template 渲染 + Assistant-Only Loss Mask (-100)"]
    Mask --> TrainSet["版本化 SFT 训练数据集 (Parquet / JSONL)"]
```

### 拆解四个关键数据工程环节

1. **拒绝采样蒸馏（Rejection Sampling Fine-Tuning, RFT）**
   让强教师模型（如前沿推理模型）在受控沙箱或只读工具环境里，对每道难题采样 $N=4\sim 8$ 条轨迹（温度 $T=0.6\sim 0.8$）：
   - 只保留**客观验证通过**的轨迹（例如单元测试通过、SQL 返回正确结果集、终态订单动作与预期一致）；
   - 当同一道题有多条成功轨迹时，优先保留**步数更简洁、无多余无效工具调用、推理清晰**的轨迹，避免把教师模型的啰嗦和无意义兜圈蒸馏给小模型。
2. **三类样本的黄金配比（防止分布坍塌）**
   - **约 65–70% 标准高效成功轨迹**：建立扎实的工具选择与参数填充基本功。
   - **约 15–25% 多轮纠错恢复轨迹（Error-Recovery Traces）**：工具返回真实错误码（`INVALID_DATE_FORMAT`、`EMPTY_SEARCH_RESULT`、`SQL_SYNTAX_ERROR`），下一轮教师模型阅读错误、调整参数或换工具最终成功。**注意一个精细技巧**：在纠错轨迹中，如果第一轮错误纯粹是“教师模型手滑写错 JSON 语法”，应对该坏动作轮次同样做 **Step-Level Loss Mask（设为 `-100`）**，只对“看到报错后如何正确修正”的后续 Assistant 轮次计算梯度！这样模型只学“如何自愈”，不学“先犯低级错”。
   - **约 10–15% 拒答、澄清与无需工具轨迹**：防止微调后模型患上“工具强迫症”（连“你好”或常识问题也要硬调一个检索工具）。
3. **精细的 Token 级 Loss Masking 规则**
   对于单条多轮序列 $x = (x_1, x_2, \dots, x_L)$，条件语言建模损失只累加属于有效 Assistant 输出（含推理思考 `<think>`、工具调用与最终回复及其结束符 EOS）的索引集合 $\mathcal{M}$：

   $$
   \mathcal{L}_{\text{SFT}}(\theta) = -\frac{1}{|\mathcal{M}|} \sum_{t \in \mathcal{M}} \log P_{\theta}(x_t \mid x_{<t})
   $$

   所有 $t \notin \mathcal{M}$（`system`、`user`、`tool` 观察、以及被标记屏蔽的坏探索步骤）的 label 均赋值为 `-100`（PyTorch `CrossEntropyLoss` 的默认 `ignore_index`）。
4. **模板对齐、去重与评测防污染**
   - **永远使用目标基座模型的官方 `tokenizer.apply_chat_template(..., tools=..., tokenize=False)`** 验证渲染结果，并在训练和 vLLM 推理时使用**完全相同的模板文件**。
   - **严苛防污染（Decontamination）**：对训练集与所有离线评测集（参见 [[Benchmark设计/00-目录|Benchmark 设计与防污染评测]]）计算 13-gram 精确重叠与 MinHash 近似去重，宁可多删 2% 边缘相似样本，也绝不允许评测题混入训练集制造虚假高分。

## 工程实战代码：支持纠错掩码与防污染校验的轨迹清洗器

下面这段无第三方重依赖的 Python 3.12+ 实战代码，展示了生产级 Agent SFT 数据预处理的核心逻辑：结构化契约检查、坏步骤标记、精确 Token 级 Loss Mask 生成以及针对评测集的 N-gram 防污染过滤：

```python
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from typing import Any, Literal


@dataclass(frozen=True)
class Turn:
    role: Literal["system", "user", "assistant", "tool"]
    content: str
    tool_calls: list[dict[str, Any]] | None = None
    # 当多轮纠错轨迹中某一轮 assistant 犯了低级语法/越权错误，可设为 False 屏蔽该轮梯度
    train_on_turn: bool = True


def normalize_for_ngrams(text: str) -> list[str]:
    return re.findall(r"[a-z0-9\u4e00-\u9fff]+", text.casefold())


def build_eval_ngram_index(eval_prompts: list[str], n: int = 8) -> set[tuple[str, ...]]:
    """为离线评测集建立 N-gram 指纹索引，防止训练数据泄漏污染评测分数。"""
    index: set[tuple[str, ...]] = set()
    for prompt in eval_prompts:
        tokens = normalize_for_ngrams(prompt)
        for i in range(max(0, len(tokens) - n + 1)):
            index.add(tuple(tokens[i : i + n]))
    return index


def is_contaminated(user_prompt: str, eval_index: set[tuple[str, ...]], n: int = 8) -> bool:
    tokens = normalize_for_ngrams(user_prompt)
    if len(tokens) < n:
        return False
    return any(tuple(tokens[i : i + n]) in eval_index for i in range(len(tokens) - n + 1))


def build_masked_training_example(
    turns: list[Turn],
    encode_fn: Any,
) -> dict[str, list[int]]:
    """
    演示 Assistant-Only Loss Masking（含坏步骤屏蔽）：
    - system / user / tool 角色的 token 全部标为 -100（不参与反向传播）
    - 仅对 train_on_turn=True 的 assistant 轮次（含其结束符）计算交叉熵损失
    """
    input_ids: list[int] = []
    labels: list[int] = []

    for turn in turns:
        header = f"<|im_start|>{turn.role}\n"
        body = turn.content
        if turn.tool_calls:
            calls_json = json.dumps(turn.tool_calls, ensure_ascii=False, sort_keys=True)
            body = f"{body}\n<tool_call>{calls_json}</tool_call>".strip()
        footer = "<|im_end|>\n"

        header_ids = encode_fn(header)
        body_and_eos_ids = encode_fn(body + footer)

        # 角色头标签永远掩码，只让模型学习在给定角色头后生成内容与停止符
        input_ids.extend(header_ids)
        labels.extend([-100] * len(header_ids))

        input_ids.extend(body_and_eos_ids)
        if turn.role == "assistant" and turn.train_on_turn:
            labels.extend(body_and_eos_ids)
        else:
            labels.extend([-100] * len(body_and_eos_ids))

    if not any(label != -100 for label in labels):
        raise ValueError("样本中没有任何可训练的 assistant token，拒绝写入训练集")
    return {"input_ids": input_ids, "labels": labels}


def validate_and_curate_trajectory(
    raw_turns: list[Turn],
    *,
    verified_passed: bool,
    eval_index: set[tuple[str, ...]],
    seen_hashes: set[str],
) -> tuple[bool, str]:
    """数据入库前的四道硬门禁：环境验证、工具回执闭环、去重、防污染。"""
    if not verified_passed:
        return False, "REJECT_UNVERIFIED"
    if not raw_turns or raw_turns[-1].role != "assistant":
        return False, "REJECT_NON_TERMINAL_ASSISTANT"

    # 检查是否每个 tool_call 都有紧随其后的 tool 观察（防止截断残缺轨迹混入）
    for idx, turn in enumerate(raw_turns):
        if turn.role == "assistant" and turn.tool_calls:
            if idx + 1 >= len(raw_turns) or raw_turns[idx + 1].role != "tool":
                return False, "REJECT_DANGLING_TOOL_CALL"

    first_user = next((t.content for t in raw_turns if t.role == "user"), "")
    if is_contaminated(first_user, eval_index):
        return False, "REJECT_EVAL_CONTAMINATION"

    canonical = json.dumps(
        [(t.role, t.content, t.tool_calls) for t in raw_turns],
        ensure_ascii=False,
        sort_keys=True,
    )
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    if digest in seen_hashes:
        return False, "REJECT_DUPLICATE"
    seen_hashes.add(digest)
    return True, "ACCEPT"


if __name__ == "__main__":
    # 用字节级 toy encoder 演示精确掩码对齐（真实训练替换为 AutoTokenizer.encode）
    toy_encode = lambda s: list(s.encode("utf-8"))
    eval_idx = build_eval_ngram_index(["请查询订单 ORD-9999 的历史退款原因并给出合规结论"], n=6)
    seen: set[str] = set()

    recovery_trace = [
        Turn("system", "你是工单助手，仅使用注册工具获取事实。"),
        Turn("user", "帮我查一下订单 ORD-4021 的物流状态"),
        # 第 1 次调用写错了参数键，标记 train_on_turn=False：模型看到该历史上下文，但不鼓励模仿该错
        Turn("assistant", "", tool_calls=[{"name": "lookup_order", "args": {"id": "ORD-4021"}}], train_on_turn=False),
        Turn("tool", '{"error": "INVALID_ARG", "expected_key": "order_id"}'),
        # 第 2 次成功修正并最终回复：这两轮设为 True 参与梯度更新
        Turn("assistant", "", tool_calls=[{"name": "lookup_order", "args": {"order_id": "ORD-4021"}}], train_on_turn=True),
        Turn("tool", '{"order_id": "ORD-4021", "status": "in_transit"}'),
        Turn("assistant", "订单 ORD-4021 当前状态为运输中（in_transit）。", train_on_turn=True),
    ]

    ok, reason = validate_and_curate_trajectory(recovery_trace, verified_passed=True, eval_index=eval_idx, seen_hashes=seen)
    assert ok, reason
    encoded = build_masked_training_example(recovery_trace, toy_encode)
    trained_tokens = sum(1 for y in encoded["labels"] if y != -100)
    print(f"清洗结果: {reason} | 总字节 token={len(encoded['input_ids'])} | 参与梯度 token={trained_tokens}")
```

## 工程权衡与常见避坑

| 设计决策 | 常见错误做法 | 生产推荐做法 | 背后的权衡 |
| --- | --- | --- | --- |
| **Loss 计算范围** | 全序列计算 Loss（把 `user` 和 `tool` 返回也算进去） | 严格 Assistant-Only Mask（且屏蔽结束符前的角色头） | 防止模型伪造工具观察输出，显著提升长工具输出下的泛化力 |
| **纠错样本处理** | 要么全删报错轨迹，要么对错误动作轮也计算正梯度 | 保留 15–25% 纠错轨迹，但将“低级错动作轮”的 label 掩码为 `-100`，仅训练后续自愈轮次 | 既学会遇到报错冷静排查，又不会提高初轮犯错概率 |
| **推理链 `<think>` 保留** | 强行用正则把教师模型的长推理链全剥离，只留干巴巴 JSON | 若目标为推理型 Agent，保留精简且与最终动作一致的 CoT；若目标为极低延迟（<150ms）分类/路由，则蒸馏无 CoT 直出轨迹 | 延迟预算与多步规划精度之间的直接折中 |
| **数据规模 vs. 纯度** | 盲目堆砌 20 万条未经验证的合成数据 | 优先把 2,000–10,000 条高质量验证轨迹打磨到极净，再按难例缺口迭代扩容 | SFT 遵循“少而精 > 多而脏”（LIMA 与工业界蒸馏实证） |

### 三个隐蔽的数据质量杀手

1. **EOS 停止符被误掩码导致“永不停止生成”**：在构造 `labels` 时，必须确保每一轮有效 `assistant` 末尾的 `<|im_end|>` / `<|eot_id|>` 停止符**没有被设成 `-100`**。如果误掩码了停止符，微调后的模型在线上每次都会把 `max_tokens` 全部吐满（不停胡言乱语或重复输出）。
2. **工具 JSON 键顺序漂移与字段类型不一致**：如果训练集一半样本的 `arguments` 是 JSON 字符串、另一半是原生字典，或者字段顺序随机乱跳，会增加小模型学习负担。预处理阶段统一按 `sort_keys=True` 规范化并与推理引擎的 `tool_call_parser` 对齐。
3. **跨工具名称泄漏（Tool Schema Drift）**：训练数据的 System Prompt 里必须如实携带**该样本实际可用的 Tool Definitions**（甚至随机混入 2–5 个不相关的干扰工具做负采样），否则如果每条样本的 Prompt 里只放“本次刚好要调的那 1 个工具”，模型根本学不会在 15 个候选工具里做分辨选择！

## 自检练习

### 问题 1
在一条包含 3 轮工具调用的 SFT 轨迹里，为什么必须把 `tool` 角色返回的内容全部设成 `label = -100`，却必须把 `assistant` 轮次末尾的 `<|im_end|>` 停止符保留在梯度计算中？

<details>
<summary>查看参考答案与解析</summary>

1. **为什么掩码 `tool` 返回**：工具输出是**外部环境产生的结果**，不是语言模型应该生成的行为。如果对 `tool` 内容算 Loss，模型会把宝贵容量浪费在背诵无规律的数据库 JSON/日志文本上，而且会提高模型在未收到真实工具响应前自己“续写编造 `<tool_response>`”的幻觉概率。
2. **为什么保留 `assistant` 末尾的 EOS / `<|im_end|>`**：模型必须学会“发出完整 tool_call JSON 或最终答复后立刻停止生成，把控制权交还给运行时Harness”。如果停止符也被设成 `-100`，模型失去了停止信号的梯度反馈，推理时极易出现停不下来、自说自话刷满 `max_tokens` 的严重故障。

</details>

### 问题 2
你在清洗教师模型蒸馏出的 SQL Agent 轨迹时发现：有 30% 的轨迹第一轮写错了表名（数据库返回 `Table 'user' does not exist; did you mean 'users'?`），第二轮模型立刻修正表名并执行成功。你的同事提议把这 30% 全部丢掉“只保留一次做对的干净样本”。请反驳这个提议，并说明如何精细处理这批样本的梯度掩码。

<details>
<summary>查看参考答案与解析</summary>

**反驳理由：**
如果完全丢弃纠错轨迹，小模型在训练分布里从未见过“收到数据库报错后该怎么读报错并重试”的模式（Exposure Bias）。线上真实环境下 schema 复杂多变，模型一旦第一次调用报错就会陷入恐慌、重复犯同样错误或直接胡编答案。

**精细处理方案：**
保留这批纠错轨迹（控制占总训练集约 15–25%），但采用**轮次级选择性掩码**：
- 第一轮“写错表名的 assistant 动作”标为 `train_on_turn=False`（对应 token label 设为 `-100`），避免梯度强化“先写错表名”的坏习惯；
- 紧随其后的 `tool` 报错信息标为 `-100`；
- 第二轮“读懂报错、改用 `users` 并成功返回答案的 assistant 轮次”标为 `train_on_turn=True`，让模型专门学习**在错误上下文条件下的精准自愈策略**。

</details>

### 问题 3
为什么在构造工具调用 SFT 样本时，要在每条样本的 System Prompt 中刻意混入 2–5 个“本次不会用到的干扰工具（Distractor Tools）”以及约 10% 的“完全不需要调用工具”样本？

<details>
<summary>查看参考答案与解析</summary>

1. **混入干扰工具防止“单工具捷径”**：如果训练时每条样本只提供目标工具本身，模型只需学会“无脑调用 Prompt 里唯一的工具”，线上同时挂载 15 个工具时工具选择准确率会断崖下跌。混入合理的干扰工具迫使模型真正学习阅读工具描述与参数 Schema 做判别。
2. **保留约 10% 无需工具的样本防止“工具强迫症”**：全量工具调用数据训练出的小模型往往丧失了直接用自然语言回答常识、澄清模糊需求或礼貌拒答的能力；保留适度比例的直答/澄清/拒答样本才能维持健康的工具触发精准度与召回率平衡。

</details>

## 参考资料

- [Hugging Face TRL Documentation: SFTTrainer & Assistant-Only Loss](https://huggingface.co/docs/trl/sft_trainer) — 现代多轮对话掩码与 Chat Template 实践说明。
- [Zhou et al. (2023): LIMA — Less Is More for Alignment](https://arxiv.org/abs/2305.11206) — 揭示高质量少量对齐数据胜过海量低质数据的经典实证。
- [Zelikman et al. (2022): STaR — Self-Taught Reasoner](https://arxiv.org/abs/2203.14465) — 拒绝采样（Rejection Sampling）与推理轨迹蒸馏的奠基性工作。
- 关联课程：[[合成数据与数据飞轮/00-目录|合成数据与数据飞轮]]、[[Benchmark设计/00-目录|Benchmark 设计与防污染评测]]。
