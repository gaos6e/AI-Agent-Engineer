---
title: "Cross-Agent Budget Control, Cascading Failures (ASI08), and Human-in-the-Loop Takeover"
tags:
  - multi-agent
  - owasp-asi08
  - cascading-failures
  - budget-control
  - human-in-the-loop
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 多Agent协作与互操作协议/04-跨Agent预算控制级联失败与人在回路.md
translation_source_hash: 70f43366c180eaa145957b612523c5658eb818521ec78e9c40b8cbf03823046e
translation_route: zh-CN/多Agent协作与互操作协议/04-跨Agent预算控制级联失败与人在回路
translation_default_route: zh-CN/多Agent协作与互操作协议/04-跨Agent预算控制级联失败与人在回路
---

# Cross-Agent Budget Control, Cascading Failures (ASI08), and Human-in-the-Loop Takeover

> [!abstract] Core Mental Model
> - **Without a shared global budget tree, independent retries turn a multi-agent graph into a self-inflicted DDoS**: giving each layer `max_retries=3` across three delegation levels multiplies a single flaky dependency into a $3^3 = 27\times$ retry storm.
> - **OWASP Agentic Top 10 flags Cascading Failures (ASI08) as a first-class production risk**: one hallucination, poisoned observation, or timeout propagates across delegation edges, compounding costs and triggering destructive downstream actions.
> - **Human-in-the-Loop (HITL) is a stateful takeover protocol, not a cosmetic modal**: production platforms separate pre-execution approvals, mid-flight escalation takeovers, and instant global kill switches that stop zombie subagents cleanly.

## How "Three Retries Per Layer" Took Down Production

An enterprise ops platform built a three-tier automated incident-response crew:
- `Incident Commander` (root orchestrator, retries failed sub-tasks up to 3x);
- `Service Diagnostics` (3 specialist subagents, each retrying tool failures up to 3x);
- `Log Query Worker` (lowest tier, wrapping an HTTP client configured with 3x automatic retries).

One afternoon, a brief garbage-collection pause pushed log-cluster latency from 200ms to 8 seconds—just past the 5-second read timeout. Within 12 seconds:
1. `Log Query Worker` retried every query 3 times;
2. `Service Diagnostics` saw a failed subtask and invoked the worker 3 more times ($3 \times 3 = 9$);
3. `Incident Commander` saw three failed diagnostics and replanned 3 rounds ($3^3 = 27\times$ traffic amplification)—while stuffing every prior traceback into the prompt until context ballooned from 4K to 64K tokens;
4. Worse still, reasoning over truncated error logs on round 2, the Commander misdiagnosed a "cache storm" and instructed a remediation agent to restart production Redis nodes.

That is a textbook **OWASP Agentic Top 10 — ASI08: Cascading Failures** incident: a localized transient glitch amplified by nested retries, shared-context distortion, and unguarded delegation edges into a multi-system outage.

## Four Lines of Defense Against Cascading Failures

```mermaid
flowchart TD
    ROOT["Root Request: Shared BudgetTree (Steps / Cost / Deadline / Max Depth)"] --> A["Lead Agent (Depth=0)"]
    A -- "Attenuated child slice (<= parent remaining)" --> B1["Subagent 1 (Depth=1)"]
    A -- "Attenuated child slice" --> B2["Subagent 2 (Depth=1)"]

    B1 --> CB{"Bulkhead + Circuit Breaker"}
    CB -- "Open (dependency unhealthy)" --> FAST["Fail Fast + Propagate blocked to Dependents"]
    CB -- "Closed (healthy)" --> EXEC["Execute Scoped Capability (Least Privilege)"]

    FAST --> HITL{"Risk / Conflict / Budget Threshold Tripped?"}
    EXEC --> HITL
    HITL -- "High-risk write / conflict / breaker open" --> TAKEOVER["Durable Pause -> Approval / Takeover / Kill Switch"]
    HITL -- "Clean" --> OK["Return Verified Deliverable"]
```

### 1. Hierarchical Shared Budget Trees

Never let every subagent invent its own local cap. Anchor every delegation chain to one **atomic root budget**:
- **Monotonic attenuation**: a child's steps, dollar ceiling, and absolute `deadline_monotonic` can **never exceed its parent's remaining allowance**, and every consumption debits the root atomically.
- **Hard `max_delegation_depth`**: cap nesting depth at 2 or 3 to make cyclic delegation (`A -> B -> A`) and fork-bomb subagent spawning structurally impossible.

### 2. Defeating Retry Amplification: Single-Layer Retries & Deadline Propagation

