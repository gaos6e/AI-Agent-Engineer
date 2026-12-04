---
title: "Logs、Metrics 与 Traces"
tags:
  - observability
  - opentelemetry
  - telemetry
aliases:
  - 可观测性三大信号
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 运行监控与OTel可观测性/01-可观测性基础/01-Logs、Metrics与Traces.md
translation_route: en/observability-and-monitoring/foundations/01-logs-metrics-and-traces
translation_default_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/01-Logs、Metrics与Traces
---

# Logs、Metrics 与 Traces

> [!abstract] 核心心智模型
> - **Metrics 看全局趋势、Traces 拆解单次 Agent 调用链、Logs 还原具体事件现场**：三者不是孤立工具，而是通过 `trace_id`、`span_id` 与共享 Resource 属性编织的一张网。
> - **Agent 的分布式 Trace 树与传统微服务截然不同**：一个根 Span（`invoke_agent`）会在循环中动态派生多个 `chat` 推理 Span、多个 `execute_tool` Span 乃至跨进程子 Agent 或 MCP Span。
> - **Metric Label 的高基数爆炸是线上最隐蔽的“自杀按钮”**：`gen_ai.conversation.id`、`trace_id`、`user_id` 和完整 Prompt 只能放进受控 Trace/Log，绝不能放进 Prometheus/OTel Metric Label。
> - **p95 无法通过“各实例 p95 求平均”得到**：尾延迟必须通过直方图（Histogram）在服务端聚合计算，并永远在指标名或元数据里钉死单位（如 `_ms`、`_s`）。

## 问题与直觉：为什么“日志打了一堆，慢请求还是查不出来”

一位工程师负责线上多轮知识库 Agent，凌晨 2 点收到告警：“端到端 p95 延迟从 2.4 秒飙到 14.8 秒！”

他登录后台，面对三块割裂的屏幕手足无措：
- 指标面板只看到“总平均耗时上涨”，既没拆清是检索慢、大模型首字慢还是工具超时，也因为把 `user_id` 塞进了 Prometheus label 导致监控查一次超时 30 秒；
- 日志系统里满屏自由文本 `ERROR: failed for user 93827`，没有 `trace_id` 也没有 `release_id`，完全拼不出一次多轮对话里到底发生了哪几步调用；
- 唯一接入的 Trace 只有最外层 HTTP 网关一条孤零零的 Span，里面 14 秒的黑盒耗时一无所知。

**可观测性的起点，是按数据形状给三类信号分配精确职责，并围绕 OTel GenAI Span 树把它们牢牢锚定在一起。**

## OTel GenAI 视角下的三大信号协同全景

```mermaid
flowchart TD
    REQ["用户请求进入 Agent 网关\nMetric: gen_ai.client.operation.duration (Histogram)\nLabel: service / env / gen_ai.provider.name / status"] --> ROOT["Root Span: invoke_agent\ngen_ai.agent.name=order_assistant\ngen_ai.conversation.id=conv-9081"]
    ROOT --> C1["Child Span 1: chat (推理规划)\ngen_ai.provider.name=anthropic\ngen_ai.usage.input_tokens=1420\ngen_ai.usage.output_tokens=185"]
    ROOT --> T1["Child Span 2: execute_tool\ngen_ai.tool.name=lookup_order\ngen_ai.tool.call.id=call_01"]
    T1 --> MCP["Downstream Span: MCP Server\n经 W3C traceparent 跨进程延续"]
    ROOT --> C2["Child Span 3: chat (生成回复)\ngen_ai.usage.input_tokens=1890\ngen_ai.usage.output_tokens=210"]

    T1 -.->|"关联 trace_id + span_id"| LOG["Structured JSON Log\nevent=tool_timeout / error_type=deadline_exceeded\n脱敏无 PII、无原始 Prompt"]
    ROOT -.->|"Exemplar / 筛选下钻"| MET["Metrics 看板\nRED / USE / Token 速率"]
```

## 三大信号的精准分工与核心陷阱

| 信号类型 | 数据形态 | 最擅长回答的工程问题 | 最容易踩的坑 |
| --- | --- | --- | --- |
| **Logs（结构化日志）** | 带时间戳、严重度与 JSON 字段的离散事件 | “第 3 轮调用 `lookup_order` 具体报了什么错？哪版配置触发了策略拦截？” | 打自由文本无法聚合；无意把 API Key、Authorization 头或用户 PII 写进日志 |
| **Metrics（时序指标）** | 按固定维度聚合的 Counter / Gauge / Histogram 数值序列 | “过去 1 小时错误率、p95 延迟、Token 消耗速率、队列堆积怎么变？” | 把 `trace_id`/`user_id`/`release_sha256` 塞进 Label 引发**高基数爆炸**；跨实例平均 p95 |
| **Traces（分布式追踪）** | 带父子层级与精确起止耗时的 Span 树 | “这笔 14 秒的慢请求，到底是检索慢、模型推理慢、工具超时还是重试死循环？” | 异步/线程边界未透传 `traceparent` 导致断链；全量保存成本过高；采样后误把“查不到”当“没发生” |

