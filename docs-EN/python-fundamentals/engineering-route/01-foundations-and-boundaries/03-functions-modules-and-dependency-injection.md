---
title: "Functions, Modules, and Dependency Injection"
tags:
  - AI-Agent-Engineer
  - python
  - design
aliases:
  - Python Function Boundaries
  - Python Dependency Injection
difficulty: beginner
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/01-基础与边界/03-函数模块与依赖注入.md
translation_source_hash: e48275ccffd88f8886da95257cb64ab4a506ab78481d692663647fd7bce2d958
translation_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/03-函数模块与依赖注入
translation_default_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/03-函数模块与依赖注入
---

# Functions, Modules, and Dependency Injection

> [!abstract] Core Mental Model
> - **Functional Core, Imperative Shell**: Keep business decisions, filtering, budgeting, and validation as pure, zero-I/O functions while pushing file reads, LLM API calls, wall clocks, and logging to thin outer adapters.
> - **Python Dependency Injection needs no heavy container—plain parameters and `Protocol` suffice**: Pass clocks, sleep functions, stores, or API clients explicitly so unit tests inject lightweight fakes without brittle global monkey-patching.
> - **Zero side effects at import time**: Never read env vars, open network clients, or launch background tasks at module top level—otherwise a bare `import` breaks unit tests, linters, and tool discovery.

## Problem and Intuition: Why "One 120-Line Function Does Everything" Is Untestable

Early prototypes routinely tangle configuration, I/O, time, and business rules in one tight knot:

```python
# Anti-pattern: crashes on import without secrets, couples clock and live HTTP into logic
import os, json, time, httpx

CLIENT = httpx.Client(headers={"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"})  # Breaks import!

def process_daily_tasks():
    data = json.loads(open("tasks.json").read())
    if time.localtime().tm_hour >= 18:  # Hard-coded wall clock!
        resp = CLIENT.post("https://api.example.com/summarize", json=data)
        print(resp.text)
```

Try writing a unit test for this snippet and every door slams shut: importing the file throws `KeyError` without live keys, testing evening logic requires waiting for 6:00 PM, and every test run hits live networks and fixed local files.

The fix is simple and liberating: **separate pure computation from side effects, and pass external dependencies in as explicit parameters.**

## Architecture and Mechanism: Functional Core, Imperative Shell, and Minimal `Protocol`s

```mermaid
flowchart TB
    subgraph SHELL_IN["Imperative Shell (Input Adapters)"]
        IO1["Read files / Env vars / HTTP or CLI args / Wall clock"]
    end
    subgraph CORE["Functional Core (Pure Python: Zero network / disk / globals)"]
        P["1. Validate and build immutable models"] --> B["2. Business calculations, filtering, retry policy, decisions"]
    end
    subgraph SHELL_OUT["Imperative Shell (Output Adapters)"]
        IO2["Invoke guarded tools / Atomic writes / stdout & redacted logs"]
    end

    IO1 -->|"Raw inputs + injected dependencies"| P
    B -->|"Immutable decision or typed domain error"| IO2
```

### 1. Pure Functions and Intentional Signatures

```python
from collections.abc import Sequence

def select_unfinished_ids(
    tasks: Sequence[Task],
    *,
    max_items: int = 50,
    include_failed: bool = True,
) -> list[str]:
    """Pure function: output depends solely on inputs; trivial to test and reuse."""
    excluded = {"done"} if include_failed else {"done", "failed"}
    return [t.task_id for t in tasks if t.status not in excluded][:max_items]
```

Two high-leverage Python habits:
- **Keyword-only flags after `*`**: Forces readable calls like `select_unfinished_ids(tasks, max_items=10, include_failed=False)` instead of cryptic positional booleans (`select_unfinished_ids(tasks, 10, False)`);
- **Never use mutable defaults**: Never write `def append_log(items: list[str] = []):` (every call shares the exact same list object!). Default to `items: Sequence[str] | None = None` instead.

### 2. Zero-Framework Dependency Injection via Callables and `typing.Protocol`

In Python, Dependency Injection simply means **accepting collaborators as arguments rather than instantiating them inside business logic**:

```python
from collections.abc import Callable
from typing import Protocol


class NoteStore(Protocol):
    """Declare only the minimal capability this use case actually needs."""
    def search(self, query: str, *, limit: int) -> list[str]: ...


def build_context_snippets(
    query: str,
    *,
    store: NoteStore,
    now_iso: Callable[[], str],
    limit: int = 5,
) -> dict[str, object]:
    hits = store.search(query, limit=limit)
    return {
        "query": query,
        "generated_at": now_iso(),
        "snippets": hits,
    }
```

