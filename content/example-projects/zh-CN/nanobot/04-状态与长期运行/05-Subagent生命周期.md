---
title: "Subagent 生命周期"
tags:
  - nanobot
  - Subagent
  - AgentRunner
lang: zh-CN
translation_key: examples/nanobot/04-状态与长期运行/05-Subagent生命周期.md
translation_route: en/examples/nanobot/04-state-and-long-running-work/05-subagent-lifecycle
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/05-Subagent生命周期
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Subagent：共享 runtime，隔离一次执行

SubagentManager 拥有任务表、状态表、session→task 关联和并发槽。spawn 建立后台 Task，run_inline 等待一次受控执行；二者都使用 AgentRunner。Subagent 不是复制整个 Gateway 或一个新的长期主 Session。

创建时传入本次捕获的 `LLMRuntime`，在同一个 Provider/model 选择上执行；有效 project scope 和 RequestContext 决定工作目录与工具路由。它有自己的初始消息和 ToolRegistry；工具 scope 会限制可用能力。不能认为所有主 Agent 工具都会原样继承，也不能无条件递归 spawn。

当前默认 `maxConcurrentSubagents=4`；超额等待 Semaphore 槽，不是丢弃任务。Task 被保存在 manager，完成、错误或取消都要更新状态并移除运行引用。关停由 close/cancel_by_session 等路径协调。

后台结果经 `_announce_result()` 发布为内部 InboundMessage，使用来源的有效 Session Key override，让结果进入主 Agent pending Queue 或后续处理。它不是直接替主 Agent 向用户投递一份 OutboundMessage。run_inline 的返回与后台 announce 各有调用者，调试时先确认使用哪种。

**设计解读：**独立消息与有限工具减少主会话干扰，主 Agent 仍负责把委派结果纳入用户问题。但共享 Provider 和文件作用域不提供进程隔离，工具边界仍需要单独验证。

**练习：**读生命周期测试，给任务画 queued→running→done/error/cancelled，并找取消后清理断言。说明来源 key 为什么比 `channel:chat_id` 猜测更可靠。在线委派需模型请求，当前维护的核心离线实验不覆盖在线协作质量。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/subagent.py::SubagentManager.spawn](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/subagent.py#L227)
- [nanobot/agent/subagent.py::SubagentManager._run_admitted_subagent](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/subagent.py#L383)
- [nanobot/agent/subagent.py::SubagentManager._announce_result](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/subagent.py#L488)
- [tests/agent/test_subagent_lifecycle.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_subagent_lifecycle.py)
