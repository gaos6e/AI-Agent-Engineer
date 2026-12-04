---
title: "Tool Calling and ACI Tool Design"
tags:
  - AI-Agent-Engineer
  - tool-calling
  - function-calling
  - aci
  - learning-path
aliases:
  - Tool Calling Course Index
  - Function Calling Course Index
  - Tool Use
difficulty: intermediate
estimated_hours: "10-14"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - OpenAI Responses API Function Calling, Strict Schemas, and Parallel Tool Calling documentation
  - Anthropic Tool Use, Agent-Computer Interface (ACI), and Fine-Grained Tool Streaming documentation
  - Google Gemini Function Calling and Interactions v1 tool contracts
  - JSON Schema 2020-12, RFC 9110, OWASP LLM01:2025, SQLite WAL/STRICT, and Stripe/AWS Idempotency patterns
ai_learning_schema: 2
ai_learning_id: tool-calling
ai_learning_domain: agent-architecture
ai_learning_catalog_order: 3100
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 300
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 360
ai_learning_track_rag_kind: optional
ai_learning_track_agent_platform_order: 300
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 300
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: Tool Calling/00-目录.md
translation_source_hash: 4a1c702196775821cd52ff153a86ad7ada5ec6f4041d648d5c55dfbd1fc00e57
translation_route: zh-CN/Tool-Calling/00-目录
translation_default_route: zh-CN/Tool-Calling/00-目录
---

# Tool Calling and ACI Tool Design

> [!abstract] Core Mental Model
> - **A tool call proposal is never execution**: for every client tool, the model proposes *what* it wants to call and with *which* arguments. Parsing, registry allowlists, schema validation, business checks, AuthN/AuthZ, parameter-bound approvals, idempotency ledgers, timeouts, and result correlation all belong strictly to trusted host code.
> - **Agent-Computer Interface (ACI) ergonomics drive over half of real-world agent reliability**: raw REST APIs and human CLIs are often hostile to LLMs. Narrow, self-documenting, poka-yoke tools with actionable error messages beat ten rounds of prompt tweaking.
> - **Split model-visible results from audit logs, and treat tool outputs as untrusted data**: `model_result` returns only minimal fields and structured recovery codes; `protected_audit` stores principal, revision, receipt, and triple SHA-256 bindings. External tool outputs can never expand downstream permissions.
> - **On ambiguous post-commit timeouts, reconcile first—never blindly replay**: combine SQLite scoped idempotency keys, operation ledgers, transactional outboxes, and receipt reconciliation to survive crashes cleanly while honestly avoiding false distributed "exactly-once" claims.

## Why Auto-Wrapping 60 Existing REST Endpoints as Tools Breaks Immediately

Exporting an internal OpenAPI spec straight into 60 LLM tools is the most common rookie mistake in agent engineering. Within week one, four failures appear:

1. **Tool confusion and argument drift**: 60 overlapping endpoints bloat context and confuse routing; vague fields like `filter_json: string`, ambiguous relative paths, and overlapping boolean flags trigger constant validation failures—or worse, blur "create draft" with "transfer money."
2. **Privilege escalation via model-filled identity**: exposing `tenant_id` or `user_id` inside the JSON Schema lets either a curious user or an indirect prompt injection trick the model into querying another tenant's records.
3. **Unsafe parallel mutations and stale approvals**: the model emits three calls in one turn and the host runs `asyncio.gather()` blindly—mutating state while charging cards under an unbound approval that never locked exact parameters.
4. **Timeout double-charges**: a downstream payment succeeds right as the response times out; a blind retry submits a second charge because there is no durable idempotency ledger or explicit status query.

This course walks systematically through **ACI tool contracts -> trusted authorization gates -> execution loops & parallel DAGs -> dual projections & untrusted data -> persistent idempotency & outbox recovery**, backed by two zero-dependency Python standard-library labs totaling **214 unit tests**.

## Trusted Execution Boundary Overview

