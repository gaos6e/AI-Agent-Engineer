---
title: "Templates, Variables, and Version Management"
tags:
  - AI-Agent-Engineer
  - prompt-engineering
  - prompt-template
  - versioning
aliases:
  - Prompt Template Versioning
  - Prompt-as-Code
difficulty: intermediate
estimated_minutes: 50
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: en
translation_key: 提示词工程/04-模板、变量与版本管理.md
translation_source_hash: 493616340569407b96620b0ace62edc9277430125dda1d4f8608a605c94e461b
translation_route: zh-CN/提示词工程/04-模板、变量与版本管理
translation_default_route: zh-CN/提示词工程/04-模板、变量与版本管理
---

# Templates, Variables, and Version Management

> [!abstract] Core Mental Model
> - **Prompt-as-Code in Git is the only durable source of truth**: Keep prompt templates, schemas, and eval fixtures right beside application code under code review, CI tests, and atomic rollback—vendor-hosted prompt UIs come and go (major providers retired legacy hosted prompt objects in 2026).
> - **Human version strings drift; pair them with automated SHA-256 content digests**: Logging `prompt_id + prompt_version + prompt_sha256 + schema_sha256 + model_snapshot_id` guarantees exact contract reconstruction months later.
> - **Put static prefixes first and volatile variables last**: This both prevents template-injection bugs (never pass untrusted input through `str.format()` or executable templates) and unlocks massive KV-Cache / Prompt Caching savings!

## Problem and Intuition: How Editing Half a Sentence Doubled the Token Bill Overnight

A team stored production prompts inside a third-party web console. One afternoon, an operator added `"Current server time: {now_iso}"` to line 1 of the system prompt and tweaked two instructions live.

Within a week, two surprise alerts fired:
1. **Prompt Caching hit rate plunged from 82% to 0%**: Because line 1 changed every single second, the entire 4,000-token static policy and example prefix missed cache on every request—nearly quadrupling input token bills!
2. **JSON validation errors doubled with no clean rollback**: The web UI had no Git diff tied to the backend schema or offline regression tests; meanwhile, another service rendered customer tickets via `template.format(user_input=text)` and crashed with `KeyError` the moment a customer pasted a JSON snippet containing `{"error": 500}`!

Treating prompts as **versioned, typed, hash-verified, cache-aware code assets** eliminates every one of these headaches.

## Architecture and Mechanism: Prompt-as-Code Lifecycle and Cache-Friendly Ordering

```mermaid
flowchart LR
    subgraph GIT["Git Repository (Single Audited Source of Truth)"]
        TPL["Prompt Template (Immutable prefix + declared slots)"]
        SCH["Output Schema (response.schema.json)"]
        EVAL["Frozen Regression Suite (cases.json)"]
    end
    GIT -->|"Compute SHA-256 at load/build"| MAN["Version Fingerprint (prompt_version + sha256 + schema_sha256)"]
    MAN --> CI["CI Offline Regression Gate (Single-variable check)"]
    CI -->|"Passed"| REL["Canary Rollout & Live Trace Logging"]
    REL -->|"Regression spotted"| RB["One-Click Atomic Rollback via Git Tag / Release Bundle"]
```

### 1. Five Logical Template Sections Ordered from Most Static to Most Volatile

Ordering sections top-to-bottom by **ascending volatility** maximizes provider Prompt Caching / KV-Cache hits automatically:

| Order | Section | Volatility | Cache Stability | Message Channel |
| --- | --- | --- | --- | --- |
| **1 (Top)** | `policy` (stable task goal, hard constraints, output schema) | Weekly / monthly releases | **Highest (core cached prefix)** | `developer` / `system` |
| **2** | `examples` (curated static boundary examples) | Weekly / monthly releases | **Highest (cached alongside policy)** | `developer` / `system` |
| **3** | `context` (retrieved provenance-tagged evidence or read-only state) | Per request (or cached per shared doc) | Medium / Low | Separate data block / `user` |
| **4 (Bottom)** | `input` (current user input + volatile timestamps/request metadata) | Every single request | Zero cache | `user` (strictly serialized) |
| **App-side only** | `metadata` (`prompt_version`, `sha256`, experiment arm) | Per release | **Never sent to LLM**; logged in traces | Application runtime |

