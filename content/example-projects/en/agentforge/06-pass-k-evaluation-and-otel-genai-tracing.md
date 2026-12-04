---
title: "06 Pass@k/Pass^k Evaluation & OTel GenAI Tracing"
tags:
  - AgentForge
  - evaluation
  - pass-at-k
  - pass-pow-k
  - opentelemetry
  - observability
  - llmops
difficulty: advanced
estimated_minutes: 35
lang: en
translation_key: examples/agentforge/06-Pass-k可靠性评测与OTel-GenAI追踪.md
translation_route: zh-CN/examples/agentforge/06-Pass-k可靠性评测与OTel-GenAI追踪
translation_default_route: zh-CN/examples/agentforge/06-Pass-k可靠性评测与OTel-GenAI追踪
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
translation_source_hash: 23294d60eb8a76d2a0f789f52a243ac2bfc031d6f66e1633ae8ffa3445cb152d
---

# 06 Pass@k/Pass^k Evaluation & OTel GenAI Tracing

> [!abstract] Core Mental Model
> - **`Pass@k` measures capability ceiling while `Pass^k` measures production reliability—and the exact same agent can look worlds apart across the two**: For an agent succeeding 4 out of 5 runs (80% per-trial), `Pass@3 = 1.000` looks flawless while `Pass^3 = 0.512` means nearly a coin flip across three consecutive requests.
> - **An agent without structured traces is a black box**: Emitting OpenTelemetry GenAI semantic spans (`gen_ai.operation.name = invoke_agent | chat | execute_tool`) stitches every LLM call, tool execution, checkpoint pause, and resumed step into a parent-child tree you can actually debug.
> - **Opt-in content capture (`capture_content=False`) is the observability privacy baseline**: Record span topology, latency, model IDs, token counts, tool names, and error types by default—never dump raw prompts or tool payloads full of PII and secrets into shared telemetry stores unless explicitly gated and redacted.

## Problem & Intuition: Why an Agent With "95% Eval Score" Still Gets Paged in Production

During the final mile before launch, teams routinely run into two seemingly separate problems that share the same root cause—blind spots in measurement:

1. **Shipping production SLAs on exploratory metrics**: Teams report `Pass@k` (succeed at least once in $k$ attempts) borrowed from offline code synthesis. Real customers using a refund, ticketing, or release agent do not tolerate "retry three times and hope once works." That is why AgentForge's own sample policy doc states: **`Production deploys require Pass^3 >= 0.80`**.
2. **Debugging incidents from unstructured stdout logs**: When a user reports "that approval run stalled for 14 seconds," digging through plain `print()` statements cannot tell you whether latency came from model inference (`chat`), a slow downstream API (`execute_tool`), or an intentional pause at `waiting_approval` followed by a resumed turn.

Milestone 6 completes the loop with `compute_pass_metrics` and `GenAITracer`—combining honest reliability release gates with industry-standard OpenTelemetry GenAI traces.

## Architecture & Mechanism

### 1. Three-Level OpenTelemetry GenAI Span Tree (All 7 Spans From `run_demo`)

Remember `"spans": 7` from running `python agentforge_core.py --mode mock` in the [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/index|Overview]]? Here is the exact parent-child tree emitted under `trace_id="demo-trace-001"`:

```mermaid
flowchart TD
    Trace["Trace ID: demo-trace-001 (capture_content=False)"]

    subgraph Run1["Phase 1: Initial Run Until HITL Pause"]
        S1["Span #1: invoke_agent (status=OK, final_phase=waiting_approval)"]
        S2["Span #2: chat (step=1, in=120, out=28, finish=stop)"]
        S3["Span #3: execute_tool (gen_ai.tool.name=search_kb, status=OK)"]
        S4["Span #4: chat (step=2, in=210, out=32 -> triggers write pause)"]
        S1 --> S2
        S1 --> S3
        S1 --> S4
    end

    subgraph Run2["Phase 2: Checkpoint Restore & Approved Resume"]
        S5["Span #5: invoke_agent (status=OK, final_phase=completed)"]
        S6["Span #6: execute_tool (gen_ai.tool.name=deploy_release, status=OK)"]
        S7["Span #7: chat (step=3, in=260, out=24, finish=stop)"]
        S5 --> S6
        S5 --> S7
    end

    Trace --> S1
    Trace --> S5
```

Notice the clean distributed-tracing semantics across checkpoints: both `invoke_agent` root spans share the same `trace_id`, capturing the two active compute intervals separately (so a two-hour human approval wait does not distort tool latency histograms) while preserving one unbroken causal trace.

### 2. Mathematical Contrast: `Pass@k` vs. `Pass^k`

Given $n$ independent trials of a task with $c$ successes and empirical single-run pass rate $\hat{p} = c / n$:

1. **Unbiased $\text{Pass@}k$ (Chen et al., Codex)** — probability that **at least 1 of $k$** samples drawn without replacement succeeds:

$$\text{Pass@}k = 1 - \frac{\binom{n - c}{k}}{\binom{n}{k}}$$

When total failures $n - c < k$, drawing $k$ failures is impossible, so $\text{Pass@}k = 1.0$.

2. **$\text{Pass}^k$ (Yao et al., $\tau$-bench)** — reliability that **all $k$ independent runs succeed consecutively**:

$$\text{Pass}^k = \hat{p}^k = \left(\frac{c}{n}\right)^k$$

Plug in the test fixture `[True, True, True, False, True]` ($n=5, c=4, k=3$) from `test_pass_at_k_and_pass_pow_k_metrics`:

- Single-trial pass rate: $\hat{p} = 4 / 5 = 0.8000$
- $\text{Pass@}3 = 1.0000$ (since only 1 trial failed, every subset of 3 contains a success)
- $\text{Pass}^3 = 0.8^3 = 0.5120$ (barely better than 50/50 across three consecutive executions)

Now invert the SLA target: meeting $\text{Pass}^3 \ge 0.80$ demands a single-run success rate of:

$$p \ge 0.80^{1/3} \approx 0.9283 \text{ (92.8\%)}$$

Meeting $\text{Pass}^5 \ge 0.90$ requires pushing per-run reliability all the way to $0.90^{1/5} \approx 0.9791$ (**97.9%**). That exponential gap is why production release gates must track `Pass^k`, not cherry-picked `Pass@k`.

## Code Walkthrough

### 1. Zero-Dependency OTel GenAI Tracer (`GenAISpan` & `GenAITracer`)

From lines 66–132 of [agentforge_core.py](examples/agentforge_core.py):

```python
@dataclass
class GenAISpan:
    trace_id: str
    span_id: str
    parent_span_id: str | None
    name: str
    operation_name: str
    start_ns: int
    end_ns: int = 0
    status: str = "OK"
    attributes: dict[str, Any] = field(default_factory=dict)

    def to_otlp_dict(self) -> dict[str, Any]:
        return {
            "trace_id": self.trace_id,
            "span_id": self.span_id,
            "parent_span_id": self.parent_span_id,
            "name": self.name,
            "start_time_unix_nano": self.start_ns,
            "end_time_unix_nano": self.end_ns,
            "status": self.status,
            "attributes": {
                "gen_ai.operation.name": self.operation_name,
                **self.attributes,
            },
        }
```

Three conventions keep this trace format drop-in compatible with real observability backends:
- **Standard OTel GenAI attribute keys**: `gen_ai.operation.name` (`invoke_agent` / `chat` / `execute_tool`), `gen_ai.conversation.id`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.response.finish_reasons`, `gen_ai.tool.name`, and `error.type`. Collectors feeding Grafana Tempo, Jaeger, Langfuse, or Phoenix parse them out of the box.
- **Non-negative span duration guard**: `span.end_ns = max(span.start_ns, time.time_ns())` prevents negative durations on wall-clock adjustments.
- **Opt-in content capture**: `capture_content: bool = False` by default aligns with OpenTelemetry's privacy guidance—keeping raw prompts and tool payloads out of shared trace stores unless explicitly enabled with scrubbing.

### 2. `compute_pass_metrics` Implementation

```python
def compute_pass_metrics(trial_outcomes: list[bool], k: int) -> dict[str, float]:
    """Compute both Pass@k (at least 1 success in k) and Pass^k (all k consecutive succeed)."""
    n = len(trial_outcomes)
    require(n >= k >= 1, f"Need n >= k >= 1, got n={n}, k={k}")
    c = sum(1 for ok in trial_outcomes if ok)
    pass_rate = c / n
    # Unbiased Pass@k estimator (Chen et al., Codex)
    if n - c < k:
        pass_at_k = 1.0
    else:
        pass_at_k = 1.0 - (math.comb(n - c, k) / math.comb(n, k))
    # Pass^k estimator (Yao et al., TAU-bench): reliability across k independent runs
    pass_pow_k = pass_rate ** k
    return {
        "trials": float(n),
        "successes": float(c),
        "pass_rate": round(pass_rate, 4),
        f"pass@{k}": round(pass_at_k, 4),
        f"pass^{k}": round(pass_pow_k, 4),
    }
```

Using Python's exact integer `math.comb()` avoids factorial overflow, while `require(n >= k >= 1, ...)` guards against invalid inputs like `k=0` or fewer trials than `k`.

## Hands-On Verification: Inspecting OTLP JSON & Reliability Curves

### 1. Run Both Milestone 6 Tests

**Bash (macOS / Linux)**

```bash
cd content/example-projects/en/agentforge/examples
python3 -m unittest \
  test_agentforge.AgentForgeTests.test_pass_at_k_and_pass_pow_k_metrics \
  test_agentforge.AgentForgeTests.test_mock_demo_completes_cleanly -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/en/agentforge/examples
