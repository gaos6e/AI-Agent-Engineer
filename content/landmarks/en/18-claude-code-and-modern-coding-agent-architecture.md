---
title: "Claude Code and modern coding agent architecture: giving the agent a computer"
aliases:
  - Claude Code architecture guide
  - Claude Agent SDK guide
tags:
  - ai-agent
  - landmark-readings
  - coding-agent
  - harness-engineering
  - context-engineering
content_origin: original
content_status: validated
source_type: official-article
source_title: "Claude Code: Best practices for agentic coding & Building agents with the Claude Agent SDK"
source_url: https://www.anthropic.com/engineering/building-agents-with-the-claude-agent-sdk
source_version: web articles
source_date: 2025-09-29
source_checked: 2026-12-04
lang: en
translation_key: "landmarks/18-Claude-Code与现代Coding-Agent架构演进.md"
translation_source_hash: b9a0f005615b455cbff83848eb90b57579a7a6e289273ebc86e14f1f41d45cce
translation_route: zh-CN/landmarks/18-Claude-Code与现代Coding-Agent架构演进
translation_default_route: zh-CN/landmarks/18-Claude-Code与现代Coding-Agent架构演进
---

# Claude Code and modern coding agent architecture: giving the agent a computer

> [!info] Original source
> 1. Anthropic Engineering (originally published Spring 2025 and continuously maintained as official best-practice guidance): [Claude Code: Best practices for agentic coding](https://www.anthropic.com/engineering/claude-code-best-practices).
> 2. Anthropic Engineering, September 29, 2025: [Building agents with the Claude Agent SDK](https://www.anthropic.com/engineering/building-agents-with-the-claude-agent-sdk).
>
> This is an original learning guide, not a reproduction of either article. Copyright and current SDK specifications remain with the original source.

> [!abstract] Core Mental Model
> - **Give the agent a computer instead of a brittle bespoke code-RAG stack.** Rather than maintaining stale vector embeddings of a moving repository, minimal composable UNIX and filesystem primitives (`Bash`, `Read`, `Edit`, `Write`, `Glob`, `Grep`) let the agent run live **agentic search**, execute real scripts, and verify changes directly against disk.
> - **Enforce hard boundaries with deterministic Lifecycle Hooks.** System prompts are probabilistic suggestions; **`PreToolUse` and `PostToolUse`** hooks are deterministic code gates the model cannot bypass—blocking dangerous actions (with corrective reasons) before execution and auto-running linters/typecheckers right after edits.
> - **Defend finite attention via subagent context isolation, progressive disclosure, and context hygiene.** Offload noisy repo exploration and independent reviews to fresh-context subagents; keep `CLAUDE.md` / `AGENTS.md` short and layered; clear sessions between unrelated tasks (`/clear`) and apply structured compaction on marathon runs.

## What you should be able to do after this guide

By the end, you should be able to:

1. Explain why modern terminal-native coding agents (exemplified by Claude Code) favor **minimal high-leverage UNIX/file primitives + agentic search** over heavy vector-RAG code indexes.
2. Diagram the Claude Agent SDK's four-phase loop (**Gather Context -> Take Action -> Verify Work -> Repeat**) and pinpoint where **Hooks, Subagents, MCP, Skills, and `CLAUDE.md`** attach.
3. Contrast soft System Prompt instructions with deterministic **`PreToolUse` / `PostToolUse`** hooks, and author production-ready Python hook scripts.
4. Explain how **subagent context isolation** boosts both exploration parallelism and main-agent signal-to-noise ratio—and know when *not* to spawn subagents.
5. Apply disciplined context hygiene: read-only **Plan Mode** before mutating files, layered `CLAUDE.md` / `AGENTS.md` disclosure, `/clear` session boundaries, and structured compaction.
6. Recognize real security and scale limits—why regex `PreToolUse` rules alone cannot substitute for OS/container sandboxes, and when 50M-LOC monorepos benefit from pairing agentic grep with LSP or code-search indexes.

## Start with the real problem: why inline autocomplete and static code-RAG stalled on real engineering

Before terminal-native coding agents arrived, early AI coding assistants repeatedly hit walls across two generations:

1. **Inline autocomplete:** Great for finishing a single function body, yet blind to an eight-file interface refactor, unable to run `pytest` or inspect `git blame`, and incapable of iterating from real compiler errors.
2. **Heavy static vector code-RAG:** Chunking an entire repository into a vector database and stuffing top-15 chunks into a generation prompt exposed three structural failures in daily engineering:
   - **Instant staleness:** Check out a branch or edit one file, and the vector index drifts out of sync with disk.
   - **Poor exact-symbol precision:** Answering *"find every caller of `charge_card` missing `idempotency_key`"* is nearly 100% accurate with `rg`/`grep` and AST/LSP tools, yet noisy and lossy with dense embeddings.
   - **No execution feedback:** Without a live shell to compile, lint, and run tests, the model can only guess whether its patch actually works.

When Anthropic built Claude Code internally and generalized its runtime into the **Claude Agent SDK**, it converged on a deceptively simple thesis: **give the agent a computer**—a tiny set of general-purpose terminal and file primitives the model already understands deeply, wrapped in **deterministic lifecycle hooks, isolated subagents, and executable verification loops**. Even more remarkably, that same "computer-first" runtime generalized far beyond software engineering: financial research, data analysis, compliance review, and ops triage all proved cleaner when an agent can navigate files, write quick analysis scripts, call MCP tools, and verify outputs deterministically.

## The mechanism in one sentence

Modern coding-agent architecture combines **minimal composable computing primitives (Bash / File / Search), deterministic lifecycle hooks (`PreToolUse` / `PostToolUse`), context-isolated subagents, progressively disclosed repository maps (`CLAUDE.md` / `AGENTS.md`), and closed-loop automated verification** anchored directly on the live filesystem.

```mermaid
flowchart TD
    U["Human Goal + Acceptance Criteria"] --> MAP["Progressive Disclosure: CLAUDE.md / AGENTS.md + Local Subdir Rules"]
    MAP --> LOOP["Main Agent Loop (Gather Context -> Take Action -> Verify Work)"]

    LOOP -->|"Broad read-only search / independent review"| SUB["Context-Isolated Subagent (consumes noisy grep/reads, returns crisp summary)"]
    SUB -->|"30-line symbol map or diff audit"| LOOP

    LOOP -->|"Emit tool call"| PRE{"PreToolUse Deterministic Hook"}
    PRE -->|"deny + remediation hint"| LOOP
    PRE -->|"ask"| HUMAN["Human Approval Gate"]
    HUMAN -->|"Approved"| TOOLS
    PRE -->|"allow / updatedInput"| TOOLS["Minimal Core Primitives: Bash / Read / Edit / Write / Glob / Grep + MCP"]

    TOOLS --> POST["PostToolUse Deterministic Hook (auto-format / lint / targeted typecheck)"]
    POST -->|"Immediate diagnostic feedback"| LOOP

    TOOLS --> VERIFY["Deterministic Verification (pytest / tsc / build / browser check)"]
    VERIFY -->|"Failure trace"| LOOP
    VERIFY -->|"All checks green"| DONE["Clean Diff + Verification Evidence"]
```

## Inside the mechanism: five architectural pillars of modern coding agents

### 1. Minimal high-leverage primitives and agentic search

Claude Code and peer modern coding agents keep their core tool surface remarkably small—typically fewer than ten composable primitives:
- **Precision search and reading:** `Glob` (path pattern discovery), `Grep` (ripgrep-grade literal/regex lookup), and `Read` (line-offset windowed reads so giant files never flood attention);
- **Surgical editing:** `Edit` (exact context-anchored local diffs instead of rewriting whole 1,000-line files) and `Write` (creating new files);
- **Universal execution and verification:** `Bash` (running `git diff`, `pytest`, `npm run typecheck`, ad-hoc Python analysis scripts, and UNIX pipelines);
- **Extensible periphery:** **MCP Servers** via `.mcp.json` (connecting issue trackers, observability backends, databases, and browsers) plus reusable team slash commands (`.claude/commands/`) and Agent Skills.

Why does this lean toolkit routinely outperform heavyweight vector code-RAG?
- **The live filesystem is the single source of truth:** Zero index lag; the moment an edit lands, the next `Grep` sees exact reality.
- **Exact multi-hop tracing:** `Glob` reveals project layout -> `Grep` pinpoints definitions and callers -> `Read` loads only the relevant 80 lines -> `git log -S` clarifies historical intent—transparent, auditable, and accurate.

### 2. Deterministic Lifecycle Hooks: turning advice into hard code gates

Every production agent engineer learns the same lesson quickly: **burying safety prohibitions and style rules inside a long System Prompt guarantees eventual drift or prompt-injection bypass.** A System Prompt is an advisory memo; a **Lifecycle Hook** is a programmatic circuit breaker executed by the harness itself.

Claude Code and the Claude Agent SDK expose deterministic hooks at exact loop boundaries:

| Hook Point | Fires When | Programmatic Power | Production Use Cases |
| --- | --- | --- | --- |
| **`PreToolUse`** | After the model proposes a tool call, **before execution** | Inspects full tool name + JSON args; returns `allow`, `deny` (with corrective guidance fed straight back to the model), `ask` (human confirmation), or `updatedInput` | Block `rm -rf` or `git push --force`; guard `.env`, lockfiles, or unapproved DB migrations; inject isolated test env vars |
| **`PostToolUse`** | Immediately after tool execution, **before control returns to the model** | Inspects tool output, runs fast deterministic post-checks on mutated files, and appends diagnostic context | Auto-run `ruff format` + `mypy` or `eslint` on every edited file so syntax/type bugs self-heal within the very next turn |
| **`Stop` / `SubagentStop`** | When an agent or subagent tries to declare completion | Enforces terminal acceptance checks; blocks premature exit with remaining gaps | Prevent declaring victory before targeted tests run or while stray debug artifacts remain in `git status` |

```mermaid
sequenceDiagram
    participant LLM as Main Agent Model
    participant PRE as PreToolUse Hook
    participant OS as Sandbox Executor (Bash / Edit)
    participant POST as PostToolUse Hook

    LLM->>PRE: Bash("rm -rf ./migrations && alembic upgrade head")
    PRE-->>LLM: deny("Do not delete migrations or run unapproved upgrades; test against an ephemeral fixture DB.")
    Note over LLM: Receives deterministic remediation and abandons unsafe shortcut

    LLM->>PRE: Edit("src/payments/webhook.py", old_str=..., new_str=...)
    PRE-->>OS: allow
    OS->>POST: File updated (src/payments/webhook.py)
    POST->>POST: Auto-run ruff check + mypy src/payments/webhook.py
    POST-->>LLM: Edit applied, but mypy reports line 84 missing await on coroutine
    Note over LLM: Self-heals line 84 immediately without burning a human review cycle
```

### 3. Subagent context isolation: keeping exploration noise out of the main brain

Real multi-file tasks routinely require inspecting 30 files, running 15 greps, and eliminating dead-end modules before touching one line of code. Dumping all of those raw outputs into the main conversation creates two immediate costs:
- Main context bloats by 80,000 noisy tokens, diluting original requirements and invariants;
- Every subsequent edit turn pays prefill cost over 80,000 tokens of stale search debris.

**Subagent context isolation** applies clean divide-and-conquer garbage collection:
- The main orchestrator spawns one (or several parallel) narrowly scoped worker subagents—for example, a read-only Explore subagent holding only `Glob`/`Grep`/`Read`, or an independent diff-review subagent.
- Each subagent works freely inside its **own isolated ephemeral context window**.
- Upon completion, the entire 60,000-token exploration transcript is **discarded**, returning only a 300–800-token structured summary (exact file paths, line ranges, symbol relationships, and edge cases) back to the main agent.

### 4. Context hygiene: Plan Mode, progressive disclosure (`CLAUDE.md`), and compaction

Anthropic's field lessons emphasize that **context hygiene**—far more than clever prompt phrasing—separates reliable coding agents from erratic ones:

1. **Explore -> Plan -> Code -> Commit:** For non-trivial work, begin in read-only **Plan Mode** to inspect dependencies and draft a concise plan or `SPEC.md` for rapid human review before granting write edits.
2. **Short, layered `CLAUDE.md` / `AGENTS.md`:** Keep the root file compact and high-signal—build/test/typecheck commands, hard architectural invariants, and pointers to deeper docs—while placing module-specific instructions in subdirectory files loaded only when the agent enters that subtree.
3. **Avoid "kitchen sink" sessions:** Once Bug A is fixed and you pivot to Feature B, immediately run `/clear` (or start a fresh session) so unrelated stack traces and old file names cannot poison the new task.
4. **Structured compaction:** On genuinely marathon single tasks nearing window limits, clear bulky historical tool outputs first (Tool Result Clearing) and compact early history into a crisp state brief (completed edits, key decisions, active blockers, remaining work) while keeping prefix cacheability healthy.

### 5. Deterministic verification loops: always hand the agent an executable oracle

The single highest-leverage practice is disarmingly concrete: **always give the coding agent a deterministic check it can execute itself**—targeted `pytest` suites, static typecheckers, benchmark assertions, or headless browser screenshots via MCP/Playwright. With an executable oracle, the loop *write failing test -> edit code -> verify green -> lint* self-corrects reliably; without one, the agent ships guesses.

## Walk through one scenario: refactoring a payment webhook safely

Follow a realistic multi-file task (*"Add exponential backoff and an idempotency lock to the payment webhook handler to prevent double crediting"*):

1. **Phase 1: Progressive map + read-only exploration (Plan Mode + Subagent)**
   - The main agent reads a concise 60-line root `CLAUDE.md`, immediately learning the targeted test command (`pytest tests/payments/ -q`), typecheck command (`mypy src/payments/`), and prohibition against editing historical migrations.
   - It delegates discovery to a read-only Explore subagent, which greps across the repo in an isolated window and returns a crisp 25-line map pointing to `webhook_handler.py`, `ledger_service.py`, an existing `redis_lock.py` helper, and three test modules.
   - The main agent proposes a five-step plan; the engineer approves in 30 seconds (*"Proceed, add a failing concurrency test first"*).
2. **Phase 2: TDD edits + instant `PostToolUse` self-healing**
   - Using `Edit`, the agent adds a duplicate-delivery regression test in `tests/payments/test_webhook.py` and runs `Bash("pytest tests/payments/test_webhook.py")` to capture a reproducible failing baseline.
   - After editing `webhook_handler.py` to integrate idempotency locking, the **`PostToolUse` hook fires automatically**, running `ruff check` and `mypy src/payments/webhook_handler.py`, and immediately reports `line 67: coroutine 'acquire_lock' was never awaited`. The agent fixes the missing `await` on the very next step with zero human intervention.
3. **Phase 3: `PreToolUse` blocks a dangerous shortcut**
   - Hitting a local schema mismatch in tests, the agent tries `Bash("rm -f dev.db && alembic downgrade base")`. The **`PreToolUse` hook intercepts before execution** and returns `deny` with clear guidance: *"Do not delete or downgrade DB files; use the ephemeral in-memory test fixture `sqlite:///:memory:`."* The agent pivots cleanly to the test fixture.
4. **Phase 4: Closed-loop verification and clean handoff**
   - Targeted tests and the full `payments` regression suite pass; `git diff --stat` confirms zero stray files or debug statements; the agent hands over a tight diff backed by concrete test output.

## Minimal engineering implementation: deterministic `PreToolUse` & `PostToolUse` hooks

Below is a clean, runnable Python 3.12+ hook script compatible with standard `stdin` JSON event / `stdout` decision hook contracts used by Claude Code and custom agent harnesses:

```python
#!/usr/bin/env python3
"""Deterministic PreToolUse & PostToolUse hook engine for coding agents."""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

# High-risk shell patterns & protected paths (always pair with OS/container sandboxing!)
DENY_BASH_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*f\b"),
        "Blocked destructive 'rm -rf'. Remove only explicit temporary files inside the task workspace.",
    ),
    (
        re.compile(r"\bgit\s+push\s+.*(--force|-f)\b"),
        "Blocked force push. Push normally to a feature branch and open a pull request.",
    ),
    (
        re.compile(r"\balembic\s+downgrade\b"),
        "Blocked database downgrade. Use an ephemeral test database fixture instead.",
    ),
]

PROTECTED_FILE_SEGMENTS = {".env", ".env.production", "id_rsa", "migrations"}


def handle_pre_tool_use(event: dict[str, Any]) -> dict[str, Any]:
    """Intercept risky tool calls before execution with allow / deny / ask decisions."""
    tool_name = str(event.get("tool_name", ""))
    tool_input = event.get("tool_input") or {}

    if tool_name == "Bash":
        command = str(tool_input.get("command", ""))
        for pattern, reason in DENY_BASH_PATTERNS:
            if pattern.search(command):
                return {"permissionDecision": "deny", "reason": reason}

    if tool_name in {"Edit", "Write"}:
        file_path = Path(str(tool_input.get("file_path", "")))
        if any(part in PROTECTED_FILE_SEGMENTS for part in file_path.parts):
            return {
                "permissionDecision": "ask",
                "reason": f"Editing protected path '{file_path}' requires explicit human approval.",
            }

    return {"permissionDecision": "allow"}


def handle_post_tool_use(event: dict[str, Any]) -> dict[str, Any]:
    """Auto-run fast ruff diagnostics right after any Python Edit/Write call."""
    tool_name = str(event.get("tool_name", ""))
    tool_input = event.get("tool_input") or {}
    if tool_name not in {"Edit", "Write"}:
        return {"additionalContext": ""}

    file_path = Path(str(tool_input.get("file_path", "")))
    if file_path.suffix != ".py" or not file_path.exists():
        return {"additionalContext": ""}

    proc = subprocess.run(
        ["ruff", "check", "--no-fix", str(file_path)],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if proc.returncode == 0:
        return {"additionalContext": f"[PostToolUse] ruff passed on {file_path}."}
    return {
        "additionalContext": (
            f"[PostToolUse] ruff found issues in {file_path}; fix before finishing:\n"
            f"{proc.stdout.strip()}"
        )
    }


def main() -> None:
    event = json.loads(sys.stdin.read())
    hook_event = event.get("hook_event_name", "")
    if hook_event == "PreToolUse":
        decision = handle_pre_tool_use(event)
    elif hook_event == "PostToolUse":
        decision = handle_post_tool_use(event)
    else:
        decision = {}
    sys.stdout.write(json.dumps(decision, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
```

Smoke-test the `PreToolUse` gate locally via standard input piping:

```bash
# macOS / Linux (Bash)
printf '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rm -rf ./migrations"}}\n' \
  | python3 hooks/coding_agent_hooks.py
```

```powershell
# Windows (PowerShell)
'{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rm -rf ./migrations"}}' `
  | py hooks\coding_agent_hooks.py
```

## How to read the engineering articles' evidence

Both Anthropic posts are practitioner field reports distilled from intense internal dogfooding and large-scale external adoption rather than controlled academic benchmarks. Extract the durable structural lessons that transfer across models and vendors:

1. **Lean primitives + live environment feedback:** Once base models understand code and terminals deeply, thin composable tools over the live filesystem beat fragile layers of pre-baked abstraction.
2. **Deterministic code owns invariants:** Hooks, linters, typecheckers, tests, and OS permissions—not prompt prose—carry real safety and correctness guarantees.
3. **Attention hygiene is architecture:** Subagent isolation, Plan Mode, concise layered `CLAUDE.md` maps, and proactive `/clear` / compaction all defend the same finite resource.

> [!warning] Evidence boundaries
> - **Regex hooks are NOT a security sandbox.** Against indirect prompt injection, an attacker can bypass a `rm -rf` regex easily via `python3 -c "import shutil; ..."` or Base64 shell wrappers. Use `PreToolUse` to steer **well-intentioned model mistakes** cleanly, and enforce real security boundaries at the **OS/kernel sandbox layer** (containers, microVMs, macOS Seatbelt / Linux seccomp-bpf, egress allowlists, scoped short-lived credentials).
> - **Pure agentic grep hits ceilings on 50M-LOC monorepos.** On repositories from 50K to 2M lines, `Glob` + `Grep` is blazingly fast and exact; on massive enterprise monorepos, scanning raw text repeatedly burns tokens and latency. At that scale, pair live file primitives with **LSP symbol tools** (`go-to-definition`, `find-references`) or indexed code search (e.g., Zoekt / Sourcegraph over MCP).
> - **CLI ergonomics evolve rapidly:** Specific prompt keywords (such as early thinking-budget trigger phrases) evolve into explicit API knobs (`reasoning_effort`, `thinking.budget_tokens`). Reuse the architectural principles, not one release's CLI shortcuts.

## Engineering trade-offs and common failure modes

| Decision / Failure Mode | Surface Symptom | Root Cause | Production Remedy |
| --- | --- | --- | --- |
| **1,500-line monolithic `CLAUDE.md`** | Adding new rules causes older rules to be ignored | Attention dilution and conflicting instructions loaded on every turn | Keep root file concise (core commands, hard boundaries, doc pointers); load subdirectory/domain docs progressively |
| **Treating regex `PreToolUse` as the sole security wall** | Indirect prompt injection bypasses checks via `python -c` or `curl` | Trying to block a Turing-complete shell with string denylists | **Defense in depth:** OS/container/microVM filesystem + egress sandboxing + least-privilege tokens + `PreToolUse` coaching gates |
| **Running five unrelated tasks in one marathon session** | Afternoon edits hallucinate morning symbols or touch unrelated files | Kitchen-sink context rot from stale stack traces and leftover reads | `/clear` strictly between unrelated tasks; hand off big designs via `SPEC.md` into a fresh execution session |
| **No fast runnable verification command** | Agent claims victory while CI fails badly | No deterministic oracle inside the loop | Document targeted single-file test/typecheck commands in `CLAUDE.md` and wire `PostToolUse` / `Stop` hooks |
| **Over-spawning subagents on trivial edits** | One-line fixes take 4x longer and burn extra tokens | System-prompt and summary overhead outweighs isolation benefit | Reserve subagents for **noisy broad search, parallel independent tracks, or fresh-eyes code review** |

## Historical contribution, modern engineering mapping, and neighboring readings

**Claude Code and the Claude Agent SDK distilled the lessons of [[09-swe-agent-agent-computer-interfaces|SWE-agent]] and [[12-harness-engineering-designing-the-agent-environment|Harness Engineering]] into a clean, minimal, repeatable runtime blueprint**—demonstrating that giving an agent a controlled computer (live filesystem + terminal + deterministic hooks + isolated subagents + MCP) is not only the dominant 2025–2026 architecture for coding agents, but increasingly the general-purpose substrate for real knowledge-work agents.

In our v3 curriculum, this reading maps directly into:
- [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]]: building terminal/file primitives, lifecycle hooks, Plan Mode, subagent isolation, LSP integration, and closed test loops.
- [[context-engineering/00-index|Context Engineering]]: progressive disclosure, prompt-cache prefix stability, tool-result clearing, and structured compaction.
- [[agent-skills/00-index|Agent Skills and Procedural Knowledge]]: packaging recurring engineering, debugging, and review SOPs as on-demand, evaluable skill modules.
- [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]]: OS sandboxing, indirect prompt-injection defenses, egress controls, and least privilege.

**Relationship to neighboring readings:** [[09-swe-agent-agent-computer-interfaces|SWE-agent]] proved that model-friendly Agent–Computer Interfaces reshape coding performance; [[11-effective-context-engineering-managing-limited-attention|Effective Context Engineering]] established the finite-attention framework; [[12-harness-engineering-designing-the-agent-environment|Harness Engineering]] focused on organizing repositories, observability, and garbage collection around autonomous agents; Claude Code and the Claude Agent SDK complete the picture from the **agent runtime architecture** perspective—fusing lean computing primitives, deterministic hooks, subagent isolation, and strict context hygiene.

## Check that you can apply the mechanism

### 1. Across most repositories (tens of thousands to a couple million lines of code), why do Claude Code–style agents favor minimal file/search primitives (`Glob` / `Grep` / `Read`) plus agentic search over building a vector code-RAG pipeline first—and at what scale should you augment them with LSP or indexed search?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Why agentic search wins by default:**
1. **Zero index staleness:** The live filesystem is always up to date immediately after any checkout or edit.
2. **Exact structural recall:** Engineering queries overwhelmingly hunt exact symbols, error codes, config keys, and call sites where `Grep` (ripgrep) and `git` commands achieve near-100% precision while dense embeddings miss exact tokens or pull semantically noisy decoys.
3. **Operational simplicity:** No external vector store, sync jobs, or branch-aware ACL indexing to maintain.

**When to augment with LSP or code-search indexes:** On 50M-LOC enterprise monorepos—or during deep type-aware refactors across hundreds of packages—raw text `Grep` burns excessive latency and tokens on common symbol names. Exposing **LSP primitives** (`go-to-definition`, `find-references`, diagnostics) or an indexed code-search server (such as Zoekt over MCP) complements base file primitives cleanly.

</details>

### 2. Contrast three security layers: (a) "Never run destructive commands" in a System Prompt, (b) a `PreToolUse` regex hook, and (c) an OS/container sandbox (Seatbelt / seccomp / microVM). What does each layer catch, and what can bypass it?

<details>
<summary>Show Reference Answer & Explanation</summary>

They form complementary layers of **defense in depth**:
1. **System Prompt (probabilistic guidance):** Expresses rich nuanced intent cheaply, but can be forgotten across long contexts or overridden by indirect prompt injection.
2. **`PreToolUse` hook (deterministic application gate):** Cannot be skipped by the model; ideal for catching **accidental model shortcuts** (deleting migrations, force-pushing, touching `.env`) and feeding immediate remediation hints back into the loop—yet string regexes cannot contain an adversary commanding a Turing-complete Bash shell (e.g., via `python -c` or encoded commands).
3. **OS / container sandbox (kernel hard boundary):** Restricts filesystem mounts, process capabilities, credentials, and network egress at the kernel level so even arbitrary code execution inside the sandbox cannot read host secrets or exfiltrate data.

</details>

### 3. Why is subagent context isolation about much more than parallel speed—and when should you intentionally avoid spawning a subagent?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Why it protects reasoning quality:** Repository investigations generate tens of thousands of tokens of noisy grep hits, dead-end reads, and intermediate traces. Running exploration inside an isolated subagent lets the runtime **garbage-collect the entire noisy trajectory** on exit, handing back only a crisp 20–50-line structured map so the main agent's attention stays laser-focused on accurate editing.

**When NOT to spawn a subagent:**
- Small, localized edits where target files are already known (spawning adds latency and duplicate system-prompt cost);
- Tightly coupled iterative design steps that depend on nuanced shared context hard to hand off in a brief prompt, where splitting causes redundant file rereads and context loss.

</details>

### 4. An engineer keeps one Claude Code session open for four hours—fixing a login bug, investigating a database migration, and now refactoring payments. Suddenly the agent grows sluggish, ignores `CLAUDE.md` testing rules, and accidentally edits a login file. What happened, and what three concrete fixes stop it immediately?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Diagnosis:** Classic **"kitchen sink" context rot**. Tens of thousands of stale tool outputs, traces, and code snippets from the first two unrelated tasks diluted attention on `CLAUDE.md` rules and left login-module symbols polluting active attention during the payments refactor.

**Three immediate fixes:**
1. **Enforce per-task session boundaries:** Run `/clear` (or open a fresh session) whenever switching between unrelated bugs or features.
2. **Hand off via concise artifacts + Plan Mode:** Write exploration conclusions into a short `SPEC.md` or plan document, then execute that plan inside a clean fresh session.
3. **Move recurring checks into `PostToolUse` / `Stop` hooks:** Rely on deterministic hooks—not finite attention—to enforce linting, typechecking, and test execution before task completion.

</details>

## Verified references

1. Anthropic Engineering. *Claude Code: Best practices for agentic coding*. https://www.anthropic.com/engineering/claude-code-best-practices
2. Anthropic Engineering. *Building agents with the Claude Agent SDK*. September 29, 2025. https://www.anthropic.com/engineering/building-agents-with-the-claude-agent-sdk
3. Anthropic Documentation. *Claude Code Overview, Hooks, and Subagents Reference*. https://docs.anthropic.com/en/docs/claude-code/overview

Previous: [[17-a2a-and-ag-ui-interoperability-and-human-agent-protocol-stack|A2A and AG-UI]] · Back to the [[index|landmark reading index]]
