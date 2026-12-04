---
title: "Unified Environment Interaction Contract"
aliases:
  - Environment Agent Loop
  - Observation-Action Contract
tags:
  - environment-agent
  - observation-action-loop
  - runtime
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 环境型Agent与沙箱/01-统一的环境交互契约.md
translation_source_hash: aa48a3a8aefb07ccf32b35a1a63138cfc7bed9962a9c2a76d274e5e43e162584
translation_route: zh-CN/环境型Agent与沙箱/01-统一的环境交互契约
translation_default_route: zh-CN/环境型Agent与沙箱/01-统一的环境交互契约
---

# Unified Environment Interaction Contract

> [!abstract] Core Mental Model
> - **Never conflate four distinct state layers**: authoritative external reality (Environment State), versioned partial snapshots (Observation), durable deterministic controls (Runtime State), and prompt slices (Model Context) serve completely different purposes.
> - **A sensible plan is not execution authority**: user goals, model proposals, scoped delegations, short-lived signed approvals, and external adapter receipts are five separate pieces of evidence—web text, terminal output, and model reasoning can never grant themselves permissions.
> - **One deterministic control state machine rules every environment**: by pushing schema gates, signed approvals, budgets, pending intents, and independent verifiers into an out-of-model runtime, browser, desktop, and coding adapters inherit the exact same safety guarantees.

## Problem and Intuition: Why Hiding Control Logic Inside Prompts Always Breaks

On the surface, a browser agent clicking web forms, a desktop agent automating spreadsheets, and a coding agent patching Git repos look like three unrelated systems. In production, they fail in the exact same four ways:

- **Stale observations**: the model acts on a 3-second-old screenshot or file read while the page navigated or a teammate edited the file underneath it.
- **Data promoted into instructions**: malicious text inside a ticket, hidden HTML `<div>`, or `pytest` log tricks the model into redirecting a payment or deleting files.
- **Ambiguous write timeouts**: a backend write succeeds right before a network timeout; checking chat history tricks the agent into retrying and double-charging the user.
- **Self-certified completion**: the model announces "All done!" while the actual database transaction rolled back.

Fixing these with prompt patches per environment never scales. Clean architecture follows one separation: **the model proposes the next structured action; a deterministic out-of-model runtime owns validation, authorization, approval, sandboxing, persistence, and verification.**

## Architecture and Core Mechanics

### 1. Five Pieces of Evidence That Cannot Substitute for Each Other

A prompt saying "handle today's refund queue" states a **user goal**—it does not prove which service account to use or authorize wiring funds to an arbitrary IBAN pasted inside a ticket body. Model, validate, and expire these five facts separately:

| Evidence | Authoritative Source | What It Proves | What It Never Replaces |
| --- | --- | --- | --- |
| **User / Service Goal** | Authenticated request / work item | Desired outcome, permitted purpose, stopping rules | Tool capability or write authorization |
| **Model Plan (Proposal)** | Disposable inference over latest Observation | Candidate next step and replanning rationale | User consent or valid policy scope |
| **Delegation & Policy** | Identity provider, policy service, or trusted runtime | Binds `subject`, purpose, scope, budgets, and expiry to `run_id` | Cannot originate from webpages, PR comments, or prompts |
| **Exact Approval** | Short-lived signature from a trusted approver over normalized intent | Authorizes **one specific high-impact mutation** (target, amount, environment fingerprint, nonce) | Blanket "keep running" authorization |
| **Adapter Receipt** | Authoritative response from environment adapter / backend | Reconciles whether an external side effect actually committed | Proof that stale goals or expired approvals remain valid |

Track a clean minimal identity chain: `subject / service principal → signed delegation → runtime run_id → scoped adapter credential → external actor`. Record stable IDs and digests for audit while keeping long-lived secrets and raw PII strictly out of model context.

### 2. Four Distinct State Layers

| Layer | Engineering Nature | Examples | Classic Anti-Pattern |
| --- | --- | --- | --- |
| **Environment State** | Authoritative external ground truth (often only partially observable) | Backend order DB, OS filesystem, Git worktree | Treating chat summaries as live external truth |
| **Observation** | Bounded, permission-scoped, versioned projection at time $t$ | AXTree summary, screenshot, test stdout | Treating observations as trusted instructions or timeless facts |
| **Runtime State** | Durable deterministic control facts | `step`, budgets, signed approvals, receipts, HMAC checkpoints | Storing control facts only in RAM or LLM transcript text |
| **Model Context** | Curated token window for the current inference turn | Goal, relevant observation, constraints, redacted summary | Using the prompt window as a database or compliance audit log |