Look how clean both callers become:
- **Production**: pass a real Qdrant/Postgres adapter and `lambda: datetime.now(UTC).isoformat()`;
- **Unit tests**: pass a 3-line in-memory `FakeNoteStore` and `lambda: "2026-12-04T00:00:00Z"`—millisecond execution, 100% deterministic, zero live network, zero `mock.patch` fragility.

### 3. Clean Module Entry Points and Error vs. Empty Semantics

Guard every runnable script with `if __name__ == "__main__":` and return integer exit codes from `main()`:

```python
def main(argv: list[str] | None = None) -> int:
    # Load config once, wire real adapters, invoke core logic, return exit code
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
```

And **never collapse "legitimate empty result" and "dependency outage" into the same return value**:
- Search found zero matching notes → return `[]`;
- Vector store timed out or failed auth → raise a typed domain exception (e.g., `RetrievalUnavailableError`). Writing `except Exception: return []` makes a downed retrieval cluster look like "the policy doesn't exist," tricking your agent into confident hallucinations.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Real Operational Pain | Better Engineering Practice |
| --- | --- | --- |
| "Initialize a global `OpenAI()` client at module top level" | Tests fail to import without real keys; shared pools leak across tests | Construct clients in `main()` or an explicit startup factory and inject them |
| "Dump 1,500 lines into one `utils.py`" | Circular imports, hidden I/O, scary refactors | Split by change reason & side effects: `models.py`, `parsing.py`, `service.py`, `adapters.py`, `cli.py` |
| "Build 3-layer abstract factories for a single implementation" | Unnecessary indirection slows every code review | Introduce narrow `Protocol`s only at real I/O seams or genuine multi-backend boundaries |
| "Swallow all exceptions and return `None` or `[]`" | Disguises outages as empty data and buries root causes | Catch only recoverable domain errors; preserve exception chains upward |

## Practice and Self-Check

Hands-on drill: Refactor "read task JSON → validate → filter overdue unfinished tasks → write report" into 4 functions, marking pure core vs. imperative shell, and inject a `today()` clock callable so a unit test verifies overdue detection without depending on real system time.

1. Why does "Functional Core, Imperative Shell" pair so effectively with AI Agent tool and workflow engineering?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Routing logic, context-budget trimming, schema checks, and authorization guards are pure computations. Decoupling them from network, LLM, and disk I/O lets you test hundreds of edge cases in milliseconds at zero API spend;
- Keeping adapters thin also means swapping LLM providers or storage engines requires changing only the outer shell without touching core logic.
</details>

2. Why should a Python module never read environment variables, open DB connections, or send HTTP requests at module top level?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Python executes all top-level statements the moment anything runs `import my_module`.
- Import-time side effects break test discovery, CLI `--help`, linters, and static inspection whenever real credentials or networks are absent, and prevent tests from injecting isolated fakes. Defer all real wiring to an explicit entry point or factory.
</details>

3. When defining a `typing.Protocol` for an external dependency, should you mirror all 30 methods of the vendor SDK or only the 1–2 methods your function actually calls?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Declare only the **minimal capability** required (e.g., `search(query, limit)`).
- Wide protocols couple your business core tightly to a single vendor SDK and force every test fake to stub out 30 unused methods; narrow protocols accept any matching real adapter or tiny 3-line test fake effortlessly.
</details>

4. Why is `except TimeoutError: return []` a severe bug inside a search tool used by an AI Agent?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `[]` asserts positively that "the search completed and zero records exist," whereas a timeout means "the lookup failed and ground truth is unknown."
- Masquerading outages as empty results can trick an agent into approving risky actions (e.g., assuming a user has zero prior fraud flags) while hiding live infrastructure failures. Raise a typed transient error so upper layers retry or degrade safely.
</details>

## Next Steps and Related Courses

- Connect clean Python function boundaries to standardized agent tool schemas in [[tool-calling/00-index|Tool Calling and ACI Tool Design]].
- Continue to [[python-fundamentals/engineering-route/01-foundations-and-boundaries/04-files-json-and-input-validation|04 Files, JSON, and Input Validation]] to lock down file paths, UTF-8 decoding, and strict JSON allowlists.

## References

- [Python Tutorial: Defining Functions & Keyword Arguments](https://docs.python.org/3/tutorial/controlflow.html#defining-functions)
- [Python Tutorial: Modules](https://docs.python.org/3/tutorial/modules.html)
- [Python `typing.Protocol` Documentation](https://docs.python.org/3/library/typing.html#typing.Protocol)
- [Python `collections.abc` Documentation](https://docs.python.org/3/library/collections.abc.html)
