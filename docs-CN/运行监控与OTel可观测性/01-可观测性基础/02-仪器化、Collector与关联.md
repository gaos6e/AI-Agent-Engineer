---
title: "仪器化、Collector 与关联"
tags:
  - observability
  - opentelemetry
  - genai-semconv
  - mcp-tracing
aliases:
  - 遥测仪器化
  - OTel GenAI 语义约定与 Collector
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline: "OpenTelemetry GenAI Semantic Conventions（open-telemetry/semantic-conventions-genai）、OTel Collector、W3C Trace Context 官方规范截至 2026-12-04"
lang: zh-CN
translation_key: 运行监控与OTel可观测性/01-可观测性基础/02-仪器化、Collector与关联.md
translation_route: en/observability-and-monitoring/foundations/02-instrumentation-collector-and-correlation
translation_default_route: zh-CN/运行监控与OTel可观测性/01-可观测性基础/02-仪器化、Collector与关联
---

# 仪器化、Collector 与关联

> [!abstract] 核心心智模型
> - **2026 年的 Agent 仪器化围绕 OpenTelemetry GenAI Semantic Conventions（`open-telemetry/semantic-conventions-genai`）构建**：用标准化的 `gen_ai.operation.name`（`create_agent` / `invoke_agent` / `chat` / `execute_tool`）、`gen_ai.provider.name` 与 `gen_ai.conversation.id` 彻底摆脱单一可观测性厂商绑定。
> - **MCP Client/Server 必须无缝接入同一条 W3C `traceparent` 链路**：当编排器跨 MCP 协议调用隔离微服务工具时，透传上下文才能让 `invoke_agent → execute_tool → mcp_server → DB` 拼成完整一棵树，而不是变成彼此失联的孤儿 Trace。
> - **隐私默认关闭（Opt-in Content Capture）+ Collector 导出前 PII 脱敏**：默认只报结构、Token、延迟与状态，绝不未经同意收集原始 Prompt/Completion；即使在调试域开启内容采集，也必须在 Collector 导出前经过 `redaction` / `transform` 清洗。
> - **永远把“Collector 导出时龄”与“业务事件时龄”分开监控**：Collector 健康地活着，不代表上游 Agent 业务流没有停滞。

## 问题与直觉：为什么“装了自动探针”依然看不清 Agent 和 MCP 内部发生了什么

许多团队在上线前匆忙给 Python 服务挂上一个 HTTP 自动仪器化探针，以为可观测性就大功告成了。结果第一次线上排障就踩了三大坑：

1. **只看到一堆匿名 `POST /v1/messages`**：自动探针不认识你的业务语义——你看不出这 6 次 LLM 调用属于同一个多轮会话（缺少 `gen_ai.conversation.id`），也看不出哪次是主 Agent 规划、哪次是子 Agent 反思，更看不到每次花了多少 `input_tokens` / `output_tokens`。
2. **MCP 工具调用在边界处“断链”**：编排器发起了工具调用，但远端 MCP Server 收到请求后新建了一条毫不相干的根 Trace，排障时根本对不上哪次工具超时拖慢了哪场对话。
3. **裸奔的 Prompt 泄露进第三方 SaaS**：为了方便调试，有人在 SDK 里随手打开了“记录全部输入输出”，结果客户的手机号、令牌和合同全文顺着 OTLP 直接送进了共享可观测性平台，立刻触发严重安全合规事件！

## OTel GenAI + MCP 跨进程追踪与 Collector 治理架构

```mermaid
flowchart LR
    subgraph ORCH["Agent Orchestrator (Python 3.12+)"]
        S1["Span: invoke_agent\ngen_ai.agent.name / gen_ai.conversation.id"]
        S2["Span: chat\ngen_ai.provider.name / gen_ai.usage.*"]
        S3["Span: execute_tool\ngen_ai.tool.name / gen_ai.tool.call.id"]
        S1 --> S2
        S1 --> S3
    end

    subgraph MCP["Isolated MCP Tool Server"]
        M1["Span: mcp.tools/call\n提取 W3C traceparent 延续父 Span"]
        M2["Span: db.query / external.api"]
        M1 --> M2
    end

    S3 -->|"HTTP / Streamable HTTP Header\ntraceparent: 00-<trace_id>-<span_id>-01"| M1

    subgraph COL["OTel Collector Gateway Pipeline"]
        R["OTLP Receiver"] --> ML["memory_limiter\n防 OOM 熔断"]
        ML --> RED["redaction / transform\n导出前强制 PII 脱敏与字段白名单"]
        RED --> TS["tail_sampling\n100% 留错误/慢/安全告警 + 5% 正常"]
        TS --> BAT["batch Processor"]
        BAT --> EXP["OTLP Exporters\nTrace / Metric / Log 后端"]
    end

    ORCH -->|"OTLP gRPC"| R
    MCP -->|"OTLP gRPC"| R
```

