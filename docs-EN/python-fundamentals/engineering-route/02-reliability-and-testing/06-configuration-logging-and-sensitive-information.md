---
title: "Configuration, Logging, and Sensitive Information"
tags:
  - AI-Agent-Engineer
  - python
  - observability
  - security
aliases:
  - Python Config and Logging
  - Python Secret Hygiene
difficulty: beginner
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Python基础/Agent工程路线/02-可靠性与测试/06-配置日志与敏感信息.md
translation_source_hash: 3b9e1be9dcad79618ff44ebcd1fde134495d4b9817a339bc042717027a1f07e7
translation_route: zh-CN/Python基础/Agent工程路线/02-可靠性与测试/06-配置日志与敏感信息
translation_default_route: zh-CN/Python基础/Agent工程路线/02-可靠性与测试/06-配置日志与敏感信息
---

# Configuration, Logging, and Sensitive Information

> [!abstract] Core Mental Model
> - **Validate configuration once at startup (Fail Fast)**: Separate environment knobs (timeouts, concurrency caps, endpoints, secrets) from code and parse them into an immutable `Settings` object at boot—fail at second zero rather than at 3:00 AM.
> - **Keep `stdout` pure for machine results and route diagnostic logs to `stderr`/Logger**: Never drop ad-hoc `print("debug...")` statements into a JSON CLI.
> - **Redact logs via field allowlists, never fragile regex scrubbing**: Keep API keys, auth headers, full user prompts, and PII out of logs by default; once a secret enters Git history, `.gitignore` cannot save you—revoke and rotate it immediately.

## Problem and Intuition: How One Casual `logger.info(request)` Triggered a Sev-0 Security Incident

Debugging an intermittent HTTP 422 on an LLM tool call, an engineer added `logger.info("request=%s", vars(req))` to production—dumping full HTTP headers and raw uploaded customer contracts into the company log aggregator.

Forty-eight hours later, security paged the team on a Sev-0 incident:
1. Hundreds of engineers and analysts could query plaintext `Authorization: Bearer ...` keys alongside customer tax IDs and bank numbers;
2. Meanwhile, a companion CLI printed `"Loaded config OK"` to `stdout`, breaking every downstream `my-tool tasks.json | jq .total` pipeline;
3. Elsewhere, a developer accidentally committed `.env` to a public repo, added `.env` to `.gitignore` in the next commit assuming it fixed the leak, and watched automated bots drain the API quota within three minutes using the prior commit.

Disciplined config boundaries, channel separation, and allowlist logging keep agent backends both observable and breach-free.

## Architecture and Mechanism: Configuration Precedence and Four Observability Channels

### 1. Explicit Configuration Precedence

Separate environment configuration ("how this binary runs here") from per-request business inputs ("what this call processes") using one clear override hierarchy:

`Safe Code Defaults  <  Non-Secret Config File  <  Env Vars / Secret Manager  <  Explicit CLI Flags`

### 2. Keeping Results, Logs, Metrics, and Traces Strictly Separate

| Channel | Consumer | What Belongs Here | Never Include |
| --- | --- | --- | --- |
| **User Output (`stdout` / HTTP Body)** | Downstream scripts or end users | Stable structured payload or actionable message | Debug `print`s, raw tracebacks, internal paths |
| **Diagnostic Logs (`stderr` / Logger)** | On-call engineers & log search | Timestamp, level, event name, `trace_id`, latency, error code | API keys, cookies, raw prompts/contracts, PII |
| **Metrics** | Alerts & SLO dashboards | Aggregatable counters and histograms (error rate, P95, tokens) | High-cardinality random IDs (`user_id`, `trace_id`) |
| **Distributed Traces** | Latency & multi-step root-cause analysis | Causal spans across tools, cache hits, release version tags | Unredacted sensitive payloads |

> [!tip] `trace_id` vs. `idempotency_key`
> A `trace_id` stitches together logs and spans across one operational call chain for observability; an `idempotency_key` tells a server that two requests represent the exact same business intent so writes execute only once. Use opaque random UUIDs/ULIDs for both—never raw emails or personal identifiers.

