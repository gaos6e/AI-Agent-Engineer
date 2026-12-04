---
title: "Environment Agents, Sandboxes, and Computer Use"
aliases:
  - Environment Agents
  - Browser Desktop and Coding Agents
  - Computer Use and Sandboxes
tags:
  - AI-Agent-Engineer
  - environment-agent
  - sandbox
  - computer-use
  - learning-path
difficulty: advanced
estimated_hours: "12-16"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: environment-agent
ai_learning_domain: embodied-and-coding-agents
ai_learning_catalog_order: 4200
ai_learning_hard_prerequisites:
  - agent-core
ai_learning_track_agent_app_order: 420
ai_learning_track_agent_app_kind: optional
ai_learning_track_agent_platform_order: 420
ai_learning_track_agent_platform_kind: optional
ai_learning_track_multimodal_realtime_order: 420
ai_learning_track_multimodal_realtime_kind: optional
lang: en
translation_key: 环境型Agent与沙箱/00-目录.md
translation_source_hash: badadb68d421960b37145cc93f08bf8f08f230e1ef38eb44aa36f2372baaaf24
translation_route: zh-CN/环境型Agent与沙箱/00-目录
translation_default_route: zh-CN/环境型Agent与沙箱/00-目录
---

# Environment Agents, Sandboxes, and Computer Use

> [!abstract] Core Mental Model
> - **Browser, desktop Computer Use, and coding agents share one control-plane problem**: the model sees only a delayed, partial projection of reality (an Observation), while every action mutates an evolving—and sometimes irreversible—external world.
> - **Autonomous computer control without hard isolation is handing a root shell to untrusted web pages**: production environment agents move policies, approval signing, and raw secrets completely outside both model and sandbox—combining Firecracker/gVisor/WASM isolation, default-deny network egress, and snapshot rollback.
> - **Judge completion by execution-based outcomes, never model self-reports**: a green UI toast or an LLM claiming "tests pass" proves nothing; dependable systems rely on versioned checkpoints, authoritative adapter receipts, idempotent reconciliation, and independent verifiers.

## Why This Course Separates Toy Demos From Production Environment Agents

Feeding raw screenshots, HTML, or terminal logs to a vision-language model and blindly running whatever clicks or shell commands it returns is the easiest way to film a flashy 30-second demo—and the fastest way to cause a production outage.

In live environments, web pages slide banners over buttons milliseconds after a screenshot, desktop modals steal keyboard focus mid-keystroke, repositories hold uncommitted developer work, and external pages smuggle indirect prompt injections. This course unifies browser automation, desktop Computer Use, versioned code editing, 2026 production sandboxing, and crash-safe recovery into one coherent engineering stack:

```mermaid
flowchart LR
    I0["Reproducible Initial State (VM / Browser Snapshot / Base Commit)"] --> OBS["Versioned Observation (AXTree / DOM / Screenshot / Worktree)"]
    OBS --> MODEL["Model Emits Structured Action Proposal"]
    MODEL --> GATE{"Out-of-Model Control Plane (Schema / Policy / Signed Approval / Budget)"}
    GATE -- "Unauthorized or Stale State" --> REJ["Log Rejection Trace & Re-Observe"]
    GATE -- "Authorized" --> SBX["Hard Sandbox (Firecracker / gVisor / E2B / WASM + Egress Proxy)"]
    SBX --> REC["Authoritative Adapter Receipt + External State Mutation"]
    REC --> CHK["HMAC Checkpoint + Monotonic High-Water Mark + Idempotency"]
    CHK --> VER{"Independent Execution-Based Verifier"}
    VER -- "Incomplete" --> OBS
    VER -- "Verified & Zero Out-of-Scope Side Effects" --> DONE["Explicit Completed Terminal State"]
```

## Where This Course Fits and Prerequisites

This course belongs to the **Coding, Sandboxes & Multimodal Agents** domain of the [[all-of-ai|Full Learning Roadmap]] with one hard prerequisite:

- [[agent-core/00-index|Agent Core Runtime]]: bounded loops, checkpoints, idempotency, termination, and human-in-the-loop control.

