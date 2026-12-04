---
title: "Knowledge Base Information Architecture: Document Trees, Metadata Schemas, and Multi-Tenant ACL Boundaries"
tags:
  - ai-agent-engineer
  - knowledge-base
  - information-architecture
  - multi-tenant
  - acl
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 知识库与向量检索/01-知识库信息架构与多租户ACL边界.md
translation_source_hash: 950528416639a147959d68a9f9ed475e8261b3e23c6ec2875ed75d181ac3b36f
translation_route: zh-CN/知识库与向量检索/01-知识库信息架构与多租户ACL边界
translation_default_route: zh-CN/知识库与向量检索/01-知识库信息架构与多租户ACL边界
---

# Knowledge Base Information Architecture: Document Trees, Metadata Schemas, and Multi-Tenant ACL Boundaries

> [!abstract] Core Mental Model
> - **A knowledge base without information architecture degrades into an unsearchable swamp**: Dumping tens of thousands of raw files into one flat vector collection without hierarchy, lifecycle states, or controlled vocabularies causes version collisions and permission leaks immediately.
> - **Split metadata strictly into server-locked security fields and allow-listed business filters**: Security fields (`tenant_id`, `acl`, `status`, `embedding_revision`) must be bound exclusively from server-verified auth contexts and fail closed—never overridable by clients or LLMs.
> - **Enforce ACLs before scoring (Security Pre-Filtering)**: Even if a restricted document ranks #1 in cosine similarity, if the caller's `subject_groups` has an empty intersection with the chunk's `acl`, it must never reach candidates, rerankers, caches, or logs.

## 1. The Problem & Intuition: Why "Just Ingest Everything First" Backfires Fast

A growing SaaS company connected Confluence, Google Drive, Jira, and support tickets into one flat vector collection during week one. On launch day, an engineer asked:

> "How is the Q4 performance bonus multiplier calculated?"

The assistant cleanly retrieved and summarized `draft-2026-exec-bonus.docx`—an unpublished, executive-only CFO draft! The next day, support asked about API rate limits and got a deprecated 2023 v1 doc because its title matched verbatim.

Neither bug was an embedding failure. Both stemmed from missing **Information Architecture**:
1. No **publication lifecycle state** (`draft` / `published` / `archived`);
2. No **inherited document-tree ACL enforcement** isolating restricted folders;
3. No **canonical metadata schema** separating products, locales, and document classes.

## 2. Three-Layer Knowledge Base Information Architecture

```mermaid
flowchart TB
    Org["Tenant Boundary\n(Hard Physical or Logical Partition: tenant_id)"] --> Space["Vector Space / Corpus\n(Immutable Contract: space_id + model + dim + metric)"]
    Space --> Tree["Logical Document Tree\n(Domain / Product / Folder -> Inherited Default ACL & Lifecycle)"]
    Tree --> Doc["Logical Document\n(document_id + active_source_revision + status + owner)"]
    Doc --> Sec["Structural Section Path\n(section_path: H1 > H2 > H3)"]
    Sec --> Chunk["Retrievable Chunk / Point\n(Inherits tenant_id + acl_snapshot + status + business_filters)"]
```

### 1. Splitting Security Control Plane from Business Filters

Passing an arbitrary `filters: dict` from a client or LLM straight into a vector database lets attackers override `tenant_id` or query `status="draft"`. Mirroring the bundled [[knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py|Toy Vector Store]], separate metadata into three non-overlapping strata:

| Layer | Canonical Fields | Authoritative Source | Client / LLM Overridable? |
| --- | --- | --- | --- |
| **Mandatory Security Layer** | `tenant_id`, canonical sorted `acl`, `status` (`published` only online) | **Server auth middleware + upstream ACL sync** | **Never.** Missing/empty values fail closed immediately |
| **Contract & Lineage Layer** | `space_id`, `document_id`, `source_revision`, `embedding_revision`, `content_sha256`, `acl_snapshot_sha256` | **Ingestion & indexing control plane** | Read-only provenance; never user-mutable |
| **Allow-Listed Business Filters** | `product`, `language`, `doc_type`, `region`, `effective_year` | **Document tree + controlled vocabulary** | **Only allow-listed keys permitted**; unknown keys rejected |

### 2. Multi-Tenant Isolation Topology Tradeoffs

