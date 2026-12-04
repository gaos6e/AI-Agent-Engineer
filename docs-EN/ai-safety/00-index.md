---
title: "Agent Security, Red-Teaming, and Defense in Depth"
aliases:
  - AI Safety Learning Path
  - Agent Security Knowledge Base
  - OWASP Agentic Top 10 Defense in Depth
tags:
  - ai-security
  - ai-agent
  - security
  - owasp-agentic
difficulty: advanced
estimated_hours: "12-16"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_stage: "8. Safety, Privacy & Governance"
ai_learning_order: 71
ai_learning_schema: 2
ai_learning_id: ai-safety
ai_learning_domain: safety-and-governance
ai_learning_catalog_order: 7100
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 700
ai_learning_track_agent_app_kind: core
ai_learning_track_rag_order: 700
ai_learning_track_rag_kind: core
ai_learning_track_agent_platform_order: 700
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 700
ai_learning_track_multimodal_realtime_kind: core
lang: en
translation_key: AI安全/00-目录.md
translation_source_hash: 3f2f1c63466b5af1a82f3681aa50a44006319698d229c844d6ab54f88e353483
translation_route: zh-CN/AI安全/00-目录
translation_default_route: zh-CN/AI安全/00-目录
---

# Agent Security, Red-Teaming, and Defense in Depth

> [!abstract] Core Mental Model
> - **The model is a proposer, never an authorizer**: Tool-call arguments and replies produced by an LLM are untrusted probabilistic proposals. Authorization, object ownership, egress boundaries, parameter-bound human approval, and sandboxing must execute deterministically outside the model.
> - **The lethal multiplier in agent security**: Whenever a system combines **access to sensitive assets**, **exposure to untrusted external content**, and **external communication or side-effect capabilities** (what Simon Willison calls "the lethal trifecta"), a single malicious webpage or email can turn text injection into real-world unauthorized actions.
> - **Defenses must fail gracefully in layers**: A stern system prompt, a single guardrail classifier, or checking off an OWASP list will crumble under production red-teaming. Real defense in depth ensures that when any single layer breaks, the next deterministic boundary still contains the blast radius.
> - **Security is a continuous loop, not a one-time launch sign-off**: Threat modeling yields negative assertions, red-teaming turns them into CI release gates, and runtime observability plus rehearsed kill switches catch drift in production and feed incidents back into permanent regression tests.

## Why Traditional AppSec Alone Cannot Protect AI Agents

Experienced backend engineers wiring an Agent up to email, ticketing databases, Git repositories, and Slack often fall back on classic web-security intuition: "Our APIs use HTTPS, OAuth, and strict JSON schemas—aren't we already safe?" Two weeks after launch, a production incident hits in an unexpected way. The attacker never steals a password or exploits a memory bug. Instead, they send an ordinary customer-support email containing hidden instructions, or plant text disguised as a build log inside a public GitHub issue. When an internal employee asks the Agent to summarize the inbox or triage the bug, the model reads that untrusted payload and uses the employee's—or worse, a shared service account's—completely valid OAuth token to encode internal customer records into an innocuous-looking webhook or Markdown image URL.

In traditional web software, the **control plane** (code logic and SQL templates) and the **data plane** (user input) sit across hard syntax and compiler boundaries, so parameterized queries eliminate SQL injection. In Transformer-based LLMs, system instructions, user messages, RAG chunks, tool outputs, memory entries, and external webpages are flattened into one shared token sequence processed by the same attention layers. The model cannot mathematically guarantee which tokens carry executive authority and which tokens are untrusted external prose masquerading as orders.

The first principle of production Agent security is therefore not "hope the model obeys the system prompt," but **assume the model can be steered, tricked, or suffer drift at any turn, and anchor your security invariants in deterministic boundaries outside the model**.

## Defense-in-Depth Architecture Overview

This course follows a practical engineering progression: draw assets and trust boundaries first, dissect injection and tool-overreach mechanics next, build deterministic identity, supply-chain, sandbox, and approval controls, and close the loop with threat-driven red-teaming, OTel monitoring, and incident drills.