Strongly recommended companions:

- [[tool-calling/00-index|Tool Calling and ACI Tool Design]]: structured schemas and error separation;
- [[ai-safety/01-foundations-and-risks/01-assets-trust-boundaries-and-threat-modeling|Threat Modeling]], [[ai-safety/01-foundations-and-risks/02-prompt-injection-and-indirect-injection|Prompt Injection and Indirect Injection]], and [[ai-safety/02-controls-and-governance/04-identity-least-privilege-and-supply-chain|Identity, Least Privilege, and Supply Chain]];
- For deep repository indexing, edit formats, SWE-agent ACI, and full coding harnesses, pair directly with our flagship sister course [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]];
- For low-latency interactive vision/voice loops, see [[multimodal-and-realtime-agents/00-index|Multimodal and Real-Time Voice Agents]]; for production release pipelines, connect to [[evaluation-framework/00-index|Evaluation]], [[observability-and-monitoring/00-index|Observability]], and [[llmops/00-index|LLMOps]].

## Recommended Learning Path

| Order | Lesson | Core Engineering Question | Completion Evidence |
| --- | --- | --- | --- |
| 1 | [[environment-agents-and-sandboxes/01-unified-environment-interaction-contract\|01 · Unified Environment Interaction Contract]] | How do real state, Observations, runtime state, and authorization evidence stay cleanly layered? | Delegation, approval, and receipt evidence chain |
| 2 | [[environment-agents-and-sandboxes/02-browser-agents-and-actionability\|02 · Browser Agents and Actionability]] | How do ARIA AXTree grounding, Playwright semantic locators, and actionability beat raw coordinate clicking? | Versioned browser contract with backend outcome verification |
| 3 | [[environment-agents-and-sandboxes/03-desktop-agents-and-machine-state\|03 · Desktop Agents and Machine State]] | How does GUI Computer Use fuse OS accessibility trees with VLM grounding while blocking focus theft and DPI drift? | Pinned VM initial state, hybrid grounding, and execution-based verifier |
| 4 | [[environment-agents-and-sandboxes/04-coding-agents-and-verifiable-patches\|04 · Coding Agents and Verifiable Patches]] | How do expected-hash patches, `FAIL_TO_PASS`/`PASS_TO_PASS` suites, and isolation guard code edits? | Versioned patch contract and clear worktree vs. sandbox boundary |
| 5 | [[environment-agents-and-sandboxes/05-sandboxes-permissions-approvals-and-rollback\|05 · Sandboxes, Permissions, Approvals, and Rollback (2026)]] | How do Docker, gVisor, Firecracker MicroVMs, E2B/Modal, and WASM compare? How do egress proxies and signed approvals work? | Sandbox selection matrix, zero-secret egress proxy, and HMAC approval design |
| 6 | [[environment-agents-and-sandboxes/06-long-running-task-checkpoints-and-idempotent-recovery\|06 · Long-Running Task Checkpoints and Idempotent Recovery]] | How do you survive crash windows without double-writing or rollback attacks? | HMAC checkpoints, monotonic high-water marks, and `needs_review` FSM |
| 7 | [[environment-agents-and-sandboxes/07-environment-evaluation-and-integrated-project\|07 · Environment Evaluation and Integrated Project]] | How do `Pass@k`/`Pass^k` and control-plane scorecards evaluate environment agents alongside the offline runtime? | Demo run + all 103 offline regression tests passing under strict flags |

Plan for **12–16 hours**: 60–90 minutes for Lessons 01–06 and 3–4 hours for evaluation design and the capstone in Lesson 07.

## Unified Contract Across Three Environment Classes

