---
title: "Privacy Engineering, Compliance, and AI Governance"
tags:
  - AI-Agent-Engineer
  - privacy-engineering
  - ai-governance
  - pii-redaction
  - compliance
  - learning-path
aliases:
  - Privacy Engineering and AI Governance Index
  - AI Governance and Privacy
difficulty: intermediate
estimated_hours: "8-12"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
ai_learning_schema: 2
ai_learning_id: privacy-and-governance
ai_learning_domain: safety-and-governance
ai_learning_catalog_order: 7200
ai_learning_hard_prerequisites: []
ai_learning_track_rag_order: 720
ai_learning_track_rag_kind: recommended
ai_learning_track_agent_platform_order: 720
ai_learning_track_agent_platform_kind: core
ai_learning_track_multimodal_realtime_order: 720
ai_learning_track_multimodal_realtime_kind: recommended
translation_key: 隐私工程与AI治理/00-目录.md
translation_source_hash: f4dbdc50dcbc4fcbd7b42b4f88948d3a18b9813af04a8de147338433a43d241a
translation_route: zh-CN/隐私工程与AI治理/00-目录
translation_default_route: zh-CN/隐私工程与AI治理/00-目录
---

# Privacy Engineering, Compliance, and AI Governance

> [!abstract] Core Mental Model
> - **Privacy engineering is not a last-minute legal checkbox—it is an architectural boundary spanning training, inference, observability logs, and persistent memory**: in real production agents, ~80% of privacy leaks come from **unredacted OTel traces, cross-tenant RAG/memory stores, and consumer-tier API agreements**, not exotic weight-inversion attacks.
> - **Data minimization always comes before advanced cryptography**: drop unnecessary fields, pseudonymize PII at your ingress gateway, enforce short TTLs and verified deletion across backups first—then evaluate Differential Privacy (DP), Trusted Execution Environments (TEEs), or Federated Learning (FL) knowing exactly what each threat model protects and ignores.
> - **Vendor retention traps hide in the fine print**: *"not used for training"* does NOT mean **Zero Data Retention (ZDR)**; abuse-monitoring windows, stateful server caches, and cross-region failover replicas require explicit contractual and technical controls.
> - **Operational AI governance is a versioned lifecycle state machine backed by tamper-evident evidence**: map NIST AI RMF (`GOVERN / MAP / MEASURE / MANAGE`) and EU AI Act risk tiers into concrete system registers, RACI accountability, expiring approvals, change re-review triggers, and Model & System Cards verified in code.

## Course Scope and System Architecture

When an enterprise agent moves from prototype to finance, healthcare, or regulated B2B production, launches rarely stall over a 2% accuracy dip—they stall at security review when four questions go unanswered: *"Are customer SSNs and contracts landing inside debug traces or long-term memory?" "Does your hosted model API truly retain zero bytes, and where do those bytes live?" "Can you honor a deletion request across vector stores, caches, and backups?" "When a prompt or vendor model silently updates, who owns risk sign-off?"*

This course translates privacy engineering and AI governance into concrete systems design—combining four-layer threat modeling, hybrid PII redaction gateways, vendor ZDR verification, realistic PETs tradeoffs, and executable governance packs.

```mermaid
flowchart TB
    subgraph Lifecycle["1. Four AI Data Lifecycle Boundaries"]
        L1["Training & Fine-Tuning (Provenance / Memorization)"]
        L2["Online Inference (Prompts / RAG / Tool Args)"]
        L3["Observability & Logs (OTel Traces / Crash Dumps)"]
        L4["Persistent Memory (Vector DBs / Profiles / Backups)"]
    end

    subgraph PrivacyEng["2. Privacy Engineering Defenses"]
        PII["Hybrid PII Gateway (Regex + NER + Semantic + Pseudonymization)"]
        ZDR["Vendor ZDR / Data Residency / VPC Self-Hosting Router"]
        PET["Right-Sized PETs (Minimization First -> DP / TEE / FL)"]
    end

    subgraph Governance["3. Enterprise AI Governance & Audit Loop"]
        Tier["Risk Tiering & RACI Accountability (NIST AI RMF / EU AI Act)"]
        Card["Model & System Cards + Expiring Approvals & Change Triggers"]
        Audit["Tamper-Evident Audit Trail + Offline Compliance Pack Gate"]
    end

    L1 --> PII
    L2 --> PII
    L3 --> PII
    L4 --> PII
    PII --> ZDR --> PET --> Tier --> Card --> Audit
```