## Before / After：从不可查的自由文本日志到 OTel 关联结构化事件

### Before：无法聚合也无法关联的自由文本

```text
2026-12-04 08:30:10 ERROR something went wrong calling order tool for user 93827 (took 4)
```
这段日志集齐了四大反模式：无时区、无 `trace_id`、无 `release_id`、耗时 `4` 没写单位（4ms 还是 4s？），还顺手把原始用户数字 ID 露了出来。

### After：带完整 OTel GenAI 关联键与明确单位的结构化 JSON 日志

```json
{
  "timestamp": "2026-12-04T08:30:10.412Z",
  "severity": "ERROR",
  "service.name": "agent-gateway",
  "deployment.environment.name": "production",
  "service.version": "agent-2026.12.04.1",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
  "span_id": "00f067aa0ba902b7",
  "gen_ai.operation.name": "execute_tool",
  "gen_ai.provider.name": "openai",
  "gen_ai.tool.name": "lookup_order",
  "gen_ai.tool.call.id": "call_991a",
  "event.name": "tool_timeout",
  "error.type": "deadline_exceeded",
  "duration_ms": 4000
}
```

## Metric 类型、RED/USE 与尾延迟的硬核常识

1. **三类核心 Metric 原语**：
   - **Counter（单调递增计数器）**：请求数、错误数、`gen_ai.usage.input_tokens` / `output_tokens`、工具失败数。查询时总是算速率（`rate()`）或窗口增量（`increase()`）。
   - **Gauge（可升可降瞬时值）**：在飞并发请求数、Collector 内存队列长度、RAG 索引快照时龄。
   - **Histogram（直方图分布）**：TTFT（首字延迟）、端到端耗时 `gen_ai.client.operation.duration`、单次请求 Token 分布。**分桶边界必须围绕 SLO 阈值与典型推理区间专门设计**（例如 `[0.25, 0.5, 1.0, 2.0, 3.5, 5.0, 10.0, 30.0]` 秒，而不是沿用微服务毫秒级默认桶！）。
2. **为什么绝对不能对各实例 p95 求平均？**
   - 设实例 A 承接 990 个 100ms 请求，实例 B 承接 10 个 9,000ms 慢请求。两台实例 p95 简单平均高达 `4,550ms`，而全局真实 p95 其实只有 `100ms`！计算全局分位数必须在服务端合并所有实例的 Histogram 分桶（Prometheus 生态中经典 Histogram 支持服务端聚合，条件允许时官方更推荐使用自动分辨率的 Native Histogram；客户端预计算的 Summary 无法跨实例聚合）。
3. **三套快速排障检查框**：
   - **RED（面向请求服务）**：Rate（速率）、Errors（错误）、Duration（耗时分布）；
   - **USE（面向底层资源）**：Utilization（利用率）、Saturation（饱和排队）、Errors（硬件/连接池错误）；
   - **Google SRE 四个黄金信号**：Latency、Traffic、Errors、Saturation。

## 代码实践：Python 3.12+ 检查高基数 Label 与计算多实例真实 p95

```python
from __future__ import annotations

import math

ALLOWED_METRIC_LABELS = frozenset(
    {
        "service.name",
        "deployment.environment.name",
        "canary_cohort",
        "gen_ai.provider.name",
        "gen_ai.operation.name",
        "gen_ai.request.model",
        "task_type",
        "status",
    }
)


def validate_metric_labels(labels: dict[str, str]) -> None:
    """在 SDK 封装层强拦截高基数标签（如 trace_id / user_id / conversation_id / sha256）。"""
    forbidden = sorted(set(labels) - ALLOWED_METRIC_LABELS)
    if forbidden:
        raise ValueError(
            f"High-cardinality or unapproved metric labels blocked: {forbidden}. "
            "Move per-request/session identifiers to Trace Span attributes or structured Logs."
        )


def exact_pooled_p95(instance_latencies: list[list[float]]) -> tuple[float, float]:
    """对比错误做法（各实例 p95 求平均）与正确做法（汇总分布后算全局 p95）。"""
    def p95(vals: list[float]) -> float:
        s = sorted(vals)
        return s[max(0, math.ceil(0.95 * len(s)) - 1)]

    wrong_avg_of_p95 = sum(p95(inst) for inst in instance_latencies) / len(instance_latencies)
    pooled = [v for inst in instance_latencies for v in inst]
    true_global_p95 = p95(pooled)
    return round(wrong_avg_of_p95, 2), round(true_global_p95, 2)


if __name__ == "__main__":
    wrong, right = exact_pooled_p95([[100.0] * 990, [9000.0] * 10])
    print(f"Wrong avg-of-p95: {wrong} ms vs True global p95: {right} ms")
```

