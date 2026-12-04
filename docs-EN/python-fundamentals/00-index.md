---
title: "Python Foundations for Agent Engineering"
tags:
  - AI-Agent-Engineer
  - python
  - learning-path
aliases:
  - Python Foundations Index
  - Python Agent Engineering Route
difficulty: beginner
estimated_hours: "10-14"
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
ai_learning_schema: 2
ai_learning_id: python-foundations
ai_learning_domain: foundations
ai_learning_catalog_order: 200
ai_learning_hard_prerequisites: []
ai_learning_track_agent_app_order: 120
ai_learning_track_agent_app_kind: recommended
ai_learning_track_rag_order: 120
ai_learning_track_rag_kind: recommended
ai_learning_track_agent_platform_order: 120
ai_learning_track_agent_platform_kind: recommended
ai_learning_track_multimodal_realtime_order: 120
ai_learning_track_multimodal_realtime_kind: recommended
lang: en
translation_key: Python基础/00-目录.md
translation_source_hash: b0e5ab1973ccb39949fd6f7b1ba7a408e902a9c65238fae22f91c53238d2d75f
translation_route: zh-CN/Python基础/00-目录
translation_default_route: zh-CN/Python基础/00-目录
---

# Python Foundations for Agent Engineering

> [!abstract] Core Mental Model
> - **Production Python for Agents is about owning boundaries, not memorizing trivia**: Turn untrusted JSON and user inputs into strongly typed immutable domain objects, separate pure business logic from I/O, and build timeouts, cancellation, retries, and secret hygiene into your core skeleton.
> - **Modern baseline = Python 3.12+ (compatible with 3.13 / 3.14) + `venv` fundamentals + fast `uv` workflows**: Understand interpreters, virtual environments, and lockfiles first, then leverage `uv` for lightning-fast reproducible dependency management.
> - **Async concurrency is the lifeblood of I/O-heavy agent runtimes**: Mastering coroutine objects vs. `Task`s, `create_task` vs. `gather`/`TaskGroup`, cooperative scheduling, and `asyncio.Event` keeps concurrent tool calls snappy instead of freezing the entire event loop.

## Course Positioning and Value

Engineers who already write scripts routinely hit painful snags when shipping production AI agents or RAG backends: API keys leak into structured logs; naive retries on timeouts triple-charge a billing endpoint; a stray blocking call inside `async def` freezes streaming responses for 50 concurrent users; or raw unvalidated LLM dictionaries travel across ten functions before exploding with a `KeyError` deep inside business logic.

This course is a **standalone, modern Python engineering curriculum built specifically for AI Agent systems**. Across 12 focused lessons, you progress from **environment isolation → data contracts → reliability and testing → async concurrency → CLI packaging and guarded agent tool boundaries**.

## Position in the Curriculum

Python is the primary programming foundation of the [[all-of-ai|AI Agent Engineer Main Roadmap]], recommended across all four engineering tracks. Completing these 12 lessons prepares you directly for [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]], [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]], [[llm-api-integration/00-index|LLM API Integration]], [[tool-calling/00-index|Tool Calling and ACI Tool Design]], and [[agent-core/00-index|Agent Core Runtime]].

```mermaid
flowchart LR
    S1["Stage 1: Foundations & Boundaries (01–04: Env / Typing / DI / JSON Validation)"] --> S2["Stage 2: Reliability & Testing (05–07: Retries / Redacted Logs / Unit Tests)"]
    S2 --> S3["Stage 3: Concurrency & Delivery (08–10: asyncio / CLI Packaging / Agent Tools)"]
    S3 --> S4["Stage 4: Offline Capstone (11–12: Reliable Task Queue + Course Self-Check)"]
    S4 --> NEXT["Downstream Track: LLM APIs / Tool Calling / MCP / Agent Runtime"]
```

## Runtime Baseline and Quick Start (`uv` and Standard `venv`)

- **Version baseline (checked 2026-12-04)**: Examples target **Python 3.12+** as the modern engineering baseline and stay compatible with stable **Python 3.13 / 3.14** releases (the standard-library offline capstone also runs on 3.11+). Always pin `requires-python` in `pyproject.toml` and verify in CI.
- **Zero-friction offline labs**: All 23 unit tests in the companion project use only the Python standard library—no internet access or API keys required.

Initialize an isolated lab directory outside the repository (learn standard `venv` fundamentals, then adopt `uv` for daily velocity):

