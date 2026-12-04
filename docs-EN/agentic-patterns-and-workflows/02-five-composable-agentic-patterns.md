---
title: "Five Composable Agentic Patterns: Chaining, Routing, Parallelization, Orchestrator-Workers, and Evaluator-Optimizer"
tags:
  - agentic-patterns
  - workflows
  - orchestration
  - design-patterns
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Agent设计模式与工作流/02-五大可组合Agentic模式.md
translation_source_hash: 079d4caedc0f939f006be272540f21b66ccc54f912f220a8e0db6b921b86527c
translation_route: zh-CN/Agent设计模式与工作流/02-五大可组合Agentic模式
translation_default_route: zh-CN/Agent设计模式与工作流/02-五大可组合Agentic模式
---

# Five Composable Agentic Patterns: Chaining, Routing, Parallelization, Orchestrator-Workers, and Evaluator-Optimizer

> [!abstract] Core Mental Model
> - **Production agent systems are not built on one monolithic mega-prompt**; they are assembled like LEGO bricks from five composable control-flow primitives.
> - **Split a step only to reduce cognitive load, cut wall-clock latency, or insert a hard programmatic gate**: breaking one call into three without gates, specialization, or parallelism simply pays triple input-context cost for nothing.
> - **Every pattern obeys one data-plane discipline**: pass typed structured contracts between stages rather than dumping raw chat transcripts downstream.

## Why Monolithic Prompts Eventually Collapse

Try stuffing an entire enterprise workflow into a single prompt—"read this 20-page RFP, check legal eligibility, extract 15 technical requirements, compare against our product matrix, draft a pricing strategy, and verify zero prohibited competitor claims"—and even frontier reasoning models exhibit three failure modes:

1. **Attention dilution (lost in the middle)**: once instructions cross 30+ constraints, satisfying pricing logic silently drops a compliance rule buried in paragraph four.
2. **Opaque debugging**: when output quality regresses, you cannot tell whether requirement extraction failed or comparison logic drifted; tweaking one line often breaks another section.
3. **Cost and latency mismatch**: trivial classification and deep synthesis are forced onto the same slow, expensive model tier.

Anthropic's *Building Effective Agents* distilled the vast majority of reliable production architectures into **five composable agentic patterns**. Experienced agent engineers treat these patterns as language-agnostic building blocks rather than locking themselves into heavy black-box frameworks.

## Pattern Topologies and Operational Boundaries

```mermaid
flowchart TD
    subgraph P1["1. Prompt Chaining (Sequential + Gate)"]
        C1["Step A"] --> G1{"Deterministic Gate"}
        G1 -- "Pass" --> C2["Step B"]
        G1 -- "Fail" --> CF["Fail Fast / Fallback"]
    end

    subgraph P2["2. Routing (Intent Dispatch)"]
        R0["Lightweight Router"] --> R1["Path 1 (Small Model)"]
        R0 --> R2["Path 2 (Domain RAG)"]
        R0 --> R3["Path 3 (Frontier Reasoning)"]
    end

    subgraph P3["3. Parallelization (Fan-Out / Join)"]
        PA["Input"] --> PB1["Slice / Aspect 1"]
        PA --> PB2["Slice / Aspect 2"]
        PA --> PB3["Slice / Aspect 3"]
        PB1 --> PJ["Aggregate / Vote"]
        PB2 --> PJ
        PB3 --> PJ
    end
```

```mermaid
flowchart TD
    subgraph P4["4. Orchestrator-Workers (Dynamic Decomposition)"]
        O["Orchestrator (Plans Subtasks)"] --> W1["Worker 1"]
        O --> W2["Worker 2"]
        O --> WN["Worker N"]
        W1 --> S["Synthesizer"]
        W2 --> S
        WN --> S
    end

    subgraph P5["5. Evaluator-Optimizer (Refinement Loop)"]
        GEN["Generator (Draft)"] --> EV{"Evaluator (Rubric Check)"}
        EV -- "Pass or Max Iterations" --> OUT["Final Output"]
        EV -- "Fail + Actionable Defects" --> GEN
    end
```

### 1. Prompt Chaining (with Programmatic Gates)

