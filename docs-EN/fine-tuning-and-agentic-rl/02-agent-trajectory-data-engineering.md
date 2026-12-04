---
title: "Agent Trajectory Data Engineering: Distilling Tool-Use Traces, Multi-Turn Recovery, and Format Hygiene"
tags:
  - ai-agent-engineer
  - data-engineering
  - distillation
  - agent-trajectories
  - loss-masking
  - rejection-sampling
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 模型微调与Agentic RL/02-Agent轨迹数据工程.md
translation_source_hash: 246dd4db6d664b06fef154c989a5545fddf8b3b506f76263346c7b5a37fbec46
translation_route: zh-CN/模型微调与Agentic-RL/02-Agent轨迹数据工程
translation_default_route: zh-CN/模型微调与Agentic-RL/02-Agent轨迹数据工程
---

# Agent Trajectory Data Engineering: Distilling Tool-Use Traces, Multi-Turn Recovery, and Format Hygiene

> [!abstract] Core Mental Model
> - **Data hygiene determines 80% of fine-tuning success**: Feeding 100,000 unverified synthetic Q&A pairs to an 8B model consistently loses to 3,000 execution-verified, multi-turn trajectories with crisp recovery traces.
> - **Never train solely on happy-path traces**: If 100% of training traces succeed on the first tool call, your fine-tuned agent freezes or hallucinates arguments the moment production returns `HTTP 400`, `FileNotFound`, or an empty search result. Intentionally mix in 15–30% **error-diagnosis-recovery trajectories**.
> - **Assistant-only loss masking is non-negotiable for agent SFT**: Every `system`, `user`, and external **`tool` observation** token must carry label `-100` so it contributes zero gradient—otherwise the model memorizes raw DB dumps and learns to hallucinate fake tool responses itself.
> - **Bit-exact chat-template parity and decontamination**: Special tool tokens (`<tool_call>`, `<|im_end|>`) must match your production serving template character-for-character, and N-gram / MinHash decontamination must scrub any overlap with held-out eval suites.

## The Problem and Intuition: How "Clean-Looking" SFT Data Ruins an Agent

Three avoidable mistakes wreck most first-time agent fine-tuning runs:

1. **Incident A: The model starts roleplaying as the tool**. An engineer serializes multi-turn tool logs into plain text and trains a standard causal LM without role masking. In production, the model emits `<tool_call>lookup_order(...)</tool_call>`—and instead of stopping, keeps generating `<tool_response>{"status": "delivered"}</tool_response>` out of thin air! The bug was computing cross-entropy loss on `tool` role tokens.
2. **Incident B: Total paralysis on the first tool error**. A team distills 20,000 frontier traces and writes `if any(step.error for step in trace): drop()`, throwing away every trace that encountered a tool error. The distilled small model has never seen recovery behavior and loops blindly on the exact same broken arguments in production.
3. **Incident C: A single newline mismatch between train and serve**. Training used a hand-rolled `FunctionCall:` wrapper while vLLM used the base model's native Jinja chat template—costing 25 points on tool accuracy overnight.

The lesson is blunt: **Agent SFT is not hyperparameter alchemy; it is disciplined trajectory collection, sandbox verification, selective loss masking, and format hygiene.**

## Architecture and Mechanics: End-to-End Trajectory Distillation Pipeline

```mermaid
flowchart LR
    Src["Task Seed Pool (Redacted Prod Logs + Hard Edge Cases)"] --> Roll["Frontier Teacher Sampling (Best-of-N in Sandbox)"]
    Roll --> Ver{"Execution Verifier (Rejection Sampling)"}
    Ver -- "Failed / Hallucinated Citation / Policy Violation" --> Drop["Archive to Negative Pool (for DPO / KTO)"]
    Ver -- "Verified Pass" --> Cat{"Trajectory Mix Balancing"}
    Cat -- "First-Try Pass (~70%)" --> Hyg["Schema & Format Hygiene"]
    Cat -- "Error-Recovery Trace (~20%)" --> Hyg
    Cat -- "Refusal / Clarification / No-Tool (~10%)" --> Hyg
    Hyg --> Decontam["MinHash Dedup + Eval N-Gram Decontamination"]
    Decontam --> Mask["Native Chat Template + Assistant-Only Mask (-100)"]
    Mask --> TrainSet["Versioned SFT Dataset (Parquet / JSONL)"]
```

