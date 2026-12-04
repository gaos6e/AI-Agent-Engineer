---
title: "Harness Engineering in Practice: Making Repositories Agent-Legible with AGENTS.md, Layered Docs, and Architectural Linting"
tags:
  - harness-engineering
  - agents-md
  - architecture-lint
  - codebase-legibility
  - coding-agent
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Coding Agent与Harness工程/06-Harness-Engineering核心实战.md
translation_source_hash: 3e42da9131a5ac048e0ab8ed31c3b6ef3169c98e9c2d920a247f7036d82eca42
translation_route: zh-CN/Coding-Agent与Harness工程/06-Harness-Engineering核心实战
translation_default_route: zh-CN/Coding-Agent与Harness工程/06-Harness-Engineering核心实战
---

# Harness Engineering in Practice: Making Repositories Agent-Legible with AGENTS.md, Layered Docs, and Architectural Linting

> [!abstract] Core Mental Model
> - **The Harness Engineering inversion**: instead of endlessly tweaking prompts to cope with a messy codebase, leading 2026 teams (such as OpenAI's Harness Engineering work and Anthropic's internal engineering practices) invest directly in making the **repository itself natively legible, verifiable, and self-correcting for agents**.
> - **Treat `AGENTS.md` as a concise map, never a 1,000-line employee handbook**: keep the root `AGENTS.md` at 60–120 lines containing exact verification commands, non-negotiable invariants, and pointers to layered domain docs loaded progressively on demand.
> - **Replace tribal guidelines with remediation-guided architectural linters**: encode every mechanical boundary (e.g., no DB imports inside `domain/`) in a custom AST linter whose error messages explicitly tell the agent **how to fix the violation**.

## Why the Same Agent Crushes One Repo and Flails in Another

Many engineering leaders discover a puzzling pattern after rolling out top-tier coding agents: the exact same model performs like a senior engineer on clean open-source repositories, yet stumbles constantly inside their five-year-old internal monorepo:
- It runs `npm test` and fails for five turns because the team silently migrated to `pnpm --filter @app/billing test:unit`.
- It mimics a deprecated `legacy_v1/auth.py` module sitting next to active code, getting its entire PR rejected.
- It writes raw SQL directly inside an HTTP handler, violating a Clean Architecture rule that lives only in Slack threads and engineers' heads.

As OpenAI's *Harness Engineering* post captured crisply: **from an agent's perspective, any convention that is not versioned inside the repository in a machine-readable or mechanically enforced form does not exist.**

When an agent struggles, the tactical reaction is fixing the code by hand. The **Harness Engineer's reaction** is asking: *"What map, tool, or automated guardrail is missing from our repo?"*—and committing that guardrail permanently so every future human and agent run benefits forever.

## Four Pillars of an Agent-Legible Repository

```mermaid
flowchart TB
    subgraph P1["1. Progressive Disclosure Docs"]
        ROOT["Root AGENTS.md (~80-line Map: Verify Commands + Module Pointers + Hard Rules)"]
        ROOT --> D1["docs/architecture/layers.md (Layer Dependency Rules)"]
        ROOT --> D2["services/billing/AGENTS.md (Local Service Invariants)"]
        ROOT --> D3["docs/exec-plans/active/ (Structured Active Plans)"]
    end

    subgraph P2["2. Mechanical Enforcement"]
        LINT["Custom Arch Linter (AST Import Rules + Custom Checks)"]
        STRUCT["Structural Tests (Schema / OpenAPI / Naming Consistency)"]
    end

    subgraph P3["3. Remediation-Guided Diagnostics"]
        ERR["Error = Exact Location + Rule Violated + Concrete Fix Recipe"]
    end

    subgraph P4["4. Entropy & Drift Garbage Collection"]
        GC["CI Doc-Freshness Checks + Periodic Cleanup Sweeps"]
    end

    P1 --> AGENT["Coding Agent Runtime"]
    AGENT --> P2
    P2 --> P3
    P3 -- "Single-turn self-remediation" --> AGENT
    P4 -. "Prevents doc & architectural rot" .-> P1
```

### Pillar 1: Writing a High-Signal `AGENTS.md`

Adopted across Codex, Claude Code, Cursor, and Copilot, `AGENTS.md` is the universal repository entry map. Follow the **Three Includes / Three Excludes** discipline:

**Include (target 60–120 lines max)**:
1. **Copy-pasteable verification commands**: exact lint, type-check, targeted test, and arch-lint invocations.
2. **Directory map & progressive doc links**: concise module responsibilities pointing to deeper `docs/` or nested `services/<name>/AGENTS.md` files loaded only when relevant.
3. **Non-obvious footguns & invariants**: e.g., integer `amount_cents` only (never `float`), never edit `src/generated/`, never weaken existing tests.

