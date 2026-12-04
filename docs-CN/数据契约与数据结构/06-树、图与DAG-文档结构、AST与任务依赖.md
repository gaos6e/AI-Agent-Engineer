---
title: "树、图与 DAG：文档结构、AST 与任务依赖"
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
lang: zh-CN
translation_key: 数据契约与数据结构/06-树、图与DAG-文档结构、AST与任务依赖.md
translation_route: en/data-contracts-and-structures/06-trees-graphs-and-dags-for-documents-ast-and-tasks
translation_default_route: zh-CN/数据契约与数据结构/06-树、图与DAG-文档结构、AST与任务依赖
---

# 树、图与 DAG：文档结构、AST 与任务依赖

> [!abstract] 核心心智模型
> - **Agent 工程里有三大“天生结构化”的对象：文档是树，代码是 AST（抽象语法树），多步工作流是 DAG（有向无环图）**：把它们粗暴压扁成纯文本或线性列表，等于主动扔掉最宝贵的上下文边界与依赖信息。
> - **树遍历决定“看什么”，DAG 拓扑排序决定“先做什么”**：深度优先（DFS）用来提取文档大纲与代码符号作用域，广度优先（BFS）用来按层级展开调用图，Kahn 拓扑排序 + 最小堆用来在满足所有前置依赖的前提下确定性地调度任务。
> - **环检测与精确报错是工作流引擎的生命线**：如果 LLM 动态生成的执行计划里藏着 `A -> B -> C -> A` 循环依赖，朴素递归会栈溢出或无限空转；Kahn 算法天然在 $O(V + E)$ 内定位全部被环阻塞的节点集合。

## 问题与直觉：为什么“线性切片”和“手工循环”总在复杂任务上失灵

当一个 Agent 从“单轮问答”升级到“阅读大型代码库 + 拆解 12 步交付计划”时，扁平数组和纯文本思路立刻捉襟见肘：

1. **按固定 500 字切技术文档或代码文件**：把一个 120 行的 Python 函数从第 60 行劈开，前半截只有签名，后半截只有 `return` 语句。RAG 召回后半截时，模型完全不知道它属于哪个类、接收什么参数！如果先用 Python `ast` 或 Tree-sitter 解析出**抽象语法树（AST）**，按类/函数子树切分，并附带父级路径，语义完整性立刻脱胎换骨。
2. **让 LLM 规划多步子任务却不校验依赖图**：规划型 Agent 产出如下任务列表：
   - `build_index` 依赖 `clean_docs`
   - `clean_docs` 依赖 `fetch_schema`
   - `fetch_schema` 意外又写了依赖 `build_index`（模型幻觉出环）
   如果没有形式化的 DAG 校验器，执行引擎要么死等“前置完成”直到超时，要么在递归求解依赖时直接触发 `RecursionError`。
3. **无并发分层观念**：假设任务 B 和任务 C 都只依赖任务 A，D 同时依赖 B 和 C。线性列表只能串行跑 `A -> B -> C -> D`；而一旦表示为 DAG，运行时一眼就能看出第 0 层 `[A]`、第 1 层 `[B, C]`（可安全并发）、第 2 层 `[D]`，端到端延迟直接砍半！

## 架构与机制：AST 树与 DAG 调度核心算法

### 1. 树（Tree）：无环连通的层级骨架

在 Agent 工程中，最常见的两类树是**文档标题树（Document Outline Tree）**和**代码抽象语法树（AST）**：
- **每个非根节点恰有一个父节点**，因此不存在环，从根到任意节点的路径唯一——这条路径就是 RAG 里的 **Breadcrumb（上下文面包屑）**，例如 `billing/refund.py :: RefundService :: apply_credit`。
- **深度优先遍历（DFS）**天然适合“保持原文阅读顺序的同时维护祖先栈”；**广度优先遍历（BFS）**适合“限制探索半径（例如只看距离当前模块 2 跳以内的引用文件）”。
- **工程防坑**：生产中遍历未知深度的 JSON 树、HTML DOM 或深层目录时，尽量使用**显式栈/队列迭代遍历**并设置 `max_depth` 上限，避免被畸形输入打爆 Python 默认 1,000 层的递归调用栈。

### 2. 有向无环图（DAG）与 Kahn 拓扑排序

当一个节点可以有**多个前置依赖**（例如 `summarize` 同时依赖 `search_docs` 和 `query_sql`）时，树就升级成了**有向图 $G = (V, E)$**。只有当图中不存在有向环（Directed Cycle）时，才存在合法的执行顺序——这种图称为 **DAG（Directed Acyclic Graph）**。

