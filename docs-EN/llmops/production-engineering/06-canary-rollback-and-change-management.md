---
title: "Canary, Rollback, and Change Management"
tags:
  - llmops
  - mlops
  - deployment
  - canary
aliases:
  - LLM Canary Deployment
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: LLMOps/02-生产工程/06-Canary、回滚与变更管理.md
translation_source_hash: a79130a72881529457624ea0a974dc82f7eb1d5cfcfe6a4eac3be4ad10307d59
translation_route: zh-CN/LLMOps/02-生产工程/06-Canary、回滚与变更管理
translation_default_route: zh-CN/LLMOps/02-生产工程/06-Canary、回滚与变更管理
---

# Canary, Rollback, and Change Management

> [!abstract] Core Mental Model
> - **Shadow traffic carries a lethal trap for tool-using agents**: if a shadowed instance invokes real email, ticketing, or database-write tools, it stops being a harmless shadow and starts creating duplicate production mutations—always intercept/mock write tools in shadow mode.
> - **Multi-turn conversations require deterministic sticky routing on `conversation_id` / `user_id`**: random per-request 5% splitting causes a user to flip versions mid-conversation, corrupting both UX and experiment attribution.
> - **Never treat "no alert fired" as proof to ramp up traffic**: sparse samples, delayed labels, or incomparable controls call for `PAUSE / INVESTIGATE`, not pushing from 5% to 50%.
> - **Roll back the entire immutable Release Manifest atomically, and know when a Kill Switch beats rollback**.

## Problem & Intuition: How a "Harmless 5% Canary + Shadow" Double-Emailed Every Customer

A support-agent team rolled out a new ticket workflow using random per-request 5% canary splitting alongside a 100% shadow replica. Within 30 minutes, two outages erupted:

1. **Shadow traffic triggered live side effects**: the shadow replica discarded chat replies, yet forgot to stub out the `send_followup_email` MCP tool—sending every customer two duplicate follow-up emails.
2. **Split-brain conversations**: turn 1 landed on the 95% baseline, turn 2 flipped to the 5% canary with a new tool schema, and shared response caches bled across versions—crashing active sessions.

## Shadow, Sticky Canary, and Automated Rollback State Machine

```mermaid
flowchart LR
    A["Frozen Immutable Release Manifest\nBound to candidate_gate_evidence_sha256"] --> B{"Offline Quality, Safety & Cost Gates Pass?"}
    B -->|"No"| R["BLOCK Release & Archive Evidence"]
    B -->|"Yes"| S["Sandboxed Shadow Traffic\nWrite tools forced to Dry-Run Mock; zero side effects"]
    S --> C["Sticky Canary (1% -> 5% -> 25%)\nDeterministic hash on conversation_id + Release-isolated cache"]
    C --> D{"Hard Safety / Overreach / Privacy Failure?"}
    D -->|"Yes"| I["Auto ROLLBACK + Incident Response\nRevert full Manifest + Reconcile external side effects"]
    D -->|"No"| E{"Concurrent Control comparison passes all gates\nAND sample/label coverage sufficient?"}
    E -->|"Conflicting / sparse / lagging labels"| P["PAUSE / INVESTIGATE\nHold traffic; never declare victory"]
    E -->|"All gates green"| F{"Reached 100% target traffic?"}
    F -->|"No"| C
    F -->|"Yes"| G["Promote to New Baseline + Continuous Drift Watch"]
```

## Comparing Four Progressive-Delivery Mechanisms

| Mechanism | Impacts Live Users? | Mandatory Isolation Guard | Primary Question Answered |
| --- | --- | --- | --- |
| **Offline Replay** | No (frozen dataset) | `family_id` isolation; no live writes | Did known tasks or critical slices regress? |
| **Shadow Traffic** | **Only safe if write tools are mocked/read-only** | Force all write tools into dry-run mock; log diffs to audit DB | Under real traffic mix, are latency, token count, and schemas healthy? |
| **Sticky Canary** | Yes (bounded 1%->5%->25%) | Deterministic session hashing + per-release cache keys + concurrent control | Do live SLOs, safety, and costs hold in real multi-turn loops? |
| **Controlled A/B Test** | Yes (randomized traffic) | Stratified randomization, power sizing, anti-interference | What is the causal business lift between two healthy versions? |

## Four Rules to Keep Canary Comparisons Uncontaminated

