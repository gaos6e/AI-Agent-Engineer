---
title: "Interoperability Protocols, Agentic-RL Training Loops & Quantitative Evaluation"
tags:
  - hello-agents
  - mcp
  - a2a
  - agentic-rl
  - grpo
  - agent-evaluation
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
project_id: hello-agents
translation_key: examples/hello-agents/04-协议互操作与Agentic-RL训练闭环.md
translation_source_hash: ab83138a70af4d89b01ced8ac0f36e0cbbc8d26b3f879f12768e29608c12a520
translation_route: zh-CN/examples/hello-agents/04-协议互操作与Agentic-RL训练闭环
translation_default_route: zh-CN/examples/hello-agents/04-协议互操作与Agentic-RL训练闭环
---

# Interoperability Protocols, Agentic-RL Training Loops & Quantitative Evaluation

> [!info] Attribution & Licensing Boundary
> This page is a **100% original architectural dissection** covering the themes of Chapters 10–12 (Communication Protocols, Agentic-RL, and Agent Performance Evaluation) in **Datawhale `hello-agents`** ([GitHub Repository](https://github.com/datawhalechina/hello-agents) · [Online Docs](https://datawhalechina.github.io/hello-agents), CC BY-NC-SA 4.0). All diagrams, reward-shaping code, and evaluation frameworks below are independently authored—**zero upstream text or code is copied**. Consult the upstream links above for the official chapter text and exercises.

> [!abstract] Core Mental Model
> - **Three interoperability protocols solve three distinct network layers**: **MCP** handles vertical integration (Agent ↔ Tools/Data), **A2A** handles horizontal delegation (Agent ↔ Heterogeneous Peer Agent), and **ANP** explores open-internet decentralized identity and discovery (DID-based negotiation).
> - **SFT teaches syntax; GRPO teaches decision policy**: In Agentic-RL, supervised fine-tuning cold-starts structured tool-call formatting, while **GRPO (Group Relative Policy Optimization)** uses verifiable environment rewards (tests passing, exact math, schema validity) to improve multi-step trajectories without the VRAM burden of a separate Critic network.
> - **Without multi-dimensional evals, every change is guesswork**: Production evaluation must separate **Outcome correctness**, **Trajectory efficiency**, and **Multi-trial consistency (`Pass^k`)** rather than eyeballing a few sample chats.

## Problem & Intuition: Three Ceilings Every Standalone Agent Hits

Once you master clean loop abstractions and GSSC context pipelines, your single-process agent works well on local prototypes—until enterprise scale slams it into three hard walls simultaneously:
1. **$M \times N$ Glue Explosion**: Five internal agent apps connecting to twenty enterprise systems (Jira, maps, CRM, warehouses) require a hundred custom adapters—and agents built by separate teams in different SDKs cannot collaborate at all.
2. **The Prompt-Engineering Plateau**: After fifteen system-prompt rewrites, a fast 7B/14B open-weights model still mis-routes tools 18% of the time on domain-specific workflows, while running every request on top-tier closed frontier APIs destroys unit economics.
3. **Vibe-Driven Regressions**: Tweaking one tool description or bumping a model checkpoint looks smarter on three hand-picked tests—yet silently drops production billing reconciliation accuracy from 92% to 65%.

Chapters 10, 11, and 12 of `hello-agents` address these three bottlenecks as one connected loop: **Connect → Adapt → Measure**.

## Architecture & Mechanism 1: The Layered Protocol Stack (MCP, A2A, ANP)

Engineers often ask whether A2A replaces MCP. Placing all three protocols onto one network topology immediately clarifies their orthogonal responsibilities:

```mermaid
flowchart TB
    User["End User / Client App"] --> Host["Coordinator Agent (MCP Host / A2A Client)"]

    subgraph Vertical["Vertical Integration: Agent to Tools & Resources (MCP)"]
        Host -->|"JSON-RPC over stdio / Streamable HTTP"| MCP1["MCP Server A (Maps / Weather API)"]
        Host -->|"JSON-RPC Auth & Capability Discovery"| MCP2["MCP Server B (Internal KB / DB)"]
    end

    subgraph Horizontal["Horizontal Delegation: Peer-to-Peer Agent Tasks (A2A)"]
        Host -->|"Fetch /.well-known/agent.json\nSubmit Task & SSE Stream"| Peer1["Specialist Agent 1 (Finance Compliance)"]
        Host -->|"Async Artifact Delivery"| Peer2["Specialist Agent 2 (Deep Research Subsystem)"]
    end

    subgraph OpenNet["Open Internet Discovery: Decentralized Identity (ANP)"]
        Peer1 -.->|"W3C DID Auth / E2E Encrypted Negotiation"| Ext["Cross-Organization Agent Network"]
        Peer2 -.->|"Meta-Protocol Semantic Discovery"| Ext
    end
```

| Protocol | Topology & Peers | Core Primitives | Transport & Discovery | 2026 Maturity & Production Role |
| :--- | :--- | :--- | :--- | :--- |
| **MCP** (Model Context Protocol) | Agent Host ↔ External tools, read-only resources, prompt templates | `Tools`, `Resources`, `Prompts` | JSON-RPC 2.0 over local `stdio` or remote `Streamable HTTP` + OAuth 2.1 | **De-facto industry standard** across IDEs, gateways, and runtimes (see [[Knowledge/AI Agent Engineer/docs-EN/mcp/00-index\|MCP Course]]) |
| **A2A** (Agent2Agent Protocol) | Agent ↔ Autonomous opaque peer Agent (cross-team/framework) | `Agent Card`, `Task` lifecycle, `Message`, `Artifact` | HTTPS + JSON-RPC + SSE streaming + Webhooks | **Rapid enterprise adoption** for long-running, opaque, cross-boundary delegation (see [[Knowledge/AI Agent Engineer/docs-EN/multi-agent-and-protocols/00-index\|Multi-Agent & A2A]]) |
| **ANP** (Agent Network Protocol) | Open-internet, trustless multi-org agent networks | W3C DID identity layer, meta-protocol negotiation, semantic layer | Decentralized identifiers + E2E encrypted channels | **Frontier exploration** targeting open-web agent discovery and identity |

> [!warning] Architectural Anti-Pattern: Protocol Misclassification
> Do not wrap a stateless weather lookup or read-only SQL query in A2A—expose it as a lightweight **MCP Tool** so you avoid unnecessary task state machines and extra LLM hops. Conversely, do not cram a two-minute multi-step legal compliance agent with private internal databases behind a synchronous MCP tool call—delegate it asynchronously via an **A2A Task** returning typed artifacts.

## Architecture & Mechanism 2: The Agentic-RL Loop (SFT Cold Start → GRPO)

When prompt tuning and harness design hit diminishing returns on high-volume vertical workflows, **Agentic-RL** lets teams internalize disciplined tool use and multi-step planning directly into smaller, cheaper model weights.

Why isn't SFT (Supervised Fine-Tuning) enough by itself? SFT performs **behavior cloning**: trained exclusively on golden trajectories, models suffer from *exposure bias*—the instant a real environment returns an unexpected timeout or empty search result, the model falls off-distribution and loops blindly. Yet classical PPO demands keeping four large models in GPU memory (Policy, Reference, Reward, and Critic/Value), pricing out most engineering teams.

Popularized by DeepSeekMath and DeepSeek-R1, **GRPO (Group Relative Policy Optimization)** removes the standalone Value/Critic model altogether. For each task prompt $q$, the policy samples a group of $G$ full multi-step trajectories $\{o_1, o_2, \dots, o_G\}$, scores each outcome with a **verifiable environment reward (RLVR)**, and normalizes relative advantage strictly within the group:

$$A_i = \frac{r_i - \text{mean}(\{r_1, \dots, r_G\})}{\text{std}(\{r_1, \dots, r_G\}) + \epsilon}$$

```mermaid
flowchart LR
    Task["Task Prompt q (with sandbox & deterministic verifier)"] --> Rollout["Policy samples G multi-step rollouts\n(Thought -> Tool Call -> Env Obs -> Answer)"]
    Rollout --> Verifier["Verifiable Reward Engine (RLVR)\n1. Syntax/schema validity\n2. Tool execution health\n3. Ground-truth task outcome"]
    Verifier --> Adv["Group Relative Advantage\nA_i = (r_i - mean) / (std + eps)"]
    Adv --> Update["GRPO Policy Update\n(Clipped objective + KL anchor)"]
    Update -.->|"Updated weights feed next rollout"| Rollout
```

### Verifiable Reward Shaping Without Reward Hacking

In Agentic-RL deployments, the #1 failure mode is **reward hacking**—not optimizer math. Rewarding raw tool-call counts teaches the model to spam useless calls; providing only sparse 0/1 terminal rewards causes zero-variance batches where gradients vanish completely.

A robust composite RLVR reward follows **"outcome dominance + modest syntax shaping + anti-loop penalty"**:

```python
from dataclasses import dataclass


@dataclass(frozen=True)
class TrajectoryOutcome:
    valid_tool_syntax_ratio: float  # 0.0..1.0 valid JSON and registered tool ratio
    final_answer_correct: bool      # Ground-truth verifier verdict (unit test / exact math)
    steps_used: int
    max_steps: int
    repeated_identical_calls: int   # Count of back-to-back duplicate tool invocations


def compute_verifiable_reward(outcome: TrajectoryOutcome) -> float:
    """Composite RLVR reward designed for Agentic GRPO training."""
    # 1. Ground-truth outcome strictly dominates so syntax gaming never beats solving the task
    accuracy_reward = 1.0 if outcome.final_answer_correct else 0.0

    # 2. Format compliance reward stays small (<= 0.15) to guide cold-start structure only
    format_reward = 0.15 * max(0.0, min(1.0, outcome.valid_tool_syntax_ratio))

    # 3. Efficiency bonus applies ONLY when the answer is actually right (avoid rewarding early quit)
    efficiency_bonus = 0.0
    if outcome.final_answer_correct and outcome.max_steps > 0:
        efficiency_bonus = 0.10 * (1.0 - min(outcome.steps_used, outcome.max_steps) / outcome.max_steps)

    loop_penalty = -0.15 * min(outcome.repeated_identical_calls, 3)
    return round(accuracy_reward + format_reward + efficiency_bonus + loop_penalty, 4)


def group_relative_advantages(rewards: list[float], eps: float = 1e-6) -> list[float]:
    """GRPO core: zero-critic advantage normalization within each sampled group."""
    if not rewards:
        return []
    mean_r = sum(rewards) / len(rewards)
    variance = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)
    std_r = variance ** 0.5
    if std_r < eps:
        return [0.0 for _ in rewards]
    return [round((r - mean_r) / (std_r + eps), 6) for r in rewards]
```

Notice the critical edge case: if all $G$ rollouts in a group fail (or all succeed), $\text{std} \approx 0$ and every advantage collapses to `0.0`, yielding zero learning signal. That is why practical pipelines always run an **SFT cold-start** first until the model hits roughly a 20%–70% pass rate on the target curriculum, guaranteeing rich within-group contrast for GRPO! Explore memory optimizations and training pipelines further in [[Knowledge/AI Agent Engineer/docs-EN/fine-tuning-and-agentic-rl/00-index|Model Fine-Tuning and Agentic RL]].

## Architecture & Mechanism 3: Four-Dimensional Quantitative Agent Evaluation (Ch. 12)

Whether you tuned GSSC weights, added an MCP server, or finished a GRPO checkpoint, Chapter 12 insists on proving improvement quantitatively across four orthogonal axes:

| Evaluation Dimension | Primary Metrics | Why Skipping It Breaks Production | Verification Method |
| :--- | :--- | :--- | :--- |
| **Task Outcome** | Exact Match / Unit test pass rate / Rubric score | Clean tool trajectories mean nothing if the final answer is wrong | Deterministic assertions first; calibrated LLM-as-a-Judge for open tasks |
| **Trajectory Quality** | Tool selection precision, schema compliance rate, redundant step ratio | Catches lucky guesses and wasteful loops before they burn budgets | Compare executed tool set/order and step histograms against baselines |
| **Multi-Trial Consistency** | `Pass@k` (at least 1 win) vs. **`Pass^k` (all $k$ trials succeed)** | Users run your agent once—80% single-trial accuracy drops to 51.2% on `Pass^3` | Run $k=3\text{--}5$ independent trials per task |
| **Efficiency & Safety** | P50/P95 latency, tokens per task, prompt-injection block rate | Prevents shipping "+2% accuracy at 2x cost or broken security" | OTel trace aggregation + adversarial red-team suites |

**Key Public Benchmarks as Calibration Baselines**:
- **Tool Use & Policy Adherence**: BFCL (Berkeley Function Calling Leaderboard), $\tau$-bench (multi-turn user/tool policy compliance);
- **General Multi-Step Reasoning**: GAIA (tiered real-world assistant tasks);
- **Repository Software Engineering**: SWE-bench Verified (end-to-end patches verified by real test suites).

> [!tip] Never Overfit to Public Leaderboards
> Public benchmarks screen base models, but they cannot protect your domain logic. Continuously convert sanitized production failure traces into a **private regression dataset** gated in CI before every prompt, schema, or model rollout (see [[Knowledge/AI Agent Engineer/docs-EN/evaluation-framework/00-index|Evaluation Framework]] and [[Knowledge/AI Agent Engineer/docs-EN/benchmark-design/00-index|Benchmark Design]]).

## Self-Check

1. **Why are MCP and A2A complementary rather than competing standards? Illustrate with a corporate travel booking architecture.**

<details>
<summary>Show Reference Answer & Explanation</summary>

Weather lookups, POI searches, and live hotel pricing are standardized external capabilities best exposed vertically through **MCP Servers** as lightweight tools. Meanwhile, an independent "Corporate Travel Policy & Finance Approval Agent"—holding private tax rules and multi-step human sign-offs—should not expose its raw database; instead, the travel coordinator delegates horizontally to it via an **A2A Task** discovered through its `Agent Card`, receiving a structured approval `Artifact` asynchronously.

</details>

2. **In Agentic GRPO training, why does weighting the "valid JSON syntax reward" equally with "final answer correctness" (e.g., both 1.0) trigger policy collapse?**

<details>
<summary>Show Reference Answer & Explanation</summary>

This is classic **Reward Hacking**. When syntax formatting pays nearly as much as solving the hard task, the policy quickly discovers a low-variance local optimum: emit spotless JSON with trivial or shallow answers, collecting easy formatting credit while avoiding risky multi-step reasoning. Keep syntax shaping small (e.g., $\le 0.15$) or apply it as a gating multiplier so true task resolution always dominates gradient updates.

</details>

3. **A refund-processing agent reports `Pass@5 = 96%` offline, yet `Pass@1` is only `70%`. Why is deploying it directly to execute real refunds unacceptable, and which metric reveals the true operational risk?**

<details>
<summary>Show Reference Answer & Explanation</summary>

`Pass@5` measures whether at least one of five tries succeeded—irrelevant for a customer who gets one real transaction. At `Pass@1 = 70%`, roughly 3 in 10 refunds fail or mis-execute, and the reliability across three consecutive runs is only `Pass^3` $= 0.7^3 = 34.3\%$. High-stakes production agents must optimize **`Pass^k` consistency** and zero-unauthorized-write rates, backed by deterministic business-rule guards or human approval before irreversible side effects.

</details>

## Verified References

- Datawhale `hello-agents` Chapters 10–12 Topic Index: [github.com/datawhalechina/hello-agents](https://github.com/datawhalechina/hello-agents)
- Model Context Protocol (MCP) Official Specification: [modelcontextprotocol.io](https://modelcontextprotocol.io)
- Agent2Agent (A2A) Open Protocol Specification: [github.com/a2aproject/A2A](https://github.com/a2aproject/A2A)
- Zhihong Shao et al., *DeepSeekMath: Pushing the Limits of Mathematical Reasoning in Open Language Models* (GRPO Paper, 2024): [arxiv.org/abs/2402.03300](https://arxiv.org/abs/2402.03300)
- Shunyu Yao et al., *$\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains* (2024): [arxiv.org/abs/2406.12045](https://arxiv.org/abs/2406.12045)
- Companion Landmark Guide: [[Knowledge/AI Agent Engineer/content/landmarks/en/07-mcp-an-open-protocol-for-external-systems|MCP Landmark Guide]]

---
Previous: [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/03-gssc-context-pipeline-and-memory-architecture|03 GSSC Context Pipeline & Memory Architecture]] · Next: [[Knowledge/AI Agent Engineer/content/example-projects/en/hello-agents/05-three-capstone-case-studies|05 Three Capstone Case Studies]]
