---
title: "AI Map and Core Terms"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - core-terms
aliases:
  - AI ML DL LLM Agent Differences
difficulty: beginner
estimated_minutes: 25
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: AI基础认知/01-概念地图/01-AI地图与核心术语.md
translation_source_hash: 8405c11c4b8b6a3da9ad242949c24aab11fbdbb555f32ed090805ac22f7e52e1
translation_route: zh-CN/AI基础认知/01-概念地图/01-AI地图与核心术语
translation_default_route: zh-CN/AI基础认知/01-概念地图/01-AI地图与核心术语
---

# AI Map and Core Terms

> [!abstract] Core Mental Model
> - **An AI system is a software product, and the model is only one component**: Production AI systems also depend on data sources, authorization checks, application code, audit logs, and human workflows.
> - **Think in layers**: AI (broad discipline) ⊃ Machine Learning (learning patterns from data) ⊃ Deep Learning (multi-layer neural networks) ⊃ Generative AI and LLMs; an **Agent is a system architecture pattern**, not a single model type.
> - **Match system complexity to task uncertainty**: Use deterministic code when rules are stable, fixed workflows when steps are known in advance, and dynamic agent loops only when the next action genuinely depends on runtime feedback.

## Problem and Intuition: Why "Let's Build an AI Agent" Often Fails on Day One

In real engineering design reviews, a familiar scene plays out constantly: a product stakeholder asks, "Can we build an AI Agent to handle customer refund emails automatically?" Eager to move fast, an engineer pulls in an agent framework, wires up tools to query orders, update databases, send replies, and issue refunds, and puts together an impressive prototype before lunch.

The live demo shines on a clean sample email: the agent checks the order, confirms the purchase date, and writes a polite answer. Then production traffic hits, and three incidents happen in week one:

1. A customer forwards a promotional newsletter at the bottom of their email; the agent misreads it as a request to refund a different order and fires the wrong tool.
2. Simple "reject refunds past 30 days" cases—which need zero language intelligence—still take 6 seconds, burn 4,000 tokens, and occasionally get approved anyway because the customer wrote a sympathetic story.
3. Running the exact same email twice routes one run to human escalation and sends an automated reply on the next, leaving engineers unable to reproduce or debug the incident.

The root cause was never "the model isn't smart enough." The team conflated **four distinct engineering layers**: handing deterministic business rules to a probabilistic model, turning a single extraction step into an over-privileged autonomous loop, and mistaking a raw model endpoint for a complete production system.

## Architecture and Mechanism: One Map for Core AI Layers

The OECD's updated definition captures what matters operationally: **an AI system is a machine-based system that, for explicit or implicit objectives, infers from the input it receives how to generate outputs such as predictions, content, recommendations, or decisions that can influence physical or virtual environments.**

Notice the emphasis is not on "thinking like a human," but on **Input → Inference → Output → Environmental Impact**. Placing the most common terms on a single architectural map makes their boundaries unmistakable:

```mermaid
flowchart TB
    subgraph AI["Artificial Intelligence (AI): Systems performing perception, inference, or decision tasks"]
        R["Rules and Symbolic Methods (Business rules / Constraint solvers)"]
        subgraph ML["Machine Learning (ML): Learning statistical patterns from data"]
            TML["Classic ML (Gradient-boosted trees / Linear models / Clustering)"]
            subgraph DL["Deep Learning (DL): Multi-layer neural representation learning"]
                GEN["Generative AI (Text / Image / Audio / Video synthesis)"]
                LLM["Large Language Models (LLMs) and Reasoning Models"]
            end
        end
    end

    subgraph SYS["Production Agent System (Architecture layer, not a single model)"]
        G["Goal and Task State"] --> DEC["Decision Engine (Often an LLM, combined with rules/ML)"]
        DEC --> GUARD["Deterministic Guardrails (Permissions / Schema / Budget)"]
        GUARD --> TOOL["External Tools and Environment (APIs / DBs / Sandboxes)"]
        TOOL --> OBS["Observations and Audit Telemetry"]
        OBS --> G
    end

    LLM -. "Embedded as a core reasoning component" .-> DEC
```

Here is how the six frequently confused terms map to concrete engineering work:

