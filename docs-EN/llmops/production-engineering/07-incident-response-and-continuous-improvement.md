---
title: "Incident Response and Continuous Improvement"
tags:
  - llmops
  - incident-response
  - postmortem
aliases:
  - LLM Application Incident Response
difficulty: advanced
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: LLMOps/02-生产工程/07-事故响应与持续改进.md
translation_source_hash: 1c69be74f344266ecc2f060349a4fa374d00fb9fb6888159cca9227412932b89
translation_route: zh-CN/LLMOps/02-生产工程/07-事故响应与持续改进
translation_default_route: zh-CN/LLMOps/02-生产工程/07-事故响应与持续改进
---

# Incident Response and Continuous Improvement

> [!abstract] Core Mental Model
> - **LLMOps incidents go far beyond HTTP 5xx**: hallucination surges, valid-schema unauthorized/duplicate tool writes, prompt-injection leaks, retry-storm spend blowouts, stale RAG indexes, and dropped OTel traces are all high-severity incidents.
> - **Split triage cleanly on one first question—"single release or all releases?"**: single-release regressions point to Manifest Diff, cache isolation, or routing; cross-release failures point to providers, shared gateways, RAG snapshots, or shared tools—**where rolling back app code won't stop the bleeding**.
> - **Two absolute taboos in the first 30 minutes**: never purge logs/overwrite snapshots before preserving forensic evidence, and never turn on unredacted global prompt logging in production (creating a second privacy incident).
> - **Close the loop in code, not slide decks**: turn redacted incident reproductions into offline regression gates, idempotency contract tests, and Game Day drills.

## Problem & Intuition: Why Rolling Back Only the Model Snapshot Didn't Stop Duplicate Tickets

Twenty minutes after a deployment, request volume stayed flat while token spend doubled and duplicate ticket creation spiked alongside retried spans. On-call blamed the newly upgraded LLM ("it's too eager to call tools!") and rolled back the model snapshot—yet duplicate tickets kept flooding in! Checking the full Manifest Diff exposed the real bug: the release also tightened the tool-gateway timeout from 5s to 1s and dropped the idempotency key on retries.

## First-30-Minute LLMOps Triage & Remediation Flow

```mermaid
flowchart TD
    INC["Non-5xx / Cost / Safety / Side-Effect Incident"] --> C1["0-5 min: Declare Severity & Contain\nHalt Canary / Disable write tools / Pin full SHA-256 lineage"]
    C1 --> SPLIT{"5-15 min: Limited to one new Release?"}
    SPLIT -->|"Single new Release"| NEW["Audit Release Manifest Diff\nPrompt / Tool Schema / Timeouts / Cache Keys -> Roll Back Full Manifest"]
    SPLIT -->|"All Releases impacted"| SHR["Inspect Shared Infra & External Deps\nProvider drift / AI Gateway / RAG Snapshot / Shared Tools -> Validated Fallback or Kill Switch"]
    NEW & SHR --> VER["15-30 min: Verify Recovery + Reconcile Side Effects\nCheck SLIs + Collector health + Clean up dirty writes/emails"]
    VER --> LOOP["Blameless Postmortem & Flywheel\nHuman triage & redaction -> Regression Gate + Idempotency Test + Drill"]
```

## Component-Level LLMOps Triage Matrix

| Live Symptom | Inspect First (0–5 min) | Misleading Reflex to Avoid |
| --- | --- | --- |
| **Only new release regressed** | Full `manifest_sha256` diff, per-release cache isolation, routing | Blaming "the model got dumber" |
| **Every release failed simultaneously** | Upstream provider probes, AI gateway quotas/breakers, shared RAG/MCP tools | Assuming app rollback fixes it |
| **Only RAG-backed requests erred** | Vector snapshot ID, ACL filters, chunking/reranker version | Blindly rewriting the system prompt |
| **Duplicate tool writes** | Tool timeout threshold, retry policy, `idempotency_key` propagation | Blaming "an over-eager LLM" |
| **Spend doubled at flat QPS** | Mean agent steps, loop stops, KV cache hit rate, retry multiplier, pricing snapshot | Assuming organic user surge |
| **Error/safety charts drop flat to `0`** | OTel Collector drops, business-event age, guardrail `fail-open` count | Celebrating a "clean deploy" |