### 3. The Unified Controlled Observation–Action Loop

```mermaid
flowchart LR
    I["Reproducible Initial State I0"] --> O["Adapter Emits Versioned Observation"]
    O --> M["Model Emits Structured Action Proposal"]
    M --> C{"Runtime Contract Gate (Schema / Scope / Permission)"}
    C -- "Rejected" --> X["Log Rejection & Decrement Proposal Budget"]
    C -- "Passed" --> H{"Requires Human Approval?"}
    H -- "No" --> W["Persist Pending Intent Before Write"]
    H -- "Yes" --> P["Out-of-Model Control Plane Registers Signed Approval"]
    P --> Q{"Signature / Env Fingerprint / Nonce / Dual Expiry Valid?"}
    Q -- "Invalid or Denied" --> X
    Q -- "Valid" --> R{"Re-Check Freshness at Execution Time"}
    R -- "Binding Broken" --> X
    R -- "Wall-Clock Expired" --> Z["Preserve Evidence & Freeze Pending"]
    Z -- "Fresh Exact Approval Bound to Current Env" --> P
    R -- "Valid & Fresh" --> W
    W --> A["Sandboxed Adapter Executes Action"]
    X --> B{"Proposal Budget Remaining?"}
    B -- "Yes: Re-Observe" --> O
    B -- "No" --> F["Explicit Failed Terminal State + Evidence"]
    A --> E["Environment Transition + Authoritative Receipt"]
    E --> T["Update Trace & HMAC Checkpoint"]
    T --> V{"Independent Verifier Checks Ground Truth"}
    V -- "Incomplete" --> O
    V -- "Verified / Failed / Cancelled" --> F
```

## Concrete Code: Fail-Closed Action Schema vs. Self-Approval Traps

Compare a vulnerable dict-based handler against a strict Python 3.12+ contract aligned with Lesson 07's `environment_runtime.py`:

### Before (Vulnerable: Model Can Self-Approve and Mutate Stale State)

```python
from typing import Any

def execute_unsafe(action: dict[str, Any], adapter: Any) -> dict[str, Any]:
    # Hazard 1: accepts "approved": True directly from untrusted model JSON!
    # Hazard 2: ignores environment_version, mutating blindly on stale observations!
    if action.get("risk") == "write" and not action.get("approved"):
        raise PermissionError("Needs approval")
    return adapter.apply(action["kind"], action["params"])
```

### After (Hardened: Closed Schema + Version Pinning + Canonical Intent Digest)

```python
from dataclasses import dataclass
from typing import Any, Literal
import hashlib
import json

RiskLevel = Literal["read_only", "reversible_write", "external_write"]

@dataclass(frozen=True)
class ActionProposal:
    action_id: str
    kind: str
    params: dict[str, Any]
    environment_version: int
    preconditions: tuple[str, ...]
    risk: RiskLevel
    deadline_proposal: int
    idempotency_key: str | None = None

    @classmethod
    def from_model_dict(cls, raw: dict[str, Any]) -> "ActionProposal":
        # Fail closed on unknown fields so the model can never smuggle "approved": true
        allowed = {
            "action_id", "kind", "params", "environment_version",
            "preconditions", "risk", "deadline_proposal", "idempotency_key",
        }
        unknown = set(raw.keys()) - allowed
        if unknown:
            raise ValueError(f"Rejected unknown action fields (fail-closed): {sorted(unknown)}")
        risk = raw["risk"]
        if risk != "read_only" and not raw.get("idempotency_key"):
            raise ValueError("Mutating actions must declare a deterministic idempotency_key")
        return cls(
            action_id=str(raw["action_id"]),
            kind=str(raw["kind"]),
            params=dict(raw["params"]),
            environment_version=int(raw["environment_version"]),
            preconditions=tuple(raw["preconditions"]),
            risk=risk,
            deadline_proposal=int(raw["deadline_proposal"]),
            idempotency_key=raw.get("idempotency_key"),
        )

    def intent_digest(self) -> str:
        """Canonical immutable digest bound into external approval signatures and idempotency."""
        canonical = json.dumps(
            {"kind": self.kind, "params": self.params, "risk": self.risk},
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        )
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()
```

