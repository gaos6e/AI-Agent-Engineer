---
title: "AI agent landmark readings"
aliases:
  - representative AI agent readings
  - agent landmark library
tags:
  - ai-agent
  - landmark-readings
  - paper-reading
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: "landmarks/index.md"
translation_source_hash: 85f3142e34ebcca96dfc0b80d978699ee2db9a728d21696dbffc39242a05e97d
translation_route: zh-CN/landmarks
translation_default_route: zh-CN/landmarks
site_page: landmark-library
---

# AI agent landmark readings

This is neither a traditional course nor an example project. It is an independent reading module alongside the 33 core courses and example resources. Eighteen defining papers, open protocol specifications, and field engineering articles trace how AI agents evolved from systems that reason and call tools into systems with tiered memory, global graph retrieval, RL-trained reasoning, open interoperability protocols, and reliable long-horizon execution in real engineering environments.

> [!important] Content and copyright boundary
> Every note is an original learning guide reorganized from a first-party source. The module does not reproduce the full text of any paper, specification, or article and is not a substitute for the source. Each page records the title, author or publisher, version, date, and original link so that details can be checked at their origin.

## The perspective you will build

By the end of these 18 readings, you should be able to separate five technical lines that are often blurred together:

1. **Agent loops and reasoning foundations**: how models cycle through reasoning, tool actions, and observations—and how verifiable reinforcement learning (RLVR / GRPO) internalizes verification and backtracking into model weights.
2. **Memory, retrieval, and continual learning**: how event streams, OS-style virtual context paging, global knowledge-graph communities, and executable skill libraries expand an agent's cognitive horizon.
3. **Collaboration and the open protocol stack**: from in-process role-based conversation programming to the open interoperability triad of MCP (tools), A2A v1.0 (agent-to-agent), and AG-UI (agent-to-frontend).
4. **Real-world evaluation and interfaces**: why end-state repository tests, canonical database-state hashing, `pass^k` reliability curves, and Agent–Computer Interfaces separate trustworthy metrics from demo illusions.
5. **Production harnesses and modern coding agents**: how finite attention budgets, lean computing primitives, deterministic lifecycle hooks, subagent isolation, and repository garbage collection keep autonomous agents verifiable and maintainable.

```mermaid
flowchart LR
    A["2022 · ReAct Loop"] --> B["2023 · Tools, Tiered Memory, Reflection & Skills (02-05, 13)"]
    B --> C["2023-2024 · Multi-Agent, GraphRAG & Real Evals (06, 08-09, 14, 16)"]
    C --> D["2024-2025 · MCP, Production Patterns, R1 RLVR & Context (07, 10-11, 15)"]
    D --> E["2025-2026 · Modern Coding Agents, Harnesses & A2A/AG-UI (12, 17-18)"]
```

## Recommended reading paths

