---
title: "LangGraph and LangChain 1.x: Typed State Graphs, Durable Checkpointers, Time-Travel, and Human-in-the-Loop Interrupts"
tags:
  - ai-agent-engineer
  - langgraph
  - langchain
  - state-graph
  - checkpointer
  - hitl
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 现代Agent框架与SDK/02-LangGraph与LangChain-1x.md
translation_source_hash: 7ea1ddaa17bb067e2fe73935aff3d8093136cd0e164673755800d04e2edd45c9
translation_route: zh-CN/现代Agent框架与SDK/02-LangGraph与LangChain-1x
translation_default_route: zh-CN/现代Agent框架与SDK/02-LangGraph与LangChain-1x
---

# LangGraph and LangChain 1.x: Typed State Graphs, Durable Checkpointers, Time-Travel, and Human-in-the-Loop Interrupts

> [!abstract] Core Mental Model
> - **A clean 2026 separation of layers**: Legacy `AgentExecutor` and sprawling chain wrappers are gone. LangChain 1.x narrows down to a high-level entry point (`create_agent` plus standardized model/tool abstractions), while actual execution converges on **LangGraph**, an explicit stateful graph runtime inspired by Pregel super-steps.
> - **State is the first-class citizen; nodes are state transformers**: Every node reads a typed state snapshot (`TypedDict` or Pydantic) and returns only a partial delta, merged deterministically via reducers.
> - **A `Checkpointer` gives you durable runtime state—not exactly-once external side effects**: Persisting state after every super-step unlocks crash recovery, multi-day human approvals, and time-travel debugging, while external writes still require idempotency keys.
> - **Resuming from `interrupt()` replays the entire node from line one**: This is the single most common production trap. Never place non-idempotent writes (charging a card, sending an email, opening a ticket) before `interrupt()`.

## The Problem and Intuition: Where a Plain `while` Loop Hits a Wall

The 80-line plain Python loop from Lesson 01 shines for synchronous single-turn requests, yet enterprise workflows hit three hard operational walls:

1. **Process restarts wipe memory**: A contract-review agent runs OCR, queries legal policy clauses, and pauses for general counsel approval. Two hours later, a Kubernetes rolling deploy recycles the pod—and your in-memory `messages` list vanishes.
2. **Expensive bugs cannot be replayed locally**: A nine-step workflow runs six expensive retrieval and reasoning steps flawlessly, then fails at step seven due to a prompt edge case. Rerunning from step one burns money and often fails to reproduce the original upstream data snapshot.
3. **Structured branching and rollback**: When a reviewer rejects a draft, the workflow should not crash; it should carry review comments back to a revision node, increment a bounded attempt counter, and escalate to manual review after two failed attempts.

This is why **LangGraph** remains the dominant stateful orchestration runtime in 2026: instead of hiding prompts behind magic wrappers, it models agent execution as a **checkpointed, deterministic finite state machine**.

## Architecture and Mechanics: Super-Steps, Reducers, Checkpointers, and `interrupt()`

LangGraph advances in discrete super-steps. After each node (or parallel fan-out batch) finishes, the engine serializes a new immutable state snapshot to a `Checkpointer` (`SqliteSaver` locally, `PostgresSaver` in production), uniquely addressed by `(thread_id, checkpoint_id)`.

```mermaid
sequenceDiagram
    participant App as "API Gateway"
    participant Graph as "LangGraph Runtime"
    participant DB as "Checkpointer (SQLite / Postgres)"
    participant Human as "Reviewer / Webhook"

    App->>Graph: invoke(input, thread_id="req-42")
    Graph->>Graph: Run prepare node (validate + compute action fingerprint)
    Graph->>DB: Persist Checkpoint #1 (status="awaiting_approval")
    Graph->>Graph: Enter review node, hit interrupt(payload)
    Graph->>DB: Persist Checkpoint #2 (next=["review"], pending_interrupts=[...])
    Graph-->>App: Return interrupt payload (process may safely restart)

    Note over App,Human: Hours later, reviewer submits decision + fingerprint

    App->>Graph: invoke(Command(resume=decision), thread_id="req-42")
    Graph->>DB: Load Checkpoint #2
    Graph->>Graph: Replay review node from line 1! interrupt() returns decision
    Graph->>DB: Persist Checkpoint #3 (status="approved")
    Graph->>Graph: Conditional edge routes to execute node
    Graph->>DB: Persist Checkpoint #4 (status="completed")
    Graph-->>App: Return terminal state
```

