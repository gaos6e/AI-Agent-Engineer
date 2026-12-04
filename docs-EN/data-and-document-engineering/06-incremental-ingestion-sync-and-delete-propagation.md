---
title: "Incremental Ingestion, Version Sync, and Delete Propagation: Tombstones and Stale Document Governance"
tags:
  - ai-agent-engineer
  - data-engineering
  - incremental-ingestion
  - tombstone
  - delete-propagation
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据工程与文档解析/06-增量摄取、版本同步与删除传播.md
translation_source_hash: f5a0b3ec260c780cb96d350ded6a0b4aa6cac4b41201a209434745ebdb764840
translation_route: zh-CN/数据工程与文档解析/06-增量摄取、版本同步与删除传播
translation_default_route: zh-CN/数据工程与文档解析/06-增量摄取、版本同步与删除传播
---

# Incremental Ingestion, Version Sync, and Delete Propagation: Tombstones and Stale Document Governance

> [!abstract] Core Mental Model
> - **Initial bulk loading is easy; day-2 mutation sync is where production RAG pipelines break**: Renames, in-place edits, tightened ACLs, source deletions, and out-of-order queue retries quickly turn unguarded indexes into museums of stale facts and leaked drafts.
> - **Always write new revisions before retiring old ones—never delete first and reparse later**: Use **Write-New -> Atomic Pointer/CAS Swap -> Purge-Old-Orphans** so live queries never hit an empty gap during reparsing and shortened documents never leave orphan chunks behind.
> - **Deletion requires a version-fenced Tombstone, not just `DELETE FROM vectors`**: Without persistent tombstones, an in-flight older ingestion worker finishing ten minutes late silently resurrects a deleted confidential document back into live search.

## 1. The Problem & Intuition: "We Deleted That Policy Three Days Ago—Why Is the Agent Still Citing It?"

This is one of the highest-severity production RAG incidents. Legal pulled a flawed draft privacy notice at 10:00 AM Monday and deleted it from the source repository. On Wednesday afternoon, the support agent was still quoting that withdrawn draft verbatim.

Postmortem logs showed the classic **deletion black hole + zombie resurrection** combo:
1. **Polling blind spot**: Incremental pollers querying `updated_at > last_cursor` never see hard-deleted files because deleted items vanish from the API response.
2. **Orphan chunks**: When a 12-chunk doc was edited down to 7 chunks, an index-by-ordinal `upsert` overwrote chunks `0..6` and left obsolete chunks `7..11` permanently alive.
3. **Zombie resurrection**: A slow GPU parse triggered at 09:59 sat queued for 15 minutes; the 10:00 delete purged live rows; at 10:14 the delayed 09:59 job finished embedding and ran `upsert`—quietly restoring the deleted document!

## 2. Incremental Sync, Blue-Green Swaps, and Tombstone Fencing

```mermaid
flowchart TB
    Source["Upstream Sources\n(Git / S3 / Confluence / DB)"] --> Detect["1. Dual Change Detection\n(Real-Time CDC/Webhooks + Periodic Manifest Diff)"]
    Detect --> Plan{"Change Classifier\n(Compare raw_sha256 + parse_rev + chunk_ver + acl_hash)"}
    Plan -- "All 4 Digests Match" --> Skip["NOOP Skip (Zero Compute)"]
    Plan -- "Only ACL / Status Changed" --> MetaPatch["In-Place CAS Metadata Patch\n(Zero Re-Parse / Zero Re-Embed!)"]
    Plan -- "Bytes or Parser Changed" --> BlueGreen["2. Blue-Green Revision Swap\nWrite All New Rev Chunks -> CAS Active Rev -> Purge Old Orphans"]
    Plan -- "Deleted / Unpublished" --> Tomb["3. Persist Fenced Tombstone\n(doc_id + deleted_source_rev + delete_event_id)"]
    Tomb --> Cascade["Purge FTS + Vector Index + Caches\n& Reject All Stale Replay Upserts"]
```

### Four Core Synchronization Invariants

1. **Four-layer change fingerprints**: Separate `raw_sha256` (content), `parse_revision_sha256` (parser + config), `chunk_strategy_version`, and `acl_snapshot_sha256`. When HR adds a permitted group to a 500-page manual, only `acl_snapshot_sha256` shifts—patch metadata in place without re-running OCR or re-embedding a single chunk.
2. **Document-atomic blue-green revision swap**: Write all new chunks stamped with the new `source_revision`, atomically advance the document's active revision pointer, and then purge every chunk where `document_id = X AND source_revision != active_rev`. Zero search downtime, zero orphan chunks.
3. **Persistent Tombstones + monotonic CAS fencing**: Record `Tombstone(document_id, tenant_id, deleted_source_revision, delete_event_id)` in the control plane (also implemented in depth inside the bundled [[knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py|Toy Vector Store]] via `Tombstone` and `ResurrectionToken`). Any late worker carrying `source_revision <= deleted_source_revision` fails cleanly with a conflict instead of resurrecting deleted data.
4. **Dual-track CDC + periodic Manifest Reconciliation**: Webhooks drop messages during deploys and rate-limit spikes. Run a scheduled lightweight **Manifest Diff** comparing active upstream `(document_id, etag/sha256, acl_hash)` metadata against the index control table—catching missed deletes and silent drift automatically.