Decompose a multi-stage task into ordered steps where **deterministic code validates each stage's output (a Gate) before passing it downstream**.

- **Best fit**: extract contract clauses into JSON -> validate dates and currency sums in Python -> draft a risk brief from validated JSON -> localize into target language.
- **Core payoff**: trades predictable latency for high per-step accuracy and clean intermediate observability.
- **Anti-pattern**: "fake chaining" with no gates, no model tiering, and no context pruning—just copying 3,000 tokens of prose from step 1 verbatim into step 2.

### 2. Routing

Classify incoming requests with a fast, inexpensive front-door router (small structured model, rules engine, or embedding classifier) and dispatch each class to specialized prompts, tools, or model tiers.

- **Best fit**: customer support ingress separating order lookups (deterministic SQL workflow), billing disputes (policy RAG + escalation), and technical debugging (bounded agent); or complexity-based routing between fast mini models and frontier reasoning models.
- **Core payoff**: eliminates cross-task prompt interference while typically cutting blended token spend by 50%–80%.
- **Mandatory guardrail**: always wire a **`low_confidence` / fallback route**. When router confidence drops below threshold, degrade safely to clarification or human triage rather than misrouting.

### 3. Parallelization (Sectioning and Voting)

Parallelization serves two distinct architectural goals:
- **Sectioning**: split independent dimensions or document chunks across concurrent calls, cutting latency from $\sum t_i$ to $\max(t_i)$. A classic pattern is running business answer generation in parallel with an independent safety/policy guardrail check.
- **Voting**: evaluate the same high-stakes question concurrently across $k$ diverse prompts or model families and aggregate via majority vote or conservative veto (e.g., blocking a deployment if any security reviewer flags a critical flaw).

### 4. Orchestrator-Workers

Unlike static Sectioning, **the set and count of subtasks cannot be known until runtime**. A central Orchestrator inspects the input and produces a dynamic work plan; stateless Workers execute subtasks concurrently; a Synthesizer reconciles and merges outputs.

- **Best fit**: migrating an authentication middleware across an unknown number of repository files, or running deep multi-source research where sub-questions depend on the user's query.
- **Mandatory guardrail**: cap fan-out (`max_workers`) and prohibit recursive worker-spawning by default so an ambiguous prompt cannot trigger exponential token burn.

### 5. Evaluator-Optimizer

A Generator produces a candidate artifact, an isolated Evaluator scores it against an explicit rubric (or deterministic tool output) and returns concrete defects, and the Generator revises iteratively until passing or hitting `max_iterations`.

- **Two strict prerequisites**:
  1. **Verification is easier than generation**: style-sensitive translation, SQL query optimization, or code generation verified by linters and tests.
  2. **Feedback is localized and actionable**: "make it more professional" causes drift; "paragraph 2 omits the SLA penalty clause from Section 4.1" drives convergence.

## Practical Code: Composing Three Patterns in Pure Python `asyncio`

Production systems rarely stop at a single pattern. Below is a compact, framework-free Python 3.12+ pipeline composing **Routing + Parallel Sectioning + Evaluator-Optimizer** with explicit concurrency limits, timeouts, and regression protection:

```python
import asyncio
from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import BaseModel, Field


class RouteDecision(BaseModel):
    category: Literal["faq", "legal_review", "engineering_rfc"]
    confidence: float = Field(ge=0.0, le=1.0)


class ReviewFeedback(BaseModel):
    passed: bool
    issues: list[str] = Field(default_factory=list)
    score: int = Field(ge=1, le=5)


@dataclass(frozen=True)
class PipelineResult:
    route: str
    draft: str
    checks: dict[str, str]
    iterations: int
    status: Literal["approved", "needs_human_review", "fast_path"]


class ModelGateway(Protocol):
    async def route(self, text: str) -> RouteDecision: ...
    async def run_check(self, aspect: str, text: str) -> str: ...
    async def generate_draft(self, text: str, checks: dict[str, str], feedback: list[str]) -> str: ...
    async def evaluate_draft(self, text: str, draft: str) -> ReviewFeedback: ...


async def run_composed_review_pipeline(
    document: str,
    gateway: ModelGateway,
    *,
    max_revisions: int = 3,
    concurrency_limit: int = 4,
) -> PipelineResult:
    # Pattern 1: Routing — fail safe to human review when confidence is low
    decision = await gateway.route(document)
    if decision.confidence < 0.75:
        return PipelineResult(
            route="uncertain",
            draft="",
            checks={"router": f"low confidence ({decision.confidence:.2f})"},
            iterations=0,
            status="needs_human_review",
        )

    if decision.category == "faq":
        # Fast path for straightforward FAQs; skip unnecessary multi-step overhead
        fast_answer = await gateway.generate_draft(document, {}, [])
        return PipelineResult("faq", fast_answer, {}, 1, "fast_path")

    # Pattern 2: Parallel Sectioning — bounded concurrency + per-branch timeout
    semaphore = asyncio.Semaphore(concurrency_limit)
    aspects = (
        ("compliance", "pii_scan", "terminology")
        if decision.category == "legal_review"
        else ("architecture", "security", "cost_impact")
    )

    async def bounded_check(aspect: str) -> tuple[str, str]:
        async with semaphore:
            result = await asyncio.wait_for(gateway.run_check(aspect, document), timeout=15.0)
            return aspect, result

    check_pairs = await asyncio.gather(*(bounded_check(a) for a in aspects))
    checks = dict(check_pairs)

    # Pattern 3: Evaluator-Optimizer — bounded retries with best-draft tracking
    feedback_issues: list[str] = []
    best_draft = ""
    best_score = 0

    for iteration in range(1, max_revisions + 1):
        draft = await gateway.generate_draft(document, checks, feedback_issues)
        review = await gateway.evaluate_draft(document, draft)

        if review.score >= best_score:
            best_score = review.score
            best_draft = draft

        if review.passed:
            return PipelineResult(decision.category, draft, checks, iteration, "approved")

        # Stop immediately if evaluator rejects without actionable defects
        if not review.issues:
            break
        feedback_issues = review.issues

    return PipelineResult(
        route=decision.category,
        draft=best_draft,
        checks=checks,
        iterations=max_revisions,
        status="needs_human_review",
    )
```

Notice four production details often skipped in toy demos:
1. **Semaphore throttling**: unbounded `asyncio.gather` fan-outs quickly trigger HTTP `429 Too Many Requests` cascades.
2. **Best-draft retention**: refinement loops frequently fix issue A while regressing section B; tracking `best_draft` prevents returning a worse final attempt.
3. **Early exit on empty critique**: if the evaluator fails a draft without listing concrete defects, another loop burns tokens blindly.
4. **Structured handoffs**: parallel findings flow into generation as a crisp `dict[str, str]` contract rather than raw conversation dumps.

### Local Latency Sanity Check

You can observe the wall-clock difference between sequential chaining and concurrent sectioning directly from your shell:

```bash
# macOS / Linux (Bash)
python3 -B -c "import asyncio, time; async def work(): await asyncio.sleep(0.2);
async def main():
    t0 = time.perf_counter(); [await work() for _ in range(4)]; print(f'sequential: {time.perf_counter()-t0:.2f}s')
    t0 = time.perf_counter(); await asyncio.gather(*(work() for _ in range(4))); print(f'parallel:   {time.perf_counter()-t0:.2f}s')
asyncio.run(main())"
```

```powershell
# Windows (PowerShell)
python -B -c "import asyncio, time
async def work(): await asyncio.sleep(0.2)
async def main():
    t0 = time.perf_counter()
    for _ in range(4): await work()
    print(f'sequential: {time.perf_counter()-t0:.2f}s')
    t0 = time.perf_counter()
    await asyncio.gather(*(work() for _ in range(4)))
    print(f'parallel:   {time.perf_counter()-t0:.2f}s')
asyncio.run(main())"
```

## Engineering Tradeoffs Across the Five Patterns

