---
title: "Traces and Privacy Boundaries"
tags:
  - llmops
  - tracing
  - opentelemetry
  - privacy
aliases:
  - LLM Trace
  - LLM Distributed Tracing
difficulty: advanced
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: LLMOps/02-生产工程/04-Trace与隐私边界.md
translation_source_hash: e8144c6ebf7baac7868bb33dd70a134b321107f9c7ce6b32f91fd5d4c99e57f0
translation_route: zh-CN/LLMOps/02-生产工程/04-Trace与隐私边界
translation_default_route: zh-CN/LLMOps/02-生产工程/04-Trace与隐私边界
---

# Traces and Privacy Boundaries

> [!abstract] Core Mental Model
> - **LLMOps tracing bridges release lineage and runtime forensics**: attach `release_id`, `manifest_sha256`, and `candidate_gate_evidence_sha256` to OTel GenAI spans so any live defect traces directly back to its offline approval gate.
> - **Record structured low-sensitivity metadata by default; gate raw prompts/outputs behind a strict five-step privacy funnel**: necessity -> minimization -> fail-closed pre-export redaction -> RBAC isolation -> short TTL deletion.
> - **Full 64-hex digests and session IDs belong in Traces/Logs—never Metric Labels**: and never trust external `traceparent` sampling flags (`-01`) from public users to force content capture.
> - **Vendor Zero Data Retention (ZDR) varies by endpoint, feature, and contract tier**: verify per endpoint rather than assuming universal zero retention.

## Problem & Intuition: How "Temporarily Logging Full Prompts" Became a 45-Day Compliance Incident

Debugging an intermittent JSON bug in a financial advisor agent, an engineer turned on full prompt and tool-response trace logging in production—with no expiration timer. Forty-five days later, a security audit found unredacted customer tax records and phone numbers sitting in the company-wide trace viewer, amplified further by an external client sending forced `traceparent` sampling flags!

Observability and privacy aren't opposites when you separate **always-on metadata** from **strictly opt-in, fail-closed redacted content**.

## Lineage-Bound Tracing & Five-Step Privacy Gate

```mermaid
flowchart TD
    REQ["Agent Request\nrelease_id + manifest_sha256 + gate_sha256"] --> SP["OTel GenAI Span Tree\ninvoke_agent -> retrieve -> chat -> execute_tool -> policy"]
    SP --> META["Default Layer: Structured Metadata\nLatency / Status / Tokens / Tool Names / Full Lineage Digests"]
    SP --> G{"5-Step Content Gate\n1. Needed? 2. Minimal fields?"}
    G -->|"Metadata sufficient (95%+ cases)"| DROP["Omit Raw Prompt / Completion / Tool Payloads"]
    G -->|"Time-boxed Opt-in Debug"| RED["3. Pre-Export PII Redaction\nFail-Closed: drop content + alert on redaction error"]
    RED --> ISO["4. Isolated RBAC Domain (by env/tenant)\n5. Short Auto-TTL Deletion & Audit"]
    META --> OBS["Team-Wide Observability & Trace Search"]
    ISO --> SEC["Restricted Forensics & Triage Vault"]
```

## Span Metadata vs. Strictly Excluded Payloads

| Span (OTel GenAI Aligned) | Required Default Metadata | Excluded by Default |
| --- | --- | --- |
| **`invoke_agent` (Root)** | `deployment.release_id`, `manifest_sha256`, `candidate_gate_evidence_sha256`, `gen_ai.conversation.id`, controlled `task_type`, final `status` | `Authorization` headers, cookies, raw user prompt |
| **`retrieve_documents` / `rerank`** | `rag.index_snapshot`, filter policy version, hit count, top-1 score, latency | Unredacted private chunk text |
| **`chat` (LLM call)** | `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`/`output_tokens`, cache tokens, retry count | API keys, default full prompts/completions |
| **`execute_tool` (Local / MCP)** | `gen_ai.tool.name`, `gen_ai.tool.call.id`, schema digest, idempotency-key hash, latency, error code | Raw argument values, secrets, customer PII records |
| **`output_policy` (Guardrail)** | Policy version, allow/block verdict, rule code, `fail-closed` state | Repeating blocked sensitive text verbatim |

