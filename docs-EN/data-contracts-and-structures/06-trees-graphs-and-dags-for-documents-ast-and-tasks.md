---
title: "Trees, Graphs, and DAGs for Documents, ASTs, and Tasks"
tags:
  - AI-Agent-Engineer
  - trees
  - graphs
  - dag
  - ast
  - topological-sort
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: 数据契约与数据结构/06-树、图与DAG-文档结构、AST与任务依赖.md
translation_source_hash: 9495deef62c17f51d27b4d54347b00fb3394b1b78ece87e7489cbef8c43c1c21
translation_route: zh-CN/数据契约与数据结构/06-树、图与DAG-文档结构、AST与任务依赖
translation_default_route: zh-CN/数据契约与数据结构/06-树、图与DAG-文档结构、AST与任务依赖
---

# Trees, Graphs, and DAGs for Documents, ASTs, and Tasks

> [!abstract] Core Mental Model
> - **Three core agent artifacts are inherently hierarchical or relational**: Documents are trees, source code is an Abstract Syntax Tree (AST), and multi-step workflows are Directed Acyclic Graphs (DAGs). Flattening them into plain strings or arrays throws away crucial context and dependency boundaries.
> - **Tree traversals decide *what to read*; DAG topological sorting decides *what runs first***: DFS extracts heading outlines and code scopes, BFS bounds exploration radius across call graphs, and Kahn's algorithm plus a min-heap schedules tasks deterministically.
> - **Cycle detection with exact diagnostics is mandatory for planning agents**: When an LLM hallucinates a circular dependency (`A -> B -> C -> A`), naive recursion crashes or hangs; Kahn's algorithm pinpoints every cycle-blocked task in $O(V + E)$ time.

## Problem & Intuition: Why Flat Slicing and Ad-Hoc Loops Fail on Complex Work

The moment an agent graduates from single-turn Q&A to navigating large repositories or executing a 12-step plan, flat lists and fixed-size text windows start breaking down:

1. **Fixed 500-character chunking over source code or technical docs**: Slicing a 120-line Python function at line 60 leaves the signature in chunk 1 and the `return` logic in chunk 2. When RAG retrieves chunk 2, the model has no idea which class or method it came from. Parsing into an **AST** (via Python `ast` or Tree-sitter) lets you split along real class/function subtrees while preserving exact qualified names.
2. **Unchecked LLM task plans**: A planning agent proposes:
   - `build_index` depends on `clean_docs`
   - `clean_docs` depends on `fetch_schema`
   - `fetch_schema` accidentally depends on `build_index` (a hallucinated cycle)
   Without formal DAG validation, a runner either deadlocks waiting for prerequisites forever or hits `RecursionError`.
3. **Missing parallel wave awareness**: Suppose both `B` and `C` depend only on `A`, and `D` depends on both `B` and `C`. A flat list runs `A -> B -> C -> D` serially, whereas a DAG reveals Wave 0 `[A]`, Wave 1 `[B, C]` (safely concurrent), and Wave 2 `[D]`, slashing end-to-end latency.

## Architecture & Mechanism: AST Trees and Kahn's DAG Scheduler

### 1. Trees: Acyclic Hierarchical Skeletons

Two trees show up everywhere in agent engineering—**document heading trees** and **source-code ASTs**:
- Every non-root node has exactly one parent, guaranteeing a unique path from root to node—your exact **breadcrumb path** for RAG citations or symbol maps (e.g., `billing/refund.py :: RefundService :: apply_credit`).
- **Depth-First Search (DFS)** preserves natural document/source order while maintaining the active ancestor stack; **Breadth-First Search (BFS)** bounds exploration depth (e.g., "inspect imports up to 2 hops away").
- **Production safeguard**: When walking untrusted JSON trees, HTML DOMs, or deep directory trees, prefer an **explicit stack/queue** with a `max_depth` cap so adversarial nesting can never blow Python's default 1,000-frame recursion limit.

### 2. Directed Acyclic Graphs (DAGs) and Kahn's Topological Sort

Once tasks can depend on **multiple predecessors** (`summarize` depends on both `search_docs` and `query_sql`), a tree generalizes into a directed graph $G = (V, E)$. A valid execution order exists if and only if the graph has no directed cycles—making it a **DAG**.

```mermaid
flowchart LR
    T1["extract (p=2, in_deg=0)"] --> T2["validate (p=1, in_deg=1)"]
    T1 --> T3["enrich (p=1, in_deg=1)"]
    T2 --> T4["summarize (p=2, in_deg=2)"]
    T3 --> T4
    T4 --> T5["review (p=3, in_deg=1)"]
```

**Kahn's Algorithm + Priority Min-Heap**—the exact engine powering [[data-contracts-and-structures/examples/task_scheduler/task_scheduler.py|task_scheduler.py]]—runs in $O((V + E) + V \log V)$ across four steps:

1. **Build adjacency lists and in-degree counts**:
   - `dependents[u]` lists every task `v` waiting on `u` (edge `u -> v`).
   - `in_degree[v]` counts how many unfinished prerequisites `v` still needs.
2. **Seed the ready heap**: Push `(priority, task_id)` for every task with `in_degree[v] == 0`.
3. **Pop and unlock**:
   - Pop the lowest `(priority, u)` from the heap and append `u` to `order`.
   - For each `v in dependents[u]`, decrement `in_degree[v]`; when it hits `0`, push `(priority[v], v)`.
4. **Exact cycle check**:
   - When the heap empties, if `len(order) == len(tasks)`, the graph is a valid DAG and `order` is deterministic!
   - If `len(order) < len(tasks)`, at least one cycle exists, and `set(all_tasks) - set(order)` is the exact set of tasks directly or transitively blocked by cycles.

## Engineering Practice: AST Symbol Indexing & Concurrent Execution Waves

### Example 1: Minimal Coding-Agent Repo Map with Python `ast`

Rather than dumping an entire 800-line file into context, coding agents (see [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]) extract a compact tree of classes, methods, and exact line ranges first—cutting token usage by up to 90%:

```python
from __future__ import annotations

import ast
from dataclasses import dataclass


@dataclass(frozen=True)
class SymbolNode:
    qualname: str
    kind: str
    start_line: int
    end_line: int


def extract_python_symbol_tree(source: str) -> list[SymbolNode]:
    """Walk a Python AST to extract class and function spans with qualified names."""
    tree = ast.parse(source)
    symbols: list[SymbolNode] = []

    def visit(node: ast.AST, scope: tuple[str, ...]) -> None:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
                next_scope = (*scope, child.name)
                kind = "class" if isinstance(child, ast.ClassDef) else "function"
                symbols.append(
                    SymbolNode(
                        qualname=".".join(next_scope),
                        kind=kind,
                        start_line=child.lineno,
                        end_line=child.end_lineno or child.lineno,
                    )
                )
                visit(child, next_scope)

    visit(tree, ())
    return symbols


if __name__ == "__main__":
    code = (
        "class Retriever:\n"
        "    def search(self, query: str) -> list[str]:\n"
        "        def normalize(text: str) -> str:\n"
        "            return text.strip().lower()\n"
        "        return [normalize(query)]\n"
    )
    for sym in extract_python_symbol_tree(code):
        print(f"{sym.kind:8s} {sym.qualname:28s} L{sym.start_line}-L{sym.end_line}")
```

### Example 2: Upgrading Topological Order to Concurrent Execution Waves

Building on the deterministic serial scheduler in [[data-contracts-and-structures/examples/task_scheduler/task_scheduler.py|task_scheduler.py]], advancing Kahn's algorithm wave by wave produces parallel batches ready for `asyncio.TaskGroup`:

```python
from __future__ import annotations

from collections.abc import Mapping, Sequence


def plan_execution_waves(
    dependencies: Mapping[str, Sequence[str]],
    priorities: Mapping[str, int],
) -> list[list[str]]:
    """Partition a DAG into parallel waves, deterministically ordered by (priority, task_id)."""
    all_ids = set(dependencies.keys())
    in_degree: dict[str, int] = {}
    dependents: dict[str, list[str]] = {tid: [] for tid in all_ids}

    for tid, preds in dependencies.items():
        unique_preds = set(preds)
        missing = unique_preds - all_ids
        if missing:
            raise ValueError(f"task {tid!r} references missing predecessors: {sorted(missing)}")
        if tid in unique_preds:
            raise ValueError(f"task {tid!r} cannot depend on itself")
        in_degree[tid] = len(unique_preds)
        for pred in unique_preds:
            dependents[pred].append(tid)

    ready = sorted(
        (tid for tid, deg in in_degree.items() if deg == 0),
        key=lambda tid: (priorities.get(tid, 0), tid),
    )
    waves: list[list[str]] = []
    scheduled = 0

    while ready:
        waves.append(ready)
        scheduled += len(ready)
        next_ready: list[str] = []
        for tid in ready:
            for child in dependents[tid]:
                in_degree[child] -= 1
                if in_degree[child] == 0:
                    next_ready.append(child)
        ready = sorted(next_ready, key=lambda tid: (priorities.get(tid, 0), tid))

    if scheduled != len(all_ids):
        blocked = sorted(all_ids - {tid for wave in waves for tid in wave})
        raise ValueError(f"dependency cycle blocks tasks: {blocked}")

    return waves


if __name__ == "__main__":
    deps = {
        "fetch_ticket": [],
        "lookup_user": ["fetch_ticket"],
        "search_kb": ["fetch_ticket"],
        "draft_reply": ["lookup_user", "search_kb"],
    }
    prio = {"fetch_ticket": 1, "lookup_user": 2, "search_kb": 1, "draft_reply": 3}
    for idx, wave in enumerate(plan_execution_waves(deps, prio)):
        print(f"Wave {idx}: {wave}")
```

