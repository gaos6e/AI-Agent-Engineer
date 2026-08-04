---
title: "Toolformer: learning when and how to call tools"
aliases:
  - Toolformer learning guide
tags:
  - ai-agent
  - landmark-readings
  - tool-use
content_origin: original
content_status: validated
source_type: paper
source_title: "Toolformer: Language Models Can Teach Themselves to Use Tools"
source_url: https://arxiv.org/abs/2302.04761
source_version: arXiv v1
source_date: 2023-02-09
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/02-Toolformer-让模型学会调用工具.md"
translation_source_hash: d23b459e18fb5ea841f84498942a35aacc42f2f6273cc16961b8b4a76918b721
translation_route: zh-CN/landmarks/02-Toolformer-让模型学会调用工具
translation_default_route: zh-CN/landmarks/02-Toolformer-让模型学会调用工具
---

# Toolformer: learning when and how to call tools

> [!info] Original source
> Timo Schick et al., 2023: [Toolformer: Language Models Can Teach Themselves to Use Tools](https://arxiv.org/abs/2302.04761). This guide uses arXiv v1.
>
> This is an original learning guide, not a reproduction. Copyright and the complete paper remain with the original source.

## The idea in one sentence

Toolformer is not primarily about writing a runtime tool loop. It uses a few API demonstrations to generate training data from which a language model learns **when to call a tool, which tool to call, what arguments to pass, and how to continue from the result**.

```mermaid
flowchart LR
    D["Ordinary text data"] --> S["Model samples candidate API calls"]
    S --> X["Execute the API and collect its result"]
    X --> G["Compare future-token loss with and without the call"]
    G -->|"The call helps"| K["Keep the annotated example"]
    G -->|"Insufficient benefit"| R["Discard it"]
    K --> F["Continue training the model"]
```

## The mechanism

The authors write a small number of demonstrations for tools such as a calculator, question-answering system, search engines, translation system, and calendar. The base model samples possible insertion points and arguments for API calls in a large ordinary-text corpus. The system executes each candidate and tests whether adding the call and result significantly reduces the model's loss on later text. Only useful calls survive into the training set.

The filtering stage matters. Every callable location is not treated as a positive example. The model's own language-modeling signal removes calls that fail to help. Training remains language modeling, but the text now contains API segments the model can learn to produce and use.

## Why it became a landmark

Earlier tool use was often an external rule: application code decided when to retrieve something, then inserted the result into a prompt. Toolformer made the calling decision a learned behavior and addressed tool choice, timing, arguments, and result consumption together. That idea sits on the same historical line as later structured function calling, tool-use fine-tuning, and synthetic agent trajectories.

## Evidence and limits

The paper reports improvements on several zero-shot downstream tasks without a clear sacrifice in general language modeling. However, it uses a fixed set of APIs, specialized text markers, and an offline training pipeline. Tool responses also need to fit a single text sequence.

> [!warning] It is not the whole of modern tool calling
> Production agents still need JSON Schema validation, authorization, timeouts, idempotency, concurrency, error semantics, and defenses against untrusted results. Toolformer shows that calling behavior can be learned; it does not replace the runtime around that behavior.

## Engineering principles that still hold

- The value of tool-use examples comes from whether the call makes the downstream task easier, not from raw volume.
- Negative examples matter: a model must also learn **not** to call a useless tool.
- Tool descriptions, arguments, and returns need stable contracts, or training and runtime semantics drift apart.
- Evaluation should cover task success, unnecessary-call rate, and calling cost.

## How it differs from ReAct

[[01-react-reasoning-and-acting-loop|ReAct]] mainly demonstrates a runtime reasoning-and-action trajectory. Toolformer mainly demonstrates how tool-use behavior can be acquired through data and training. One focuses on the agent loop and the other on learned model capability. They can be combined, but neither replaces the other.

## Check your understanding

- [ ] Explain why candidate calls must be executed before filtering.
- [ ] Design a paired example in which one call helps and another does not.
- [ ] List the production safety layers still missing after tool selection has been learned.

Previous: [[01-react-reasoning-and-acting-loop|ReAct]] · Next: [[03-generative-agents-memory-reflection-and-planning|Generative Agents]] · Back to the [[index|landmark reading index]]
