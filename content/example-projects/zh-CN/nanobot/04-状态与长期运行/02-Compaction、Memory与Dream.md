---
title: "Compaction、Memory 与 Dream"
tags:
  - nanobot
  - Memory
  - Compaction
  - Dream
lang: zh-CN
translation_key: examples/nanobot/04-状态与长期运行/02-Compaction、Memory与Dream.md
translation_route: en/examples/nanobot/04-state-and-long-running-work/02-compaction-memory-and-dream
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/02-Compaction、Memory与Dream
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 压缩、Memory 与 Dream：不同目的、不同证据

先完成 Session 章节。本页是深入参考，理解“历史太长怎么办”即可开始；不要求第一次运行就触发完整 Dream。

| 机制 | 目的 | 主要输出 |
| --- | --- | --- |
| 请求治理 | 让当次请求满足上下文预算 | 裁剪/规范化的 model messages 与 provider context |
| Session compaction | 将旧回放前缀替换为摘要边界 | summary checkpoint、归档水位 |
| Memory archive | 给长期整理保存材料 | `memory/history.jsonl` 中的归档条目 |
| Dream | 跨材料整理长期记忆与资料 | MEMORY/SOUL/USER 等允许内容、cursor 与 GitStore 记录 |

## 从历史到一次可发送请求

ContextGovernor 在每次请求前估计/检查预算、处理工具结果和上下文。Consolidator 与 MemoryArchiver 分工：归档材料和摘要回放不是直接把一条回复写进 MEMORY.md。空闲压缩只在捕获的 archive_end 边界提交摘要，后续并发追加保留；provider state 在替换旧回放边界后需要失效或重建。

供应商原生 compaction 可返回不透明续接状态；nanobot 仍要维护可移植的摘要边界。这两种表示不能随意拼接。token 估计与 reported usage 也不同，后者有时缺失；系统可能使用 estimated 用量，不能把它当供应商账单。

## Dream 的运行与失败边界

MemoryStore 提供 history cursor、Dream prompt 和有限工具集。Gateway 调度 Dream，成功完成后推进处理 cursor 并记录修改；失败/取消不能一概推进到最新。没有新的有效材料或任务未完成时可能不改 MEMORY。已归档但尚未 Dream 的材料并不保证模型每次请求都全文看见。

Dream 可涉及真实模型调用与文件修改。离线 session 实验不会证明 Dream 自动完成，也不会验证长期记忆质量。测试中先使用假的 runtime/返回，再单独进行可选在线小样本核验；不要以模型“记得数字”证明跨会话长期整理正确。

**深入实践：**读 compact_idle_session，画出“捕获边界 → archive → commit_summary_checkpoint → save”，解释为何在 archive 后追加的消息不能被吞掉。读 Dream 测试的 cursor 断言，列出成功、无改动和失败三种结果。正确回答这些问题即可按需进入 Goal 或后台任务。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/context_governance.py::ContextGovernor](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/context_governance.py#L207)
- [nanobot/agent/memory.py::MemoryArchiver](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/memory.py#L758)
- [nanobot/agent/memory.py::Consolidator.compact_idle_session](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/memory.py#L1222)
- [nanobot/agent/memory.py::MemoryStore](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/memory.py#L58)
- [tests/agent/test_dream.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_dream.py)
- [tests/agent/test_loop_consolidation_tokens.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_consolidation_tokens.py)
