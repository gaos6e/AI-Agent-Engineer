---
title: "Agent Tool Function Design"
tags:
  - AI-Agent-Engineer
  - python
  - tools
  - agent
aliases:
  - Python Agent Tool Contracts
  - Tool Function Design
difficulty: intermediate
estimated_minutes: 55
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/03-并发与交付/10-Agent工具函数设计.md
translation_source_hash: e2217e3aa9dbc63f7cfdc76279353441e6a2e261f7a523cb77663340461d0c4d
translation_route: zh-CN/Python基础/Agent工程路线/03-并发与交付/10-Agent工具函数设计
translation_default_route: zh-CN/Python基础/Agent工程路线/03-并发与交付/10-Agent工具函数设计
---

# Agent Tool Function Design

> [!abstract] Core Mental Model
> - **Never expose broad Swiss-army-knife functions straight to an LLM**: Split generic `manage_files(action, path, content)` into narrow, single-purpose, permission-scoped tools (such as read-only `read_workspace_text`) so authorization, rate limits, and unit tests stay rock-solid.
> - **Hard-separate model-proposed arguments from app-injected trusted context**: Let the model propose `relative_path` or `query`; always inject `workspace`, `user_id`, `tenant_id`, DB connections, and API keys from your trusted runtime outside the tool schema!
> - **Return stable structured `ToolResult` envelopes—never raw Python tracebacks**: Let the agent loop distinguish `ok`, `invalid_input` (model can self-correct), `temporary_failure` (runtime can retry), and `denied` (stop/escalate), while routing full diagnostics to redacted logs.

## Problem and Intuition: How Decorating a Normal Python Function with `@tool` Creates a Vulnerability

Countless quickstart demos celebrate turning any Python function into an agent tool in three lines:

```python
# Disaster pattern: broad scope + trusted tenant_id exposed to LLM + raw exceptions leaked
def run_sql_or_file(path: str, tenant_id: str) -> str:
    return open(path).read()  # Model can pass /etc/passwd or another customer's tenant_id!
```

Wired into a live agent, a single indirect prompt injection hidden inside a support ticket effortlessly:
1. Tricks the model into passing a competitor's `tenant_id` for cross-tenant exfiltration;
2. Tricks it into passing `../../.env` to dump host credentials;
3. Triggers an unhandled exception whose raw traceback exposes connection strings and internal paths straight back to the model—which helpfully repeats them to the user!

Production agent tools are **tightly scoped, contract-guarded Python execution boundaries**.

## Architecture and Mechanism: Guarded Tool Execution Pipeline

```mermaid
flowchart LR
    PROP["LLM Tool Call Proposal (Business args only)"] --> S1["1. Runtime Schema Check (types / bounds / enums / non-bool ints)"]
    S1 --> S2["2. Bind App-Injected Trusted Context (Workspace / Caller ACL / Idempotency Key)"]
    S2 --> S3["3. Business Rules & HITL Gate (Read-only passes / Writes require approval)"]
    S3 --> S4["4. Narrow Python Adapter Execution (Timeout / byte cap / semaphore)"]
    S4 --> S5["5. Wrap in Stable ToolResult (Typed status + concise safe message)"]
    S5 --> LOG["Redacted Audit Log (trace_id / operation_id; zero secrets or raw dumps)"]
```

### Six-Question Pre-Implementation Checklist

1. **Is the scope narrow?** Are read and write operations split into separate tools?
2. **Where is the parameter boundary?** Which arguments come from the model, and which are injected privately by the trusted host?
3. **Where are the resource caps?** Max bytes returned, max list items, per-call timeout?
4. **What are side-effect & idempotency semantics?** Is re-running safe? Do writes mandate an `idempotency_key`?
5. **How are errors classified?** Which errors allow model self-correction vs. runtime retry vs. immediate halt/escalation?
6. **Can it be tested 100% offline?** Can unit tests verify happy, traversal, oversized, and denied paths in milliseconds with zero live LLM or network?

## Engineering Practice: Production-Grade Narrow Tool Template

