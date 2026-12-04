---
title: "Prompt Engineering"
tags:
  - AI-Agent-Engineer
  - prompt-engineering
  - learning-path
aliases:
  - Prompt Engineering Index
  - Prompt Engineering Roadmap
difficulty: intermediate
estimated_hours: "8-12"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: prompt-engineering
ai_learning_domain: llm-and-context
ai_learning_catalog_order: 1200
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 220
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 220
ai_learning_track_rag_kind: core
ai_learning_track_agent_platform_order: 220
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 220
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: 提示词工程/00-目录.md
translation_source_hash: f27dbbd53b3e2574c383bbd37f5e12b71a68ec7cb121d4edbced4ed281a2d60c
translation_route: zh-CN/提示词工程/00-目录
translation_default_route: zh-CN/提示词工程/00-目录
---

# Prompt Engineering

> [!abstract] Core Mental Model
> - **A prompt is a testable software input contract, never a magic incantation**: Spell out the goal, untrusted input boundaries, output schema, abstention/null policy, and acceptance rubric—then iterate using versioned fixtures and content hashes.
> - **Reasoning models flipped prompting fundamentals in 2026**: For modern reasoning models (OpenAI o-series / Claude Extended Thinking / Gemini Thinking / DeepSeek-R1), lead with **Goal + Hard Constraints + Acceptance Rubric**, dropping legacy Chain-of-Thought micromanagement ("think step by step...").
> - **Prompts are never a security firewall or permission layer**: Delimiters, XML tags, and message roles supply structural hints only; true protection against direct and indirect prompt injection comes from least privilege, deterministic code validation, constrained decoding, and human confirmation.

## Course Positioning and Dynamic Boundaries

Prompt Engineering bridges [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]] and [[context-engineering/00-index|Context Engineering]]: once you pick the right model family and thinking tier, this course teaches how to express business intent as an **executable, verifiable, version-controlled contract**, before scaling up to multi-source evidence, GSSC context pipelines, and KV-cache prefix management.

```mermaid
flowchart LR
    M["Modern LLMs & Reasoning (Model & Thinking Tier)"] --> P1["01 Task Contracts & Reasoning Prompt Shift"]
    P1 --> P2["02 Zero-Shot, Boundary Examples & Counterexamples"]
    P2 --> P3["03 Constrained Structured Outputs & 4-Layer Checks"]
    P3 --> P4["04 Prompt-as-Code Templates & Versioning"]
    P4 --> P5["05 Eval-Driven Single-Variable Iteration"]
    P5 --> P6["06 Prompt Injection & Trust Boundaries"]
    P6 --> P7["07 Offline Prompt Lab & 19 Unit Tests"]
    P7 --> CTX["Context Engineering / LLM APIs / Tool Calling"]
```

> [!info] Durable Engineering Principles vs. Evolving Provider Details (Checked 2026-12-04)
> This curriculum separates durable methods (task contracts, instruction/data separation, schema + semantic validation, Git versioning, leak-free regression evals) from provider-specific surface area (`developer` vs. `system` roles, supported JSON Schema subsets, thinking-block round-trips). Always verify current provider docs and test against your private regression set before shipping.

## Course Structure and Recommended Sequence

Seven focused lessons totaling roughly **8–12 hours**:

| Order | Lesson | Core Focus & Engineering Outcome | Est. Time |
| --- | --- | --- | --- |
| 1 | [[prompt-engineering/01-task-definition-instruction-hierarchy-and-boundaries\|01 Task Definition, Instruction Hierarchy, and Boundaries]] | Five-part task specs, instruction hierarchy, and the **2026 reasoning-model goal/rubric-first paradigm shift** | 55 min |
| 2 | [[prompt-engineering/02-zero-shot-examples-and-counterexamples\|02 Zero-Shot, Examples, and Counterexamples]] | Zero-shot baselines vs. 4-quadrant boundary few-shot, reasoning-model nuances, and schema alignment | 50 min |
| 3 | [[prompt-engineering/03-structured-output-and-contracts\|03 Structured Output and Contracts]] | Constrained decoding vs. legacy JSON mode, JSON Schema 2020-12, and four-layer verification | 55 min |
| 4 | [[prompt-engineering/04-templates-variables-and-version-management\|04 Templates, Variables, and Version Management]] | Prompt-as-Code in Git, SHA-256 asset digests, safe rendering, and cache-friendly prefix ordering | 50 min |
| 5 | [[prompt-engineering/05-evaluation-driven-iteration\|05 Evaluation-Driven Iteration]] | Dev/regression/holdout split, single-variable diffs, high-risk slice gates, and calibrated LLM judges | 55 min |
| 6 | [[prompt-engineering/06-prompt-injection-and-trust-boundaries\|06 Prompt Injection and Trust Boundaries]] | Direct & indirect injection mechanics, six-layer defense in depth, and `send_email` secure refactoring | 55 min |
| 7 | [[prompt-engineering/07-prompt-experiment-project-and-self-check\|07 Prompt Experiment Project and Self-Check]] | Run the zero-dependency offline classification lab, all 19 unit tests (normal & `-O`), and debrief check | 75 min |