| Theme | Landmark readings | Question to hold while reading |
| --- | --- | --- |
| Reasoning loops, tools, and RLVR | [[01-react-reasoning-and-acting-loop\|ReAct]], [[02-toolformer-learning-when-to-call-tools\|Toolformer]], [[15-deepseek-r1-incentivizing-reasoning-with-rl-and-grpo\|DeepSeek-R1]] | Should reasoning and tool use rely on runtime prompting, imitation SFT, or verifiable reinforcement learning (RLVR)? |
| Memory, retrieval, and continual learning | [[03-generative-agents-memory-reflection-and-planning\|Generative Agents]], [[04-reflexion-learning-from-verbal-feedback\|Reflexion]], [[05-voyager-automatic-curriculum-and-skill-library\|Voyager]], [[13-memgpt-os-style-virtual-context-and-tiered-memory\|MemGPT]], [[14-graphrag-global-structured-knowledge-graph-retrieval\|GraphRAG]] | Should long-horizon knowledge live as event streams, OS-paged memory, executable skills, or offline graph community summaries? |
| Collaboration and open protocols | [[06-autogen-multi-agent-conversation-programming\|AutoGen]], [[07-mcp-an-open-protocol-for-external-systems\|MCP launch article]], [[17-a2a-and-ag-ui-interoperability-and-human-agent-protocol-stack\|A2A and AG-UI]] | Where are the clean boundaries between tool connectivity (MCP), cross-org delegation (A2A v1.0), and interactive user frontends (AG-UI)? |
| Evaluation and environment interfaces | [[08-swe-bench-real-issues-patches-and-tests\|SWE-bench]], [[09-swe-agent-agent-computer-interfaces\|SWE-agent]], [[16-tau-bench-tool-agent-user-policy-and-pass-k-evaluation\|τ-bench]] | Are you measuring best-case capability ceiling (`pass@k`) or production repeatability (`pass^k`), and how much did the interface matter? |
| Production engineering and coding agents | [[10-building-effective-agents-workflows-to-agents\|Building Effective Agents]], [[11-effective-context-engineering-managing-limited-attention\|Effective Context Engineering]], [[12-harness-engineering-designing-the-agent-environment\|Harness Engineering]], [[18-claude-code-and-modern-coding-agent-architecture\|Claude Code and Modern Coding Agents]] | How do lean primitives, deterministic hooks, isolated subagents, and repository harnesses keep autonomy verifiable over time? |

## Comparison map across all 18 works

| # | Key unit introduced | Most reusable idea today | What it does not establish |
| --- | --- | --- | --- |
| 01 ReAct | Thought–Action–Observation trajectory | Update decisions with environmental feedback | Visible thought text is the model's true reasoning process |
| 02 Toolformer | Training examples containing API calls | Learn when and how to use tools | All modern structured tool-calling problems are solved |
| 03 Generative Agents | Memory stream, reflection, and planning | Retrieve experience and form higher-level beliefs | Believable simulation is equivalent to real human behavior |
| 04 Reflexion | Verbal feedback and episodic memory | Improve across trials without changing weights | Self-evaluation is inherently reliable |
| 05 Voyager | Automatic curriculum, code skill library, verification loop | Preserve successful behavior as composable assets | Minecraft success directly generalizes to the real world |
| 06 AutoGen | Conversable agents and conversation programming | Compose roles, messages, and control flow | More agents are always better |
| 07 MCP | Client–Server protocol boundary | Standardize discovery and use of external tools and context | A protocol alone solves authorization, security, and quality |
| 08 SWE-bench | Real issue–patch–test tasks | Score final repository behavior instead of prose | One leaderboard number represents all coding ability |
| 09 SWE-agent | Agent–Computer Interface | Design operable and diagnosable interfaces for models | Gains come only from better prompting |
| 10 Building Effective Agents | Composable workflows and autonomous agents | Increase autonomy only when the task requires it | Every LLM application should become an agent |
| 11 Context Engineering | Finite attention budget | Load the smallest high-signal context when needed | Longer windows automatically solve long-horizon work |
| 12 Harness Engineering | Repository knowledge, tools, constraints, and feedback loops | Make the environment legible, testable, and maintainable | Less manually written code removes the need for engineering judgment |
| 13 MemGPT | Virtual context paging, self-editing memory, heartbeat chaining | Separate main context, verbatim recall logs, and archival storage with on-demand paging | Copying 2023 prompt layout directly avoids KV-cache prefix invalidation |
| 14 GraphRAG | Entity graph, Leiden communities, scored Map-Reduce | Pre-build multi-level community summaries to answer corpus-wide sensemaking (QFS) | Beats hybrid vector RAG on pinpoint lookups or high-churn streams |
| 15 DeepSeek-R1 | RLVR rule rewards, critic-free GRPO, distillation | Verifiable outcomes elicit self-verification; explore with large RL, deploy via distillation | Small base models match teachers via direct RL alone, or every node needs long thinking |
| 16 τ-bench | Tool–Agent–User sandbox, DB hash equivalence, `pass^k` | Gate interactive reliability with deterministic DB end states and `pass^k` curves | Matching final DB state alone proves full pre-write policy compliance |
| 17 A2A & AG-UI | Signed Agent Cards, 9-state Tasks, RFC 6902 event streams | Decouple tools (MCP), cross-org delegation (A2A v1.0), and UI sync (AG-UI) cleanly | Tightly coupled in-process subagents should become network A2A microservices |
| 18 Claude Code & SDK | Lean computing primitives, deterministic hooks, subagent isolation | Give the agent a controlled computer and enforce invariants with `PreToolUse`/`PostToolUse` | Regex hooks can substitute for OS/container security sandboxes |

