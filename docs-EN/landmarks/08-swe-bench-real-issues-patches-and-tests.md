---
title: "SWE-bench: evaluating coding agents with real issues, patches, and tests"
aliases:
  - SWE-bench paper guide
tags:
  - ai-agent
  - landmark-readings
  - evaluation
content_origin: original
content_status: validated
source_type: paper
source_title: "SWE-bench: Can Language Models Resolve Real-World GitHub Issues?"
source_url: https://arxiv.org/abs/2310.06770
source_version: arXiv v3
source_date: 2023-10-10
source_checked: 2026-08-05
lang: en
translation_key: "landmarks/08-SWE-bench-用真实Issue评测编码Agent.md"
translation_source_hash: 00b11db9458f2cbe0844a7ac3323b441398eeb030dd525c7c906c859dd115c48
translation_route: zh-CN/landmarks/08-SWE-bench-用真实Issue评测编码Agent
translation_default_route: zh-CN/landmarks/08-SWE-bench-用真实Issue评测编码Agent
---

# SWE-bench: evaluating coding agents with real issues, patches, and tests

> [!info] Original source
> Carlos E. Jimenez et al., ICLR 2024: [SWE-bench: Can Language Models Resolve Real-World GitHub Issues?](https://arxiv.org/abs/2310.06770). This guide uses arXiv v3.
>
> This is an original learning guide, not a reproduction. Copyright and the complete paper remain with the original source.

## The idea in one sentence

SWE-bench moves coding evaluation beyond short function generation: give a model a historical issue and the repository version where it occurred, let it edit multiple files, and use real tests to decide whether the patch fixes the problem without breaking existing behavior.

```mermaid
flowchart LR
    I["Real GitHub issue"] --> R["Repository fixed to the affected revision"]
    R --> A["Agent reads, searches, and edits code"]
    A --> P["Candidate patch"]
    P --> T["FAIL_TO_PASS + PASS_TO_PASS tests"]
    T --> S["Resolved / not resolved"]
```

## How the benchmark was built

The authors started from real pull requests and selected tasks that clearly resolve an issue, contribute tests, install successfully, and support executable evaluation. Paper v3 describes a full collection of 2,294 issues from 12 popular Python repositories. Each task binds an issue description, the repository at a particular commit, and test relationships derived from the real fix.

The key question is not whether a candidate resembles the maintainer's patch. It is whether tests that should have failed now pass while tests that should have kept passing still do. That turns “generate plausible code” into “restore an executable behavior contract.”

## Why it was a turning point

Real issues often require tracing causes across functions, classes, and files. Repository context is much larger than one prompt, and a system must search, edit, execute, and diagnose. SWE-bench therefore evaluates more than a language model and helped drive retrieval, tool-interface, execution-environment, and agent-harness work.

Early baselines in the paper resolved few tasks. Historically, that showed that a model able to write local code could still struggle with end-to-end repository maintenance. That lesson matters more than any single percentage.

> [!warning] Leaderboard numbers need version context
> Later work introduced Lite, Verified, and other subsets, while task cleaning, evaluation harnesses, models, and agent settings kept changing. A comparison must name the dataset variant and version, public-test access, sampling budget, and evaluation script—not quote only a resolve rate.

## Engineering principles that still hold

- Pin the repository revision, dependencies, and test environment so a result can be reproduced.
- Test new behavior and verify that old behavior has not regressed.
- Score executable outcomes rather than the model's claim that it has fixed the issue.
- Guard against test and patch leakage, and distinguish retrieval of a historical fix from genuine problem solving.

## What it does not measure

SWE-bench mainly covers code fixes for existing issues. It does not fully represent requirement discovery, architecture design, long-term operations, security response, or collaboration with a real team. A high score on one benchmark cannot replace product-level end-to-end acceptance.

## Check your understanding

- [ ] Explain what FAIL_TO_PASS and PASS_TO_PASS each protect against.
- [ ] List the environment details a reproducible coding evaluation must pin.
- [ ] Explain why a patch can be correct even when it differs from the reference patch.

Previous: [[07-mcp-an-open-protocol-for-external-systems|MCP launch article]] · Next: [[09-swe-agent-agent-computer-interfaces|SWE-agent]] · Back to the [[index|landmark reading index]]