```bash
# macOS / Linux (Bash) — Option A: Standard library venv
mkdir -p ~/python-agent-lab && cd ~/python-agent-lab
python3 --version
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip

# Option B: Modern fast workflow with uv (https://docs.astral.sh/uv/)
uv init python-agent-lab && cd python-agent-lab
uv python pin 3.12
uv run python --version
```

```powershell
# Windows (PowerShell 7) — Option A: Standard library venv
New-Item -ItemType Directory -Path "$HOME\python-agent-lab" -Force | Out-Null
Set-Location "$HOME\python-agent-lab"
python --version
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip

# Option B: Modern fast workflow with uv
uv init python-agent-lab
Set-Location .\python-agent-lab
uv python pin 3.12
uv run python --version
```

> [!tip] Quick Prerequisite Check
> Before Lesson 1, confirm you are comfortable reading variables, `if/for`, `list`/`dict`/`set`, and `def` functions: write a quick pure function that takes a list of strings, strips blanks, and counts occurrences. If that feels effortless, dive straight into Lesson 1 below.

## Course Structure and Recommended Sequence

Work through all four stages in order—roughly **10–14 hours** total:

| Stage | Lesson | Core Engineering Skill | Est. Time |
| --- | --- | --- | --- |
| 01 Foundations & Boundaries | [[python-fundamentals/engineering-route/01-foundations-and-boundaries/01-interpreter-virtual-environments-and-dependencies\|01 Interpreters, Virtual Environments, and Dependencies]] | Separate interpreter, `venv`, `pip`, `pyproject.toml`, lockfiles, and `uv` | 40 min |
| 01 Foundations & Boundaries | [[python-fundamentals/engineering-route/01-foundations-and-boundaries/02-type-hints-and-data-models\|02 Type Hints and Data Models]] | Distinguish static annotations from runtime checks; model immutable `dataclass`es | 45 min |
| 01 Foundations & Boundaries | [[python-fundamentals/engineering-route/01-foundations-and-boundaries/03-functions-modules-and-dependency-injection\|03 Functions, Modules, and Dependency Injection]] | Apply Functional Core / Imperative Shell and zero-framework DI with `Protocol` | 45 min |
| 01 Foundations & Boundaries | [[python-fundamentals/engineering-route/01-foundations-and-boundaries/04-files-json-and-input-validation\|04 Files, JSON, and Input Validation]] | Enforce safe `pathlib` bounds, explicit UTF-8, three-layer errors, and allowlists | 50 min |
| 02 Reliability & Testing | [[python-fundamentals/engineering-route/02-reliability-and-testing/05-exceptions-timeouts-retries-and-resource-management\|05 Exceptions, Timeouts, Retries, and Resource Management]] | Classify transient vs. permanent errors, total deadlines, idempotent backoff, and cleanup | 55 min |
| 02 Reliability & Testing | [[python-fundamentals/engineering-route/02-reliability-and-testing/06-configuration-logging-and-sensitive-information\|06 Configuration, Logging, and Sensitive Information]] | Fail-fast config loading, secret hygiene, stdout/stderr separation, allowlist logs | 50 min |
| 02 Reliability & Testing | [[python-fundamentals/engineering-route/02-reliability-and-testing/07-unit-testing-mocks-and-regression\|07 Unit Testing, Mocks, and Regression]] | AAA pattern, boundary matrices, `subTest`, where-to-patch rules, and regression suites | 50 min |
| 03 Concurrency & Delivery | [[python-fundamentals/engineering-route/03-concurrency-and-delivery/08-async-concurrency-cancellation-and-rate-limits\|08 Async Concurrency, Cancellation, and Rate Limits]] | Master coroutines vs. `Task`, `create_task` vs. `gather`/`TaskGroup`, cooperative scheduling, `asyncio.Event`, semaphores, and cancellation | 65 min |
| 03 Concurrency & Delivery | [[python-fundamentals/engineering-route/03-concurrency-and-delivery/09-project-layout-cli-and-reproducible-runs\|09 Project Layout, CLI, and Reproducible Runs]] | Grow from single script to `src/` package, `argparse` exit codes, and `pyproject.toml` | 50 min |
| 03 Concurrency & Delivery | [[python-fundamentals/engineering-route/03-concurrency-and-delivery/10-agent-tool-function-design\|10 Agent Tool Function Design]] | Turn plain Python functions into narrow, authorized, testable agent tool boundaries | 55 min |
| 04 Project & Self-Check | [[python-fundamentals/engineering-route/04-project-and-self-assessment/11-project-reliable-task-queue\|11 Project: Reliable Task Queue]] | Build an offline JSON validator/reporter CLI and pass all 23 unit tests | 90 min |
| 04 Project & Self-Check | [[python-fundamentals/engineering-route/04-project-and-self-assessment/12-course-wide-self-check-and-mastery\|12 Course-Wide Self-Check and Mastery]] | Closed-book questions, two timed hands-on drills, and production debugging triage | 60 min |

