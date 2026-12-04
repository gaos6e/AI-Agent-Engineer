---
title: "01 Dual-Mode Provider Client & Token Ledger"
tags:
  - AgentForge
  - llm-api
  - retry-backoff
  - token-ledger
  - protocol-abstraction
difficulty: intermediate
estimated_minutes: 30
lang: en
translation_key: examples/agentforge/01-双模Provider客户端与Token账本.md
translation_route: zh-CN/examples/agentforge/01-双模Provider客户端与Token账本
translation_default_route: zh-CN/examples/agentforge/01-双模Provider客户端与Token账本
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
translation_source_hash: ec448b1e22d731a37eef4a3572cccb50ae36c77ee66aca698031e29c7c0de434
---

# 01 Dual-Mode Provider Client & Token Ledger

> [!abstract] Core Mental Model
> - **Program to a `Protocol`, never to a vendor SDK**: A single-method `ModelClient` protocol (`complete(messages, tools) -> ModelTurnResult`) decouples the runtime from providers so offline CI replay and live HTTP inference share the exact same control plane.
> - **Classify errors before retrying**: Network timeouts and `429 / 500 / 502 / 503 / 504` are transient and warrant exponential backoff; `400 / 401 / 403 / 404` are deterministic client errors that must fail fast without burning quota or latency.
> - **Fail closed at startup, account for every turn at runtime**: Refuse to instantiate a live client when credentials are missing rather than silently falling back to fake data, and record `input_tokens` / `output_tokens` into both state ledgers and trace spans on every model turn.

## Problem & Intuition: Why Direct SDK Calls Break Down Quickly

Almost every engineer's first agent looks the same: import a vendor SDK inside the main loop, call `chat.completions.create(...)`, and immediately branch on `response.choices[0].message.tool_calls`. That ships in an afternoon—and hits four walls by week two:

1. **CI turns slow, expensive, and flaky**: Every edit to your state machine or tool dispatcher requires live network calls. One wording shift from the model or a transient `429` turns PR builds red until engineers stop trusting—and stop running—the test suite.
2. **Provider lock-in creeps into control flow**: When you want local Ollama in dev, DeepSeek in load testing, and a frontier model in production, SDK-specific response objects leak across your loop, serializer, and error handlers.
3. **Silent fallback is worse than a loud crash**: Real teams have shipped staging services where a missing environment variable caused a "helpful" wrapper to return mock responses silently, wasting hours debugging why the model "suddenly got dumb."
4. **Token-cost blindness**: An agent gets stuck in an 8-step tool error loop stuffing 20 KB stack traces into context until hitting the step cap. Post-incident analysis finds only the final text string—zero visibility into how many tokens each turn burned.

Milestone 1 of AgentForge solves all four problems in under 150 lines of standard-library Python.

## Architecture & Mechanism

Here is how `AgentForgeRuntime` communicates with the dual-mode `ModelClient` boundary:

```mermaid
flowchart LR
    RT["AgentForgeRuntime.run()"] -->|"messages + openai_schema(tools)"| Proto["ModelClient Protocol"]

    Proto -->|"--mode mock"| Mock["ScriptedMockClient"]
    Proto -->|"--mode live"| Live["OpenAICompatibleClient"]

    Mock -->|"Replay scripted turn + capture request"| Norm["ModelTurnResult (Immutable Contract)"]

    Live --> Check{"API Key Check (Fail-Closed)"}
    Check -->|"Missing or blank"| ErrInit["Raise ValueError (Refuse Startup)"]
    Check -->|"Present"| HTTP["urllib.request POST /chat/completions"]
    HTTP -->|"HTTP 200"| Parse["Parse tool_calls / content / usage"]
    HTTP -->|"429 / 5xx / Timeout"| Retry{"attempt < max_retries?"}
    Retry -->|"Yes: sleep(0.5 * 2^attempt)"| HTTP
    Retry -->|"No"| ErrNet["Raise RuntimeError"]
    HTTP -->|"400 / 401 / 403 / 404"| ErrFast["Fail-Fast RuntimeError"]
    Parse --> Norm

    Norm -->|"Accumulate input/output tokens"| Ledger["AgentState Token Ledger + GenAISpan"]
```

Three design choices carry disproportionate engineering value here:

### 1. Normalize Responses into an Immutable `ModelTurnResult`

Provider payloads vary widely: some serialize function arguments as JSON strings while others return dicts; some set `content` to `null` when emitting `tool_calls`. AgentForge normalizes every response at the adapter edge into a `@dataclass(frozen=True)` contract:

- `kind`: Explicit union (`"tool_call"`, `"final"`, `"ask_human"`), eliminating fragile nested null-checks inside the runtime loop.
- `tool_name` / `tool_args` / `call_id`: Arguments are parsed into a plain `dict[str, Any]` at the boundary so the state machine never handles raw JSON strings.
- `input_tokens` / `output_tokens` / `model` / `finish_reason`: Aligned directly with cost ledgers, truncation diagnostics, and OpenTelemetry GenAI semantic attributes.

### 2. Structural Subtyping (`Protocol`) Over Inheritance

`ModelClient` uses `typing.Protocol` instead of an abstract base class:

```python
class ModelClient(Protocol):
    def complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> ModelTurnResult: ...
```

Any object implementing `complete(messages, tools) -> ModelTurnResult`—a test double, a replay harness, or a future Anthropic Messages adapter—plugs cleanly into `AgentForgeRuntime` without inheriting from a shared base class.

### 3. Why `require()` Instead of `assert`?

At line 42 of [agentforge_core.py](examples/agentforge_core.py), every invariant and security check uses a tiny helper instead of `assert`:

```python
def require(condition: bool, message: str, exc_type: type[Exception] = ValueError) -> None:
    if not condition:
        raise exc_type(message)
```

Production containers frequently run under `python -O` (optimized mode), which **strips every `assert` statement from compiled bytecode**. If you validate API keys or workspace sandbox paths with `assert`, one CLI flag silently disables your guardrails. `require()` keeps one-line clarity while remaining unconditional under `-O`.

## Code Walkthrough: Before / After Comparison

### Naive Implementation (Before)

```python
# Anti-pattern: silent fallback, no timeout, no retry classification, no usage tracking
def call_llm_naive(messages: list[dict], tools: list[dict]) -> dict:
    api_key = os.getenv("OPENAI_API_KEY", "")
    if not api_key:
        return {"content": "mock fallback reply"}  # Dangerous: silent degradation
    req = urllib.request.Request(
        "https://api.openai.com/v1/chat/completions",
        data=json.dumps({"model": "gpt-4o-mini", "messages": messages, "tools": tools}).encode(),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
    )
    # Missing timeout, missing 429/5xx retry, drops usage telemetry
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read())["choices"][0]["message"]
```

### AgentForge Implementation (After)

Compare that with `OpenAICompatibleClient` in [agentforge_core.py](examples/agentforge_core.py):

```python
class OpenAICompatibleClient:
    """Stdlib-only live client compatible with OpenAI, DeepSeek, Ollama, OpenRouter."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str = "gpt-4o-mini",
        timeout_seconds: float = 30.0,
        max_retries: int = 2,
    ) -> None:
        resolved_key = (
            api_key
            or os.environ.get("AGENTFORGE_API_KEY")
            or os.environ.get("OPENAI_API_KEY")
        )
        require(
            bool(resolved_key and resolved_key.strip()),
            "Live mode requires AGENTFORGE_API_KEY or OPENAI_API_KEY in environment.",
        )
        self.api_key = resolved_key.strip()
        self.base_url = (
            base_url
            or os.environ.get("AGENTFORGE_BASE_URL")
            or os.environ.get("OPENAI_BASE_URL")
            or "https://api.openai.com/v1"
        ).rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
```

Four subtle engineering details inside `complete()` prevent real production headaches:

1. **Omit empty `tools` arrays**: `if tools: payload["tools"] = [{"type": "function", "function": t} for t in tools]`. Many OpenAI-compatible gateways reject `"tools": []` with HTTP 400; omitting the field when empty avoids cross-vendor surprises.
2. **Explicit `temperature: 0` and bounded `timeout_seconds`**: Tool-calling agents optimize for deterministic schema compliance over prose variance, while a hard socket timeout prevents half-open TCP connections from hanging workers indefinitely.
3. **Selective retry on `{429, 500, 502, 503, 504}` with exponential backoff**:
   - Transient HTTP errors and `(urllib.error.URLError, TimeoutError)` sleep `0.5 * (2 ** attempt)` seconds (0.5s then 1.0s) before retrying.
   - Client errors like `400`, `401`, `403`, or `404` raise `RuntimeError` immediately with HTTP status and reason.
4. **Defensive argument decoding and CJK-aware fallback token estimation**:
   - `raw_args = fn.get("arguments") or "{}"` handles both serialized JSON strings and pre-parsed dicts.
   - If a test script exhausts all turns in `ScriptedMockClient`, it terminates cleanly with `kind="final"` and estimates input tokens via `estimate_tokens()` (counting CJK code points at ~1 token each and ASCII/Latin at ~4 characters per token), while keeping every outgoing request snapshot in `self.recorded_requests` for exact unit assertions.

