---
title: "02 Bounded Tool Runtime, HITL & Checkpoints"
tags:
  - AgentForge
  - agent-runtime
  - tool-calling
  - hitl-approval
  - idempotency
  - checkpoints
difficulty: intermediate
estimated_minutes: 35
lang: en
translation_key: examples/agentforge/02-受控工具运行时、审批与检查点恢复.md
translation_route: zh-CN/examples/agentforge/02-受控工具运行时、审批与检查点恢复
translation_default_route: zh-CN/examples/agentforge/02-受控工具运行时、审批与检查点恢复
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
translation_source_hash: 6782b8c37f449e11e78581f4ebc8a238c7a16a571f7468d7bc0e6547477980df
---

# 02 Bounded Tool Runtime, HITL & Checkpoints

> [!abstract] Core Mental Model
> - **Never let a naked `while True` invoke functions**: A production runtime is a bounded state machine (`running -> waiting_approval | completed | failed | budget_exhausted`) fenced by step caps, explicit tool allowlists, and strict argument contracts.
> - **Bind approvals to an exact argument digest, not just a tool name**: Hashing `canonical_json({"tool": name, "args": args})` with SHA-256 (`action_digest`) prevents TOCTOU (Time-of-Check to Time-of-Use) drift where a human approves staging but the runtime executes against production.
> - **Durable checkpoints + idempotency receipts = crash safety**: Processes get OOM-killed or scaled down while waiting for human approval or immediately after a write. Serializing `AgentState` to canonical JSON and recording `idempotency_receipts` guarantees clean recovery without double side effects.

## Problem & Intuition: Why Wiring Python Functions Directly to an LLM Fails in Production

In quickstart tutorials, tool calling takes ten lines: put functions in a dict `TOOLS = {"deploy": deploy_release}`, and when the model picks a name, call `TOOLS[name](**args)`. Once connected to live systems, that naive pattern triggers four classic production incidents:

1. **Unbounded retry spin**: A transient database error hits; the model retries the exact same call 40 times in a row until someone notices a billing spike.
2. **No read/write separation**: Searching docs (`search_kb`) and deploying production code (`deploy_release`) share the same automatic execution path. One indirect prompt injection inside a retrieved ticket can fire a live mutation with zero human review.
3. **"Click OK" TOCTOU bugs**: Teams bolt on an approval dialog that sends back `approved=True` without cryptographically binding the decision to the exact arguments displayed. A concurrent update or replay can mutate the payload after review.
4. **Crash-induced duplicate writes**: A human approves a deployment 20 minutes later—long after the original worker restarted—or the process crashes right after a mutation succeeds, and replaying the conversation executes the write twice.

Milestone 2 of AgentForge solves all four failure modes through `ToolDefinition`, `AgentState`, and `AgentForgeRuntime`.

## Architecture & Mechanism

### 1. Bounded Five-Phase State Machine

Every transition in `AgentState.phase` ends or pauses with a machine-readable `stop_reason`:

```mermaid
stateDiagram-v2
    [*] --> running: Initialize AgentState (step=0)
    running --> budget_exhausted: step >= max_steps (max_steps_reached)
    running --> waiting_approval: Hit risk="write" tool (hitl_approval_required)
    waiting_approval --> failed: Digest mismatch (approval_digest_mismatch)
    waiting_approval --> running: Digest matched -> execute write idempotently
    running --> running: Read tool / validation error feedback / verifier retry
    running --> completed: Model returns final & verifier passes
    running --> failed: Unsupported turn.kind
    budget_exhausted --> [*]
    completed --> [*]
    failed --> [*]
```

### 2. HITL Pause, Cross-Process Checkpoint Recovery & Idempotency Sequence

This sequence diagram traces the exact lifecycle verified by `test_hitl_checkpoint_resume_and_idempotency`:

