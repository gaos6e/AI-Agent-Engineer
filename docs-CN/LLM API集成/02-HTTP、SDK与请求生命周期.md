---
title: "HTTP、SDK 与请求生命周期"
tags:
  - llm-api
  - http
  - sdk
  - gateways
aliases:
  - LLM 请求生命周期
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - RFC 9110 HTTP Semantics
  - OpenAI API errors and official openai-python SDK documentation
  - Anthropic API errors and official anthropic-python SDK documentation
  - Google Gen AI SDK Client reference
  - OpenAI-Compatible Gateways (vLLM, Ollama, LiteLLM)
lang: zh-CN
translation_key: LLM API集成/02-HTTP、SDK与请求生命周期.md
translation_route: en/llm-api-integration/02-http-sdks-and-request-lifecycle
translation_default_route: zh-CN/LLM-API集成/02-HTTP、SDK与请求生命周期
---

# HTTP、SDK 与请求生命周期

> [!abstract] 核心心智模型
> - **官方 SDK 只是带类型与连接池的 HTTP 客户端**：它并没有把 LLM 调用变成“本地函数”，序列化、TLS 握手、服务端推理、SSE 分帧与业务校验每一层都有独立的失败模式。
> - **全链路只能有一个重试负责人**：SDK 默认重试、外层封装重试、反向代理与任务队列重试叠加时，最坏请求数是**各层尝试次数的乘积**，而非相加。
> - **服务端 `request_id` 与业务 `operation_id` 必须分家**：前者每次网络尝试都会变化，用于找供应商排障；后者在同一业务意图的全部重试间恒定，用于追踪与防重复副作用。
> - **“OpenAI 兼容网关”只保证最小语法相像，不保证语义等价**：切到 vLLM、Ollama 或多模型代理网关时，必须按 wire / SDK typed / canonical 三层分别做合同验证。

## 问题与直觉：一次“看起来很正常”的 SDK 调用如何把线上打挂

想象一个真实的线上排障现场：你的客服 Agent 服务突然出现大面积 504 网关超时，账单在 10 分钟内暴涨 6 倍，但监控面板只显示“偶发 429”。

翻开调用栈你会发现三个叠加的默认值：
1. 你安装的 `openai-python` 默认开启了 `max_retries=2`（即每次 SDK 调用最多发 **3** 次 HTTP 请求），且默认超时高达 **10 分钟**（超时本身也会触发重试）。
2. 业务层因为担心“网络抖动”，在外面又包了一层 `tenacity` 重试 3 次（最多 **3** 轮）。
3. 异步工单消费者使用 Celery/SQS，任务失败后最多重试 3 次（最多 **4** 轮）。

当上游模型发生 30 秒抖动时，单条用户消息瞬间放大成 `3 × 3 × 4 = 36` 次上游请求；与此同时，流式消费者在网关超时取消后没有显式关闭 `stream` 上下文，后台 socket 仍挂着接收 token 并持续计费。**如果不理解一次请求真正经过的每一层，你调大的任何超时和重试都在给故障火上浇油。**

## 架构与机制：一次 LLM 调用的七个阶段

一次完整的生产级 LLM 调用不是“发过去拿结果”，而是严格经过七个可独立观测的阶段：

1. **输入与预算前置门禁**：业务层校验用户身份、上下文 token 预算与权限范围。
2. **Adapter 映射与能力检查**：将应用无关请求翻译为目标 Provider 的字段；遇到目标不支持的必需能力（例如严格 JSON Schema 或图片输入）立即失败关闭。
3. **SDK 序列化与传输**：编码 JSON、附加认证头/版本头/Prompt Cache 键，通过复用的 TLS 连接池发出 HTTP POST。
4. **服务端鉴权、限流与推理**：Provider 校验凭据与配额，执行前缀缓存查找（KV-Cache Lookup）并启动模型自回归生成。
5. **响应接收与流式分帧**：读取完整 JSON 或逐帧解析 SSE `event:` / `data:` 字节流。
6. **Adapter 规范化与业务校验**：将响应还原为内部统一终态，执行本地 JSON Schema 校验、领域语义核验与工具执行授权。
7. **脱敏观测与资源收尾**：记录 `operation_id`、`request_id`、用量与缓存命中率，并在 `finally` 中确定性关闭流连接。

