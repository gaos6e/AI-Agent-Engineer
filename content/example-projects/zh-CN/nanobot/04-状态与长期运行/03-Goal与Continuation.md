---
title: "Goal 与 Continuation"
tags:
  - nanobot
  - Goal
  - Continuation
  - 长任务
lang: zh-CN
translation_key: examples/nanobot/04-状态与长期运行/03-Goal与Continuation.md
translation_route: en/examples/nanobot/04-state-and-long-running-work/03-goals-and-continuations
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/03-Goal与Continuation
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Goal 与 Continuation：授权后的持续工作

Goal 是 Session metadata 中的 `goal_state`，不是独立线程或计时器。active 目标通过 Runtime Context 再次进入模型。普通一句“帮我做事”不会授予模型创建持续 goal 的权限；`/goal <完整目标>` 是明确的启动入口，工具执行边界也核对授权。

`CreateGoalTool` 建立目标；`UpdateGoalTool` 使用 complete/cancel/block/replace 等动作。工具的 schema 和 action 与当前 Chat 中其他产品的 goal 工具不是一回事，不能套用其他系统的参数。

## 两种继续运行

Runner 可以通过 continuation callback 在模型结束候选后继续；Loop 在工具循环预算边界还可安排内部 continuation。`session/turn_continuation.py` 要求活跃/明确请求 goal、可用 pending Queue 和符合策略的停止条件，内部续跑不作为新用户输入保存。当前 goal continuation 上限为 12 轮；达到限制不会获得无穷资源。

`process_direct()` 通常没有总线的 pending Queue，因此不能把 Gateway 的自动续跑行为视为所有入口的保证。持续目标使用相应 retry policy，但当前模型流仍遵循流空闲超时；旧教材“goal 取消 LLM 固定 wall timeout”不是新版事实。

完成状态来自显式状态更新及运行证据，不是模型回复了一句“完成”。替换目标需要新的明确授权；副作用操作的授权范围也不会因 goal active 而自动扩大。

**源码实验：**运行 `tests/session/test_goal_state.py` 与 `test_turn_continuation.py`，对比普通消息和 goal_requested metadata；指出哪条断言证明内部消息不再保存成 user 输入。真实 `/goal` 可能产生多轮 API 费用，当前维护未跑在线 sustained goal。

**掌握依据：**解释触发、持久化位置、续跑条件与停止上限，区分 goal、Cron 和 Subagent 的职责。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/tools/long_task.py::CreateGoalTool](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/long_task.py#L133)
- [nanobot/agent/tools/long_task.py::UpdateGoalTool](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/tools/long_task.py#L264)
- [nanobot/agent/goal_permission.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/goal_permission.py)
- [nanobot/session/turn_continuation.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/session/turn_continuation.py)
- [tests/session/test_goal_state.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/session/test_goal_state.py)
- [tests/session/test_turn_continuation.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/session/test_turn_continuation.py)
