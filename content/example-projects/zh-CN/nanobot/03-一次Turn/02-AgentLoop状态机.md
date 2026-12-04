---
title: "AgentLoop：一次 Turn 的阶段"
tags:
  - nanobot
  - AgentLoop
  - 状态机
lang: zh-CN
translation_key: examples/nanobot/03-一次Turn/02-AgentLoop状态机.md
translation_route: en/examples/nanobot/03-one-turn/02-agentloop-state-machine
translation_default_route: zh-CN/examples/nanobot/03-一次Turn/02-AgentLoop状态机
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# AgentLoop：一次 Turn 的七个阶段

旧文件名保留以稳定链接。**v0.3.5 已没有 `TurnState` 枚举、`_TRANSITIONS` 转换表或 `ctx.trace` 状态机。** 当前 `_process_message()` 显式依次调用 `_run_turn_stage()`。阶段划分仍有学习价值，但不要按旧接口设置断点。

| 阶段名 | 处理函数 | 主要变化 |
| --- | --- | --- |
| restore | `_restore_turn` | 得到 Session，准备/恢复入站与必要的历史 |
| compact | `_compact_session` | 执行应在入模前完成的压缩准备 |
| command | `_dispatch_command` | 若命令已处理，直接返回 outbound |
| build | `_build_turn` | 确定本轮 runtime、TranscriptInput、RequestContext 与工具 |
| run | `_run_turn` | 调用 Runner，接收结果；必要时处理 continuation |
| save | `_persist_turn` | 保存会话、统计与检查点边界 |
| respond | `_prepare_outbound` | 记录停止原因，组装或抑制回复 |

`TurnContext` 是一次 Turn 的可变工作对象：输入时只有 msg/key 等；restore 后有 session；build 后有 runtime 和 transcript_input；run 后有 final_content/all_messages/stop_reason。它不是磁盘 schema。`require_session()` 与 `require_runtime()` 检查阶段依赖，调用太早会报错。

## 为什么需要 Loop 和 Runner 两层

Loop 关心“哪个用户/Session/项目、命令、上下文、保存和投递”；Runner 关心“模型返回什么、工具怎么执行、是否再请求模型”。Loop 的 run 阶段可能只调用一次 Runner，但 Runner 内含多轮请求。CLI、SDK、Channel 复用这一分工。

**设计解读：**显式阶段调用让正常顺序直接可读，避免从枚举名和动态 handler 推断过程。这不是对所有系统都应采用该设计的结论。

## 亲自观察

运行 `offline_lab.py --scenario session`，日志应显示两组 restore 到 respond 阶段。在 `_run_turn_stage` 停住，查看 name 和 ctx 中刚产生的对象；在 command 阶段观察返回值控制早退。异常分支会由该阶段记录失败并继续向调用者传播；不保证每次失败都走完整七段。

**继续条件：**解释为什么 command 可以跳过 build/run/save/respond，为什么 Loop 不能把 Runner 消息整份写入磁盘。接着读[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/03-一次Turn/03-ContextBuilder与模型上下文|ContextBuilder]]。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/loop.py::TurnContext](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L133)
- [nanobot/agent/loop.py::AgentLoop._process_message](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1594)
- [nanobot/agent/loop.py::AgentLoop._run_turn_stage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1689)
- [tests/agent/test_loop_runner_integration.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_loop_runner_integration.py)
