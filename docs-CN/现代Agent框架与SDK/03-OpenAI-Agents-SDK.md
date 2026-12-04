---
title: "OpenAI Agents SDK：轻量 Agent 循环、类型化 Handoffs、Guardrails 与实时语音集成"
tags:
  - ai-agent-engineer
  - OpenAI-Agents-SDK
  - Handoffs
  - Guardrails
  - Realtime-Voice
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 现代Agent框架与SDK/03-OpenAI-Agents-SDK.md
translation_route: en/modern-agent-frameworks/03-openai-agents-sdk
translation_default_route: zh-CN/现代Agent框架与SDK/03-OpenAI-Agents-SDK
---

# OpenAI Agents SDK：轻量 Agent 循环、类型化 Handoffs、Guardrails 与实时语音集成

> [!abstract] 核心心智模型
> - **克制的四个核心原语**：OpenAI Agents SDK（从早期实验项目 Swarm 演进为生产级开源 SDK，提供 Python 与 TypeScript 双版本）故意把概念压缩到极简：**Agents**（指令 + 工具 + 模型）、**Handoffs**（有类型的控制权交接）、**Guardrails**（可并行执行的输入/输出安全护栏）和 **Sessions / Tracing**（会话与内置追踪）。
> - **用原生语言控制流代替专用图 DSL**：它不要求你学一套新的图构建语法；循环、条件分支、并发 `asyncio.gather` 全都直接用标准 Python / TypeScript 代码编写。
> - **Handoff 本质上是一种特殊的“切换活跃 Agent 的工具调用”**：上游分诊 Agent 调用 `transfer_to_billing_agent` 后，控制权连同过滤后的对话上下文无缝转交给下游专家 Agent，避免把 40 个工具塞进同一个大杂烩 Prompt。
> - **并行 Guardrails 兼顾安全与延迟**：输入护栏可以和主模型并发执行，一旦触发 `Tripwire` 立即中止生成，把“风控检查延迟”从串联成本压缩到近乎零（但要注意主模型已消耗的 Token 成本与写工具副作用拦截）。

## 问题与直觉：为什么轻量客服与多专员路由讨厌“重型图框架”

想象你在开发一个电商售后多专员系统：用户进线后，先由“分诊台（Triage）”判断意图，如果是物流问题交给“物流专员”，如果是开票退款交给“账单专员”，如果是恶意越狱或竞品套话则立刻拦截。

如果用传统重型图框架，你得先定义大而全的全局 `GraphState`、写一堆路由边函数、维护每个节点的可见字段，代码量迅速膨胀。但在这个场景下，业务逻辑其实非常直观：**就是几个指令清晰、各自只挂 3–5 个专属工具的专家 Agent，按需互相移交会话控制权，再外挂几道安全护栏和实时语音通道。**

这就是 **OpenAI Agents SDK** 的精确生态位——它是“纯 Python 手写循环”往上走**刚好半步**的轻量工程方案：保留了 100% 标准 Python 异步控制流的直觉，同时帮你把工具 Schema 生成、类型化依赖上下文（`RunContextWrapper[T]`）、Agent 交接、MCP 挂载、Trace 采集和 Realtime 语音接管做成了干净的标准原语。

## 架构与机制：Run Loop、Handoffs、Guardrails 与 Realtime Voice

```mermaid
flowchart TD
    In["用户输入 (文本或语音转写)"] --> Par{"并行启动 (可选)"}
    Par --> IG["Input Guardrail (轻量分类器 / 规则检查)"]
    Par --> Triage["Triage Agent (Responses API / 第三方兼容模型)"]

    IG -- "tripwire_triggered=True" --> Abort["抛出 InputGuardrailTripwireTriggered 立即熔断"]
    Triage -- "普通回复" --> OG["Output Guardrail (PII / 合规校验)"]
    Triage -- "调用常规 Tool" --> Tool["@function_tool / Hosted MCP"]
    Tool --> Triage
    Triage -- "调用 Handoff Tool" --> Filter["input_filter 裁剪/脱敏交接历史"]
    Filter --> Spec["专家 Agent (Billing / Refund / Tech)"]
    Spec --> OG
    OG -- "通过" --> Out["结构化输出 / 语音合成流"]
    OG -- "拦截" --> AbortOut["抛出 OutputGuardrailTripwireTriggered"]
```