This Python 3.12+ read-only workspace reader enforces **trusted context injection + traversal containment + byte limits + stable `ToolResult` envelopes**:

```python
from __future__ import annotations
from dataclasses import dataclass
from pathlib import Path
from typing import Generic, Literal, TypeVar

T = TypeVar("T")
ToolStatus = Literal["ok", "invalid_input", "temporary_failure", "denied"]


@dataclass(frozen=True, slots=True)
class ToolResult(Generic[T]):
    """Stable tool response envelope signaling clear next actions to the agent runtime."""
    status: ToolStatus
    operation_id: str
    data: T | None = None
    safe_message: str | None = None
    retryable: bool = False


@dataclass(frozen=True, slots=True)
class TrustedToolContext:
    """Injected by authenticated application runtime; NEVER exposed in the LLM tool schema."""
    workspace: Path
    caller_id: str
    operation_id: str
    max_read_bytes: int = 65_536


@dataclass(frozen=True, slots=True)
class ReadTextData:
    relative_path: str
    content: str
    size_bytes: int


def read_workspace_text(
    relative_path: str,
    *,
    ctx: TrustedToolContext,
) -> ToolResult[ReadTextData]:
    """
    Narrow read-only tool: reads one UTF-8 regular file inside the trusted workspace.
    Model supplies relative_path only; workspace and max_read_bytes stay locked inside ctx.
    """
    if not isinstance(relative_path, str) or not relative_path.strip():
        return ToolResult("invalid_input", ctx.operation_id, safe_message="relative_path must be a non-empty string")
    if Path(relative_path).is_absolute():
        return ToolResult("denied", ctx.operation_id, safe_message="Absolute paths are forbidden")

    try:
        root = ctx.workspace.resolve(strict=True)
        candidate = (root / relative_path).resolve(strict=True)
    except FileNotFoundError:
        return ToolResult("invalid_input", ctx.operation_id, safe_message="Requested file does not exist")
    except OSError:
        return ToolResult("temporary_failure", ctx.operation_id, safe_message="Filesystem temporarily unavailable", retryable=True)

    try:
        candidate.relative_to(root)
    except ValueError:
        return ToolResult("denied", ctx.operation_id, safe_message="Path escapes allowed workspace")

    if not candidate.is_file():
        return ToolResult("invalid_input", ctx.operation_id, safe_message="Target must be a regular file")

    size = candidate.stat().st_size
    if size > ctx.max_read_bytes:
        return ToolResult(
            "invalid_input",
            ctx.operation_id,
            safe_message=f"File size {size} bytes exceeds read limit of {ctx.max_read_bytes} bytes",
        )

    try:
        content = candidate.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        return ToolResult("invalid_input", ctx.operation_id, safe_message="File is not valid UTF-8 text")

    return ToolResult(
        status="ok",
        operation_id=ctx.operation_id,
        data=ReadTextData(
            relative_path=candidate.relative_to(root).as_posix(),
            content=content,
            size_bytes=size,
        ),
    )
```

> [!warning] User-Space Python Path Checks ≠ OS Security Sandbox
> `resolve()` + `relative_to()` reliably stops routine path traversal and symlink escapes, but high-threat workloads still face **TOCTOU races**, device files, and Windows reparse points. Whenever an agent executes untrusted code or browsers, add container or microVM sandboxing (see [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]]).

### Seven-Dimension Offline Tool Test Matrix