## 2026 OpenTelemetry GenAI Semantic Conventions 核心契约

OpenTelemetry 已将生成式 AI 语义约定迁至由 Weaver 工具链治理的独立仓库 `open-telemetry/semantic-conventions-genai`。落地时务必锁定所用仓库修订/Schema URL 并为消费端看板写契约测试（**绝不把核心 SemConv 页面版本号与独立 GenAI 仓库版本号混为一谈**）。

### 1. 四大核心操作 Span（`gen_ai.operation.name`）

| `gen_ai.operation.name` | 语义角色 | 必备核心属性 | 工程使用场景 |
| --- | --- | --- | --- |
| **`create_agent`** | 注册或创建远端托管 Agent 实例 | `gen_ai.provider.name`、`gen_ai.agent.name`、`gen_ai.agent.id` | 追踪 Assistants / Bedrock Agents 等托管实例初始化 |
| **`invoke_agent`** | 一次顶层 Agent 或子 Agent 的完整运行/轮次 | `gen_ai.agent.name`、`gen_ai.agent.id`、`gen_ai.conversation.id` | 作为整个多轮规划循环的父 Span，天然串联所有子推理与工具 |
| **`chat` / `generate_content`** | 单次大模型推理调用 | `gen_ai.provider.name`、`gen_ai.request.model`、`gen_ai.response.model`、`gen_ai.usage.input_tokens`、`gen_ai.usage.output_tokens`、`gen_ai.response.finish_reasons` | 拆解模型延迟、TTFT、Token 成本与截断原因 |
| **`execute_tool`** | 单次本地工具或跨 MCP 工具执行 | `gen_ai.tool.name`、`gen_ai.tool.call.id`、`gen_ai.tool.type`（如 `function` / `extension`） | 精准暴露慢工具、参数错误、权限拒绝与重试风暴 |

### 2. 两个串联全局的判别属性

- **`gen_ai.provider.name`**：标识推理后端家族（如 `openai`、`anthropic`、`aws.bedrock`、`gcp.vertex`、`ollama`），决定下游仪表盘如何解释特定供应商扩展属性与单价表。
- **`gen_ai.conversation.id`**：把横跨多轮 HTTP 请求、多个 `invoke_agent` Trace 的同一场持久会话串成统一时间线——记住它属于 **Span Attribute**，严禁放进 Metric Label。

### 3. MCP Client / Server 端到端追踪

当 Agent 通过 [[MCP/00-目录|MCP 2026]] 调用远端工具服务时，不要另发明一套私有追踪头：
- **Streamable HTTP 传输**：MCP Client 在发起 `tools/call` 时，直接把 W3C `traceparent`（及必要 `tracestate`）注入 HTTP Header；
- **JSON-RPC `_meta` 透传（含 stdio / 异步队列场景）**：当跨越非 HTTP 边界时，利用 MCP JSON-RPC 请求参数中的 `_meta` 字段安全传递 `traceparent`；
- **MCP Server 侧**：提取上游上下文作为父 Context，创建的工具执行 Span 自动挂在编排器的 `execute_tool` Span 之下，并继承 `gen_ai.tool.name` 与 `gen_ai.tool.call.id`。
- **安全铁律**：`traceparent`（例如 `00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`）**纯粹是关联 ID，绝不充当身份认证或授权凭据**！MCP Server 收到任何来自不可信边界的 `traceparent`/`tracestate` 时，依然必须执行独立 OAuth/mTLS 鉴权并限制 `tracestate` 长度防止内存滥用。

## 代码实践 1：Python 3.12+ 符合 OTel GenAI 语义约定的 Agent + MCP 仪器化

下面展示一段贴近生产实战的 Python 代码：展示如何用标准 OTel API 发出嵌套的 `invoke_agent → chat → execute_tool` Span，通过 W3C `TraceContextTextMapPropagator` 向 MCP 注入 `traceparent`，并**默认关闭原文内容采集（Opt-in Content Capture）**：