```mermaid
sequenceDiagram
    participant Caller as Caller / Approval Service
    participant RT as AgentForgeRuntime
    participant Store as Checkpoint JSON Store
    participant Tool as Write Tool Handler

    Caller->>RT: run(state)
    RT->>RT: Detect risk="write" without matching digest
    RT-->>Caller: Return phase="waiting_approval" + pending_action.digest
    Caller->>Store: Persist state.to_checkpoint_json()

    Note over Caller,Store: Worker process may exit cleanly while waiting minutes or hours

    Caller->>Store: Restore AgentState.from_checkpoint_json(raw)
    Caller->>RT: run(restored_state, approved_action_digest="bad-digest")
    RT-->>Caller: Fail-Closed! phase="failed" (approval_digest_mismatch)

    Caller->>Store: Reload clean checkpoint
    Caller->>RT: run(restored_state, approved_action_digest=pending_digest)
    RT->>RT: Verify digest match and check idempotency_receipts
    RT->>Tool: Execute handler(args) once
    Tool-->>RT: Return result and record receipt
    RT-->>Caller: Continue model loop -> phase="completed"
```

## Code Walkthrough

### 1. ACI-Friendly `ToolDefinition` and Strict Schemas

In [agentforge_core.py](examples/agentforge_core.py), every tool declares both its parameter contract and its risk tier at registration time:

```python
@dataclass(frozen=True)
class ToolDefinition:
    name: str
    description: str
    required_args: tuple[str, ...]
    risk: str  # "read" | "write"
    handler: Callable[[dict[str, Any]], dict[str, Any]]

    def openai_schema(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "description": self.description,
            "parameters": {
                "type": "object",
                "properties": {k: {"type": "string"} for k in self.required_args},
                "required": list(self.required_args),
                "additionalProperties": False,
            },
        }
```

Two details matter enormously in practice:
- **`additionalProperties: False`**: Pairs with strict tool calling to prevent models from hallucinating unexpected flags (like injecting `force=true` into a release call).
- **Code-enforced `risk: "read" | "write"`**: Risk boundaries live in runtime metadata rather than system-prompt prose ("please ask nicely before writing"). Prompts can be overridden by injection; `if tool_def.risk == "write"` in Python cannot.

### 2. Turn Contract Violations into Bounded Observations (Before / After)

When a model invents a nonexistent tool name or drops a required parameter, crashing the whole run throws away all accumulated context:

```python
# Before (brittle): crashes the run and denies the model a chance to self-correct
tool_def = self.tools[turn.tool_name]        # Raises KeyError
result = tool_def.handler(turn.tool_args)    # Crashes on missing argument

# After (AgentForge): feed structured contract errors back as tool observations
if tool_name not in self.tools:
    state.messages.append({
        "role": "tool",
        "tool_call_id": turn.call_id or f"err_{state.step}",
        "content": canonical_json({"error": f"Tool not allowed: {tool_name}"}),
    })
    continue
tool_def = self.tools[tool_name]
missing = [k for k in tool_def.required_args if k not in turn.tool_args]
if missing:
    state.messages.append({
        "role": "tool",
        "tool_call_id": turn.call_id or f"err_{state.step}",
        "content": canonical_json({"error": f"Missing required args: {missing}"}),
    })
    continue
```

Because the loop enforces `if state.step >= self.max_steps:` at the top of every iteration, letting the model recover from schema mistakes stays strictly bounded: good models fix their arguments on the very next turn, while hopeless loops terminate cleanly as `budget_exhausted`.

### 3. SHA-256 Intent Digests and Fail-Closed Approval Resume

Canonical JSON serialization is essential here. Dictionary key ordering varies across model outputs—`{"a": 1, "b": 2}` and `{"b": 2, "a": 1}` represent the exact same intent, yet naive serialization hashes them differently. `canonical_json()` enforces `sort_keys=True, separators=(",", ":")` so identical intents always produce the exact same `action_digest`:

```python
idem_key = f"{state.run_id}:{tool_name}:{sha256_text(canonical_json(turn.tool_args))[:12]}"
action_digest = sha256_text(canonical_json({"tool": tool_name, "args": turn.tool_args}))
if tool_def.risk == "write" and approved_action_digest != action_digest:
    state.phase = "waiting_approval"
    state.stop_reason = "hitl_approval_required"
    state.pending_action = {
        "call_id": turn.call_id or f"call_{state.step}",
        "tool": tool_name,
        "args": turn.tool_args,
        "idempotency_key": idem_key,
        "digest": action_digest,
    }
    break
```

When an external workflow resumes the checkpoint via `runtime.run(resumed_state, approved_action_digest=...)`, the runtime validates `approved_action_digest != expected_digest` before executing anything:
- On mismatch or missing digest: transitions to `phase = "failed"`, `stop_reason = "approval_digest_mismatch"`, marks the root OTel span `ERROR`, and returns with **zero side effects**.
- On exact match: clears `pending_action`, returns to `running`, executes the approved mutation through `_execute_tool_with_idempotency`, appends the tool observation, and resumes the model loop.

### 4. Idempotency Receipts & Trust-Boundary Labels

Look closely at the layered safeguards inside `_execute_tool_with_idempotency`:

```python
def _execute_tool_with_idempotency(
    self,
    state: AgentState,
    tool_name: str,
    args: dict[str, Any],
    idempotency_key: str,
    *,
    parent_span_id: str,
) -> dict[str, Any]:
    intent_digest = sha256_text(canonical_json({"tool": tool_name, "args": args}))
    if idempotency_key in state.idempotency_receipts:
        prev = state.idempotency_receipts[idempotency_key]
        require(
            prev["intent_digest"] == intent_digest,
            f"Idempotency key conflict for {idempotency_key}",
        )
        return {"replayed": True, "result": prev["result"]}
    ...
    res = self.tools[tool_name].handler(args)
    state.idempotency_receipts[idempotency_key] = {"intent_digest": intent_digest, "result": res}
    return {"replayed": False, "trust_label": "untrusted_tool_output", "result": res}
```

Three high-leverage invariants are working together:
1. **Duplicate suppression**: If retries or replayed turns invoke the same `(run_id, tool_name, args)` again, the runtime returns the cached receipt with `"replayed": True` without firing the side-effecting handler a second time.
2. **Conflict detection**: If two different payloads ever collide on the same `idempotency_key`, `require(prev["intent_digest"] == intent_digest, ...)` aborts immediately rather than returning the wrong cached receipt.
3. **Untrusted-output tagging**: Every fresh tool response carries `"trust_label": "untrusted_tool_output"`, drawing an explicit boundary between trusted runtime fields and external data.

### 5. Zero-Dependency JSON Checkpoints on `AgentState`

```python
def to_checkpoint_json(self) -> str:
    return canonical_json(asdict(self))

@classmethod
def from_checkpoint_json(cls, raw: str) -> "AgentState":
    data = json.loads(raw)
    return cls(**data)
```

Because every field on `AgentState` (`messages`, `pending_action`, `idempotency_receipts`, token counters, step count) is plain JSON data, checkpoints persist cleanly to PostgreSQL, Redis, or object storage without ever touching `pickle` (which carries arbitrary code-execution risks on deserialization).

## Hands-On Verification: HITL Pause, Bad-Digest Rejection & Idempotent Replay

### 1. Run the HITL & Checkpoint Unit Test

**Bash (macOS / Linux)**

```bash
cd content/example-projects/en/agentforge/examples
python3 -m unittest test_agentforge.AgentForgeTests.test_hitl_checkpoint_resume_and_idempotency -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/en/agentforge/examples
python -m unittest test_agentforge.AgentForgeTests.test_hitl_checkpoint_resume_and_idempotency -v
```

### 2. Inspect Checkpoint JSON & Verify Duplicate-Call Deduplication

Run this snippet to inspect `pending_action` inside a serialized checkpoint and verify that two identical scripted write calls execute the underlying handler only once:

**Bash (macOS / Linux)**

```bash
python3 -c '
import json, agentforge_core as af
writes = []
tools = [af.ToolDefinition("deploy", "Deploy build", ("ver",), "write", lambda a: writes.append(a["ver"]) or {"deployed": a["ver"]})]
client = af.ScriptedMockClient([
    af.ModelTurnResult("tool_call", "deploying", "deploy", {"ver": "v3.0"}, "c1", 30, 10),
    af.ModelTurnResult("tool_call", "retry same deploy", "deploy", {"ver": "v3.0"}, "c2", 40, 10),
    af.ModelTurnResult("final", "done", input_tokens=50, output_tokens=8),
])
rt = af.AgentForgeRuntime(client, tools)
paused = rt.run(af.AgentState(run_id="r-idem", goal="deploy v3.0"))
cp = paused.to_checkpoint_json()
print("Checkpoint pending_action:", json.loads(cp)["pending_action"])
restored = af.AgentState.from_checkpoint_json(cp)
digest = restored.pending_action["digest"]
done = rt.run(restored, approved_action_digest=digest)
print("Final phase:", done.phase, "Actual write executions:", len(writes))
'
```

**PowerShell (Windows)**

```powershell
python -c "import json, agentforge_core as af; writes = []; tools = [af.ToolDefinition('deploy', 'Deploy build', ('ver',), 'write', lambda a: writes.append(a['ver']) or {'deployed': a['ver']})]; client = af.ScriptedMockClient([af.ModelTurnResult('tool_call', 'deploying', 'deploy', {'ver': 'v3.0'}, 'c1', 30, 10), af.ModelTurnResult('tool_call', 'retry same deploy', 'deploy', {'ver': 'v3.0'}, 'c2', 40, 10), af.ModelTurnResult('final', 'done', input_tokens=50, output_tokens=8)]); rt = af.AgentForgeRuntime(client, tools); paused = rt.run(af.AgentState(run_id='r-idem', goal='deploy v3.0')); cp = paused.to_checkpoint_json(); print('Checkpoint pending_action:', json.loads(cp)['pending_action']); restored = af.AgentState.from_checkpoint_json(cp); done = rt.run(restored, approved_action_digest=restored.pending_action['digest']); print('Final phase:', done.phase, 'Actual write executions:', len(writes))"
```

Even though the scripted model emits `deploy({"ver": "v3.0"})` twice in a row, `Actual write executions` stays **`1`**.

## Engineering Tradeoffs & Common Pitfalls

| Dimension | AgentForge Baseline | Distributed Production Upgrade | Common Pitfall |
|---|---|---|---|
| Approval scope | `approved_action_digest` passed into `run()` | **Single-use approval nonce** + TTL expiration + approver identity audit log | Be explicit whether a single approval covers only the paused step or allows replaying an already-completed idempotent receipt |
| Idempotency durability | Stored in `AgentState.idempotency_receipts` | Persist in transactional DB (`UNIQUE(idempotency_key)`) and forward `Idempotency-Key` HTTP headers downstream | In-state receipts alone cannot guard against crashes between downstream execution and checkpoint commit; propagate keys end to end |
| Argument validation | Required-key presence + `additionalProperties: False` | Pydantic v2 / JSON Schema validation for enums, numeric bounds, regexes, and max lengths | Checking only `k in args` still admits empty strings (`{"version": ""}`) or oversized payloads; layer domain validators on write handlers |
| Checkpoint schema evolution | Direct `cls(**json.loads(raw))` | Add `schema_version` and explicit forward-migration hooks | Deploying a release that renames or removes a field breaks deserialization of yesterday's `waiting_approval` checkpoints with `TypeError` |
| Serialization format | Canonical JSON (`canonical_json`) | Versioned JSON / Protobuf + encryption at rest for sensitive `pending_action` payloads | Never persist checkpoints with `pickle`—tampering with stored blobs yields arbitrary remote code execution on restore |