### Four Mechanics Every Engineer Must Master

1. **LangChain 1.x vs. LangGraph boundaries**
   - When a standard ReAct tool loop (`model -> ToolNode -> model`) fits your needs, LangChain 1.x's `create_agent(model=..., tools=..., system_prompt=..., middleware=...)` compiles directly onto LangGraph, inheriting the same checkpointer and streaming primitives.
   - When you need explicit approval gates, deterministic policy edges, parallel map-reduce (`Send`), or custom state transitions, write directly against `StateGraph`.
2. **Typed State and Reducers**
   Standard keys overwrite (last-write-wins), while message histories or append-only audit trails declare reducers such as `Annotated[list[AnyMessage], add_messages]` or `operator.add`. **Production rule**: include explicit `schema_version`, `graph_version`, and business fingerprints in state—and never store DB connections, open sockets, or non-serializable runtime handles in state.
3. **The `interrupt()` replay rule**
   Calling `interrupt(payload)` inside `review_node` raises a controlled pause signal and commits a checkpoint. When external code resumes with `Command(resume=decision)`, LangGraph **re-executes `review_node` from its very first line**; this time, `interrupt()` returns `decision` immediately instead of pausing. Therefore:
   - **Never** put `send_email()` or `charge_card()` above `interrupt()` inside the same node—resuming will execute the side effect a second time.
   - Split approval waiting (`review`) and side-effect execution (`execute`) into separate nodes, and protect `execute` with an idempotency key.
4. **Time-Travel and State Forking**
   Because every super-step produces an immutable `checkpoint_id`, `graph.get_state_history(config)` lets you inspect every historical snapshot, replay from step N without re-running expensive upstream steps, or call `graph.update_state(...)` to fork an alternative trajectory—an enormous productivity boost when debugging intermittent multi-step failures.

## Concrete Code: Resumable Approval Graph with Fingerprinting and Time-Travel

The concise Python 3.12+ example below captures the core production patterns implemented in this repository's credential-free reference file [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py|langgraph_approval_flow.py]]:

```python
from __future__ import annotations

import hashlib
import json
import operator
import os
import sqlite3
from typing import Annotated, Literal, TypedDict

# Hardening: restrict msgpack deserialization to LangGraph's safe allowlist
os.environ["LANGGRAPH_STRICT_MSGPACK"] = "true"

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt


class RefundState(TypedDict, total=False):
    schema_version: int
    order_id: str
    amount_cents: int
    action_fingerprint: str
    status: Literal["new", "awaiting_approval", "approved", "rejected", "executed"]
    reviewer: str
    audit_log: Annotated[list[str], operator.add]


def compute_fingerprint(order_id: str, amount_cents: int) -> str:
    payload = json.dumps(
        {"action": "refund", "order_id": order_id, "amount_cents": amount_cents},
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]


def prepare_node(state: RefundState) -> dict:
    if state.get("amount_cents", 0) <= 0:
        raise ValueError("amount_cents must be a positive integer")
    fp = compute_fingerprint(state["order_id"], state["amount_cents"])
    return {
        "schema_version": 1,
        "action_fingerprint": fp,
        "status": "awaiting_approval",
        "audit_log": [f"prepared:{fp}"],
    }


def review_node(state: RefundState) -> dict:
    # WARNING: this node replays from line 1 on resume! No non-idempotent side effects here.
    decision = interrupt(
        {
            "kind": "refund_approval",
            "order_id": state["order_id"],
            "amount_cents": state["amount_cents"],
            "action_fingerprint": state["action_fingerprint"],
        }
    )
    # Defense-in-depth: bind approval strictly to the exact pending action payload
    if decision.get("action_fingerprint") != state["action_fingerprint"]:
        raise ValueError("Approval fingerprint mismatch; refusing resume")

    approved = bool(decision["approved"])
    reviewer = str(decision["reviewer"]).strip()
    return {
        "reviewer": reviewer,
        "status": "approved" if approved else "rejected",
        "audit_log": [f"reviewed:{reviewer}:{'ok' if approved else 'deny'}"],
    }


def route_after_review(state: RefundState) -> Literal["execute", "__end__"]:
    return "execute" if state.get("status") == "approved" else END


def execute_node(state: RefundState) -> dict:
    # Production code passes idempotency_key=state["action_fingerprint"] to the payment API
    return {
        "status": "executed",
        "audit_log": [f"executed:idempotency={state['action_fingerprint']}"],
    }


def build_refund_graph(conn: sqlite3.Connection):
    builder = StateGraph(RefundState)
    builder.add_node("prepare", prepare_node)
    builder.add_node("review", review_node)
    builder.add_node("execute", execute_node)
    builder.add_edge(START, "prepare")
    builder.add_edge("prepare", "review")
    builder.add_conditional_edges("review", route_after_review, {"execute": "execute", END: END})
    builder.add_edge("execute", END)
    return builder.compile(checkpointer=SqliteSaver(conn))
```

