---
title: "Planning, Reflection, and Stopping Conditions: Plan-and-Solve, Reflexion, and Anti-Loop Design"
tags:
  - agentic-patterns
  - planning
  - reflexion
  - loop-prevention
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: Agent设计模式与工作流/03-规划反思与停止条件.md
translation_source_hash: 995b94709ccd46643791a8b0c6329d79a6f350cd8da7ceb1b7fdd9ab11278ace
translation_route: zh-CN/Agent设计模式与工作流/03-规划反思与停止条件
translation_default_route: zh-CN/Agent设计模式与工作流/03-规划反思与停止条件
---

# Planning, Reflection, and Stopping Conditions: Plan-and-Solve, Reflexion, and Anti-Loop Design

> [!abstract] Core Mental Model
> - **Reflection without external evidence is just self-persuasion**: only grounded reflection anchored in tool errors, failing tests, or schema violations reliably improves accuracy; asking an LLM to "think again" in a vacuum often degrades correct answers.
> - **A plan is a mutable checklist, not a stone tablet**: blindly executing a stale static plan is just as brittle as myopic step-by-step ReAct; production systems combine lightweight explicit plans with bounded replanning.
> - **Never rely on `max_steps` alone to stop a loop**: real anti-loop engineering requires five layered guards—multi-dimensional budgets, duplicate action signatures, stagnation tracking, consecutive-error circuit breakers, and external verifier confirmation.

## Why Autonomous Agents Fall Into "Polite Infinite Loops"

Deploy a freshly built ReAct agent into staging and you will quickly encounter a painfully familiar trace:

```text
Step 4: call search_docs(query="rate limit error 429") -> 0 results
Step 5: Thought: "Let me search the docs again carefully." -> call search_docs(query="rate limit error 429") -> 0 results
Step 6: Thought: "Still nothing, let me check rate limit error 429." -> call search_docs(query="rate limit error 429") -> 0 results
...
Step 20: Budget exhausted -> "Sorry, I ran into an issue."
```

Even harder to spot is **semantic oscillation**: the agent edits config file A, breaking test B; it reverts A to fix test B, breaking test A again; it edits A once more—burning 30 turns and 800K tokens accomplishing zero net progress.

Both failures stem from two root architectural flaws:
1. **No externalized plan or progress anchor**: seeing only the latest observation, the model forgets what it already ruled out and what remains unfinished.
2. **Delegating termination authority to the LLM**: models trained to be relentlessly helpful struggle to admit an unsolvable state and stop gracefully.

## How Planning, Grounded Reflection, and Stop Guards Fit Together

Production agent loops synthesize planning, grounded reflection, and deterministic loop guards into one closed control cycle:

```mermaid
flowchart TD
    TASK["Goal Input"] --> PLAN["1. Plan-and-Solve (Explicit Task Checklist)"]
    PLAN --> EXEC["2. Execute Active Step + Invoke Tool"]
    EXEC --> ENV["Environment Feedback (Tests / API Receipts / Tracebacks)"]
    ENV --> GUARD{"Anti-Loop Guard (Budget / Fingerprints / Stagnation)"}
    GUARD -- "Tripped" --> STOP["Controlled Termination (escalate / partial_result)"]
    GUARD -- "Allowed" --> VERIFY{"Deterministic Verifier Passed?"}
    VERIFY -- "Yes" --> DONE["Verified Completion (completed)"]
    VERIFY -- "No" --> REFLECT["3. Reflexion (Distill Failure Lesson from Evidence)"]
    REFLECT --> REPLAN{"Plan Still Valid?"}
    REPLAN -- "Local adjustment" --> EXEC
    REPLAN -- "Core assumption falsified" --> PLAN
```

### 1. Plan-and-Solve and Adaptive Replanning

