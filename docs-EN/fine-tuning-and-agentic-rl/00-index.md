---
title: "Model Fine-Tuning and Agentic RL (SFT / DPO / GRPO)"
tags:
  - ai-agent-engineer
  - learning-path
  - fine-tuning
  - sft
  - lora
  - dpo
  - agentic-rl
  - grpo
  - rlvr
content_origin: original
content_status: validated
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: fine-tuning-and-agentic-rl
ai_learning_domain: frameworks-and-adaptation
ai_learning_catalog_order: 6200
ai_learning_hard_prerequisites:
  - evaluation
ai_learning_track_agent_platform_order: 620
ai_learning_track_agent_platform_kind: optional
difficulty: advanced
estimated_hours: "14-18"
lang: en
translation_key: 模型微调与Agentic RL/00-目录.md
translation_source_hash: 3fbb6d3fcc01e984babef7858b0183ca0b5a164ddfb7532ef41f476a224fc582
translation_route: zh-CN/模型微调与Agentic-RL/00-目录
translation_default_route: zh-CN/模型微调与Agentic-RL/00-目录
---

# Model Fine-Tuning and Agentic RL (SFT / DPO / GRPO)

> [!abstract] Core Mental Model
> - **Fine-tuning reshapes behavior and decision policies—it is not a database for static facts**: Roughly 90% of teams considering fine-tuning get faster, cheaper wins from better prompting, RAG, model routing, or constrained decoding. Post-training pays off for high-volume domain tool protocols, distilling frontier behavior into smaller low-latency weights, strict formatting/privacy constraints, and multi-turn interaction policies.
> - **Trajectory data quality sets the ceiling for SFT; verifier integrity sets the ceiling for RLVR**: Modern 2026 agent post-training has moved beyond single-turn Q&A corpora to **multi-turn error-recovery trajectory distillation (SFT)** paired with **Reinforcement Learning with Verifiable Rewards (RLVR / GRPO)**.
> - **From RLHF to DPO to GRPO/RLVR**: Unit tests, SQL execution results, JSON schema validators, and symbolic checkers supply objective, scalable programmatic rewards—teaching agents to plan, backtrack, and recover from tool failures inside sandboxes without relying on fragile neural reward models.
> - **Never ship fine-tuned weights without an anti-forgetting regression suite**: Boosting a 8B or 32B model by 15 points on a target benchmark is easy; verifying you did not silently break general instruction following, safety refusals, or out-of-distribution tool use is what separates production ML engineering from demos.

## Why This Flagship Course Exists

For years, application engineers treated post-training either as an untouchable research black box or as a silver bullet for hallucinations. By 2026, two shifts brought post-training squarely into the production agent engineer's toolkit:
1. **Distillation and small-model economics**: Running frontier APIs across 50 million monthly support triages, code edits, or structured tool calls destroys unit economics and P95 latency. Distilling verified frontier trajectories into 7B–32B open weights—served via [[inference-and-local-deployment/00-index|vLLM or SGLang]]—routinely cuts cost by an order of magnitude while retaining 95%+ task accuracy.
2. **DeepSeek-R1 and accessible Agentic RLVR**: Critic-free group-relative algorithms like GRPO paired with deterministic verifiers (compilers, test suites, deterministic tool sandboxes) let product teams directly optimize multi-turn task completion rates on practical GPU budgets.

This course walks the full engineering pipeline: **ROI decision gates → Agent trajectory data engineering → SFT / LoRA / QLoRA → DPO / KTO preference alignment → GRPO / RLVR sandbox training → Reward hacking defenses & regression evals → Capstone verifier and filtering pipeline.**

## Course Architecture Overview

```mermaid
flowchart TD
    L1["L01: ROI Boundaries (Prompt / RAG / Routing vs. Post-Training)"] --> L2["L02: Agent Trajectory Data Engineering (Distillation / Recovery / Hygiene)"]
    L2 --> L3["L03: SFT & PEFT (LoRA / QLoRA / Hyperparameters / Anti-Forgetting)"]
    L3 --> L4["L04: Preference Alignment (RLHF / DPO / KTO / Multi-Turn Preferences)"]
    L3 --> L5["L05: Agentic RL & Verifiable Rewards (RLVR / GRPO / Code & Tool Envs)"]
    L4 --> L6["L06: Reward Hacking, Over-Optimization & Full Regression Evals"]
    L5 --> L6
    L6 --> L7["L07: Capstone Lab — RLVR Verifier Reward & Trajectory Pipeline"]
```

