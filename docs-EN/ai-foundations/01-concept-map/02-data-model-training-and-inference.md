---
title: "Data, Models, Training, and Inference"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - model-lifecycle
aliases:
  - How AI Capabilities Form
  - Training and Inference Primer
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: AI基础认知/01-概念地图/02-数据模型训练与推理.md
translation_source_hash: 7dd1f88a52c46ad6b5080aebf78853bc09c474d740cd55f41d317d8828a8ec3e
translation_route: zh-CN/AI基础认知/01-概念地图/02-数据模型训练与推理
translation_default_route: zh-CN/AI基础认知/01-概念地图/02-数据模型训练与推理
---

# Data, Models, Training, and Inference

> [!abstract] Core Mental Model
> - **Training updates weights; inference uses fixed weights**: Pre-training and fine-tuning (SFT / DPO / RL) modify model parameters, whereas prompting, context injection, RAG, and tool calling typically alter only the input of the current request.
> - **Three objectives routinely drift apart**: Training loss (next-token prediction), task metrics (JSON pass rate or Recall@k), and business outcomes (resolved user problems with zero unauthorized actions) are distinct layers that cannot substitute for one another.
> - **Production inference is never a bare API call**: Every reliable request wraps model execution inside authentication, redaction, context assembly, schema and business-rule checks, guarded tool execution, and audit telemetry.

## Problem and Intuition: Why "Just Feed Our Docs Into the Model" Hides Three Totally Different Architectures

Engineers joining an AI team hear this request almost weekly: "Let's train the LLM on our 5,000 internal policy PDFs so employees can ask it anything."

If you take "train" literally and kick off a fine-tuning run, you quickly slam into three production walls:

1. **No clean fact updates or provenance**: When travel reimbursement caps change next Monday, you cannot retrain weights every week—and fine-tuned weights routinely blend old and new numbers into confident fabrications.
2. **Broken access control**: Once executive compensation docs and general employee handbooks are baked into the same set of neural weights, you cannot run `WHERE role = 'staff'` at inference time to mask restricted parameters.
3. **Poor ROI**: Most internal knowledge Q&A does not need new linguistic capability at all—it needs **inference-time retrieval (RAG)** with strict access control and exact citations.

Separating **data, algorithms, models, parameters, training, and inference** keeps you from choosing an expensive, unmaintainable architecture on day one.

## Architecture and Mechanism: End-to-End Flow from Samples to Production Requests

```mermaid
flowchart TB
    subgraph OFF["Offline Phase: Building and Updating Parameters (Mutable Weights)"]
        D["Data Assets (Authorized text / Labeled samples / Audited traces)"] --> ALG["Training Algorithm (Backprop / SFT / RL)"]
        ALG -->|"Iteratively adjusts numerical weights"| M["Trained Model (Architecture + Frozen weights + I/O contract)"]
    end

    subgraph ON["Online Phase: Inference and System Execution (Read-Only Weights)"]
        REQ["User Request"] --> AUTH["AuthN/AuthZ and Input Redaction"]
        AUTH --> CTX["Context Assembly (Instructions + RAG evidence + Task state)"]
        CTX --> INF["Model Inference (Forward pass generating output or tool proposal)"]
        M -. "Loads read-only weights" .-> INF
        INF --> VAL["Schema and Business-Rule Validation"]
        VAL --> ACT["Tool Execution / Human Approval / Response"]
        ACT --> LOG["Audit Logs and Telemetry"]
    end

    LOG -. "Redacted and human-reviewed into new eval/training sets" .-> D
```

Aligning the six foundational terms in plain engineering language:

| Term | Engineering Essence | Concrete Examples | Common Misunderstanding |
| --- | --- | --- | --- |
| **Data** | Records representing reality for learning, grounding, or testing | Text corpora, labeled tickets, logs, multimodal files | Obsessing over volume while ignoring licensing, freshness, and edge-case coverage |
| **Algorithm** | Procedure for optimizing weights or searching results | Gradient descent, GRPO, BM25, vector nearest-neighbor search | Confusing an optimization algorithm with a shipped model |
| **Model** | Parameterized function combining network architecture and weights | Classifiers, embedding encoders, frontier LLMs | Mixing up raw weights with a hosted service wrapped in prompts and safety filters |
| **Parameters** | Numerical weights adjusted during training and typically fixed at inference | Billions of floating-point or quantized weights | Treating parameters like mutable database rows editable by primary key |
| **Training** | Iterative optimization of parameters against data and an objective function | Pre-training, Supervised Fine-Tuning (SFT), preference/RL post-training | Calling prompt writing or uploading RAG files "training the model" |
| **Inference** | Running a forward pass of a fixed-weight model on a new input | One Chat API call, one embedding request, one classifier score | Assuming an inference call teaches the model to "remember forever" |