```python
from __future__ import annotations

import os
from contextlib import contextmanager
from typing import Iterator

from opentelemetry import trace
from opentelemetry.trace import SpanKind, Status, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

tracer = trace.get_tracer("aae.agent.runtime", "3.0.0")
propagator = TraceContextTextMapPropagator()

# 默认严格关闭原始 Prompt/Completion 采集；仅在受控隔离域通过环境变量显式 Opt-in
CAPTURE_CONTENT = os.environ.get("OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT", "false").lower() == "true"


@contextmanager
def trace_invoke_agent(agent_name: str, conversation_id: str, release_id: str) -> Iterator[trace.Span]:
    with tracer.start_as_current_span(
        f"invoke_agent {agent_name}",
        kind=SpanKind.INTERNAL,
        attributes={
            "gen_ai.operation.name": "invoke_agent",
            "gen_ai.agent.name": agent_name,
            "gen_ai.conversation.id": conversation_id,
            "deployment.release_id": release_id,
        },
    ) as span:
        yield span


def record_llm_chat_span(
    provider: str,
    request_model: str,
    response_model: str,
    input_tokens: int,
    output_tokens: int,
    prompt_redacted: str | None = None,
) -> None:
    with tracer.start_as_current_span(
        f"chat {request_model}",
        kind=SpanKind.CLIENT,
        attributes={
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": provider,
            "gen_ai.request.model": request_model,
            "gen_ai.response.model": response_model,
            "gen_ai.usage.input_tokens": input_tokens,
            "gen_ai.usage.output_tokens": output_tokens,
        },
    ) as span:
        # Opt-in 内容采集：仅在显式开启且完成前置脱敏后才附加受控事件
        if CAPTURE_CONTENT and prompt_redacted is not None:
            span.add_event("gen_ai.content.prompt", {"gen_ai.prompt.redacted": prompt_redacted})


def call_mcp_tool_with_trace(tool_name: str, tool_call_id: str, args_keys: list[str]) -> dict[str, str]:
    """发起 execute_tool Span，并生成透传给远端 MCP Server 的 W3C traceparent Header。"""
    headers: dict[str, str] = {}
    with tracer.start_as_current_span(
        f"execute_tool {tool_name}",
        kind=SpanKind.CLIENT,
        attributes={
            "gen_ai.operation.name": "execute_tool",
            "gen_ai.tool.name": tool_name,
            "gen_ai.tool.call.id": tool_call_id,
            "gen_ai.tool.type": "mcp",
            # 只记录参数键名列表，默认不记录可能含 PII 的参数原值
            "aae.tool.arg_keys": ",".join(sorted(args_keys)),
        },
    ) as span:
        try:
            propagator.inject(carrier=headers)
            return headers  # 下游 MCP Server 通过 propagator.extract(headers) 无缝衔接
        except Exception as exc:
            span.set_status(Status(StatusCode.ERROR, str(exc)))
            span.record_exception(exc)
            raise
```

## 代码实践 2：带 PII 脱敏、内存熔断与尾采样的 OTel Collector 流水线配置

**Processor 的排列顺序决定成败**：必须把 `memory_limiter` 放在最前面防止 OOM，把 `redaction`/`attributes` 脱敏放在 `batch` 和 `exporter` 之前确保敏感内容绝不离开信任边界！

```yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: "0.0.0.0:4317"

processors:
  memory_limiter:
    check_interval: 1s
    limit_mib: 1024
    spike_limit_mib: 256

  # 强制安全边界：导出前清洗常见 PII 与凭据，并移除未批准的高风险属性
  redaction:
    allow_all_keys: true
    blocked_values:
      - "(?i)bearer\\s+[a-z0-9._-]+"
      - "\\b\\d{3}-\\d{2}-\\d{4}\\b"           # SSN-like patterns
      - "\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b"
    summary: info

  # 尾采样：100% 留存报错、高延迟（>3s）与安全告警 Trace，常规健康请求按 5% 抽样
  tail_sampling:
    decision_wait: 10s
    policies:
      - name: keep-errors
        type: status_code
        status_code: { status_codes: [ERROR] }
      - name: keep-slow-agents
        type: latency
        latency: { threshold_ms: 3000 }
      - name: keep-security-flags
        type: string_attribute
        string_attribute: { key: "aae.safety.flagged", values: ["true"] }
      - name: sample-healthy-baseline
        type: probabilistic
        probabilistic: { sampling_percentage: 5 }

  batch:
    send_batch_size: 1024
    timeout: 5s

exporters:
  otlp:
    endpoint: "telemetry-backend.internal:4317"
    tls:
      insecure: false

service:
  # 暴露 Collector 自身内部健康指标（监控监控系统本身！）
  telemetry:
    metrics:
      level: detailed
  pipelines:
    traces:
      receivers: [otlp]
      processors: [memory_limiter, redaction, tail_sampling, batch]
      exporters: [otlp]
```

## 采样取舍与 Collector 自监控

