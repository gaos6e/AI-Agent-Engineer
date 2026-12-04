---
title: "AI Agent Engineer Roadmap"
tags:
  - AI
  - learning
  - roadmap
aliases:
  - AI Agent Engineer Course Map
cssclasses:
  - ai-learning-roadmap
route_checked: 2026-12-04
source_checked: 2026-12-04
content_origin: original
content_status: validated
lang: en
translation_key: All of AI.md
translation_source_hash: 364c5b30a5a535ba67c6b48bcceb296deec18a1004a3b8c775a6648b0f2cd16e
translation_route: zh-CN/All-of-AI
translation_default_route: zh-CN/All-of-AI
site_page: roadmap
---

# AI Agent Engineer Roadmap (v3.0)

This is an engineering **course map for software engineers building production AI agents**, not a linear textbook to read cover to cover. Start by choosing a role track aligned with what you want to ship, backfill missing foundations on demand, and treat **runnable artifacts, automated tests, and explicit engineering tradeoffs** as your mastery criteria.

> [!info] v3.0 Roadmap Status (2026-12-04)
> Fully refactored into **33 100% original bilingual courses** across **8 core knowledge domains** and **4 role tracks** with zero third-party stub pages. New v3.0 tracks add Coding Agents & Harness Engineering, Agent Memory Systems, Reasoning Models & Test-Time Compute, MCP 2026-07-28, A2A v1.0 & AG-UI, Modern 2026 SDK Comparison, Fine-Tuning & Agentic RL (SFT/DPO/GRPO), and Inference Engines & Constrained Decoding. All prerequisites and core closures are verified automatically on every build.

## Course Map (8 Knowledge Domains · 33 Courses)

<!-- AI_LEARNING_CATALOG:START -->
| Knowledge domain | Learning focus |
| --- | --- |
| Engineering & Model Foundations | [[ai-foundations/00-index\|AI Foundations]] · [[python-fundamentals/00-index\|Python Foundations for Agent Engineering]] · [[data-contracts-and-structures/00-index\|Data Contracts and Data Structures]] · [[api-and-systems-engineering/00-index\|API and Systems Engineering Foundations]] · [[math-and-ml-intuition/00-index\|Math and Machine Learning Intuition]] · [[deep-learning-and-transformers/00-index\|Deep Learning and Transformer Architecture]] |
| Models, Prompting, Context & Memory | [[modern-llms-and-reasoning/00-index\|Modern LLMs, Reasoning Models, and Selection]] · [[prompt-engineering/00-index\|Prompt Engineering]] · [[context-engineering/00-index\|Context Engineering]] · [[llm-api-integration/00-index\|LLM API Integration]] · [[agent-memory/00-index\|Agent Memory Systems Learning Path]] |
| Data Engineering & Modern RAG | [[data-and-document-engineering/00-index\|Data Engineering and Document Parsing Learning Path]] · [[knowledge-base-and-retrieval/00-index\|Knowledge Bases, Chunking, and Vector Retrieval Learning Path]] · [[rag/00-index\|Reranking, Agentic RAG, and GraphRAG]] |
| Agent Runtime & Open Protocols | [[tool-calling/00-index\|Tool Calling and ACI Tool Design]] · [[agent-core/00-index\|Agent Core Runtime]] · [[agentic-patterns-and-workflows/00-index\|Agentic Design Patterns and Durable Workflows]] · [[mcp/00-index\|Model Context Protocol (MCP 2026)]] · [[agent-skills/00-index\|Agent Skills and Procedural Knowledge]] · [[multi-agent-and-protocols/00-index\|Multi-Agent Collaboration, A2A, and AG-UI]] |
| Coding, Sandboxes & Multimodal Agents | [[coding-agents-and-harness/00-index\|Coding Agents and Harness Engineering]] · [[environment-agents-and-sandboxes/00-index\|Environment Agents, Sandboxes, and Computer Use]] · [[multimodal-and-realtime-agents/00-index\|Multimodal and Real-Time Voice Agents]] |
| Evaluation, Data Flywheels & LLMOps | [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]] · [[benchmark-design/00-index\|Benchmark Design and Contamination-Resistant Evals]] · [[synthetic-data-and-flywheel/00-index\|Synthetic Data and Production Data Flywheels]] · [[observability-and-monitoring/00-index\|Observability, OTel GenAI Tracing, and Monitoring]] · [[llmops/00-index\|LLMOps, Release Governance, and FinOps]] |
| Frameworks, Post-Training & Inference | [[modern-agent-frameworks/00-index\|Modern Agent Frameworks and SDK Selection]] · [[fine-tuning-and-agentic-rl/00-index\|Model Fine-Tuning and Agentic RL (SFT / DPO / GRPO)]] · [[inference-and-local-deployment/00-index\|Inference Engines, Constrained Decoding, and Local Deployment]] |
| Safety, Privacy & Governance | [[ai-safety/00-index\|Agent Security, Red-Teaming, and Defense in Depth]] · [[privacy-and-governance/00-index\|Privacy Engineering, Compliance, and AI Governance]] |
<!-- AI_LEARNING_CATALOG:END -->

