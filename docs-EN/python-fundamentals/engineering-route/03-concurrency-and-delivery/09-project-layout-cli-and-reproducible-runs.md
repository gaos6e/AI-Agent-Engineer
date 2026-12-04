---
title: "Project Layout, CLI, and Reproducible Runs"
tags:
  - AI-Agent-Engineer
  - python
  - cli
  - packaging
aliases:
  - Python Project Layout
  - Python CLI
difficulty: beginner
estimated_minutes: 50
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/03-并发与交付/09-项目结构CLI与可复现运行.md
translation_source_hash: 7f5d63319ee964761dfc9f1d22d45cfbc4cae01acac59a4cd353903d673b5ad6
translation_route: zh-CN/Python基础/Agent工程路线/03-并发与交付/09-项目结构CLI与可复现运行
translation_default_route: zh-CN/Python基础/Agent工程路线/03-并发与交付/09-项目结构CLI与可复现运行
---

# Project Layout, CLI, and Reproducible Runs

> [!abstract] Core Mental Model
> - **Structure follows real boundaries, not directory vanity**: Start small offline utilities as a single clean file; adopt a `src/` package layout once modules multiply, installable CLIs are needed, or you want tests forced against the installed package.
> - **A CLI is a formal machine contract**: Accept injectable `argv`, return explicit integer exit codes (`0` OK, `2` input contract error, `1` execution error), keep `stdout` pure JSON, and send diagnostics to `stderr`.
> - **Reproducibility = pinned code + Python range + lockfile + exact rebuild steps**: Building, installing, and executing are three separate steps—never mistake "runs on my laptop" for cross-machine reproducibility.

## Problem and Intuition: Why "Works on My Laptop" Scripts Fail Immediately in CI

Growing personal scripts into team tools almost always exposes three painful gaps:
1. Putting `agent.py` and `tests/test_agent.py` flat in the repo root lets local runs import the current directory by accident, hiding missing package metadata until a clean Docker build throws `ModuleNotFoundError`;
2. Calling `sys.exit(1)` and printing errors to `stdout` deep inside helper code breaks shell JSON pipelines (`tool in.json | jq`) and kills test runners mid-suite;
3. Missing `pyproject.toml` and lockfiles leave teammates guessing library versions from outdated README notes.

## Architecture and Mechanism: Growing from One Script to a `src/` Package