### Time-Travel Debugging Snippet

Inspect historical checkpoints for an existing thread, or fork from right before `review` without rerunning earlier nodes:

```python
config = {"configurable": {"thread_id": "refund-ord-9021"}}

# 1. Walk checkpoint history (newest first)
history = list(graph.get_state_history(config))
for snap in history:
    print(snap.config["configurable"]["checkpoint_id"], snap.next, snap.values.get("status"))

# 2. Fork from the pre-review checkpoint to reproduce or test an alternate branch
pre_review_snap = next(s for s in history if s.next == ("review",))
fork_config = graph.update_state(
    pre_review_snap.config,
    {"audit_log": ["time_travel_fork:recheck"]},
)
resumed = graph.invoke(
    Command(resume={
        "approved": True,
        "reviewer": "auditor-alice",
        "action_fingerprint": pre_review_snap.values["action_fingerprint"],
    }),
    fork_config,
)
```

### Running the Version-Pinned LangGraph / LangChain 1.x Contract Tests Locally

The repository includes pinned requirements and unit tests verifying SQLite persistence across connection restarts and observable node replay counts:

```bash
# macOS / Linux (Bash)
python -m venv .venv-lg && source .venv-lg/bin/activate
pip install -r "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/requirements.txt"
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b" -p "test_langgraph_approval_flow.py" -v
```

```powershell
# Windows (PowerShell)
python -m venv .venv-lg; .\.venv-lg\Scripts\Activate.ps1
pip install -r "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/requirements.txt"
python -m unittest discover -s "content/example-resources/en/modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b" -p "test_langgraph_approval_flow.py" -v
```

## Engineering Tradeoffs and Common Pitfalls

| Dimension | LangChain 1.x `create_agent` | LangGraph `StateGraph` | When Neither Is Needed |
| --- | --- | --- | --- |
| **Abstraction level** | High-level ReAct loop + middleware hooks | Explicit state machine, nodes, conditional edges, `Send` fan-out | One-shot structured extraction or a stateless 60-line tool loop |
| **Control granularity** | Great for standard tool-calling assistants | Fine-grained control over approval gates, context pruning, and retries | Tiny edge scripts or non-Python/JS core services |
| **Persistence & recovery** | Shares LangGraph checkpointers underneath | First-class SQLite / Postgres / Redis checkpoints + time-travel | Teams already running Temporal or Restate as their durable execution plane |
| **Primary pitfalls** | Default `ToolNode` validation-error policy must be configured explicitly (see `scripted_create_agent.py`) | `interrupt()` replay side effects; schema evolution breaking old checkpoints | Pulling in unpinned `langchain-community` integrations |

### Four Production Failure Modes to Close Early