| Isolation Tier | Mechanism | Isolation Strength | Ops & Memory Efficiency | Best Fit |
| --- | --- | --- | --- | --- |
| **Shared index + mandatory payload pre-filter** | Single collection filtered by indexed `tenant_id` | Medium-high (depends on code-path discipline) | Highest efficiency for tens of thousands of tiny tenants | Long-tail SMB SaaS pool |
| **Tenant Partition Key / Payload Partitioning** | Qdrant Tenant Payload Index / Milvus Partition Key / PG partitions | High (co-located segments prevent filtered recall collapse) | Balanced efficiency + scale | **Default choice for most multi-tenant B2B SaaS** |
| **Dedicated Collection or Dedicated Cluster** | Per-tenant collection/instance + customer-managed KMS key | **Highest (zero noisy neighbors, instant tenant purge)** | Expensive beyond a few thousand tenants | Regulated finance, healthcare, enterprise VIP tiers |

### 3. Enterprise ACL Sync and Closing the Propagation Lag Window

- **Index-Time ACL Expansion (Push)**: Flatten effective access groups (`["group:eng", "group:sec", "user:u_99"]`) onto every chunk's `acl` payload; at query time, inject the caller's verified `subject_groups` and require non-empty intersection. Remember to pair group-permission updates with Lesson 06's metadata-only patching (zero re-embedding).
- **Hybrid Pre-Filter + Query-Time ReBAC Verification**: Because push-based sync carries a seconds-to-minutes propagation lag after offboarding or tightened sharing, high-sensitivity corpora (HR comp, M&A, source code) should pass Top-K candidate `document_id`s through a 2-ms real-time authorization engine (Google Zanzibar / OpenFGA style) before context assembly.

## 3. Code Practice: Fail-Closed AuthContext and Filter Allow-List Guard

### Before: Mixing Security and User Filters in One Untrusted Dict

```python
# Anti-pattern: caller or injected LLM can overwrite tenant_id or read drafts!
def search_kb_vulnerable(vdb, query_vec, user_filters: dict):
    return vdb.search(vector=query_vec, filter=user_filters, limit=10)
```

### After: Server-Bound Security Plan + Business Filter Allow-List (Python 3.12+)

```python
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
from typing import Any, Mapping


ALLOWED_BUSINESS_FILTERS = frozenset({"product", "language", "doc_type", "region"})


class SecurityContractError(ValueError):
    """Fail-closed exception for auth, tenant, or filter-allowlist violations."""


@dataclass(frozen=True)
class AuthContext:
    """Constructed strictly from server-verified JWT/session middleware—never LLM tool args."""
    tenant_id: str
    principal_id: str
    subject_groups: frozenset[str]

    def validate(self) -> None:
        if not self.tenant_id.strip() or not self.principal_id.strip():
            raise SecurityContractError("missing tenant_id or principal_id")
        if any(not g.strip() for g in self.subject_groups):
            raise SecurityContractError("blank group token in subject_groups")


@dataclass(frozen=True)
class KnowledgeChunkMeta:
    chunk_id: str
    tenant_id: str
    document_id: str
    source_revision: str
    status: str
    acl: frozenset[str]
    section_path: tuple[str, ...]
    product: str
    language: str
    doc_type: str = "guide"
    region: str = "global"

    def acl_snapshot_sha256(self) -> str:
        canonical = json.dumps(sorted(self.acl), separators=(",", ":"), ensure_ascii=False)
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def build_safe_filter_plan(
    auth: AuthContext,
    raw_business_filters: Mapping[str, str] | None = None,
) -> dict[str, Any] | None:
    """Compile a tamper-proof pre-filter plan; empty subject_groups fails closed to None."""
    auth.validate()
    if not auth.subject_groups:
        return None

    checked_business: dict[str, str] = {}
    for key, val in (raw_business_filters or {}).items():
        if key not in ALLOWED_BUSINESS_FILTERS:
            raise SecurityContractError(f"forbidden filter key: {key}")
        if not isinstance(val, str) or not val.strip():
            raise SecurityContractError(f"invalid filter value for {key}")
        checked_business[key] = val.strip()

    return {
        "must": {
            "tenant_id": auth.tenant_id,
            "status": "published",
            "acl_any_of": sorted(auth.subject_groups),
            **checked_business,
        }
    }


def is_chunk_authorized(chunk: KnowledgeChunkMeta, filter_plan: dict[str, Any] | None) -> bool:
    """Deterministically enforce security and business predicates before scoring."""
    if filter_plan is None:
        return False
    must = filter_plan["must"]
    if chunk.tenant_id != must["tenant_id"] or chunk.status != must["status"]:
        return False
    if not chunk.acl.intersection(must["acl_any_of"]):
        return False
    for key in ALLOWED_BUSINESS_FILTERS:
        if key in must and getattr(chunk, key) != must[key]:
            return False
    return True


if __name__ == "__main__":
    chunks = [
        KnowledgeChunkMeta("c1", "acme", "d1", "r1", "published", frozenset({"eng"}), ("API", "Limits"), "payments", "en"),
        KnowledgeChunkMeta("c2", "acme", "d2", "r1", "draft", frozenset({"eng"}), ("API", "Limits"), "payments", "en"),
        KnowledgeChunkMeta("c3", "acme", "d3", "r1", "published", frozenset({"exec"}), ("HR", "Bonus"), "hr", "en"),
        KnowledgeChunkMeta("c4", "beta", "d9", "r1", "published", frozenset({"eng"}), ("API", "Limits"), "payments", "en"),
    ]

    alice = AuthContext(tenant_id="acme", principal_id="u_alice", subject_groups=frozenset({"eng"}))
    plan = build_safe_filter_plan(alice, {"product": "payments"})
    print("Alice visible chunks:", [c.chunk_id for c in chunks if is_chunk_authorized(c, plan)])

    try:
        build_safe_filter_plan(alice, {"status": "draft"})
    except SecurityContractError as exc:
        print("Blocked privilege escalation attempt:", exc)
```