```python
def estimate_tokens(text: str) -> int:
    # Balanced heuristic covering ASCII words and CJK characters
    cjk = sum(1 for ch in text if "\u4e00" <= ch <= "\u9fff")
    non_cjk = len(text) - cjk
    return max(1, cjk + (non_cjk + 3) // 4)
```

Inside `AgentForgeRuntime.run()`, every turn updates the ledger immediately and attaches usage counts to the `chat` span:

```python
turn = self.client.complete(state.messages, [t.openai_schema() for t in self.tools.values()])
state.total_input_tokens += turn.input_tokens
state.total_output_tokens += turn.output_tokens
```

## Hands-On Verification: Fail-Closed & Dual-Mode Checks

### 1. Run the Fail-Closed Unit Test

**Bash (macOS / Linux)**

```bash
cd content/example-projects/en/agentforge/examples
python3 -m unittest test_agentforge.AgentForgeTests.test_live_client_fails_closed_without_api_key -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/en/agentforge/examples
python -m unittest test_agentforge.AgentForgeTests.test_live_client_fails_closed_without_api_key -v
```

`test_live_client_fails_closed_without_api_key` clears `os.environ` via `mock.patch.dict` and asserts that constructing `OpenAICompatibleClient()` immediately raises `ValueError`.

### 2. Inspect `recorded_requests` and Token Accumulation Offline

**Bash (macOS / Linux)**

```bash
python3 -c '
import agentforge_core as af
client = af.ScriptedMockClient([
    af.ModelTurnResult(kind="final", content="Ready.", input_tokens=42, output_tokens=8)
])
rt = af.AgentForgeRuntime(client, [])
st = rt.run(af.AgentState(run_id="m1-check", goal="ping"))
print("tokens:", st.total_input_tokens, st.total_output_tokens, "recorded:", len(client.recorded_requests))
'
```

**PowerShell (Windows)**

```powershell
python -c "import agentforge_core as af; c = af.ScriptedMockClient([af.ModelTurnResult(kind='final', content='Ready.', input_tokens=42, output_tokens=8)]); st = af.AgentForgeRuntime(c, []).run(af.AgentState(run_id='m1-check', goal='ping')); print('tokens:', st.total_input_tokens, st.total_output_tokens, 'recorded:', len(c.recorded_requests))"
```

### 3. Exercise Live Mode Against an OpenAI-Compatible Endpoint (Optional)

**Bash (macOS / Linux)**

```bash
export AGENTFORGE_API_KEY="YOUR_API_KEY"
export AGENTFORGE_BASE_URL="https://api.openai.com/v1"
python3 agentforge_core.py --mode live --model gpt-4o-mini
```

**PowerShell (Windows)**

```powershell
$env:AGENTFORGE_API_KEY = "YOUR_API_KEY"
$env:AGENTFORGE_BASE_URL = "https://api.openai.com/v1"
python agentforge_core.py --mode live --model gpt-4o-mini
```

## Engineering Tradeoffs & Common Pitfalls

| Dimension | AgentForge Baseline | High-Concurrency Production Upgrade | Common Pitfall |
|---|---|---|---|
| Backoff strategy | Deterministic `0.5 * (2 ** attempt)` | Exponential backoff + **Full Jitter** + honoring `Retry-After` headers | Unjittered retries across hundreds of workers create thundering-herd spikes that re-trip rate limits |
| Parallel tool calls | Dispatches `tool_calls[0]` one at a time | Preserve full `tool_calls` list; execute read-only calls concurrently and gate writes | OpenAI-style APIs require a matching `role: "tool"` message for **every** `tool_call_id` emitted by the assistant, or the next turn fails with HTTP 400 |
| JSON argument parsing | Direct `json.loads(raw_args)` | Catch `json.JSONDecodeError` and feed a structured parse error back to the model for self-repair | Truncated outputs (`finish_reason == "length"`) often produce partial JSON that crashes unguarded parsers |
| Token ledger | Sums `total_input_tokens` / `total_output_tokens` | Track `cached_input_tokens` and `reasoning_tokens` separately against a versioned pricing table | Prompt caching discounts cached inputs by 75%–90%; ignoring cached fields wildly overstates FinOps projections |
| Transport & streaming | Sync stdlib `urllib.request` | `httpx.AsyncClient` connection pooling + SSE streaming for low TTFT | Blocking `urllib` stalls async event loops, though it gives unmatched portability for CLI and zero-dependency tests |

