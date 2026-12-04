---
title: "How LLMs Generate Answers"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - llm
aliases:
  - Large Language Model Intuition
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: AI基础认知/01-概念地图/05-LLM如何生成答案.md
translation_source_hash: a13211153ce6355ebb9dcf352c609ff92cd6fac9a716b4ff16cfc347481a2979
translation_route: zh-CN/AI基础认知/01-概念地图/05-LLM如何生成答案
translation_default_route: zh-CN/AI基础认知/01-概念地图/05-LLM如何生成答案
---

# How LLMs Generate Answers

> [!abstract] Core Mental Model
> - **Autoregressive next-token prediction is the physical substrate**: Regardless of how "thoughtful" an LLM sounds, each forward step computes a probability distribution over the next token given the current context sequence and appends one token at a time.
> - **Parameters store compressed statistical structure, not an ACID fact table**: Because there is no built-in transactional fact lookup, the same mechanism that enables stunning generalization also produces fluent fabrications when grounding evidence is missing.
> - **Test-time compute trades latency and tokens for reasoning depth**: Modern reasoning models emit internal thinking tokens before answering, boosting complex planning, math, and coding accuracy at the cost of higher latency and output token spend.

## Problem and Intuition: Why a Model Can Write Concurrent Python Yet Botch an 18-Digit Order ID

If you picture an LLM as a "human polymath sitting behind an API," its everyday failure modes feel bizarre:
- Why can it architect clean async Python code, yet miscount the `r`'s in "strawberry" or transpose two digits in a long invoice number?
- Why does setting `temperature=0` still let it invent a non-existent court case with complete confidence?
- Why does it follow a rule faithfully at the top of a prompt, yet miss the exact same rule buried inside an 80,000-token dump?

Swap out the human metaphor for a **mechanical mental model—token sequences + Transformer attention + probabilistic decoding**—and every one of those quirks immediately becomes predictable and engineerable.

## Architecture and Mechanism: One Complete Generation Pass

```mermaid
flowchart LR
    TXT["Input Text (System instructions + Grounding evidence + User query)"] --> TOK["1. Tokenizer"]
    TOK -->|"Sequence of integer IDs"| EMB["2. Token Embeddings + Positional Encoding"]
    EMB --> TF["3. Stacked Transformer Layers (Self-Attention + FFN over read-only weights)"]
    TF -->|"Probability distribution over vocabulary"| DEC["4. Decoding / Sampling (Temperature / Top-p / Constrained grammar)"]
    DEC -->|"Select 1 next token"| CHK{"Hit stop token or max token limit?"}
    CHK -->|"No: Append to sequence (Reasoning models emit thinking tokens first)"| TF
    CHK -->|"Yes"| OUT["Final Response / Structured Tool Call"]
```

Breaking down the **seven moving parts** in practical engineering terms:

### 1. Tokenizer: The Model Never Sees Raw Letters or Words

Before any neural math runs, a **tokenizer** (commonly Byte-Pair Encoding, BPE) slices raw text into subword chunks called **tokens** and maps each chunk to an integer ID. A common English word might be 1 token, while rare identifiers, long numbers, code punctuation, and non-English scripts often split into multiple tokens.

That immediately explains character-counting errors and digit swaps: **the model operates on bundled subword integer chunks, not character arrays.** Because every model family uses a different vocabulary, never assume "characters ÷ 4" equals actual billed tokens.

### 2. Token Embeddings: Turning IDs into Geometric Coordinates

Integer IDs `4821` and `4822` carry no inherent semantic proximity. An embedding lookup table converts each token ID into a dense floating-point vector so related linguistic and code patterns live in computable geometric neighborhoods.

> [!note] Internal Token Embeddings vs. Retrieval Text Embeddings
> Here we mean the LLM's internal input representation for individual tokens. Vector databases and RAG use dedicated text-embedding models (often dual-encoder architectures) that compress an entire sentence or chunk into a single search vector. They share vector geometry intuition, but serve different objectives and APIs.

### 3. Transformer and Self-Attention: Dynamic Context Spotlighting