## 4. Common Information Architecture Traps

1. **Silent permission widening on folder moves**: Moving a restricted subpage into a public wiki space (or out of it) must recompute `acl_snapshot_sha256` and propagate immediately.
2. **Uncontrolled metadata enums**: Allowing `"en"`, `"English"`, and `"en-US"` side by side breaks `language == "en"` filters silently. Enforce controlled vocabularies (ISO-639, ISO-3166, canonical product IDs) at ingestion.
3. **One monolithic schema for every document type**: FAQs, API references, legal contracts, and incident tickets need distinct chunking and ranking profiles—tag `doc_type` cleanly so routing can specialize.

## 5. Self-Check

1. **Why must `build_safe_filter_plan` fail closed (returning zero hits) when `auth.subject_groups` is empty—even if `tenant_id` is valid—rather than falling back to "tenant public documents"?**

<details>
<summary>Show Reference Answer & Explanation</summary>

An empty `subject_groups` set usually signals an IdP outage, malformed token, or a freshly offboarded user stripped of all group memberships. Falling back silently to default-visible docs risks leaking internal material to deactivated accounts. Instead, mark genuinely company-wide docs with an explicit group such as `group:all_employees`, issue that group to valid users via auth middleware, and fail closed whenever `subject_groups` is empty.

</details>

2. **How would you architect vector isolation for a platform serving 5,000 small SMB tenants alongside 10 regulated banking VIP tenants demanding physical isolation and customer-managed encryption keys?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Use **tiered multi-tenancy**: place the 5,000 SMB tenants on a shared cluster backed by **Tenant Partition Keys / Payload Partitioning** (high memory efficiency + co-located pre-filtered segments), and provision **dedicated collections or dedicated clusters with separate KMS keys** for the 10 banking VIPs (physical isolation, zero noisy neighbors, instant deprovisioning), unified behind one `AuthContext`-enforcing retrieval gateway.

</details>

3. **What blind spot affects index-time ACL expansion during employee offboarding or sudden document restriction, and how do you close it for sensitive corpora?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Push-based ACL sync has an asynchronous propagation lag (seconds to minutes) between upstream IdP/Drive changes and vector-store payload updates. For high-sensitivity corpora, keep index-time pre-filtering for fast recall and add a 2-ms **query-time ReBAC authorization check** (Zanzibar / OpenFGA) over the Top-K candidate `document_id`s before handing passages to rerankers or LLMs.

</details>

## 6. Verified References

- Google Research, [Zanzibar: Google's Consistent, Global Authorization System](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/)
- Qdrant Documentation, [Multitenancy and Partitioning Guide](https://qdrant.tech/documentation/guides/multiple-partitions/)
- Bundled code reference: [[knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py|Toy Vector Store]]
