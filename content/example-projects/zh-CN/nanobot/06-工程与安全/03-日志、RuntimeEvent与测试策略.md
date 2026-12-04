---
title: "日志、RuntimeEvent 与测试策略"
tags:
  - nanobot
  - 可观测性
  - RuntimeEvent
  - 测试
lang: zh-CN
translation_key: examples/nanobot/06-工程与安全/03-日志、RuntimeEvent与测试策略.md
translation_route: en/examples/nanobot/06-engineering-and-security/03-logging-runtime-events-and-testing
translation_default_route: zh-CN/examples/nanobot/06-工程与安全/03-日志、RuntimeEvent与测试策略
content_origin: original
content_status: validated
source_checked: 2026-10-01
nanobot_version: "0.3.5"
---

# 日志、事件与测试：保留能证明判断的证据

先识别最后成功边界，再选证据。全量日志越多不等于定位越准确；尤其不要记录真实 key、完整 headers 或敏感对话。

| 证据 | 能说明什么 | 主要限制 |
| --- | --- | --- |
| Stage 日志 | restore 到 respond 的阶段、耗时与异常 | 不是旧版 ctx.trace；也不是持久事件日志 |
| Runner hook | iteration、响应、工具与停止 | 回调策略会影响错误传播 |
| AgentEvent/EventSink | 当前输出与重试等结构化通知 | 是否消费取决于当前表面 |
| RuntimeEvent | Session/运行状态变化 | 不保证重连无损回放 |
| JSONL + checkpoint | 已保存的会话/进度边界 | 不能证明远端送达或工具恰好一次 |
| 测试断言 | 特定输入条件下的契约 | mock 覆盖不等于线上服务验证 |

usage 需标明 reported 或 estimated，TTFT 与 generation time 是分开的本地测量；多轮累计不等于单次请求。没有指标时应记录缺失，不补一个猜测值。

## 适合源码学习的测试顺序

先用本库的离线小实验确认消息变化，再读上游同主题 unit/integration 测试。定位回归后只运行相关文件；Provider、Channel、MCP 的联网测试需要不同条件。假 Provider 驱动真实 Runner 是有价值的核心验证，但它无法证明真实模型会选择工具或生成好答案。

```powershell
Set-Location $nbSource
python -m pytest -q tests/agent/test_runner_core.py tests/agent/test_runner_tool_execution.py
```

上游测试可能创建运行文件，应使用独立学习环境。当前维护运行的范围和结果见[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/nanobot/00-版本与验证|验证记录]]。新增功能测试应该覆盖行为分支和边界，例如错误参数不执行主体、取消完成清理、默认模型切换不影响已捕获 runtime，而不是照着代码断言每个内部赋值。

**完成依据：**为一个故障提供版本/key/阶段、一个最小复现和一个支持判断的断言，并写明 mock、真实调用与未确认部分。

## 源码核对

以下链接固定到 v0.3.5 的 commit；测试链接是进一步验证入口，是否实际运行见版本记录。

- [nanobot/agent/loop.py::AgentLoop._run_turn_stage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/agent/loop.py#L1689)
- [nanobot/events.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/events.py)
- [nanobot/bus/runtime_events.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/bus/runtime_events.py)
- [nanobot/providers/base.py::LLMUsage](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/nanobot/providers/base.py#L269)
- [tests/agent/test_runner_core.py](https://github.com/HKUDS/nanobot/blob/1bb712d3488915ca4ed9ccc1a93067ff722f5ab9/tests/agent/test_runner_core.py)