```mermaid
sequenceDiagram
    participant App as 业务应用层
    participant Adapter as Provider Adapter
    participant SDK as 官方 SDK / HTTP Pool
    participant API as Provider API / 本地网关
    App->>Adapter: 内部请求 (operation_id + required_capabilities)
    Adapter->>SDK: 映射字段 + 显式 max_retries=0 + 分层超时
    SDK->>API: HTTP POST (Bearer / 版本头 / Cache Key)
    API-->>SDK: 响应头 (request-id / ratelimit) + JSON 或 SSE 流
    SDK-->>Adapter: Typed Event / 异常 + request_id
    Adapter->>Adapter: 统一终态 + 脱敏用量/缓存指标
    Adapter-->>App: 受控结果 (completed / refused / truncated / failed)
    App->>App: Schema、业务语义、权限与副作用门禁
```

把错误精准定位到阶段，重试与修复决策就一目了然：
- **阶段 1–2 失败**（本地 JSON 序列化错误、上下文超限、能力不支持）：**永不重试**，直接修复调用方。
- **阶段 3–4 失败**（DNS/TLS 连接中断、429 瞬时限流、502/503/529）：属于**候选暂时故障**，由唯一重试负责人按退避预算处理；而 401/403 认证失败或 400 格式错同样永不重试。
- **阶段 5 失败**（HTTP 200 后流中断、EOF 缺少终止事件）：结果不确定，标记旧 partial 失败，不可直接拼接续写。
- **阶段 6 失败**（模型拒答、JSON 缺业务字段、越权操作）：HTTP 与模型都已返回，重试同一个请求大概率无解，需走业务兜底或人工审批。

### 明确区分三层测试表示

很多团队在写测试时把“mock 了一个 dict”误当成“证明了线上协议”，上线后依然被真实 SSE 字节流打爆。一次流式调用至少包含三层独立表示：

| 测试层次 | 典型样本 | 能证明什么 | 不能证明什么 |
| --- | --- | --- | --- |
| **Wire 字节层** | 原始 HTTP 头 + SSE `event:` / `data:` 字节流 | 分帧、UTF-8 跨包切分、代理缓冲、`ping` 与断连处理 | 业务规则与工具授权 |
| **SDK Typed Object 层** | 锁定版本 SDK 反序列化出的事件对象与异常类 | 固定 SDK 版本的属性名、异常继承树与辅助方法 | 供应商云端明天是否新增字段或更改行为 |
| **Application Canonical 层** | `response.started` / `response.finished` 等内部事件 | 上层状态机、预算、截断与错误分类契约 | 任何特定供应商的真实 wire 协议 |

生产级 Adapter 应该像金字塔一样分层验证：**大量毫秒级离线 canonical/projection 单元测试 + 少量锁定 SDK 版本的录制回放集成测试 + 低成本受控 live smoke test**。

## 具体工程实践：分层超时、唯一重试与流取消清理

### Before vs. After：消除隐式重试与流泄漏

**Before（反例：隐式叠加 SDK 重试，流中途取消未关闭连接）：**

```python
from openai import OpenAI

# 危险：openai-python 默认 max_retries=2、timeout=600s
client = OpenAI()

def stream_answer_naive(prompt: str, max_chunks: int = 5) -> str:
    stream = client.responses.create(model="gpt-5.4-mini", input=prompt, stream=True)
    chunks: list[str] = []
    for event in stream:
        if event.type == "response.output_text.delta":
            chunks.append(event.delta)
            if len(chunks) >= max_chunks:
                # 漏洞：直接 break 退出循环并未关闭底层 HTTP 响应，连接可能持续读流并占用连接池
                break
    return "".join(chunks)
```

**After（生产模式：显式接管重试与四层超时 + 上下文管理器确定性关闭流）：**

