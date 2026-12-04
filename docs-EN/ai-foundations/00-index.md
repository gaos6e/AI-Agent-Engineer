---
title: "AI Foundations"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - learning-path
aliases:
  - AI Foundations Index
  - AI Engineering Map
difficulty: beginner
estimated_hours: "6-8"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: ai-foundations
ai_learning_domain: foundations
ai_learning_catalog_order: 100
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 100
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 100
ai_learning_track_rag_kind: core
ai_learning_track_agent_platform_order: 100
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 100
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: AI基础认知/00-目录.md
translation_source_hash: 7d77fe8ecee4f2de95beca15d7e8f33ee46cb57cb656e1220b3198c37d9c7f9f
translation_route: zh-CN/AI基础认知/00-目录
translation_default_route: zh-CN/AI基础认知/00-目录
---

# AI Foundations

> [!abstract] Core Mental Model
> - **A model is not a system**: Model weights are just a probabilistic inference engine; what determines product reliability and safety is the surrounding data pipeline, context assembly, deterministic validation, tool permissions, observability, and human approval.
> - **Prefer rules over LLMs and fixed workflows over autonomous agents**: Higher autonomy scales debugging cost, tail latency, token spend, and attack surface nonlinearly. Introduce dynamic agent loops only when the next step genuinely depends on runtime feedback.
> - **Fluency is not accuracy, and a working demo is not production readiness**: Engineering sign-off must rest on leak-free holdout evaluations, risk slices, root-cause attribution, and rollback-ready launch gates.

## Course Positioning and Value

When software engineers transition into AI Agent engineering, they usually fall into one of two opposite traps: either treating an LLM like a natural-language database and delegating authorization and fact-checking to a prompt, or jumping straight into complex multi-agent frameworks before writing down task boundaries, failure modes, and evaluation baselines.

This course requires no advanced math or deep ML background. Its goal is to give you an **engineering-grade mental map of modern AI systems**:

1. **Clear conceptual boundaries**: Understand where AI, Machine Learning (ML), Deep Learning (DL), Large Language Models (LLMs), Reasoning Models, Workflows, and Agents sit, and where each succeeds or breaks.
2. **End-to-end systems intuition**: Trace the full path from data and training/post-training to inference, test-time compute, tool execution, and evaluation feedback—explaining why LLMs hallucinate confidently and why context windows are not permanent memory.
3. **Disciplined architecture choices**: Compare no-AI process fixes, deterministic rules, classic ML, single LLM calls, fixed workflows, and guarded agents so you can ship verifiable, reversible MVPs for real business problems.

## Position in the Curriculum

This course is the first stop on the [[all-of-ai|AI Agent Engineer Main Roadmap]] and the shared core foundation across all four career tracks (Agent Application & Coding, RAG & Knowledge, Agent Platform & Safety, and Multimodal & Real-Time Agents).

```mermaid
flowchart LR
    A["AI Foundations (This Course)"] --> B["Python / Data Contracts / API & Systems"]
    A --> C["Math & ML Intuition / Deep Learning & Transformers"]
    B --> D["Modern LLMs & Reasoning / Prompting / Context Engineering"]
    C --> D
    D --> E["Knowledge Base & RAG / Tool Calling / Agent Core"]
    E --> F["Evaluation / OTel Observability / AI Safety & Governance"]
```

Do not skip this course just because it focuses on architecture and mental models over boilerplate code. If you do not cleanly separate probabilistic inference from deterministic control—and demos from statistical reliability—every downstream RAG or agent system you build will suffer avoidable production incidents.

## Course Structure and Recommended Sequence

The course progresses through **Concept Map → Engineering Decisions → Integrated Project & Self-Check**, taking roughly **6–8 hours** end to end:

| Stage | Lesson | Core Question & Key Takeaway | Est. Time |
| --- | --- | --- | --- |
| 01 Concept Map | [[ai-foundations/01-concept-map/01-ai-map-and-core-terms\|01 AI Map and Core Terms]] | Separate AI, ML, DL, LLM, Workflow, and Agent; diagnose system shape with four questions | 25 min |
| 01 Concept Map | [[ai-foundations/01-concept-map/02-data-model-training-and-inference\|02 Data, Models, Training, and Inference]] | Separate weight updates from context adaptation across pre-training, fine-tuning, RAG, and tools | 30 min |
| 01 Concept Map | [[ai-foundations/01-concept-map/03-generalization-data-splits-and-leakage\|03 Generalization, Data Splits, and Leakage]] | Catch overfitting, temporal/entity/prompt leakage, and distribution shift via risk slicing | 25 min |
| 01 Concept Map | [[ai-foundations/01-concept-map/04-evaluation-evidence-and-feedback-loops\|04 Evaluation Evidence and Feedback Loops]] | Align component, task, and business metrics across unit tests, holdouts, shadow mode, and monitoring | 30 min |
| 01 Concept Map | [[ai-foundations/01-concept-map/05-how-llms-generate-answers\|05 How LLMs Generate Answers]] | Build mechanical intuition for tokenizers, Transformers, context windows, decoding, and reasoning compute | 30 min |
| 01 Concept Map | [[ai-foundations/01-concept-map/06-how-agents-complete-tasks\|06 How Agents Complete Tasks]] | Design the observe-decide-act loop, tool contracts, state/memory separation, and three safety guardrails | 30 min |
| 02 Engineering Decisions | [[ai-foundations/02-engineering-decisions/07-capability-boundaries-and-failure-modes\|07 Capability Boundaries and Failure Modes]] | Turn vague reliability complaints into reproducible failure chains, OWASP risks, and regression tests | 30 min |
| 02 Engineering Decisions | [[ai-foundations/02-engineering-decisions/08-when-to-use-ai-and-system-shape-selection\|08 When to Use AI and System Shape Selection]] | Apply the Autonomy Ladder and Net Value comparison to write auditable architecture decisions | 30 min |
| 02 Engineering Decisions | [[ai-foundations/02-engineering-decisions/09-from-prototype-to-launch-and-exit\|09 From Prototype to Launch and Exit]] | Master the 8-stage lifecycle, Value/Quality/Risk gates, degradation, rollback, and graceful retirement | 30 min |
| 02 Engineering Decisions | [[ai-foundations/02-engineering-decisions/10-responsible-use-and-risk-controls\|10 Responsible Use and Risk Controls]] | Implement data minimization, anti-rubber-stamp human oversight, fairness checks, and risk registers | 30 min |
| 03 Project & Self-Check | [[ai-foundations/03-project-and-self-assessment/11-integrated-project-meeting-action-item-assistant\|11 Project: Meeting Action Item Assistant]] | Deliver a requirement card, trust diagram, strict JSON contract with offset verifier, and 10+ tests | 60 min |
| 03 Project & Self-Check | [[ai-foundations/03-project-and-self-assessment/12-course-wide-self-check-and-mastery\|12 Course-Wide Self-Check and Mastery]] | 32 closed-book transfer questions with collapsible reference explanations | 45 min |