```mermaid
flowchart LR
    T1["extract (p=2, in_deg=0)"] --> T2["validate (p=1, in_deg=1)"]
    T1 --> T3["enrich (p=1, in_deg=1)"]
    T2 --> T4["summarize (p=2, in_deg=2)"]
    T3 --> T4
    T4 --> T5["review (p=3, in_deg=1)"]
```

**Kahn 算法 + 优先级最小堆**（正是本课配套 [[数据契约与数据结构/examples/task_scheduler/task_scheduler.py|task_scheduler.py]] 的核心引擎）只需四步，总复杂度 $O((V + E) + V \log V)$：

1. **构建邻接表与入度表**：
   - `dependents[u]` 保存所有依赖 `u` 的后继任务列表（即边 `u -> v`）。
   - `in_degree[v]` 保存任务 `v` 当前尚未完成的前置依赖数。
2. **初始化就绪堆**：把所有 `in_degree[v] == 0` 的任务以 `(priority, task_id)` 压入最小堆 `ready`。
3. **循环弹出与解锁**：
   - 弹出堆顶最小元素 `(priority, u)`，加入输出序列 `order`。
   - 遍历 `u` 的每个后继 `v in dependents[u]`，令 `in_degree[v] -= 1`；一旦归零，立刻把 `(priority[v], v)` 压入 `ready`。
4. **O(1) 判环与精确阻塞报告**：
   - 堆清空后，若 `len(order) == len(tasks)`，图必为 DAG 且 `order` 是合法且确定性的执行序！
   - 若 `len(order) < len(tasks)`，说明存在至少一个环，且集合 `set(all_tasks) - set(order)` 恰好是**所有被环直接或间接阻塞的任务**！

## 工程实践：AST 代码骨架提取 + 分层并行 DAG 调度

### 示例 1：用 Python 标准库 `ast` 构建 Coding Agent 符号索引（Repo Map 雏形）

相比把整个 800 行源码塞进上下文，Coding Agent（参见 [[Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]]）常先用 AST 提取精确的“类 → 方法 → 行号区间”树状索引，省下 90% Token：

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
    """迭代式 DFS 遍历 Python AST，只提取类与函数边界及完整限定名。"""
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

### 示例 2：从单线程拓扑序升级到“并发执行波次（Execution Waves）”

在 [[数据契约与数据结构/examples/task_scheduler/task_scheduler.py|task_scheduler.py]] 实现了确定性串行调度之后，只需稍微调整 Kahn 算法的外层循环（按“当前全部入度为 0 的节点”成批推进），就能得到可直接交给 `asyncio.TaskGroup` 并发执行的波次计划：

```python
from __future__ import annotations

from collections.abc import Mapping, Sequence


def plan_execution_waves(
    dependencies: Mapping[str, Sequence[str]],
    priorities: Mapping[str, int],
) -> list[list[str]]:
    """将 DAG 划分为可安全并行的波次；每波内部按 (priority, task_id) 确定性排序。"""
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

运行输出：
- `Wave 0: ['fetch_ticket']`
- `Wave 1: ['search_kb', 'lookup_user']`（可安全并发，且确定性有序！）
- `Wave 2: ['draft_reply']`

**在命令行直接运行本课配套的 `task_scheduler.py` 单元测试：**

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/zh-CN/数据契约与数据结构/examples/task_scheduler"
python3 task_scheduler.py
python3 -m unittest test_task_scheduler.py -v
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\zh-CN\数据契约与数据结构\examples\task_scheduler"
python task_scheduler.py
python -m unittest test_task_scheduler.py -v
```

## 工程权衡与常见陷阱

| 算法 / 结构选择 | 时间复杂度 | 空间复杂度 | 适用场景 | 典型陷阱 |
| --- | --- | --- | --- | --- |
| Kahn 算法 + 最小堆 | $O(V \log V + E)$ | $O(V + E)$ | 优先级感知的任务调度、明确找出所有被环阻塞的节点 | 忘记校验自依赖、重复依赖或悬空依赖（指向不存在的任务 ID） |
| 三色 DFS 判环（白/灰/黑） | $O(V + E)$ | $O(V + E)$ | 需要精确输出一条具体环路径（`A -> B -> C -> A`）供调试展示 | Python 递归版本在深链图上可能 `RecursionError`，生产需显式栈 |
| 波次分层（BFS 级拓扑） | $O(V \log V + E)$ | $O(V + E)$ | 最大化并发度（配合 `asyncio.TaskGroup`） | 若同波内有一个极慢任务，简单按波同步会拖慢下一波；动态事件驱动调度器可进一步压低尾延迟 |
| 知识图谱 / 引用图（有环一般图） | 遍历需 $O(V + E)$ | $O(V + E)$ | GraphRAG 实体邻居扩展、代码跨文件双向引用 | 绝不能假设无环！遍历必须维护 `visited` 集合、最大跳数 `max_hops` 和最大节点预算 `max_nodes` |