| Term | Engineering Intuition | Typical Artifact | Real-World Examples |
| --- | --- | --- | --- |
| **Artificial Intelligence (AI)** | Umbrella term for systems that infer outputs from inputs toward an objective | End-to-end AI product or service | Recommendation feeds, speech-to-text, OCR, support copilots |
| **Machine Learning (ML)** | Fits predictive boundaries from historical data instead of hand-coding every `if-else` | Trained prediction or ranking model | Fraud detection, click-through prediction, churn scoring |
| **Deep Learning (DL)** | ML branch using multi-layer neural networks to learn complex representations automatically | Deep neural network weights | Image recognition, speech recognition, neural translation |
| **Generative AI (GenAI)** | Models that synthesize new text, code, images, audio, or video | Newly generated multimodal artifacts | Meeting summaries, code completion, synthetic media |
| **Large Language Model (LLM)** | Neural language model pre-trained at scale over token sequences (including reasoning models) | Text, structured JSON, or tool-call arguments | Open-ended Q&A, structured extraction, multi-step coding |
| **Agent** | System that maintains task state, selects tools dynamically, and iterates on environment feedback | Execution trace, state mutations, task deliverables | Autonomous incident triage, repo-level bug fixing with tests |

### Three Misconceptions to Drop Immediately

1. **AI is not deterministic automation**: A cron job archiving logs to object storage at 9:00 AM every day is **deterministic automation**. Given the same input, it follows the exact same code path with zero probabilistic inference—making it cheap, fast, and hallucination-free. Calling it AI adds confusion, not value.
2. **A chat box is not an agent**: Asking an LLM a question—or even running a fixed pipeline that always fetches five search snippets and asks an LLM to summarize them—is an **augmented single LLM call** or a **fixed workflow**. You enter true agent territory only when the system inspects unexpected tool outputs at runtime and dynamically decides whether to retry, switch tools, inspect another file, or stop.
3. **A model is not a product system**: Two teams can call the exact same frontier model endpoint and ship completely different reliability profiles depending on retrieval cleanliness, schema validation, permission enforcement, and human review.

## Engineering Practice: The Four-Question Triage Heuristic

Before debating frameworks or model providers, run every requirement through four concrete questions. Consider **enterprise customer email triage**:

```python
from dataclasses import dataclass
from typing import Literal

SystemShape = Literal["rule", "classic_ml", "single_llm", "workflow", "agent"]


@dataclass(frozen=True)
class TaskProfile:
    deterministic_rule_possible: bool
    needs_tabular_pattern_learning: bool
    needs_open_language_understanding: bool
    steps_depend_on_runtime_feedback: bool


def recommend_system_shape(profile: TaskProfile) -> SystemShape:
    """Return the simplest architecture that satisfies the requirement without excess autonomy."""
    if profile.deterministic_rule_possible:
        return "rule"
    if profile.needs_tabular_pattern_learning and not profile.needs_open_language_understanding:
        return "classic_ml"
    if not profile.steps_depend_on_runtime_feedback:
        # When steps are enumerable ahead of time (parse -> extract -> lookup -> review), use a workflow
        return "workflow" if profile.needs_tabular_pattern_learning else "single_llm"
    return "agent"
```

Walking through the four questions maps each sub-problem cleanly:

1. **Can stable deterministic rules compute the exact output?** Example: archiving emails from `vip-partner.com` with attachments over 10 MB into a designated queue → **Plain deterministic code**.
2. **Do you need to learn numerical/classification boundaries from historical tabular records?** Example: predicting refund fraud probability from account age, chargeback history, and request frequency → **Classic ML** (such as gradient-boosted trees: millisecond latency, negligible cost, straightforward feature attribution).
3. **Do you need open-ended natural language understanding, field extraction, or draft writing?** Example: condensing an angry three-paragraph email into three key issues and an order-ID draft → **Single LLM call** (or a **fixed workflow** paired with schema validation).
4. **Do downstream steps depend on unpredictable runtime observations?** Example: reading a vague bug report, inspecting order and carrier APIs, branching to a separate customs lookup if delayed, and drafting a compensation proposal that pauses for human approval before refunding → **Guarded Agent**.

## Engineering Tradeoffs and Common Pitfalls

