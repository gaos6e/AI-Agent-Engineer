---
title: "The Reality of Vendor Retention and Zero Data Retention (ZDR): Data Residency, Enterprise Contracts, and Self-Hosting Boundaries"
tags:
  - AI-Agent-Engineer
  - privacy-engineering
  - zdr
  - data-residency
  - vendor-governance
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 隐私工程与AI治理/03-供应商留存真相与零数据保留.md
translation_source_hash: d0e3f5bfe5eedff8d576c7d2893b63db0f6d0549779d948ab78c005da5820d30
translation_route: zh-CN/隐私工程与AI治理/03-供应商留存真相与零数据保留
translation_default_route: zh-CN/隐私工程与AI治理/03-供应商留存真相与零数据保留
---

# The Reality of Vendor Retention and Zero Data Retention (ZDR): Data Residency, Enterprise Contracts, and Self-Hosting Boundaries

> [!abstract] Core Mental Model
> - **"Not used for training" does NOT mean Zero Data Retention (ZDR)**: standard commercial LLM APIs still persist prompts and outputs on vendor disk for **7–30 days** for abuse and safety monitoring unless you hold an explicit ZDR addendum on eligible stateless endpoints.
> - **A single stateful flag silently breaks ZDR**: enabling `store=true`, hosted threads, Files APIs, Batch APIs, or vendor-hosted web search routinely falls inside explicit **ZDR exclusions**—writing sensitive prompts straight to cloud disk.
> - **"Billed in Europe" does not guarantee "processed in Europe"**: global API endpoints silently fail over across continents during GPU spikes unless you pin a regional endpoint and disable cross-region overflow routing.
> - **Enforce contracts in gateway code, not Slack reminders**: pair contractual DPAs/BAAs/ZDR addenda with a deterministic egress policy router that blocks stateful flags, locks tenant regions, and routes `restricted` workloads strictly to self-hosted VPC clusters.

## 1. Problem and Intuition: How "No Training" Still Left Patient Data on Vendor Disk for 30 Days

A health-tech team cleared early internal review by screenshotting a vendor FAQ: *"We never train models on commercial API data."* Three months later, a SOC 2 + HIPAA auditor flagged two major violations immediately:

1. **Abuse-monitoring retention mistaken for ZDR**: Standard API terms retained payloads for up to 30 days—with human trust-and-safety reviewers authorized to inspect flagged calls. Sending Protected Health Information (PHI) without both a signed **BAA (Business Associate Agreement)** and **ZDR** broke compliance on day one.
2. **One debug flag shattered ZDR**: Even after signing ZDR, an engineer toggled `store=True` on a stateful Responses endpoint using a global URL—persisting German patient summaries inside a U.S. datacenter.

Contracts define legal boundaries; **egress gateway code enforces technical boundaries**. You need both.

## 2. Architecture and Mechanism: Retention Tiers, Residency, and Compliance-as-Code Routing

```mermaid
flowchart TB
    Req["Agent Model Call (tenant_region / data_class / request_params)"] --> Gate["Enterprise Egress Compliance Gateway (Policy Enforcement Point)"]

    Gate --> Check1{"1. Validate Data Class & ZDR-Breaking Flags"}
    Check1 -->|"restricted or zero-egress mandate"| SelfHost["Path C: Self-Hosted VPC Cluster (vLLM / SGLang, Physical Zero Egress)"]
    Check1 -->|"store=true / Batch / Files detected"| Block["Block Immediately (Fail-Closed: Never Bypass ZDR)"]

    Check1 -->|"personal_redacted / internal"| Check2{"2. Validate Regional Residency & Active Contracts"}
    Check2 -->|"Regional Residency + ZDR / DPA / BAA"| ManagedVPC["Path B: Cloud-Managed Regional VPC (PrivateLink, No Cross-Region Failover)"]
    Check2 -->|"public / approved stateless ZDR"| CloudZDR["Path A: Direct Commercial Stateless ZDR API (RAM Only)"]
    Check2 -->|"Missing Contract / Region Mismatch"| Block
```