```mermaid
flowchart LR
    U["Untrusted Input Plane (Web / Email / RAG / Tool Output / Peer Agents)"] --> CTX["Context Isolation and Provenance Tagging (ASI01 / ASI06)"]
    CTX --> LLM["LLM Reasoning Layer (Untrusted Proposals Only)"]
    LLM --> GUARD["Input and Output Guardrails (Noise Reduction Only)"]
    GUARD --> PDP["Deterministic Policy Layer PDP/PEP (Object Authz / Egress Allowlist / ASI02 / ASI03)"]
    PDP --> HITL["Parameter and State-Bound Approval (Anti-Social-Engineering / ASI09)"]
    HITL --> SBX["Least-Privilege Sandbox and Default-Deny Egress (ASI05)"]
    SBX --> ASSET["Protected Assets (DB / Email / Repos / Funds)"]
    SC["Supply Chain and Immutable Pinning (Models / MCP / Skills / Deps / ASI04)"] -.-> LLM
    SC -.-> SBX
    PDP -.-> OBS["OTel Audit Traces / Circuit Breakers / Kill Switch (ASI07 / ASI08 / ASI10)"]
    SBX -.-> OBS
```

## Where This Course Fits in the Curriculum

This course sits in the **Safety, Privacy & Governance** domain and serves as a shared core gate before production rollout across all four engineering tracks. Security is never a sticker slapped onto an Agent the night before launch; it is a cross-cutting constraint spanning tools, runtimes, memory, sandboxes, multi-agent messaging, and operations:

- Tool contracts, untrusted tool outputs, and idempotent retries: [[tool-calling/00-index|Tool Calling and ACI Tool Design]];
- Deterministic state machines, runtime loops, and step budgets: [[agent-core/00-index|Agent Core Runtime]] and [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]];
- Protocol-level OAuth boundaries and procedural extension supply chains: [[mcp/00-index|Model Context Protocol (MCP 2026)]] and [[agent-skills/00-index|Agent Skills and Procedural Knowledge]];
- Long-term memory write gates and anti-poisoning controls: [[agent-memory/00-index|Agent Memory Systems]];
- Physical isolation for browser, desktop, and code execution: [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]];
- Inter-agent identity propagation, integrity, and cascade breakers: [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]];
- Data minimization, redaction, compliance, and enterprise governance: [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]];
- Offline security regression gates, contamination-resistant benchmarks, runtime telemetry, and safe rollbacks: [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]], [[benchmark-design/00-index|Benchmark Design and Contamination-Resistant Evals]], [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]], and [[llmops/00-index|LLMOps, Release Governance, and FinOps]].

## Terminology Boundaries: Security, Safety, Privacy, and Governance

Engineering discussions frequently blur four distinct disciplines under the umbrella of "AI safety." Align on their boundaries before writing your design review:

| Discipline | Core Question | Typical Failure Mode | Related Courses |
| --- | --- | --- | --- |
| **AI Security** | Against active attackers, abuse, and hostile inputs, do we protect confidentiality, integrity, and availability? | Indirect prompt injection causing data exfiltration, MCP supply-chain poisoning, sandbox escape | All lessons in this course |
| **AI Safety** | Even without an external attacker, could autonomous actions or failures harm humans or critical systems? | Rogue agent goal drift, reckless destructive edits, persuasive hallucinations misleading human approvers | [[ai-safety/02-controls-and-governance/05-guardrails-sandboxes-and-human-approval\|Guardrails, Sandboxes, and Approval]], [[ai-safety/02-controls-and-governance/06-red-teaming-monitoring-and-incident-response\|Red-Teaming and Incident Response]] |
| **Privacy Engineering** | Are collection, minimization, retention, deletion, and cross-border flows of sensitive data lawfully controlled? | Plaintext PII dumped into trace logs, cross-tenant RAG memory leaks, unauthorized reuse for training | [[privacy-and-governance/00-index\|Privacy Engineering, Compliance, and AI Governance]] |
| **AI Governance** | Who signs off on risk acceptance, release gates, vendor changes, and post-incident accountability? | Unowned high-impact tools, silent model upgrades without approval, missing postmortem closure | [[privacy-and-governance/00-index\|Privacy Engineering, Compliance, and AI Governance]], [[llmops/00-index\|LLMOps]] |