**真实排障教训：别把“静态 DAG”和“带反思循环的 Agent Loop”混为一谈！**
一个代码修复 Agent 经常会出现“运行测试 → 失败 → 修改代码 → 再运行测试”的闭环。这在逻辑上是**有界状态机（带 `max_iterations` 计数器的有环图）**，而不是无环 DAG！在 [[Agent设计模式与工作流/00-目录|Agent 设计模式与工作流编排]] 中，我们把确定性的多步扇出/扇入建为 DAG，把带试错重来的单节点内部循环交给显式步数预算控制——两者各归其位，系统才既灵活又不失控。

## 自测题

1. **在 Kahn 拓扑排序中，如果输入图是 `A -> B -> C -> B`（`A` 指向环 `B <-> C`）以及独立节点 `D`，算法结束后 `len(order)` 等于多少？被报告为 `blocked` 的节点有哪些？**

<details>
<summary>查看参考答案与解析</summary>

初始入度：`in_degree[A] = 0`，`in_degree[D] = 0`，`in_degree[B] = 2`（来自 `A` 和 `C`），`in_degree[C] = 1`（来自 `B`）。
`A` 和 `D` 先后出堆，`A` 出堆后把 `in_degree[B]` 减为 `1`。此时 `B` 和 `C` 的入度均为 `1`，没有任何新节点入度归零，堆为空循环结束。
因此 `len(order) = 2`（包含 `A` 和 `D`），而被报告阻塞的节点是 `['B', 'C']`（如果环后面还挂着节点 `E` 依赖 `C`，`E` 也会一起出现在被阻塞集合中）。

</details>

2. **为什么波次调度器（`plan_execution_waves`）在某波包含 1 个耗时 10 秒的任务和 1 个耗时 0.2 秒的任务时，可能不如事件驱动的 Kahn 堆调度器快？**

<details>
<summary>查看参考答案与解析</summary>

波次同步（Barrier Synchronization）要求整波全部完成才启动下一波。如果 0.2 秒任务的后继只依赖它自己而不依赖那个 10 秒慢任务，波次调度会白白空等 9.8 秒。事件驱动的并发调度器（维护入度表 + 就绪堆 + `asyncio.wait(..., FIRST_COMPLETED)`）在任意前置完成瞬间就减后继入度并立刻派发新就绪任务，同时通过信号量 `asyncio.Semaphore(max_concurrency)` 控制并发上限，尾延迟明显更低。

</details>

3. **为什么 Coding Agent 做跨文件调用链追踪（Call Graph / Import Graph）时，必须同时设置 `visited`、`max_hops` 和 `max_nodes` 三个约束？**

<details>
<summary>查看参考答案与解析</summary>

第一，真实代码仓库存在循环导入或相互递归调用（`a.py <-> b.py`），没有 `visited` 集合会立刻死循环；第二，即便无环，像 `utils.py` 或 `logger.py` 这类高扇出/高扇入的枢纽模块在 2 跳之内就会把整个代码库 80% 的文件全拉进来，没有 `max_hops`（如 2 跳）和 `max_nodes`（如最多 30 个文件）预算，瞬间就会把 LLM 上下文窗口撑爆。

</details>

## 参考资料

- [Python `ast` Standard Library Documentation](https://docs.python.org/3/library/ast.html) — Python 抽象语法树节点定义与遍历 API。
- [Topological Sorting of Large Networks (A. B. Kahn, CACM 1962)](https://dl.acm.org/doi/10.1145/368996.369025) — Kahn 拓扑排序原始论文。
- [Introduction to Algorithms (CLRS), Chapters 20–22](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — BFS、DFS、拓扑排序与有向图环检测的经典算法分析。
- [Tree-sitter Documentation](https://tree-sitter.github.io/tree-sitter/) — 现代 Coding Agent 用于多语言增量 AST 解析的工业标准引擎。