## Four Role-Based Learning Tracks

| Track | Delivery Goal | Mastery Evidence |
| --- | --- | --- |
| **Agent Application & Coding Engineer** | Deliver stateful, approvable, recoverable tool-using and coding agents | Offline & live tests covering permissions, idempotency, checkpoints, TDD verification loops, and red-team safety; clear workflow-vs-agent ADR |
| **RAG & Knowledge Engineer** | Build multimodal, ACL-enforced, citation-grounded hybrid & agentic RAG systems | Layered ingestion, retrieval, reranking, and generation metrics; fault-layer attribution and zero cross-tenant leakage |
| **Agent Platform, Safety & Reliability Engineer** | Operate platforms with OTel GenAI tracing, Pass^k eval gates, sandboxes, and inference engines | Multi-trial reliability stats, rollback-safe release bundles, cost/latency SLOs, and verified OWASP Agentic Top 10 defenses |
| **Multimodal & Real-Time Agent Engineer** | Ship low-latency, interruptible real-time voice and vision agents with async tools | Measured TTFA, barge-in recovery, and multimodal tool accuracy; quantified cascade-vs-realtime tradeoffs |

## Machine-Verified Role Tracks

Generated directly from the 33 course index manifests and verified word-for-word during site builds:

<!-- AI_LEARNING_ROLE_TRACKS:START -->
### Agent Application & Coding Engineer

22 courses: 11 core, 8 recommended, and 3 optional.

| Order | Course | Placement |
| ---: | --- | --- |
| 1 | [[ai-foundations/00-index\|AI Foundations]] | Core |
| 2 | [[python-fundamentals/00-index\|Python Foundations for Agent Engineering]] | Recommended |
| 3 | [[data-contracts-and-structures/00-index\|Data Contracts and Data Structures]] | Recommended |
| 4 | [[api-and-systems-engineering/00-index\|API and Systems Engineering Foundations]] | Recommended |
| 5 | [[modern-llms-and-reasoning/00-index\|Modern LLMs, Reasoning Models, and Selection]] | Core |
| 6 | [[prompt-engineering/00-index\|Prompt Engineering]] | Core |
| 7 | [[context-engineering/00-index\|Context Engineering]] | Core |
| 8 | [[llm-api-integration/00-index\|LLM API Integration]] | Core |
| 9 | [[agent-memory/00-index\|Agent Memory Systems Learning Path]] | Core |
| 10 | [[tool-calling/00-index\|Tool Calling and ACI Tool Design]] | Core |
| 11 | [[agent-core/00-index\|Agent Core Runtime]] | Core |
| 12 | [[agentic-patterns-and-workflows/00-index\|Agentic Design Patterns and Durable Workflows]] | Recommended |
| 13 | [[mcp/00-index\|Model Context Protocol (MCP 2026)]] | Recommended |
| 14 | [[agent-skills/00-index\|Agent Skills and Procedural Knowledge]] | Recommended |
| 15 | [[multi-agent-and-protocols/00-index\|Multi-Agent Collaboration, A2A, and AG-UI]] | Optional |
| 16 | [[coding-agents-and-harness/00-index\|Coding Agents and Harness Engineering]] | Core |
| 17 | [[environment-agents-and-sandboxes/00-index\|Environment Agents, Sandboxes, and Computer Use]] | Optional |
| 18 | [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]] | Core |
| 19 | [[observability-and-monitoring/00-index\|Observability, OTel GenAI Tracing, and Monitoring]] | Recommended |
| 20 | [[llmops/00-index\|LLMOps, Release Governance, and FinOps]] | Optional |
| 21 | [[modern-agent-frameworks/00-index\|Modern Agent Frameworks and SDK Selection]] | Recommended |
| 22 | [[ai-safety/00-index\|Agent Security, Red-Teaming, and Defense in Depth]] | Core |

