---
title: "AgentForge: Progressive End-to-End Dual-Mode AI Agent Capstone"
aliases:
  - AgentForge Overview
  - AgentForge Capstone EN
tags:
  - AgentForge
  - agent-engineering
  - capstone-project
  - progressive-walkthrough
difficulty: intermediate
estimated_minutes: 30
lang: en
translation_key: examples/agentforge/index.md
translation_route: zh-CN/examples/agentforge
translation_default_route: zh-CN/examples/agentforge
site_page: example-library
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
translation_source_hash: 43bc534c1b086c99efca944b492b20697b2bb57adb139c741abb033bc0039072
---

# AgentForge: From Zero-Key Offline Replay to a Production Dual-Mode AI Agent

> [!abstract] Core Mental Model
> - **One deterministic control plane driving a probabilistic model client**: AgentForge keeps state transitions, step budgets, idempotency receipts, approval gates, and external verifiers inside deterministic Python code so the LLM only reasons inside strict engineering boundaries.
> - **Dual-mode execution (`--mode mock` / `--mode live`) makes agents testable**: Offline CI replays full multi-turn trajectories in milliseconds with zero API keys via `ScriptedMockClient`, while live runs plug into any OpenAI-compatible endpoint (OpenAI, DeepSeek, Ollama, OpenRouter) through a standard-library `OpenAICompatibleClient`.
> - **Six progressive milestones on one codebase, not six isolated toys**: Provider resilience, bounded tool runtime, ACL-enforced hybrid RAG and anti-poisoning memory, stateless MCP 2026 with async Tasks, sandboxed coding harness with deterministic verification, and `Pass@k / Pass^k` + OpenTelemetry GenAI tracing all live inside [agentforge_core.py](examples/agentforge_core.py).

## Why Build AgentForge?

Many software engineers study prompting, RAG, tool calling, and MCP individually, yet still feel a glass wall between toy scripts and a production agent they would trust with real traffic. Two structural gaps usually cause that friction:

1. **Isolated demos hide cross-layer failure modes**: Writing a standalone BM25 snippet or a single function-calling script is easy. Putting them inside one runtime exposes the real engineering problems: What happens when a retrieved document contains a prompt injection? If the process crashes mid-write and retries, will it double-deploy or double-charge? What if the model claims "all fixed" while unit tests are still red?
2. **Tight coupling to live APIs turns CI into guesswork**: When every test hits a paid remote endpoint, test suites become slow, flaky, and expensive. Teams stop running regressions and fall back to "chat with it twice before shipping and hope for the best."

**AgentForge** bridges both gaps. Whereas our companion example library (`nanobot`) teaches how to read and extend a real upstream open-source agent runtime, AgentForge is a **first-principles minimal production control plane** (~930 lines of zero-dependency Python 3.12+ standard-library code backed by 9 passing unit and loopback integration tests). Treat it as an engineering workbench: you can step through every single line in a debugger, and every architectural primitive maps directly back to the formal courses in this curriculum.

## End-to-End System Architecture

The diagram below shows how all six milestones compose around `AgentForgeRuntime`:

```mermaid
flowchart TB
    User["User Goal / CLI Entry (--mode mock | live)"] --> Runtime["AgentForgeRuntime (Deterministic Control Plane)"]

    subgraph M1["Milestone 1: Dual-Mode Inference & Ledger"]
        Protocol["ModelClient Protocol"]
        Mock["ScriptedMockClient (Offline Deterministic Replay)"]
        Live["OpenAICompatibleClient (urllib + Exponential Backoff)"]
        Protocol --- Mock
        Protocol --- Live
    end

    subgraph M2["Milestone 2: Bounded Tools, HITL & Recovery"]
        Registry["ToolDefinition (ACI Schema + read/write Risk)"]
        HITL["SHA-256 Intent Digest & HITL Pause/Resume"]
        Idem["Idempotency Receipts Table"]
        State["AgentState Checkpoints (Canonical JSON)"]
    end

    subgraph M3["Milestone 3: Knowledge & Memory Layer"]
        RAG["HybridRetriever (Tenant/ACL Pre-filter + BM25 + Dense + RRF)"]
        Mem["TieredMemoryStore (ASI06 Anti-Poisoning + Compaction)"]
    end

    subgraph M4["Milestone 4: Open Protocol Extension"]
        MCP["StatelessMCP2026Server (Mcp-Method Routing + 202 Tasks)"]
    end

    subgraph M5["Milestone 5: Coding Harness & Verifier Loop"]
        Harness["WorkspaceHarness (Path Sandbox + Unique Patch)"]
        Verifier["External Deterministic Verifier (Rejects Premature Finish)"]
    end

    subgraph M6["Milestone 6: Evaluation & Observability"]
        Tracer["GenAITracer (OTel gen_ai.* Span Export)"]
        Eval["compute_pass_metrics (Pass@k vs Pass^k)"]
    end

    Runtime <--> Protocol
    Runtime --> Registry
    Registry --> HITL
    HITL --> Idem
    Runtime <--> State
    Idem --> RAG
    Idem --> Mem
    Idem --> MCP
    Idem --> Harness
    Runtime --> Verifier
    Verifier -- "Failed: push feedback and retry" --> Runtime
    Runtime --> Tracer
    Tracer --> Eval
```

Notice the single most important invariant in the diagram: **raw model output never directly triggers external side effects**. When `ModelClient.complete()` returns a `tool_call`, the runtime passes it through an explicit allowlist, required-argument validation, risk tiering (`read` vs `write`), SHA-256 intent digest binding (pausing write actions to a durable checkpoint until a human approves), and an idempotency receipt ledger before invoking the handler. Every tool result is tagged with `trust_label: "untrusted_tool_output"` so retrieved text cannot silently hijack control flow or procedural memory.

## 5-Minute Quickstart: Offline Replay & Live API Switching

AgentForge requires only **Python 3.12+** and zero third-party packages. Both the implementation and test suite live under `examples/`:

- Core runtime & milestones: [agentforge_core.py](examples/agentforge_core.py)
- Automated test suite: [test_agentforge.py](examples/test_agentforge.py)

### 1. Run All 9 Unit and Loopback Tests (Zero API Keys)

This suite verifies tenant/ACL retrieval isolation, memory-poisoning blocks and episodic compaction, HITL checkpoint crash recovery and idempotency, workspace path-escape defense and unique patching, verifier rejection of premature completion, real loopback HTTP MCP 2026 with async Tasks, `Pass@k / Pass^k` math, and fail-closed startup when an API key is missing.

**Bash (macOS / Linux)**

```bash
cd content/example-projects/en/agentforge/examples
python3 -m unittest discover -s . -p "test_*.py" -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/en/agentforge/examples
python -m unittest discover -s . -p "test_*.py" -v
```

All 9 tests should pass in under a second:

```text
test_hitl_checkpoint_resume_and_idempotency ... ok
test_hybrid_retriever_enforces_acl_and_tenant_isolation ... ok
test_live_client_fails_closed_without_api_key ... ok
test_memory_blocks_poisoning_and_compacts_episodes ... ok
test_mock_demo_completes_cleanly ... ok
test_pass_at_k_and_pass_pow_k_metrics ... ok
test_stateless_mcp_2026_loopback_and_tasks ... ok
test_verifier_loop_rejects_premature_finish ... ok
test_workspace_coding_harness_sandbox_and_unique_patch ... ok
----------------------------------------------------------------------
Ran 9 tests in 0.543s

OK
```

### 2. Run the Offline End-to-End Demo (`--mode mock`)

Mock mode replays a complete workflow: search release SLA policy (read-only) -> request `v3.0.0` deployment (write action pauses for HITL) -> serialize and restore checkpoint JSON -> resume with matching SHA-256 digest -> emit OTel span summary and `Pass@k / Pass^k` sample metrics:

**Bash (macOS / Linux)**

```bash
python3 agentforge_core.py --mode mock
```

**PowerShell (Windows)**