Introduced by Vaswani et al. (2017), the **Transformer** architecture powers modern LLMs through **self-attention**: when predicting the next token at the end of a sequence, the model computes dynamic attention weights over earlier tokens—spotlighting whichever prior instructions, variable definitions, or retrieved quotes matter most right now.

Attention is not free magic, however. As sequence length grows from thousands to hundreds of thousands of tokens, compute cost, KV-cache memory pressure, and irrelevant distractors grow rapidly—explaining why an advertised 1M-token window does not guarantee lossless recall across every position.

### 4. Parameters: Distributed Statistical Patterns, Not a Queryable Database

Pre-training and post-training compress vast patterns of language, logic, code, and world knowledge into billions of floating-point weights. Think of weights as a **lossy associative compression**, not a primary-keyed SQL database: common facts stick reliably, while rare numbers, yesterday's incidents, and private internal policies easily blur or drift.

### 5. Context Window: Volatile Working Memory for One Request

System instructions, tool definitions, retrieved evidence, conversation turns, and the model's own generated thinking and output tokens **all share the same finite context window**. Treat it like precious CPU cache—cluttering it with stale or contradictory noise actively degrades decision quality.

### 6. Decoding and Sampling: Picking the Next Token

Each forward pass produces probabilities across tens of thousands of vocabulary tokens. The decoder turns that distribution into a concrete choice:
- **Greedy / Low temperature**: Strongly favors the highest-probability token—more stable and consistent for extraction, classification, and coding.
- **Higher temperature / Top-p**: Allows lower-ranked plausible tokens for stylistic variety at the expense of higher variance.
- **Constrained decoding**: Masks out tokens that violate a JSON Schema or context-free grammar *before* sampling, guaranteeing 100% syntactic validity.

**Crucial correction**: Setting `temperature=0` removes sampling randomness—**it never creates missing factual evidence.** If the model assigns 0.78 probability to a wrong number, zero temperature simply guarantees it repeats the exact same wrong number every single time.

### 7. Test-Time Compute and Reasoning Models

One of the defining shifts in modern LLM engineering is the rise of **Reasoning (Thinking) Models**. Unlike standard fast-response models that emit final answer tokens immediately, reasoning models trained via reinforcement learning spend extra **test-time compute** generating internal thinking tokens—decomposing subgoals, testing edge cases, catching logic errors, and backtracking before committing to a final response.

The engineering tradeoff is direct: **higher inference latency and output token spend in exchange for major accuracy jumps on hard planning, math, debugging, and multi-constraint logic.** Routing routine classification or template extraction to high-thinking-budget models simply wastes time and money.

## Engineering Practice: Putting Probabilistic Output Inside a Deterministic Contract

Compare a vague prompt against a contract-first extraction prompt paired with deterministic Python 3.12+ verification:

```python
import json
from dataclasses import dataclass

MEETING_TEXT = "Team sync decision: Jordan will deliver the test report by Friday; budget still needs Finance sign-off."

# Fragile input: vague instructions make automated grading impossible and invite guessing
NAIVE_PROMPT = f"Please summarize the action items from these notes:\n{MEETING_TEXT}"

# Contract-first input: explicit schema, null policy for missing fields, verbatim evidence rule
CONTRACT_PROMPT = """
Extract only explicitly committed action items inside <meeting_text> as strict JSON:
{
  "items": [{"task": str, "owner": str | null, "deadline": str | null, "evidence": str}],
  "open_questions": [str]
}
Rules:
1. If owner or deadline is not explicitly stated, set it to null. Never guess.
2. Place unresolved discussions in open_questions, not in items.
3. evidence must be an exact verbatim substring of <meeting_text>.
""".strip()


@dataclass(frozen=True)
class VerificationResult:
    passed: bool
    reason: str


def verify_extraction(raw_json: str, source_text: str) -> VerificationResult:
    """Verify model output deterministically instead of trusting fluent prose."""
    try:
        payload = json.loads(raw_json)
    except json.JSONDecodeError as exc:
        return VerificationResult(False, f"invalid_json: {exc}")

    if not isinstance(payload.get("items"), list):
        return VerificationResult(False, "missing_items_list")

    for item in payload["items"]:
        evidence = item.get("evidence", "")
        if not evidence or evidence not in source_text:
            return VerificationResult(False, f"ungrounded_evidence: {evidence!r}")

    return VerificationResult(True, "ok")
```