### 2. Why `str.format()` and Executable Template Engines Are Unsafe for User Input

- **Brace crashes & attribute traversal**: Customer logs containing `{"order": 123}` crash `template.format(...)` with `KeyError`, and attacker-controlled format strings allow `{obj.__class__.__init__.__globals__}` introspection leaks.
- **Server-Side Template Injection (SSTI)**: Passing untrusted text through an unsandboxed Jinja2 evaluation pass risks remote code execution.

Use a **zero-expression, single-pass allowlisted variable renderer** for developer config variables, and isolate untrusted user payloads via `json.dumps()` in a separate `user` message.

## Engineering Practice: Hash-Verified, Drift-Proof Prompt Loader in Python 3.12+

```python
from __future__ import annotations
import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from string import Template


@dataclass(frozen=True, slots=True)
class PromptAsset:
    prompt_id: str
    version: str
    schema_version: str
    developer_template: str
    prompt_sha256: str
    schema_sha256: str


def sha256_lf(text: str) -> str:
    """Normalize CRLF to LF before hashing so Windows and Linux checkouts yield identical digests."""
    return hashlib.sha256(text.replace("\r\n", "\n").encode("utf-8")).hexdigest()


def load_verified_prompt_asset(
    *,
    prompt_id: str,
    version: str,
    schema_version: str,
    template_text: str,
    schema_path: Path,
    expected_variables: frozenset[str],
) -> PromptAsset:
    # 1. Verify template placeholders match the declared variable allowlist exactly
    tpl = Template(template_text)
    found_vars = frozenset(tpl.get_identifiers())
    if found_vars != expected_variables:
        raise ValueError(
            f"Prompt template variables drift: found={sorted(found_vars)} expected={sorted(expected_variables)}"
        )

    schema_raw = schema_path.read_text(encoding="utf-8")
    # Confirm schema file is valid JSON
    json.loads(schema_raw)

    return PromptAsset(
        prompt_id=prompt_id,
        version=version,
        schema_version=schema_version,
        developer_template=template_text,
        prompt_sha256=sha256_lf(template_text),
        schema_sha256=sha256_lf(schema_raw),
    )


def render_safe_messages(asset: PromptAsset, *, allowed_vars: dict[str, str], user_payload: dict[str, object]) -> list[dict[str, str]]:
    """
    Safe rendering boundary:
    - Developer layer uses string.Template (no attribute access or code execution) on vetted config vars;
    - Untrusted user payloads never enter policy templates—serialized via json.dumps() into user role!
    """
    developer_content = Template(asset.developer_template).substitute(allowed_vars)
    serialized_user = json.dumps(user_payload, ensure_ascii=False)
    return [
        {"role": "developer", "content": developer_content},
        {"role": "user", "content": serialized_user},
    ]
```

### Release Cadence and Minimal Privacy Logging

- **Five-step rollout**: Small single-variable PR → frozen offline regression + slice gates → guarded shadow traffic → canary watching parse errors, cache hit rate, spend, and human overrides → full rollout with one-click rollback.
- **Keep raw prompts out of general logs**: Logging `trace_id + prompt_id + prompt_version + prompt_sha256 + schema_sha256 + input_chars + error_code` gives 100% traceability without dumping customer PII into shared logs.

> [!note] Avoid Vendor-Hosted Prompt Lock-In
> Recent industry history proves hosted prompt registries are volatile surfaces—for example, OpenAI retired legacy reusable `v1/prompts` objects in late 2026 and guided teams back to version-controlled code. Keep Git as your canonical source of truth and treat external dashboards purely as replaceable runners.

## Engineering Tradeoffs and Common Pitfalls