```powershell
python agentforge_core.py --mode mock
```

Observed output:

```json
{
  "mode": "mock",
  "final_phase": "completed",
  "stop_reason": "model_final",
  "final_answer": "Release v3.0.0 deployed after policy check and HITL approval.",
  "spans": 7,
  "eval_sample": {
    "trials": 5.0,
    "successes": 4.0,
    "pass_rate": 0.8,
    "pass@3": 1.0,
    "pass^3": 0.512
  }
}
```

### 3. Switch to Any Live OpenAI-Compatible API (`--mode live`)

To test against a real model, inject credentials via environment variables without changing a single line of business logic. If neither `AGENTFORGE_API_KEY` nor `OPENAI_API_KEY` is set, the client fails closed with a `ValueError` at initialization instead of silently falling back to fake data.

**Bash (macOS / Linux)**

```bash
export OPENAI_API_KEY="YOUR_API_KEY"
# Optional: point to DeepSeek, OpenRouter, or a local Ollama-compatible gateway
export OPENAI_BASE_URL="https://api.openai.com/v1"
python3 agentforge_core.py --mode live --model gpt-4o-mini
```

**PowerShell (Windows)**

```powershell
$env:OPENAI_API_KEY = "YOUR_API_KEY"
# Optional: point to DeepSeek, OpenRouter, or a local Ollama-compatible gateway
$env:OPENAI_BASE_URL = "https://api.openai.com/v1"
python agentforge_core.py --mode live --model gpt-4o-mini
```

> [!tip] Why support both `AGENTFORGE_API_KEY` and `OPENAI_API_KEY`?
> Developer shells often keep a global `OPENAI_API_KEY` exported. Letting project-scoped `AGENTFORGE_API_KEY` and `AGENTFORGE_BASE_URL` take precedence prevents experiments with alternative gateways from leaking into unrelated CLI tools.

## Six-Milestone Learning Map

Work through the milestones in order, inspecting the corresponding source symbols and running each unit test as you experiment with modifications.

| Milestone | Walkthrough Chapter | Core Symbols (`agentforge_core.py`) | Verification Tests (`test_agentforge.py`) | Related Curriculum Courses |
|---|---|---|---|---|
| **M1** | [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/01-dual-mode-provider-client-and-token-ledger\|01 Dual-Mode Provider Client & Token Ledger]] | `ModelClient`, `ModelTurnResult`, `ScriptedMockClient`, `OpenAICompatibleClient`, `estimate_tokens` | `test_live_client_fails_closed_without_api_key` | [[Knowledge/AI Agent Engineer/docs-EN/llm-api-integration/00-index\|LLM API Integration]], [[Knowledge/AI Agent Engineer/docs-EN/modern-llms-and-reasoning/00-index\|Modern LLMs & Reasoning]] |
| **M2** | [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/02-bounded-tool-runtime-hitl-and-checkpoints\|02 Bounded Tool Runtime, HITL & Checkpoints]] | `ToolDefinition`, `AgentState`, `AgentForgeRuntime`, `_execute_tool_with_idempotency` | `test_hitl_checkpoint_resume_and_idempotency` | [[Knowledge/AI Agent Engineer/docs-EN/tool-calling/00-index\|Tool Calling]], [[Knowledge/AI Agent Engineer/docs-EN/agent-core/00-index\|Agent Core]] |
| **M3** | [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/03-acl-hybrid-rag-and-tiered-memory\|03 ACL Hybrid RAG & Tiered Memory]] | `KnowledgeDoc`, `HybridRetriever`, `hash_embed`, `TieredMemoryStore`, `INJECTION_PATTERNS` | `test_hybrid_retriever_enforces_acl_and_tenant_isolation`, `test_memory_blocks_poisoning_and_compacts_episodes` | [[Knowledge/AI Agent Engineer/docs-EN/knowledge-base-and-retrieval/00-index\|Knowledge Bases & Retrieval]], [[Knowledge/AI Agent Engineer/docs-EN/rag/00-index\|RAG]], [[Knowledge/AI Agent Engineer/docs-EN/agent-memory/00-index\|Agent Memory]] |
| **M4** | [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/04-stateless-mcp-2026-server-and-tasks\|04 Stateless MCP 2026 Server & Tasks]] | `StatelessMCP2026Server`, `mcp_post` | `test_stateless_mcp_2026_loopback_and_tasks` | [[Knowledge/AI Agent Engineer/docs-EN/mcp/00-index\|MCP 2026]], [[Knowledge/AI Agent Engineer/docs-EN/multi-agent-and-protocols/00-index\|Multi-Agent & Protocols]] |
| **M5** | [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/05-coding-harness-sandbox-and-verifier-loop\|05 Coding Harness Sandbox & Verifier Loop]] | `WorkspaceHarness`, `AgentForgeRuntime.verifier` | `test_workspace_coding_harness_sandbox_and_unique_patch`, `test_verifier_loop_rejects_premature_finish` | [[Knowledge/AI Agent Engineer/docs-EN/coding-agents-and-harness/00-index\|Coding Agents & Harness]], [[Knowledge/AI Agent Engineer/docs-EN/environment-agents-and-sandboxes/00-index\|Environment Agents & Sandboxes]] |
| **M6** | [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/06-pass-k-evaluation-and-otel-genai-tracing\|06 Pass@k/Pass^k Eval & OTel GenAI Tracing]] | `GenAISpan`, `GenAITracer`, `compute_pass_metrics` | `test_pass_at_k_and_pass_pow_k_metrics`, `test_mock_demo_completes_cleanly` | [[Knowledge/AI Agent Engineer/docs-EN/evaluation-framework/00-index\|Evaluation Framework]], [[Knowledge/AI Agent Engineer/docs-EN/observability-and-monitoring/00-index\|Observability & Monitoring]], [[Knowledge/AI Agent Engineer/docs-EN/llmops/00-index\|LLMOps]] |

