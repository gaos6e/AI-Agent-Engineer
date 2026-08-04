---
title: "SWE-agent: why the Agent-Computer Interface changes performance"
aliases:
  - SWE-agent paper guide
  - ACI guide
tags:
  - ai-agent
  - landmark-readings
  - coding-agent
content_origin: original
content_status: validated
source_type: paper
source_title: "SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering"
source_url: https://arxiv.org/abs/2405.15793
source_version: arXiv v3
source_date: 2024-05-06
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/09-SWE-agent-Agent计算机接口.md"
translation_source_hash: a15516d6c049b324333d68bb1cbb0739f17ce837faac61efe1bd6f3c4a5fee29
translation_route: zh-CN/landmarks/09-SWE-agent-Agent计算机接口
translation_default_route: zh-CN/landmarks/09-SWE-agent-Agent计算机接口
---

# SWE-agent: why the Agent-Computer Interface changes performance

> [!info] Original source
> John Yang et al., 2024: [SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering](https://arxiv.org/abs/2405.15793). This guide uses arXiv v3.
>
> This is an original learning guide, not a reproduction. Copyright and the complete paper remain with the original source.

## The idea in one sentence

SWE-agent's core contribution is not merely another coding agent. It treats a model as a new kind of computer user that needs purpose-built commands, feedback formats, and editing constraints—an **Agent-Computer Interface (ACI)** whose design materially affects performance.

```mermaid
flowchart LR
    M["LM Agent"] <--> A["ACI: search, view, edit, execute"]
    A <--> C["Code repository and terminal"]
    C --> F["Compact, explicit, recoverable feedback"]
    F --> M
```

## What an ACI contains

An ACI is the abstraction layer between an agent and a computer. It includes both the available commands and the way the environment returns information. For coding tasks, it should support locating files and symbols, viewing bounded regions, making precise edits, running tests, and returning errors that help the model recover from invalid operations.

People use IDEs because a raw filesystem and shell do not express every intent efficiently. Models have their own capabilities and limits. A visual interface designed for people may not suit a text model, while long shell output, silent failures, and brittle editing commands waste context.

## What evidence the paper provides

The authors evaluate the system on SWE-bench and HumanEvalFix and ablate ACI design choices. The paper reports that SWE-agent with GPT-4 Turbo resolved about 12.5% of the then-current full SWE-bench, and that on a 300-task ablation subset its custom ACI resolved about 10.7 percentage points more than a baseline using only the default shell. It also tested interface transfer with another model.

These results support the claim that interface design can change performance without changing model weights. They do not imply that the historical implementation or percentages remain state of the art.

## Four properties of a good ACI

1. **Explicit operations**: command names, arguments, and scope are easy to choose.
2. **Compact feedback**: results contain what the next step needs, not unbounded logs.
3. **Recoverable errors**: invalid edits explain the failure and leave the repository usable.
4. **Verifiable state**: the agent can run tests, inspect the diff, and confirm behavior.

> [!warning] More tools are not automatically better
> Overlapping commands create choice ambiguity, long output consumes context, and hidden side effects prevent a reliable state model. An ACI optimizes task operability, not feature count.

## Engineering principles that still hold

- Return structured summaries while preserving a path to expand the original evidence on demand.
- Bound editing operations and keep the source unchanged when an edit fails.
- Expose tests, lint, builds, diffs, and runtime logs as direct feedback surfaces.
- Regression-test ACI changes because even renaming a tool may change behavior.

## From ACI to harness

ACI primarily concerns the immediate interface between an agent and a computer. [[12-harness-engineering-designing-the-agent-environment|Harness Engineering]] expands the scope to repository knowledge, architecture constraints, CI, observability, and continuous cleanup. ACI is a critical part of the harness, not the whole thing.

## Check your understanding

- [ ] Compare default shell output with agent-friendly feedback.
- [ ] Define success, failure, and rollback semantics for a file-editing tool.
- [ ] Design a controlled experiment that changes the ACI but not the model.

Previous: [[08-swe-bench-real-issues-patches-and-tests|SWE-bench]] · Next: [[10-building-effective-agents-workflows-to-agents|Building Effective Agents]] · Back to the [[index|landmark reading index]]
