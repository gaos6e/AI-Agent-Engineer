---
title: "Interpreters, Virtual Environments, and Dependencies"
tags:
  - AI-Agent-Engineer
  - python
  - environments
aliases:
  - Python Environment Setup
  - venv and uv
difficulty: beginner
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/01-基础与边界/01-解释器虚拟环境与依赖.md
translation_source_hash: 859d2437950fba89dde0712191750a7aa38f5f7f042aea6aaa7b89c1f2bef637
translation_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/01-解释器虚拟环境与依赖
translation_default_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/01-解释器虚拟环境与依赖
---

# Interpreters, Virtual Environments, and Dependencies

> [!abstract] Core Mental Model
> - **Diagnose five distinct objects before ever reinstalling Python**: the interpreter (what runs your code), the virtual environment (where packages live), the installer (where wheels land), the dependency declaration (human-maintained range), and the lockfile (exact resolved graph).
> - **Learn `venv + python -m pip` mechanics first, then use `uv` for daily velocity**: `uv` unifies Python installs, virtualenvs, and lockfiles at 10–100x speed, yet runs on the exact same isolation and locking concepts underneath.
> - **Never commit `.venv`; always commit `pyproject.toml` + lockfile**: `.venv` is disposable machine-local state, while declarations and lockfiles are the sole source of truth for teammates and CI.

## Problem and Intuition: Why "`pip install` Succeeded" Still Throws `ModuleNotFoundError`

Almost every Python developer hits this exact frustration in week one: you run `pip install httpx`, see `Successfully installed httpx`, run `python agent.py`, and immediately get `ModuleNotFoundError: No module named 'httpx'`.

Even nastier failures show up in production: Project A needs `pydantic>=2.9`, legacy Script B requires `pydantic==1.10`, both get installed globally, and fixing B breaks A overnight—or an unlocked dependency silently upgrades in CI two weeks later and breaks your release build.

Every single one of these incidents stems from conflating **which interpreter executes your script** with **which environment received the installed package**.

## Architecture and Mechanism: Separating Five Environment Objects

```mermaid
flowchart LR
    DECL["Dependency Declaration (pyproject.toml)"] -->|"Resolve graph"| LOCK["Lockfile (uv.lock / pinned requirements)"]
    LOCK -->|"Deterministic sync"| VENV["Isolated Project Virtual Env (.venv: interpreter + site-packages)"]
    PY["Base Python Interpreter (3.12 / 3.13 / 3.14)"] -. "Creates" .-> VENV
    VENV -->|"Executes code (via PATH or direct path)"| APP["Your Agent App & Unit Tests"]
```

| Object | Core Question Answered | Cross-Platform Sanity Check |
| --- | --- | --- |
| **Python Interpreter** | Which exact binary is executing `.py` files? | `python -c "import sys; print(sys.executable)"` |
| **Virtual Environment (`.venv`)** | Which isolated `site-packages` directory belongs to this project? | Verify `sys.executable` points inside the project `.venv` |
| **Package Installer (`pip` / `uv`)** | Which environment is receiving newly installed wheels? | `python -m pip --version` (check the path at the end) |
| **Dependency Declaration (`pyproject.toml`)** | Which direct libraries and Python versions does this project require? | Inspect `[project]` `requires-python` and `dependencies` |
| **Lockfile (`uv.lock`, etc.)** | Which exact versions and hashes were resolved for all direct + transitive deps? | Commit to Git so every machine and CI installs identically |

### Why "Activating a Virtualenv" Is Not Magic

Running `source .venv/bin/activate` (macOS/Linux) or `.\.venv\Scripts\Activate.ps1` (Windows) simply **prepends `.venv/bin` (or `.venv\Scripts`) to your current shell's `PATH`** and sets `VIRTUAL_ENV`.

Two practical consequences follow immediately:
1. Closing your terminal ends activation because `PATH` changes live only inside that shell process.
2. Even without activating, **invoking the `.venv` interpreter directly** (`.venv/bin/python` or `.\.venv\Scripts\python.exe`) automatically loads that environment's packages—ideal in CI scripts and restricted Windows execution policies.

### Why `python -m pip` Always Beats Bare `pip`

When a machine holds multiple Python versions, typing bare `pip` relies on `PATH` ordering and can quietly install into a global or stale Python while `python` points to `.venv`. Writing `python -m pip` forces **the exact interpreter you just invoked** to run its own `pip` module, eliminating mismatched installs for good.

## Engineering Practice: Standard `venv + pip` and Modern `uv` Side by Side

### Version Baseline (Checked 2026-12-04)

Target **Python 3.12+** for modern AI agent engineering (clean type-parameter syntax, performance wins, mature `asyncio.TaskGroup` and `asyncio.timeout`), staying compatible with stable **Python 3.13 / 3.14** releases. Always declare `requires-python` explicitly in `pyproject.toml` and test it in CI.

### Option A: Standard Library `venv + pip` (Zero External Tools)

```bash
# macOS / Linux (Bash)
mkdir -p ~/python-agent-lab && cd ~/python-agent-lab
python3 -m venv .venv
source .venv/bin/activate
python -c "import sys; print(sys.executable)"
python -m pip --version
python -m pip check
```