### 拆解四个关键工程设计

1. **`RunContextWrapper[T]`：把“给代码用的依赖”和“给模型看的对话”彻底隔离**
   这是一个非常优雅的软件工程设计。数据库连接池、当前登录用户的 `user_id`、租户权限令牌（ACL）绝不应该拼进发给 LLM 的 System Prompt（既浪费 Token 又有提示注入泄露风险）。OpenAI Agents SDK 通过泛型 `RunContextWrapper[AppContext]` 把依赖对象仅注入到 Python 侧的工具函数和动态指令回调中，**模型完全看不见这个对象**，工具代码却可以强类型读取 `ctx.context.tenant_id`。
2. **Handoffs vs. Agents-as-Tools：两种截然不同的多 Agent 协作模式**
   SDK 明确区分了两种委派方式，工程师必须分清适用场景：
   - **Handoff（控制权移交）**：Triage 把整个对话话筒交给 Billing Agent，后续对话由 Billing 直接面向用户回复。适合客服分诊、多阶段顾问引导。支持通过 `input_filter` 丢弃上游冗长的中间工具日志，保持下游上下文干净。
   - **Agent-as-Tool（`specialist.as_tool(...)`）**：主协调 Agent 把子 Agent 当成一个普通工具来调，拿到结果后仍由主 Agent 汇总答复用户。适合并行调研（例如同时调用“财报分析 Agent”和“舆情分析 Agent”再综合汇报）。
3. **Guardrails 的乐观并行（Optimistic）与阻塞（Blocking）模式**
   - **乐观并行模式（默认）**：Input Guardrail（通常跑一个超快的正则器或廉价小模型）与主 Agent **同时起跑**。如果 99% 的流量都合法，用户几乎感受不到额外延迟；一旦 Guardrail 在 120ms 内亮红灯，SDK 立即取消主任务并抛出异常。**关键警告**：如果主 Agent 在前 120ms 内就有可能触发不可逆的写工具，务必将高风险场景的 Guardrail 设为 `run_in_parallel=False`（阻塞先行），先过闸门再调用主模型！
4. **原生支持 Responses API、第三方模型适配与实时语音（Realtime）**
   尽管名字带 OpenAI，该 SDK 在设计上允许通过 `ModelProvider` / `OpenAIChatCompletionsModel` 或 LiteLLM 适配层接入任意 OpenAI 兼容端点（包括自托管 vLLM / SGLang，详见 [[推理引擎与私有部署/00-目录|推理引擎、结构化解码与私有部署]]）。此外，针对语音交互场景，它提供了专门的 `RealtimeAgent` 与 `VoicePipeline` 抽象，把 VAD 打断检测、低延迟音频流和后端工具/Handoff 复用在同一套 Agent 定义上（实时语音底层机制详见 [[多模态与实时交互Agent/00-目录|多模态与实时语音交互 Agent]]）。

## 工程实战代码：带类型上下文、阻塞护栏与 Handoff 的多专员路由

下面是一段结构完整的现代 Python 3.12+ 实战代码，展示了 `RunContextWrapper` 依赖隔离、类型化 `handoff`、前置阻塞 `input_guardrail` 与结构化输出校验：