## Honest Scope & Production Upgrade Path

AgentForge stays deliberately **zero-dependency** so every architectural invariant is transparent and runnable anywhere. As you move from prototype to production traffic, keep this boundary map in mind:

| Subsystem | AgentForge Reference Implementation | Production Upgrade Path |
|---|---|---|
| HTTP transport | Stdlib `urllib.request` synchronous calls | `httpx.AsyncClient` connection pooling, SSE streaming, circuit breakers, multi-provider failover |
| State checkpoints | In-memory `AgentState` serialized to canonical JSON | PostgreSQL / Redis / Temporal durable event log with distributed lease locks |
| Dense retrieval | 32-dim deterministic SHA-256 hash projection (offline testable) | Neural embedding model + hybrid vector database + cross-encoder reranker |
| Sandbox isolation | In-process `Path.resolve()` boundary check | Containers (Docker/gVisor) or microVMs (Firecracker) + read-only mounts + egress allowlists |
| OTel tracing | In-memory `GenAITracer` emitting standard OTLP JSON | OpenTelemetry SDK + OTLP/gRPC Collector + tail sampling + PII redaction pipeline |

Proving control-plane contracts with zero external dependencies first—and swapping storage, embeddings, and sandboxes underneath afterward—is itself a high-leverage engineering habit. Most production agent incidents (cross-tenant leaks, duplicate side effects, infinite retry loops, misleading eval metrics) live in control-plane semantics, not database drivers.

## Next Step

Begin with Milestone 1: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/01-dual-mode-provider-client-and-token-ledger|01 Dual-Mode Provider Client & Token Ledger]], where ~150 lines of standard-library Python give you deterministic offline replay alongside resilient live HTTP retries and token accounting.

## References

- [Anthropic Engineering — Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI API Reference — Chat Completions](https://platform.openai.com/docs/api-reference/chat)
- [Model Context Protocol Specification](https://modelcontextprotocol.io/specification)
- [OpenTelemetry Semantic Conventions for GenAI](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
- [OWASP GenAI Security Project — Agentic AI Threats & Mitigations](https://genai.owasp.org/)
