---
title: "Environment, Dependencies, and Secret Management"
tags:
  - llm-api
  - python
  - secrets
  - devops
aliases:
  - LLM Development Environment
difficulty: beginner
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - Python 3.12 venv and packaging documentation
  - Official OpenAI, Anthropic, and Google Gen AI Python SDK documentation
  - OpenAI and Anthropic Workload Identity Federation documentation
  - Ollama and vLLM local OpenAI-compatible server documentation
lang: en
translation_key: LLM API集成/01-环境、依赖与密钥管理.md
translation_source_hash: 0d6614544e6228f0638715d9dcd7c8ba219869e56e6c20f482a50cc0c17786ea
translation_route: zh-CN/LLM-API集成/01-环境、依赖与密钥管理
translation_default_route: zh-CN/LLM-API集成/01-环境、依赖与密钥管理
---

# Environment, Dependencies, and Secret Management

> [!abstract] Core Mental Model
> - **Dependency drift is protocol drift**: LLM SDKs ship fast. An unpinned `pip install openai` can quietly change default timeouts, default retry counts, or typed streaming events between builds. Without lockfiles and regression suites, production stability depends on luck.
> - **Secrets flow strictly one way across the runtime boundary**: environment variables, cloud secret managers, or short-lived workload identity tokens inject credentials into memory; source code, Git history, frontend bundles, stack traces, and debug logs must remain completely blind to secret values.
> - **Treat LLM clients like database connection pools**: validate non-secret config and secret presence at startup, reuse a long-lived client across requests, and close pools cleanly on shutdown or stream cancellation—never instantiate a fresh client per HTTP request.

## Problem & Intuition: Why "Install the SDK and Paste a Key" Fails Fast

Most developers start with an LLM API by running `pip install openai` globally, dropping an API key into an unignored `.env` file, and creating `client = OpenAI(api_key=...)` inside every FastAPI route handler.

Under real team traffic, that shortcut triggers three recurring incidents:

1. **Friday-night silent upgrade breakage**: a CI rebuild pulls a newer minor SDK release whose streaming event schema or default endpoint changed. Production fails while local laptops running last month's wheel cannot reproduce it.
2. **Credential leaks and unintended exposure**: a developer leaves a personal key in a Jupyter Notebook output, or an APM agent captures `os.environ` alongside a stack trace. Worse, shipping a static key into a browser or mobile app almost guarantees automated abuse within minutes.
3. **Socket and file-descriptor exhaustion**: instantiating a fresh SDK client on every request discards HTTP keep-alive pools, adds 100–300 ms of repeated DNS/TLS handshakes, and leaks open sockets under load.

## Architecture & Mechanism: Secret Boundaries, Config Layers, and Client Lifecycle

Separating configuration, secrets, and connection lifecycle establishes the foundation for every reliability guarantee in later lessons:

```mermaid
flowchart LR
    subgraph Secrets["Controlled Secret Boundary (Never in Git or Logs)"]
        SM["Secret Manager / KMS"]
        WIF["Cloud OIDC / WIF Short-Lived Token"]
        ENV["Ephemeral Local Shell Env"]
    end

    subgraph Config["Non-Secret Config (Version-Controlled)"]
        CFG["model_profile / base_url / timeouts / max_retries"]
    end

    SM --> BOOT["Startup Validation (Fail Fast, Presence-Only Logs)"]
    WIF --> BOOT
    ENV --> BOOT
    CFG --> BOOT

    BOOT --> POOL["Long-Lived Provider Client (Shared HTTP/2 Pool)"]
    POOL --> CLOUD["Cloud Providers (OpenAI / Anthropic / Gemini)"]
    POOL --> LOCAL["OpenAI-Compatible Gateways (vLLM / Ollama / LiteLLM)"]
    BOOT -. "Offline tests read zero secrets" .-> TEST["Offline Mock / Fixture Tests"]
```

### 1. Three-Tier Configuration Split