> [!info] Legal & Dynamic-Fact Boundary (Verified: 2026-12-04)
> This course teaches **privacy systems engineering and operational AI governance architecture**; it is **not formal legal advice** for any jurisdiction. Cloud ZDR eligibility, regional hosting endpoints, and phased regulatory obligations (EU AI Act timelines, NIST AI RMF revisions, GDPR/CCPA enforcement guidance) evolve continuously—always validate production launches with qualified legal counsel and your Data Protection Officer (DPO).

## Roadmap Placement and Prerequisites

This course belongs to the **Safety, Privacy & Governance** domain of the [[all-of-ai|Master Roadmap]]. It is **core** for Agent Platform, Safety & Reliability Engineers and **recommended** for RAG and Multimodal/Real-Time tracks. No course-level hard prerequisites are required; pair naturally with:

- [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]: attack surfaces, prompt injection, and sandboxing; this course owns privacy lifecycles, redaction, and lifecycle governance;
- [[agent-memory/00-index|Agent Memory Systems]] and [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]]: the two layers most prone to silent PII leakage;
- [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]]: execution path whenever privacy policy enforces `local_only`;
- [[llmops/00-index|LLMOps, Release Governance, and FinOps]]: operational partner for version-bound approvals and change triggers.

## Learning Roadmap

Plan **8–12 hours** for a complete pass (60–75 minutes for Lessons 01–06, and 2–3 hours for the Lesson 07 capstone).

| Order | Lesson | Core Engineering Question | Concrete Outcome |
| --- | --- | --- | --- |
| 01 | [[privacy-and-governance/01-ai-data-lifecycle-and-privacy-threat-modeling\|AI Data Lifecycle & Privacy Threat Modeling]] | What distinct leak paths exist across training, inference, logs, and memory? | Four-layer DFD, quasi-identifier mapping, and AI LINDDUN threat checklist |
| 02 | [[privacy-and-governance/02-pii-detection-redaction-and-minimization\|PII Detection, Redaction, and Data Minimization]] | Why do regex-only scrubbers miss leaks while LLM-only scrubbers crawl? Reversible vs. irreversible redaction? | Layered Regex + Checksum + NER gateway with scoped pseudonymization vault |
| 03 | [[privacy-and-governance/03-vendor-retention-reality-and-zero-data-retention\|Vendor Retention Reality & Zero Data Retention (ZDR)]] | Why isn't "no training" equal to ZDR, and which stateful cloud features silently break ZDR? | Vendor retention audit checklist and ZDR/VPC routing guardrails |
| 04 | [[privacy-and-governance/04-privacy-enhancing-technologies-in-practice\|Privacy-Enhancing Technologies (PETs) in Practice]] | Who do Differential Privacy, TEEs, MPC, and Federated Learning actually protect against—and fail against? | PET trust-assumption matrix, DP budget ledger intuition, and architecture decision tree |
| 05 | [[privacy-and-governance/05-ai-risk-tiering-accountability-and-lifecycle-governance\|AI Risk Tiering, Accountability, and Lifecycle Governance]] | How do you turn NIST AI RMF and the EU AI Act into executable risk tiers and approval gates? | Risk-tier rubric, RACI decision rights, expiring approvals, and re-review triggers |
| 06 | [[privacy-and-governance/06-audit-trails-model-system-cards-and-compliance-packs\|Audit Trails, Model & System Cards, and Compliance Packs]] | How do you produce a tamper-evident evidence bundle in 5 minutes during an incident or audit? | Hash-chained audit logs, System Card schemas, and fingerprinted evidence packs |
| 07 | [[privacy-and-governance/07-capstone-privacy-review-and-governance-pack\|Capstone: Offline Privacy Review & Governance Pack]] | How do you deterministically block unsafe privacy designs and validate governance packs offline? | Execute and extend 2 offline suites with 149 passing unit tests |