**Exclude**:
1. **Formatting trivia** (quotes, indentation, import sorting)—let deterministic tools (`ruff`, `prettier`) handle formatting automatically.
2. **Monolithic API encyclopedias**—files past 500 lines dilute attention and burn tokens on every single task.
3. **Vague platitudes** ("write clean, idiomatic code")—every line must be concrete and verifiable.

#### Reference `AGENTS.md` Template

```markdown
# Repository Map for Coding Agents

## Quick Verification Commands (Run Before Finishing)
- Lint & format: `ruff check .`
- Type check: `pyright src tests`
- Fast targeted tests: `pytest --lf -x --tb=short -q`
- Architectural boundary gate: `python tools/arch_lint.py`

## Repository Layout & Deep Docs (Read Only When Relevant)
- `src/domain/`: Pure business rules & immutable entities (ZERO external I/O imports).
- `src/adapters/`: Database, HTTP, and LLM provider adapters.
- `src/api/`: HTTP routes & Pydantic request/response schemas.
- Deep guides:
  - Architecture & layer dependency rules: `docs/architecture.md`
  - Billing domain invariants & Saga rules: `src/billing/AGENTS.md`

## Hard Invariants (Never Violate)
1. Never use floating-point (`float`) for currency; always use integer `amount_cents`.
2. Never edit files under `src/generated/`; update `specs/openapi.yaml` and run `make codegen`.
3. Never delete or weaken existing assertions in `tests/` to make a bug fix pass.
```

### Pillar 2: Remediation-Guided Architectural Linters

Instead of hoping agents remember "never import Postgres inside `src/domain/`," encode it in a 60-line AST linter wired into CI and the agent's verification loop—and **embed the fix recipe right inside the error text**:

- **Weak diagnostic**: `ARCH001: Forbidden import in src/domain/refund.py:4`
- **Agent-legible diagnostic**:
  ```text
  [ARCH001] Layer boundary violation in src/domain/refund.py:4
    Found: `from src.adapters.postgres import db_session`
    Rule: `src/domain/` must stay pure and cannot import from `src/adapters/` or `src/api/`.
    How to fix: Define a typing.Protocol port in `src/domain/ports.py`, inject it into the
    domain function, and implement the adapter inside `src/adapters/`.
    See: docs/architecture.md#dependency-inversion
  ```
That `How to fix:` block functions as **just-in-time context injection**—turning a multi-turn blind guess into a reliable one-turn architectural refactor.

### Pillar 3: Fighting Codebase Entropy & Doc Drift

When agents accelerate code output 5x, drift and obsolete patterns can also spread 5x faster unless paired with automated hygiene:
1. **CI link & command verification**: fail CI if `AGENTS.md` references a deleted file path or stale Makefile target.
2. **Deprecation ratchets**: allow existing callers of `legacy_v1/` via a shrinking allowlist while blocking all new imports.
3. **Scheduled cleanup sweeps**: run periodic low-priority background agents to prune dead utilities, tighten stale docs, and open small reviewable cleanup PRs.

## Practical Code: Remediation-Guided AST Architectural Linter (`arch_lint.py`)

```python
import ast
from dataclasses import dataclass
from pathlib import Path

# Strict directional layer rules: left directory cannot import any right module prefix
FORBIDDEN_LAYER_IMPORTS: dict[str, tuple[str, ...]] = {
    "src/domain": ("src.adapters", "src.api", "httpx", "requests", "sqlalchemy", "psycopg"),
    "src/adapters": ("src.api",),
}

REMEDIATION_HINTS: dict[str, str] = {
    "src/domain": (
        "Define a narrow typing.Protocol interface in `src/domain/ports.py`, accept it via "
        "dependency injection, and place concrete DB/HTTP implementations under `src/adapters/`."
    ),
    "src/adapters": (
        "Move shared request/domain types into `src/domain/models.py` instead of importing from `src/api/`."
    ),
}


@dataclass(frozen=True)
class ArchViolation:
    file_path: str
    line: int
    imported_module: str
    layer: str
    remediation: str


def check_file_layer_boundaries(repo_root: Path, py_file: Path) -> list[ArchViolation]:
    rel = py_file.relative_to(repo_root).as_posix()
    matched_layer = next((layer for layer in FORBIDDEN_LAYER_IMPORTS if rel.startswith(f"{layer}/")), None)
    if matched_layer is None:
        return []

    forbidden = FORBIDDEN_LAYER_IMPORTS[matched_layer]
    tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=rel)
    violations: list[ArchViolation] = []

    for node in ast.walk(tree):
        modules: list[str] = []
        if isinstance(node, ast.Import):
            modules = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom) and node.module:
            modules = [node.module]

        for mod in modules:
            if any(mod == bad or mod.startswith(f"{bad}.") for bad in forbidden):
                violations.append(
                    ArchViolation(
                        file_path=rel,
                        line=node.lineno,
                        imported_module=mod,
                        layer=matched_layer,
                        remediation=REMEDIATION_HINTS[matched_layer],
                    )
                )
    return violations


def format_agent_friendly_report(violations: list[ArchViolation]) -> str:
    if not violations:
        return "ARCH_LINT OK: zero layer boundary violations."
    blocks = []
    for v in violations:
        blocks.append(
            f"[ARCH001] {v.file_path}:{v.line} — Forbidden import `{v.imported_module}` inside `{v.layer}/`.\n"
            f"  How to fix: {v.remediation}"
        )
    return "\n\n".join(blocks)
```