### Five Adaptation Mechanisms: When to Change Weights vs. Context

Modern AI engineering gives you five main levers. Picking the right lever hinges on two questions: **do you need to change behavior/weights**, and **does the underlying knowledge change frequently or require per-user permissions?**

| Adaptation Method | Updates Weights? | Primary Target Changed | Best Suited For | Key Limitation |
| --- | --- | --- | --- | --- |
| **Pre-training** | Yes | General representations learned from massive corpora | Foundation model labs building general backbones | Prohibitive compute/data cost; rarely done by app teams |
| **Fine-tuning / Post-training (SFT / DPO / RL)** | Yes | Task style, structured formatting, multi-step reasoning, or distilled small models | Distilling fast/cheap domain models, specialized agent trajectories | Poor for fast-changing facts; cannot enforce row-level ACLs |
| **Prompt & Context Engineering** | No | Instructions, examples, constraints, and working state per request | Fast iteration on task scope, output schemas, and refusal behavior | Bounded by effective context window and attention dilution |
| **RAG (Retrieval-Augmented Generation)** | Usually no | Fresh evidence retrieved from governed external indexes per request | Fast-changing company knowledge, mandatory ACL isolation, exact citations | Bounded by parsing, chunking, and retrieval recall quality |
| **Tool Calling** | No | Reading live state or invoking deterministic computations/actions via APIs | Inventory lookups, exact math, live logs, ticket creation | Demands strict schemas, authorization, idempotency, and approvals |

> [!tip] Inference does not "train the model by default," but check data-retention contracts anyway
> Standard API inference is stateless with respect to model weights—closing a session means the model does not retain your document. However, whether a provider logs requests, how long logs persist, or whether consumer tiers opt into future training depends entirely on your API tier (e.g., enterprise Zero Data Retention vs. free consumer tools) and contract terms. Always verify current vendor policies before sending internal data.

### Why Training Objectives Drift Away from Business Outcomes

Training requires a computable mathematical objective, whereas real businesses care about messy operational constraints. Keep three layers separate:

1. **Training objective**: Minimizing next-token cross-entropy loss or maximizing verifiable task rewards during RL.
2. **Task metric**: Offline field-level F1, JSON Schema pass rate, or retrieval Recall@10.
3. **System business outcome**: First-contact resolution rate, zero unauthorized refunds, P95 latency under 3 seconds, and unit economics below human-only baselines.

A classic proxy-metric failure: a team tweaks prompts until JSON Schema validity jumps from 88% to 99.8% and ships immediately—only to discover the model started fabricating department-manager names whenever an email omitted an owner just to satisfy a required schema field. Format metrics hit near perfection while business trust collapsed.

## Engineering Practice: Putting System Boundaries Around Model Signals

Compare a naive implementation of support-ticket escalation against a system-first Python 3.12+ design where deterministic policy rules execute before trusting probabilistic signals:

```python
from dataclasses import dataclass
from typing import Literal

Decision = Literal["auto_reply_draft", "escalate_human", "reject_invalid"]


@dataclass(frozen=True)
class ModelSignal:
    category: str
    confidence: float
    evidence_quote: str


# Bad pattern (Naive): Treating bare model output as a direct business decision
def naive_handle_ticket(model_output: dict) -> str:
    return model_output["action"]  # No validation, no policy gate, no safe fallback


# Production pattern (System-first): Deterministic rules win; the model is a bounded signal
HIGH_RISK_KEYWORDS = ("lawsuit", "regulatory complaint", "data breach", "account takeover")


def system_decide_ticket(
    raw_email: str,
    signal: ModelSignal | None,
    min_confidence: float = 0.85,
) -> tuple[Decision, str]:
    if not raw_email.strip():
        return "reject_invalid", "empty_input"

    # 1. Hard compliance red lines: deterministic rule vetoes probabilistic guessing
    lowered = raw_email.lower()
    if any(kw in lowered for kw in HIGH_RISK_KEYWORDS):
        return "escalate_human", "high_risk_policy_trigger"

    # 2. Timeout, parse failure, or ungrounded quote: fail safe to human triage
    if signal is None or not signal.evidence_quote or signal.evidence_quote not in raw_email:
        return "escalate_human", "missing_or_unverified_evidence"

    # 3. Low confidence or disputed financial category: escalate for review
    if signal.confidence < min_confidence or signal.category == "refund_dispute":
        return "escalate_human", "low_confidence_or_dispute"

    return "auto_reply_draft", "verified_low_risk_draft"
```