### 1. Four Vendor Retention Tiers Engineers Frequently Confuse

| Tier | What Actually Happens on Vendor Infra | Hidden Gotcha / Engineering Check |
| --- | --- | --- |
| **1. Consumer Terms** | Prompts stored indefinitely and used for future training by default | **Strictly banned** for any company code, customer data, or production agents |
| **2. Standard Commercial API ("No Training")** | Excluded from training, yet logged on disk 7–30 days for abuse review | Never describe this to compliance as "zero retention"; still involves storage & human review |
| **3. Signed ZDR Addendum** | Stateless inference processed in volatile memory only (no payload persistence) | **Check endpoint exclusions**: `store=true`, Files, Batch, Fine-Tuning, and hosted web search usually void ZDR |
| **4. Regional Managed VPC (PrivateLink)** | Private backbone routing pinned to a specific cloud region (e.g., `eu-central-1`) | Confirm **cross-region inference profiles** are disabled so peak traffic cannot spill overseas |

### 2. Five Contractual & Operational Clauses Every Platform Engineer Must Check

Echoing Lesson 07's [[privacy-and-governance/examples/governance_pack/governance_pack.py|governance_pack.py]] `vendor` register:
1. **DPA & cross-border transfer mechanisms (e.g., EU SCCs)**: confirms processor role and discloses subprocessors.
2. **Sector addenda (HIPAA BAA, financial outsourcing)**: check **which exact model snapshots** are covered—preview/beta models are routinely excluded!
3. **Tenant-isolated volatile prompt caching**: verify KV-cache prefix caching lives strictly in tenant-isolated RAM/HBM with short TTLs (minutes), never shared across orgs.
4. **Material change notice (`change_notice`)**: advance notice (30–60 days) before retention changes, subprocessor additions, or silent model swaps.
5. **Tested exit plan (`exit_plan`)**: ability to cut traffic over to an alternate regional host or self-hosted open-weights engine within 24 hours (see [[inference-and-local-deployment/00-index|Inference Engines & Local Deployment]]).

## 3. Concrete Code and Engineering Practice: ZDR & Data-Residency Egress Gateway

### Before: Scattered Direct Global Calls That Silently Break ZDR

```python
# Anti-pattern: bypasses regional residency and turns on server-side disk storage
def naive_call_llm(prompt: str, tenant_region: str) -> dict:
    return {
        "endpoint": "https://api.global-provider.example/v1/responses",
        "store": True,  # silently voids ZDR addendum!
        "input": prompt,
    }
```

### After: Deterministic ZDR, Residency, BAA & VPC Routing Gateway (Python 3.12+)