## 3. Code Practice: Monotonic CAS, Orphan Purge, and Tombstone Fence Engine

This runnable Python 3.12+ sync controller demonstrates ACL-only fast patching, blue-green orphan cleanup, tombstone zombie-replay blocking, and periodic manifest reconciliation:

```python
from __future__ import annotations

from dataclasses import dataclass, replace


@dataclass(frozen=True)
class SourceManifestItem:
    document_id: str
    tenant_id: str
    source_revision: int
    raw_sha256: str
    acl: tuple[str, ...]
    chunks: tuple[str, ...]


@dataclass(frozen=True)
class IndexedChunk:
    chunk_id: str
    document_id: str
    tenant_id: str
    source_revision: int
    raw_sha256: str
    acl: tuple[str, ...]
    text: str


@dataclass(frozen=True)
class Tombstone:
    document_id: str
    tenant_id: str
    deleted_revision: int
    delete_event_id: str


class IncrementalSyncEngine:
    def __init__(self) -> None:
        self.active_rev: dict[tuple[str, str], int] = {}
        self.doc_raw_hash: dict[tuple[str, str], str] = {}
        self.chunks: dict[str, IndexedChunk] = {}
        self.tombstones: dict[tuple[str, str], Tombstone] = {}
        self.reembed_count: int = 0

    def sync_upsert(self, item: SourceManifestItem) -> str:
        """Incremental update with tombstone fencing, CAS revision checks, and orphan purge."""
        key = (item.tenant_id, item.document_id)
        norm_acl = tuple(sorted(set(item.acl)))

        tomb = self.tombstones.get(key)
        if tomb is not None and item.source_revision <= tomb.deleted_revision:
            return f"rejected:tombstone_fence(rev={item.source_revision}<=del={tomb.deleted_revision})"

        curr_rev = self.active_rev.get(key)
        if curr_rev is not None and item.source_revision < curr_rev:
            return f"rejected:stale_revision(rev={item.source_revision}<curr={curr_rev})"

        # Fast path: content unchanged, only ACL changed -> patch metadata with zero re-embedding
        if curr_rev is not None and self.doc_raw_hash.get(key) == item.raw_sha256:
            for cid, ch in list(self.chunks.items()):
                if ch.tenant_id == item.tenant_id and ch.document_id == item.document_id:
                    self.chunks[cid] = replace(
                        ch, source_revision=item.source_revision, acl=norm_acl
                    )
            self.active_rev[key] = item.source_revision
            self.tombstones.pop(key, None)
            return "acl_patched_without_reembed"

        # Blue-green swap: write all new chunks, advance active_rev, then purge old orphans
        new_chunks: dict[str, IndexedChunk] = {}
        for idx, text in enumerate(item.chunks):
            cid = f"{item.tenant_id}:{item.document_id}:r{item.source_revision}:c{idx}"
            new_chunks[cid] = IndexedChunk(
                chunk_id=cid,
                document_id=item.document_id,
                tenant_id=item.tenant_id,
                source_revision=item.source_revision,
                raw_sha256=item.raw_sha256,
                acl=norm_acl,
                text=text,
            )
        self.reembed_count += len(new_chunks)
        self.chunks.update(new_chunks)
        self.active_rev[key] = item.source_revision
        self.doc_raw_hash[key] = item.raw_sha256
        self.tombstones.pop(key, None)

        orphan_ids = [
            cid for cid, ch in self.chunks.items()
            if ch.tenant_id == item.tenant_id
            and ch.document_id == item.document_id
            and ch.source_revision != item.source_revision
        ]
        for oid in orphan_ids:
            del self.chunks[oid]

        return f"blue_green_swapped(new={len(new_chunks)},purged_orphans={len(orphan_ids)})"

    def sync_delete(
        self, *, tenant_id: str, document_id: str, deleted_revision: int, delete_event_id: str
    ) -> str:
        """Remove active chunks and persist a version-fenced tombstone."""
        key = (tenant_id, document_id)
        curr_rev = self.active_rev.get(key)
        if curr_rev is not None and deleted_revision < curr_rev:
            return "rejected:stale_delete_event"

        removed = [
            cid for cid, ch in self.chunks.items()
            if ch.tenant_id == tenant_id and ch.document_id == document_id
        ]
        for cid in removed:
            del self.chunks[cid]
        self.active_rev.pop(key, None)
        self.doc_raw_hash.pop(key, None)
        self.tombstones[key] = Tombstone(document_id, tenant_id, deleted_revision, delete_event_id)
        return f"deleted_and_tombstoned(removed_chunks={len(removed)})"

    def reconcile_against_source(
        self, tenant_id: str, live_source_ids: set[str], *, reconcile_revision: int
    ) -> list[str]:
        """Scheduled manifest diff catching missed webhook deletes automatically."""
        indexed_docs = {
            doc_id for (t_id, doc_id) in self.active_rev if t_id == tenant_id
        }
        stale_docs = sorted(indexed_docs - live_source_ids)
        for doc_id in stale_docs:
            self.sync_delete(
                tenant_id=tenant_id,
                document_id=doc_id,
                deleted_revision=reconcile_revision,
                delete_event_id=f"reconcile-{doc_id}-r{reconcile_revision}",
            )
        return stale_docs


if __name__ == "__main__":
    eng = IncrementalSyncEngine()
    print("1:", eng.sync_upsert(SourceManifestItem("doc_policy", "acme", 1, "hash_v1", ("eng",), ("p1", "p2", "p3"))))
    print("2:", eng.sync_upsert(SourceManifestItem("doc_policy", "acme", 2, "hash_v1", ("eng", "finance"), ("p1", "p2", "p3"))))
    print("3:", eng.sync_upsert(SourceManifestItem("doc_policy", "acme", 3, "hash_v2", ("eng", "finance"), ("p1_new",))))
    print("4a:", eng.sync_delete(tenant_id="acme", document_id="doc_policy", deleted_revision=4, delete_event_id="del_001"))
    print("4b:", eng.sync_upsert(SourceManifestItem("doc_policy", "acme", 2, "hash_v1", ("eng",), ("ghost",))))
    print("Live chunks remaining:", len(eng.chunks), "Total embeds:", eng.reembed_count)
```