Output:
- `Wave 0: ['fetch_ticket']`
- `Wave 1: ['search_kb', 'lookup_user']` (safely concurrent and deterministically sorted)
- `Wave 2: ['draft_reply']`

**Run the course's offline `task_scheduler.py` test suite locally:**

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/en/data-contracts-and-structures/examples/task_scheduler"
python3 task_scheduler.py
python3 -m unittest test_task_scheduler.py -v
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\en\data-contracts-and-structures\examples\task_scheduler"
python task_scheduler.py
python -m unittest test_task_scheduler.py -v
```

## Engineering Tradeoffs and Common Pitfalls

| Algorithm / Representation | Time Complexity | Space Complexity | Best Fit | Common Pitfall |
| --- | --- | --- | --- | --- |
| Kahn's algorithm + min-heap | $O(V \log V + E)$ | $O(V + E)$ | Priority-aware scheduling and reporting every cycle-blocked task | Forgetting to validate self-edges, duplicate dependencies, or dangling predecessor IDs |
| 3-color DFS cycle check (white/gray/black) | $O(V + E)$ | $O(V + E)$ | Extracting one exact witness cycle (`A -> B -> C -> A`) for debugging UI | Recursive Python DFS hits `RecursionError` on deep chains; use an explicit stack |
| Wave-level BFS topological sort | $O(V \log V + E)$ | $O(V + E)$ | Simple parallel batching with `asyncio.TaskGroup` | One slow straggler inside a wave stalls the entire next wave; event-driven dispatch reduces tail latency |
| General cyclic graphs (Knowledge / Import Graphs) | $O(V + E)$ bounded | $O(V + E)$ | GraphRAG neighbor expansion, cross-file code references | Never assume acyclicity! Always enforce `visited`, `max_hops`, and `max_nodes` budgets |

**Production debugging lesson: Do not conflate static DAGs with bounded retry/reflection loops!**
A coding agent's "run tests → fail → patch code → rerun tests" cycle is intentionally cyclic—it belongs in a **bounded state machine** with an explicit `max_iterations` budget, not a strict DAG. In [[agentic-patterns-and-workflows/00-index|Agentic Design Patterns and Durable Workflows]], you model deterministic fan-out/fan-in orchestration as a DAG while encapsulating bounded iterative refinement inside individual nodes.

## Self-Check

1. **In Kahn's topological sort, given graph `A -> B -> C -> B` (`A` points into cycle `B <-> C`) plus isolated node `D`, what is `len(order)` when the algorithm halts, and which nodes are reported as `blocked`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Initial in-degrees: `A: 0`, `D: 0`, `B: 2` (from `A` and `C`), `C: 1` (from `B`).
`A` and `D` pop cleanly; `A` decrements `B`'s in-degree from `2` to `1`. Both `B` and `C` remain at in-degree `1`, so the heap empties with `len(order) == 2` (`A`, `D`) and `blocked == ['B', 'C']`. Any downstream node `E` depending on `C` would also appear in `blocked`.

</details>

2. **Why can wave-based barrier execution (`plan_execution_waves`) have worse tail latency than an event-driven Kahn scheduler when a wave mixes one 10-second task and one 0.2-second task?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Wave execution waits for *every* task in the current wave before starting any task in the next wave. If a successor depends solely on the 0.2-second task, it idles for 9.8 seconds unnecessarily. An event-driven async scheduler (tracking live in-degrees, a ready priority queue, `asyncio.wait(..., FIRST_COMPLETED)`, and a concurrency `asyncio.Semaphore`) dispatches newly unblocked tasks the instant their own prerequisites finish.

</details>

3. **When a coding agent traverses a repository's import or call graph, why must it enforce all three caps—`visited`, `max_hops`, and `max_nodes`—simultaneously?**

<details>
<summary>Show Reference Answer & Explanation</summary>

First, real codebases contain circular imports and mutually recursive functions, so omitting `visited` causes infinite loops. Second, even in acyclic subgraphs, high-fan-in hub modules like `utils.py` or `logging.py` can pull 80% of the repository within 2 hops—without both `max_hops` (e.g., 2) and `max_nodes` (e.g., 30 files), traversal explodes the LLM context window.

</details>

## References

- [Python `ast` Standard Library Documentation](https://docs.python.org/3/library/ast.html) — Official Python AST node classes and traversal APIs.
- [Topological Sorting of Large Networks (A. B. Kahn, CACM 1962)](https://dl.acm.org/doi/10.1145/368996.369025) — The original Kahn topological sorting paper.
- [Introduction to Algorithms (CLRS), Chapters 20–22](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Formal analysis of BFS, DFS, topological sort, and cycle detection.
- [Tree-sitter Documentation](https://tree-sitter.github.io/tree-sitter/) — Industry-standard incremental multi-language AST parser used by modern coding agents.