### RAG & Knowledge Engineer

20 courses: 11 core, 6 recommended, and 3 optional.

| Order | Course | Placement |
| ---: | --- | --- |
| 1 | [[ai-foundations/00-index\|AI Foundations]] | Core |
| 2 | [[python-fundamentals/00-index\|Python Foundations for Agent Engineering]] | Recommended |
| 3 | [[data-contracts-and-structures/00-index\|Data Contracts and Data Structures]] | Core |
| 4 | [[api-and-systems-engineering/00-index\|API and Systems Engineering Foundations]] | Recommended |
| 5 | [[math-and-ml-intuition/00-index\|Math and Machine Learning Intuition]] | Recommended |
| 6 | [[modern-llms-and-reasoning/00-index\|Modern LLMs, Reasoning Models, and Selection]] | Core |
| 7 | [[prompt-engineering/00-index\|Prompt Engineering]] | Core |
| 8 | [[context-engineering/00-index\|Context Engineering]] | Core |
| 9 | [[llm-api-integration/00-index\|LLM API Integration]] | Core |
| 10 | [[agent-memory/00-index\|Agent Memory Systems Learning Path]] | Recommended |
| 11 | [[data-and-document-engineering/00-index\|Data Engineering and Document Parsing Learning Path]] | Core |
| 12 | [[knowledge-base-and-retrieval/00-index\|Knowledge Bases, Chunking, and Vector Retrieval Learning Path]] | Core |
| 13 | [[rag/00-index\|Reranking, Agentic RAG, and GraphRAG]] | Core |
| 14 | [[tool-calling/00-index\|Tool Calling and ACI Tool Design]] | Optional |
| 15 | [[mcp/00-index\|Model Context Protocol (MCP 2026)]] | Optional |
| 16 | [[multimodal-and-realtime-agents/00-index\|Multimodal and Real-Time Voice Agents]] | Optional |
| 17 | [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]] | Core |
| 18 | [[synthetic-data-and-flywheel/00-index\|Synthetic Data and Production Data Flywheels]] | Recommended |
| 19 | [[ai-safety/00-index\|Agent Security, Red-Teaming, and Defense in Depth]] | Core |
| 20 | [[privacy-and-governance/00-index\|Privacy Engineering, Compliance, and AI Governance]] | Recommended |

### Agent Platform, Safety & Reliability Engineer

27 courses: 14 core, 9 recommended, and 4 optional.