| Common Pitfall | Operational Fallout | Better Engineering Practice |
| --- | --- | --- |
| "Name files `prompt_v2_final_new.txt`" | Impossible to tell which exact bytes produced a live bug | Version in Git + semver + automated `prompt_sha256` and `schema_sha256` on every trace |
| "Put `now = 2026-12-04 14:32:18` on line 1 of the System Prompt" | Busts Prompt Caching every second, spiking bills and TTFT | Keep static policy/examples at the very top; place per-request timestamps at the end of `user` |
| "Let ops hot-edit live prompts in a DB admin panel without CI" | One enum typo crashes production parsers immediately | Route all prompt edits through CI regression gates or switch only among pre-verified release bundles |
| "Ship prompt, model, and retrieval edits in the same deploy" | Zero root-cause attribution if metrics dip | Enforce single-variable experiments and atomic release manifests |

## Practice and Self-Check

Hands-on drill: Draft a prompt change-review template capturing hypothesis, target failure slice, frozen eval version, no-regression red lines, cache-hit check, rollback bundle, and owner—confirming you could reconstruct the exact contract three months later from trace metadata alone.

1. Why log both `prompt_version` (e.g., `"1.3.0"`) and automated content digests (`prompt_sha256`, `schema_sha256`) on production traces?
<details>
<summary>Show Reference Answer & Explanation</summary>

- During urgent hotfixes, engineers frequently edit prompt text or schema bounds while forgetting to bump the manual version string—leaving two distinct contracts sharing `"1.3.0"`.
- Automated LF-normalized SHA-256 digests change on even a single character edit, guaranteeing 100% forensic reproducibility.
</details>

2. Why should live timestamps (`2026-12-04T14:32:18Z`) or unique `request_id`s never sit at the top of a System / Developer Prompt?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Provider Prompt Caching / KV-Cache reuse requires an **exact token-for-token identical prefix**.
- Injecting per-request volatile tokens at line 1 invalidates caching for all thousands of static policy, tool, and example tokens beneath it—multiplying input costs and degrading time-to-first-token (TTFT). Place volatile fields at the end of the `user` message.
</details>

3. What two hazards make Python `str.format()` dangerous for rendering untrusted user inputs into prompts, and what replaces it?
<details>
<summary>Show Reference Answer & Explanation</summary>

- (1) **Crash hazard**: ordinary user text containing braces (`{"err": 500}`) throws `KeyError`/`ValueError`;
- (2) **Security leak**: attacker-controlled format placeholders can inspect internal object attributes (`{obj.__class__.__init__.__globals__}`).
- Replacement: keep untrusted user payloads completely out of policy templates via `json.dumps()` in a separate `user` message, and render developer config slots with `string.Template` verified against an identifier allowlist.
</details>

4. Why is storing prompts and schemas in your own Git repository (Prompt-as-Code) far more resilient than keeping them exclusively in a model provider's web console?
<details>
<summary>Show Reference Answer & Explanation</summary>

- Hosted prompt registries carry vendor lock-in and deprecation risk (illustrated by 2026 retirements of legacy hosted prompt objects), whereas Git gives you code review, automated CI drift/regression checks, atomic syncing with backend validators, and instant rollbacks.
</details>

## Next Steps and Related Courses

- Master KV-Cache prefix stability and full context architecture in [[context-engineering/00-index|Context Engineering]].
- Continue to [[prompt-engineering/05-evaluation-driven-iteration|05 Evaluation-Driven Iteration]] to back every template change with per-case regression diffs!

## References

- [OpenAI: Prompt Engineering & Prompt Caching](https://developers.openai.com/api/docs/guides/prompt-engineering)
- [OpenAI: API Deprecations & Migration Guides](https://developers.openai.com/api/docs/deprecations)
- [Anthropic: Prompt Engineering Overview & Prompt Caching](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview)
- [Python `string.Template` Documentation](https://docs.python.org/3/library/string.html#template-strings)
