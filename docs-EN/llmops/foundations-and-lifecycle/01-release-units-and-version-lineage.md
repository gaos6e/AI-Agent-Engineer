---
title: "Release Units and Version Lineage"
tags:
  - llmops
  - mlops
  - versioning
  - registry
aliases:
  - LLM Application Version Lineage
  - Immutable Release Bundle
difficulty: advanced
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: LLMOps/01-基础与生命周期/01-发布单元与版本谱系.md
translation_source_hash: a82b28ef59398f8cc63634092306f7ff6adec5e3c5ae0399ee5dc1f3111b0d40
translation_route: zh-CN/LLMOps/01-基础与生命周期/01-发布单元与版本谱系
translation_default_route: zh-CN/LLMOps/01-基础与生命周期/01-发布单元与版本谱系
---

# Release Units and Version Lineage

> [!abstract] Core Mental Model
> - **LLMOps inherits and expands the two cornerstones of MLOps—Artifact/Model Registries and Immutable Lineage**: your atomic operational unit is no longer a lone weight file, but a 10-component **Immutable Release Bundle**.
> - **Mutating any single layer changes agent behavior**: code commit, SDK lockfile, prompt SHA, context policy, RAG index snapshot, model snapshot, tool schema/implementation, guardrails, eval evidence, and routing/pricing must deploy and roll back together.
> - **Ban floating aliases from production manifests**: resolve pointers like `latest`, `production`, `champion`, or `HEAD` into immutable SHA-256 digests and dated model snapshots at bundle build time—never mid-rollout.
> - **Reconstruct full lineage from any live `trace_id` in under 60 seconds**: if you cannot prove which prompt, RAG index, and tool contract served a bad answer, you have logs—not lineage.

## Problem & Intuition: Why "Recording Model Name + Git Commit" Still Fails Forensics

On Wednesday morning, a support agent suddenly began misquoting return shipping rules on every single ticket. Engineers checked deployment logs: *"Same model snapshot, zero Git commits since Monday!"*

Four frantic hours later, three "ghost edits" outside Git emerged:
1. Operations edited a live prompt template inside an admin CMS Tuesday evening with no hash and no eval gate;
2. An overnight ingestion cron overwrote the vector index in place instead of publishing an immutable snapshot ID;
3. The backend team quietly removed `shipping_fee` from `lookup_order`'s response payload—same tool name, broken behavior.

Classic MLOps conquered this exact failure mode with **Model Registries + Immutable Data Snapshots + Reproducible Pipeline DAGs**. Modern LLMOps extends that discipline across all ten layers of an agentic release.

## Artifact Registry & Immutable Release Bundle Lineage

```mermaid
flowchart TD
    subgraph REG["Versioned Artifact Registry (Unified MLOps & LLMOps)"]
        M1["Pinned Model Snapshot\nFloating aliases rejected"]
        M2["Prompt & Context Templates\nContent SHA-256"]
        M3["Tool / MCP Schemas + Code Versions\nPrevents silent side-effect drift"]
        M4["Immutable RAG Index Snapshot\nEmbedding + Chunking + Corpus Build ID"]
        M5["Guardrails + Routing/Fallback + Pricing Snapshot"]
    end

    M1 & M2 & M3 & M4 & M5 --> BDL["Immutable Release Bundle\nPinned release_id + manifest_sha256"]
    BDL --> EV["Reproducible CI Eval Pipeline\nsuite/dataset/rubric/grader/harness"]
    EV --> GATE["Release Gate Sign-Off\ncandidate_gate_evidence_sha256"]
    GATE --> PROD["Live Runtime & OTel Traces\nRecords resolved immutable IDs, never 'champion'"]
    PROD -.->|"60-second incident forensics from trace_id"| BDL
```

## The Ten Mandatory Components of an Immutable Release Bundle

| Component | Required Immutable Evidence | Classic "Ghost Drift" Trap |
| --- | --- | --- |
| **1. App Code** | Git commit SHA, container image digest | Hot-patched containers or `:latest` tags |
| **2. API & SDK** | API contract version, lockfile SHA-256 | Unpinned SDK bump altering tool-call parsing |
| **3. Prompt Templates** | `prompt_id`, content SHA-256, variable schema | Unversioned live edits in a web CMS |
| **4. Context Policy** | Ordering, token budgets, trimming/summary rules | Raising history limit silently truncates RAG chunks |
| **5. RAG Snapshot** | Index snapshot ID, embedding/chunking/reranker version | Mutating vectors in place makes yesterday unreproducible |
| **6. Model & Decoding** | Provider, dated model snapshot, temperature/max tokens | Floating aliases (`model-latest`) |
| **7. Tools & MCP** | Unique tool names, schema SHA-256, implementation & ACLs | Same schema name with altered backend side effects |
| **8. Guardrails** | Input/output classifier versions, `fail-closed` rules | Hot-swapping policies without offline regression |
| **9. Eval Evidence** | Suite, dataset, rubric, grader, harness & report SHA-256 | Saving only a headline screenshot |
| **10. Routing & Pricing** | Routing policy, validated fallback manifest, pricing snapshot | Ad-hoc failover or recalculating old spend at new prices |