```mermaid
flowchart LR
    U["User & Untrusted External Content"] --> M["LLM Model"]
    subgraph Untrusted["Untrusted Proposal Plane"]
        M --> P["Tool Proposal (name + raw arguments)"]
    end
    subgraph Trusted["Trusted Execution Plane (Host Application)"]
        B["Adapter Binds Trusted Context (call / operation / idempotency)"] --> V["Registry Allowlist + Strict Schema"]
        V --> A["Business Checks + AuthN / AuthZ"]
        A --> I["Persistent Idempotency Ledger / Receipt Check"]
        I --> H{"First-Time High-Risk Write Needs Approval?"}
        H -- "Yes" --> W["Persist Pending Approval (Pin Arg Digest & TTL)"]
        H -- "No" --> X["Pre-Execution State & Authz Recheck"]
        W --> X
        X --> D["Parallel DAG / Deadline Scheduler"]
        D --> T["Tool Handler"]
    end
    P --> B
    T --> S["External System"]
    S --> R["Per-Tool Output Schema Validation (Content Still Untrusted)"]
    R --> MR["model_result (Minimal Safe Projection to Model)"]
    R --> PA["protected_audit (Principal/Receipt/SHA-256 to Protected Store)"]
    MR --> M
```

## Where This Course Fits in the Roadmap

This course sits in the **Agent Runtime & Open Protocols** domain of the [[all-of-ai|Full Learning Roadmap]] and is a core gateway across the Agent Application, Agent Platform, and Multimodal Real-Time tracks. It has no hard prerequisites, though familiarity with the following helps:

- **Upstream foundations**: [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]] (JSON Schema & strict parsing), [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]] (HTTP, auth, timeouts, idempotency), [[prompt-engineering/00-index|Prompt Engineering]], [[context-engineering/00-index|Context Engineering]], and [[llm-api-integration/00-index|LLM API Integration]].
- **Downstream companions**: [[agent-core/00-index|Agent Core Runtime]] places tool calls inside stateful, budgeted loops; [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]] orchestrates deterministic DAGs and Saga compensations; [[mcp/00-index|Model Context Protocol (MCP 2026)]] standardizes capability discovery; [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]] applies ACI ergonomics to software repositories; [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]] and [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]] harden testing and defense in depth.

## Syllabus and Learning Roadmap

| No. | Lesson | Core Engineering Problem Solved | Difficulty | Est. Time |
| ---: | --- | --- | --- | ---: |
| 01 | [[tool-calling/01-tool-contracts-and-schema-design\|Tool Contracts, ACI Ergonomics, and Schema Design]] | Model-centric ACI tool design, six-part contracts, poka-yoke schemas, and strict-mode dialects | Intermediate | 35 min |
| 02 | [[tool-calling/02-call-proposals-validation-and-authorization\|Call Proposals, Validation, and Authorization]] | Trust boundaries, session identity injection, object-level authz, and parameter-bound approvals | Intermediate | 30 min |
| 03 | [[tool-calling/03-execution-loop-and-call-correlation\|Execution Loop and Call Correlation]] | Provider-agnostic state machine, triple-ID correlation, approval pause/resume, and loop budgets | Intermediate | 30 min |
| 04 | [[tool-calling/04-multiple-calls-parallelism-and-dependencies\|Multiple Calls, Parallelism, and Dependencies]] | Parallel tool calling, DAG scheduling, bounded read fan-out, partial success, and compensation | Intermediate | 35 min |
| 05 | [[tool-calling/05-results-errors-and-untrusted-data\|Results, Errors, and Untrusted Data]] | Dual projections, per-tool output schemas, triple digest binding, recovery codes, and injection defense | Advanced | 35 min |
| 06 | [[tool-calling/06-idempotency-timeouts-and-observability\|Idempotency, Timeouts, and Observability]] | Scoped idempotency keys, ambiguous post-commit timeouts (`OUTCOME_UNKNOWN`), reconciliation, and audit | Advanced | 35 min |
| 07 | [[tool-calling/07-tool-calling-evaluation-and-offline-project\|Tool-Calling Evaluation and Offline Project]] | 18-scenario, 23-step Tool Result v2 offline lab backed by 120 regression tests | Advanced | 45 min |
| 08 | [[tool-calling/08-project-sqlite-persistent-idempotency-and-outbox-recovery\|Project: SQLite Persistent Idempotency and Outbox Recovery]] | SQLite ledger, transactional outbox, leases, receipt reconciliation, and 94 crash/contention tests | Advanced | 55 min |

## Offline Companion Reference Implementations

Two zero-dependency Python standard-library labs verify every contract offline across **214 unit tests** (passing in both normal and `-O` optimized modes):