Even if sampling occasionally tempts the model to invent a "50,000 USD budget cap," the deterministic check `evidence not in source_text` catches and blocks it in microseconds.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Mechanical Counter-Argument | Better Engineering Practice |
| --- | --- | --- |
| "It gave rich details, so it must be right" | LLMs excel at authoritative prose; plausible details can still be fabricated | Require verbatim source offsets and verify key numbers programmatically |
| "Set `temperature=0` to stop hallucinations" | Low temperature cuts variance, not missing external facts | Ground answers with governed RAG or read-only tools and permit explicit abstention |
| "Stuff the whole 1M-token archive into context" | Noise, contradictory versions, latency, and bills all scale up while attention dilutes | Select high-signal, provenance-tagged context within explicit token budgets |
| "Route every request to our top reasoning model" | Simple tasks pay seconds of thinking latency and steep output token bills | Cascade/route by complexity: fast models for routine steps, thinking budgets for hard logic |

## Practice and Self-Check

1. Why can't you treat "token count" as identical to "word count" or "character count," and how does that break real budgets?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Tokenizers split text into frequency-based subwords: common English words may be 1 token, whereas code punctuation, long numbers, rare identifiers, and non-Latin scripts often expand into multiple tokens, with different ratios per provider.
- Estimating limits with crude character counts leads to surprise context-overflow errors or runaway bills on code/JSON/multilingual payloads. Always use the provider's official token counter and calibrate with actual API `usage` responses.
</details>

2. Even with `temperature=0`, why can identical inputs occasionally produce slightly different outputs across runs?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Floating-point reduction order under dynamic GPU batching or Mixture-of-Experts (MoE) routing introduces tiny numerical nondeterminism, and hosted providers may update serving infrastructure behind floating aliases.
- Production reliability should therefore rest on schema/evidence verification and multi-trial evaluation rather than assuming bit-exact textual determinism.
</details>

3. Compare **doubling parameter count** versus **connecting governed retrieval/tools with deterministic verification**: what does each solve and fail to solve?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Larger parameters** improve general reasoning, instruction following, and broad public knowledge—but never know yesterday's order status, private ACL-restricted policies, or live inventory.
- **Governed retrieval/tools plus verification** supply up-to-date private ground truth and traceable citations, while relying on the model for accurate reading and instruction adherence. They complement each other; external systems own factual truth.
</details>

4. What is test-time compute in modern reasoning models, and when does turning on a high thinking budget hurt rather than help?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Reasoning models generate internal thinking token chains before their final output to plan, check edge cases, and self-correct—trading extra inference compute for higher accuracy on complex logic.
- Turning on high thinking budgets for low-latency voice assistants, simple intent classification, or rigid template extraction adds seconds of latency and heavy output-token bills with negligible accuracy gain.
</details>

## Next Steps and Related Courses

- Dive into attention mechanics, KV caches, and prefill/decode serving physics in [[deep-learning-and-transformers/00-index|Deep Learning and Transformer Architecture]].
- Master reasoning-model selection, thinking budgets, and effective context testing in [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]].
- Learn token budgeting, embeddings, and context orchestration in [[context-engineering/00-index|Context Engineering]] and [[knowledge-base-and-retrieval/00-index|Knowledge Bases, Chunking, and Vector Retrieval]].
- Continue to [[ai-foundations/01-concept-map/06-how-agents-complete-tasks|06 How Agents Complete Tasks]] to move from single-turn generation into stateful, guarded tool loops.

## References

- [Vaswani et al.: Attention Is All You Need](https://arxiv.org/abs/1706.03762)
- [NIST: Generative AI Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
- [Mitchell et al.: Model Cards for Model Reporting](https://doi.org/10.1145/3287560.3287596)
- [OpenAI: Learning to Reason with LLMs](https://openai.com/index/learning-to-reason-with-llms/)
