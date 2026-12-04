---
title: "Capstone Lab: Resumable LangGraph Approval Flow and Offline CrewAI Contract Verification"
tags:
  - ai-agent-engineer
  - capstone
  - langgraph
  - crewai
  - contract-testing
  - idempotency
difficulty: intermediate
estimated_minutes: 60
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 现代Agent框架与SDK/08-综合实战-可恢复审批流与离线契约验证.md
translation_source_hash: 43d9f9dc325d47dc384b350e09f2ab740d857519ff1957f0822e391928e01291
translation_route: zh-CN/现代Agent框架与SDK/08-综合实战-可恢复审批流与离线契约验证
translation_default_route: zh-CN/现代Agent框架与SDK/08-综合实战-可恢复审批流与离线契约验证
---

# Capstone Lab: Resumable LangGraph Approval Flow and Offline CrewAI Contract Verification

> [!abstract] Core Mental Model
> - **Layered verification (Layer A stdlib contracts + Layer B version-pinned real runtimes)**: Never conflate "do I have an API key?" with "is my state machine sound?" Verify budgets, schemas, citations, and atomic writes with zero-dependency offline suites first, then verify real framework persistence and replay mechanics with scripted models and SQLite checkpointers.
> - **Persisted state != exactly-once external side effects**: Neither LangGraph's `SqliteSaver` nor CrewAI's `@persist(SQLiteFlowPersistence)` makes external writes atomic with checkpoints. True crash safety requires **action fingerprints + a separate idempotent receipt ledger (`ReceiptStore`)**.
> - **Fault injection is the only honest reliability test**: Only after injecting a crash right between committing a business receipt and saving flow state (`--crash-after-receipt`), then resuming to observe `effect_count == 1` and `recovered_receipt == true`, have you proven crash recovery works.

## Lab Overview: Two Auditable Offline Contract Suites Shipped in This Repo

This capstone walks you through auditing, executing, and extending the 18 credential-free example files already housed in `content/example-resources/en/modern-agent-frameworks/examples/`. Together they test the five production seams where agent frameworks fail most often:

```mermaid
flowchart TD
    subgraph LG["Suite 1: langgraph_contracts (State Graphs & Tool Contracts)"]
        A1["Layer A Stdlib Baseline: offline_agent_loop.py"]
        A2["Layer B1 Key-Free LCEL: lcel_no_key.py"]
        A3["Layer B2 LangChain 1.x: scripted_create_agent.py"]
        A4["Layer B3 Tenant Retrieval Contract: in_memory_retrieval.py"]
        A5["Layer B4 Resumable Approval Graph: langgraph_approval_flow.py"]
    end

    subgraph CA["Suite 2: crewai_contracts (Role Flows & Receipt Ledger)"]
        B1["Layer A Offline Research/Review Flow: offline_research_flow.py + sources.json"]
        B2["Layer B Persistent Flow + Idempotent Ledger: crewai_persistent_flow.py"]
    end

    A1 --> V1["Proves: AST-safe math / step budgets / loop circuit breaker"]
    A3 --> V2["Proves: create_agent dispatch / ToolMessage binding / deterministic validation errors"]
    A5 --> V3["Proves: SQLite cross-connection resume / interrupt node replay / fingerprint & owner checks"]
    B1 --> V4["Proves: deterministic citation gate / bounded revision loop / atomic publish"]
    B2 --> V5["Proves: crash-injected recovery / separate ReceiptStore keeping effect_count=1"]
```

### Complete Source File Directory