| Order | Course | Placement |
| ---: | --- | --- |
| 1 | [[ai-foundations/00-index\|AI Foundations]] | Core |
| 2 | [[python-fundamentals/00-index\|Python Foundations for Agent Engineering]] | Recommended |
| 3 | [[data-contracts-and-structures/00-index\|Data Contracts and Data Structures]] | Recommended |
| 4 | [[api-and-systems-engineering/00-index\|API and Systems Engineering Foundations]] | Recommended |
| 5 | [[deep-learning-and-transformers/00-index\|Deep Learning and Transformer Architecture]] | Recommended |
| 6 | [[modern-llms-and-reasoning/00-index\|Modern LLMs, Reasoning Models, and Selection]] | Core |
| 7 | [[prompt-engineering/00-index\|Prompt Engineering]] | Core |
| 8 | [[context-engineering/00-index\|Context Engineering]] | Core |
| 9 | [[llm-api-integration/00-index\|LLM API Integration]] | Core |
| 10 | [[agent-memory/00-index\|Agent Memory Systems Learning Path]] | Recommended |
| 11 | [[tool-calling/00-index\|Tool Calling and ACI Tool Design]] | Core |
| 12 | [[agent-core/00-index\|Agent Core Runtime]] | Core |
| 13 | [[agentic-patterns-and-workflows/00-index\|Agentic Design Patterns and Durable Workflows]] | Core |
| 14 | [[mcp/00-index\|Model Context Protocol (MCP 2026)]] | Recommended |
| 15 | [[multi-agent-and-protocols/00-index\|Multi-Agent Collaboration, A2A, and AG-UI]] | Recommended |
| 16 | [[coding-agents-and-harness/00-index\|Coding Agents and Harness Engineering]] | Optional |
| 17 | [[environment-agents-and-sandboxes/00-index\|Environment Agents, Sandboxes, and Computer Use]] | Optional |
| 18 | [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]] | Core |
| 19 | [[benchmark-design/00-index\|Benchmark Design and Contamination-Resistant Evals]] | Core |
| 20 | [[synthetic-data-and-flywheel/00-index\|Synthetic Data and Production Data Flywheels]] | Recommended |
| 21 | [[observability-and-monitoring/00-index\|Observability, OTel GenAI Tracing, and Monitoring]] | Core |
| 22 | [[llmops/00-index\|LLMOps, Release Governance, and FinOps]] | Core |
| 23 | [[modern-agent-frameworks/00-index\|Modern Agent Frameworks and SDK Selection]] | Optional |
| 24 | [[fine-tuning-and-agentic-rl/00-index\|Model Fine-Tuning and Agentic RL (SFT / DPO / GRPO)]] | Optional |
| 25 | [[inference-and-local-deployment/00-index\|Inference Engines, Constrained Decoding, and Local Deployment]] | Recommended |
| 26 | [[ai-safety/00-index\|Agent Security, Red-Teaming, and Defense in Depth]] | Core |
| 27 | [[privacy-and-governance/00-index\|Privacy Engineering, Compliance, and AI Governance]] | Core |

### Multimodal & Real-Time Agent Engineer

20 courses: 10 core, 7 recommended, and 3 optional.

| Order | Course | Placement |
| ---: | --- | --- |
| 1 | [[ai-foundations/00-index\|AI Foundations]] | Core |
| 2 | [[python-fundamentals/00-index\|Python Foundations for Agent Engineering]] | Recommended |
| 3 | [[api-and-systems-engineering/00-index\|API and Systems Engineering Foundations]] | Recommended |
| 4 | [[math-and-ml-intuition/00-index\|Math and Machine Learning Intuition]] | Recommended |
| 5 | [[deep-learning-and-transformers/00-index\|Deep Learning and Transformer Architecture]] | Recommended |
| 6 | [[modern-llms-and-reasoning/00-index\|Modern LLMs, Reasoning Models, and Selection]] | Core |
| 7 | [[prompt-engineering/00-index\|Prompt Engineering]] | Core |
| 8 | [[context-engineering/00-index\|Context Engineering]] | Core |
| 9 | [[llm-api-integration/00-index\|LLM API Integration]] | Core |
| 10 | [[agent-memory/00-index\|Agent Memory Systems Learning Path]] | Recommended |
| 11 | [[tool-calling/00-index\|Tool Calling and ACI Tool Design]] | Core |
| 12 | [[agent-core/00-index\|Agent Core Runtime]] | Core |
| 13 | [[multi-agent-and-protocols/00-index\|Multi-Agent Collaboration, A2A, and AG-UI]] | Optional |
| 14 | [[environment-agents-and-sandboxes/00-index\|Environment Agents, Sandboxes, and Computer Use]] | Optional |
| 15 | [[multimodal-and-realtime-agents/00-index\|Multimodal and Real-Time Voice Agents]] | Core |
| 16 | [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]] | Core |
| 17 | [[observability-and-monitoring/00-index\|Observability, OTel GenAI Tracing, and Monitoring]] | Recommended |
| 18 | [[inference-and-local-deployment/00-index\|Inference Engines, Constrained Decoding, and Local Deployment]] | Optional |
| 19 | [[ai-safety/00-index\|Agent Security, Red-Teaming, and Defense in Depth]] | Core |
| 20 | [[privacy-and-governance/00-index\|Privacy Engineering, Compliance, and AI Governance]] | Recommended |
<!-- AI_LEARNING_ROLE_TRACKS:END -->