## 4. Stale Document Governance

Even when deletion sync works flawlessly, unedited legacy docs ("Temporary 2023 Expense Rules") quietly rot inside wikis:

| Control | Practice | Payoff |
| --- | --- | --- |
| **Mandatory lifecycle metadata** | Enforce `effective_from`, `review_due_at`, `status` (`draft` / `published` / `deprecated` / `archived`), and `owner_team` | Pre-filter online queries strictly to `status == "published"` |
| **Freshness audits & auto-demotion** | Notify `owner_team` when `review_due_at` passes; demote or flag stale docs overdue by >90 days | Stops outdated policies from outranking current rules |
| **Citation-driven maintenance** | Join online retrieval telemetry with staleness metadata to prioritize the top-50 most-cited overdue docs | Focuses human editorial effort on actual user impact |

## 5. Self-Check

1. **Why is executing a physical `DELETE` in a vector store insufficient in an asynchronous ingestion pipeline, and how do Tombstones prevent zombie resurrection?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Async parsing and embedding queues introduce multi-minute lag and retries. Without a persistent Tombstone recording `(tenant_id, document_id, deleted_source_revision, delete_event_id)`, an older parse job queued before the delete can finish afterward and silently `upsert` the deleted document back into live search. A Tombstone establishes a monotonic version fence rejecting every stale replay deterministically.

</details>

2. **When a 100-page manual shrinks from 200 chunks down to 120 chunks, why does ordinal-based in-place `upsert` corrupt retrieval, and how does blue-green revision swapping prevent both orphan chunks and search gaps?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Ordinal in-place `upsert` overwrites chunks `0..119` while leaving obsolete chunks `120..199` alive as orphans, mixing old and new policy versions inside retrieval results. Blue-green swapping writes all 120 chunks under the new `source_revision`, advances the active revision pointer atomically, and purges all rows matching `source_revision != active_rev`—eliminating orphans without creating an empty search window during reparsing.

</details>

3. **Why can webhook/CDC streams alone never guarantee 100% delete consistency, and what backup mechanism closes the gap?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Webhooks can drop events during deployments, rate-limit spikes, expired signing keys, or bulk admin operations that bypass hooks. Pairing real-time CDC with scheduled lightweight **Manifest Reconciliation** (diffing live upstream `(document_id, revision, acl_hash)` lists against the index control plane) deterministically catches missed deletes and metadata drift.

</details>

## 6. Verified References

- Kleppmann, *Designing Data-Intensive Applications* (Chapters 5, 11, and 12 on CDC, idempotency, and distributed state synchronization)
- Bundled tombstone & `ResurrectionToken` reference: [[knowledge-base-and-retrieval/examples/vector_store/toy_vector_store.py|Toy Vector Store]]
- Telemetry & sync monitoring context: [[observability-and-monitoring/00-index|Observability and Monitoring]]