| Module & Layer | Repository Source File | Companion Tests / Fixtures / Requirements |
| --- | --- | --- |
| Zero-dependency loop (Layer A) | [[modern-agent-frameworks/examples/langgraph_contracts/offline_agent_loop.py\|offline_agent_loop.py]] | [[modern-agent-frameworks/examples/langgraph_contracts/test_offline_agent_loop.py\|test_offline_agent_loop.py]] |
| Key-free LCEL pipeline (Layer B) | [[modern-agent-frameworks/examples/langgraph_contracts/lcel_no_key.py\|lcel_no_key.py]] | Requires `langchain-core` |
| LangChain 1.x `create_agent` (Layer B) | [[modern-agent-frameworks/examples/langgraph_contracts/langchain_layer_b/scripted_create_agent.py\|scripted_create_agent.py]] | [[modern-agent-frameworks/examples/langgraph_contracts/langchain_layer_b/test_scripted_create_agent.py\|test_scripted_create_agent.py]], [[modern-agent-frameworks/examples/langgraph_contracts/langchain_layer_b/requirements.txt\|requirements.txt]] |
| Retrieval & tenant metadata (Layer B) | [[modern-agent-frameworks/examples/langgraph_contracts/retrieval_layer_b/in_memory_retrieval.py\|in_memory_retrieval.py]] | [[modern-agent-frameworks/examples/langgraph_contracts/retrieval_layer_b/test_in_memory_retrieval.py\|test_in_memory_retrieval.py]], [[modern-agent-frameworks/examples/langgraph_contracts/retrieval_layer_b/requirements.txt\|requirements.txt]] |
| LangGraph durable approval (Layer B) | [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py\|langgraph_approval_flow.py]] | [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/test_langgraph_approval_flow.py\|test_langgraph_approval_flow.py]], [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/requirements.txt\|requirements.txt]] |
| Offline role research flow (Layer A) | [[modern-agent-frameworks/examples/crewai_contracts/offline_research_flow.py\|offline_research_flow.py]] | [[modern-agent-frameworks/examples/crewai_contracts/test_offline_research_flow.py\|test_offline_research_flow.py]], [[modern-agent-frameworks/examples/crewai_contracts/sources.json\|sources.json]] |
| CrewAI persistence & receipt ledger (Layer B) | [[modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/crewai_persistent_flow.py\|crewai_persistent_flow.py]] | [[modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/test_crewai_persistent_flow.py\|test_crewai_persistent_flow.py]], [[modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/requirements.txt\|requirements.txt]] |

---

## Lab 1: Zero-Dependency Baselines and Offline Role Contracts (No Third-Party Installs)

Start with the two pure standard-library modules. They install nothing and spend zero tokens while directly validating Lessons 01 and 07: **domain invariants, budgets, and safety boundaries should run independently of any SDK.**

### Commands

```bash
# macOS / Linux (Bash)
# 1. Run plain-Python loop unit tests (AST injection defense, budgets, loop breaker)
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts" -p "test_offline_agent_loop.py" -v

# 2. Run offline research/writer/reviewer flow tests (citation gate, revision loop, atomic publish)
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts" -p "test_offline_research_flow.py" -v

# 3. Observe a deterministic revision loop (missing citation on attempt 1 -> revised pass on attempt 2)
python "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts/offline_research_flow.py" --force-revision
```

```powershell
# Windows (PowerShell)
# 1. Run plain-Python loop unit tests
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts" -p "test_offline_agent_loop.py" -v

# 2. Run offline research/writer/reviewer flow tests
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts" -p "test_offline_research_flow.py" -v

# 3. Trigger a deterministic revision pass
python "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts/offline_research_flow.py" --force-revision
```

### Code Audit Highlights
Inspect `offline_research_flow.py` (`validate_publication_contract` and `publish_report`):
1. **Same-catalog pre-write recheck**: Even when `state["stage"] == "ready_to_publish"`, publication re-runs the deterministic reviewer against the live trusted catalog before touching disk—blocking stale or tampered persisted states.
2. **Atomic temp-file replacement + idempotent recovery**: Writes land in a `.tmp` sibling and swap via `os.replace()`. If the target already exists with identical content, it recovers cleanly (`recovered=True`); if content differs, it fails closed instead of silently clobbering output.

---

## Lab 2: Resumable LangGraph Approval Flow and Observable Node Replay

Inspect [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py|langgraph_approval_flow.py]] and note its four layered production defenses:
1. Strict safe deserialization enabled up front (`os.environ["LANGGRAPH_STRICT_MSGPACK"] = "true"`).
2. Deterministic SHA-256 `action_fingerprint` binding `workflow_id`, `owner_id`, `normalized_text`, `schema_version`, `graph_version`, and `policy_version`.
3. Testable replay instrumentation via `make_review_node(on_enter)`: pausing on `start`, closing the SQLite connection, reopening a fresh connection, and calling `resume` increments the counter to **`2`**, proving visibly that LangGraph replays `review` from line one.
4. Defense-in-depth validation: `resume_workflow` verifies `owner_id`, `thread_id`, and `action_fingerprint` at the application boundary *before* consuming the interrupt, and `review_action` re-verifies inside the node.