Small offline tools (like Lesson 11's `task_queue.py`) stay crystal clear in a single file. Once responsibilities multiply or you want a clean CLI entry point, move to the standard **`src/` layout**:

```text
task-reporter/
├── pyproject.toml          # Build backend, metadata, requires-python, CLI entry points
├── uv.lock                 # Cross-platform resolved dependency tree & hashes (commit to Git)
├── README.md               # Supported Python versions, install, run, exit codes, cleanup
├── .gitignore              # Exclude .venv/, __pycache__/, .env, dist/
├── src/
│   └── task_reporter/
│       ├── __init__.py
│       ├── models.py       # Immutable domain models & validation errors
│       ├── core.py         # Pure business logic (zero CLI or file I/O)
│       ├── adapters.py     # Thin file / HTTP / external tool boundaries
│       └── cli.py          # argparse parsing, stderr errors, integer exit codes
└── tests/
    ├── test_core.py
    └── test_cli.py
```

**Why does modern Python prefer `src/` layout?** Because the repo root contains no importable package folder, tests cannot accidentally import uninstalled local files—forcing verification against the real installed package layout and catching missing data files or bad entry points early.

## Engineering Practice: Testable `argparse` CLI and Standard `pyproject.toml`

### 1. In-Process Testable CLI Entry Point

```python
from __future__ import annotations
import argparse
import json
import sys
from pathlib import Path


class TaskInputError(ValueError):
    """Raised when input files or schemas violate the contract."""


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="task-reporter",
        description="Validate JSON task lists and emit deterministic summaries",
    )
    parser.add_argument("input", type=Path, help="UTF-8 JSON input file path")
    parser.add_argument("--output", type=Path, default=None, help="Optional JSON output file path")
    return parser


def main(argv: list[str] | None = None) -> int:
    """
    Key engineering conventions:
    1. Accept optional argv so unit tests call main(["bad.json"]) directly in-process;
    2. Return integer exit codes; raise SystemExit only under if __name__ == '__main__';
    3. Emit pure JSON on stdout and human-readable errors on stderr.
    """
    args = build_parser().parse_args(argv)
    try:
        report = {"source": args.input.name, "status": "ok"}
    except TaskInputError as exc:
        print(f"Input error: {exc}", file=sys.stderr)
        return 2
    except OSError as exc:
        print(f"Execution failed: {exc}", file=sys.stderr)
        return 1

    rendered = json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False)
    if args.output is not None:
        args.output.write_text(rendered + "\n", encoding="utf-8")
    else:
        print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
```

### 2. Minimal Standard `pyproject.toml`

```toml
[build-system]
requires = ["hatchling>=1.25,<2.0"]
build-backend = "hatchling.build"

[project]
name = "task-reporter"
version = "0.1.0"
requires-python = ">=3.12,<3.15"
dependencies = []

[project.scripts]
task-reporter = "task_reporter.cli:main"
```

Remember two sharp details:
- `requires-python` is enforced by installers; PyPI `classifiers` are display metadata only.
- `[project.scripts]` generates a cross-platform `task-reporter` command upon installation.

### 3. Reproducible Rebuild & Test Checklist (Bash + PowerShell)

```bash
# macOS / Linux (Bash) — using uv (recommended)
uv sync --frozen
uv run python -B -m unittest discover -s tests -p "test_*.py" -v
uv run task-reporter --help

# Or using standard venv + pip
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
python -B -m unittest discover -s tests -p "test_*.py" -v
```

```powershell
# Windows (PowerShell 7) — using uv (recommended)
uv sync --frozen
uv run python -B -m unittest discover -s .\tests -p "test_*.py" -v
uv run task-reporter --help

# Or using standard venv + pip
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e .
python -B -m unittest discover -s .\tests -p "test_*.py" -v
```

> [!note] `uv sync` vs. `uv run` Sync Semantics
> By default, `uv sync` performs exact sync (removing extraneous packages outside the lockfile), whereas `uv run` allows extra packages to remain (inexact). In CI and release automation, prefer explicit `uv sync --frozen` and verify exact flags against your team's pinned `uv` documentation.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Operational Fallout | Better Engineering Practice |
| --- | --- | --- |
| "Call `sys.exit(2)` inside core business functions" | Kills host test runners or library callers unexpectedly | Raise typed domain errors inside core; return exit codes only at `main()` |
| "Use `pip freeze > requirements.txt` instead of `pyproject.toml`" | Mixes direct and transitive deps; fails across OSes and hides intent | Keep direct deps in `pyproject.toml` and cross-platform locks in `uv.lock` |
| "Dump every helper into `utils.py`" | Becomes an unmaintainable junk drawer prone to circular imports | Name modules by responsibility & I/O seam (`parsing.py`, `policy.py`, `adapters.py`) |
| "Commit `__pycache__` or `.env`" | Pollutes diffs or leaks credentials | Lock `.gitignore` on day one and pass `python -B` when running local scripts |

## Practice and Self-Check

Hands-on drill: Split a single-file CLI into `core.py` and `cli.py` (with zero `argparse`/`sys` imports inside `core.py`), and write 3 in-process tests for `cli.main(argv)` asserting exit `0`, exit `2` (empty `stdout`, error on `stderr`), and exit `1` on write failure.

1. Why should `main(argv: list[str] | None = None) -> int` accept `argv` and return an integer instead of reading `sys.argv` and calling `sys.exit()` directly?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Injectable `argv` lets unit tests invoke `code = main(["missing.json"])` directly in milliseconds without slow subprocess spawns or mutating global `sys.argv`.
- Returning an `int` and calling `raise SystemExit(main())` solely under `if __name__ == "__main__":` prevents tests or library callers from crashing on unexpected `SystemExit` exceptions.
</details>

2. Why does modern Python packaging recommend the `src/` layout over placing packages directly at the repo root?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Flat root layouts automatically put `.` on `sys.path`, allowing tests to import raw source folders instead of the installed distribution—hiding packaging omissions and broken entry points until release.
- The `src/` layout forces an editable/frozen install (`pip install -e .` or `uv sync`), verifying the exact installed package structure users receive.
</details>

3. Contrast `pyproject.toml`, `pip freeze` output, and `uv.lock`.
<details>
<summary>Show Reference Answer & Explanation</summary>

- **`pyproject.toml`**: standardized project metadata, build backend, CLI scripts, and human-maintained direct dependency ranges.
- **`pip freeze`**: single-machine flat dump of installed versions mixing direct and transitive deps, brittle across OS/Python versions.
- **`uv.lock`**: cross-platform resolved dependency graph with integrity hashes built specifically for deterministic environment reproduction.
</details>

4. List six pre-delivery checks that catch most packaging and CLI pitfalls before shipping.
<details>
<summary>Show Reference Answer & Explanation</summary>

- (1) Zero `.venv`, `__pycache__`, real `.env`, or secrets in Git;
- (2) Clean environment rebuilds from docs with all tests passing;
- (3) Zero hard-coded local paths or accidental live network calls in tests;
- (4) Pure machine-parseable `stdout` with all logs/errors isolated to `stderr`;
- (5) Clear exit-code contract (`0` OK, `2` input error, `1` execution error);
- (6) Explicit file overwrite protection and atomic write safety.
</details>

## Next Steps and Related Courses

- Master Git workflows, container packaging, and release ops in [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]] and [[llmops/00-index|LLMOps, Release Governance, and FinOps]].
- Continue to [[python-fundamentals/engineering-route/03-concurrency-and-delivery/10-agent-tool-function-design|10 Agent Tool Function Design]] to combine everything so far into safe, narrow, LLM-callable Python tool contracts!

## References

- [Python `argparse` Documentation](https://docs.python.org/3/library/argparse.html)
- [PyPA: Writing `pyproject.toml`](https://packaging.python.org/en/latest/guides/writing-pyproject-toml/)
- [PyPA: `src` layout vs `flat` layout](https://packaging.python.org/en/latest/discussions/src-layout-vs-flat-layout/)
- [Astral `uv`: Working on Projects](https://docs.astral.sh/uv/guides/projects/)