### Cross-Platform Doc-Drift Path Verification Snippet

```bash
# macOS / Linux (Bash)
python3 -B -c "
import re
text = 'See docs/architecture.md and src/domain/ports.py'
refs = re.findall(r'\b(?:docs|src|tools)/[A-Za-z0-9_./-]+\.[a-z]+\b', text)
print('Referenced paths to verify in CI:', refs)
"
```

```powershell
# Windows (PowerShell)
python -B -c "
import re
text = 'See docs/architecture.md and src/domain/ports.py'
refs = re.findall(r'\b(?:docs|src|tools)/[A-Za-z0-9_./-]+\.[a-z]+\b', text)
print('Referenced paths to verify in CI:', refs)
"
```

## Tradeoffs: Prose Guidance vs. Mechanical Enforcement

| Mechanism | Best Used For | Drift / Miss Risk | Ideal Role |
| --- | --- | --- | --- |
| **Root `AGENTS.md` (Map)** | Core verify commands, top-level map, non-negotiable invariants | Degrades past ~150 lines; validate paths in CI | Lean global index |
| **Nested `AGENTS.md`** | Domain-specific invariants (e.g., billing idempotency keys) | Loaded only when working inside that subtree | Standard for mid/large monorepos |
| **Formatters & Standard Linters (`ruff`/`prettier`)** | Formatting, import sorting, syntax smells | Near-zero miss rate | Automate via CLI/hooks; keep out of prose |
| **Custom Arch Linter (+ Fix Hints)** | Layer isolation, deprecated-module bans, domain type rules | Zero silent violations; single-turn self-fix | **Highest-ROI Harness Engineering investment** |

## Self-Check

1. A team pastes their entire 18-page backend style guide (1,400 lines covering naming, commit formats, and every microservice port) into root `AGENTS.md`. Token costs rise AND agents miss critical business invariants more often. Why—and how should they refactor it?

<details>
<summary>Show Reference Answer & Explanation</summary>

They turned `AGENTS.md` into an encyclopedia instead of a progressive map, drowning key invariants in irrelevant noise. Move formatting and commit style into deterministic linters (`ruff`, `commitlint`), trim root `AGENTS.md` to ~80–100 lines of commands, invariants, and pointers, and split service-specific details into scoped nested `services/<name>/AGENTS.md` files loaded only on demand.

</details>

2. Why does adding an explicit `How to fix: ...` sentence inside a custom architectural linter error dramatically outperform a bare error code like `ARCH001`?

<details>
<summary>Show Reference Answer & Explanation</summary>

Bare error codes leave the agent guessing among multiple workarounds (including bad ones like adding `# noqa` or relocating files arbitrarily). Embedding the exact idiomatic remediation acts as **just-in-time context injection** at the exact moment of failure, turning multi-turn trial-and-error into a clean single-turn self-correction while also onboarding human developers faster.

</details>

3. Your team wants to deprecate `src/legacy_auth/` without rewriting all old callers today, while stopping both humans and coding agents from copying or importing it in new features. What Harness Engineering pattern solves this cleanly?

<details>
<summary>Show Reference Answer & Explanation</summary>

Combine a **ratchet allowlist + remediation-guided linter + deprecation note**: block imports of `src.legacy_auth` globally in `arch_lint.py` except for an explicit shrinking `LEGACY_ALLOWLIST` of existing files, point violations to `src.auth_v2` in `How to fix`, and place a prominent deprecation banner in `src/legacy_auth/AGENTS.md` so agents never treat it as a reference example.

</details>

## References

- OpenAI Engineering, *Harness Engineering: Leveraging Codex in an Agent-First World* (2026): https://openai.com/index/harness-engineering/
- `AGENTS.md` Open Standard: https://agents.md/
- Anthropic Engineering, *Claude Code Best Practices*: https://www.anthropic.com/engineering/claude-code-best-practices
- Martin Fowler, *Architectural Fitness Functions & Harness Engineering*: https://martinfowler.com/