| Dimension | Required Unit Assertions |
| --- | --- |
| **Valid Bounds** | Minimal file, UTF-8 multilingual/emoji text, exact `max_read_bytes` boundary |
| **Invalid Input** | Empty string, whitespace, missing file, directory target, non-UTF-8 binary |
| **Traversal & AuthZ** | Absolute path, `../secret.txt`, symlink escaping root, missing caller scope |
| **Resource Caps** | `max_read_bytes + 1` rejected cleanly before loading payload into RAM |
| **Transient Faults** | Simulated I/O glitch yields `status="temporary_failure", retryable=True` |
| **Idempotency** | Write tool invoked twice with the same `idempotency_key` creates one record |
| **Safe Telemetry** | `safe_message` contains zero host paths, secrets, or Python tracebacks |

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Production Hazard | Better Engineering Practice |
| --- | --- | --- |
| "Put `user_id` in the tool schema so the LLM fills it from chat" | Prompt injection trivially flips `user_id=admin` for cross-user breach | Always inject identity and tenant inside `TrustedToolContext` outside the schema |
| "Return `traceback.format_exc()` to the LLM so it can debug" | Leaks host paths, SQL queries, and secrets while burning context tokens | Route tracebacks to redacted logs tagged with `operation_id`; return concise `safe_message` |
| "One generic `execute_action(op, args)` tool for everything" | High argument error rates and impossible fine-grained write approvals | Design small, narrow tools with clear enums and explicit read/write split |
| "Strong typing + JSON Schema replaces runtime business checks" | Schemas check shape only—not ownership, file size, or duplicate writes | Chain Schema + ACL + Resource Caps + Business Invariants before executing |

## Practice and Self-Check

Hands-on drill: (1) Write 6 temporary-directory unit tests for `read_workspace_text` (valid, empty, absolute path, `../` escape, oversized, non-UTF-8); (2) design the split between `TrustedToolContext` and model-supplied parameters for a `create_support_ticket` write tool, including idempotency and human approval triggers.

1. Why must `workspace`, `tenant_id`, and database connections live inside `TrustedToolContext` injected by host code rather than appearing in the LLM-facing tool schema?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Every field exposed in the tool schema is an **untrusted attack surface** controllable by hallucinations or indirect prompt injections.
- Binding environment roots and caller identity strictly inside host-injected `TrustedToolContext` ensures that even a completely hijacked model physically cannot pivot to another tenant or escape its workspace.
</details>

2. How does distinguishing `invalid_input`, `temporary_failure`, and `denied` inside `ToolResult` improve an agent runtime loop?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **`invalid_input`**: signals a fixable model argument mistake (bad filename or format), letting the model self-correct within its step budget;
- **`temporary_failure` (`retryable=True`)**: signals a transient upstream outage that runtime middleware can retry with backoff without wasting an extra LLM call;
- **`denied`**: signals an authorization or policy boundary violation—the runtime should log a security event and halt or escalate rather than letting the model probe repeatedly.
</details>

3. Why shouldn't raw Python tracebacks be handed directly back to an LLM as tool error output?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Raw tracebacks leak internal directory paths, library versions, SQL snippets, and occasionally local secrets, while flooding the context window with noisy stack frames that degrade next-step reasoning. Log full traces securely keyed by `operation_id`, and return a short actionable `safe_message`.
</details>

4. Why is a narrow `read_workspace_text` (read-only, 64 KiB cap, workspace-relative) superior to a catch-all `file_manager(op, path, data)` for both models and security teams?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **For models (ACI clarity)**: fewer parameters and unambiguous intent slash malformed tool-call rates;
- **For security & testing**: read and write capabilities stay physically decoupled—reads can execute freely while writes sit behind explicit approvals and idempotency checks, and offline boundary testing becomes straightforward.
</details>

## Next Steps and Related Courses

- Master tool schemas, Agent-Computer Interfaces (ACI), and MCP in [[tool-calling/00-index|Tool Calling and ACI Tool Design]] and [[mcp/00-index|Model Context Protocol (MCP 2026)]].
- Add OS/microVM isolation in [[environment-agents-and-sandboxes/00-index|Environment Agents, Sandboxes, and Computer Use]].
- Integrate tools into full runtime loops in [[agent-core/00-index|Agent Core Runtime]].
- Ready to put all 10 lessons together? Build [[python-fundamentals/engineering-route/04-project-and-self-assessment/11-project-reliable-task-queue|11 Project: Reliable Task Queue]]!

## References

- [Python `pathlib` Documentation](https://docs.python.org/3/library/pathlib.html)
- [OWASP: Path Traversal](https://owasp.org/www-community/attacks/Path_Traversal)
- [Anthropic: Writing Effective Tools for Agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
- [NIST: Generative AI Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