- **Retry only at the leaf I/O boundary**: when a subagent returns `RetryExhausted` or `CircuitOpen`, the parent must **not** wrap another retry loop around it—degrade cleanly or escalate.
- **Propagate absolute deadlines, not relative timeouts**: if the root request has 4 seconds remaining, downstream workers must never launch a 20-second LLM call that will only be discarded on arrival.

### 3. Bulkheads, Semantic Circuit Breakers, and Fixed-Point Blocking

- **Capability attenuation**: a child agent's effective permissions must always equal the **intersection** of its role allowlist and what its parent explicitly delegated (stopping ASI03 privilege abuse from compounding ASI08 cascades).
- **Semantic & infrastructure circuit breakers**: trip the breaker not only on HTTP 5xx spikes, but also on repeated schema failures or idempotency conflicts from a flaky remote agent.
- **Fixed-point failure propagation**: as implemented in Lesson 08's `collaboration_simulator.py`, once task `T1` fails, is denied, or enters `needs_review`, immediately mark every direct and transitive dependent `blocked` so downstream agents never execute on missing preconditions.

### 4. Three-Tier Human-in-the-Loop (HITL) Protocol

1. **Pre-execution approval gate**: pause durably before irreversible writes with bound intent fingerprints and TTL expiration.
2. **Mid-flight escalation & takeover**: on conflicts (`needs_review`), circuit-breaker trips, or 80% budget burn without convergence, freeze autonomous execution and hand the operator the full trace, state snapshot, and explicit resume/override/cancel options.
3. **Global kill switch**: revoke a `root_run_id` or `tenant_id` lease instantly; every child agent checks liveness before every model and tool call so zombie subagents cannot keep spending or mutating state.

## Practical Code: Thread-Safe Shared Budget Tree & Kill Switch

```python
import threading
import time
from dataclasses import dataclass, field


class BudgetExhaustedError(RuntimeError):
    """Raised when global or local step, cost, depth, or deadline caps are breached."""


class RunAbortedError(RuntimeError):
    """Raised immediately across all child agents when the global kill switch fires."""


@dataclass
class SharedBudgetRoot:
    """Atomic global budget ledger and kill switch shared by an entire agent tree."""

    max_total_steps: int
    max_total_cost_usd: float
    deadline_monotonic: float
    max_delegation_depth: int = 2
    steps_used: int = 0
    cost_used_usd: float = 0.0
    aborted_reason: str | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def abort(self, reason: str) -> None:
        with self._lock:
            self.aborted_reason = reason

    def check_alive(self) -> None:
        with self._lock:
            if self.aborted_reason is not None:
                raise RunAbortedError(f"Run aborted by kill switch: {self.aborted_reason}")
            if time.monotonic() >= self.deadline_monotonic:
                raise BudgetExhaustedError("Global deadline exceeded")

    def consume(self, *, steps: int = 1, cost_usd: float = 0.0) -> None:
        with self._lock:
            if self.aborted_reason is not None:
                raise RunAbortedError(f"Run aborted by kill switch: {self.aborted_reason}")
            if time.monotonic() >= self.deadline_monotonic:
                raise BudgetExhaustedError("Global deadline exceeded")
            if self.steps_used + steps > self.max_total_steps:
                raise BudgetExhaustedError(
                    f"Global step budget exceeded ({self.steps_used + steps} > {self.max_total_steps})"
                )
            if self.cost_used_usd + cost_usd > self.max_total_cost_usd:
                raise BudgetExhaustedError(
                    f"Global cost cap exceeded (${self.cost_used_usd + cost_usd:.4f} > ${self.max_total_cost_usd:.4f})"
                )
            self.steps_used += steps
            self.cost_used_usd += cost_usd


@dataclass
class AgentBudgetSlice:
    """Scoped child allowance that can never exceed parent remaining or root limits."""

    root: SharedBudgetRoot
    depth: int
    local_max_steps: int
    local_max_cost_usd: float
    local_steps_used: int = 0
    local_cost_used_usd: float = 0.0

    def spawn_child(self, *, child_max_steps: int, child_max_cost_usd: float) -> "AgentBudgetSlice":
        self.root.check_alive()
        next_depth = self.depth + 1
        if next_depth > self.root.max_delegation_depth:
            raise BudgetExhaustedError(
                f"Delegation depth {next_depth} exceeds max_delegation_depth={self.root.max_delegation_depth}"
            )
        parent_rem_steps = max(0, self.local_max_steps - self.local_steps_used)
        parent_rem_cost = max(0.0, self.local_max_cost_usd - self.local_cost_used_usd)
        if parent_rem_steps == 0:
            raise BudgetExhaustedError("Parent agent has zero remaining step budget to delegate")
        return AgentBudgetSlice(
            root=self.root,
            depth=next_depth,
            local_max_steps=min(child_max_steps, parent_rem_steps),
            local_max_cost_usd=min(child_max_cost_usd, parent_rem_cost),
        )

    def charge(self, *, steps: int = 1, cost_usd: float = 0.0) -> None:
        if self.local_steps_used + steps > self.local_max_steps:
            raise BudgetExhaustedError("Subagent local step budget exceeded")
        if self.local_cost_used_usd + cost_usd > self.local_max_cost_usd:
            raise BudgetExhaustedError("Subagent local cost cap exceeded")
        # Debit global root atomically first, then update local counters
        self.root.consume(steps=steps, cost_usd=cost_usd)
        self.local_steps_used += steps
        self.local_cost_used_usd += cost_usd
```