## Learning Path and Syllabus

| Lesson | Topic | Core Engineering Problem Solved | Est. Time |
| --- | --- | --- | --- |
| 01 | [[fine-tuning-and-agentic-rl/01-when-to-fine-tune-roi-boundaries\|When Fine-Tuning Pays Off: Prompt, RAG, Routing, and Post-Training ROI]] | Apply the four-rung adaptation ladder and break-even cost math before burning GPU hours | 30 min |
| 02 | [[fine-tuning-and-agentic-rl/02-agent-trajectory-data-engineering\|Agent Trajectory Data Engineering: Distillation, Recovery, and Hygiene]] | Build assistant-only loss masks, rejection sampling, multi-turn recovery traces, and decontamination | 40 min |
| 03 | [[fine-tuning-and-agentic-rl/03-sft-and-parameter-efficient-adaptation\|Supervised Fine-Tuning and PEFT: LoRA, QLoRA, and Anti-Forgetting]] | Master low-rank adaptation math, rank $r$/LR/target-module choices, VRAM sizing, and replay mixes | 40 min |
| 04 | [[fine-tuning-and-agentic-rl/04-preference-alignment-and-offline-optimization\|Preference Alignment and Offline Optimization: RLHF, DPO, and KTO]] | Contrast PPO, DPO, and KTO losses, construct preference pairs, fight length bias, and assign multi-turn credit | 40 min |
| 05 | [[fine-tuning-and-agentic-rl/05-agentic-rl-and-verifiable-rewards\|Agentic RL and Verifiable Rewards (RLVR / GRPO): From DeepSeek-R1 to Tools]] | Dissect GRPO group-relative advantages, critic elimination, multi-turn sandbox rollouts, and SFT cold starts | 45 min |
| 06 | [[fine-tuning-and-agentic-rl/06-reward-hacking-and-post-training-regression-evals\|Reward Hacking, Over-Optimization, and Regression Evals]] | Catch test cheating, format gaming, and KL drift with a 3D release gate (task, general, safety) | 35 min |
| 07 | [[fine-tuning-and-agentic-rl/07-capstone-rlvr-verifier-and-trajectory-pipeline\|Capstone Lab: RLVR Verifier Reward and Trajectory Filtering Pipeline]] | Implement anti-hacking composite RLVR verifiers, GRPO group advantage math, and trajectory curation code | 55 min |

## Prerequisites and Connected Courses

- **Hard prerequisite**: [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]] (fine-tuning without a locked eval baseline is flying blind).
- **Recommended prerequisites**: [[deep-learning-and-transformers/00-index|Deep Learning and Transformer Architecture]], [[synthetic-data-and-flywheel/00-index|Synthetic Data and Production Data Flywheels]], and [[tool-calling/00-index|Tool Calling and ACI Tool Design]].
- **Where to go next**:
  - Once you have a validated LoRA adapter or merged checkpoint, proceed to [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]] for multi-LoRA serving, FP8/AWQ quantization, and grammar-constrained decoding in vLLM/SGLang.
  - For code and environment RL rollouts, pair with [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]] and [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]].

## Mastery Checklist

After completing this course, you should be able to:

- [ ] Compute a quantitative break-even ROI comparing frontier APIs, tiered routing, and self-hosted fine-tuned small models for any real workload.
- [ ] Write a multi-turn tool-calling SFT formatter that masks `user` and `tool` tokens with `-100` and explain why computing loss on tool observations corrupts training.
- [ ] Estimate VRAM footprints for full SFT, LoRA, and QLoRA across 8B–70B models and select defensible values for `r`, `alpha`, `target_modules`, and replay ratios.
- [ ] Contrast PPO, DPO, KTO, and GRPO (RLVR) across objectives, data requirements, and production tradeoffs.
- [ ] Design anti-reward-hacking programmatic verifiers for tool/code tasks and gate every trained checkpoint with task, anti-forgetting, and safety evals.

## Back to Main Roadmap

- [[all-of-ai|Return to the AI Agent Engineer Main Roadmap]]