## Companion Offline Lab and One-Command Verification

The runnable offline lab lives in `content/example-resources/en/prompt-engineering/examples/`:
- Runner & validator: [[prompt-engineering/examples/prompt_lab.py|prompt_lab.py]]
- 12 versioned multi-slice cases: [[prompt-engineering/examples/cases.json|cases.json]]
- Response schema: [[prompt-engineering/examples/response.schema.json|response.schema.json]]
- 19 unit tests: [[prompt-engineering/examples/test_prompt_lab.py|test_prompt_lab.py]]

Verify directly from the repository root (zero API keys, zero third-party deps):

```bash
# macOS / Linux (Bash)
python3 -B -W error -m unittest discover \
  -s "content/example-resources/en/prompt-engineering/examples" \
  -p "test_prompt_lab.py" -v
python3 -B "content/example-resources/en/prompt-engineering/examples/prompt_lab.py"
```

```powershell
# Windows (PowerShell 7)
python -B -W error -m unittest discover `
  -s "content/example-resources/en/prompt-engineering/examples" `
  -p "test_prompt_lab.py" -v
python -B "content/example-resources/en/prompt-engineering/examples/prompt_lab.py"
```

## Mastery Criteria

- [ ] Rewrite ambiguous asks into testable contracts specifying inputs, outputs, null/abstention rules, and acceptance criteria.
- [ ] Adapt prompting cleanly between reasoning models (goal & rubric first) and compact fast models (explicit steps & boundary examples).
- [ ] Separate constrained decoding (Structured Outputs), JSON mode, business semantic validation, and deterministic action authorization.
- [ ] Version prompts, schemas, and eval sets together in Git with SHA-256 digests blocking silent drift.
- [ ] Run single-variable hypothesis iterations gated by per-case diffs and zero high-risk regressions.
- [ ] Design six-layer prompt-injection defense assuming the model can be tricked at any time.
- [ ] Pass all 19 offline tests (normal and `-O` mode) and verify exit codes `0`, `1`, and `2`.

## Bridges to Related Courses

| Related Course | Shared Boundary |
| --- | --- |
| [[modern-llms-and-reasoning/00-index\|Modern LLMs, Reasoning Models, and Selection]] | Prompts never compensate for failed hard capability or privacy gates; pick the model tier first. |
| [[context-engineering/00-index\|Context Engineering]] | Prompts define *what to do and the output schema*; context engineering governs *what evidence enters, ordering, and KV caching*. |
| [[llm-api-integration/00-index\|LLM API Integration]] | Maps roles, structured output params, timeouts, retries, streaming, and usage metrics across providers. |
| [[rag/00-index\|Reranking, Agentic RAG, and GraphRAG]], [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]] | Supplies provenance-tracked evidence and large-scale automated regression gates. |
| [[tool-calling/00-index\|Tool Calling and ACI Tool Design]], [[ai-safety/00-index\|Agent Security, Red-Teaming, and Defense in Depth]] | Wires validated proposals into least-privilege tool executors and system-level injection controls. |

## Primary References

- [OpenAI: Prompt Engineering & Reasoning Prompting Guide](https://developers.openai.com/api/docs/guides/prompt-engineering)
- [OpenAI: Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)
- [Anthropic: Prompt Engineering Overview](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview)
- [Anthropic: Mitigate Jailbreaks and Prompt Injections](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks)
- [Google AI for Developers: Prompt Design Strategies](https://ai.google.dev/gemini-api/docs/prompting-strategies)
- [JSON Schema Draft 2020-12 Documentation](https://json-schema.org/specification)
- [Perez & Ribeiro: Ignore Previous Prompt: Attack Techniques For Language Models](https://arxiv.org/abs/2211.09527)