```python
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

DataClass = Literal["public", "internal", "personal_redacted", "restricted"]
Region = Literal["EU", "US", "CN", "GLOBAL"]
HostingTier = Literal["cloud_zdr", "cloud_regional_vpc", "self_hosted_vpc"]

# Stateful parameters that void or bypass stateless Zero Data Retention (ZDR)
ZDR_FORBIDDEN_PARAMS = {"store", "persist_thread", "batch_mode", "upload_file_id"}


class ComplianceRoutingError(PermissionError):
    """Fail closed whenever a model call breaches ZDR, residency, or VPC policy."""


@dataclass(frozen=True)
class ApprovedEndpoint:
    endpoint_id: str
    hosting_tier: HostingTier
    region: Region
    zdr_contract_active: bool
    cross_region_failover_enabled: bool
    hipaa_baa_covered: bool
    url: str


@dataclass(frozen=True)
class ModelRequestContext:
    tenant_id: str
    tenant_region: Region
    data_class: DataClass
    contains_phi: bool
    request_params: dict[str, Any]


def select_compliant_endpoint(
    ctx: ModelRequestContext,
    endpoints: list[ApprovedEndpoint],
) -> ApprovedEndpoint:
    """Enforce ZDR flag bans, restricted VPC lock, BAA coverage, and regional residency."""
    # Gate 1: Block ZDR-breaking stateful parameters on all non-public workloads
    if ctx.data_class != "public":
        violating = [
            key
            for key in ZDR_FORBIDDEN_PARAMS
            if ctx.request_params.get(key) not in (None, False, "")
        ]
        if violating:
            raise ComplianceRoutingError(
                f"Stateful parameters {violating} violate ZDR policy for data_class={ctx.data_class}"
            )

    candidates: list[ApprovedEndpoint] = []
    for ep in endpoints:
        # Gate 2: restricted data stays physically inside self-hosted VPC clusters
        if ctx.data_class == "restricted" and ep.hosting_tier != "self_hosted_vpc":
            continue

        # Gate 3: non-public workloads require active ZDR or self-hosted VPC
        if ctx.data_class != "public" and not ep.zdr_contract_active:
            continue

        # Gate 4: PHI requires BAA-covered endpoint or self-hosted VPC
        if ctx.contains_phi and not (ep.hipaa_baa_covered or ep.hosting_tier == "self_hosted_vpc"):
            continue

        # Gate 5: Strict residency — regulated regions must pin regional endpoints with overflow off
        if ctx.tenant_region in {"EU", "CN"}:
            if ep.region != ctx.tenant_region or ep.cross_region_failover_enabled:
                continue

        candidates.append(ep)

    if not candidates:
        raise ComplianceRoutingError(
            f"No compliant endpoint available for tenant={ctx.tenant_id} "
            f"(region={ctx.tenant_region}, data_class={ctx.data_class}, phi={ctx.contains_phi})"
        )

    priority = {"cloud_zdr": 0, "cloud_regional_vpc": 1, "self_hosted_vpc": 2}
    candidates.sort(key=lambda e: priority[e.hosting_tier])
    return candidates[0]


if __name__ == "__main__":
    catalog = [
        ApprovedEndpoint(
            endpoint_id="global-zdr-api",
            hosting_tier="cloud_zdr",
            region="GLOBAL",
            zdr_contract_active=True,
            cross_region_failover_enabled=True,
            hipaa_baa_covered=False,
            url="https://api.zdr-provider.example/v1/chat",
        ),
        ApprovedEndpoint(
            endpoint_id="eu-managed-vpc",
            hosting_tier="cloud_regional_vpc",
            region="EU",
            zdr_contract_active=True,
            cross_region_failover_enabled=False,
            hipaa_baa_covered=True,
            url="https://eu-central-1.privatelink.cloud.example/v1/chat",
        ),
        ApprovedEndpoint(
            endpoint_id="eu-self-hosted-vllm",
            hosting_tier="self_hosted_vpc",
            region="EU",
            zdr_contract_active=True,
            cross_region_failover_enabled=False,
            hipaa_baa_covered=True,
            url="https://vllm.internal.eu.corp/v1/chat",
        ),
    ]

    ep1 = select_compliant_endpoint(
        ModelRequestContext("eu-clinic-1", "EU", "personal_redacted", True, {"store": False}),
        catalog,
    )
    print("EU PHI personal_redacted ->", ep1.endpoint_id)

    ep2 = select_compliant_endpoint(
        ModelRequestContext("eu-bank-9", "EU", "restricted", False, {"store": False}),
        catalog,
    )
    print("EU restricted ->", ep2.endpoint_id)

    try:
        select_compliant_endpoint(
            ModelRequestContext("eu-clinic-1", "EU", "internal", False, {"store": True}),
            catalog,
        )
    except ComplianceRoutingError as err:
        print("Blocked ZDR violation:", err)
```

Save as `zdr_residency_gateway.py` and run locally:

```bash
# macOS / Linux (Bash)
python3 zdr_residency_gateway.py
```

```powershell
# Windows (PowerShell)
python .\zdr_residency_gateway.py
```

Encoding residency and ZDR constraints directly inside your egress router turns paper policy into **Compliance as Code** that fails closed before a bad request ever leaves your network.

## 4. Engineering Tradeoffs and Common Pitfalls