| Module | File Links | Capabilities & Test Coverage |
| --- | --- | --- |
| **Tool Result v2 Lab (Lesson 07)** | [[tool-calling/examples/tool-cases.json\|tool-cases.json]] / [[tool-calling/examples/tool_dispatcher.py\|tool_dispatcher.py]] / [[tool-calling/examples/test_tool_dispatcher.py\|test_tool_dispatcher.py]] | 18 scenarios, 23 steps, proposal/context isolation, per-tool output schemas, approvals, triple digests, 3 provider adapters (**120 tests**) |
| **SQLite Persistence & Outbox (Lesson 08)** | [[tool-calling/examples/persistence/persistence-case.json\|persistence-case.json]] / [[tool-calling/examples/persistence/persistent_tool_runtime.py\|persistent_tool_runtime.py]] / [[tool-calling/examples/persistence/test_persistent_tool_runtime.py\|test_persistent_tool_runtime.py]] | Scoped SQLite idempotency, operation ledger, transactional outbox, leases, crash reconciliation, multi-connection contention (**94 tests**) |

### Cross-Platform Quick Start: Run All 214 Offline Tests

Run from the repository root:

**Bash (macOS / Linux):**

```bash
export PYTHONDONTWRITEBYTECODE=1
export PYTHONIOENCODING=utf-8
EXAMPLES="content/example-resources/en/tool-calling/examples"

# 1. Lesson 07: run Tool Result v2 dispatcher and all 120 regression tests
python3 -B -W error "$EXAMPLES/tool_dispatcher.py" --fixture "$EXAMPLES/tool-cases.json"
python3 -B -W error -m unittest discover -s "$EXAMPLES" -p "test_tool_dispatcher.py" -v

# 2. Lesson 08: run SQLite persistent outbox runtime against a temp DB and all 94 tests
PERSIST="$EXAMPLES/persistence"
DB_PATH="$(mktemp -u)/tool-persistence-learning.sqlite3"
mkdir -p "$(dirname "$DB_PATH")"
python3 -B -W error "$PERSIST/persistent_tool_runtime.py" --db "$DB_PATH" --fixture "$PERSIST/persistence-case.json" dispatch
python3 -B -W error -m unittest discover -s "$PERSIST" -p "test_persistent_tool_runtime.py" -v
rm -f "$DB_PATH"
```

**PowerShell (Windows):**

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONIOENCODING = 'utf-8'
$examples = '.\content\example-resources\en\tool-calling\examples'

# 1. Lesson 07: run Tool Result v2 dispatcher and all 120 regression tests
python -B -W error "$examples\tool_dispatcher.py" --fixture "$examples\tool-cases.json"
python -B -W error -m unittest discover -s $examples -p 'test_tool_dispatcher.py' -v

# 2. Lesson 08: run SQLite persistent outbox runtime against a temp DB and all 94 tests
$persistence = Join-Path $examples 'persistence'
$db = Join-Path ([IO.Path]::GetTempPath()) ("tool-persistence-learning-{0}.sqlite3" -f [guid]::NewGuid().ToString('N'))
python -B -W error "$persistence\persistent_tool_runtime.py" --db $db --fixture "$persistence\persistence-case.json" dispatch
python -B -W error -m unittest discover -s $persistence -p 'test_persistent_tool_runtime.py' -v
Remove-Item -LiteralPath $db -ErrorAction SilentlyContinue
```

## What You Will Be Able to Ship

1. Refactor human-oriented APIs using **ACI ergonomics** into narrow, poka-yoke, self-documenting tools with strict schemas and actionable recovery codes.
2. Build an unbypassable host pipeline (`allowlist -> schema -> business checks -> AuthN/AuthZ -> idempotency -> parameter-bound approval -> execute`) where `tenant/subject/roles` are injected strictly from trusted sessions.
3. Distinguish model-emitted parallel tool calls from business-safe concurrency, orchestrating bounded read fan-outs, DAG dependencies, and partial-failure compensations.
4. Separate `model_result` from `protected_audit` with triple SHA-256 digest bindings and untrusted-data isolation on every tool output.
5. Handle ambiguous post-commit timeouts cleanly with SQLite transactions, operation ledgers, transactional outboxes, and receipt reconciliation across 214 automated tests.

## Verified References

- [OpenAI API: Function calling](https://developers.openai.com/api/docs/guides/function-calling)
- [Anthropic: Building Effective Agents (ACI Tool Design)](https://www.anthropic.com/engineering/building-effective-agents)
- [Anthropic: How tool use works](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works) & [Handle tool calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)
- [Google AI: Function calling with the Gemini API](https://ai.google.dev/gemini-api/docs/function-calling)
- [JSON Schema 2020-12 Core](https://json-schema.org/draft/2020-12/json-schema-core) & [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html)
- [OWASP GenAI: LLM01:2025 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)
- [SQLite: Transaction / WAL / UPSERT / STRICT](https://www.sqlite.org/lang_transaction.html) & [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