1. **Deterministic session stickiness**: hash `f"{experiment_id}:{conversation_id}"` so every turn of one conversation stays locked to the same release.
2. **Partition all response caches by `release_id`**: never let a canary hit a cached answer written by the baseline.
3. **Compare strictly against a concurrent Control group**: never compare today's canary to last Tuesday's baseline (seasonality and provider jitter destroy causality).
4. **Gate ramp-up on evidence sufficiency**: require minimum eligible counts, label coverage, critical-slice coverage, safety-check coverage, and label freshness on *both* canary and control before promoting.

## Concrete Code: Python 3.12+ Sticky Cohort Assigner & Shadow Write-Tool Guard

```python
from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Literal

Cohort = Literal["control", "canary"]


def assign_sticky_cohort(
    experiment_id: str,
    conversation_id: str,
    canary_percent: float,
) -> Cohort:
    """Deterministic session-level sticky assignment preventing mid-thread version flips."""
    if not (0.0 <= canary_percent <= 100.0):
        raise ValueError("canary_percent must be within [0, 100]")
    digest = hashlib.sha256(f"{experiment_id}:{conversation_id}".encode("utf-8")).digest()
    bucket = int.from_bytes(digest[:4], "big") % 10_000  # 0.01% granularity
    return "canary" if bucket < int(canary_percent * 100) else "control"


@dataclass(frozen=True)
class ToolDispatchPolicy:
    mode: Literal["live", "shadow"]
    write_tools: frozenset[str]


def guard_shadow_tool_execution(policy: ToolDispatchPolicy, tool_name: str) -> Literal["execute", "dry_run_mock"]:
    """Intercept all side-effecting write tools in shadow mode so shadows never double-mutate state."""
    if policy.mode == "shadow" and tool_name in policy.write_tools:
        return "dry_run_mock"
    return "execute"
```

## Full-Manifest Rollback vs. Emergency Kill Switches

- **Atomic Manifest Rollback**: revert code, prompt, context policy, RAG snapshot, tool schemas, routing, and guardrails together to the prior verified `release_id`.
- **When rollback isn't enough**: during an upstream provider outage, poisoned external knowledge source, or zero-day indirect injection campaign, yesterday's release is equally exposed—pull the **capability Kill Switch** (disable write tools, degrade to read-only RAG, or route to human agents).
- **Separate side-effect remediation**: rolling back code never un-sends emails or reverses DB writes; trigger audit reconciliation immediately.

## Self-Check

1. **Why can duplicating live traffic to a shadow calendar-and-email agent cause a severe production outage, and how do you make shadow traffic safe?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Shadow traffic is harmless only when side-effect-free. If the shadow agent remains connected to live write tools (`create_meeting`, `send_email`), discarding its final chat reply still leaves duplicate calendar invites and duplicate emails delivered to customers! Enforce a `ToolDispatchPolicy` that intercepts every write tool in shadow mode into a **dry-run mock**, recording intended calls without mutating external systems.
   </details>

2. **What two failures happen when a 5% canary splits traffic randomly on every individual HTTP request in a multi-turn agent?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Broken user context**: turns 1, 2, and 3 bounce unpredictably between old and new prompts, tool schemas, and memory formats; ② **Corrupted experiment attribution**: you cannot attribute final task outcomes, latency, or escalations cleanly to either release. Always hash deterministically on `conversation_id` or `user_id`.
   </details>

3. **Give two real incident scenarios where reverting to yesterday's healthy Release Manifest fails to protect users, and state the right containment move.**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Upstream LLM provider outage or silent behavioral drift**: both releases hit the degraded provider—fail over to a pre-validated cross-provider Fallback Manifest or degrade to non-LLM workflows; ② **Live data-source poisoning or zero-day indirect prompt injection**: yesterday's release is equally vulnerable—immediately engage a Kill Switch disabling high-risk write tools and shifting to read-only or human approval.
   </details>

## Summary & Next Step

Now that controlled progressive delivery protects planned rollouts, let's handle *unplanned* upstream changes: **silent provider drift, scheduled canary probes, and validated Fallback Manifest governance**. Continue to [[llmops/production-engineering/08-continuous-evaluation-provider-drift-and-governance|Continuous Evaluation, Provider Drift, and Governance]].

## Verified References

- [Kubernetes Deployments & Rollback](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) (verified 2026-12-04)
- [Kubernetes Canary Deployments](https://kubernetes.io/docs/concepts/workloads/management/#canary-deployments) (verified 2026-12-04)
- [OpenAI Production Best Practices](https://developers.openai.com/api/docs/guides/production-best-practices) (verified 2026-12-04)