python -m unittest `
  test_agentforge.AgentForgeTests.test_pass_at_k_and_pass_pow_k_metrics `
  test_agentforge.AgentForgeTests.test_mock_demo_completes_cleanly -v
```

### 2. Export Live OTLP Spans & Compare `Pass@k` vs. `Pass^k` Curves

**Bash (macOS / Linux)**

```bash
python3 -c '
import json, agentforge_core as af

for label, outcomes in [
    ("60% agent", [True]*6 + [False]*4),
    ("80% agent", [True]*8 + [False]*2),
    ("95% agent", [True]*19 + [False]*1),
]:
    print(label, af.compute_pass_metrics(outcomes, k=3))

tracer = af.GenAITracer(trace_id="inspect-001")
tools = [af.ToolDefinition("ping", "Echo", ("msg",), "read", lambda a: {"echo": a["msg"]})]
client = af.ScriptedMockClient([
    af.ModelTurnResult("tool_call", "calling", "ping", {"msg": "ok"}, "c1", 40, 12),
    af.ModelTurnResult("final", "done", input_tokens=70, output_tokens=9),
])
af.AgentForgeRuntime(client, tools, tracer=tracer).run(af.AgentState(run_id="r-trace", goal="ping"))
print(json.dumps(tracer.export_otlp_json(), indent=2))
'
```

**PowerShell (Windows)**

```powershell
python -c "import json, agentforge_core as af; [print(lbl, af.compute_pass_metrics(out, k=3)) for lbl, out in [('60% agent', [True]*6+[False]*4), ('80% agent', [True]*8+[False]*2), ('95% agent', [True]*19+[False]*1)]]; tracer = af.GenAITracer(trace_id='inspect-001'); tools = [af.ToolDefinition('ping', 'Echo', ('msg',), 'read', lambda a: {'echo': a['msg']})]; client = af.ScriptedMockClient([af.ModelTurnResult('tool_call', 'calling', 'ping', {'msg': 'ok'}, 'c1', 40, 12), af.ModelTurnResult('final', 'done', input_tokens=70, output_tokens=9)]); af.AgentForgeRuntime(client, tools, tracer=tracer).run(af.AgentState(run_id='r-trace', goal='ping')); print(json.dumps(tracer.export_otlp_json(), indent=2))"
```

Look at the reliability cliff in the output:
- `60% agent`: `pass@3 = 0.9667`, yet `pass^3 = 0.216`;
- `80% agent`: `pass@3 = 1.0`, yet `pass^3 = 0.512`;
- `95% agent`: `pass@3 = 1.0`, and `pass^3 = 0.8574`—only around 95% per-trial accuracy does `Pass^3` clear the 0.80 deployment bar with safety margin.

## Production Hardening Roadmap Across All Six Milestones

You now have a working, tested, dual-mode control plane spanning every core layer of modern agent engineering. Before taking AgentForge into live multi-tenant production traffic, step through this hardening checklist:

| Milestone | AgentForge Teaching Baseline | Production Hardening Checklist |
|---|---|---|
| **M1 Provider** | Sync `urllib.request` + fixed exponential backoff | Async connection pools + Full Jitter + `Retry-After` honoring + multi-provider failover + prompt-cache cost ledger |
| **M2 Runtime** | In-memory `AgentState` + canonical JSON checkpoints | Durable store (PostgreSQL / Temporal) + single-use approval nonces + end-to-end `Idempotency-Key` forwarding |
| **M3 RAG & Memory** | In-memory pre-filter + `hash_embed` + regex guard | Per-tenant partitioned indexes + neural embeddings + cross-encoder rerank + fact contradiction upserts + prompt isolation templates |
| **M4 MCP 2026** | Loopback `ThreadingHTTPServer` + in-memory `tasks` dict | Shared Redis worker queue + UUID task IDs with tenant authz + OAuth 2.1 + cross-checking both `Mcp-Method` and `Mcp-Name` |
| **M5 Coding Harness** | In-process `Path.resolve()` jail + local verifier callback | Ephemeral containers / Firecracker microVMs + read-only acceptance test mounts (anti-reward-hacking) + atomic `os.replace()` |
| **M6 Eval & OTel** | In-memory `GenAITracer` + `Pass@k / Pass^k` calculator | OTLP/gRPC Collector + tail-based sampling (keep 100% of errors/slow traces) + PII scrubbing + CI gates (`Pass^3 >= 0.80` + 0 red-team bypasses) |

## Self-Check Questions

1. **A stakeholder sees `Pass@3 = 0.99` on your staging dashboard and wants to launch an automated expense-reimbursement agent tomorrow. What numbers and reasoning should you present to block premature launch?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- `Pass@3` measures "at least one success out of three tries," which fits human-selected code suggestions—not financial automation where every single run must be trustworthy. Production reliability requires **`Pass^k`**.
- Concrete math: even a 78% single-trial agent hits `Pass@3 > 0.99` across 10 trials, yet its `Pass^3` is only $0.78^3 \approx 0.475$—meaning more than half of all three-transaction sequences experience a failure. Hold launch until `Pass^k` meets your SLA target alongside 100% red-team blocking and HITL write gates.

</details>

2. **Why does `GenAITracer` default to `capture_content=False` rather than capturing prompts and completions by default for easier debugging? How do you safely inspect prompt content when diagnosing a tricky production bug?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Why off by default**: Prompts, retrieved chunks, and tool outputs routinely contain customer PII, legal contracts, proprietary source code, or accidentally leaked tokens. Capturing raw text unconditionally turns a broadly accessible telemetry platform into an uncontrolled sensitive-data lake while multiplying ingestion and storage costs by 10x+.
- **Safe opt-in pattern**: Enable content capture only in staging/red-team environments or on explicitly allowlisted production debug sessions routed through an inline PII/secret redaction pipeline into encrypted, short-TTL (e.g., 7-day) restricted storage.

</details>

3. **Compare the i.i.d. estimator `pass_rate ** k` in `compute_pass_metrics` against the exact without-replacement estimator $\binom{c}{k}/\binom{n}{k}$ when $n=5, c=4, k=3$. How many trials $n$ per task should offline eval suites typically run?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- For $n=5, c=4, k=3$:
  - i.i.d. estimator $\hat{p}^3 = 0.8^3 = 0.512$;
  - Exact without-replacement estimator $\binom{4}{3}/\binom{5}{3} = 4/10 = 0.400$.
  - For small $n$ close to $k$, the without-replacement estimator is stricter, whereas $\hat{p}^k$ estimates consecutive reliability under an i.i.d. Bernoulli model.
- **Practical sizing**: Run at least $n \ge 5\text{–}10$ independent trials per high-stakes benchmark task (with realistic non-zero variance or live tools) and track aggregate means with 95% bootstrap confidence intervals across the suite so single-run noise neither blocks good releases nor ships regressions.

</details>

4. **When a tool handler raises an exception inside `AgentForgeRuntime`, why mark the child `execute_tool` span `status="ERROR"` with `error.type` even though the model may self-correct on the next turn and complete the outer `invoke_agent` span with `status="OK"`?**

<details>
<summary>Show Reference Answer & Explanation</summary>

- Because model self-correction masks underlying tool degradation from top-level task success rates!
- If a downstream tool quietly develops a 35% `TimeoutError` or schema `ValueError` rate, the agent may still recover on retry and finish with `invoke_agent` = `OK`—meanwhile token spend and tail latency silently double. Marking child `execute_tool` spans `ERROR` with `error.type` surfaces silent retry bloat immediately on observability dashboards.

</details>

## Navigation & Related Courses

- Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/05-coding-harness-sandbox-and-verifier-loop|05 Coding Harness Sandbox & Verifier Loop]] · Return: [[Knowledge/AI Agent Engineer/content/example-projects/en/agentforge/index|AgentForge Overview]]
- Related courses: [[Knowledge/AI Agent Engineer/docs-EN/evaluation-framework/00-index|Agent Evaluation Framework & Regression Loops]] · [[Knowledge/AI Agent Engineer/docs-EN/benchmark-design/00-index|Benchmark Design & Contamination-Resistant Evals]] · [[Knowledge/AI Agent Engineer/docs-EN/observability-and-monitoring/00-index|Observability, OTel GenAI Tracing & Monitoring]] · [[Knowledge/AI Agent Engineer/docs-EN/llmops/00-index|LLMOps, Release Governance & FinOps]] · [[Knowledge/AI Agent Engineer/docs-EN/privacy-and-governance/00-index|Privacy Engineering, Compliance & AI Governance]]

## References

- [Chen et al. (2021) — Evaluating Large Language Models Trained on Code (Codex / Unbiased Pass@k, arXiv:2107.03374)](https://arxiv.org/abs/2107.03374)
- [Yao et al. (2024) — τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains (Pass^k, arXiv:2406.12045)](https://arxiv.org/abs/2406.12045)
- [OpenTelemetry — Semantic Conventions for Generative AI Systems (`gen_ai.*`)](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
- [OpenTelemetry — GenAI Agent Spans (`invoke_agent`, `chat`, `execute_tool`)](https://opentelemetry.io/docs/specs/semconv/gen-ai/gen-ai-agent-spans/)