## How to read one guide

These guides are not short concept summaries. Each page develops one mechanism that you can trace by hand. Use this order:

1. **Start with the core mental model and problem scenario.** Identify the exact bottleneck the source addresses before memorizing terminology.
2. **Name the components and state.** Find the inputs, persistent or temporary state, decision maker, and outputs.
3. **Walk through the control flow.** Pay particular attention to how environmental feedback reaches the next round and what terminates the loop.
4. **Follow the worked example.** At each step, ask what the system can observe, what it updates, and why the next action follows.
5. **Read the minimal code or message trace.** Check whether you could reconstruct a testable implementation from the explanation.
6. **Then examine evidence and trade-offs.** Keep reported results, evidence boundaries, and 2026 production trade-offs separate.
7. **Finish with the self-check.** Answer before expanding each solution. If you cannot explain feedback, failure modes, or termination, return to the mechanism section.

> [!success] What mastery looks like
> Without looking at the page, you should be able to draw the core loop or state machine, walk a new example through the complete trajectory, and name at least one condition under which it fails. Remembering the one-sentence summary is not yet mastery.

Most guides should take 20–40 minutes. Their lengths are deliberately uneven: a complex mechanism receives more space, while a shorter mechanism is not padded to meet a quota.

> [!tip] When you need prerequisites or hands-on course practice
> Return to [[agent-core/00-index|Agent Core Runtime]], [[tool-calling/00-index|Tool Calling and ACI Tool Design]], [[context-engineering/00-index|Context Engineering]], [[agent-memory/00-index|Agent Memory Systems]], [[rag/00-index|Reranking, Agentic RAG, and GraphRAG]], [[mcp/00-index|Model Context Protocol (MCP 2026)]], [[multi-agent-and-protocols/00-index|Multi-Agent Collaboration, A2A, and AG-UI]], [[coding-agents-and-harness/00-index|Coding Agents and Harness Engineering]], [[fine-tuning-and-agentic-rl/00-index|Model Fine-Tuning and Agentic RL]], or [[evaluation-framework/00-index|Agent Evaluation Framework and Regression Loops]]. This module teaches the landmark works instead of repeating full courses.

## Reading progress

- [ ] 01 ReAct
- [ ] 02 Toolformer
- [ ] 03 Generative Agents
- [ ] 04 Reflexion
- [ ] 05 Voyager
- [ ] 06 AutoGen
- [ ] 07 Introducing the Model Context Protocol
- [ ] 08 SWE-bench
- [ ] 09 SWE-agent
- [ ] 10 Building Effective Agents
- [ ] 11 Effective context engineering for AI agents
- [ ] 12 Harness engineering
- [ ] 13 MemGPT
- [ ] 14 GraphRAG
- [ ] 15 DeepSeek-R1
- [ ] 16 τ-bench & τ²-bench
- [ ] 17 A2A v1.0 & AG-UI
- [ ] 18 Claude Code & Modern Coding Agent Architecture

## Admission rule

This is a rolling bibliography, but it will not chase every new paper. A future addition must have a verifiable first-party source, must change a foundational agent paradigm, interface, protocol, evaluation method, or production practice, and must not merely repeat one of the current eighteen works. New items append numbers rather than renumbering old files, keeping Obsidian links and public URLs stable.
