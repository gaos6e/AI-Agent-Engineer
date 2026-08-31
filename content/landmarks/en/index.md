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
source_checked: 2026-08-09
lang: en
translation_key: "landmarks/index.md"
translation_source_hash: 9eb4aaafe0e7096ab2736bbeb7aeb2b03a0d4eb419629bdc1d280077c3ea2e19
translation_route: zh-CN/landmarks
translation_default_route: zh-CN/landmarks
site_page: landmark-library
---

# AI agent landmark readings

This is neither course 58 nor an example project. It is an independent reading module alongside the course and example areas. Twelve influential papers and engineering articles trace how AI agents evolved from systems that reason and act into systems that can work in real engineering environments over long horizons.

> [!important] Content and copyright boundary
> Every note is an original learning guide reorganized from a first-party source. The module does not reproduce the full text of any paper, article, or post and is not a substitute for the source. Each page records the title, author or publisher, version, date, and original link so that details can be checked at their origin.

## The perspective you will build

By the end, you should be able to separate five technical lines that are often blurred together:

1. **Agent loops**: how a model cycles through reasoning, action, and environmental observation.
2. **Learning and memory**: how failures, long-term memory, and reusable skills affect later action.
3. **Collaboration and protocols**: how multiple agents are orchestrated and how model applications connect to external data and tools.
4. **Real evaluation and interfaces**: how capabilities are accepted on real tasks and why environment interfaces change agent performance.
5. **Production harnesses**: how repositories, tools, constraints, feedback, and cleanup become an environment in which agents can work.

```mermaid
flowchart LR
    A["2022 · ReAct"] --> B["2023 · Tools, memory, reflection, and skills"]
    B --> C["2023–2024 · Multi-agent systems, real issues, and ACI"]
    C --> D["2024 · MCP and production patterns"]
    D --> E["2025–2026 · Context and harness engineering"]
```

## Recommended reading paths

| Theme | Landmark readings | Question to hold while reading |
| --- | --- | --- |
| Reasoning and tools | [[01-react-reasoning-and-acting-loop\|ReAct]], [[02-toolformer-learning-when-to-call-tools\|Toolformer]] | Is tool use a runtime prompting pattern or a learned model capability? |
| Memory and continual learning | [[03-generative-agents-memory-reflection-and-planning\|Generative Agents]], [[04-reflexion-learning-from-verbal-feedback\|Reflexion]], [[05-voyager-automatic-curriculum-and-skill-library\|Voyager]] | Should experience be stored as events, reflections, or executable skills? |
| Collaboration and interoperability | [[06-autogen-multi-agent-conversation-programming\|AutoGen]], [[07-mcp-an-open-protocol-for-external-systems\|MCP launch article]] | What is solved by role-based conversation, and what is solved by a shared connection protocol? |
| Evaluation and environment interfaces | [[08-swe-bench-real-issues-patches-and-tests\|SWE-bench]], [[09-swe-agent-agent-computer-interfaces\|SWE-agent]] | Did the model improve, or did the task, tools, and feedback become more agent-friendly? |
| Production engineering | [[10-building-effective-agents-workflows-to-agents\|Building Effective Agents]], [[11-effective-context-engineering-managing-limited-attention\|Effective Context Engineering]], [[12-harness-engineering-designing-the-agent-environment\|Harness Engineering]] | How can autonomy live inside a verifiable and maintainable system? |

## Comparison map

| # | Key unit introduced | Most reusable idea today | What it does not establish |
| --- | --- | --- | --- |
| 01 ReAct | Thought–Action–Observation trajectory | Update decisions with environmental feedback | Visible thought text is the model's true reasoning process |
| 02 Toolformer | Training examples containing API calls | Learn when and how to use tools | All modern structured tool-calling problems are solved |
| 03 Generative Agents | Memory stream, reflection, and planning | Retrieve experience and form higher-level beliefs | Believable simulation is equivalent to real human behavior |
| 04 Reflexion | Verbal feedback and episodic memory | Improve across trials without changing weights | Self-evaluation is inherently reliable |
| 05 Voyager | Automatic curriculum, code skill library, verification loop | Preserve successful behavior as composable assets | Minecraft success directly generalizes to the real world |
| 06 AutoGen | Conversable agents and conversation programming | Compose roles, messages, and control flow | More agents are always better |
| 07 MCP | Client–Server protocol boundary | Standardize discovery and use of external capabilities | A protocol alone solves authorization, security, and quality |
| 08 SWE-bench | Real issue–patch–test tasks | Score final repository behavior instead of prose | One leaderboard number represents all coding ability |
| 09 SWE-agent | Agent–Computer Interface | Design operable and diagnosable interfaces for models | Gains come only from better prompting |
| 10 Building Effective Agents | Composable workflows and autonomous agents | Increase autonomy only when the task requires it | Every LLM application should become an agent |
| 11 Context Engineering | Finite attention budget | Load the smallest high-signal context when needed | Longer windows automatically solve long-horizon work |
| 12 Harness Engineering | Repository knowledge, tools, constraints, and feedback loops | Make the environment legible, testable, and maintainable | Less manually written code removes the need for engineering judgment |

## How to read one guide

These guides are no longer short concept summaries. Each page develops one mechanism that you can trace by hand. Use this order:

1. **Start with the learning goals and problem scenario.** Identify the exact bottleneck the source addresses before memorizing terminology.
2. **Name the components and state.** Find the inputs, persistent or temporary state, decision maker, and outputs.
3. **Walk through the control flow.** Pay particular attention to how environmental feedback reaches the next round and what terminates the loop.
4. **Follow the worked example.** At each step, ask what the system can observe, what it updates, and why the next action follows.
5. **Read the pseudocode or message trace.** Check whether you could reconstruct a minimal implementation from the explanation.
6. **Then examine evidence and boundaries.** Keep reported results, the guide's structural explanation, and present-day engineering implications separate.
7. **Finish with the self-check.** Answer before expanding the solution. If you cannot explain feedback or termination, return to the mechanism section.

> [!success] What mastery looks like
> Without looking at the page, you should be able to draw the core loop, walk a new example through the complete trajectory, and name at least one condition under which it fails. Remembering the one-sentence summary is not yet mastery.

Most guides should take 20–40 minutes. Their lengths are deliberately uneven: a complex mechanism receives more space, while a shorter mechanism is not padded to meet a quota.

> [!tip] When you need prerequisites
> Return to [[agent-core/00-index\|Agent core]], [[tool-calling-function-calling/00-index\|Tool calling]], [[context-engineering/00-index\|Context engineering]], [[mcp/00-index\|MCP]], [[multi-agent-collaboration/00-index\|Multi-agent collaboration]], or [[evaluation-framework/00-index\|Evaluation framework]]. This module teaches the original works instead of repeating full courses.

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

## Admission rule

This is a rolling bibliography, but it will not chase every new paper. A future addition must have a verifiable first-party source, must change a foundational agent paradigm, interface, evaluation method, or production practice, and must not merely repeat one of the current twelve works. New items append numbers rather than renumbering old files, keeping Obsidian links and public URLs stable.