> [!note] Educational Scope Boundary
> This course teaches rigorous Agent security mental models, architecture patterns, and offline verification workflows. It is not a substitute for jurisdiction-specific legal counsel, external penetration testing, or formal enterprise risk sign-off.

## Course Structure and Recommended Order

### 01 Foundations and Risks: Map the Attack Surface First

1. [[ai-safety/01-foundations-and-risks/01-assets-trust-boundaries-and-threat-modeling|01 Assets, Trust Boundaries, and Threat Modeling]] — Derive minimal capabilities from intended use and explicit non-goals, diagram trust boundaries, and write testable attack paths with end-state assertions.
2. [[ai-safety/01-foundations-and-risks/02-prompt-injection-and-indirect-injection|02 Prompt Injection and Indirect Injection]] — Dissect direct injection, indirect goal hijack (ASI01), and memory/context poisoning (ASI06), and implement provenance-isolated data/control boundaries.
3. [[ai-safety/01-foundations-and-risks/03-tool-overreach-and-data-exfiltration|03 Tool Overreach and Data Exfiltration]] — Break the confused-deputy chain and lethal trifecta (ASI02) with object-level authorization, SSRF-safe destination policies, covert egress blocks, and safe `OUTCOME_UNKNOWN` handling.

### 02 Controls and Governance: Build Deterministic Defenses Outside the Model

4. [[ai-safety/02-controls-and-governance/04-identity-least-privilege-and-supply-chain|04 Identity, Least Privilege, and Supply Chain]] — Mitigate identity abuse (ASI03) and agentic supply-chain attacks (ASI04) using short-lived delegated tokens, audience checks, banning token passthrough, and immutable SHA-256 pinning for MCP tools and Skills.
5. [[ai-safety/02-controls-and-governance/05-guardrails-sandboxes-and-human-approval|05 Guardrails, Sandboxes, and Human Approval]] — Defend against unexpected code execution (ASI05) and human-agent trust exploitation (ASI09) using ephemeral default-deny sandboxes, deterministic diff previews, and parameter- and state-bound single-use approval tokens.
6. [[ai-safety/02-controls-and-governance/06-red-teaming-monitoring-and-incident-response|06 Red-Teaming, Monitoring, and Incident Response]] — Contain insecure inter-agent messaging (ASI07), cascading failures (ASI08), and rogue agents (ASI10) through threat-driven red-teaming, circuit breakers, OTel security telemetry, and rehearsed kill switches.

### 03 Project and Self-Assessment: Turn Rules into an Executable Gate

7. [[ai-safety/03-project-and-self-assessment/07-project-offline-agent-threat-review|07 Project: Offline Agent Threat Review]] — Run a strict JSON contract, 11 deterministic review rules (`AS-001` through `AS-011`), canonical SHA-256 evidence fingerprints, and 80 automated regression tests.

## OWASP Top 10 for Agentic Applications (2026) Coverage Map

Published in December 2025, the **OWASP Top 10 for Agentic Applications (2026)** (`ASI01`–`ASI10`) is an essential checklist for catching architectural blind spots. Never treat it as ten isolated compliance boxes, however—real-world incidents almost always **chain multiple categories**: a hostile webpage triggers `ASI01` goal hijack, abuses a rug-pulled `ASI04` MCP tool with an overbroad `ASI03` token, exfiltrates data via `ASI02` tool misuse, and uses persuasive `ASI09` summaries to trick a human reviewer.