## Early Safety & Evaluation Milestone

Before letting a model read untrusted external content, call remote MCP servers, or invoke write tools, complete this minimal quality gate:

| Gate | Starting Lessons | Minimum Evidence |
| --- | --- | --- |
| Early Safety | [[ai-safety/01-foundations-and-risks/01-assets-trust-boundaries-and-threat-modeling\|Assets, Trust Boundaries, and Threat Modeling]] → [[ai-safety/01-foundations-and-risks/02-prompt-injection-and-indirect-injection\|Prompt & Indirect Injection]] → [[ai-safety/01-foundations-and-risks/03-tool-overreach-and-data-exfiltration\|Tool Overreach & Exfiltration]] | Threat model marking untrusted inputs, assets, authorization gates, and blast radius |
| Eval Basics | [[evaluation-framework/foundations-and-design/01-evaluation-objectives-and-basic-units\|Evaluation Objectives & Basic Units]] → [[evaluation-framework/foundations-and-design/02-cases-datasets-and-stratification\|Datasets & Stratification]] → [[evaluation-framework/methods-and-quality/03-deterministic-assertions-metrics-and-scoring-rules\|Deterministic Assertions & Scoring]] | Minimal regression eval card with happy-path, edge, and adversarial cases |

## Machine-Verified Hard Prerequisites (DAG)

Only strict whole-course prerequisites appear below; recommended sequences live inside the four role tracks:

```mermaid
flowchart LR
    prompt["Prompt Engineering"] --> ctx["Context Engineering"] --> mem["Agent Memory Systems"]
    dc["Data Contracts & Structures"] --> de["Data & Document Engineering"] --> kb["Knowledge Base & Retrieval"] --> rag["Modern RAG"]
    tc["Tool Calling & ACI"] --> core["Agent Core Runtime"]
    core --> multi["Multi-Agent, A2A & AG-UI"]
    core --> coding["Coding Agents & Harness"]
    core --> env["Environment & Sandboxes"]
    core --> fw["Modern Agent SDKs"]
    llm["Modern LLMs & Reasoning"] --> mm["Multimodal & Realtime Agents"]
    eval["Agent Evaluation"] --> bench["Benchmark Design"]
    eval --> syn["Synthetic Data & Flywheel"]
    eval --> ops["LLMOps & FinOps"]
    eval --> rl["Fine-Tuning & Agentic RL"]
    dl["Deep Learning & Transformers"] --> inf["Inference & Local Serving"]
```

## Pairing Courses with Projects & 18 Landmark Readings

Alongside the 33 formal courses, two standalone libraries deepen hands-on mastery:

1. **Hands-On Projects & Source Studies (3 Libraries)**:
   - **AgentForge Flagship Capstone**: 6 progressive dual-mode milestones (`--mode mock` + `--mode live`) unifying LLM clients, HITL checkpoints, ACL RAG & memory, MCP 2026 server, coding harness, and OTel evals.
   - **Hello-Agents Architectural Study Guide & Companion Lab**: Original 16-chapter map, DIY framework dissection, GSSC context pipeline, and independent dual-mode lab referencing Datawhale's `hello-agents`.
   - **nanobot v0.3.5 Source-Learning Library**: 6-step source-code reading track and installable tool plugin lab.
2. **Landmark Readings (18 Guides)**: Mechanism-first bilingual guides from ReAct, Toolformer, Generative Agents, MemGPT, GraphRAG, DeepSeek-R1, and TAU-bench through MCP, A2A/AG-UI, SWE-agent, Claude Code, and Harness Engineering.

## Mastery Loop

Finish each course with five concrete pieces of evidence:

1. A diagram explaining boundaries, state machines, or data flow;
2. A runnable dual-mode or offline implementation with explicit contracts and error semantics;
3. At least one **expected-failure / adversarial test case** (not only happy paths);
4. Reproducible verification commands and passing test logs;
5. A crisp decision note stating **when NOT to use the technique**.