| Pattern | End-to-End Latency | Token Cost Multiplier | Predictability | Most Common Failure Mode |
| --- | --- | --- | --- | --- |
| **Chaining** | Sum of stages $\sum t_i$ | $1.5\times \text{–} 3\times$ | High | Missing gates let early extraction errors cascade; bloated raw context passed forward |
| **Routing** | Router + chosen branch | Net reduction ($0.3\times \text{–} 0.7\times$) | High | Missing low-confidence fallback; silent misrouting with no recovery path |
| **Parallelization** | Slowest branch $\max(t_i)$ | $k\times$ fan-out | High | Provider `429` storms from uncapped concurrency; one failed branch aborting the whole join |
| **Orchestrator-Workers** | Plan + $\max(t_{\text{worker}})$ + synthesis | $3\times \text{–} 10\times$ | Medium | Over-fragmenting into 20 tiny subtasks; contradictory terminology across workers |
| **Evaluator-Optimizer** | Turn latency $\times$ rounds | $2\times \text{–} 6\times$ | Medium-High | **Self-preference bias**: using the same weak model in shared context to grade its own work |

> [!warning] Watch Out for "Mutual Admiration" in Evaluator-Optimizer Loops
> Without external deterministic checks (compilers, linters, schema validators), asking the same model inside the same conversation to critique its own draft often produces rubber-stamped approvals. Always push objective checks into deterministic code first; when LLM evaluation is necessary, isolate the evaluator's context, supply a crisp negative checklist, or cross-evaluate with a different model family.

## Self-Check

1. Your pull-request review bot checks four dimensions on every PR: security vulnerabilities, SQL performance regressions, naming-convention compliance, and documentation updates. Should you use Prompt Chaining or Parallelization (Sectioning), and how should partial failures be handled?

<details>
<summary>Show Reference Answer & Explanation</summary>

Use **Parallelization (Sectioning)**.

- **Why**: the four review dimensions are mutually independent. Running them concurrently cuts wall-clock time from the sum of four calls to the slowest single call, while giving each reviewer a focused, low-noise checklist that outperforms a single combined prompt.
- **Failure isolation**: wrap each branch with timeouts and `return_exceptions=True` (or structured error wrappers). If the documentation check times out transiently, mark that specific dimension `incomplete` and still publish the completed security and SQL findings instead of discarding the entire run.

</details>

2. What is the clearest boundary separating static Parallelization (Sectioning) from Orchestrator-Workers?

<details>
<summary>Show Reference Answer & Explanation</summary>

Whether **the set of subtasks can be enumerated statically at code-authoring time**.

- If every input always runs the same fixed checks (security, legal, finance), use **Sectioning**: zero planning latency and completely predictable fan-out.
- If the work breakdown depends on inspecting the input first—such as migrating an auth library across whichever repository files happen to import it—you need **Orchestrator-Workers** to discover the subtask list dynamically before fanning out.

</details>

3. In an Evaluator-Optimizer loop, the evaluator flags 3 defects in round 1, the generator fixes them, and then in round 2 the evaluator invents 3 brand-new stylistic nitpicks—causing the loop to exhaust `max_revisions` every time. How do you fix this?

<details>
<summary>Show Reference Answer & Explanation</summary>

This is **unbounded critique drift**, solved with four concrete controls:

1. **Split rubric items into blockers vs. suggestions**: only blocker failures trigger another revision; stylistic preferences are logged without blocking approval.
2. **Scope subsequent evaluations**: from round 2 onward, instruct the evaluator to verify whether prior blockers were resolved and whether regressions appeared, rather than brainstorming fresh criteria.
3. **Require monotonic progress**: if blocker counts do not drop across consecutive rounds, halt early and return the highest-scoring `best_draft`.
4. **Move objective rules into code**: word counts, forbidden terms, schema compliance, and citation ID verification belong in deterministic validators, never in an LLM critique loop.

</details>

## References

- Anthropic Engineering, *Building Effective Agents* (2024): https://www.anthropic.com/engineering/building-effective-agents
- Python Official Documentation, *asyncio Synchronization Primitives*: https://docs.python.org/3/library/asyncio-sync.html
- Related Lessons: [[agentic-patterns-and-workflows/01-workflow-vs-agent-decision-framework|01-Workflows vs. Agents]] and [[agentic-patterns-and-workflows/03-planning-reflection-and-stopping-conditions|03-Planning, Reflection, and Stopping Conditions]]