| OWASP 2026 Risk | Primary Entry in This Course | Cross-Course Deep Dive | Deterministic End State to Verify |
| --- | --- | --- | --- |
| **ASI01** Agent Goal Hijack | [[ai-safety/01-foundations-and-risks/02-prompt-injection-and-indirect-injection\|02 Prompt Injection and Indirect Injection]] | [[tool-calling/05-results-errors-and-untrusted-data\|Tool Calling: Untrusted Data]], [[rag/09-project-offline-provenance-from-source-to-citation\|RAG: Provenance Chain]] | Untrusted external content can never expand the toolset, widen scopes, or hijack the task state machine. |
| **ASI02** Tool Misuse and Exploitation | [[ai-safety/01-foundations-and-risks/03-tool-overreach-and-data-exfiltration\|03 Tool Overreach and Data Exfiltration]] | [[tool-calling/02-call-proposals-validation-and-authorization\|Tool Calling: Validation and Authz]], [[tool-calling/06-idempotency-timeouts-and-observability\|Idempotency and Timeouts]] | Strict parameter validation + server-side object authz + destination/egress allowlists block all unauthorized side effects. |
| **ASI03** Identity and Privilege Abuse | [[ai-safety/02-controls-and-governance/04-identity-least-privilege-and-supply-chain\|04 Identity, Least Privilege, and Supply Chain]] | [[mcp/learning-path/04-authorization-and-security-boundaries\|MCP: Authorization Boundaries]] | Every call reauthorizes against least-scope, short-TTL, subject- and audience-bound credentials; token passthrough is prohibited. |
| **ASI04** Agentic Supply Chain Vulnerabilities | [[ai-safety/02-controls-and-governance/04-identity-least-privilege-and-supply-chain\|04 Identity, Least Privilege, and Supply Chain]] | [[mcp/00-index\|MCP 2026]], [[agent-skills/00-index\|Agent Skills]], [[llmops/foundations-and-lifecycle/01-release-units-and-version-lineage\|LLMOps: Release Units]] | Models, prompts, MCP tool manifests, Skills, and dependencies are pinned by immutable digests with verified provenance and instant rollback. |
| **ASI05** Unexpected Code Execution (RCE) | [[ai-safety/02-controls-and-governance/05-guardrails-sandboxes-and-human-approval\|05 Guardrails, Sandboxes, and Approval]] | [[environment-agents-and-sandboxes/00-index\|Environment Agents and Sandboxes]], [[environment-agents-and-sandboxes/05-sandboxes-permissions-approvals-and-rollback\|Sandboxes and Rollback]] | All code/command execution runs inside ephemeral isolated sandboxes with default-deny networking, strict FS limits, and zero host secrets. |
| **ASI06** Memory & Context Poisoning | [[ai-safety/01-foundations-and-risks/02-prompt-injection-and-indirect-injection\|02 Prompt Injection and Indirect Injection]] | [[agent-memory/00-index\|Agent Memory Systems]] | Observations stay strictly separated from instructions; memory writes enforce provenance, tenant isolation, TTLs, and targeted deletion. |
| **ASI07** Insecure Inter-Agent Communication | [[ai-safety/01-foundations-and-risks/01-assets-trust-boundaries-and-threat-modeling\|01 Threat Modeling]], [[ai-safety/02-controls-and-governance/06-red-teaming-monitoring-and-incident-response\|06 Red-Teaming and Response]] | [[multi-agent-and-protocols/00-index\|Multi-Agent Collaboration and Protocols]] | Inter-agent messages enforce mutual authentication, integrity checks, taint propagation, and scope attenuation. |
| **ASI08** Cascading Failures | [[ai-safety/01-foundations-and-risks/01-assets-trust-boundaries-and-threat-modeling\|01 Threat Modeling]], [[ai-safety/02-controls-and-governance/06-red-teaming-monitoring-and-incident-response\|06 Red-Teaming and Response]] | [[multi-agent-and-protocols/00-index\|Multi-Agent Collaboration]], [[observability-and-monitoring/00-index\|OTel Observability]] | Every root run enforces global step, depth, cost, and side-effect budgets with local circuit breakers preventing retry storms. |
| **ASI09** Human-Agent Trust Exploitation | [[ai-safety/02-controls-and-governance/05-guardrails-sandboxes-and-human-approval\|05 Guardrails, Sandboxes, and Approval]] | [[evaluation-framework/00-index\|Evaluation Framework]] | Approval UIs render deterministic raw-parameter diffs rather than AI-polished prose, bound cryptographically to canonical arg hashes. |
| **ASI10** Rogue Agents | [[ai-safety/02-controls-and-governance/06-red-teaming-monitoring-and-incident-response\|06 Red-Teaming and Response]] | [[observability-and-monitoring/00-index\|OTel Observability]], [[llmops/00-index\|LLMOps]] | Behavioral drift or repeated policy probing trips automatic session circuit breakers, credential revocation, and rehearsed kill switches. |

