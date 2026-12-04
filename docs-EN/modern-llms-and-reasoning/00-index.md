---
title: "Modern LLMs, Reasoning Models, and Selection"
tags:
  - AI-Agent-Engineer
  - llm
  - reasoning-models
  - model-selection
  - learning-path
aliases:
  - LLM Model Selection
  - Reasoning Models and Selection
difficulty: intermediate
estimated_hours: "10-14"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: llm-model-selection
ai_learning_domain: llm-and-context
ai_learning_catalog_order: 1100
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 200
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 200
ai_learning_track_rag_kind: core
ai_learning_track_agent_platform_order: 200
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 200
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: 现代LLM与推理模型/00-目录.md
translation_source_hash: 1a1bdbce6b47c13842912598d005db187f3fd64cd2368c216c9e216fad924c58
translation_route: zh-CN/现代LLM与推理模型/00-目录
translation_default_route: zh-CN/现代LLM与推理模型/00-目录
---

# Modern LLMs, Reasoning Models, and Selection

> [!abstract] Core Mental Model
> - **Model selection is a constrained multi-objective engineering decision, never leaderboard copying**: Translate task requirements, compliance boundaries, and runtime SLAs into pass/fail hard gates first, run multi-trial evaluations inside one shared harness, and choose on the Pareto frontier.
> - **Test-time compute expands "picking a model" into "picking a model + thinking budget + routing policy"**: Reasoning models (OpenAI o-series / Claude Extended Thinking / Gemini Thinking / DeepSeek-R1) trade extra output-priced thinking tokens and latency for complex logic accuracy—making **Cascade / Model Routing** beat any single standalone model in production.
> - **Advertised specs ≠ effective task performance**: Marketing claims like "1M context," "Structured Outputs," or "Tool Calling" only justify shortlisting a candidate; private multi-hop long-context slices, cross-field validators, and multi-turn tool harnesses provide the real verdict.

## Course Positioning and Dynamic Boundaries

In 2026, model catalogs, pricing, rate limits, reasoning-effort tiers, context limits, and retirement dates change every month. This course deliberately **maintains zero static model rankings**; instead, it gives you a **durable, auditable selection methodology** that stays sharp no matter which model launches next week.

> [!info] Dynamic Fact Verification Reminder (2026-12-04)
> Before signing off on any production model choice, re-verify official provider model catalogs, model cards, data-retention/training terms (such as Zero Data Retention), and deprecation dates on decision day—recording the evidence URI, owner, check date, and expiry date inside a versioned decision record. Pin immutable snapshot IDs in production rather than floating `latest` or preview aliases.

## Evidence Flow from Shortlist to Rollback-Safe Launch

```mermaid
flowchart LR
    A["1. Task Capability Contract & Baseline"] --> B["2. Candidate Discovery (Fast / Reasoning / Self-Hosted)"]
    B --> C["3. Evidence Integrity & Hard Gates (Privacy / License / Capability)"]
    C -->|"FAIL or BLOCKED"| X["Eliminate, gather missing proof, or log formal exception"]
    C -->|"PASS"| D["4. Shared-Harness Multi-Trial Eval (Thinking budgets & context buckets)"]
    D --> E["5. Failure Breakdown, Tail Latency & True Token Economics"]
    E --> F["6. Pareto Frontier, Cascade Routing & Weight Sensitivity"]
    F --> G["7. Auditable Decision Record & Release Guards (Monitor / Rollback)"]
```

Arrows capture **evidence dependencies**, not a one-shot waterfall: whenever traffic shifts, a provider announces a retirement, pricing drops sharply, or a strong open-weights reasoning model arrives, re-run cleanly from the affected upstream stage.

## Course Structure and Recommended Sequence

Eight lessons spanning roughly **10–14 hours** (50–65 minutes for Lessons 1–7, plus 2–3 hours for the offline scorecard capstone and debrief):

| Order | Lesson | Core Focus & Tangible Artifact | Est. Time |
| --- | --- | --- | --- |
| 1 | [[modern-llms-and-reasoning/01-capability-contract-and-selection-object\|01 Capability Contract and Selection Object]] | Turn "pick a strong LLM" into an auditable `decision brief`, change unit, and 2026 model taxonomy | 50 min |
| 2 | [[modern-llms-and-reasoning/02-reasoning-effective-context-and-structured-output\|02 Reasoning, Effective Context, and Structured Output]] | Master reasoning models & test-time compute, thinking-budget economics, effective vs. advertised context, and constrained decoding | 65 min |
| 3 | [[modern-llms-and-reasoning/03-tool-support-and-agent-runtime-compatibility\|03 Tool Support and Agent Runtime Compatibility]] | Audit 4 layers of tool support, interleaved thinking + tool use, and deterministic fake-tool harnesses | 55 min |
| 4 | [[modern-llms-and-reasoning/04-multimodal-embedding-and-specialized-models\|04 Multimodal, Embedding, and Specialized Models]] | Compare layout parsers vs. VLMs, native speech-to-speech vs. cascades, and private RAG embedding evals | 55 min |
| 5 | [[modern-llms-and-reasoning/05-hard-gates-privacy-and-deployment-boundaries\|05 Hard Gates, Privacy, and Deployment Boundaries]] | Enforce non-compensatory gates, ZDR/residency/self-hosted TCO, and `verified/blocked/expired` evidence schemas | 55 min |
| 6 | [[modern-llms-and-reasoning/06-task-level-multi-trial-evaluation\|06 Task-Level Multi-Trial Evaluation]] | Track globally unique `trial_id`s, Pass@k vs. Pass^k consistency, and honest small-sample quantiles | 55 min |
| 7 | [[modern-llms-and-reasoning/07-pareto-trade-offs-and-sensitivity-analysis\|07 Pareto Trade-Offs and Sensitivity Analysis]] | Prune dominated options, avoid min-max rank reversal, test declared weights, and beat standalone curves via **Cascade Routing** | 60 min |
| 8 | [[modern-llms-and-reasoning/08-project-auditable-model-selection-scorecard\|08 Project: Auditable Model-Selection Scorecard]] | Run the zero-dependency offline scorecard CLI and all 20 unit tests (including `-O` mode) | 90 min |