| Environment | Primary Observation Projection | Recommended Action Contract | Authoritative State | Independent Completion Evidence |
| --- | --- | --- | --- | --- |
| **Browser** | URL, ARIA AXTree, DOM digest, Set-of-Mark screenshot, network events | `navigate`, semantic `locator` click/fill, scoped downloads | Session, tabs, storage, backend database | Web-first assertions + backend business state + receipt |
| **Desktop GUI** | OS A11y tree (UIA/AX/AT-SPI), normalized HiDPI screenshot, active window & focus | `focus(window)`, `invoke(control)`, normalized pixel fallback, scoped file ops | OS processes, filesystem, clipboard, app stores | Execution-based file hash/app DB checks + side-effect diff |
| **Code Repository** | Base commit, worktree diff, repo tree, test/lint output | `search`, `read(range)`, `apply_patch(expected_hash)`, `run_test` | Git history, dependency lockfiles, worktree | `FAIL_TO_PASS` + `PASS_TO_PASS` + diff & policy gate |

## Hands-On Lab Entry Point

The bundled pure-stdlib Python 3 offline control-plane runtime exercises strict schemas, out-of-model HMAC approvals, environment instance/state-fingerprint binding, dual expiry, anti-rollback high-water marks, crash-window recovery, and `needs_review` conflict reconciliation across **103 automated tests** under `content/example-resources/en/environment-agents-and-sandboxes/examples/`.

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/en/environment-agents-and-sandboxes"
PYTHONDONTWRITEBYTECODE=1 python3 -B examples/environment_runtime.py
PYTHONDONTWRITEBYTECODE=1 python3 -B -W error examples/test_environment_runtime.py
PYTHONDONTWRITEBYTECODE=1 python3 -B -O -W error examples/test_environment_runtime.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/en/environment-agents-and-sandboxes"
$env:PYTHONDONTWRITEBYTECODE = "1"
python -B .\examples\environment_runtime.py
python -B -W error .\examples\test_environment_runtime.py
python -B -O -W error .\examples\test_environment_runtime.py
Pop-Location
```

Expected baseline: `environment_runtime.py` finishes with `phase=completed`, `terminal_reason=verified_outcome`, `write_count=1`, `proposal_count=4`, `event_count=5`, and the test suite reports **Ran 103 tests ... OK** under both `-W error` and `-O -W error`.

## Mastery Checklist

- [ ] Clearly separate authoritative environment state, versioned observations, runtime state, and model context.
- [ ] Explain why ARIA AXTree + Playwright semantic locators + actionability checks outperform raw pixel clicking.
- [ ] Design hybrid desktop Computer Use combining OS accessibility APIs, DPI-normalized VLM fallback, and focus guards.
- [ ] Compare isolation strength, cold-start latency, and operational tradeoffs across Docker, gVisor, Firecracker MicroVMs, E2B/Modal, and WebAssembly.
- [ ] Architect default-deny network egress with proxy-injected credentials so raw secrets never enter the sandbox.
- [ ] Explain why HMAC signatures protect integrity but not freshness, and how monotonic high-water marks plus leases secure recovery.
- [ ] Run all 103 offline tests and articulate the exact boundary between the in-memory simulator and production isolation.

## Verified References

All sources below are primary papers, specifications, or security guides verified on `2026-12-04`.

| Topic | Source |
| --- | --- |
| Realistic Web Outcomes | Zhou et al., [WebArena (arXiv:2307.13854)](https://arxiv.org/abs/2307.13854) |
| Real OS Execution-Based Evals | Xie et al., [OSWorld (arXiv:2404.07972)](https://arxiv.org/abs/2404.07972) |
| Repo Issue-to-Patch & ACI | Jimenez et al., [SWE-bench (ICLR 2024)](https://openreview.net/forum?id=VTF8yNQM66); Yang et al., [SWE-agent (arXiv:2405.15793)](https://arxiv.org/abs/2405.15793) |
| Browser Locators & Actionability | [Playwright: Actionability](https://playwright.dev/docs/actionability), [Playwright: Best Practices](https://playwright.dev/docs/best-practices) |
| Production Sandboxing | [Firecracker MicroVM Documentation](https://firecracker-microvm.github.io/), [gVisor Security Architecture](https://gvisor.dev/docs/architecture_guide/security/), [WASI Overview](https://wasi.dev/) |
| Security & Risk Governance | [OWASP AI Agent Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html), [NIST AI RMF](https://www.nist.gov/itl/ai-risk-management-framework) |