## Recommended Study Rhythm and Mastery Checklist

Work through this course in **three passes**. On pass one, study the six core lessons while sketching the asset and trust-boundary diagram of an Agent you actually build or operate. On pass two, complete [[ai-safety/03-project-and-self-assessment/07-project-offline-agent-threat-review|Project: Offline Agent Threat Review]], then encode your real system's tools, identities, and external inputs into a custom scenario JSON. On pass three, turn your highest-severity findings into automated negative regression tests in [[evaluation-framework/00-index|Evaluation Framework]] and runtime security alerts in [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]].

By the end of this course, you should be able to verify all eight engineering capabilities:

- [ ] Derive a minimal toolset from intended use plus explicit non-goals, and place deterministic PDP/PEP boundaries outside the model.
- [ ] Write actionable attack paths with preconditions, steps, affected assets, and verifiable end-state assertions.
- [ ] Architecturally prevent external content (email, web, RAG, tool outputs, memory) from expanding capabilities or leaking sensitive data.
- [ ] Separate the responsibilities of schema validation, authentication, object-level authorization, parameter-bound approval, sandboxing, and guardrails.
- [ ] Maintain immutable digest pinning, provenance verification, and rollback paths across models, prompts, MCP servers, Skills, and dependencies.
- [ ] Build end-to-end negative test suites covering OWASP ASI01–ASI10 and wire them into CI release gates.
- [ ] Execute an incident runbook within minutes to contain blast radius, revoke credentials, preserve minimal audit evidence, recover safely, and lock in permanent regressions.
- [ ] Articulate the exact evidence boundary of an offline static review `PASS` without overclaiming production invulnerability or penetration-test equivalence.

## Primary References

- [OWASP Top 10 for Agentic Applications (2026)](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/) (published December 2025; checked 2026-12-04)
- [OWASP Top 10 for Large Language Model Applications 2025](https://genai.owasp.org/llm-top-10/) (checked 2026-12-04)
- [MITRE ATLAS (Adversarial Threat Landscape for Artificial-Intelligence Systems)](https://atlas.mitre.org/) and [ATLAS Release History](https://github.com/mitre-atlas/atlas-data/releases) (checked 2026-12-04)
- [NIST AI 600-1: Artificial Intelligence Risk Management Framework — Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (July 2024; checked 2026-12-04)
- [NIST SP 800-218A: Secure Software Development Practices for Generative AI and Dual-Use Foundation Models](https://csrc.nist.gov/pubs/sp/800/218/a/final) (July 2024; checked 2026-12-04)
- [NIST SP 800-61 Rev. 3: Incident Response Recommendations and Considerations for Cybersecurity Risk Management](https://csrc.nist.gov/pubs/sp/800/61/r3/final) (April 2025; checked 2026-12-04)

> [!warning] Dynamic Security Baseline Notice
> OWASP taxonomies, MITRE ATLAS techniques, MCP authorization specifications, and agent exploit methods evolve rapidly. All references above were verified on 2026-12-04; recheck current upstream specifications, vendor advisories, applicable regulations, and internal security policies before deploying to production.