### Four Essential Data Pipeline Mechanics

1. **Rejection Sampling Fine-Tuning (RFT)**
   Sample $N = 4\text{--}8$ trajectories per hard prompt from a strong teacher inside a sandboxed or read-only tool environment ($T = 0.6\text{--}0.8$):
   - Keep only traces that pass **objective verification** (unit tests green, SQL result sets equivalent, final action matches ground truth).
   - When multiple valid traces exist for one prompt, select the **concise, low-step trajectory** without redundant tool calls so you do not distill unnecessary rambling into your small model.
2. **Balanced Trajectory Composition**
   - **~65–70% clean happy-path traces**: Build core tool-selection and argument-filling precision.
   - **~15–25% multi-turn error-recovery traces**: Real error codes (`INVALID_DATE_FORMAT`, `EMPTY_SEARCH_RESULT`, `SQL_SYNTAX_ERROR`) followed by teacher diagnosis and eventual success. **Pro refinement**: when an initial turn failed due to a silly teacher slip, apply **turn-level masking (`-100`) to the bad assistant turn** while keeping gradients active only on the *subsequent recovery turn*. The model learns how to recover from errors without increasing its probability of making the mistake first.
   - **~10–15% no-tool, clarification, and refusal traces**: Prevents "tool compulsion," where an over-tuned agent tries calling a database even for greetings or underspecified questions.