## Companion Offline Project and One-Command Test Suite

The runnable offline capstone lives in `content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples/`:
- Implementation: [[python-fundamentals/engineering-route/04-project-and-self-assessment/examples/task_queue.py|task_queue.py]]
- Sample payload: [[python-fundamentals/engineering-route/04-project-and-self-assessment/examples/tasks.json|tasks.json]]
- 23 unit tests: [[python-fundamentals/engineering-route/04-project-and-self-assessment/examples/test_task_queue.py|test_task_queue.py]]

Run all 23 offline tests from the repository root (zero third-party deps, `-B` prevents `.pyc` clutter):

```bash
# macOS / Linux (Bash)
python3 -B -m unittest discover \
  -s "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples" \
  -p "test_*.py" -v
```

```powershell
# Windows (PowerShell 7)
python -B -m unittest discover `
  -s "content/example-resources/en/python-fundamentals/engineering-route/04-project-and-self-assessment/examples" `
  -p "test_*.py" -v
```

## Mastery Criteria

- [ ] Diagnose active Python interpreters and rebuild clean `venv` or `uv` environments on macOS/Linux and Windows, separating declarations from lockfiles.
- [ ] Model internal state with type hints and immutable `dataclass`es while validating every untrusted input at runtime.
- [ ] Read and write files safely via `pathlib`, explicit UTF-8, size bounds, path-traversal checks, and strict JSON allowlists.
- [ ] Decouple pure core logic from I/O adapters to write fast, deterministic, zero-sleep unit and regression tests.
- [ ] Implement total-deadline budgets, idempotent backoff retries, allowlist-redacted logs, and clean CLI exit codes.
- [ ] Explain coroutines vs. `Task`, `create_task` vs. `gather`/`TaskGroup`, `time.sleep` vs. `asyncio.sleep`, and write cancellation-safe async code using `Semaphore`, `asyncio.Event`, and `asyncio.timeout`.
- [ ] Re-implement [[python-fundamentals/engineering-route/04-project-and-self-assessment/11-project-reliable-task-queue|Reliable Task Queue]] from scratch and pass all 23 boundary unit tests.

## Bridges to Downstream Courses

| Follow-Up Course | Capabilities Directly Supported |
| --- | --- |
| [[data-contracts-and-structures/00-index\|Data Contracts and Data Structures]] | Extend local JSON validation to cross-service JSON Schema, Pydantic v2, and algorithmic complexity. |
| [[api-and-systems-engineering/00-index\|API and Systems Engineering Foundations]] | Extend local retries, timeouts, and CLIs to HTTP/REST, SSE streaming, rate limiting, Git, and containers. |
| [[llm-api-integration/00-index\|LLM API Integration]] | Apply async concurrency, streaming cancellation, deadline budgets, secret hygiene, and structured logging directly. |
| [[tool-calling/00-index\|Tool Calling and ACI Tool Design]], [[mcp/00-index\|Model Context Protocol (MCP 2026)]] | Connect Lesson 10's Python tool boundaries to standardized tool calling and MCP servers. |
| [[agent-core/00-index\|Agent Core Runtime]], [[evaluation-framework/00-index\|Agent Evaluation Framework and Regression Loops]] | Separate deterministic unit tests from probabilistic agent evals inside resilient harnesses. |

## Primary References

- [Official Python Documentation (3.12 / 3.13 / 3.14)](https://docs.python.org/3/)
- [Python Packaging User Guide: `pyproject.toml` and Virtual Environments](https://packaging.python.org/en/latest/guides/writing-pyproject-toml/)
- [Astral `uv` Official Documentation](https://docs.astral.sh/uv/)
- [Python `asyncio` Standard Library Documentation](https://docs.python.org/3/library/asyncio.html)
- [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