### Cross-Platform Retry-Amplification Check

```bash
# macOS / Linux (Bash)
python3 -B -c "
for depth in (1, 2, 3, 4):
    print(f'depth={depth}, retries_per_layer=3 -> worst-case calls={3**depth}x')
"
```

```powershell
# Windows (PowerShell)
python -B -c "
for depth in (1, 2, 3, 4):
    print(f'depth={depth}, retries_per_layer=3 -> worst-case calls={3**depth}x')
"
```

## OWASP ASI08 Failure Chains and Deterministic Defenses

| Cascading Failure Vector | Early Warning Signal | Deterministic Control | Recovery / Takeover Path |
| --- | --- | --- | --- |
| **Multiplicative retry storm** | Timeout spikes + exponential call volume | Leaf-only retries + `SharedBudgetRoot` + deadline propagation | Trip circuit breaker; return `degraded` fast |
| **Shared-memory hallucination poisoning** | Unverified claims written into shared memory | Require evidence provenance tags; block overwrites of verified facts | Isolate in `needs_review`; operator scrub |
| **Cross-agent privilege escalation** | Low-trust agent tricks privileged agent into mutating state | Capability attenuation + separate pre-execution approval gate | Deny unauthorized delegation + security alert |
| **Runaway subagent fan-out** | Orchestrator spawns endless child tasks to bypass local caps | Hard `max_delegation_depth` + root cost cap + kill switch | Revoke root run lease; salvage partial outputs |

## Self-Check

1. In `AgentBudgetSlice.charge()`, why must `self.root.consume(...)` run **before** incrementing `self.local_steps_used`? What breaks if the order is reversed?

<details>
<summary>Show Reference Answer & Explanation</summary>

If local counters increment first and `root.consume()` raises `BudgetExhaustedError`, the local slice records steps that never actually executed—corrupting audit counts. Using `root.consume()` under `root._lock` as the single atomic linearization point guarantees concurrent sibling agents can never race past the global ceiling and keeps local and global telemetry consistent.

</details>

2. Your `Orchestrator` can read production databases and send customer emails, while `ResearchSubagent` browses public web pages. What two boundaries stop an indirect prompt injection on a web page from cascading into data exfiltration?

<details>
<summary>Show Reference Answer & Explanation</summary>

1. **Privilege attenuation**: `ResearchSubagent` receives strictly read-only web tools and **never** inherits database or email credentials, making direct exfiltration physically impossible.
2. **Untrusted-observation boundary**: treat `ResearchSubagent`'s return value as untrusted structured data validated against a narrow schema, and keep external email sending guarded by recipient allowlists and pre-execution human approval so injected instructions cannot hijack the privileged parent.

</details>

3. Why is putting a "Cancel" button solely on the root orchestrator insufficient for stopping a runaway multi-agent graph?

<details>
<summary>Show Reference Answer & Explanation</summary>

In concurrent or distributed multi-agent graphs, child workers and remote A2A tasks continue running asynchronously even after the root stops—creating **zombie subagents** that still burn tokens or commit queued writes. Cancellation must propagate via a shared abort flag (`aborted_reason`), lease revocation, or remote `tasks/cancel` calls checked before every LLM and tool invocation.

</details>

## References

- OWASP GenAI Security Project, *OWASP Top 10 for Agentic Applications (2026) — ASI08 Cascading Failures*: https://genai.owasp.org/
- Google SRE Book, *Addressing Cascading Failures*: https://sre.google/sre-book/addressing-cascading-failures/
- Related Lessons: [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]] and [[multi-agent-and-protocols/08-capstone-multi-agent-simulation-and-a2a-validation|08-Capstone Project]]