## Self-Check Questions

1. **Why does `AgentForgeRuntime` require `approved_action_digest` to match `pending_action["digest"]` on resume instead of accepting a simple `approve: bool = True` flag?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- A boolean `approve=True` only signals that someone clicked approve; it does not cryptographically bind that approval to the exact tool name and arguments rendered in the review UI.
- In asynchronous approval workflows, stale UI tabs, concurrent updates, or replay attacks can alter the pending action between review and execution. Binding approval to `sha256(canonical_json({"tool": tool_name, "args": args}))` ensures even a single-character change (such as `"staging"` -> `"prod"`) fails closed with `approval_digest_mismatch`.

</details>

2. **Suppose `deploy_release` succeeds on the production cluster, but power fails before `state.idempotency_receipts` is written to checkpoint storage. When the worker restarts from the previous checkpoint, does the in-state receipt table prevent a second deployment? How do you eliminate that window?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **No.** That is the classic dual-write atomicity gap: the older checkpoint lacks the receipt, so the recovered runtime believes the tool never ran and calls `deploy_release` again.
- **Root fix**: Pass `idem_key` (`run_id:tool_name:args_hash`) downstream as an `Idempotency-Key` header so the deployment service deduplicates inside its own transactional database, and pair it with a transactional outbox (`PENDING -> COMMITTED`) or durable execution engine (e.g., Temporal activities).

</details>

3. **Why does `_execute_tool_with_idempotency` catch tool handler exceptions and return `{"replayed": False, "error": ...}` instead of crashing `run()`? Which errors should still abort immediately instead of looping?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Why return structured errors**: Many tool failures (`FileNotFoundError`, non-unique patch match, invalid query syntax) are recoverable semantic errors. Returning the error as a `role: "tool"` observation—bounded by `max_steps`—lets the model inspect the cause and repair its next call.
- **When to fail fast**: Infrastructure outages, revoked credentials, sandbox-escape alerts, cost-cap breaches, and `Idempotency key conflict` should abort immediately rather than letting the model probe boundaries. Notice that `require(prev["intent_digest"] == intent_digest)` intentionally sits outside the `try` block so key conflicts fail fast.

</details>

4. **If you ship a new release that adds `approved_by: str = ""` to `AgentState`, can `from_checkpoint_json()` load checkpoints saved by the previous release? What if you delete or rename an existing field?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Adding a field with a default**: `cls(**data)` succeeds cleanly because Python supplies the default `""`.
- **Deleting or renaming a field**: Old checkpoints still include the removed key, causing `cls(**data)` to crash with `TypeError: unexpected keyword argument`. Production systems version every checkpoint (`schema_version`) and run explicit migration functions during deserialization.

</details>

## Navigation & Related Courses

- Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/01-dual-mode-provider-client-and-token-ledger|01 Dual-Mode Provider Client & Token Ledger]] · Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/03-acl-hybrid-rag-and-tiered-memory|03 ACL Hybrid RAG & Tiered Memory]]
- Related courses: [[Knowledge/AI Agent Engineer/docs-EN/tool-calling/00-index|Tool Calling & ACI Tool Design]] · [[Knowledge/AI Agent Engineer/docs-EN/agent-core/00-index|Agent Core Runtime]] · [[Knowledge/AI Agent Engineer/docs-EN/agentic-patterns-and-workflows/00-index|Agentic Patterns & Durable Workflows]] · [[Knowledge/AI Agent Engineer/docs-EN/ai-safety/00-index|Agent Security & Defense in Depth]]

## References

- [Anthropic Engineering — Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI Documentation — Function Calling & Strict JSON Schemas](https://platform.openai.com/docs/guides/function-calling)
- [Stripe Engineering — Designing Robust and Predictable APIs with Idempotency](https://stripe.com/blog/idempotency)
- [OWASP GenAI Security Project — Excessive Agency & Human-in-the-Loop Controls](https://genai.owasp.org/)