1. **Checkpoint schema evolution breaks in-flight threads**: You deploy `v1`, 2,000 approval threads pause in Postgres, and tomorrow you rename a state field or delete a node. Resuming old threads crashes immediately. **Fix**: stamp `schema_version` and `graph_version` into state, drain old versions during blue/green deploys, or validate and migrate explicitly on load.
2. **Shipping `InMemorySaver` to multi-replica production**: Works in unit tests, fails randomly in Kubernetes when a `resume` request hits a different replica. Use `PostgresSaver` with pooled connections in production.
3. **Cross-tenant `thread_id` IDOR**: Allowing callers to supply an arbitrary `thread_id` without binding `owner_id` / `tenant_id` lets attackers inspect or approve another tenant's workflow. Enforce ownership checks at the application boundary (see `_validate_checkpoint_contract` in `langgraph_approval_flow.py`).
4. **Bloating checkpoints with unbounded payloads**: Appending raw PDFs, screenshots, or multi-megabyte tool dumps into `Annotated[list, operator.add]` bloats every checkpoint snapshot. Store blobs in S3/object storage and keep only compact URIs and digests inside graph state.

## Self-Check Exercises

### Question 1
Spot the production bugs in the LangGraph approval node below and explain how to refactor it safely:
```python
def approve_and_send(state: TicketState) -> dict:
    notify_slack(f"Please approve ticket {state['ticket_id']}")
    decision = interrupt({"ticket_id": state["ticket_id"]})
    if decision["approved"]:
        charge_customer(state["order_id"], state["amount"])
    return {"status": "done"}
```

<details>
<summary>Show Reference Answer & Explanation</summary>

**Two major bugs:**
1. **`notify_slack()` runs before `interrupt()`, so it executes twice**: First when the node pauses, and a second time when `Command(resume=...)` replays the node from line one—spamming reviewers (or worse, repeating any mutation placed above `interrupt()`).
2. **Missing fingerprint binding and unisolated payment side effect**: `charge_customer` sits inside the approval node with no action fingerprint check or idempotency key; a crash after charging but before checkpoint commit could double-charge on retry.

**Safe refactor:**
Split into three distinct nodes: `notify` (idempotent notification keyed by fingerprint) → `review` (pure `interrupt()` plus fingerprint/reviewer verification, zero external side effects) → `execute` (routed via conditional edge, calling the payment API with a deterministic `idempotency_key` and persisting the receipt).

</details>

### Question 2
Your production agent runs on `PostgresSaver`. An eight-step workflow fails at step six due to a prompt bug. You fix step six's prompt and want to verify the fix against the exact failing run without re-running steps one through five (which cost USD 2 in retrieval/reasoning calls and queried live external APIs). How do you do this in LangGraph?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Use Time-Travel from the checkpoint right after step five:**
1. Query `graph.get_state_history({"configurable": {"thread_id": target_thread}})` to locate `snap_5` where `snap_5.next == ("step_6_node",)`.
2. Invoke your updated graph starting directly from `snap_5.config` (or call `update_state` first if you want a clean labeled fork).
3. Steps one through five are skipped completely while preserving the exact historical retrieved evidence—saving money and eliminating live data drift during debugging.

</details>

### Question 3
In `langgraph_approval_flow.py`, why does the module explicitly set `os.environ["LANGGRAPH_STRICT_MSGPACK"] = "true"` AND verify an `action_fingerprint` on resume? What distinct threat does each control mitigate?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **`LANGGRAPH_STRICT_MSGPACK=true` mitigates deserialization RCE**: It constrains checkpoint deserialization to safe built-in primitives and prevents unsafe fallback deserializers (like pickle) from executing attacker-controlled gadgets if the checkpoint database is tampered with.
2. **`action_fingerprint` mitigates approval mismatch / TOCTOU**: It cryptographically binds the reviewer's approval payload to the exact pending `order_id`, normalized payload, policy version, and owner, ensuring an approval token cannot be replayed against a modified or different workflow action.

</details>

## References

- [LangGraph Documentation: Persistence & Checkpointers](https://langchain-ai.github.io/langgraph/concepts/persistence/) — Super-steps, thread IDs, checkpointers, and state history.
- [LangGraph Documentation: Human-in-the-Loop & `interrupt()`](https://langchain-ai.github.io/langgraph/concepts/human_in_the_loop/) — Official specification of node replay behavior on resume.
- [LangChain 1.x Documentation: `create_agent`](https://docs.langchain.com/oss/python/langchain/agents) — Streamlined 1.x agent builder and middleware architecture.
- Repository reference code: [[modern-agent-frameworks/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py|langgraph_approval_flow.py]], [[modern-agent-frameworks/examples/langgraph_contracts/langchain_layer_b/scripted_create_agent.py|scripted_create_agent.py]].