> [!warning] Guard Against Forced-Sampling Amplification
> The final byte of W3C `traceparent` (`-01`) hints that an upstream caller sampled the trace. Never let untrusted public clients dictate server-side trace retention or content capture—re-evaluate sampling decisions independently at your edge gateway.

## Concrete Code: Fail-Closed Opt-In Content Redactor (Python 3.12+)

Never wrap PII redaction in `except Exception: return raw_text`. Fail closed—if redaction fails, drop the text and emit an observability alert:

```python
from __future__ import annotations

import re
from dataclasses import dataclass

PII_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("EMAIL", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("PHONE", re.compile(r"\b(?:\+?\d{1,3}[- ]?)?\d{3}[- ]?\d{4}[- ]?\d{4}\b")),
    ("BEARER", re.compile(r"(?i)bearer\s+[A-Za-z0-9._\-]+")),
)


@dataclass(frozen=True)
class SafeContentCapture:
    captured: bool
    redacted_preview: str | None
    redaction_counts: dict[str, int]
    drop_reason: str | None = None


def capture_optional_preview(
    raw_text: str,
    opt_in_enabled: bool,
    max_chars: int = 300,
) -> SafeContentCapture:
    """Fail-closed opt-in preview capture: disabled by default; drops payload on any redaction error."""
    if not opt_in_enabled:
        return SafeContentCapture(
            captured=False,
            redacted_preview=None,
            redaction_counts={},
            drop_reason="opt_in_disabled",
        )
    try:
        cleaned = raw_text
        counts: dict[str, int] = {}
        for label, pattern in PII_PATTERNS:
            cleaned, n = pattern.subn(f"[REDACTED_{label}]", cleaned)
            if n > 0:
                counts[label] = n
        preview = cleaned[:max_chars] + ("..." if len(cleaned) > max_chars else "")
        return SafeContentCapture(captured=True, redacted_preview=preview, redaction_counts=counts)
    except Exception:
        # Fail-closed: never leak unredacted text if scrubbing throws
        return SafeContentCapture(
            captured=False,
            redacted_preview=None,
            redaction_counts={},
            drop_reason="redaction_error_fail_closed",
        )
```

## Vendor Data Controls & Sampling Bias Reminders

1. Verify data-retention and zero-training terms **per API endpoint and feature** (stateful thread endpoints, file uploads, and abuse-monitoring tiers differ across contracts).
2. Never estimate global latency distributions from error-biased tail-sampled traces—always compute global percentiles from unsampled Metric Histograms.

## Self-Check

1. **If every structured log already includes `request_id`, why do you still need parent-child OTel Traces?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   A flat `request_id` query cannot reconstruct concurrency, parallel tool calls, nested sub-agent retries, or exact critical-path time attribution. Parent-child spans with nanosecond start/end timestamps render waterfall trees that immediately expose which branch blocked the user.
   </details>

2. **If tail sampling stores 100% of error traces and 0% of healthy traces, can you compute overall p95 latency from the trace backend?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   **No.** Error traces skew heavily toward long timeouts (e.g., 30s) or instant auth failures (5ms), completely misrepresenting the 99% healthy population. Compute population distributions strictly from unsampled Metric Histograms.
   </details>

3. **During a severe bug hunt where inspecting a handful of real prompts is genuinely necessary, what four controls prevent a secondary privacy incident?**
   <details>
   <summary>Show Reference Answer & Explanation</summary>

   ① Keep metadata and content toggles separate (opt-in off by default); ② scope capture narrowly (specific test tenant or tiny sample) with an **automatic expiry timer** and approval record; ③ enforce **fail-closed PII redaction** before telemetry exits your trust boundary; ④ route redacted previews into an **isolated RBAC vault** with short TTL auto-deletion.
   </details>

## Summary & Next Step

Next, we wire immutable release bundles and trace expectations into reproducible CI/CD release gates: [[llmops/foundations-and-lifecycle/05-offline-evaluation-gates-and-regression-suites|Offline Evaluation Gates and Regression Suites]].

## Verified References

- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai) (verified 2026-12-04)
- [OpenTelemetry Handling Sensitive Data](https://opentelemetry.io/docs/security/handling-sensitive-data/) (verified 2026-12-04)
- [W3C Trace Context Recommendation](https://www.w3.org/TR/trace-context/) (verified 2026-12-04)
- [OpenAI Data Controls](https://developers.openai.com/api/docs/guides/your-data) (verified 2026-12-04)