3. **Token-Level Loss Masking Objective**
   For a multi-turn token sequence $x = (x_1, x_2, \dots, x_L)$, accumulate cross-entropy strictly over the mask set $\mathcal{M}$ of valid assistant tokens (reasoning, tool calls, final answer, and each turn's end-of-turn stop token):

   $$
   \mathcal{L}_{\text{SFT}}(\theta) = -\frac{1}{|\mathcal{M}|} \sum_{t \in \mathcal{M}} \log P_{\theta}(x_t \mid x_{<t})
   $$

   All tokens $t \notin \mathcal{M}$ (`system`, `user`, `tool` observations, role headers, and masked error turns) receive label `-100`.
4. **Template Parity, Dedup, and Eval Decontamination**
   - Render exclusively with the base model's official `tokenizer.apply_chat_template(..., tools=..., tokenize=False)` and serve with the exact same template in vLLM/SGLang.
   - Run 8-to-13-gram overlap and MinHash checks against every held-out evaluation benchmark (see [[benchmark-design/00-index|Benchmark Design and Contamination-Resistant Evals]]).

## Concrete Code: Selective-Masking Trajectory Formatter and Decontamination Gate

This stdlib Python 3.12+ script illustrates the core production pipeline: structural trajectory validation, selective bad-turn masking, assistant-only label alignment, and eval N-gram decontamination:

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
    # Set False on an erroneous exploratory turn inside a recovery trace to avoid reinforcing the mistake
    train_on_turn: bool = True


def normalize_for_ngrams(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.casefold())


def build_eval_ngram_index(eval_prompts: list[str], n: int = 8) -> set[tuple[str, ...]]:
    """Index held-out eval prompts by N-grams to block train/eval leakage."""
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
    Demonstrate assistant-only loss masking with selective error-turn suppression:
    - system / user / tool tokens and role headers are masked (-100)
    - only assistant turns with train_on_turn=True (including EOS stop token) receive loss
    """
    input_ids: list[int] = []
    labels: list[int] = []

    for turn in turns:
        header = f"<|im_start|>{turn.role}\n"
        body = turn.content
        if turn.tool_calls:
            calls_json = json.dumps(turn.tool_calls, sort_keys=True)
            body = f"{body}\n<tool_call>{calls_json}</tool_call>".strip()
        footer = "<|im_end|>\n"

        header_ids = encode_fn(header)
        body_and_eos_ids = encode_fn(body + footer)

        input_ids.extend(header_ids)
        labels.extend([-100] * len(header_ids))

        input_ids.extend(body_and_eos_ids)
        if turn.role == "assistant" and turn.train_on_turn:
            labels.extend(body_and_eos_ids)
        else:
            labels.extend([-100] * len(body_and_eos_ids))

    if not any(label != -100 for label in labels):
        raise ValueError("Example has zero trainable assistant tokens; refusing ingestion")
    return {"input_ids": input_ids, "labels": labels}


def validate_and_curate_trajectory(
    raw_turns: list[Turn],
    *,
    verified_passed: bool,
    eval_index: set[tuple[str, ...]],
    seen_hashes: set[str],
) -> tuple[bool, str]:
    """Four ingestion gates: verifier pass, closed tool turns, deduplication, decontamination."""
    if not verified_passed:
        return False, "REJECT_UNVERIFIED"
    if not raw_turns or raw_turns[-1].role != "assistant":
        return False, "REJECT_NON_TERMINAL_ASSISTANT"

    for idx, turn in enumerate(raw_turns):
        if turn.role == "assistant" and turn.tool_calls:
            if idx + 1 >= len(raw_turns) or raw_turns[idx + 1].role != "tool":
                return False, "REJECT_DANGLING_TOOL_CALL"

    first_user = next((t.content for t in raw_turns if t.role == "user"), "")
    if is_contaminated(first_user, eval_index):
        return False, "REJECT_EVAL_CONTAMINATION"

    canonical = json.dumps(
        [(t.role, t.content, t.tool_calls) for t in raw_turns],
        sort_keys=True,
    )
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    if digest in seen_hashes:
        return False, "REJECT_DUPLICATE"
    seen_hashes.add(digest)
    return True, "ACCEPT"


if __name__ == "__main__":
    toy_encode = lambda s: list(s.encode("utf-8"))
    eval_idx = build_eval_ngram_index(["Look up the refund policy history for order ORD-9999"], n=6)
    seen: set[str] = set()

    recovery_trace = [
        Turn("system", "You are a support agent. Use registered tools strictly for facts."),
        Turn("user", "Check shipping status for order ORD-4021"),
        # Turn 1 had a wrong arg key -> mask loss on the mistake, keep it in conditioning context
        Turn("assistant", "", tool_calls=[{"name": "lookup_order", "args": {"id": "ORD-4021"}}], train_on_turn=False),
        Turn("tool", '{"error": "INVALID_ARG", "expected_key": "order_id"}'),
        # Turn 2 recovers cleanly -> active gradient on correction and final reply
        Turn("assistant", "", tool_calls=[{"name": "lookup_order", "args": {"order_id": "ORD-4021"}}], train_on_turn=True),
        Turn("tool", '{"order_id": "ORD-4021", "status": "in_transit"}'),
        Turn("assistant", "Order ORD-4021 is currently in transit.", train_on_turn=True),
    ]

    ok, reason = validate_and_curate_trajectory(recovery_trace, verified_passed=True, eval_index=eval_idx, seen_hashes=seen)
    assert ok, reason
    encoded = build_masked_training_example(recovery_trace, toy_encode)
    trained_tokens = sum(1 for y in encoded["labels"] if y != -100)
    print(f"Curation verdict: {reason} | total_tokens={len(encoded['input_ids'])} | trainable_tokens={trained_tokens}")
```

## Engineering Tradeoffs and Common Pitfalls

| Design Choice | Common Mistake | Production Best Practice | Underlying Tradeoff |
| --- | --- | --- | --- |
| **Loss scope** | Full-sequence loss including `user` and `tool` observations | Strict assistant-only masking (excluding role headers) | Prevents hallucinated tool outputs and protects capacity on long logs |
| **Error-recovery traces** | Dropping all traces with errors, or training positively on bad actions | Retain 15–25% recovery traces with turn-level `-100` masking on the faulty initial call | Teaches resilient recovery without boosting first-turn mistake rates |
| **Chain-of-thought (`<think>`)** | Blindly stripping all reasoning, or blindly keeping 4,000-token rambles | Keep concise aligned CoT for complex agents; distill direct outputs for <150 ms routers | Explicit latency budget vs. multi-step planning accuracy |
| **Volume vs. purity** | Dumping 200k unverified synthetic chats into SFT | Curate 2k–10k execution-verified traces cleanly, then expand targeted failure clusters | Quality dominates volume in SFT (consistent with LIMA and industrial distillation) |

### Three Silent Data Bugs

1. **Accidentally masking the EOS / `<|im_end|>` token**: If your masking logic drops the stop token at the end of assistant turns, your fine-tuned model never learns when to hand control back to the harness and rambles until hitting `max_tokens`.
2. **Inconsistent tool-call JSON formatting**: Mixing stringified JSON arguments with native dicts or random key ordering adds avoidable entropy for small models. Canonicalize with `sort_keys=True` matching your inference engine's `tool_call_parser`.
3. **Missing distractor tools in system prompts**: If every training example lists *only* the one tool needed for that prompt, the model learns a trivial shortcut ("call the only tool present") and collapses when 15 tools are registered in production. Always include realistic distractor tool definitions alongside ~10% no-tool examples.

## Self-Check Exercises

### Question 1
In a 3-turn tool-calling SFT example, why must `tool` observation tokens be masked with `label = -100`, whereas the `<|im_end|>` stop token at the end of every `assistant` turn must remain unmasked?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Masking `tool` tokens**: Tool outputs come from the external environment, not the policy. Training loss on them wastes model capacity memorizing arbitrary JSON/log payloads and teaches the model to hallucinate `<tool_response>` blocks instead of waiting for the runtime.
2. **Keeping assistant EOS / `<|im_end|>` unmasked**: The model needs gradient signal teaching it exactly when to terminate generation and yield control back to the harness. Masking the stop token produces runaway generations that burn `max_tokens` every turn.

</details>

### Question 2
While curating SQL agent distillation logs, 30% of passing traces misnamed a table on turn one (`Table 'user' does not exist; did you mean 'users'?`) and recovered cleanly on turn two. A teammate wants to delete all 30% to keep only "perfect one-shot traces." Why is that harmful, and how should you mask those traces instead?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Why deleting them hurts:**
Removing all recovery traces leaves the student model completely out-of-distribution the first time a real production schema returns an error (exposure bias), leading to repeated identical failures or fabricated answers.

**Correct masking strategy:**
Keep ~15–25% recovery traces, apply **turn-level masking** setting `label = -100` on the erroneous first assistant call and the tool error message, and keep loss active on the second assistant turn that reads the error, fixes the table name, and delivers the verified answer.

</details>

### Question 3
Why should tool-calling SFT system prompts deliberately include 2–5 unused "distractor tools" alongside ~10% no-tool examples?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Distractor tools force genuine tool discrimination**: If each example exposes only the single correct tool, the model learns to blindly call whatever tool is listed rather than matching user intent against descriptions and parameter schemas across a real 15-tool catalog.
2. **No-tool examples prevent tool compulsion**: Training on 100% tool-calling traces makes small models call tools unnecessarily for greetings, clarifying questions, or direct answers—hurting both latency and UX.

</details>

## References

- [Hugging Face TRL Documentation: SFTTrainer & Assistant-Only Loss](https://huggingface.co/docs/trl/sft_trainer) — Practical implementation details for multi-turn loss masking and chat templates.
- [Zhou et al. (2023): LIMA — Less Is More for Alignment](https://arxiv.org/abs/2305.11206) — Empirical study demonstrating that small curated datasets outperform massive noisy corpora in SFT.
- [Zelikman et al. (2022): STaR — Self-Taught Reasoner](https://arxiv.org/abs/2203.14465) — Foundational rejection-sampling and reasoning-trace distillation work.
- Related courses: [[synthetic-data-and-flywheel/00-index|Synthetic Data and Production Data Flywheels]], [[benchmark-design/00-index|Benchmark Design and Contamination-Resistant Evals]].