### Cross-Process CLI Walkthrough

```bash
# macOS / Linux (Bash)
python -m venv .venv-lg && source .venv-lg/bin/activate
pip install -r "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/requirements.txt"

# Step 1: Run full unit test suite (cross-connection resume, tampered fingerprint, cross-owner rejection)
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b" -p "test_langgraph_approval_flow.py" -v

# Step 2: Process A starts workflow and pauses at interrupt
LG_CLI="content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py"
python "$LG_CLI" --db /tmp/approval_demo.sqlite --thread-id wf-1001 --owner-id alice start --text "  approve   vendor   contract  "

# Step 3: Fresh Process B inspects checkpoint and resumes with approval
python "$LG_CLI" --db /tmp/approval_demo.sqlite --thread-id wf-1001 --owner-id alice inspect
python "$LG_CLI" --db /tmp/approval_demo.sqlite --thread-id wf-1001 --owner-id alice resume --decision approve --reviewer bob
```

```powershell
# Windows (PowerShell)
python -m venv .venv-lg; .\.venv-lg\Scripts\Activate.ps1
pip install -r "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/requirements.txt"

# Step 1: Run unit test suite
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b" -p "test_langgraph_approval_flow.py" -v

# Step 2: Process A starts and suspends
$LgCli = "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py"
$DbPath = Join-Path $env:TEMP "approval_demo.sqlite"
python $LgCli --db $DbPath --thread-id wf-1001 --owner-id alice start --text "  approve   vendor   contract  "

# Step 3: Fresh Process B inspects and approves
python $LgCli --db $DbPath --thread-id wf-1001 --owner-id alice inspect
python $LgCli --db $DbPath --thread-id wf-1001 --owner-id alice resume --decision approve --reviewer bob
```

> [!tip] Also inspect LangChain 1.x and retrieval contracts
> In isolated virtual environments, run `scripted_create_agent.py` across `--mode success`, `--mode unknown_tool`, and `--mode invalid_arguments`, plus `in_memory_retrieval.py`, to verify deterministic `ToolNode` validation errors and pre-scoring tenant filtering.

---

## Lab 3: CrewAI Persistence Fault Injection and Separate Receipt Ledger

Open [[modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/crewai_persistent_flow.py|crewai_persistent_flow.py]] and notice that `_paths()` explicitly **forbids** passing the same file for `--state-db` and `--effect-db`:
- **`state_db` (`SQLiteFlowPersistence`)** persists CrewAI orchestration checkpoints (`stage`, `attempt`, `steps`).
- **`effect_db` (`ReceiptStore`)** models an independent external business ledger keyed by `(namespace, operation_id)` with `BEGIN IMMEDIATE` locking and `payload_hash` verification.

Passing `--crash-after-receipt` injects `InjectedCrash` (exit code `3`) right *after* the external receipt commits and *before* the flow marks itself `"done"`—simulating the nastiest distributed-systems crash window. Resuming the printed `flow_id` finishes with `stage == "done"`, `recovered_receipt == true`, and **`effect_count == 1`** (zero duplicate writes), while reusing the same `operation_id` with a different topic fails closed with a payload-hash conflict.

### Cross-Process CLI Walkthrough

```bash
# macOS / Linux (Bash)
python -m venv .venv-ca && source .venv-ca/bin/activate
pip install -r "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/requirements.txt"

# Step 1: Run unit test suite
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b" -p "test_crewai_persistent_flow.py" -v

# Step 2: Inject crash after receipt commit (note flow_id printed to stderr, exit code 3)
CA_CLI="content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/crewai_persistent_flow.py"
python "$CA_CLI" --state-db /tmp/ca_state.sqlite --effect-db /tmp/ca_effect.sqlite start --topic "Q4 Reliability Brief" --operation-id op-2026-001 --crash-after-receipt

# Step 3: Resume using <FLOW_ID> from stderr and verify effect_count == 1 and recovered_receipt == true
python "$CA_CLI" --state-db /tmp/ca_state.sqlite --effect-db /tmp/ca_effect.sqlite resume --flow-id "<FLOW_ID>"
```