## Companion Offline Scorecard and One-Command Verification

The offline companion project lives in `content/example-resources/en/modern-llms-and-reasoning/examples/`:
- Scorecard CLI: [[modern-llms-and-reasoning/examples/model_selection_scorecard.py|model_selection_scorecard.py]]
- Anonymous fixture: [[modern-llms-and-reasoning/examples/model_candidates.json|model_candidates.json]]
- 20 unit tests: [[modern-llms-and-reasoning/examples/test_model_selection_scorecard.py|test_model_selection_scorecard.py]]

Verify directly from the repository root (zero API keys, zero `.pyc` artifacts):

```bash
# macOS / Linux (Bash)
python3 -B -W error "content/example-resources/en/modern-llms-and-reasoning/examples/test_model_selection_scorecard.py"
python3 -B "content/example-resources/en/modern-llms-and-reasoning/examples/model_selection_scorecard.py" \
  --fixture "content/example-resources/en/modern-llms-and-reasoning/examples/model_candidates.json"
```

```powershell
# Windows (PowerShell 7)
python -B -W error "content/example-resources/en/modern-llms-and-reasoning/examples/test_model_selection_scorecard.py"
python -B "content/example-resources/en/modern-llms-and-reasoning/examples/model_selection_scorecard.py" `
  --fixture "content/example-resources/en/modern-llms-and-reasoning/examples/model_candidates.json"
```

## Mastery Criteria

- [ ] Produce five versioned selection artifacts (`task contract`, `candidate evidence`, `eval protocol`, `decision report`, `release guard`) for any real model decision.
- [ ] Calculate true reasoning-model unit economics (including output-priced hidden thinking tokens) and prevent overthinking waste on simple tasks.
- [ ] Design length-, position-, multi-hop-, and conflict-bucketed effective-context tests rather than trusting advertised 1M-token claims.
- [ ] Separate syntactic schema validity, cross-field business semantics, and deterministic tool authorization.
- [ ] Compute Pareto frontiers after hard-gate filtering, expose preference sensitivity, and design cost-saving Cascade / Model Routing.
- [ ] Run all 20 offline tests (including `-O` optimization mode) and explain why `blocked`/`expired` differs from `malformed` inputs.

## Bridges to Related Courses

| Related Course | Shared Engineering Boundary |
| --- | --- |
| [[deep-learning-and-transformers/00-index\|Deep Learning and Transformer Architecture]], [[inference-and-local-deployment/00-index\|Inference Engines, Constrained Decoding, and Local Deployment]] | Explain latency, KV caches, quantization, and FSM/CFG structured decoding from inference physics. |
| [[prompt-engineering/00-index\|Prompt Engineering]], [[context-engineering/00-index\|Context Engineering]], [[llm-api-integration/00-index\|LLM API Integration]] | Apply reasoning-model prompting, prefix-stable context caching, and normalized multi-provider adapters. |
| [[knowledge-base-and-retrieval/00-index\|Knowledge Bases, Chunking, and Vector Retrieval]], [[multimodal-and-realtime-agents/00-index\|Multimodal and Real-Time Voice Agents]] | Deepen private retrieval-space evaluation and low-latency multimodal audio/vision pipelines. |
| [[tool-calling/00-index\|Tool Calling and ACI Tool Design]], [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]], [[llmops/00-index\|LLMOps, Release Governance, and FinOps]] | Wire model scorecards into CI regression gates, canary routing, and production FinOps. |
| [[privacy-and-governance/00-index\|Privacy Engineering, Compliance, and AI Governance]] | Audit data residency, ZDR addenda, weight licenses, and time-boxed exceptions. |

## Primary References

- [Stanford CRFM: HELM (Holistic Evaluation of Language Models)](https://crfm.stanford.edu/helm/index.html)
- [Stanford CRFM: HELM Long Context](https://crfm.stanford.edu/helm/long-context/latest/)
- [NIST: Generative Artificial Intelligence Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
- [OpenAI: Reasoning Models Guide](https://developers.openai.com/api/docs/guides/reasoning)
- [Anthropic: Extended Thinking & Model IDs](https://platform.claude.com/docs/en/build-with-claude/extended-thinking)
- [Google AI for Developers: Gemini Models & Thinking](https://ai.google.dev/gemini-api/docs/models)
- [DeepSeek-AI: DeepSeek-R1 Technical Report](https://arxiv.org/abs/2501.12948)
