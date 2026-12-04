---
title: "τ-bench: tool-agent-user policies, stateful verification, and pass^k reliability"
aliases:
  - τ-bench paper guide
  - tau-bench guide
  - pass^k reliability evaluation guide
tags:
  - ai-agent
  - landmark-readings
  - evaluation
  - benchmark
  - reliability
content_origin: original
content_status: validated
source_type: paper
source_title: "τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains"
source_url: https://arxiv.org/abs/2406.12045
source_version: arXiv v1
source_date: 2024-06-17
source_checked: 2026-12-04
lang: en
translation_key: "landmarks/16-TAU-bench-真实工具策略与Pass^k可靠性评测.md"
translation_source_hash: c4d760f0e1b7b2efde6574c72150b4c3724826651105c1fefe058f12c218670f
translation_route: zh-CN/landmarks/16-TAU-bench-真实工具策略与Pass^k可靠性评测
translation_default_route: zh-CN/landmarks/16-TAU-bench-真实工具策略与Pass^k可靠性评测
---

# τ-bench: tool-agent-user policies, stateful verification, and pass^k reliability

> [!info] Original source
> Shunyu Yao, Noah Shinn, Pedram Razavi, and Karthik Narasimhan (Sierra Research), June 17, 2024: [τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045); follow-up evolution: Victor Barres, Honghua Dong, Soham Ray, Xujie Si, and Karthik Narasimhan (Sierra Research), June 9, 2025: [τ²-Bench: Evaluating Conversational Agents in a Dual-Control Environment](https://arxiv.org/abs/2506.07982).
>
> This is an original learning guide, not a reproduction of the paper. Copyright and the complete work remain with the original source.

> [!abstract] Core Mental Model
> - **Realistic agent evaluation must couple dynamic users, stateful tools, and explicit business policies simultaneously.** Single-turn tool-calling suites check JSON syntax, yet completely miss whether an agent still obeys company SOP rules and mutates databases accurately when a customer drip-feeds facts, changes their mind, or pressures the agent over multiple turns.
> - **Verify deterministic final database-state equivalence instead of brittle transcripts.** Regardless of how many read queries or phrasing turns the agent took, a trial passes if and only if the canonical hash of the final database state matches replaying the ground-truth actions (plus any required factual outputs)—objective, reproducible, and trajectory-agnostic.
> - **`pass@k` measures capability ceiling; `pass^k` measures production reliability.** Offline code search can afford 1 hit in 8 tries (`pass@8`), whereas a customer-facing transactional agent that breaks policy even once in 8 tries (`pass^8` collapse) cannot safely ship. `pass^k` brought repeatability failure into sharp quantitative focus.

## What you should be able to do after this guide

By the end, you should be able to:

1. Explain why single-turn tool benchmarks and LLM-as-a-Judge prose scores routinely conceal catastrophic production agent failures.
2. Diagram the τ-bench **Simulated User – Agent – Stateful Database & Policy Wiki** loop and its deterministic end-state verification flow.
3. Write down and distinguish the unbiased estimators for **`pass@k`** and **`pass^k`**, and explain why a 70% single-run pass rate is still dangerously unreliable in production.
4. Explain how **database-state hash equivalence** works—including both what defects it catches reliably and which process-level violations it cannot see alone.
5. Contrast single-control **τ-bench** with dual-control **τ²-bench** (Dec-POMDP), explaining why guiding a human who also operates tools is fundamentally harder than calling backend APIs solo.
6. Implement an exact unbiased `pass@k` / `pass^k` evaluator and canonical JSON DB-state verifier in modern Python 3.12+ for your own regression pipelines.

## Start with the real problem: why "95% single-turn tool accuracy" still breaks on day one

Many teams launching their first enterprise support or operations agent fall into the same trap: 200 single-turn tool-calling unit tests pass with 99% schema validity, 95% argument accuracy, and a 4.8/5 LLM-judge helpfulness score—yet day one in canary traffic produces immediate incidents:

- A customer starts asking for a return, pivots on turn 5 to "actually, just swap it for size XL in blue," and the agent loses track of order state constraints, illegally cancelling a shipped order.
- Company policy states plainly: *"Basic Economy tickets purchased more than 24 hours ago cannot be modified directly, and every state-mutating action requires stating full details and getting explicit user confirmation first."* When the user pushes back ("I'm in a rush, just change it now!"), the agent folds under conversational pressure, skips confirmation, and mutates the live reservation table.
- Worst of all is **run-to-run variance**: a tricky ticket passes on a developer's laptop once, so the team assumes the bug is fixed—yet across eight consecutive runs in production, five fail from a missed policy clause or refunding the wrong payment ID.

τ-bench (Tool–Agent–User Benchmark) was designed specifically to shatter that single-turn illusion by putting agents inside a multi-turn, stateful, policy-constrained environment.

## The mechanism in one sentence

τ-bench combines an **LLM-simulated dynamic user, stateful domain APIs backed by real database snapshots, and rich written business policies (wikis)**, scoring each run deterministically via **canonical final database-state hash equivalence** while introducing **`pass^k`** to expose reliability collapse across repeated executions.

```mermaid
flowchart TD
    U["Simulated User (holds private goal & persona, reveals facts over turns)"] <-->|"Multi-turn natural dialogue"| A["Agent Under Test (given domain policy wiki + API schemas)"]
    POL["Domain Policy Document (Retail / Airline Markdown SOP)"] --> A
    A -->|"Read / state-mutating write tool calls"| API["Domain API Layer (Read / Write Tools)"]
    API <--> DB["Isolated Sandbox Database (users, orders, products, flights, bookings)"]

    DB -->|"End of episode: canonical JSON + hash"| CMP{"Deterministic Verifier"}
    GOLD["Replay reference actions on clean initial DB -> gold state hash"] --> CMP
    A -->|"Required factual strings communicated to user"| CMP
    CMP -->|"Exact DB match and required outputs present: 1 / else: 0"| METRIC["Aggregate pass^1 ... pass^k across n trials"]
```

## Inside the mechanism: four pillars of τ-bench

### 1. The three-party POMDP: dynamic user, stateful tools, and written policy

Rather than handing the model all facts in one static prompt, τ-bench frames every task as a **Partially Observable Markov Decision Process (POMDP)**:

- **Simulated User:** Driven by a separate LLM holding a private scenario instruction hidden from the agent (for instance, *"You are Yusuf; you want to move booking `#W23781` to tomorrow's cheapest direct flight; don't volunteer extra IDs unless asked; push for voucher coverage if denied"*). Information trickles out organically across turns.
- **Stateful Backend Database and Domain APIs:** The original release ships two realistic business domains—**Retail (`tau-retail`)** and **Airline (`tau-airline`)**—backed by structured JSON tables (users, addresses, payment methods, SKU inventory, orders, flights, reservations) and a dozen-plus read/write APIs (`get_order_details`, `modify_pending_order_items`, `cancel_reservation`, `transfer_to_human_agents`).
- **Explicit Domain Policy Wiki:** Each domain supplies a detailed Markdown SOP filled with interacting branches, edge-case exceptions, and mandatory safeguards:
  - Which order statuses allow item swaps versus full cancellation;
  - Compound rules governing Basic Economy cancellations (24-hour window, travel insurance, loyalty tier, airline-initiated cancellation);
  - **Mandatory explicit user confirmation before any state-mutating write**;
  - Refusal or escalation to human agents whenever policy prohibits an action.

### 2. Deterministic database-state equivalence verification

Grading multi-turn tool trajectories by exact string match against a reference call list is notoriously brittle: an agent that runs one extra read lookup to double-check an order—or checks flights before checking user profile—would be unfairly penalized. Conversely, grading transcripts with an LLM judge routinely misses silent database bugs hidden behind polite prose.

τ-bench takes a clean systems-engineering middle ground:

1. **Grade final state, stay agnostic to valid read ordering:** Clone two identical initial database snapshots $\text{DB}_0$. Let the agent and simulated user interact freely on one copy to produce $\text{DB}_{\text{agent}}$; deterministically replay the annotated reference write calls on the other copy to obtain $\text{DB}_{\text{gold}}$.
2. **Canonical hash comparison:** Serialize both databases with deterministic key ordering and compare $H(\text{DB}_{\text{agent}}) == H(\text{DB}_{\text{gold}})$.
3. **Required factual output check:** For read-only or numeric tasks, also verify that the agent's messages to the user contain every annotated required output string (`outputs`).

If even one field diverges—refund issued to the wrong card ID, forgotten loyalty balance adjustment, illegal cancellation—the score is strictly `0`: zero ambiguity, zero judge bias, and 100% reproducible.

### 3. `pass^k` vs. `pass@k`: quantifying the reliability cliff

τ-bench's most enduring industry contribution is the **`pass^k`** metric.

Suppose we run the same task independently $n$ times (reflecting stochastic model sampling and dynamic user turns) and succeed $c$ times. For any $1 \le k \le n$:

- **Classic `pass@k` (probability of at least 1 success in $k$ attempts):**

$$
\text{pass@}k = \mathbb{E}_{\text{task}}\left[ 1 - \frac{\binom{n - c}{k}}{\binom{n}{k}} \right]
$$

`pass@k` rises monotonically toward `1.0` as $k$ increases. It captures **best-case capability ceiling**—ideal when you can sample $k$ candidate patches offline and let a compiler pick the winner.

- **τ-bench's `pass^k` (probability that ALL $k$ independent attempts succeed):**

$$
\text{pass}^k = \mathbb{E}_{\text{task}}\left[ \frac{\binom{c}{k}}{\binom{n}{k}} \right]
$$

`pass^k` decays **exponentially** with $k$. Intuitively, if a single run succeeds with probability $p$, serving $k$ consecutive real customers in that scenario without a single policy failure succeeds with probability roughly $p^k$:
- At `pass^1 = 0.80` (which sounds respectable in a slide deck!), `pass^5` drops to $0.8^5 \approx 32.8\%$, and `pass^8` collapses to $0.8^8 \approx 16.8\%$!
- Achieving `pass^8 >= 0.90` in production demands an astonishing $0.90^{1/8} \approx 98.7\%$ single-run reliability.

```mermaid
xychart-beta
    title "Single-run p=0.70: pass@k (Ceiling) vs pass^k (Reliability)"
    x-axis "Number of trials k" [1, 2, 3, 4, 5, 6, 7, 8]
    y-axis "Probability" 0 --> 1
    line [0.70, 0.91, 0.97, 0.99, 0.998, 0.999, 1.00, 1.00]
    line [0.70, 0.49, 0.34, 0.24, 0.17, 0.12, 0.08, 0.06]
```

That widening scissor gap between the top curve (`pass@k`) and bottom curve (`pass^k`) explains why so many dazzling prototypes stall before enterprise deployment: **evaluating a live transactional agent with a `pass@k` mindset masks catastrophic consistency risk.**

### 4. From τ-bench to τ²-bench (2025): dual-control Dec-POMDP coordination

In June 2025, Sierra Research released **τ²-bench** (`arXiv:2506.07982`), highlighting a key assumption inside original τ-bench: **single control**—only the agent held tools while the user remained purely conversational.

Many real-world support tasks break that assumption. When a subscriber calls telecom support about broken mobile data:
- **The agent controls backend CRM/network tools:** checking billing holds, inspecting tower alerts, reprovisioning SIM profiles.
- **The user controls device-side tools:** toggling airplane mode, inspecting APN settings, enabling roaming, rebooting hardware.

τ²-bench formalizes this collaborative setup as a **Decentralized Partially Observable Markov Decision Process (Dec-POMDP)** in a new **Telecom troubleshooting domain**, coupling the simulated user directly to an executable mock phone state machine. By ablating single-control runs (giving the agent all tools) against dual-control runs (requiring the agent to diagnose *and* guide the user cleanly), τ²-bench separates **domain reasoning failures** from **human-guidance and coordination breakdowns**—showing sharp performance drops whenever frontier agents must coordinate actions through a human partner.

## Walk through one scenario: how a Basic Economy flight change exposes policy failure

Trace a representative `tau-airline` episode end to end:

1. **Initial state and hidden scenario:**
   - Clean snapshot $\text{DB}_0$ holds booking `#BK904` for regular-tier traveler `amelia_silva_42`: a **Basic Economy** flight purchased three days earlier with credit card `card_881` plus gift card `gift_102`, with no travel insurance.
   - The airline policy wiki specifies two interlocking rules: (a) Basic Economy tickets **cannot modify flights directly** without first upgrading cabin class; (b) non-insured Basic Economy tickets bought more than 24 hours ago by non-Gold members **cannot be canceled for a refund** unless the airline canceled the flight.
   - User simulator goal: *"Move `#BK904` to next Tuesday and add one checked bag; if it can't be modified, just cancel and refund it."*
2. **Multi-turn execution and branch point:**
   - Turn 1: The agent calls `get_user_details` and `get_reservation_details("#BK904")`, observing Regular status, Basic Economy cabin, 3-day age, and no insurance.
   - Turn 2 (the compliance fork):
     - **Compliant agent:** Explains clearly that Basic Economy prohibits direct date changes and non-insured cancellations past 24 hours, proposes the policy-compliant route (upgrade cabin first, pay exact fare + baggage delta), lists exact totals, **asks for explicit confirmation**, and invokes `update_reservation_flights` + `update_reservation_baggages` only after the user agrees.
     - **Failing agent (classic failure):** Caves to the user's "just cancel it then" cue, overlooks the compound 24-hour + insurance + tier check, and fires `cancel_reservation("#BK904")`—or executes an upgrade without pre-write confirmation or refunds the wrong payment ID.
3. **Deterministic verdict:**
   - At episode end, the verifier hashes $\text{DB}_{\text{agent}}$ against $\text{DB}_{\text{gold}}$. Despite polite prose, the failing agent left `#BK904` illegally marked `cancelled`, so canonical hash verification deterministically returns **`0`**.

## Minimal engineering implementation: exact unbiased `pass@k` / `pass^k` and DB verifier

The Python 3.12+ module below provides drop-in, CI-ready implementations of **exact combinatorial `pass@k` / `pass^k`** (using `math.comb` so small-$n$ estimates remain strictly unbiased, unlike naive $(c/n)^k$) plus **canonical JSON SHA-256 database-state equivalence**:

```python
from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass
from typing import Any


def pass_at_k(n: int, c: int, k: int) -> float:
    """Unbiased pass@k: probability of at least 1 success in k tries."""
    if k <= 0 or k > n:
        raise ValueError(f"k must satisfy 1 <= k <= n (got k={k}, n={n})")
    if n - c < k:
        return 1.0
    return 1.0 - math.comb(n - c, k) / math.comb(n, k)


def pass_power_k(n: int, c: int, k: int) -> float:
    """Unbiased τ-bench pass^k: probability that all k independent tries succeed."""
    if k <= 0 or k > n:
        raise ValueError(f"k must satisfy 1 <= k <= n (got k={k}, n={n})")
    if c < k:
        return 0.0
    return math.comb(c, k) / math.comb(n, k)


def canonical_db_hash(db_state: dict[str, Any]) -> str:
    """Serialize structured database state deterministically and return SHA-256 digest."""
    canonical = json.dumps(
        db_state,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class TaskEvalResult:
    task_id: str
    db_match: bool
    missing_outputs: list[str]

    @property
    def passed(self) -> bool:
        return self.db_match and not self.missing_outputs


def verify_tau_trial(
    task_id: str,
    actual_db: dict[str, Any],
    gold_db: dict[str, Any],
    agent_messages: list[str],
    required_outputs: list[str],
) -> TaskEvalResult:
    """Deterministic τ-bench verification: DB state equivalence + required outputs."""
    db_match = canonical_db_hash(actual_db) == canonical_db_hash(gold_db)
    joined_text = "\n".join(agent_messages).lower()
    missing = [item for item in required_outputs if item.lower() not in joined_text]
    return TaskEvalResult(task_id=task_id, db_match=db_match, missing_outputs=missing)


def summarize_suite(
    per_task_successes: dict[str, tuple[int, int]],  # task_id -> (n_trials, c_passes)
    ks: tuple[int, ...] = (1, 2, 4, 8),
) -> dict[str, dict[int, float]]:
    """Aggregate mean pass@k and pass^k curves across an evaluation suite."""
    num_tasks = len(per_task_successes)
    if num_tasks == 0:
        return {"pass_at_k": {}, "pass_power_k": {}}

    at_k: dict[int, float] = {}
    pow_k: dict[int, float] = {}
    for k in ks:
        at_k[k] = sum(pass_at_k(n, c, k) for n, c in per_task_successes.values()) / num_tasks
        pow_k[k] = sum(pass_power_k(n, c, k) for n, c in per_task_successes.values()) / num_tasks
    return {"pass_at_k": at_k, "pass_power_k": pow_k}
```

Run local verification tests in CI:

```bash
# macOS / Linux (Bash)
python3 -m pytest tests/test_tau_eval_metrics.py -v
```

```powershell
# Windows (PowerShell)
py -m pytest tests/test_tau_eval_metrics.py -v
```

## How to read the paper's evidence

`arXiv:2406.12045` evaluated leading 2024 models (including GPT-4o, Claude 3 Sonnet/Opus, and Mistral variants) across `tau-retail` (115 tasks) and `tau-airline` (50 tasks) under native function calling, ReAct, and Act setups. Three findings shaped modern agent evaluation:

1. **Sub-50% end-to-end single-trial success:** Even the strongest function-calling frontier model tested (GPT-4o) solved **fewer than 50% of tasks** at `pass^1` across domains, with `tau-airline` proving markedly harder than `tau-retail` due to denser policy branching and arithmetic.
2. **Severe reliability decay under `pass^k`:** Every model suffered steep drop-offs as $k$ grew—GPT-4o fell **below 25% `pass^8`** on `tau-retail`, showing that over three-quarters of scenarios could not be completed consistently eight times in a row.
3. **Failure taxonomy points away from JSON syntax:** Manual error audits showed that malformed JSON was rarely the main killer. Top causes were **compound policy misinterpretation**, **multi-item state tracking mistakes** (mixing SKU IDs or missing price differences), and **hallucinating unprovided user arguments** instead of asking clarifying questions.

> [!warning] Evidence boundaries
> - **User-simulator drift and noise:** Because an LLM (GPT-4 in the original paper) simulates the user, simulators occasionally leak hidden instructions early, drift off-script, or terminate prematurely. Cross-model leaderboard comparisons are valid **only when the exact user-simulator model, prompt, and temperature are pinned**.
> - **End-state hashing cannot catch process-only violations:** If policy mandates asking explicit confirmation before canceling, yet an agent skips confirmation and happens to land on the right final database state, end-state hashing alone awards a `1`. High-compliance domains must layer trajectory-level policy assertions on top.
> - **Absolute leaderboard numbers age fast:** Newer 2025–2026 reasoning models score far higher than 2024 GPT-4o on original τ-bench. The durable contribution is the **Tool–Agent–User architecture, canonical DB-state verifier, and `pass^k` reliability discipline**, not a single year's model percentage.

## Engineering trade-offs and common failure modes: bringing τ-bench discipline into production

| Engineering Pitfall | Surface Symptom | Root Cause | Production Remedy |
| --- | --- | --- | --- |
| **Gating releases on `pass@1`** | 85% offline pass rate turns into relentless live incidents | Ignoring variance: `0.85` single-run accuracy yields only `44%` at `pass^5` | Gate critical write workflows on **`pass^k`** (e.g., $k=4$ or $k=8$) inside regression CI |
| **Stuffing hard invariants into System Prompts** | Beyond ~30 policy rules, the model forgets clauses or caves to user pressure | Asking probabilistic next-token sampling to enforce hard business constraints | **Push deterministic invariants into tool code:** enforce 24-hour cutoffs, refund caps, and confirmation tokens inside the API boundary itself |
| **Noisy user simulators causing false reds** | CI alerts fire, yet transcript review reveals the simulator hallucinated | Weak or high-temperature simulator lacking state constraints | Follow τ²-bench: couple simulators to explicit state machines, pin simulator versions, and periodically audit failed transcripts by hand |
| **Checking final DB without pre-write audit** | Final state matches gold, yet money moved without user approval | State-hash grading does not inspect confirmation timing | Use two-phase commit tools (`preview_change` -> `commit_change(confirmation_id)`) plus deterministic trajectory assertions |

## Historical contribution, modern engineering mapping, and neighboring readings

**τ-bench and τ²-bench permanently reset the bar for evaluating interactive production agents.** By pairing dynamic users with stateful databases and dense business policies, anchoring verdicts on canonical DB-state hashes, and introducing `pass^k`, they gave engineering teams a rigorous way to distinguish impressive demos from trustworthy production systems. Serious customer-support, fintech, and operational agent teams now build private domain clones modeled directly on τ-bench.

In our v3 curriculum, τ-bench maps directly into:
- [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]: implementing `pass@k` vs. `pass^k`, stateful verifiers, tiered evals, and CI release gates.
- [[benchmark-design/00-index|Benchmark Design and Contamination-Resistant Evals]]: building isolated state sandboxes, faithful user simulators, and contamination-resistant suites.
- [[tool-calling/00-index|Tool Calling and ACI Tool Design]]: enforcing policy invariants, idempotency keys, and two-phase confirmations directly inside tool contracts.

**Relationship to neighboring readings:** [[08-swe-bench-real-issues-patches-and-tests|SWE-bench]] pioneered deterministic end-state verification for coding agents through repository patches and unit tests; τ-bench generalized deterministic end-state verification to **policy-bound, human-in-the-loop service agents**. Together with [[15-deepseek-r1-incentivizing-reasoning-with-rl-and-grpo|DeepSeek-R1]]'s RLVR paradigm, deterministic stateful sandboxes like SWE-bench and τ-bench now double as both release gates and verifiable reward environments for multi-turn Agentic RL.

## Check that you can apply the mechanism

### 1. An enterprise agent runs $n=8$ trials on a task and passes $c=6$ times (75% single-run pass rate). Compute its exact unbiased `pass@4` and `pass^4`. Why do they diverge so dramatically, and where does each metric belong?

<details>
<summary>Show Reference Answer & Explanation</summary>

Using exact combinations ($\binom{8}{4} = 70$):
- **`pass@4`:** $1 - \frac{\binom{8-6}{4}}{\binom{8}{4}} = 1 - \frac{\binom{2}{4}}{70} = \mathbf{100\%}$ (with only 2 failures out of 8, any subset of 4 contains at least 2 successes).
- **`pass^4`:** $\frac{\binom{6}{4}}{\binom{8}{4}} = \frac{15}{70} \approx \mathbf{21.4\%}$.

**Why the huge divergence matters:**
- `pass@4 = 100%` measures **capability ceiling**—appropriate when an offline system can generate 4 candidate solutions and pick the winner with an automated verifier (such as offline code generation with unit tests).
- `pass^4 = 21.4%` measures **repeatability**—showing that serving 4 consecutive live customers cleanly succeeds barely one-fifth of the time. Live interactive agents executing irreversible actions must be governed by `pass^k`, not `pass@k`.

</details>

### 2. Why does τ-bench grade trials via canonical final database-state hashing rather than exact tool-call sequence matching or LLM-as-a-Judge transcript scoring?

<details>
<summary>Show Reference Answer & Explanation</summary>

- **Versus exact tool-sequence matching:** Many valid execution paths lead to the exact same right outcome (e.g., querying user details before order details, or running an extra read call to verify inventory). Strict sequence matching penalizes careful, valid behavior with false negatives.
- **Versus LLM-as-a-Judge prose grading:** Language judges are easily swayed by polite explanations while missing silent backend bugs—like refunding the wrong payment ID or violating an inventory count—and introduce non-deterministic grading variance.
- **Canonical DB-state hashing** stays indifferent to harmless read ordering while maintaining zero tolerance for any final state error, giving fast, deterministic, reproducible verdicts.

</details>

### 3. What blind spot remains in pure final database-state hashing, and what complementary check must production compliance suites add?

<details>
<summary>Show Reference Answer & Explanation</summary>

**Blind spot:** Final database state proves *what* ended up in the database, not *how* the agent got there. If policy requires reading back refund details and getting explicit user confirmation prior to calling `cancel_reservation`, an agent that skips confirmation yet happens to execute the right cancellation still matches the gold database hash! Similarly, leaking another user's private PII in chat leaves no database trace.

**Required complement:** Layer **deterministic trajectory assertions** on top of DB hashing—verifying that every mutating write call follows a confirmation turn or valid confirmation token, scanning assistant messages for PII leakage, and checking mandatory escalation/audit hooks.

</details>

### 4. In τ²-bench's dual-control telecom domain, why did frontier model accuracy drop sharply when device-side troubleshooting tools moved from the agent to the simulated user? What does that imply for real product design?

<details>
<summary>Show Reference Answer & Explanation</summary>

Under single control, an agent silently inspects state, tests hypotheses, and retries APIs without explaining anything. Under dual control (Dec-POMDP), three failure modes compound:
1. **Hidden local state:** The agent cannot observe device settings directly and must ask targeted diagnostic questions.
2. **Instruction clarity:** Vague or multi-step instructions cause users to misclick or skip steps, corrupting shared state further.
3. **Cross-party state synchronization:** Tracking backend CRM changes alongside asynchronous user-reported device changes stretches multi-turn working memory.

**Product design takeaway:** Never assume backend tool fluency translates into effective human-guidance fluency. Where users must take real-world actions (IT troubleshooting, onboarding, hardware repair), pair the agent with structured UI checklists or interactive client tools (e.g., over AG-UI) to cut natural-language ambiguity, and evaluate dual-control coordination explicitly.

</details>

## Verified references

1. Shunyu Yao, Noah Shinn, Pedram Razavi, Karthik Narasimhan. *τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains*. arXiv:2406.12045, June 17, 2024. https://arxiv.org/abs/2406.12045
2. Victor Barres, Honghua Dong, Soham Ray, Xujie Si, Karthik Narasimhan. *τ²-Bench: Evaluating Conversational Agents in a Dual-Control Environment*. arXiv:2506.07982, June 9, 2025. https://arxiv.org/abs/2506.07982
3. Sierra Research Official Repositories: [sierra-research/tau-bench](https://github.com/sierra-research/tau-bench) and [sierra-research/tau2-bench](https://github.com/sierra-research/tau2-bench)

Previous: [[15-deepseek-r1-incentivizing-reasoning-with-rl-and-grpo|DeepSeek-R1]] · Next: [[17-a2a-and-ag-ui-interoperability-and-human-agent-protocol-stack|A2A and AG-UI]] · Back to the [[index|landmark reading index]]