```powershell
# Windows (PowerShell)
python -m venv .venv-ca; .\.venv-ca\Scripts\Activate.ps1
pip install -r "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/requirements.txt"

# Step 1: Run unit test suite
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b" -p "test_crewai_persistent_flow.py" -v

# Step 2: Inject crash and capture flow_id from stderr
$CaCli = "content/example-resources/en/modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/crewai_persistent_flow.py"
$StateDb = Join-Path $env:TEMP "ca_state.sqlite"
$EffectDb = Join-Path $env:TEMP "ca_effect.sqlite"
python $CaCli --state-db $StateDb --effect-db $EffectDb start --topic "Q4 Reliability Brief" --operation-id op-2026-001 --crash-after-receipt

# Step 3: Resume with captured <FLOW_ID> and confirm effect_count=1 and recovered_receipt=true
python $CaCli --state-db $StateDb --effect-db $EffectDb resume --flow-id "<FLOW_ID>"
```

## Extension Challenges

Pick at least two extensions to build hands-on muscle memory:
1. **Add approval expiration (`expires_at`) to `langgraph_approval_flow.py`**: Include the deadline in `action_fingerprint`, reject stale approvals in both `resume_workflow` and `review_action`, and add a unit test.
2. **Build a thin PydanticAI or OpenAI Agents SDK adapter around `offline_agent_loop.py`**: Wire `safe_calculate` and `lookup_policy` into a different SDK in under 50 lines without touching either domain function.
3. **Exercise `fork` on `crewai_persistent_flow.py`**: Fork a completed `flow_id` and observe how the new flow inherits persisted state while `ReceiptStore` still prevents a second business write.

## Self-Check Exercises

### Question 1
Why do `start_workflow` and `resume_workflow` in `langgraph_approval_flow.py` pass `durability="sync"` to `graph.invoke(...)`? What production failure becomes possible if you switch to asynchronous background checkpoint flushing?

<details>
<summary>Show Reference Answer & Explanation</summary>

`durability="sync"` guarantees the checkpoint is durably written to storage *before* `invoke()` returns to the caller. With async background flushing, an API gateway can return `200 OK (thread_id=wf-1001)` to a reviewer UI right before an OOM kill drops the unflushed checkpoint in memory—leaving the reviewer clicking approve on a thread that permanently vanished. Financial and approval state transitions require synchronous durability.

</details>

### Question 2
In `crewai_persistent_flow.py`, why does `_paths()` explicitly forbid pointing `state_database` and `effect_database` at the same SQLite file? What real-world distributed systems boundary does this enforce?

<details>
<summary>Show Reference Answer & Explanation</summary>

In production, your **orchestrator's state database** (Postgres) and your **external side-effect system** (Stripe, Slack, ERP, email gateway) can never participate in one shared local ACID transaction. Separating the two SQLite files faithfully reproduces the real split-brain failure window (external write succeeds, orchestrator crashes before updating state), forcing the design to rely on an independent idempotency key and `payload_hash` check rather than pretending `@persist` makes external side effects atomic.

</details>

### Question 3
Why does `scripted_create_agent.py` explicitly set `tool.handle_validation_error = "invalid_tool_arguments"` and document in its docstring that the test does *not* prove provider schema acceptance or real model tool selection?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Deterministic failure boundary**: Instead of crashing the worker with an unhandled exception or leaking verbose stack traces into model context, invalid arguments return one bounded, machine-checkable `ToolMessage` error.
2. **Honest test-pyramid scoping**: Fast, deterministic Layer A/B contract suites lock down orchestration wiring, schemas, persistence, and idempotency at zero cost—while a smaller live-provider integration and evaluation suite separately validates provider schema compatibility and real model tool accuracy (see [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]).

</details>

## References

- Repository LangGraph contracts: [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py|langgraph_approval_flow.py]], [[modern-agent-frameworks/examples/langgraph_contracts/offline_agent_loop.py|offline_agent_loop.py]], [[modern-agent-frameworks/examples/langgraph_contracts/langchain_layer_b/scripted_create_agent.py|scripted_create_agent.py]].
- Repository CrewAI contracts: [[modern-agent-frameworks/examples/crewai_contracts/offline_research_flow.py|offline_research_flow.py]], [[modern-agent-frameworks/examples/crewai_contracts/crewai_layer_b/crewai_persistent_flow.py|crewai_persistent_flow.py]].
- Suggested next courses: [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]], [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]].