## Immutable Versions vs. Mutable Pointers

Pointers like `production` or `champion` are handy for human workflows, provided your release pipeline obeys four rules:
1. Resolve pointers at bundle freeze time into concrete hashes and snapshot IDs;
2. Never re-resolve pointers mid-eval or mid-canary;
3. Emit resolved immutable IDs onto every OTel Trace—never just `alias=champion`;
4. Where a cloud vendor refuses to expose frozen dated weights, document explicitly *"server-side weight immutability unproven"* and backstop with [[llmops/production-engineering/08-continuous-evaluation-provider-drift-and-governance|scheduled canary drift probes]].

## Concrete Code: Python 3.12+ Immutable Manifest Validator & Floating-Alias Blocker

```python
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import asdict, dataclass

FLOATING_ALIAS_PATTERN = re.compile(
    r"^(?:latest|current|production|champion|head|main|master)$|"
    r"(?::latest$)|(?:^refs/(?:heads|remotes)/)|(?:^(?:origin|upstream)/)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class ReleaseManifest:
    release_id: str
    app_commit: str
    prompt_sha256: str
    rag_index_snapshot: str
    model_provider: str
    model_snapshot: str
    tool_schemas_sha256: dict[str, str]
    guardrail_policy_version: str
    fallback_release_id: str
    pricing_snapshot: str

    def validate_immutability(self) -> None:
        fields_to_check = {
            "release_id": self.release_id,
            "app_commit": self.app_commit,
            "rag_index_snapshot": self.rag_index_snapshot,
            "model_snapshot": self.model_snapshot,
            "guardrail_policy_version": self.guardrail_policy_version,
            "fallback_release_id": self.fallback_release_id,
        }
        for name, val in fields_to_check.items():
            if FLOATING_ALIAS_PATTERN.search(val.strip()):
                raise ValueError(f"Floating alias rejected in immutable manifest field {name}={val!r}")
        if self.fallback_release_id == self.release_id:
            raise ValueError("fallback_release_id cannot self-reference release_id")
        if len(self.prompt_sha256) != 64:
            raise ValueError("prompt_sha256 must be a full 64-hex SHA-256 digest")

    def canonical_digest(self) -> str:
        self.validate_immutability()
        payload = json.dumps(
            asdict(self), ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
        ).encode("utf-8")
        return hashlib.sha256(payload).hexdigest()
```

## Self-Check

1. **If prompt templates already live in Git, why must the Release Manifest also record `prompt_sha256` and `rag_index_snapshot` separately from `app_commit`?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① Prompts are frequently loaded via config stores, environment overrides, or dynamic templating—hashing the exact loaded prompt bytes catches silent config drift; ② RAG vector indexes are built asynchronously as external data artifacts outside app source control—without pinning `rag_index_snapshot`, identical code returns different evidence from day to day.
   </details>

2. **When a commercial API exposes only an unpinned alias (e.g., `provider-pro`), what can your lineage prove, what can't it prove, and how do you compensate?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   - **Proves**: your own prompts, tool schemas, RAG snapshot, decoding params, and routing didn't change, plus the vendor's reported `gen_ai.response.model` and request IDs.
   - **Cannot prove**: that vendor weights, quantization kernels, or safety filters remained static.
   - **Compensation**: declare the immutability gap explicitly in the manifest, run scheduled golden canary drift probes every few hours, and keep a validated cross-provider or pinned-snapshot `fallback_release_id` ready.
   </details>

3. **Why must incident rollback always revert the *entire* immutable Release Manifest rather than manually editing the prompt back to yesterday's wording?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   Prompts, tool schemas, output parsers, guardrails, and retrieval layouts are tightly coupled. Reverting only prompt text creates an untested Frankenstein hybrid that never passed any offline gate and frequently triggers secondary outages. Atomic rollback to the last validated immutable Release Bundle is the only safe recovery unit.
   </details>

## Summary & Next Step

Now that every deployable agent bundle is immutable and traceable, we control how those bundles reach external LLMs and self-hosted clusters: **Enterprise AI Gateways, hierarchical quotas, deadline budgets, and safe retries**. Continue to [[llmops/production-engineering/02-gateways-quotas-and-resilience|Gateways, Quotas, and Resilience]].

## Verified References

- [MLflow 3 Model Registry & Artifact Tracking](https://mlflow.org/docs/latest/ml/tracking/) (verified 2026-12-04)
- [OpenAI API Backwards Compatibility & Snapshots](https://developers.openai.com/api/reference/overview#backwards-compatibility) (verified 2026-12-04)
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1) (verified 2026-12-04)
