---
title: "Cron 与 Heartbeat"
tags:
  - nanobot
  - Cron
  - Heartbeat
  - 自动化
lang: zh-CN
translation_key: examples/nanobot/04-状态与长期运行/04-Cron与Heartbeat.md
translation_route: en/examples/nanobot/04-state-and-long-running-work/04-cron-and-heartbeat
translation_default_route: zh-CN/examples/nanobot/04-状态与长期运行/04-Cron与Heartbeat
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# Cron 与 Heartbeat：时间触发不等于持续目标

CronService 保存 schedule 与执行状态；Gateway 让到期工作进入 Agent。CLI 的一次 agent 命令结束后，不会留下持续运行的调度服务。

| 机制 | 触发与输入 | 关注的边界 |
| --- | --- | --- |
| 用户 Cron | at/every/cron schedule + session 绑定 | 到期计算、任务完成状态、投递路由 |
| Heartbeat 系统任务 | 配置间隔 + HEARTBEAT.md 的活跃内容 | 找可用 session/Channel，判断是否需要行动 |
| Dream 系统任务 | 新归档材料 + 配置间隔 | 记忆整理与 cursor |

`<workspace>/cron/jobs.json` 保存 workspace 的 job 定义。用户任务需要关联目标 Session，活跃 Session 时可延后到其空闲边界，避免与用户当前 Turn 竞争。时区影响 cron 表达式计算；at/every 与 cron 表达式不是相同的调度语义。不要将“每 60 秒检查”理解成严格每 60 秒成功送达。

系统任务与用户任务不能只按 name 字符串随意构造。Gateway 的组装与 handler 决定 Heartbeat/Dream 的受控能力。Heartbeat 没有活跃条目时可以跳过；需要真实模型解释任务时可能产生 API 调用。

## 可靠性的实际边界

store 原子保存、deadline 更新、失败状态与投递各有自己的逻辑。手动 run 和定时触发也有不同状态更新；进程中断与外部动作失败不能自动等同 exactly-once。先研究 `test_cron_persistence.py`、`test_cron_active_rearm.py` 与 session delivery 测试。

**离线任务：**用 CronService 测试中的假时钟/回调，解释下一次到期时间、活跃 session 延后和失败结果。修改 schedule 前先比较时区。**可选在线任务：**在隔离 Gateway 中创建只产生简短文本的提醒，记录触发时间、目标 key 和实际送达；没有执行时记为预期流程，不能声称提醒已成功。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/cron/service.py::CronService](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cron/service.py#L168)
- [nanobot/agent/automation_turns.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/automation_turns.py)
- [nanobot/agent/cron_turns.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/cron_turns.py)
- [nanobot/cli/gateway_runtime.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/cli/gateway_runtime.py)
- [tests/cron/test_cron_persistence.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/cron/test_cron_persistence.py)
- [tests/cron/test_cron_active_rearm.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/cron/test_cron_active_rearm.py)
- [tests/cron/test_session_delivery.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/cron/test_session_delivery.py)