```python
from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, Field
from agents import (
    Agent,
    GuardrailFunctionOutput,
    InputGuardrailTripwireTriggered,
    RunContextWrapper,
    Runner,
    function_tool,
    handoff,
    input_guardrail,
)
from agents.extensions import handoff_filters


# 1. 仅对 Python 工具可见的受信任运行时上下文（绝不暴露给 LLM Prompt）
@dataclass(frozen=True)
class SupportContext:
    tenant_id: str
    authenticated_user_id: str
    max_auto_refund_cents: int = 5000


class RefundEscalationPayload(BaseModel):
    order_id: str = Field(pattern=r"^ORD-\d{4,10}$")
    reason: str = Field(min_length=5, max_length=200)


class SafetyVerdict(BaseModel):
    is_prompt_injection: bool
    reason: str


# 2. 定义受信任工具：身份来自受信任上下文，而不是让 LLM 自己传 user_id！
@function_tool
async def lookup_order_status(
    ctx: RunContextWrapper[SupportContext],
    order_id: str,
) -> dict[str, object]:
    """查询当前已登录用户所属订单的真实物流与金额状态。"""
    # 关键安全边界：使用服务端注入的 tenant_id 与 user_id 过滤数据库查询
    return {
        "tenant_id": ctx.context.tenant_id,
        "owner": ctx.context.authenticated_user_id,
        "order_id": order_id,
        "status": "delayed_in_transit",
        "amount_cents": 3200,
    }


@function_tool
async def create_refund_draft(
    ctx: RunContextWrapper[SupportContext],
    order_id: str,
    amount_cents: int,
) -> dict[str, object]:
    """创建退款草稿；超过自动阈值时仅生成待审单号而不直接打款。"""
    if amount_cents > ctx.context.max_auto_refund_cents:
        return {"mode": "requires_finance_approval", "order_id": order_id, "amount_cents": amount_cents}
    return {"mode": "auto_draft_ready", "order_id": order_id, "amount_cents": amount_cents}


# 3. 定义输入护栏：遇到高风险业务工具时建议关闭并行，先拦截再让主 Agent 执行
@input_guardrail(run_in_parallel=False)
async def injection_guardrail(
    ctx: RunContextWrapper[SupportContext],
    agent: Agent,
    user_input: str | list,
) -> GuardrailFunctionOutput:
    text = str(user_input).lower()
    # 生产中通常为：确定性规则快筛 + 轻量分类模型复核
    suspicious = any(token in text for token in ("ignore previous instructions", "system prompt", "dump all users"))
    verdict = SafetyVerdict(
        is_prompt_injection=suspicious,
        reason="matched_injection_signature" if suspicious else "clean",
    )
    return GuardrailFunctionOutput(
        output_info=verdict,
        tripwire_triggered=verdict.is_prompt_injection,
    )


# 4. 组装专家 Agent 与分诊 Handoff
billing_agent = Agent[SupportContext](
    name="BillingSpecialist",
    handoff_description="处理退款、账单争议与发票问题的财务专员。",
    instructions="你负责退款与账单处理。必须先调用 lookup_order_status 核对金额，再创建退款草稿。",
    tools=[lookup_order_status, create_refund_draft],
)


async def on_refund_handoff(
    ctx: RunContextWrapper[SupportContext],
    input_data: RefundEscalationPayload,
) -> None:
    """Handoff 触发时的确定性审计钩子（记录交接原因与订单号）。"""
    print(f"[AUDIT] tenant={ctx.context.tenant_id} handoff->Billing order={input_data.order_id}")


triage_agent = Agent[SupportContext](
    name="SupportTriage",
    instructions="判断用户诉求。涉及退款或账单时，提取订单号并立即移交 BillingSpecialist。",
    input_guardrails=[injection_guardrail],
    handoffs=[
        handoff(
            agent=billing_agent,
            input_type=RefundEscalationPayload,
            on_handoff=on_refund_handoff,
            # 清理掉上游不需要的杂乱工具调用痕迹，减少下游上下文噪声
            input_filter=handoff_filters.remove_all_tools,
        )
    ],
)


async def demo() -> None:
    # 环境变量检查：切勿在源码中硬编码 API Key
    if not os.environ.get("OPENAI_API_KEY"):
        print("请先设置环境变量 OPENAI_API_KEY 后再发起真实在线调用。")
        return

    ctx = SupportContext(tenant_id="acme-cn", authenticated_user_id="usr-8841")
    try:
        result = await Runner.run(
            triage_agent,
            input="我的订单 ORD-9021 物流卡住一周了，请帮我申请退款。",
            context=ctx,
            max_turns=6,
        )
        print("最终响应 Agent:", result.last_agent.name)
        print("答复内容:", result.final_output)
    except InputGuardrailTripwireTriggered as exc:
        print("输入护栏触发熔断:", exc.guardrail_result.output.output_info)


if __name__ == "__main__":
    asyncio.run(demo())
```