Notice two deeper lessons built into this code:
- **Data coverage defines failure visibility**: If your training or eval dataset only contains polite, complete inquiries—and zero missing-info, conflicting, or adversarial tickets—you will never discover how vital the `missing_or_unverified_evidence` branch really is.
- **Lineage documentation aids debugging without replacing testing**: *Datasheets for Datasets* (Gebru et al.) and *Model Cards* (Mitchell et al.) record provenance, coverage blind spots, intended use, and known limitations. They accelerate incident forensics, though documentation alone never proves safety or legal compliance.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Why It Breaks in Production | Engineering Alternative |
| --- | --- | --- |
| "Putting docs in the prompt trains the model" | Misjudges cost and persistence; leads to context overflow or expecting memory across sessions | Call it context injection or RAG; persist durable facts in governed indexes and state stores |
| "Fine-tune our latest pricing table into the model" | Prices change weekly, errors cannot be patched row-by-row, and ACLs vanish | Serve volatile and permissioned facts via RAG or read-only tools; reserve fine-tuning for behavior |
| "Component F1 rose 5%—ship to 100%" | Proxy improvements can hide higher hallucination rates or 3x latency | Track task quality, risk slices, P95 latency, and unit cost together before rollout |
| "Model output is the final command" | Any single sampling glitch becomes a corrupt write or unauthorized promise | Place deterministic validation and human approval gates between proposals and side effects |

## Practice and Self-Check

Hands-on exercise: Pick a workflow you know well (such as engineering bug-ticket triage). Sketch the full data flow from historical tickets to live actions, explicitly labeling which steps **update model weights**, which steps **only shape request context**, and which steps **are enforced by deterministic code**.

Self-check questions:

1. How do an algorithm, a model, and parameters differ? Why is saying "we swapped the model" too vague during an engineering review?
<details>
<summary>Show Reference Answer & Explanation</summary>

- An **algorithm** is the optimization or search procedure (e.g., gradient descent, GRPO); **parameters** are the numerical weights produced by training; a **model** is the combined architecture and parameter mapping.
- Saying "we swapped the model" obscures whether you changed a pinned weight snapshot, switched a hosted endpoint with different safety filters and system wrappers, or also modified the retriever and post-processing rules—making evaluation changes impossible to attribute or reproduce.
</details>

2. Your company wants an assistant to answer questions about monthly travel reimbursement rules, where senior and junior staff have different limits. Would you pick fine-tuning (SFT) or RAG with access-control filtering? Give at least two reasons.
<details>
<summary>Show Reference Answer & Explanation</summary>

- Choose **RAG with pre-retrieval ACL filtering** (or a read-only policy lookup tool).
- Reason 1 (Freshness & provenance): Monthly policy changes can be re-indexed in minutes and returned with exact source citations, whereas fine-tuning lags behind and risks mixing superseded rules.
- Reason 2 (Access isolation): Retrieval filters documents deterministically by caller role before inference; fine-tuning merges all tiers into shared weights that cannot enforce per-user access boundaries.
</details>

3. Give a concrete example where a task-level proxy metric improves while real business outcomes get worse.
<details>
<summary>Show Reference Answer & Explanation</summary>

- Making every field required in a ticket-extraction prompt pushes JSON Schema compliance from 90% to 100%. However, when customers omit an order number, the model fabricates a syntactically valid 12-digit ID, causing downstream lookups to fail or link the wrong customer's order—raising support escalations and complaints.
</details>

4. Why does a model "forget" an internal table you pasted yesterday when you open a fresh session today, and does that guarantee the provider did not retain your prompt?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Standard inference calls do not write request inputs into model parameters, so new sessions start clean unless your application stores and reloads conversation state or external memory.
- That does **not** automatically guarantee zero logging: retention periods for abuse monitoring or training depend on your API tier, deployment region, and contractual data-processing terms (such as Zero Data Retention), which must be checked explicitly.
</details>

## Next Steps and Related Courses

- Build layout-aware ingestion and clean data pipelines in [[data-and-document-engineering/00-index|Data Engineering and Document Parsing]].
- Study optimization, neural foundations, and post-training (SFT / DPO / GRPO) in [[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]], [[deep-learning-and-transformers/00-index|Deep Learning and Transformer Architecture]], and [[fine-tuning-and-agentic-rl/00-index|Model Fine-Tuning and Agentic RL (SFT / DPO / GRPO)]].
- Continue to [[ai-foundations/01-concept-map/03-generalization-data-splits-and-leakage|03 Generalization, Data Splits, and Leakage]] to learn why 98% offline scores often collapse in production due to split mistakes and system-level leakage.

## References

- [NIST: AI Risk Management Framework 1.0](https://doi.org/10.6028/NIST.AI.100-1)
- [Mitchell et al.: Model Cards for Model Reporting](https://doi.org/10.1145/3287560.3287596)
- [Gebru et al.: Datasheets for Datasets](https://doi.org/10.1145/3458723)
- [Sculley et al.: Hidden Technical Debt in Machine Learning Systems](https://papers.nips.cc/paper/5656-hidden-technical-debt-in-machine-learning-systems)