```python
from __future__ import annotations

import asyncio
import time
import httpx
from openai import APIConnectionError, APIStatusError, AsyncOpenAI


def build_controlled_client(api_key: str, base_url: str | None = None) -> AsyncOpenAI:
    """关闭 SDK 内置重试，把连接/读取/写入/池等待四层超时显式化。"""
    return AsyncOpenAI(
        api_key=api_key,
        base_url=base_url,
        max_retries=0,  # 禁止 SDK 暗中重试，由外层唯一重试控制器接管
        timeout=httpx.Timeout(
            connect=5.0,   # 建立 TCP/TLS 连接的最长等待
            read=25.0,     # 流式场景下相邻两个 chunk 之间的最大空闲等待
            write=10.0,    # 发送大 Prompt 请求体的最长等待
            pool=5.0,      # 从连接池获取空闲连接的最长等待
        ),
    )


async def stream_with_deadline(
    client: AsyncOpenAI,
    *,
    model: str,
    prompt: str,
    operation_id: str,
    business_deadline_s: float = 30.0,
) -> tuple[str, str | None]:
    """用单调时钟约束整次业务耗时，并在正常、超时或取消时强制关闭底层流。"""
    deadline = time.monotonic() + business_deadline_s
    parts: list[str] = []
    completed = False
    server_request_id: str | None = None

    try:
        remaining = max(0.1, deadline - time.monotonic())
        async with asyncio.timeout(remaining):
            async with client.responses.stream(
                model=model,
                input=prompt,
                extra_headers={"X-Operation-Id": operation_id},
            ) as stream:
                async for event in stream:
                    if event.type == "response.output_text.delta":
                        parts.append(event.delta)
                    elif event.type == "response.completed":
                        completed = True
                        final_resp = await stream.get_final_response()
                        server_request_id = getattr(final_resp, "_request_id", None)
                    elif event.type in {"response.failed", "error"}:
                        raise RuntimeError(f"In-stream error for op={operation_id}: {event.type}")
    except TimeoutError as exc:
        raise TimeoutError(f"Business deadline exceeded for op={operation_id}") from exc
    except APIStatusError as exc:
        # 保留结构化状态码与服务端 request_id，绝不依赖脆弱的错误文本匹配
        raise RuntimeError(
            f"Provider HTTP {exc.status_code} (request_id={exc.request_id}, op={operation_id})"
        ) from exc
    except APIConnectionError as exc:
        raise RuntimeError(f"Transport failure for op={operation_id}") from exc

    if not completed:
        raise RuntimeError(f"Stream ended before terminal completion (op={operation_id})")
    return "".join(parts), server_request_id
```

### 响应元数据与双 ID 原则

无论请求成功还是失败，Adapter 都应该把关键元数据抽成结构化记录：
- **`operation_id`**（应用生成）：代表一次业务意图，在整个重试链中**恒定不变**，用于关联全部 attempts 与本地幂等去重。
- **`request_id`**（供应商返回，例如 `openai-python` 成功响应的 `_request_id`、失败异常的 `APIStatusError.request_id`、Anthropic 的 `request-id` 头）：每次网络尝试都会刷新，用于向供应商提工单排障，**绝不能拿来充当业务幂等键**。
- **结构化状态与原始类型**：记录 HTTP status、结构化 `error.code/type`、finish/stop reason 与 `usage`，不靠正则匹配英文报错文案（文案随时可能改写）。

## 工程权衡与常见陷阱

| 接入形态 | 核心优势 | 主要代价与风险 | 推荐适用场景 |
| --- | --- | --- | --- |
| **官方 Python SDK**（`openai` / `anthropic` / `google-genai`） | 类型完整、原生维护认证/流解析/连接池、跟进新 API 最快 | 需锁定版本并显式接管默认重试与默认长超时 | 绝大多数直连三家云端 API 的生产服务 |
| **直接 HTTP（`httpx`）** | 零 SDK 魔法、对 wire 字节与代理头拥有 100% 控制权 | 需自行维护 SSE 分帧、版本头、错误形状与多版本兼容 | 教学原理、超轻量边缘环境、或调用 SDK 尚未支持的 beta 特性 |
| **OpenAI-Compatible 网关**（vLLM / Ollama / LiteLLM / 内部网关） | 统一路由、集中计费限流、方便切换自托管开源模型 | 很多网关仅兼容传统 Chat Completions，对 Responses API、strict schema、reasoning item 或缓存用量字段支持参差不齐 | 多团队统一治理、本地开发测试、或私有部署推理引擎 |

**常见陷阱**：
- **把“兼容 `/v1/chat/completions`”等同于“兼容 Responses API”**：截至 2026 年底，不少开源网关和本地引擎（如部分 Ollama / vLLM 版本）对 `/v1/responses` 的特性覆盖与 OpenAI 官方仍有差异（例如 `previous_response_id`、托管工具、strict schema 规范化）。接入前务必编写 capability matrix，明确该网关究竟走 Responses 还是 Chat Completions Adapter。
- **把 `read` 超时设成全局总超时**：在流式生成中，`httpx` 的 `read` 超时指的是**单个 chunk 之间的最大间隔**，而不是整段流的总耗时！如果模型每隔 2 秒挤出一个 token，即使 `read=10s` 它也能合法跑上 10 分钟——必须叠加外层的 `asyncio.timeout` 业务总截止时间。
- **依赖解释器退出自动关闭连接**：长驻服务或异常取消的异步协程不会触发解释器退出，不写 `async with` 或 `try/finally: await client.close()` 必然引发连接泄漏警告与资源枯竭。