## Engineering Practice: Fail-Fast Config Loader and Allowlist-Only Structured Logging

A reusable Python 3.12+ pattern for validated startup settings and safe diagnostic logging:

```python
import logging
import os
from collections.abc import Mapping
from dataclasses import dataclass, field


class ConfigError(ValueError):
    """Raised when startup configuration is missing or out of bounds."""


@dataclass(frozen=True, slots=True)
class Settings:
    request_timeout_seconds: float
    max_concurrency: int
    # repr=False cuts accidental print exposure, yet is NOT a security boundary on its own
    api_key: str = field(repr=False)


def load_settings(environ: Mapping[str, str] | None = None) -> Settings:
    """Accept an injectable mapping so tests never mutate real os.environ."""
    source = os.environ if environ is None else environ
    api_key = source.get("AGENT_API_KEY", "").strip()
    if not api_key:
        raise ConfigError("Missing required environment variable: AGENT_API_KEY")

    try:
        timeout = float(source.get("REQUEST_TIMEOUT_SECONDS", "20"))
        concurrency = int(source.get("MAX_CONCURRENCY", "4"))
    except ValueError as exc:
        raise ConfigError("REQUEST_TIMEOUT_SECONDS and MAX_CONCURRENCY must be numeric") from exc

    if not 0 < timeout <= 120:
        raise ConfigError("REQUEST_TIMEOUT_SECONDS must be in (0, 120]")
    if not 1 <= concurrency <= 32:
        raise ConfigError("MAX_CONCURRENCY must be in [1, 32]")

    return Settings(
        request_timeout_seconds=timeout,
        max_concurrency=concurrency,
        api_key=api_key,
    )


# Allowlist non-sensitive diagnostic fields so newly added secret keys never leak by default
ALLOWED_LOG_FIELDS = frozenset({"trace_id", "event", "stage", "attempt", "duration_ms", "error_code"})


def sanitize_log_context(raw: Mapping[str, object]) -> dict[str, object]:
    """Fail-closed allowlist beats fragile regex scrubbing on nested or new fields."""
    return {k: v for k, v in raw.items() if k in ALLOWED_LOG_FIELDS}


logger = logging.getLogger(__name__)


def log_tool_outcome(context: Mapping[str, object]) -> None:
    safe = sanitize_log_context(context)
    # Lazy % formatting avoids string building when INFO logging is disabled
    logger.info("tool_event fields=%s", safe)
```

### Library vs. Application Logging Rule

- **Reusable library modules**: Call `logger = logging.getLogger(__name__)` and emit events, but **never call `logging.basicConfig()`** or attach global handlers—leave handler and level decisions to the host application.
- **Application entry point (`cli.py` / `main.py`)**: Configure handlers once, directing diagnostic logs to `sys.stderr` so `sys.stdout` stays clean JSON.

### `.env.example` and Local Secret Injection

Commit only placeholder templates in `.env.example`:

```dotenv
AGENT_API_KEY=YOUR_API_KEY
REQUEST_TIMEOUT_SECONDS=20
MAX_CONCURRENCY=4
```

Inject secrets ephemerally in your shell during local development:

```bash
# macOS / Linux (Bash)
export AGENT_API_KEY="YOUR_API_KEY"
export REQUEST_TIMEOUT_SECONDS="15"
python3 -m my_agent.cli --help
```

```powershell
# Windows (PowerShell 7)
$env:AGENT_API_KEY = "YOUR_API_KEY"
$env:REQUEST_TIMEOUT_SECONDS = "15"
python -m my_agent.cli --help
```