| Deployment Model | Target Data Tiers | Frontier Capability | Privacy / Retention Control | Ops & TCO |
| --- | --- | --- | --- | --- |
| **Direct Commercial ZDR API** | `public`, `internal`, strictly pseudonymized `personal` | **Highest** (day-one frontier reasoning/multimodal models) | Medium–High (contractual + stateless constraints) | **Lowest** (pay-per-token, zero GPU ops) |
| **Cloud Regional Managed VPC (Bedrock / Vertex / Azure PrivateLink)** | Residency-, SOC 2-, or HIPAA-regulated `internal` & redacted `personal` | High (short lag behind day-one releases) | High (private link, unified IAM/KMS, hard regional pinning) | Moderate (managed convenience premium) |
| **Self-Hosted VPC (`vLLM` / `SGLang`)** | `restricted` secrets, unredacted PHI/financial/defense records | Strong (frontier open weights) | **Maximum** (physical zero egress, total lifecycle control) | **High** (GPU capacity, autoscaling, on-call ops) |

### Three Frequently Missed Vendor Traps

1. **Securing the chat LLM while leaking through sidecar APIs**: Teams sign ZDR for their main LLM, then wire up unvetted third-party embedding APIs, rerankers, PDF parsers, and cloud ASR endpoints—leaking every document through side doors! Inventory **every external hop** in the pipeline.
2. **Enabling vendor-hosted web search on sensitive tenants**: Even under ZDR, a hosted web-search tool emits model-formulated queries containing internal codenames or customer names straight to public search engines outside ZDR coverage.
3. **Switching to Preview/Beta model IDs silently**: Enterprise ZDR and BAA addenda frequently cover GA model snapshots only. Enforce an explicit GA-approved endpoint registry inside your gateway.

## 5. Self-Check Questions

### Question 1: A vendor account rep emails: "Rest assured, our commercial API never trains on customer data." Why can you still NOT sign off on Zero Data Retention (ZDR) for sensitive workloads?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
"No training" excludes prompts from training corpora, yet standard commercial APIs still persist requests and responses on disk for 7–30 days for automated abuse scanning and potential human safety review. Regulated data requires a formally executed ZDR addendum (plus DPA/BAA where applicable) verified against eligible stateless endpoints.

</details>

### Question 2: Even after signing an enterprise ZDR contract, why must your egress gateway block `store=True`, Files API uploads, and Batch API calls in code for sensitive workloads?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
ZDR applies only to stateless online inference. Stateful features (`store=True`, managed threads, Files, Batch) inherently require disk persistence on vendor servers and are explicitly excluded from ZDR clauses. Relying on developer memory fails quickly under incident debugging; enforcing a fail-closed parameter check inside your egress gateway guarantees ZDR invariants stay intact.

</details>

### Question 3: A global bank needs one platform serving (a) public earnings-call Q&A, (b) redacted EU customer claims, and (c) unredacted anti-money-laundering ledger investigations (`restricted`). How would you tier its model routing?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Reference Answer**:
Use a **three-tier compliance router**:
1. Public earnings Q&A (`public`) → commercial stateless ZDR API for maximum capability and low ops cost.
2. Redacted EU claims (`personal_redacted`, `EU`) → EU-local PII pseudonymization gateway → EU-pinned regional managed VPC endpoint (PrivateLink, DPA/ZDR signed, cross-region failover disabled).
3. Unredacted AML ledgers (`restricted`) → zero egress, routed strictly to a self-hosted VPC `vLLM` / `SGLang` open-weights cluster with internal embeddings and vector stores.

</details>

## References

- [OpenAI Enterprise Privacy & Zero Data Retention (ZDR) Docs](https://openai.com/enterprise-privacy/)
- [Anthropic Commercial Terms & Zero Data Retention Policy](https://privacy.anthropic.com/)
- [Google Cloud Vertex AI Data Governance & Zero Data Retention](https://cloud.google.com/vertex-ai/generative-ai/docs/data-governance)
- [AWS Bedrock Data Protection & PrivateLink Documentation](https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html)
- [[inference-and-local-deployment/00-index|Inference Engines, Constrained Decoding, and Local Deployment]]