## 练习与自测

1. **请将以下 6 种故障映射到请求生命周期的对应阶段，并判断哪些允许自动重试：`无 API Key`、`TCP 连接超时`、`HTTP 429 速率超限`、`HTTP 200 但 JSON 缺字段`、`模型返回 refusal`、`工具写数据库越权`。**
   <details><summary>查看参考答案与解析</summary>
   - `无 API Key`：阶段 1/2（启动或 Adapter 前置门禁）→ **不重试**，修复环境配置。
   - `TCP 连接超时`：阶段 3（传输层）→ **候选可重试**（受单次超时、退避与业务 deadline 约束）。
   - `HTTP 429 速率超限`：阶段 4（服务端限流）→ **候选可重试**（前提是结构化错误确认属于速率限流而非额度耗尽，并尊重 `Retry-After`）。
   - `HTTP 200 但 JSON 缺字段`：阶段 6（本地 Schema 校验）→ **不盲目重复相同网络重试**，应检查 Schema 约束支持情况或通过有限次的“带错误反馈修复轮”处理。
   - `模型返回 refusal`：阶段 6（终态分类）→ **不重试**，属于策略拒绝，应走业务降级或人工复核。
   - `工具写数据库越权`：阶段 6（应用授权门禁）→ **不重试**，立即拦截并记录安全审计事件。
   </details>

2. **如果外层应用配置了“最多 3 次尝试（含首次）”，SDK 保留了 `max_retries=2`，上游消息队列失败后又会重投 3 次（含首次共 4 轮），一次持续 503 故障最坏会向上游发出多少次 HTTP 请求？如何根治？**
   <details><summary>查看参考答案与解析</summary>
   最坏请求数是各层最大发送次数的乘积：`4（队列轮次） × 3（应用层尝试） × 3（SDK 首次+2次重试） = 36 次 HTTP 请求`。根治方法是指定**唯一重试负责人**：通常将 SDK 设为 `max_retries=0`、明确区分在线交互请求（仅由应用 Adapter 做有限退避）与后台异步任务（由队列负责跨分钟级重试，单次 worker 执行内部不再层层叠加重试），并同时用单调时钟设定总业务 deadline。
   </details>

3. **为什么 `httpx.Timeout(read=15.0)` 不能防止一次流式 LLM 调用把你的 HTTP 接口拖住 3 分钟？**
   <details><summary>查看参考答案与解析</summary>
   在 HTTP 流式传输中，`read` 超时只监控“等待下一批网络字节到达”的空闲间隔。只要上游每 1 秒发回一个 SSE token 或 `ping` 心跳包，`read` 计时器就会不断重置，请求可以持续数分钟而不触发 `ReadTimeout`。因此除了 socket 级 `connect/read` 超时，还必须在应用层用 `asyncio.timeout()` 施加端到端的 `business_deadline_s`，并在超时触发时主动关闭流上下文。
   </details>

4. **为什么不能把供应商返回的 `request_id` 当作你的业务幂等键？**
   <details><summary>查看参考答案与解析</summary>
   `request_id` 是供应商为**单次 HTTP 网络尝试**分配的追踪编号：如果第一次请求在服务端超时或网络丢包，第二次重试会得到一个全新的 `request_id`。业务层必须自己生成在所有重试间保持恒定的 `operation_id`（以及面向外部写工具的业务幂等键），把多次不同 `request_id` 的尝试归并到同一个操作记录下。
   </details>

## 下一步

进入 [[LLM API集成/03-消息、配置与版本意识|消息、配置与版本意识]]，设计供应商无关的请求合同、掌握有状态与无状态续接的真实边界，并用 Prompt Cache 前缀设计砍掉一半延迟与成本。

## 参考资料

- [RFC 9110：HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110)
- [OpenAI：API errors](https://developers.openai.com/api/docs/guides/error-codes) & [openai-python Retries and timeouts](https://github.com/openai/openai-python)
- [Anthropic：API errors](https://platform.claude.com/docs/en/api/errors) & [Anthropic Python SDK](https://github.com/anthropics/anthropic-sdk-python)
- [Google Gen AI SDK：Client reference](https://googleapis.github.io/python-genai/genai.html)
- [HTTPX：Timeouts](https://www.python-httpx.org/advanced/timeouts/)