> [!warning] Never Treat `finish_reason` as Decoration
> A provider can return HTTP `200 OK` while truncating output mid-sentence (`finish_reason == "length"`) or halting on safety filters (`finish_reason == "content_filter"`). Capturing `finish_reason` inside `ModelTurnResult` and OTel spans lets you immediately separate "reasoning failure" from "output clipped by `max_tokens`."

## Self-Check Questions

1. **Why does `OpenAICompatibleClient` retry `{429, 500, 502, 503, 504}` while failing fast on `400` and `401`? What goes wrong if an upstream API returns `429` with `Retry-After: 8` under the current backoff schedule?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Error classification**: `400` (malformed payload/schema) and `401` (invalid or expired key) are deterministic client faults—retrying an identical request will fail identically while adding tail latency and risking automated abuse blocks. `429` and `5xx` signal transient capacity or node failures that often clear after a brief pause.
- **Ignoring `Retry-After`**: The current schedule waits 0.5s then 1.0s (1.5s total), far shorter than the 8-second window requested by the gateway. Both retries slam straight back into `429`, exhausting retries unnecessarily and potentially extending rate-limit penalties. Production clients parse `exc.headers.get("Retry-After")`, cap it at a sane ceiling (e.g., 15s), and add small random jitter.

</details>

2. **What happens in production if you replace `require(bool(resolved_key ...))` in `OpenAICompatibleClient.__init__` with Python's built-in `assert` statement?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- Running Python with `-O` or `PYTHONOPTIMIZE=1` strips all `assert` statements from bytecode.
- With `assert` stripped, missing credentials no longer fail at startup: `self.api_key` becomes `None` or empty, deferring failure until a delayed background request sends a malformed `Authorization` header or throws an unexpected `AttributeError`. Security boundaries and fail-closed startup checks must always use explicit `if ... raise` logic such as `require()`.

</details>

3. **Why should CI unit tests rely heavily on `ScriptedMockClient`, yet release sign-off still requires live-model evaluation? What distinct boundaries does each verify?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **`ScriptedMockClient` boundary**: Verifies all **deterministic control-plane invariants**—tool allowlists, missing-argument feedback, HITL digest checks, checkpoint serialization/recovery, idempotency deduplication, step budgets, verifier rejection loops, and OTel span structure. It runs in milliseconds with zero flakes and zero cost on every commit.
- **Live evaluation boundary**: Mock replay cannot prove that a real model actually understands your ACI tool descriptions, chooses the right parameters under noisy context, or remains accurate after an upstream model snapshot changes. That requires Milestone 6's `Pass@k / Pass^k` evaluation suite against live endpoints.

</details>

4. **Look at `first = tool_calls[0]` in `OpenAICompatibleClient.complete()`. If a live model returns two parallel `tool_calls` in one turn, what happens on the next API request if you only execute the first one, and how should `ModelTurnResult` evolve?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Failure mode**: Chat Completions APIs require that when an `assistant` message contains N `tool_calls`, the following messages must supply a matching `role: "tool"` response for **all** N `tool_call_id` values. Answering only the first ID causes the next request to fail with HTTP `400 Bad Request`.
- **Upgrade design**: Replace the single-tool fields on `ModelTurnResult` with `tool_calls: tuple[ToolCallRequest, ...] = ()`. Append the full `assistant` message first, execute all read calls (optionally concurrently) and gate write calls through HITL, and append every corresponding `tool` result before invoking the model again.

</details>

## Navigation & Related Courses

- Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/index|AgentForge Overview]] · Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/02-bounded-tool-runtime-hitl-and-checkpoints|02 Bounded Tool Runtime, HITL & Checkpoints]]
- Related courses: [[Knowledge/AI Agent Engineer/docs-EN/llm-api-integration/00-index|LLM API Integration]] · [[Knowledge/AI Agent Engineer/docs-EN/modern-llms-and-reasoning/00-index|Modern LLMs & Reasoning]] · [[Knowledge/AI Agent Engineer/docs-EN/data-contracts-and-structures/00-index|Data Contracts & Structures]] · [[Knowledge/AI Agent Engineer/docs-EN/api-and-systems-engineering/00-index|API & Systems Engineering]]

## References

- [OpenAI API Reference — Chat Completions & Tool Calls](https://platform.openai.com/docs/api-reference/chat)
- [RFC 9110 — HTTP Semantics (Status Codes 429, 500–504 & Retry-After)](https://www.rfc-editor.org/rfc/rfc9110)
- [AWS Builders' Library — Timeouts, Retries, and Backoff with Jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
- [Python 3.12 Documentation — typing.Protocol & urllib.request](https://docs.python.org/3/library/typing.html#typing.Protocol)