| Config Tier | Examples | Where It Lives | Allowed in Logs? |
| --- | --- | --- | --- |
| **Non-secret config** | `model_profile`, logical route alias, timeouts, retry cap, gateway `base_url` | Version-controlled files (YAML/JSON/code) | Yes (required for auditability) |
| **Secrets** | API keys, WIF short-lived access tokens, internal gateway bearer tokens | Secret manager / OIDC exchange / ephemeral shell session | **Never** (log only `is_configured: true`) |
| **Dynamic operational facts** | Pricing tables, account rate quotas, model deprecation dates, regional availability | Official docs, admin APIs, or versioned pricing snapshots | Yes, tagged with version/date |

### 2. Credential Entry Points Across Major Providers & Local Gateways (Dec 2026 Baseline)

| Provider / Gateway | Official Python Package | Standard Credential Env Var | Modern Authentication Evolution |
| --- | --- | --- | --- |
| **OpenAI** | `openai` | `OPENAI_API_KEY` | Project-scoped API keys plus **Workload Identity Federation (WIF)** short-lived tokens (K8s SA / Azure MI / GCP ID Token) |
| **Anthropic** | `anthropic` | `ANTHROPIC_API_KEY` | Workspace-scoped API keys plus cloud WIF; isolate dev/staging/prod spend via separate workspaces |
| **Google Gemini** | `google-genai` | `GEMINI_API_KEY` or `GOOGLE_API_KEY` | Google completed migration to **Auth keys** in 2026 (legacy Standard keys are retired); cloud workloads should prefer Vertex AI IAM |
| **Local / Self-Hosted Gateways (Ollama / vLLM / LiteLLM)** | Reuse `openai` SDK with `base_url` | `LOCAL_LLM_API_KEY` or gateway-issued token | Ollama skips auth on localhost by default, but any networked deployment must sit behind an authenticated reverse proxy—never bind unauthenticated to `0.0.0.0` |

> [!warning] The Dual-Variable Trap in `google-genai`
> When both `GOOGLE_API_KEY` and `GEMINI_API_KEY` are set, `google-genai` prefers `GOOGLE_API_KEY`. Standardize on a single variable in your config loader and fail fast if both are populated with conflicting values—otherwise a forgotten shell export can silently route staging traffic to production billing.

## Concrete Engineering Practice: Cross-Platform Setup and Before/After Code

### Cross-Platform Environment Setup and Dependency Pinning

Keep lab projects outside your documentation repository so `.venv` and cache artifacts are never accidentally committed. Below are clean Python 3.12+ commands for both **Bash (macOS/Linux)** and **PowerShell (Windows)** (once comfortable with `venv + pip`, you can adopt `uv venv && uv lock` for faster deterministic locking while keeping the exact same isolation boundaries):

**Bash (macOS / Linux):**

```bash
LAB_DIR="$HOME/projects/llm-api-lab"
mkdir -p "$LAB_DIR"
cd "$LAB_DIR"
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip

# Install bounded ranges and immediately freeze exact versions to prevent CI drift
python -m pip install "openai>=2.0,<3.0" "anthropic>=0.40,<1.0" "google-genai>=1.0,<3.0" "pydantic>=2.10,<3.0"
python -m pip freeze > requirements.lock.txt

# Session-only placeholder credential (inject real secrets via a secret manager)
export OPENAI_API_KEY="YOUR_API_KEY"
export OPENAI_MODEL="gpt-5.4-mini"
```

**PowerShell (Windows):**

```powershell
$lab = Join-Path $HOME "projects\llm-api-lab"
New-Item -ItemType Directory -Path $lab -Force | Out-Null
Set-Location $lab
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip

# Install bounded ranges and immediately freeze exact versions to prevent CI drift
python -m pip install "openai>=2.0,<3.0" "anthropic>=0.40,<1.0" "google-genai>=1.0,<3.0" "pydantic>=2.10,<3.0"
python -m pip freeze | Set-Content -Encoding utf8 requirements.lock.txt

# Session-only placeholder credential (inject real secrets via a secret manager)
$env:OPENAI_API_KEY = "YOUR_API_KEY"
$env:OPENAI_MODEL = "gpt-5.4-mini"
```