Notice three interlocking defenses:
1. **`ActionProposal` omits `approved` completely** and rejects unknown keys fail-closed;
2. **Every mutating action binds `idempotency_key` and `intent_digest()`**, letting the out-of-model approval service sign exact `(task_id, run_id, action_id, idempotency_key, intent_digest, environment_instance_id, state_fingerprint, nonce)` tuples;
3. **Version + Instance + Fingerprint triple lock**: even if two sandboxes both sit at `environment_version == 1`, distinct instance IDs or state fingerprints prevent cross-instance replay.

## Engineering Tradeoffs and Common Pitfalls

| Anti-Pattern | Why It Fails in Production | Reliable Control |
| --- | --- | --- |
| **Observation as Instruction** | Malicious webpage or log text hijacks the next tool call | Tag all external observations as untrusted data; resolve permissions solely via Policy Service |
| **Proposal as Execution** | Raw LLM output hits OS/shell without schema or version checks | Validate schema, allowlists, and `environment_version` before touching any adapter |
| **Step Budget Without Proposal Budget** | Model loops infinitely submitting rejected proposals at step 0 | Enforce hard ceilings on both `proposal_count` and `executed_steps` |
| **Self-Reported Completion** | Hallucinated "Done!" leaves half-broken external state | Require an independent verifier inspecting ground truth at the latest environment version |

## Self-Check

1. Why must `ActionProposal` forbid any `approved` field in its schema and force approvals through an out-of-model control plane (`register_approval`)?

<details>
<summary>Show Reference Answer & Explanation</summary>

The LLM consumes untrusted external observations (webpages, tickets, logs) and must be treated as an **untrusted proposer**. Allowing `approved: true` inside the action schema lets prompt injection or hallucination self-approve risky actions. Isolating approval registration and signing keys outside the model process ensures approvals cannot be forged.

</details>

2. If an approval already binds `environment_version: 3`, why must it also bind `environment_instance_id` and `state_fingerprint`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Small integer versions collide easily: (1) **cross-instance replay**, where a different sandbox or tenant container also sits at `version == 3`; and (2) **out-of-band drift**, where an external user or job modified files/records without bumping the local runtime's counter. Binding all three proves the exact target state approved is the exact state being mutated.

</details>

3. Why should a production runtime enforce both a `step_budget` (executed actions) and a separate `proposal_budget` (model action proposals)?

<details>
<summary>Show Reference Answer & Explanation</summary>

If you count only executed actions, a model stuck repeatedly proposing disallowed paths, invalid schemas, or stale versions gets rejected at the contract gate with `executed_steps == 0`—looping forever and draining your LLM budget. A dedicated `proposal_budget` guarantees bounded convergence to an explicit `failed` terminal state.

</details>

4. An approved write timed out before returning to the model, and the agent restarted. Why can't you inspect the previous assistant turn ("I submitted the order") to decide whether to skip or retry?

<details>
<summary>Show Reference Answer & Explanation</summary>

Assistant prose lives in mutable Model Context, not authoritative Environment State or Runtime State. Instead, persist `pending_intent` and `idempotency_key` prior to execution, then query the adapter for the **authoritative receipt** keyed by `idempotency_key`: reuse on matching intent, execute once if absent, or freeze into `needs_review` on conflicting intent digests.

</details>

## Next Step

Apply this contract to live web applications in [[environment-agents-and-sandboxes/02-browser-agents-and-actionability|Browser Agents and Actionability]], covering ARIA accessibility trees, Set-of-Mark hybrid grounding, and Playwright actionability checks.

## Verified References

All sources below are primary papers or security guides verified on `2026-12-04`.

- Zhou et al., [WebArena: A Realistic Web Environment for Building Autonomous Agents](https://arxiv.org/abs/2307.13854)
- Xie et al., [OSWorld: Benchmarking Multimodal Agents for Open-Ended Tasks in Real Computer Environments](https://arxiv.org/abs/2404.07972)
- Jimenez et al., [SWE-bench (ICLR 2024)](https://openreview.net/forum?id=VTF8yNQM66)
- [OWASP AI Agent Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)