| Pitfall | Real Production Cost | Better Engineering Practice |
| --- | --- | --- |
| "Using an agent everywhere is more modern" | 3–10x latency, unpredictable token bills, non-deterministic failures, wider attack surface | Climb the ladder conservatively: Rules → Classic ML → Single LLM → Fixed Workflow → Guarded Agent |
| "Shipping an AI feature is the acceptance criterion" | Teams optimize for flashy demos while ignoring error rates and human rework | Define observable business outcomes (e.g., missed high-priority emails < 1%, 100% human approval on refunds) |
| "Multimodal models understand the world like people" | Engineers relax downstream checks on vision or audio outputs | Treat multimodal outputs as probabilistic signals subject to explicit validation boundaries |
| "Picking a provider locks in the architecture" | Frontier models turn over every 6 months; tight coupling makes migration painful | Abstract inference behind thin adapters and anchor upgrades on independent regression suites |

## Practice and Self-Check

Answer each question with your own engineering reasoning before expanding the reference explanation.

1. Are Machine Learning (ML) and Deep Learning (DL) sibling fields or nested? Why do many production fraud and risk systems still favor classic ML over LLMs on tabular data?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **Relationship**: Deep Learning is a subset of Machine Learning (nested), specifically referring to multi-layer neural networks that learn hierarchical representations.
- **Engineering rationale**: On structured tabular features (transaction amount, velocity counters, device fingerprints), classic gradient-boosted trees (such as LightGBM or XGBoost) deliver millisecond latency, tiny compute cost, deterministic reproducibility, and strong numerical boundary modeling—without prompt-injection risk or token billing variance.
</details>

2. Why is a model not equivalent to an AI system? If a customer support assistant promises a refund policy the company does not offer, which non-model components could be responsible?
<details>
<summary>Show Reference Answer & Explanation</summary>

- A model only performs probabilistic inference over its input; the complete system includes retrieval stores, context assembly, business rule checks, tool authorization, UI presentation, and human approval gates.
- Non-model root causes often include stale policy documents still indexed in the knowledge base, missing deterministic guards on financial commitments, or a UI that auto-sends unverified drafts straight to customers.
</details>

3. Is a Q&A app that always runs one search API query and feeds the top 5 snippets into an LLM for summarization an Agent? Why or why not?
<details>
<summary>Show Reference Answer & Explanation</summary>

- In engineering terms, that is a **fixed workflow (a standard RAG pipeline)**, not a true agent.
- The control flow graph is hard-coded (search → stitch → summarize); the model does not dynamically choose whether to search, switch tools, refine queries after inspecting weak results, or decide when to stop. Labeling it accurately as a fixed workflow prevents unnecessary agent-runtime complexity.
</details>

4. A team proposes using an LLM to normalize date formats in daily CSV financial reports to ISO-8601 and verify column totals. Give a concise engineering argument against this design.
<details>
<summary>Show Reference Answer & Explanation</summary>

- The task has fully deterministic rules and zero tolerance for arithmetic error.
- Standard Python parsing and `Decimal` summation run in milliseconds at near-zero cost, are 100% reproducible, and can be exhaustively unit-tested. Routing it through an LLM adds arithmetic hallucination risk, format drift, data exposure, and recurring API spend for zero upside.
</details>

## Next Steps and Related Courses

- Go deeper into ML mechanics and neural architectures in [[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]] and [[deep-learning-and-transformers/00-index|Deep Learning and Transformer Architecture]].
- Explore vision, speech, and real-time systems in [[multimodal-and-realtime-agents/00-index|Multimodal and Real-Time Voice Agents]].
- Compare deterministic orchestration and dynamic agent loops in [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]] and [[agent-core/00-index|Agent Core Runtime]].
- Continue to [[ai-foundations/01-concept-map/02-data-model-training-and-inference|02 Data, Models, Training, and Inference]] to trace where model capabilities come from and separate weight updates from context adaptation.

## References

- [OECD: What is AI? Updated Definition of an AI System](https://oecd.ai/en/wonk/definition)
- [OECD: Explanatory Memorandum on the Updated OECD Definition of an AI System](https://oecd.ai/en/ai-publications/explanatory-memorandum-on-the-updated-oecd-definition-of-an-ai-system)
- [NIST: Artificial Intelligence Risk Management Framework (AI RMF 1.0)](https://doi.org/10.6028/NIST.AI.100-1)
- [Anthropic: Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