### Before vs. After: Turning a Quickstart Script into an Auditable Startup Boundary

**Before (Anti-pattern: per-request client creation, implicit env lookup, secret-prefix logging):**

```python
import os
from openai import OpenAI

def summarize_naive(text: str) -> str:
    # Bug 1: Rebuilds connection pool per request, adding TLS latency and leaking sockets
    # Bug 2: Logs part of the credential—never print secret prefixes or raw env values
    api_key = os.getenv("OPENAI_API_KEY", "")
    print(f"[DEBUG] using key prefix={api_key[:8]}...")
    client = OpenAI(api_key=api_key)
    resp = client.responses.create(model="gpt-5.4-mini", input=text)
    return resp.output_text
```

**After (Production pattern: startup validation + explicit pool lifecycle + cloud/local gateway parity):**

```python
from __future__ import annotations

from contextlib import asynccontextmanager
from dataclasses import dataclass
import os
from typing import AsyncIterator

import httpx
from openai import AsyncOpenAI


@dataclass(frozen=True, slots=True)
class ProviderConfig:
    provider_name: str
    model_id: str
    base_url: str | None
    connect_timeout_s: float = 5.0
    read_timeout_s: float = 45.0
    max_sdk_retries: int = 0  # Let the application layer own the single retry budget

    def public_summary(self) -> dict[str, object]:
        """Expose only non-secret fields safe for startup logs and telemetry."""
        return {
            "provider_name": self.provider_name,
            "model_id": self.model_id,
            "base_url": self.base_url or "default",
            "connect_timeout_s": self.connect_timeout_s,
            "read_timeout_s": self.read_timeout_s,
            "max_sdk_retries": self.max_sdk_retries,
        }


def load_secret_from_env(env_name: str) -> str:
    """Read a credential and fail fast if missing or still set to a placeholder."""
    value = os.environ.get(env_name, "").strip()
    if not value or value == "YOUR_API_KEY":
        raise RuntimeError(f"Missing or placeholder secret in environment variable: {env_name}")
    return value


@asynccontextmanager
async def create_llm_client(config: ProviderConfig, secret_env: str) -> AsyncIterator[AsyncOpenAI]:
    """Share one pooled client across the app lifecycle and close sockets deterministically."""
    api_key = load_secret_from_env(secret_env)
    timeout = httpx.Timeout(
        connect=config.connect_timeout_s,
        read=config.read_timeout_s,
        write=10.0,
        pool=5.0,
    )
    client = AsyncOpenAI(
        api_key=api_key,
        base_url=config.base_url,
        timeout=timeout,
        max_retries=config.max_sdk_retries,
    )
    try:
        yield client
    finally:
        await client.close()
```

Switching to a self-hosted vLLM or Ollama gateway requires zero business-logic edits—simply pass `ProviderConfig(provider_name="local-vllm", model_id="Qwen/Qwen3-32B", base_url="http://127.0.0.1:8000/v1")` with a dedicated gateway token variable (e.g., `VLLM_GATEWAY_TOKEN`). Equally critical: **offline unit tests must never call `load_secret_from_env()`**; inject fake transports for offline tests and gate live integration suites behind an explicit flag (such as `RUN_LIVE_LLM_TESTS=1`) and a low-budget test credential.

## Engineering Tradeoffs & Common Pitfalls

| Dimension | Static Long-Lived API Key | Workload Identity Federation (WIF) | Centralized Internal LLM Gateway |
| --- | --- | --- | --- |
| **Setup complexity** | Low (ideal for local labs and small services) | Medium–high (requires cloud OIDC & role mapping) | Medium (requires running a highly available proxy) |
| **Leak blast radius** | High (valid until manually revoked and rotated) | Low (short-lived tokens bound to a specific workload) | Low (apps hold scoped virtual keys; real keys stay in gateway) |
| **Multi-team chargeback** | Manual project/workspace key provisioning | Automatic attribution per service account | Strong (native per-tenant quotas, budgets, and routing) |
| **Best fit** | Prototypes and single-service isolated environments | Kubernetes, serverless, and CI production workloads | Multi-team organizations running multiple providers |