## 从告警到根因的标准六步下钻路径

1. **Metrics 告警**：发现 `agent-gateway` 在 `canary_cohort=canary` 上 `gen_ai.client.operation.duration` p95 飙升；
2. **切片核对**：按 `gen_ai.provider.name`、`gen_ai.request.model` 和 `task_type` 分组，确认是否为单一任务或单一供应商异常；
3. **Exemplar / 时间窗下钻**：跳入对应窗口耗时 $> 5\text{s}$ 的慢 Trace 列表；
4. **解剖 Span 树**：逐层对比 `invoke_agent` 下的 `chat`、`execute_tool` 与 MCP 下游 Span，确认慢在首字生成、工具超时还是 4 次重试循环；
5. **关联 Structured Log**：拿 `trace_id` 拉出对应 `execute_tool` 的 `ERROR` 日志，拿到精确错误码 `deadline_exceeded`；
6. **形成可证伪假设**：结合最近一次发布 Diff 验证假设，绝不看一眼 CPU 略高就草率宣布“根因是 CPU 瓶颈”。

## 自测题

1. **为什么说 Metrics 擅长发现全局趋势，却永远无法替代 Traces 来诊断一次多轮 Agent 慢请求？**
   <details>
   <summary>查看参考答案与解析</summary>

   Metrics 在采集或服务端存储时已经丢弃了单次请求的因果结构与时序依赖，只保留按时间桶和低基数维度聚合的数值。面对一个 12 秒的慢 Agent 请求，Metric 只能告诉你“整体慢了”；只有 Trace 的父子 Span 树能还原这 12 秒究竟是耗在 1 次超慢的 `chat` 推理、3 次顺序串联的 MCP `execute_tool` 调用、还是因为工具报错引发了 4 轮无效重试循环。
   </details>

2. **如果工程师为了排查方便，把 `gen_ai.conversation.id`（每次多轮会话唯一）加进了 `gen_ai.client.token.usage` 的 Prometheus Metric Label 里，上线后会发生什么？应该放哪里？**
   <details>
   <summary>查看参考答案与解析</summary>

   上线后会立即触发**高基数爆炸（Cardinality Explosion）**：每一场新用户对话都会在 Prometheus 里开辟一整套全新的活跃时间序列，导致内存暴涨、查询超时、账单失控甚至监控系统 OOM 宕机。`gen_ai.conversation.id`、`trace_id`、`gen_ai.tool.call.id` 这类无界唯一标识必须作为 **Trace Span Attribute** 或 **结构化 Log 字段**存储，通过下钻检索而非 Metric 聚合。
   </details>

3. **在 10% Head Sampling 策略下，你在追踪系统里搜索某位客户投诉的订单号 `A-102` 却查不到任何 Trace。这是否证明该客户根本没有发起过请求？**
   <details>
   <summary>查看参考答案与解析</summary>

   **不能证明**。在 10% 抽样下，有 90% 的正常请求本来就不会生成落盘 Trace——“查不到 Trace”极可能只是未被采样命中，或者采集链路发生了丢包/断链。证明请求是否发生应核对不依赖 Trace 采样的全量边缘访问日志或业务审计记录，并同时监控采样率与传播完整率。
   </details>

## 小结与下一步

理清了三大信号的协作分工与高基数红线后，下一节我们直击 2026 年最核心的工程实战：**OpenTelemetry GenAI 语义约定详解、跨 MCP Client/Server 的 W3C `traceparent` 传播、以及带 PII 脱敏与尾采样的 OTel Collector 生产流水线**。进入 [[运行监控与OTel可观测性/01-可观测性基础/02-仪器化、Collector与关联|仪器化、Collector 与关联]]。

## 参考资料

- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai)（复核于 2026-12-04）
- [OpenTelemetry Logs, Metrics & Traces Concepts](https://opentelemetry.io/docs/concepts/signals/)（复核于 2026-12-04）
- [Prometheus Histograms and Summaries](https://prometheus.io/docs/practices/histograms/)（复核于 2026-12-04）
- [Tom Wilkie: The RED Method](https://grafana.com/blog/2018/08/02/the-red-method-how-to-instrument-your-services/)（复核于 2026-12-04）
- [Brendan Gregg: The USE Method](https://www.brendangregg.com/usemethod.html)（复核于 2026-12-04）
- [W3C Trace Context](https://www.w3.org/TR/trace-context/)（复核于 2026-12-04）
