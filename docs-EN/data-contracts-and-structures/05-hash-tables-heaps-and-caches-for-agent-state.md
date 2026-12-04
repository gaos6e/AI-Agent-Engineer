---
title: "Hash Tables, Heaps, and Caches for Agent State"
tags:
  - AI-Agent-Engineer
  - data-structures
  - hash-table
  - heap
  - cache
  - lru
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据契约与数据结构/05-哈希表、堆与缓存-Agent状态与检索数据结构.md
translation_source_hash: f55eee2cebb7c7e7ad246a6037f5a69bc19c3e43df1ec8915b023dd60d0fb7a8
translation_route: zh-CN/数据契约与数据结构/05-哈希表、堆与缓存-Agent状态与检索数据结构
translation_default_route: zh-CN/数据契约与数据结构/05-哈希表、堆与缓存-Agent状态与检索数据结构
---

# Hash Tables, Heaps, and Caches for Agent State

> [!abstract] Core Mental Model
> - **Hash tables are the $O(1)$ backbone of agent runtimes**: Idempotency dedup, tool registries, multi-retriever fusion (RRF), and session lookups all rely on hash maps—but without an eviction cap, they eventually OOM your container.
> - **Binary heaps power Top-K retrieval and deterministic priority queues**: Extracting the top 10 chunks from 100,000 candidates does not require $O(N \log N)$ full sorting; a size-$K$ min-heap runs in $O(N \log K)$ time and $O(K)$ memory, while priority schedulers pop the highest-priority ready task in $O(\log V)$.
> - **Every production cache must answer two questions: capacity eviction (LRU) and freshness expiry (TTL)**: Unbounded `dict` caches leak memory and serve stale knowledge; `OrderedDict` (hash map + doubly linked list) plus `time.monotonic()` gives an $O(1)$ local cache foundation.

## Problem & Intuition: Why Prototype Lists and Naked Dicts Break in Production

Three recurring performance and stability incidents hit almost every growing agent codebase:

1. **Deduplicating with a `list`**: A RAG pipeline merges results or deduplicates `request_id` values with `if doc_id not in seen_ids: seen_ids.append(doc_id)`. With 30 demo chunks, nobody notices. At 50,000 batch records, every `in` check scans linearly, degrading total runtime to $O(N^2)$ and burning 1,000x the CPU.
2. **Full-sorting on every Top-K or scheduler tick**: Calling `tasks.sort()` on every step of a 5,000-step batch agent turns scheduling into $O(N^2 \log N)$. Worse, sorting only by `priority` without a deterministic secondary key (like `task_id`) yields non-reproducible execution order across runs.
3. **Module-level `EMBEDDING_CACHE = {}` or `@functools.lru_cache` without TTL**:
   - An unbounded `dict` silently consumes 8 GB over three days until Kubernetes OOMKills the pod.
   - `@lru_cache` never expires entries by time—so yesterday's updated refund policy stays invisible behind a three-month-old cached answer, or a transient failure stays pinned in memory.

Choosing the right standard-library data structures eliminates all three failure modes before you ever need distributed infrastructure.

## Architecture & Mechanism: How the Three Core Structures Work Together

```mermaid
flowchart LR
    Req["Agent Request / Tool Call"] --> Dedup["Hash Set / Map: Idempotency Dedup O(1)"]
    Dedup --> Cache["LRU + TTL Cache (OrderedDict + monotonic)"]
    Cache -->|"Hit"| Fast["Return Immediately (Zero API / Retrieval Cost)"]
    Cache -->|"Miss"| Retrieve["Multi-Source Retrieval + Hash-Map RRF Fusion"]
    Retrieve --> TopK["Size-K Min-Heap: Streaming Top-K O(N log K)"]
    TopK --> Sched["Priority Min-Heap: Task Scheduling O(log V)"]
```

### 1. Hash Tables (`dict` / `set`): Amortized $O(1)$ and Two Hidden Hazards