**Common Production Pitfalls**:
- **Adding `.gitignore` after a leak is not remediation**: if a real key ever touched Git history, **revoke and rotate it immediately** in the provider console. Rewriting local Git commits cannot undo credentials already pushed or cached.
- **APM and proxy header capture**: error trackers (Sentry, Datadog) and HTTP tracing middleware often capture request headers or local variables by default. Explicitly scrub `authorization`, `x-api-key`, and `x-goog-api-key` before going live.
- **Sharing an `AsyncClient` across event loops**: reusing one `AsyncOpenAI` instance across different `asyncio` event loops (a common pitfall in pytest suites or threaded workers) leads to `Event loop is closed` errors or stalled connection pools.

## Self-Check Exercises

1. **Why should offline unit tests and documentation CI never validate `OPENAI_API_KEY` at module import time?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Validating credentials at import time forces every CI runner—even jobs that only run mock tests, linters, or doc builds—to hold real or dummy keys. That violates least privilege and trains engineers to plant fake strings that weaken real startup checks. Instead, defer credential loading to the live adapter factory executed only on real startup paths, and inject mock transports in offline tests.
   </details>

2. **What happens if a staging container sets `GEMINI_API_KEY` to a staging key while inheriting an old `GOOGLE_API_KEY` pointing to production? How do you prevent it?**
   <details><summary>Show Reference Answer & Explanation</summary>
   `google-genai` gives precedence to `GOOGLE_API_KEY` whenever both variables exist, silently routing staging traffic to production quotas and billing. Prevent this by checking both variables explicitly in your configuration loader and failing fast whenever conflicting variables are populated, while standardizing on one variable across all deployment templates.
   </details>

3. **Your team runs 20 agent microservices on Kubernetes. Why is moving from static K8s Secrets to WIF or an internal LLM gateway worth the engineering effort?**
   <details><summary>Show Reference Answer & Explanation</summary>
   Static keys stay valid until someone notices a leak and coordinates rotation across all 20 deployments. WIF exchanges short-lived Kubernetes ServiceAccount OIDC tokens for scoped provider access tokens so no static secret ever lands on disk. An internal LLM gateway goes further by confining real provider keys to one hardened service while enforcing per-service rate limits, spend caps, and redacted audit logs.
   </details>

4. **Your error tracker automatically captures local variables on unhandled exceptions. How do you ensure `api_key` never appears in crash reports?**
   <details><summary>Show Reference Answer & Explanation</summary>
   First, never store raw keys as plain strings on dataclasses or config objects whose `repr()` might be logged—wrap secrets in a `SecretStr` helper whose `__repr__` and `__str__` always emit `"***"`. Second, keep raw credential reads inside a tiny client-factory scope rather than threading keys through business-logic frames. Third, configure a `before_send` scrubber in your APM SDK to strip `Authorization`, `x-api-key`, `x-goog-api-key`, and secret-like keys.
   </details>

## Next Step

Continue to [[llm-api-integration/02-http-sdks-and-request-lifecycle|HTTP, SDKs, and the Request Lifecycle]] to trace all seven stages of a production call and eliminate multiplicative retry storms.

## Verified References

- [Python: venv — Creation of virtual environments](https://docs.python.org/3/library/venv.html)
- [Python Packaging User Guide: Installing packages](https://packaging.python.org/en/latest/tutorials/installing-packages/)
- [OpenAI: official Python SDK](https://github.com/openai/openai-python) & [Workload Identity Federation](https://developers.openai.com/api/docs/guides/workload-identity-federation)
- [Anthropic: Python SDK](https://github.com/anthropics/anthropic-sdk-python) & [Authentication](https://platform.claude.com/docs/en/manage-claude/authentication)
- [Google Gen AI SDK for Python](https://github.com/googleapis/python-genai) & [Using Gemini API keys](https://ai.google.dev/gemini-api/docs/api-key)