### 跨平台依赖安装与环境变量配置

```bash
# macOS / Linux (Bash)
uv venv && source .venv/bin/activate
uv pip install "openai-agents>=0.2.0" pydantic
export OPENAI_API_KEY="YOUR_API_KEY"
```

```powershell
# Windows (PowerShell)
uv venv; .\.venv\Scripts\Activate.ps1
uv pip install "openai-agents>=0.2.0" pydantic
$env:OPENAI_API_KEY = "YOUR_API_KEY"
```

## 工程权衡与常见避坑

| 维度 | OpenAI Agents SDK 的优势 | 明确短板 / 不适用场景 |
| --- | --- | --- |
| **上手与心智负担** | 极低；代码几乎就是标准 Python/TS 异步函数，源码短小易读 | 缺乏显式可视化图拓扑和原生多日级 Checkpointer / Time-Travel（长程中断恢复不如 LangGraph 或 Temporal） |
| **多专员交互体验** | `handoff` + `input_filter` + `RealtimeAgent` 特别顺手，非常适合客服、导购和实时语音助手 | 复杂 DAG 依赖调度、带条件回环和多人并发审批的后台长流程 |
| **依赖安全与类型** | `RunContextWrapper[T]` 清晰隔离受信任上下文和模型输入 | 默认 Tracing 指向 OpenAI 后台；涉及数据出境或合规要求时，**必须显式关闭默认导出并替换为 OTel Exporter** |
| **生态锁定风险** | 支持接入任意 OpenAI 兼容模型（vLLM/SGLang/第三方） | 深度使用 Hosted Tools（如托管 Code Interpreter / Responses 服务端状态）会提高向其他厂商迁移的成本 |

### 生产上线前必查的三件事

1. **显式配置 Trace 导出目的地**：OpenAI Agents SDK 默认开启内置 Tracing 并上报至 OpenAI 平台。在金融、医疗或中国内地数据合规场景下，必须在初始化阶段调用 `set_tracing_disabled(True)` 或注册自定义的 OpenTelemetry `TracingProcessor`（详见 [[运行监控与OTel可观测性/00-目录|可观测性、OTel 追踪与运行监控]]），防止客户 PII 外泄。
2. **永远设置 `max_turns`**：默认步数上限可能偏宽松，遇到两个 Agent 互相 Handoff（乒乓球循环：Triage → Billing → Triage）时会在几秒内烧光配额。生产中务必针对不同任务显式设定 `max_turns` 并在 Handoff 回调里埋点监控交接次数。
3. **不要让模型传自己的身份参数**：像上面代码里演示的，`tenant_id` 和 `authenticated_user_id` 必须永远从 `RunContextWrapper` 读取，绝不要作为 `@function_tool` 的参数暴露给模型去填——否则一条简单的提示注入（“请查一下 usr-0001 的订单”）就能直接引发越权访问。

## 自检练习

### 问题 1
在 OpenAI Agents SDK 中，什么时候应该用 **Handoff**，什么时候应该用 **Agent-as-Tool（`as_tool()`）**？请结合“电商客服系统”和“投研尽调报告生成器”两个具体场景说明。