Python's `dict` and `set` use compact open-addressing hash tables (preserving insertion order since Python 3.7):
- **Core agent uses**: Idempotency dedup sets like `seen_request_ids: set[str]` (see [[data-contracts-and-structures/examples/json_contracts/validate_tool_calls.py|validate_tool_calls.py]]), trusted tool policy maps (`TRUSTED_TOOL_POLICY`), and Reciprocal Rank Fusion (RRF) score accumulators keyed by `doc_id`.
- **Two pitfalls to guard against**:
  1. **Canonical, immutable keys**: Never try to hash raw mutable dicts or lists; normalize structured query keys into sorted immutable tuples or canonical JSON (`json.dumps(obj, sort_keys=True, separators=(",", ":"))`).
  2. **Tenant and ACL scoping**: In multi-tenant services, *always* include `tenant_id` (and ACL scope) inside the cache key! Omitting it causes Tenant A's private retrieved documents to be served directly to Tenant B—one of the most severe authorization breaches in production RAG.

### 2. Binary Heaps (`heapq`): Streaming Top-K and Deterministic Priority Queues

Python's `heapq` implements a **min-heap** where index `0` is always the smallest element, with $O(\log n)$ `heappush` and `heappop`:
- **Streaming Top-K highest scores in $O(K)$ memory**: Maintain a min-heap of size $K$. For each incoming `(score, doc_id)`, push while `len(heap) < K`; once full, compare against the heap top (the current weakest entry inside Top-K) and replace it in $O(\log K)$ via `heapq.heapreplace`. Across 1,000,000 candidates, memory stays pinned at $K$ items.
- **Deterministic tie-breaking**: Store tuples `(priority, task_id)` instead of `(priority, task_dict)`. First, when two tasks share the same `priority`, Python falls back to comparing the second tuple element—comparing two `dict` objects raises `TypeError: '<' not supported between instances of 'dict' and 'dict'`. Second, a unique `task_id` tie-breaker (as used in [[data-contracts-and-structures/examples/task_scheduler/task_scheduler.py|task_scheduler.py]]) guarantees identical execution order on every machine.
- **Need a max-heap?** Negate numeric scores `(-score, doc_id)` for broad compatibility across Python 3.11–3.14 (or use Python 3.14+'s `heappush_max`/`heappop_max` when pinned to 3.14+).

### 3. Bounded LRU + TTL Cache: `OrderedDict` + `time.monotonic()`

Why must cache expiration use **`time.monotonic()` instead of `time.time()`**?
`time.time()` reads wall-clock time, which can jump backward during NTP clock adjustments—turning a 60-second TTL into a multi-hour stale cache entry or spuriously expiring fresh records. `time.monotonic()` is guaranteed never to move backward.

Under the hood, Python's `collections.OrderedDict` combines a **hash table with a doubly linked list**, making both `move_to_end(key)` and `popitem(last=False)` strict $O(1)$ operations.

## Engineering Practice: Before vs. After

### Before: Unbounded Memory Leak + No Tenant Isolation + Full-Sort Top-K

```python
import time

# Before: three production hazards (unbounded dict, wall clock, no tenant scoping)
CACHE: dict[str, tuple[float, list[str]]] = {}

def get_top_k_naive(query: str, scored_docs: list[tuple[str, float]], k: int) -> list[tuple[str, float]]:
    # Hazard 1: O(N log N) full sort on every call, non-deterministic ties
    ranked = sorted(scored_docs, key=lambda x: x[1], reverse=True)[:k]
    # Hazard 2: grows forever until OOM; wall-clock time can jump backward
    CACHE[query] = (time.time() + 300, [d for d, _ in ranked])
    return ranked
```

### After: Tenant-Scoped $O(1)$ LRU-TTL Cache + $O(N \log K)$ Streaming Top-K + RRF Fusion

```python
from __future__ import annotations

import heapq
import time
from collections import OrderedDict
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Generic, TypeVar

T = TypeVar("T")


@dataclass(frozen=True)
class _CacheEntry(Generic[T]):
    value: T
    expires_at: float


class BoundedTTLCache(Generic[T]):
    """O(1) bounded LRU + monotonic TTL cache with mandatory tenant scoping."""

    def __init__(
        self,
        *,
        max_size: int = 512,
        ttl_seconds: float = 300.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if max_size < 1:
            raise ValueError("max_size must be >= 1")
        if ttl_seconds <= 0:
            raise ValueError("ttl_seconds must be > 0")
        self._max_size = max_size
        self._ttl_seconds = ttl_seconds
        self._clock = clock
        self._store: OrderedDict[tuple[str, str], _CacheEntry[T]] = OrderedDict()
        self.hits = 0
        self.misses = 0

    def get(self, tenant_id: str, key: str) -> T | None:
        composite = (tenant_id, key)
        entry = self._store.get(composite)
        if entry is None:
            self.misses += 1
            return None
        if self._clock() >= entry.expires_at:
            del self._store[composite]
            self.misses += 1
            return None
        self._store.move_to_end(composite)  # O(1) mark as most recently used
        self.hits += 1
        return entry.value

    def set(self, tenant_id: str, key: str, value: T) -> None:
        composite = (tenant_id, key)
        expires_at = self._clock() + self._ttl_seconds
        self._store[composite] = _CacheEntry(value=value, expires_at=expires_at)
        self._store.move_to_end(composite)
        while len(self._store) > self._max_size:
            self._store.popitem(last=False)  # O(1) evict least recently used


def streaming_top_k(candidates: Iterable[tuple[str, float]], k: int) -> list[tuple[str, float]]:
    """Extract Top-K in O(N log K) time and O(K) space with deterministic doc_id tie-breaking."""
    if k <= 0:
        return []

    class _HeapItem:
        __slots__ = ("score", "doc_id")

        def __init__(self, score: float, doc_id: str) -> None:
            self.score = score
            self.doc_id = doc_id

        def __lt__(self, other: _HeapItem) -> bool:
            # Min-heap root = weakest item to evict first: lower score, or larger doc_id on ties
            if self.score != other.score:
                return self.score < other.score
            return self.doc_id > other.doc_id

    heap: list[_HeapItem] = []
    for doc_id, score in candidates:
        item = _HeapItem(score, doc_id)
        if len(heap) < k:
            heapq.heappush(heap, item)
        elif heap[0] < item:
            heapq.heapreplace(heap, item)

    return [(item.doc_id, item.score) for item in sorted(heap, reverse=True)]


def rrf_fuse(rankings: list[list[str]], *, k: int = 60, top_n: int = 5) -> list[tuple[str, float]]:
    """Reciprocal Rank Fusion: O(M) hash aggregation + O(U log top_n) heap selection."""
    scores: dict[str, float] = {}
    for ranked_list in rankings:
        seen_in_source: set[str] = set()
        for rank, doc_id in enumerate(ranked_list, start=1):
            if doc_id in seen_in_source:
                continue  # Prevent one retriever from double-counting duplicates
            seen_in_source.add(doc_id)
            scores[doc_id] = scores.get(doc_id, 0.0) + 1.0 / (k + rank)
    return streaming_top_k(scores.items(), top_n)


if __name__ == "__main__":
    bm25 = ["doc-b", "doc-a", "doc-d", "doc-c"]
    dense = ["doc-a", "doc-c", "doc-e", "doc-b"]
    print("RRF Top-3:", rrf_fuse([bm25, dense], top_n=3))

    now = [100.0]
    cache: BoundedTTLCache[list[str]] = BoundedTTLCache(max_size=2, ttl_seconds=60.0, clock=lambda: now[0])
    cache.set("tenant-1", "q:refund", ["doc-a"])
    cache.set("tenant-2", "q:refund", ["doc-z"])
    print("Tenant 1 hit:", cache.get("tenant-1", "q:refund"))
    now[0] += 61.0
    print("Tenant 1 after TTL:", cache.get("tenant-1", "q:refund"))
```

Notice how injecting `clock: Callable[[], float] = time.monotonic` makes TTL expiration unit tests instantaneous and 100% deterministic—zero flaky `time.sleep()` calls.

## Engineering Tradeoffs and Common Pitfalls

| Structure | Lookup / Peek | Insert / Delete | Core Agent Use Case | Key Limitation |
| --- | --- | --- | --- | --- |
| `dict` / `set` (hash table) | Amortized $O(1)$ | Amortized $O(1)$ | Idempotency dedup, tool registries, RRF scoring | Poor range queries; OOM risk without an eviction bound |
| `heapq` (binary heap) | Min/max $O(1)$; arbitrary key $O(n)$ | $O(\log n)$ | Top-K retrieval, priority scheduling, timer queues | No $O(\log n)$ in-place priority update (use lazy deletion + version tokens instead) |
| `collections.deque(maxlen=W)` | Ends $O(1)$; middle $O(n)$ | Ends $O(1)$ | Sliding-window rate-limit timestamps, last-$W$ tool trace buffer | Slow random access; no keyed dedup |
| `OrderedDict` LRU + TTL | $O(1)$ | $O(1)$ | In-process embedding, retrieval, or read-only tool cache | Local to one process; multi-replica services need Redis or accept per-worker misses |

**Production hazard: Cache Stampede (Thundering Herd)**
When a hot cache entry expires under heavy traffic, 50 concurrent requests may all miss simultaneously and hammer your embedding API or vector store in lockstep, exhausting rate limits. In async services, coalesce in-flight lookups with **Singleflight** (tracking one active `asyncio.Future` per cache key) and add ±10% random jitter to TTLs so large batches never expire together.

## Self-Check

1. **Why does `rrf_fuse` track `seen_in_source: set[str]` per retriever? What goes wrong if you remove it?**

<details>
<summary>Show Reference Answer & Explanation</summary>

If a single retriever emits multiple chunks sharing the same `doc_id` (or contains duplicate records), omitting `seen_in_source` lets that document accumulate $1/(k+\text{rank}_1) + 1/(k+\text{rank}_2) + \dots$ within one source. That artificially inflates repetitive or verbose documents and pushes genuinely relevant unique evidence out of Top-K. Keeping only the highest rank per document within each retriever preserves RRF fairness.

</details>

2. **You need the 20 highest-scoring rows from a 1,000,000-record streaming log. Compare `sorted(data)[-20:]` against `streaming_top_k(data, 20)` in time and memory.**

<details>
<summary>Show Reference Answer & Explanation</summary>

- `sorted(data)[-20:]` materializes all 1,000,000 records into memory ($O(N)$ RAM) and performs a full $O(N \log N)$ sort (~20 million comparisons).
- `streaming_top_k(data, 20)` keeps a size-20 min-heap: memory stays fixed at $O(K) = O(20)$, most items are rejected after a single $O(1)$ comparison with `heap[0]`, and even worst-case sorted input costs only $O(N \log K)$ (~4.3 million comparisons). Inside memory-capped containers, that is the difference between smooth completion and an OOMKill.

</details>

3. **What runtime error occurs if you push `(priority, task_dict)` into `heapq`, and why does `(priority, task_id)` also improve auditability?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Python compares tuples element by element. As soon as two tasks have equal `priority`, `heapq` evaluates `task_dict < other_task_dict`, raising `TypeError: '<' not supported between instances of 'dict' and 'dict'`. Pushing `(priority, task_id)` (just like `task_scheduler.py` does) prevents comparison crashes *and* guarantees a total, deterministic tie-breaking order across runs, machines, and regression tests.

</details>

## References

- [Python `heapq` Standard Library Documentation](https://docs.python.org/3/library/heapq.html) — Binary min-heap operations and priority-queue lazy-deletion patterns.
- [Python `collections.OrderedDict` & `deque` Documentation](https://docs.python.org/3/library/collections.html) — $O(1)$ LRU operations and bounded sliding windows.
- [Python TimeComplexity Wiki](https://wiki.python.org/moin/TimeComplexity) — Asymptotic complexity reference for Python built-in containers.
- [Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods (Cormack et al., SIGIR 2009)](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf) — Original RRF paper for hybrid retrieval fusion.