## Hands-On Practice and Mastery Criteria

You can finish this entire course **completely offline without any API keys**. After completing Lesson 10, close the loop with both capstone artifacts:

1. **Integrated Project**: Complete [[ai-foundations/03-project-and-self-assessment/11-integrated-project-meeting-action-item-assistant|Project: Meeting Action Item Assistant]], producing a requirement card, architecture trade-off table, strict JSON schema with exact `evidence_start` / `evidence_end` offset verification, at least 10 tests spanning normal/edge/adversarial paths, and a risk register.
2. **Closed-Book Assessment**: Work through [[ai-foundations/03-project-and-self-assessment/12-course-wide-self-check-and-mastery|Course-Wide Self-Check and Mastery]] and review every gap using the collapsible explanations.

By the end of the course, you should confidently check off every item below:

- [ ] Without notes, distinguish rule automation, classic ML, single LLM calls, fixed workflows, and guarded agents using one business scenario.
- [ ] Explain the boundaries of data, parameters, pre-training, fine-tuning, inference, context, RAG, and tool calling, and spot data or prompt-level leakage.
- [ ] Explain from tokens, attention, decoding, and reasoning compute why LLMs are both versatile and capable of confident errors.
- [ ] Diagram a production agent loop (observe → decide → verify → execute → update state) and explain why a model cannot self-authorize actions.
- [ ] Break down an "AI got it wrong" incident into concrete data, retrieval, prompt, model, tool permission, or vendor-drift failure chains.
- [ ] Evaluate launch readiness through Value, Quality, and Risk gates, and design shadow runs, human approvals, rollback, and retirement triggers.

## Bridges to Downstream Courses

| Follow-Up Course | What This Course Sets Up |
| --- | --- |
| [[python-fundamentals/00-index\|Python Foundations for Agent Engineering]], [[data-contracts-and-structures/00-index\|Data Contracts and Data Structures]], [[api-and-systems-engineering/00-index\|API and Systems Engineering Foundations]] | Turn boundary intuition into type-safe, testable, rate-limited production code. |
| [[math-and-ml-intuition/00-index\|Math and Machine Learning Intuition]], [[deep-learning-and-transformers/00-index\|Deep Learning and Transformer Architecture]] | Go deeper into optimization, generalization error, vector spaces, and Transformer inference physics. |
| [[modern-llms-and-reasoning/00-index\|Modern LLMs, Reasoning Models, and Selection]], [[prompt-engineering/00-index\|Prompt Engineering]], [[context-engineering/00-index\|Context Engineering]] | Upgrade LLM intuition into auditable model scorecards, contract-first prompting, and GSSC context pipelines. |
| [[knowledge-base-and-retrieval/00-index\|Knowledge Bases, Chunking, and Vector Retrieval]], [[rag/00-index\|Reranking, Agentic RAG, and GraphRAG]] | Supply fresh, private, ACL-enforced, citation-verified knowledge at inference time. |
| [[tool-calling/00-index\|Tool Calling and ACI Tool Design]], [[agent-core/00-index\|Agent Core Runtime]], [[agentic-patterns-and-workflows/00-index\|Agentic Design Patterns and Durable Workflows]] | Build deterministic control planes, state machines, checkpoints, and secure tool execution layers. |
| [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]], [[observability-and-monitoring/00-index\|Observability, OTel GenAI Tracing, and Monitoring]] | Operationalize three-tier metrics and feedback loops into CI regression gates and live tracing. |
| [[ai-safety/00-index\|Agent Security, Red-Teaming, and Defense in Depth]], [[privacy-and-governance/00-index\|Privacy Engineering, Compliance, and AI Governance]] | Defend against prompt injection, over-privileged tools, and data leaks under auditable governance. |

## Primary References

- [OECD: Updated OECD Definition of an AI System](https://oecd.ai/en/wonk/definition)
- [NIST: Artificial Intelligence Risk Management Framework (AI RMF 1.0)](https://doi.org/10.6028/NIST.AI.100-1)
- [NIST: Generative Artificial Intelligence Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
- [Anthropic: Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
- [Stanford HAI: AI Index Report](https://hai.stanford.edu/ai-index)