## Offline Hands-On Verification Suites

This course ships two zero-dependency Python standard-library suites (using strictly synthetic metadata—no personal data, network, or credentials):

| Lab Module | Core Source | Fixtures & Test Suites | Verified Coverage |
| --- | --- | --- | --- |
| Offline Privacy Design Reviewer | [[privacy-and-governance/examples/privacy_review/privacy_review.py\|privacy_review.py]] | [[privacy-and-governance/examples/privacy_review/privacy_scenario_vulnerable.json\|privacy_scenario_vulnerable.json]], [[privacy-and-governance/examples/privacy_review/privacy_scenario_hardened.json\|privacy_scenario_hardened.json]], [[privacy-and-governance/examples/privacy_review/privacy_scenario_contract_error.json\|privacy_scenario_contract_error.json]], [[privacy-and-governance/examples/privacy_review/test_privacy_review.py\|test_privacy_review.py]] | 76 tests covering 12 threat rules (`PR-001`..`PR-012`), DP budget ledgers, protocol integrity, and CLI exits |
| AI Governance Compliance Pack | [[privacy-and-governance/examples/governance_pack/governance_pack.py\|governance_pack.py]] | [[privacy-and-governance/examples/governance_pack/test_governance_pack.py\|test_governance_pack.py]] | 73 tests covering risk tiering, RACI, SHA-256 fingerprint binding, expiry, and secret checks |

Run all 149 tests from the repository root:

```bash
# macOS / Linux (Bash)
(cd "content/example-resources/en/privacy-and-governance/examples/privacy_review" && python3 -B privacy_review.py --self-test && python3 -B test_privacy_review.py)
(cd "content/example-resources/en/privacy-and-governance/examples/governance_pack" && python3 -B governance_pack.py --self-test && python3 -B test_governance_pack.py)
```

```powershell
# Windows (PowerShell)
Push-Location -LiteralPath "content/example-resources/en/privacy-and-governance/examples/privacy_review"
python -B .\privacy_review.py --self-test
python -B .\test_privacy_review.py
Pop-Location

Push-Location -LiteralPath "content/example-resources/en/privacy-and-governance/examples/governance_pack"
python -B .\governance_pack.py --self-test
python -B .\test_governance_pack.py
Pop-Location
```

## Authoritative References

| Topic | Source |
| --- | --- |
| AI risk management framework | [NIST AI Risk Management Framework (AI RMF 1.0 & GenAI Profile)](https://www.nist.gov/itl/ai-risk-management-framework) |
| Privacy engineering & DP guidance | [NIST Privacy Framework](https://www.nist.gov/privacy-framework) / [NIST SP 800-226 Guidelines for Evaluating Differential Privacy Guarantees](https://csrc.nist.gov/pubs/sp/800/226/final) |
| Regulatory risk-tier reference | [EU Artificial Intelligence Act (Regulation (EU) 2024/1689)](https://eur-lex.europa.eu/eli/reg/2024/1689/oj) / [OECD AI Principles](https://oecd.ai/en/ai-principles) |
| Privacy threat modeling | [LINDDUN Privacy Threat Modeling Framework](https://linddun.org/) |
| Model and system documentation | Mitchell et al., [Model Cards for Model Reporting](https://arxiv.org/abs/1810.03993) |