## Five Non-Negotiable Rules for the First 30 Minutes

1. **Declare Incident Commander & freeze canary expansion immediately.**
2. **Contain via the narrowest safe lever**: kill-switch write tools for side-effect bugs, or roll back the **entire** immutable Release Manifest for single-release regressions.
3. **Freeze complete forensic lineage**: capture `release_id`, full 64-hex `manifest_sha256` & `candidate_gate_evidence_sha256`, routing policy, RAG snapshot ID, redacted OTel `trace_id`s, and provider request IDs.
4. **Never trigger a secondary privacy breach while debugging**: refuse to flip on full plaintext prompt logging across production traffic; scope forensics to metadata and isolated sandboxes.
5. **Verify three recovery axes before standing down**: ① live SLIs & safety spot checks, ② telemetry pipeline completeness, and ③ reconciliation/cleanup of external side effects already committed during the outage.

## Blameless Postmortems That Actually Change Next Quarter's Reliability

Every LLMOps postmortem answers three sharp questions:
1. **Why did offline gates miss it?** -> Admit a human-triaged, redacted minimal repro into the next versioned regression suite ([[evaluation-framework/methods-and-quality/08-offline-to-online-evidence-handoff-and-regression-loop|Evidence Handoff Loop]]) plus deterministic contract tests.
2. **Why didn't canaries or alerts catch it in 5 minutes?** -> Tighten dual-window burn, safety-coverage, or cost-per-request rules and test them in sandbox drills.
3. **Why did containment take 30 minutes instead of 3?** -> Automate one-click full-manifest rollback and write-tool kill switches in runbooks.

## Self-Check

1. **Scenario: Post-deploy QPS is flat, token cost doubled, duplicate tool writes spiked, and traces show retries. Why will rolling back *only* the model snapshot fail to stop duplicate writes?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Duplicate writes usually originate in **aggressive timeout budgets, non-idempotent client retry loops, or missing `idempotency_key` checks in the tool backend**—not the LLM's phrasing. Reverting only the model leaves the broken retry/timeout code active, so transient latency continues spawning duplicate mutations. Roll back the **entire immutable Release Manifest** (or kill-switch write tools).
   </details>

2. **From that same incident, write three verifiable postmortem action items (avoiding vague promises like "test more carefully").**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① **Tool contracts**: require `idempotency_key` on every write tool and add a CI contract test asserting 3 retries after timeout write exactly 1 DB row; ② **Offline release gate**: add the redacted timeout-retry failure to the regression suite plus a hard cap on mean retries and cost-increase ratio; ③ **Monitoring**: add `cost_per_request` and `retry_ratio` alerts plus a rehearsed runbook for one-click write-tool kill switches.
   </details>

3. **During a suspected prompt-injection leak investigation, why must you reject a proposal to temporarily log 100% of raw user prompts and system prompts in production?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Enabling unredacted global prompt logging floods shared telemetry storage with PII, session tokens, and proprietary records from thousands of unaffected customers—escalating a localized security probe into a company-wide data-retention compliance breach. Use low-sensitivity metadata to bound scope and perform redacted forensics strictly inside an isolated RBAC vault.
   </details>

## Summary & Next Step

Now run the full zero-dependency offline LLMOps release gate and 74-test verification suite in Python: [[llmops/project-and-self-check/08-offline-release-gate-project-and-self-check|Project: Offline Release Gate and Self-Check]].

## Verified References

- [NIST SP 800-61 Rev. 3: Incident Response Recommendations](https://csrc.nist.gov/pubs/sp/800/61/r3/final) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
- [Google SRE Book: Postmortem Culture](https://sre.google/sre-book/postmortem-culture/) (verified 2026-12-04)