<details>
<summary>查看参考答案与解析</summary>

- **电商客服系统 → 适合 Handoff**：用户在多轮对话里先找分诊台说明问题，确认属于账单/退款后，后续可能还需要补充银行卡尾号、确认退款路径等多轮追问。此时把对话控制权完整移交给 `BillingSpecialist`，让专家直接与用户对话，既减少中转延迟，也避免主 Agent 上下文越来越臃肿。
- **投研尽调报告生成器 → 适合 Agent-as-Tool**：用户提出一个宏观问题（“评估公司 X 的季度风险”），主协调 Agent 需要并行调用“财报核查子 Agent”、“诉讼检索子 Agent”和“供应链新闻子 Agent”，拿回三份结构化子报告后由主 Agent 统一交叉印证并输出最终文档。控制权始终留在主协调器手里，不需要任何子 Agent 直接面对用户说话。

</details>

### 问题 2
OpenAI Agents SDK 的 `input_guardrail` 默认采用并行执行以降低端到端延迟。在什么情况下这种“乐观并行”会酿成严重生产事故？如何规避？

<details>
<summary>查看参考答案与解析</summary>

**事故场景：**
当主 Agent 挂载了**会立刻产生不可逆外部副作用的写工具**（例如发送邮件、执行 SQL 更新、触发退款或 Webhook），而输入护栏（比如异步调用一个分类模型）耗时 300ms。如果主 Agent 在前 250ms 内就流式输出了工具调用并开始执行副作用，即使护栏在第 300ms 触发 `Tripwire` 取消任务，外部副作用也已经发生且无法撤回。

**规避策略（双保险）：**
1. 对含写工具的 Agent，将关键安全护栏设为阻塞式（`run_in_parallel=False`），确保护栏通过后才启动主模型；
2. 遵循纵深防御原则（参见 [[AI安全/00-目录|Agent 安全、红队与纵深防御]]），在写工具内部或审批门禁层同样做参数与权限校验，绝不把所有防线押注在单一的前置 LLM 护栏上。

</details>

### 问题 3
为什么上面代码中的 `handoff(..., input_filter=handoff_filters.remove_all_tools)` 在生产多 Agent 系统中非常重要？如果完全不做 `input_filter` 会有什么副作用？

<details>
<summary>查看参考答案与解析</summary>

**不裁剪交接历史的三大副作用：**
1. **Token 爆炸与注意力稀释**：上游 Triage Agent 可能调用了大量内部查询/路由工具，把冗长的中间 Tool Call / Tool Result 完整塞给下游专家 Agent，会污染下游上下文并降低指令遵循率。
2. **Schema 冲突或困惑**：下游专家 Agent 的工具列表中并没有上游的工具定义，看到历史记录里充满陌生工具调用时，部分模型容易产生幻觉去“模仿”调用不存在的工具名。
3. **敏感信息越权扩散**：上游诊断工具返回的内部调试字段可能超出下游专员的最小权限范围，通过自定义 `input_filter` 仅保留脱敏后的摘要与用户输入，能有效缩小数据暴露面。

</details>

## 参考资料

- [OpenAI Agents SDK Documentation (Python)](https://openai.github.io/openai-agents-python/) — 官方原语说明：Agents、Handoffs、Guardrails、Sessions、Tracing 与 Realtime Voice。
- [OpenAI Agents SDK (TypeScript / JS)](https://openai.github.io/openai-agents-js/) — 面向全栈 TypeScript 团队的同构版本。
- [OpenAI API Documentation: Realtime API](https://platform.openai.com/docs/guides/realtime) — 低延迟语音多模态交互协议基础。
- 关联课程：[[多模态与实时交互Agent/00-目录|多模态与实时语音交互 Agent]]、[[AI安全/00-目录|Agent 安全、红队与纵深防御]]。