Unlike myopic ReAct loops, **Plan-and-Solve** (Wang et al., 2023) asks the model to lay out structured subgoals and dependencies before acting. On 5–20 step tasks, this brings two major engineering wins:
- **Drift resistance**: persisting the checklist in deterministic runtime state and injecting its compact progress summary each turn stops step 8 from forgetting step 1's constraints.
- **Model tiering**: a strong reasoning model can generate the high-level plan once while faster, cheaper models execute straightforward sub-steps (Plan-and-Execute).

The classic pitfall is **blindly following an invalidated plan**. If step 2 reveals that a database table was migrated to a new schema, continuing blindly through steps 3–7 wastes every call. Treat the plan as a stateful artifact (`pending`, `in_progress`, `done`, `blocked`) and allow **bounded replanning** (`max_replans`) only when new tool evidence falsifies an assumption—preserving already completed steps so work is never redone.

### 2. Reflexion: Why External Evidence Makes or Breaks Reflection

**Reflexion** (Shinn et al., 2023) showed that agents can improve across trials without updating model weights by compressing noisy failure traces into concise **verbal episodic lessons** injected into the next attempt.

However, empirical studies (including Huang et al.'s evaluation of LLM self-correction) exposed a critical boundary:
- **Intrinsic self-correction (no external signal)**: asking a model "Are you sure? Double-check your reasoning" with zero external feedback frequently flips correct answers to wrong ones due to sycophantic self-doubt.
- **Grounded reflection (evidence-backed)**: when feedback originates from `pytest` tracebacks, SQL parser errors, JSON Schema failures, or HTTP `400` responses, structured reflection produces substantial pass-rate gains.

**Engineering rule**: never append a blanket "reflect on your answer" call after every turn. Trigger reflection exclusively on objective failure evidence, forcing a crisp structure: *What failed? Which assumption was wrong? Which exact action is now ruled out?*

### 3. Five-Layer Anti-Loop and Stopping Controls

In a production harness, **deterministic code—not the LLM—owns every stopping decision**. Build five independent gates:

1. **Multi-dimensional hard budgets**: enforce `max_steps`, `max_wall_seconds`, `max_total_tokens` (or spend cap), and `max_tool_calls` simultaneously.
2. **Duplicate action signature guard**: hash `(tool_name, canonical_args)`. Repeating the exact same call without an intervening state mutation trips an immediate block or strategy-shift warning.
3. **Stagnation (no-progress) guard**: track a monotonic progress metric (completed plan items, passing tests, unique evidence items). Zero progress across $K$ consecutive steps (e.g., 3) halts the loop.
4. **Consecutive & permanent error circuit breaker**: permanent errors (`401`, `403`, `404`) fail fast instead of guessing arguments; 3 consecutive runtime exceptions trip the breaker.
5. **External verifier sign-off**: an LLM's `finish` call is only a proposal. The runtime marks `completed` only after deterministic verifiers pass.

## Practical Code: A Five-Layer `LoopGuard` in Python 3.12+

The following zero-dependency guard slots cleanly into any agent harness, catching exact loops, `A -> B -> A -> B` oscillations, stagnation, and budget exhaustion:

```python
import hashlib
import json
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Literal


StopReason = Literal[
    "continue",
    "step_budget_exceeded",
    "token_budget_exceeded",
    "time_budget_exceeded",
    "duplicate_action_loop",
    "oscillation_detected",
    "stagnation_detected",
    "consecutive_failures",
]


@dataclass(frozen=True)
class LoopBudget:
    max_steps: int = 12
    max_tokens: int = 60_000
    max_wall_seconds: float = 90.0
    max_consecutive_errors: int = 3
    max_stagnant_steps: int = 3
    max_same_action_repeats: int = 2


@dataclass
class LoopGuard:
    budget: LoopBudget = field(default_factory=LoopBudget)
    started_at: float = field(default_factory=time.monotonic)
    steps: int = 0
    total_tokens: int = 0
    consecutive_errors: int = 0
    stagnant_steps: int = 0
    last_progress_score: int = 0
    action_counts: dict[str, int] = field(default_factory=dict)
    recent_signatures: deque[str] = field(default_factory=lambda: deque(maxlen=6))
    reflections: list[str] = field(default_factory=list)

    @staticmethod
    def action_signature(tool_name: str, args: dict[str, Any]) -> str:
        canonical = json.dumps(
            {"tool": tool_name, "args": args},
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        )
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]

    def check_before_step(self) -> StopReason:
        if self.steps >= self.budget.max_steps:
            return "step_budget_exceeded"
        if self.total_tokens >= self.budget.max_tokens:
            return "token_budget_exceeded"
        if (time.monotonic() - self.started_at) >= self.budget.max_wall_seconds:
            return "time_budget_exceeded"
        return "continue"

    def record_action(
        self,
        *,
        tool_name: str,
        args: dict[str, Any],
        tokens_used: int,
        succeeded: bool,
        progress_score: int,
        is_mutating: bool = False,
    ) -> StopReason:
        self.steps += 1
        self.total_tokens += tokens_used

        # A legitimate state mutation resets read-only duplicate counts so re-running
        # verification commands (e.g., pytest after a patch) is not false-flagged.
        if is_mutating and succeeded:
            self.action_counts.clear()

        sig = self.action_signature(tool_name, args)
        self.action_counts[sig] = self.action_counts.get(sig, 0) + 1
        self.recent_signatures.append(sig)

        if not succeeded:
            self.consecutive_errors += 1
        else:
            self.consecutive_errors = 0

        if progress_score > self.last_progress_score:
            self.last_progress_score = progress_score
            self.stagnant_steps = 0
        else:
            self.stagnant_steps += 1

        if self.consecutive_errors >= self.budget.max_consecutive_errors:
            return "consecutive_failures"
        if self.action_counts[sig] >= self.budget.max_same_action_repeats:
            return "duplicate_action_loop"
        # Detect A -> B -> A -> B flip-flop oscillation
        if len(self.recent_signatures) >= 4:
            r = list(self.recent_signatures)
            if r[-4] == r[-2] and r[-3] == r[-1] and r[-4] != r[-3]:
                return "oscillation_detected"
        if self.stagnant_steps >= self.budget.max_stagnant_steps:
            return "stagnation_detected"
        return self.check_before_step()

    def add_grounded_reflection(self, failure_evidence: str, banned_approach: str) -> None:
        # Cap reflection memory to the latest 3 lessons to avoid context bloat
        entry = f"[Evidence: {failure_evidence}] Do NOT repeat: {banned_approach}"
        self.reflections = (self.reflections + [entry])[-3:]
```

Notice the subtle real-world safeguard `if is_mutating and succeeded: self.action_counts.clear()`. Without it, a coding agent that runs `pytest`, applies a fix, and re-runs the exact same `pytest` command would be falsely killed as a duplicate loop—while `oscillation_detected`, `stagnation_detected`, and `max_steps` still protect against edit-test-revert-test cycles.

### Quick Local Verification of Oscillation Detection

```bash
# macOS / Linux (Bash)
python3 -B -c "
sig_a, sig_b = 'edit_a', 'edit_b'
hist = [sig_a, sig_b, sig_a, sig_b]
oscillating = len(hist) >= 4 and hist[-4] == hist[-2] and hist[-3] == hist[-1] and hist[-4] != hist[-3]
assert oscillating, 'expected oscillation detection'
print('Oscillation guard verified:', hist)
"
```

```powershell
# Windows (PowerShell)
python -B -c "
sig_a, sig_b = 'edit_a', 'edit_b'
hist = [sig_a, sig_b, sig_a, sig_b]
oscillating = len(hist) >= 4 and hist[-4] == hist[-2] and hist[-3] == hist[-1] and hist[-4] != hist[-3]
assert oscillating, 'expected oscillation detection'
print('Oscillation guard verified:', hist)
"
```

## Engineering Tradeoffs Across Planning & Reflection Paradigms

| Paradigm | Best-Fit Workload | Overhead | Key Advantage | Primary Failure Mode |
| --- | --- | --- | --- | --- |
| **Plain ReAct** | Short 2–5 step lookups | Low | Minimal latency and code complexity | Loses track of goals past step 6; repeats failed queries |
| **Static Plan-and-Solve** | Multi-step analysis with stable prerequisites | Medium | Prevents skipped steps; enables model tiering | Blindly marches through broken steps after environment changes |
| **Adaptive Plan-and-Execute** | 5–20 step tasks (research, refactors, triage) | Medium-High | Global coherence plus runtime course-correction | Endless "plan churning" if `max_replans` is uncapped |
| **Grounded Reflexion** | Verifier-rich tasks (code, SQL, API contracts) | High (multi-trial) | Strong pass-rate gains without weight updates | Degrades into hallucinated second-guessing without objective feedback |

> [!tip] Production Rule for Controlled Termination
> When `LoopGuard` halts a run (`stagnation_detected` or `token_budget_exceeded`), **never throw away partial progress with a bare `Max steps reached` error**. Emit a structured `PartialResult` or `needs_human_review` snapshot containing completed steps, verified evidence, and the exact blocker—often a human can supply one missing fact and resume straight from the checkpoint.

## Self-Check

1. In `LoopGuard` above, why do we reset `self.action_counts.clear()` after a successful mutating action? What realistic workflow would break if that line were removed?

<details>
<summary>Show Reference Answer & Explanation</summary>

Removing it breaks legitimate **verify -> mutate -> re-verify** workflows.

- For example, a coding agent runs `run_tests(suite="unit")` (fails), calls `edit_file(...)` to patch the bug (mutating action succeeds), and re-runs `run_tests(suite="unit")` with identical arguments to verify the fix.
- Because the underlying environment changed, repeating the read-only verification command is essential, not a loop. Clearing the duplicate map on successful mutations allows valid re-verification while global budgets, stagnation tracking, and oscillation detection still catch edit-revert cycles.

</details>

2. A team adds a self-reflection step to their customer Q&A agent: after generating every reply, the same model is asked "Are there any mistakes or omissions? Improve this response." Latency doubles, and accuracy drops from 88% to 82%. Why?

<details>
<summary>Show Reference Answer & Explanation</summary>

They triggered **ungrounded intrinsic self-correction**.

- With zero external verification signal (no citation check, tool output, or policy validator), asking "Are there mistakes?" induces sycophantic second-guessing: the model frequently abandons cautious, accurate answers and fabricates more confident-sounding errors.
- Fix it by grounding checks in deterministic validators first (citation existence, numeric agreement with retrieved chunks, prohibited-phrase linting), and invoke targeted revision only when concrete violations are detected.

</details>

3. How do you prevent an adaptive replanning agent from throwing away its entire plan on every minor error and burning its step budget writing revised plans instead of making progress?

<details>
<summary>Show Reference Answer & Explanation</summary>

Constrain replanning along three axes:

1. **Dedicated replan quota**: enforce a strict `max_replans` (e.g., 2), separate from and much smaller than `max_steps`.
2. **Explicit trigger criteria**: handle transient tool errors with local backoff retries; allow replanning only when a structural blocker falsifies an existing plan assumption.
3. **Incremental patching**: lock all `done` steps and artifacts as immutable, permitting edits only to `pending` or `blocked` items so completed work is never repeated.

</details>

## References

- Wang et al., *Plan-and-Solve Prompting: Improving Zero-Shot Chain-of-Thought Reasoning by Large Language Models* (ACL 2023): https://arxiv.org/abs/2305.04091
- Shinn et al., *Reflexion: Language Agents with Verbal Reinforcement Learning* (NeurIPS 2023): https://arxiv.org/abs/2303.11366
- Huang et al., *Large Language Models Cannot Self-Correct Reasoning Yet* (ICLR 2024): https://arxiv.org/abs/2310.01798
- Related Lessons: [[agent-core/00-index|Agent Core Runtime]] and [[coding-agents-and-harness/04-tdd-inner-loop-and-deterministic-verifiers|The Test-Driven Inner Loop]]