> [!danger] Exact Response Order If a Real Secret Enters Git
> 1. **Revoke and rotate the credential immediately** in the provider console (assume compromise the second it was pushed);
> 2. Audit provider billing and access logs for unauthorized usage;
> 3. Under team approval, purge history, add `.env` to `.gitignore`, and enable pre-commit secret scanning. Adding a follow-up commit that deletes the line does **not** remove the exposed secret from Git history!

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Security / Ops Impact | Better Engineering Practice |
| --- | --- | --- |
| "`repr=False` makes the secret safe everywhere" | Code can still read `.api_key` or serialize via `asdict()` into logs | Enforce allowlists at every log/telemetry boundary and use KMS/Vault in prod |
| "Regex-replace `password=` with `***` in log strings" | Nested JSON, base64 tokens, or newly named fields slip straight through | Use structured **allowlists** so unknown fields are omitted by default |
| "Call `logger.exception()` at every layer before re-raising" | Prints the same traceback five times, spiking alert noise and storage cost | Log stack traces once at the top boundary that owns error translation |
| "Use `print()` for debugging in services and CLIs" | Drops timestamps/levels and corrupts `stdout` JSON pipelines | Log diagnostics via `logging` to `stderr`; reserve `stdout` for results |

## Practice and Self-Check

Hands-on drill: (1) Write 4 unit tests for `load_settings()` (valid, missing key, non-numeric timeout, out-of-range concurrency) passing plain dicts without touching `os.environ`; (2) test `sanitize_log_context()` with unexpected keys like `credit_card` and `raw_prompt` to prove they never leak.

1. Why accept an optional `environ: Mapping[str, str] | None = None` parameter in `load_settings()` rather than hard-coding `os.environ` directly?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Production callers omit it and read real `os.environ`, while unit tests pass isolated fake dicts (`load_settings({"AGENT_API_KEY": "dummy", "MAX_CONCURRENCY": "8"})`) without mutating process-wide environment variables or causing flaky parallel tests.
</details>

2. Why is a structured field **allowlist** far more reliable than regex-based denylist redaction for preventing secret leaks in logs?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Denylists fail open: any newly added sensitive field (`x_session_token`), alternate encoding, or nested structure slips right past regex patterns.
- Allowlists fail closed: only explicitly reviewed non-sensitive diagnostic fields (`trace_id`, `duration_ms`, `error_code`) are ever emitted, so unexpected fields are dropped automatically.
</details>

3. Why must CLI diagnostic logs go to `stderr` rather than `stdout`?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Shell pipelines (`tool input.json | jq .total` or `tool input.json > report.json`) assume `stdout` contains pure machine-parseable output. Mixing status messages into `stdout` breaks automation, whereas routing diagnostics to `stderr` preserves both machine parsing and human visibility.
</details>

4. A teammate accidentally pushes a real API key in `.env`, then deletes the file, adds `.env` to `.gitignore`, and pushes a second commit. Is the key safe now? Why?
<details>
<summary>Show Reference Answer & Explanation</summary>

- **No—treat it as completely compromised.** `.gitignore` only ignores future untracked files; the earlier commit still holds the plaintext key in Git history and any clone or automated scraper may already have copied it.
- The mandatory first step is **immediate revocation and rotation** at the provider, followed by billing/access audit, history cleanup, and secret-scanning hooks.
</details>

## Next Steps and Related Courses

- Instrument OpenTelemetry GenAI semantic conventions and live alerting in [[observability-and-monitoring/00-index|Observability, OTel GenAI Tracing, and Monitoring]].
- Harden enterprise secret hygiene and PII governance in [[ai-safety/00-index|Agent Security, Red-Teaming, and Defense in Depth]] and [[privacy-and-governance/00-index|Privacy Engineering, Compliance, and AI Governance]].
- Continue to [[python-fundamentals/engineering-route/02-reliability-and-testing/07-unit-testing-mocks-and-regression|07 Unit Testing, Mocks, and Regression]] to lock every contract behind instant offline tests.

## References

- [Python `logging` Documentation](https://docs.python.org/3/library/logging.html)
- [Python `logging` HOWTO — Configuring Logging for a Library](https://docs.python.org/3/howto/logging.html#configuring-logging-for-a-library)
- [OWASP: Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
- [OWASP: Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)