| 采样策略 | 决策时机 | 优势 | 核心代价与注意点 |
| --- | --- | --- | --- |
| **Head Sampling（头采样）** | 请求刚进入网关时按比例随机决定 | 无状态、零内存缓冲、成本极低 | 决策时尚不知道后面会不会超时或越权，极易漏掉关键事故 Trace |
| **Tail Sampling（尾采样）** | 在 Collector 网关攒齐整棵 Trace 后再决定去留 | 可 100% 保留错误、慢请求、安全触发与高成本循环 Trace | 需要统一 Trace 路由到同一 Collector 节点（Load-Balancing Exporter）+ 合理规划缓冲内存 |

**绝不能忘的 Collector 自监控**：
- 盯死 `accepted`、`refused`、`sent`、`failed`、导出队列堆积与丢弃数；
- **区分两个时龄**：`collector_export_age_seconds`（Collector 最近一次成功吐数据的时龄）与 `event_data_age_seconds`（最新一条真实业务事件距离当前观察终点的时龄）。如果上游业务入口挂了、不再产生新事件，Collector 依然可以每秒愉快地健康心跳，只有同时盯住业务事件时龄才不会被“假绿面板”蒙蔽。

## 自测题

1. **在多轮 Agent 架构中，为什么即使你给每个 LLM API 调用都打了 `chat` Span，缺少 `invoke_agent` 父 Span 和 `gen_ai.conversation.id` 依然会让线上排障寸步难行？**
   <details>
   <summary>查看参考答案与解析</summary>

   没有 `invoke_agent` 父 Span，一次多轮 Agent 执行产生的 4 次 `chat` 调用和 3 次 `execute_tool` 调用就会变成 7 条平级散落的孤立记录，你根本算不出“一次完整用户任务”的真实端到端耗时、总 Token 成本与工具调用因果链；没有 `gen_ai.conversation.id`，你无法把用户连续 5 轮对话的独立请求串联起来排查上下文污染或记忆丢失问题。
   </details>

2. **为什么在 OTel Collector 配置中，`redaction`（PII 脱敏处理器）必须排在 `batch` 和 `exporter` 之前？同时，仅对原始 Prompt 做不可逆 SHA-256 哈希能当作“符合匿名化要求”吗？**
   <details>
   <summary>查看参考答案与解析</summary>

   ① 只有将 `redaction` 置于 `exporter` 之前，敏感数据才能在离开受信任应用/网关边界前被彻底剥离或掩码，防止 PII 落盘至下游共享存储或第三方 SaaS；② 不可逆哈希**不能**自动冒充匿名化——对低熵字段（如手机号、常见姓名、固定模板邮箱）极易通过彩虹表或暴力枚举反推，合规匿名化仍需结合脱敏删除、加盐受控映射、最小权限 RBAC 与自动过期策略。
   </details>

3. **你在排查一个通过 MCP 调用库存服务的 Agent 时，发现 `invoke_agent` 和 `execute_tool` Span 都正常显示，但库存服务自己的 Span 总是变成了一条全新的独立根 Trace。最可能坏在哪里？**
   <details>
   <summary>查看参考答案与解析</summary>

   最常见根因是**跨进程/异步上下文传播断链**：① MCP Client 发请求时未将当前激活 Span 的 W3C `traceparent` 注入 HTTP Header 或 JSON-RPC `_meta`；② MCP Server 收到请求后未调用 `propagator.extract(...)` 还原父 Context；或 ③ 编排器内部跨线程池/消息队列切换时未显式传递 OTel Context。此外也需排查网关代理是否把 `traceparent` 请求头过滤掉了。
   </details>

## 小结与下一步

现在你已经用 OTel GenAI 语义约定和 Collector 脱敏流水线把 Agent 与 MCP 变成了一座“透明玻璃房”。接下来要回答的问题是：**面对海量遥测数据，究竟哪些用户可感知的指标才配定义成 SLI、SLO 和错误预算？** 进入 [[运行监控与OTel可观测性/01-可观测性基础/03-SLI、SLO与错误预算|SLI、SLO 与错误预算]]。

## 参考资料

- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai)（复核于 2026-12-04）
- [OpenTelemetry Collector Architecture & Internal Telemetry](https://opentelemetry.io/docs/collector/architecture/)（复核于 2026-12-04）
- [OpenTelemetry Sampling](https://opentelemetry.io/docs/concepts/sampling/)（复核于 2026-12-04）
- [OpenTelemetry Handling Sensitive Data](https://opentelemetry.io/docs/security/handling-sensitive-data/)（复核于 2026-12-04）
- [OpenTelemetry Versioning and Stability](https://opentelemetry.io/docs/specs/otel/versioning-and-stability/)（复核于 2026-12-04）
- [W3C Trace Context Recommendation](https://www.w3.org/TR/trace-context/)（复核于 2026-12-04）
