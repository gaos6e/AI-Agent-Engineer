---
title: "Dual-Mode Companion Lab: Zero-Dependency GSSC & ReAct / Plan / Reflection Engine"
tags:
  - hello-agents
  - companion-lab
  - gssc
  - react
  - unit-testing
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
project_id: hello-agents
translation_key: examples/hello-agents/06-独立双模伴学实验-GSSC与ReAct引擎.md
translation_source_hash: 35b0623d207bbfd62b6608dffc405107699dd85253f386a8b48179ba62ec3a0f
translation_route: zh-CN/examples/hello-agents/06-独立双模伴学实验-GSSC与ReAct引擎
translation_default_route: zh-CN/examples/hello-agents/06-独立双模伴学实验-GSSC与ReAct引擎
---

# Dual-Mode Companion Lab: Zero-Dependency GSSC & ReAct / Plan / Reflection Engine

> [!info] Attribution & Licensing Boundary
> This lab guide and its companion Python files ([gssc_react_lab.py](examples/gssc_react_lab.py) and [test_gssc_react_lab.py](examples/test_gssc_react_lab.py)) are **100% independently authored original software** built strictly on the Python 3.11+ standard library. They serve as a frictionless dual-mode sandbox to study concepts alongside **Datawhale `hello-agents`** ([GitHub Repository](https://github.com/datawhalechina/hello-agents) · [Online Docs](https://datawhalechina.github.io/hello-agents), CC BY-NC-SA 4.0) with **zero copied upstream source code or prose**. To run upstream examples, install the official package in a separate environment per upstream instructions.

> [!abstract] Core Mental Model
> - **Observe deterministically first, plug in live LLMs second**: Default `--mode mock` runs 100% offline with zero third-party packages and zero API spend, reproducing GSSC budget clamping, malformed JSON recovery, explicit planning, and reflection caps in milliseconds; `--mode live` swaps in any OpenAI-compatible Chat Completions endpoint via stdlib `urllib.request`.
> - **Fail-Closed Everywhere**: Whether a model emits broken JSON, tries to inject code into the calculator, or launches `--mode live` without `OPENAI_API_KEY`, the runtime rejects unsafe behavior and surfaces structured, diagnosable errors.
> - **Lock Runtime Invariants with 28 Automated Unit Tests**: Watching a demo pass once is not engineering verification. Encoding budget ceilings, priority eviction order, fault isolation, and retry caps into `unittest` proves you actually control the runtime.

## Lab Objectives & Architecture

Reading five architectural dissections builds intuition, but real mastery happens when you step through the runtime, tighten the token budget until blocks start dropping, and watch the agent recover from malformed tool arguments. [gssc_react_lab.py](examples/gssc_react_lab.py) packs all five core subsystems into a clean, zero-dependency Python 3.11+ module:

```mermaid
flowchart TB
    CLI["CLI Entrypoint (main)\n--mode mock / live\n--pattern react / plan_and_solve / reflection"] --> Mode{"Mode Dispatch"}
    Mode -->|"Default offline deterministic"| Mock["MockPolicyClient\nSupports bad-JSON injection & 3 paradigms"]
    Mode -->|"Live API (requires OPENAI_API_KEY)"| Live["OpenAICompatibleClient\nPure stdlib urllib.request"]

    Mock & Live --> Agent["DualModeAgent Runtime Engine"]

    Agent -->|"1. Gather / Select / Structure / Compress"| GSSC["GSSCContextBuilder\nEnforces effective_budget invariant"]
    Agent -->|"2. Read & write 3 tiers"| Mem["MemoryStore\nworking / episodic / semantic"]
    Agent -->|"3. Validate & isolate tools"| Reg["ToolRegistry\nsearch_knowledge / fetch_weather / calculate"]

    GSSC -.->|"Returns ContextBundle (dropped / compressed counts)"| Agent
    Mem -.->|"Relevance + Importance + Recency recall"| GSSC
    Reg -.->|"ToolResult (ok=true/false) appended to working notes"| Agent
```

### Companion Files & Environment

- **Runtime Requirement**: Python 3.11+ only (uses exclusively stdlib modules: `argparse`, `ast`, `dataclasses`, `json`, `math`, `operator`, `os`, `re`, `urllib.request`, `unittest`—**zero `pip install` needed**).
- **Lab Files**:
  - Dual-mode runtime engine: [gssc_react_lab.py](examples/gssc_react_lab.py)
  - 28-case offline test suite: [test_gssc_react_lab.py](examples/test_gssc_react_lab.py)

---

## Step 1: Run the 28 Tier-A Offline Unit Tests (Zero Network, Zero Warnings)

Before interactive runs, execute the regression suite with strict production flags:
- `-B`: prevent `.pyc` bytecode clutter;
- `-O`: enable optimization mode (stripping bare `assert` statements to verify safety checks do not rely on them);
- `-W error`: escalate every Python warning (`ResourceWarning`, `DeprecationWarning`, etc.) into a hard test failure.

```bash
# macOS / Linux (Bash)
cd content/example-projects/en/hello-agents/examples
python3 -B -O -W error -m unittest -v test_gssc_react_lab.py
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\en\hello-agents\examples"
python -B -O -W error -m unittest -v test_gssc_react_lab.py
Pop-Location
```

**Expected Verified Result**: All 28 tests finish `ok` in ~0.01–0.05 seconds with `OK` and exit code `0`, covering:
1. `TestTokenEstimatorAndCalculator` (3 tests): English/CJK heuristic token estimation, safe AST arithmetic, and rejection of unsafe expressions (`__import__`, division by zero, excessive exponents).
2. `TestToolRegistry` (7 tests): duplicate registration rejection, OpenAI schema export, valid execution, malformed JSON fail-closed isolation, unknown tool rejection, schema required/type/extra-key checks, and isolated handler exception handling.
3. `TestMemoryStore` (3 tests): FIFO working-memory eviction, weighted Relevance + Importance + Recency recall ordering, and episodic-to-semantic consolidation with provenance metadata.
4. `TestGSSCContextBuilder` (4 tests): strict `total_tokens <= effective_budget` enforcement under tight budgets, priority eviction of old history before working notes, KV-cache-friendly deterministic layout ordering, and envelope-aware compression of oversized observations.
5. `TestDualModeAgentLoops` (7 tests): multi-tool ReAct loop, malformed JSON recovery, `max_steps` ceiling, Plan-and-Solve execution, Reflection revision approval, Reflection retry cap enforcement, and cross-turn episodic persistence.
6. `TestLiveClientAndCLI` (4 tests): fail-closed missing-API-key rejection, offline mocked HTTP parsing of Chat Completions + `tool_calls`, CLI `--json` exit code `0`, and CLI `--mode live` fail-closed exit code `2`.

---

## Step 2: Observe ReAct + Bad-JSON Recovery + GSSC Clamping Under a Tight Budget

This single command exercises three critical production mechanics simultaneously:
1. `--simulate-bad-json`: forces Step 1 to emit broken JSON (`{query: broken_json_without_quotes`), verifying that `ToolRegistry` folds the syntax error into a structured observation instead of crashing;
2. `--token-budget 280 --reserved-output 60`: clamps effective input context to `220` tokens, triggering priority drops (`dropped=3`) and envelope-preserving compression (`compressed=1`) from Step 3 onward;
3. Envelope protection: `[tool:search_knowledge ok=true]` stays intact across compression so the agent progresses cleanly instead of looping blindly.

```bash
# macOS / Linux (Bash)
cd content/example-projects/en/hello-agents/examples
python3 -B gssc_react_lab.py \
  --mode mock \
  --pattern react \
  --token-budget 280 \
  --reserved-output 60 \
  --simulate-bad-json
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\en\hello-agents\examples"
python -B gssc_react_lab.py `
  --mode mock `
  --pattern react `
  --token-budget 280 `
  --reserved-output 60 `
  --simulate-bad-json
Pop-Location
```

**Observed Trace Excerpt**:

```text
=== GSSC + Dual-Mode Agent Lab (MOCK | react) ===
Goal: Plan a 3-day Kyoto travel itinerary with exact budget calculation and weather check.
[Step 1 | react] ctx=180 tok (dropped=0, compressed=0)
  Thought: Attempting to call search_knowledge (simulated malformed JSON).
  Action:  search_knowledge({query: broken_json_without_quotes)
  Observ.: [tool:search_knowledge ok=false error=Malformed JSON arguments at pos 1: Expecting property name enclosed in double quotes. Provide valid JSON object.]
[Step 2 | react] ctx=219 tok (dropped=0, compressed=0)
  Thought: Gather grounded facts from local knowledge corpus before answering.
  Action:  search_knowledge({"query": "kyoto travel budget", "max_results": 2})
  Observ.: [tool:search_knowledge ok=true] Kyoto 3-Day Transit & Hotel Estimate: Mid-range Kyoto hotel averages 160 USD/night (2 nights = 320 USD)...
[Step 3 | react] ctx=220 tok (dropped=3, compressed=1)
  Thought: Check destination weather so itinerary recommendations match outdoor conditions.
  Action:  fetch_weather({"city": "Kyoto"})
  Observ.: [tool:fetch_weather ok=true] Kyoto: 19C, light breeze, 15% rain chance (ideal for walking outdoor temples).
[Step 4 | react] ctx=220 tok (dropped=3, compressed=1)
  Thought: Use deterministic calculator tool to avoid mental-math errors.
  Action:  calculate({"expression": "320 + 190 + 70 * 3"})
  Observ.: [tool:calculate ok=true] 720
[Step 5 | finish] ctx=220 tok (dropped=3, compressed=1)
  Thought: All travel evidence (lodging/rail, weather, exact budget arithmetic) is verified.
--- Final (final_answer, 3 ms) ---
Kyoto 3-Day Plan (Mock Verified): Estimated total is 720 USD (2 hotel nights = 320 USD, rail/transit = 190 USD, 3 days meals/entries = 210 USD). Weather is 19C with 15% rain chance, suitable for outdoor walking temples.
```

> [!tip] Diagnostic Experiment: Trigger "Budget-Starvation Amnesia" Intentionally
> Re-run the command above with an extreme `--token-budget 180 --reserved-output 60` (`effective_budget = 120`, barely enough for the pinned system prompt and task objective). GSSC will still uphold the 120-token ceiling, yet with zero room left for working observations the agent forgets its completed search and trips `max_steps_exceeded` safely. In production, always emit metrics and alerts on `dropped_blocks` and `compressed_blocks`—never let silent context starvation hide behind a green token ceiling!

---

## Step 3: Compare Plan-and-Solve vs. Reflection on the Identical Runtime

Switch `--pattern` with zero code changes to compare phase structure (`plan → execute → synthesize` vs. `draft → critique → draft → critique`) and context token growth:

```bash
# macOS / Linux (Bash)
cd content/example-projects/en/hello-agents/examples
python3 -B gssc_react_lab.py --mode mock --pattern plan_and_solve
python3 -B gssc_react_lab.py --mode mock --pattern reflection
# Emit machine-readable JSON trace for CI checks or eval pipelines
python3 -B gssc_react_lab.py --mode mock --pattern react --json
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\en\hello-agents\examples"
python -B gssc_react_lab.py --mode mock --pattern plan_and_solve
python -B gssc_react_lab.py --mode mock --pattern reflection
# Emit machine-readable JSON trace for CI checks or eval pipelines
python -B gssc_react_lab.py --mode mock --pattern react --json
Pop-Location
```

Observe the structural contrast:
- **`plan_and_solve`** explicitly emits a 3-item plan at `Step 0 | plan`, executes each planned step deterministically across `Steps 1–3`, and synthesizes the final response at `Step 4 | synthesize`.
- **`reflection`** starts with a vague initial draft (`roughly 700 USD`), gets rejected by `Step 1 | critique` (`REVISE: ...`), upgrades to exact itemized totals (`720 USD`, `19C`, `15% rain`) in `Step 2 | draft`, and wins `APPROVED`. Passing `--max-reflections 0` confirms it terminates cleanly with `max_reflections_exceeded` instead of looping forever.

---

## Step 4: Verify Live-Mode Fail-Closed Guard & Optional Real API Run

### 4.1 Verify Fail-Closed Missing-Key Behavior

Run `--mode live` with `OPENAI_API_KEY` unset to verify that the script refuses immediately with exit code `2` and opens zero network sockets:

```bash
# macOS / Linux (Bash)
cd content/example-projects/en/hello-agents/examples
env -u OPENAI_API_KEY python3 -B gssc_react_lab.py --mode live --goal "Check Kyoto weather"
echo "exit_code=$?"
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\en\hello-agents\examples"
$prev = $env:OPENAI_API_KEY
Remove-Item Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
python -B gssc_react_lab.py --mode live --goal "Check Kyoto weather"
Write-Host "exit_code=$LASTEXITCODE"
if ($null -ne $prev) { $env:OPENAI_API_KEY = $prev }
Pop-Location
```

### 4.2 Optional: Connect Any OpenAI-Compatible Endpoint (OpenAI / DeepSeek / Local Ollama / vLLM)

With your own API key or a local compatible gateway, run the exact same `ToolRegistry`, `MemoryStore`, and `GSSCContextBuilder` against a live model:

```bash
# macOS / Linux (Bash) — replace YOUR_API_KEY in your shell only; never commit keys to Git
export OPENAI_API_KEY="YOUR_API_KEY"
export OPENAI_BASE_URL="https://api.openai.com/v1"   # or compatible gateway / local http://127.0.0.1:11434/v1
python3 -B gssc_react_lab.py \
  --mode live \
  --model "gpt-4o-mini" \
  --pattern react \
  --token-budget 1200 \
  --goal "Plan a 3-day Kyoto trip using the tools to check costs, weather, and calculate the exact total."
```

```powershell
# Windows (PowerShell 7) — session-scoped only; never commit secrets
$env:OPENAI_API_KEY = "YOUR_API_KEY"
$env:OPENAI_BASE_URL = "https://api.openai.com/v1"   # or compatible gateway / local http://127.0.0.1:11434/v1
python -B gssc_react_lab.py `
  --mode live `
  --model "gpt-4o-mini" `
  --pattern react `
  --token-budget 1200 `
  --goal "Plan a 3-day Kyoto trip using the tools to check costs, weather, and calculate the exact total."
```

> [!warning] Security & Spend Hygiene
> 1. Never hard-code real API keys in source files, Markdown notes, or committed `.env` files.
> 2. Keep `--max-steps 6` and `--token-budget 1200` modest during live experiments to cap unintended token spend.

---

## Companion Lab vs. Production System Upgrade Path

| Subsystem | Companion Lab (`gssc_react_lab.py`) | Production-Grade Upgrade | Paired v3 Course |
| :--- | :--- | :--- | :--- |
| **Token Estimation** | Zero-dependency conservative English/CJK heuristic | Model-exact tokenizer + server-reported `usage` reconciliation | [[Knowledge/AI Agent Engineer/docs-EN/context-engineering/00-index\|Context Engineering]] |
| **Memory & Recall** | In-memory store + lexical/importance/recency scoring | Hybrid BM25 + dense embeddings + reranker + graph + tenant ACL pre-filter | [[Knowledge/AI Agent Engineer/docs-EN/agent-memory/00-index\|Agent Memory Systems]] |
| **Tool Execution** | Sync local handlers + AST allowlist calculator | Async timeouts/cancellation, MCP clients, container sandboxes, write approvals | [[Knowledge/AI Agent Engineer/docs-EN/mcp/00-index\|MCP]], [[Knowledge/AI Agent Engineer/docs-EN/environment-agents-and-sandboxes/00-index\|Sandboxes]] |
| **Observability** | Terminal traces + `--json` summary | OpenTelemetry GenAI spans + FinOps dashboards + live alerts | [[Knowledge/AI Agent Engineer/docs-EN/observability-and-monitoring/00-index\|OTel Observability]] |

## Hands-On Extension Challenges (Pick 1–2)

1. **Register a New Read-Only Tool with Unit Tests**: Add `convert_currency(amount_usd: float, target_currency: str)` (with a deterministic offline exchange table for `JPY`, `EUR`, `GBP`) to `build_default_tool_registry()`, then add tests in `test_gssc_react_lab.py` covering valid conversion and unknown-currency fail-closed errors.
2. **Add a Duplicate-Call Circuit Breaker**: Track `(tool_name, normalized_args)` inside `DualModeAgent._run_react`. Whenever a model requests the exact same tool and arguments twice in a row, inject a corrective observation nudging it to change strategy or synthesize an answer, and add a unit test verifying the guard fires.

## Self-Check

1. **Why does `safe_calculate()` walk an AST node allowlist via `ast.parse()` rather than calling Python's built-in `eval()`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

Even with `{"__builtins__": {}}`, Python's `eval()` remains exploitable via object hierarchy traversal (such as `().__class__.__bases__[0].__subclasses__()`), enabling arbitrary Remote Code Execution (RCE). Because tool arguments originate from untrusted LLM completions or indirectly injected web pages, `eval()` is a severe security bug. Walking an explicit AST allowlist restricts execution strictly to numeric literals and bounded arithmetic operators, closing the injection surface completely.

</details>

2. **Why is `GSSCContextBuilder.effective_budget` computed as `token_budget - reserved_output_tokens` rather than using the full `token_budget` for prompt input?**

<details>
<summary>Show Reference Answer & Explanation</summary>

A model's context ceiling (or per-turn spend cap) covers **both** input prompt tokens and output completion tokens. Filling 100% of `token_budget` with input messages leaves no room for reasoning traces, structured JSON tool calls, or final synthesis—resulting in truncated, malformed outputs (`finish_reason="length"`). Subtracting `reserved_output_tokens` preserves mandatory generation headroom.

</details>

3. **How does `test_gssc_react_lab.py` verify `OpenAICompatibleClient`'s tool-call JSON parsing with zero network access, and why does that pattern matter in CI?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`OpenAICompatibleClient.__init__` accepts an injected `urlopen_fn` transport hook, allowing tests to return a lightweight `_FakeHTTPResponse` stub. This tests request formatting, auth header wiring, Chat Completions response decoding, `tool_calls` routing into `ToolRegistry`, and the follow-up completion turn in under 2 milliseconds completely offline—making Tier-A CI fast, free, and immune to external API flakiness.

</details>

4. **Why do we validate the test suite with `python -B -O -W error -m unittest` instead of plain `python -m unittest`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`-O` strips bare `assert` statements, exposing any code that mistakenly uses `assert` for runtime input validation or security checks (which would vanish under optimized production runs). `-W error` converts subtle resource leaks (`ResourceWarning`) and deprecation issues into hard failures, and `-B` keeps the working tree free of stray `.pyc` artifacts.

</details>

## Verified References

- Companion Lab Source & Tests: [gssc_react_lab.py](examples/gssc_react_lab.py) · [test_gssc_react_lab.py](examples/test_gssc_react_lab.py)
- Datawhale `hello-agents` Official Repository: [github.com/datawhalechina/hello-agents](https://github.com/datawhalechina/hello-agents)
- Python 3.12+ Standard Library Reference (`ast`, `urllib.request`, `unittest`): [docs.python.org/3/library/](https://docs.python.org/3/library/)
- Paired v3 Curriculum Courses: [[Knowledge/AI Agent Engineer/docs-EN/python-fundamentals/00-index|Python Foundations]] · [[Knowledge/AI Agent Engineer/docs-EN/llm-api-integration/00-index|LLM API Integration]]

---
Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/05-three-capstone-case-studies|05 Three Capstone Case Studies]] · Back to [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/index|hello-agents Study Overview]]