```powershell
# Windows (PowerShell 7)
New-Item -ItemType Directory -Path "$HOME\python-agent-lab" -Force | Out-Null
Set-Location "$HOME\python-agent-lab"
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -c "import sys; print(sys.executable)"
python -m pip --version
python -m pip check
```

If Windows enterprise policy blocks `.ps1` activation scripts, **do not loosen machine-wide execution policy**—call the interpreter directly instead:

```powershell
.\.venv\Scripts\python.exe -m pip --version
.\.venv\Scripts\python.exe .\main.py
```

### Option B: Modern High-Speed `uv` Workflow (2026 Team Default)

Astral's Rust-based `uv` unifies Python installation, virtual environments, dependency resolution, lockfiles, and command execution at dramatically higher speed than legacy tooling:

```bash
# macOS / Linux (Bash)
uv init agent-lab && cd agent-lab
uv python pin 3.12
uv add httpx pydantic
uv lock
uv sync --frozen
uv run python --version
```

```powershell
# Windows (PowerShell 7)
uv init agent-lab
Set-Location .\agent-lab
uv python pin 3.12
uv add httpx pydantic
uv lock
uv sync --frozen
uv run python --version
```

Minimal `pyproject.toml` declaration:

```toml
[project]
name = "agent-lab"
version = "0.1.0"
requires-python = ">=3.12,<3.15"
dependencies = [
    "httpx>=0.28,<1.0",
    "pydantic>=2.10,<3.0",
]
```

> [!warning] Supply-Chain and Secret Hygiene
> - Never embed private registry tokens or API keys inside `pyproject.toml`, install URLs, or shell history;
> - When mixing public PyPI with internal private indexes, guard against **Dependency Confusion** via explicit index scoping approved by security;
> - Add `.venv/`, `__pycache__/`, and `.env` to `.gitignore` on day one.

## Engineering Tradeoffs and Common Pitfalls

| Symptom / Pitfall | Check First | Root Cause & Fix |
| --- | --- | --- |
| `pip install` works yet `import` fails | `sys.executable` vs. path in `python -m pip --version` | Installed into a different interpreter; standardize on `python -m pip` or `uv add` |
| "Zipping `.venv` for teammates is easiest" | `.venv` embeds machine paths & OS binaries | Never share `.venv`; commit `pyproject.toml` + lockfile and run `uv sync` |
| "`pip check` passed so runtime is safe" | Metadata constraints vs. actual behavior | `pip check` verifies declared version ranges only—not API compatibility or security |
| "`uv` means I never need to know virtualenvs" | IDE interpreter mismatch or CI cache bugs | Still verify `sys.executable` whenever imports behave unexpectedly |

## Practice and Self-Check

Hands-on drill: In a scratch directory outside your project repo, create a `.venv`, print `sys.executable` both while activated and by calling the `.venv` Python binary directly, and confirm `.venv/` is listed in `.gitignore`.

1. On a machine with multiple Python installs, why is `python -m pip install ...` far safer than running bare `pip install ...`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Bare `pip` resolves through `PATH` and can silently point to a global or older Python install while `python` points to your active `.venv`.
- `python -m pip` guarantees that the exact interpreter you are executing loads its own `pip` module and writes wheels into its own `site-packages`.
</details>

2. What distinct problems do `pyproject.toml` and a lockfile (`uv.lock`) solve, and why should production apps commit both?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `pyproject.toml` captures human-maintained **direct dependencies and compatible ranges** (e.g., `httpx>=0.28,<1.0`) plus project metadata;
- The lockfile pins the **exact versions and hashes of every direct and transitive package** across platforms so local dev, CI, and production containers install byte-identical dependency graphs without surprise upstream regressions.
</details>

3. Why must `.venv` never be committed to Git, and do you lose source code if you delete `.venv`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `.venv` is huge (hundreds of MB) and embeds OS/architecture-specific binaries and local paths that break on other machines;
- Deleting `.venv` only deletes cached third-party installs, never your source files—rebuilding it from `pyproject.toml` and the lockfile takes seconds.
</details>

4. Why is `uv sync --frozen` superior to an unpinned `pip install -r requirements.txt` inside CI pipelines?
<details>
<summary>Show Reference Answer & Explanation</summary>

- `--frozen` enforces exact installation from the committed `uv.lock` without silently re-resolving newer versions at build time and removes stale extra packages, guaranteeing reproducible CI builds.
</details>

## Next Steps and Related Courses

- Master Git workflows, cross-platform shells, HTTP, and container basics in [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]].
- Continue to [[python-fundamentals/engineering-route/01-foundations-and-boundaries/02-type-hints-and-data-models|02 Type Hints and Data Models]] to build strong internal contracts with static typing and immutable dataclasses.

## References

- [Official Python Downloads & Release Status](https://www.python.org/downloads/)
- [Python `venv` Standard Library Docs](https://docs.python.org/3/library/venv.html)
- [PyPA: Writing `pyproject.toml`](https://packaging.python.org/en/latest/guides/writing-pyproject-toml/)
- [Astral `uv`: Getting Started & Projects](https://docs.astral.sh/uv/getting-started/)
