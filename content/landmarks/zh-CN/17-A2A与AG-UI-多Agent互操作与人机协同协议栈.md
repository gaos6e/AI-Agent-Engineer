---
title: "A2A 与 AG-UI：补齐开放 Agent 互操作与人机协同协议栈"
aliases:
  - A2A 与 AG-UI 规范导读
  - Agent 开放协议三件套导读
tags:
  - ai-agent
  - landmark-readings
  - a2a
  - ag-ui
  - multi-agent
  - protocols
content_origin: original
content_status: validated
source_type: official-specification
source_title: "Agent2Agent (A2A) Protocol Specification v1.0 & AG-UI Protocol Specification"
source_url: https://a2a-protocol.org/
source_version: A2A v1.0 (2026-03-12) & AG-UI Spec
source_date: 2026-03-12
source_checked: 2026-12-04
lang: zh-CN
translation_key: landmarks/17-A2A与AG-UI-多Agent互操作与人机协同协议栈.md
translation_route: en/landmarks/17-a2a-and-ag-ui-interoperability-and-human-agent-protocol-stack
translation_default_route: zh-CN/landmarks/17-A2A与AG-UI-多Agent互操作与人机协同协议栈
---

# A2A 与 AG-UI：补齐开放 Agent 互操作与人机协同协议栈

> [!info] 原始来源
> 1. Linux Foundation / Agentic AI Foundation（AAIF），2026-03-12 发布 v1.0：[Agent2Agent (A2A) Protocol Specification](https://a2a-protocol.org/)（前身为 Google 发起并捐赠给 Linux 基金会、后纳入 AAIF 治理的开放协议）。
> 2. CopilotKit 与开源社区维护：[AG-UI (Agent-User Interaction) Protocol Specification](https://docs.ag-ui.com/)（规范与 SDK 仓库：[ag-ui-protocol/ag-ui](https://github.com/ag-ui-protocol/ag-ui)）。
>
> 本页是原创学习导读，不含规范原文复刻；协议版本演进与权威字段定义以官方站点为准。

> [!abstract] 核心心智模型
> - **一个完整的生产 Agent 需要三条彼此正交的开放协议边界**：**MCP** 负责南北向底层连接（Agent ↔ 外部工具与上下文数据源）；**A2A v1.0** 负责东西向跨组织/跨框架协作（Agent ↔ 远端不透明 Agent）；**AG-UI** 负责面向前端的实时人机协同（Agent ↔ 用户界面）。三者分工互补，互不替代。
> - **A2A v1.0 用“签名名片 + 九态任务状态机”解耦异构 Agent**：远端 Agent 只需发布 `/.well-known/agent-card.json`（支持 JWS 签名验真），调用方无需窥探其内部 Prompt、模型或记忆，就能以同步、SSE 流式或 Webhook 异步方式委派长程任务，并优雅处理 `INPUT_REQUIRED` 与 `AUTH_REQUIRED` 暂停恢复。
> - **AG-UI 把“流式聊天框”升级为双向状态同步的生成式界面（Generative UI）**：通过统一的强类型事件流（运行生命周期、流式文本、前后端工具调用、`STATE_SNAPSHOT` 与基于 RFC 6902 JSON Patch 的 `STATE_DELTA`），任何后端框架都能驱动可审批、可中断、状态实时共享的现代前端应用。

## 学完后你应该能做到什么

读完本篇，你应该能够：

1. 准确画出 **MCP + A2A v1.0 + AG-UI** 开放 Agent 协议三件套的边界图，立刻识别团队把哪两层协议用混了。
2. 说明 A2A v1.0 的核心数据契约：规范化 Protobuf 模型（`a2a.proto`）及其多传输绑定、签名 **Agent Card**，以及完整的 **9 个 `TaskState` 生命周期状态**。
3. 解释为什么跨团队、跨供应商协作需要 A2A 的“不透明协作（Opaque Execution）”原则，而进程内子 Agent 却往往**不应该**滥用 A2A。
4. 掌握 AG-UI 的核心事件族、基于 **RFC 6902 JSON Patch** 的 `STATE_DELTA` 双向状态同步机制，以及三种生成式 UI（Controlled / Declarative / Open & MCP Apps）模式的取舍。
5. 完整走通一次“前端用户发起请求（AG-UI）→ 编排 Agent 查公司制度（MCP）→ 委派外部航司 Agent 改签（A2A v1.0 暂停审批再恢复）→ 渲染交互式确认卡片”的跨协议链路。
6. 用现代 Python 3.12+ 实现一套最小可用的 A2A 任务状态机校验器与 AG-UI SSE 事件流发射器。

## 先把问题说清楚：为什么只有 MCP 还拼不出生产级多 Agent 应用

2024 年底 [[07-MCP-连接模型与外部系统的开放协议|MCP]] 发布后，社区很快统一了“Agent 如何接工具和数据”的难题。但工程团队一旦把 Agent 往真实企业里推，立刻冒出两个 MCP 根本不打算解决的新痛点：

1. **痛点一：跨团队、跨公司 Agent 之间怎么安全协作？**
   假设你的企业内部研发了一个差旅审批 Agent（用 LangGraph 写），需要调用合作票务供应商的机票改签 Agent（对方用自研框架和私有模型写）。供应商绝不可能把自己的内部数据库、Prompt 和记忆暴露成 MCP Tools 让你直接操作；而且改签可能耗时 5 分钟、中途还要向旅客索取二次确认或航司 OAuth 授权——这种**有状态、可暂停、跨信任域的自治任务委派**超出了无状态函数调用的语义。
2. **痛点二：后端 Agent 框架和前端 UI 之间永远在写一次性胶水代码！**
   几乎每个团队都写过丑陋的自研 SSE 协议：后端换个框架，前端解析流式文本、展示工具进度条、弹窗让用户点“批准/拒绝”、同步右侧协作画板状态的代码就得重写一遍。纯文本聊天气泡根本承载不了复杂表单、实时进度追踪和人在回路（HITL）审批交互。

**A2A v1.0** 与 **AG-UI** 正是补齐这两块拼图的开放协议，与 **MCP** 共同构成了 2026 年的开放 Agent 协议三件套。

## 一句话抓住它

**MCP 管“手脚”（Agent ↔ 工具/数据），A2A v1.0 管“同事”（Agent ↔ 独立远端 Agent 的能力发现与九态任务委派），AG-UI 管“窗口”（Agent ↔ 前端 UI 的强类型事件流、JSON Patch 状态同步与生成式界面）。**

```mermaid
flowchart TB
    USER["用户浏览器 / 桌面 / 移动端前端（React / Vue / Native）"]
    ORCH["宿主编排 Agent（企业内部，如 LangGraph / 自研 Harness）"]
    REMOTE["远端合作 Agent（独立框架 / 外部组织，黑盒运行）"]
    MCP_INT["内部 MCP Servers（差旅政策库、财务 ERP、日历）"]
    MCP_EXT["外部伙伴 MCP Servers（航司库存 API、GDS 订票系统）"]

    USER <-->|"AG-UI 协议：SSE 事件流 + STATE_DELTA (RFC 6902) + 前端审批工具"| ORCH
    ORCH <-->|"A2A v1.0 协议：Agent Card + Task (9 状态) + Artifacts (JSON-RPC/gRPC/HTTP)"| REMOTE
    ORCH <-->|"MCP 协议：Tools / Resources / Prompts"| MCP_INT
    REMOTE <-->|"MCP 协议：伙伴私有工具与数据源"| MCP_EXT
```

## 深入机制一：A2A v1.0 协议——跨边界不透明 Agent 互操作

A2A 最初由 Google 于 2025 年发起，随后捐赠给 Linux 基金会并于 2026 年 3 月 12 日正式发布生产就绪的 **v1.0 规范**（并于 2026 年 8 月与 MCP 等姐妹项目共同纳入 **Agentic AI Foundation, AAIF** 托管治理）。它的核心设计哲学是**“不透明协作（Opaque Execution）”**：远端 Agent 像一位独立合作专家，只对外暴露能力清单、输入输出模态和任务状态，绝不泄露内部提示词、推理链、私有工具或底层记忆。

### 1. 规范化数据模型与多协议绑定

A2A v1.0 以 **Protocol Buffers（`a2a.proto`）** 作为唯一权威的数据模型定义，并向上映射到三种对等的标准网络传输绑定：
- **JSON-RPC 2.0 over HTTP(S)**（配合 SSE 流式推送）；
- **gRPC**（适合企业内部高吞吐、低延迟微服务互联）；
- **HTTP+JSON REST 风格绑定**（便于常规 API 网关、WAF 与云原生代理治理）。

### 2. Agent Card：可验真的机器可读能力名片

远端 Agent 在标准发现路径 `/.well-known/agent-card.json`（或通过注册中心）发布一份 **Agent Card**，声明：
- **身份与端点**：Agent 名称、描述、版本、支持的协议绑定与服务端点 URL；
- **能力开关（Capabilities）**：是否支持流式输出（`streaming`）、异步 Webhook 推送通知（`pushNotifications`）、扩展能力；
- **技能清单（Skills）**：每项技能的 ID、说明、示例提示、支持的输入输出 MIME 模态（纯文本、结构化 JSON、PDF、图片等）；
- **安全方案（Security Schemes）**：OAuth 2.0、OIDC、mTLS 或 API Key 鉴权要求；
- **v1.0 卡片签名（Signed Agent Card）**：支持附带 **JWS（JSON Web Signature）** 签名，让调用方在发任务前先做密码学验真，防止名片被中间人篡改或钓鱼伪造。

### 3. 九态 `TaskState` 状态机：把异步长程协作和人工介入写进协议

A2A v1.0 将早期草案中的小写字符串统一规范为与 `proto3` 对齐的 9 个 `SCREAMING_SNAKE_CASE` 任务状态，清晰划分了**初始/活跃态、可恢复暂停态、以及终结态**：

```mermaid
stateDiagram-v2
    [*] --> TASK_STATE_SUBMITTED: SendMessage / 创建任务
    TASK_STATE_SUBMITTED --> TASK_STATE_WORKING: 开始执行
    TASK_STATE_SUBMITTED --> TASK_STATE_REJECTED: 策略或权限拒收

    TASK_STATE_WORKING --> TASK_STATE_INPUT_REQUIRED: 需调用方补充信息或确认
    TASK_STATE_WORKING --> TASK_STATE_AUTH_REQUIRED: 需调用方提供二次鉴权凭证
    TASK_STATE_INPUT_REQUIRED --> TASK_STATE_WORKING: 携带同 taskId/contextId 续传消息
    TASK_STATE_AUTH_REQUIRED --> TASK_STATE_WORKING: 提交授权令牌恢复执行

    TASK_STATE_WORKING --> TASK_STATE_COMPLETED: 成功产出 Artifacts
    TASK_STATE_WORKING --> TASK_STATE_FAILED: 不可恢复执行失败
    TASK_STATE_WORKING --> TASK_STATE_CANCELED: 调用方主动取消
    TASK_STATE_INPUT_REQUIRED --> TASK_STATE_CANCELED: 超时或调用方取消
    TASK_STATE_AUTH_REQUIRED --> TASK_STATE_CANCELED: 拒绝授权并取消

    TASK_STATE_COMPLETED --> [*]
    TASK_STATE_FAILED --> [*]
    TASK_STATE_CANCELED --> [*]
    TASK_STATE_REJECTED --> [*]
```

（注：枚举第 9 项为 `TASK_STATE_UNSPECIFIED`，作为 `proto3` 零值占位符，规范中不应作为合法运行状态流转。）

这个状态机有两个极其关键的工程设计：
1. **`contextId` 与 `taskId` 分离**：多轮相关子任务可共享同一个 `contextId` 维持会话脉络，而每次具体委派拥有独立 `taskId`，方便重试、审计和分布式追踪。
2. **一等公民的暂停态（`INPUT_REQUIRED` / `AUTH_REQUIRED`）**：现实中的跨组织协作经常卡在“需要客户确认差价”或“需要用户完成第三方 OAuth 登录”。A2A 不强迫连接一直干等超时，而是让任务显式切入可恢复暂停态，等调用方收集完信息或授权后，再携带同一 `taskId` 发消息恢复执行，最终将结构化成果封装为不可变的 **`Artifacts`** 返回。

## 深入机制二：AG-UI 协议——把 Agent 运行时映射到现代交互界面

如果说 A2A 解决了后端 Agent 之间的“语言互通”，**AG-UI（Agent-User Interaction Protocol）** 则彻底终结了“每个 Agent 框架各自发明一套前端流式格式”的混乱局面。

### 1. 强类型双向事件流（Typed Event Stream）

AG-UI 协议轻量且与框架无关（兼容 LangGraph、CrewAI、Google ADK、Microsoft Agent Framework、自研 Python/TS Agent），通过标准 HTTP + SSE（或可选二进制通道）按严格**打开—流式增量—关闭**契约发送事件：

| 事件分类 | 代表事件类型 | 核心作用 |
| --- | --- | --- |
| **运行生命周期** | `RUN_STARTED`, `RUN_FINISHED`, `RUN_ERROR` | 标定一次完整 Agent 回合的起止与顶层错误边界 |
| **推理步骤粒度** | `STEP_STARTED`, `STEP_FINISHED` | 把多步规划或工作流节点透明暴露给前端进度指示器 |
| **流式文本消息** | `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`, `TEXT_MESSAGE_END` | 按 `messageId` 逐增量推送流式回复 |
| **工具调用与前端 HITL** | `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`, `TOOL_CALL_RESULT` | 既可实时展示后端工具执行卡片，也可**把工具执行权交给前端**（例如弹出审批按钮，待用户点击后再回传结果！） |
| **共享状态同步** | `STATE_SNAPSHOT`, `STATE_DELTA` | 前端与 Agent 共享一份结构化应用状态（如行程单、草稿表单、任务清单）；先发全量快照，后续仅推送增量补丁 |
| **扩展与推理展示** | `RAW`, `CUSTOM` 及推理/子任务事件 | 透传模型思考摘要、多模态载荷或业务自定义 UI 信号 |

### 2. 基于 RFC 6902 JSON Patch 的低带宽双向状态同步

在协作型应用（例如 Agent 和用户共同编辑一份差旅行程表或 SQL 分析看板）中，如果每改一个字段都重传 50 KB 的整份 JSON，既费流量又容易引发前端渲染抖动和并发覆盖。

AG-UI 采用经典的 **Snapshot + RFC 6902 JSON Patch Delta** 模式：
- 初始化或重连时发送一次 `STATE_SNAPSHOT` 锚定完整基准状态；
- 运行中每当 Agent 更新某个字段，仅发出极小体积的 `STATE_DELTA` 事件，携带标准 RFC 6902 操作数组（`add`、`replace`、`remove`、`move`、`copy`、`test`），前端直接用标准 Patch 引擎原位更新状态树；
- 用户在 UI 里手动改了某个选项后，也会在下一次请求中把最新前端状态同步回 Agent，实现真正**以应用状态为中心、而非仅靠聊天文字猜状态**的人机协同。

### 3. 三种生成式 UI（Generative UI）架构谱系

围绕 AG-UI 生态，业界形成了三种风险与灵活度逐级递进的生成式界面模式：

| 模式 | 谁控制组件代码 | 工作机制 | 安全性与工程适用场景 |
| --- | --- | --- | --- |
| **Controlled Generative UI（受控组件）** | 前端工程师编写全部 React/Vue 组件 | Agent 通过 `TOOL_CALL_*` 或 `STATE_DELTA` 决定**渲染哪个预注册组件**以及喂入什么强类型 Props | **确定性最高、最安全**：金融审批卡、机票改签确认单、企业仪表盘首选 |
| **Declarative Generative UI（声明式组合，如 A2UI）** | 前端维护经审计的原子组件目录 | Agent 输出结构化声明式布局 Schema，前端引擎将其动态拼装成交互界面 | **灵活性与安全性平衡**：动态表单、自适应数据报告、多步骤排障向导 |
| **Open / Sandboxed UI（如 MCP Apps）** | 外部 Agent 或 MCP Server 提供交互片段 | 在严格隔离的沙箱（如独立域 `iframe` + CSP 策略）中渲染第三方自带交互组件 | **生态扩展最强、安全隔离要求最高**：第三方插件、跨组织外部服务内嵌视图 |

## 走完一次：跨 MCP + A2A v1.0 + AG-UI 的企业差旅改签全链路

追踪一条真实生产请求如何丝滑穿越三条开放协议：

1. **前端发起（AG-UI）**：员工在 Web 端点击“把明天飞上海的 CA1831 改签到下午”。浏览器向内部编排 Agent 发送 HTTP 请求（携带当前行程状态），后端立即打开 SSE 流发出 `RUN_STARTED` 和 `STEP_STARTED("check_policy")`。
2. **内部工具查询（MCP）**：编排 Agent 通过内部 **MCP Server** 调用 `expense_policy.get_rebooking_cap(employee_id)`，得知该员工自动免批改签差价上限为 `USD 150`。同时发出 AG-UI `STATE_DELTA`，把右侧行程栏状态更新为 `"checking_airline"`。
3. **跨组织发现与委派（A2A v1.0）**：编排 Agent 拉取外部票务伙伴的 `/.well-known/agent-card.json`，验证其 JWS 签名和 `flight_rebooking` 技能，调用 A2A `SendMessage` 发起改签任务，拿到 `taskId="task_8921"`，状态从 `TASK_STATE_SUBMITTED` 进入 `TASK_STATE_WORKING`。
4. **A2A 暂停态桥接 AG-UI 前端审批（关键一跳！）**：外部伙伴 Agent 查完票价后发现差价为 `USD 210`（超过 `USD 150` 自动上限），将任务切入 **`TASK_STATE_INPUT_REQUIRED`** 并返回结构化报价明细。编排 Agent 捕捉到这个暂停态，立刻向前端发送：
   - AG-UI `STATE_DELTA`：将行程报价与超额提示写入共享状态；
   - AG-UI `TOOL_CALL_START("approve_fare_delta")` + `TOOL_CALL_ARGS`（前端受控组件工具！）：React 前端渲染出一张带费用对比与“批准并走主管报备 / 取消”按钮的受控审批卡片。
5. **用户点击批准 → 恢复 A2A 任务 → 终局落盘**：员工点击“批准”，前端把 `TOOL_CALL_RESULT(approved=true)` 发回编排 Agent；编排 Agent 带着**同一个 `taskId="task_8921"` 与 `contextId`** 向外部伙伴发送续传消息，伙伴 Agent 从 `TASK_STATE_INPUT_REQUIRED` 恢复至 `TASK_STATE_WORKING`、完成出票并转入 **`TASK_STATE_COMPLETED`**，附带电子客票 `Artifact`。编排 Agent 将新航班号通过 `STATE_DELTA` 刷新到前端，最后发送 `TEXT_MESSAGE_*` 总结与 `RUN_FINISHED`。

整条链路里，没有一行脆弱的“从大模型聊天文本里用正则抠价格和按钮”的脏代码，也没有把任何一家公司的内部系统直接裸露给另一家公司！

## 最小工程实现：A2A 任务状态机守卫与 AG-UI 状态增量流

下面用现代 Python 3.12+ 给出两个可直接嵌入服务的协议核心组件：**A2A v1.0 九态迁移校验器**与 **AG-UI SSE 事件/RFC 6902 `STATE_DELTA` 发射器**。

```python
from __future__ import annotations

import json
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class A2ATaskState(StrEnum):
    UNSPECIFIED = "TASK_STATE_UNSPECIFIED"
    SUBMITTED = "TASK_STATE_SUBMITTED"
    WORKING = "TASK_STATE_WORKING"
    INPUT_REQUIRED = "TASK_STATE_INPUT_REQUIRED"
    AUTH_REQUIRED = "TASK_STATE_AUTH_REQUIRED"
    COMPLETED = "TASK_STATE_COMPLETED"
    FAILED = "TASK_STATE_FAILED"
    CANCELED = "TASK_STATE_CANCELED"
    REJECTED = "TASK_STATE_REJECTED"


ALLOWED_TRANSITIONS: dict[A2ATaskState, set[A2ATaskState]] = {
    A2ATaskState.SUBMITTED: {
        A2ATaskState.WORKING,
        A2ATaskState.REJECTED,
        A2ATaskState.CANCELED,
    },
    A2ATaskState.WORKING: {
        A2ATaskState.INPUT_REQUIRED,
        A2ATaskState.AUTH_REQUIRED,
        A2ATaskState.COMPLETED,
        A2ATaskState.FAILED,
        A2ATaskState.CANCELED,
    },
    A2ATaskState.INPUT_REQUIRED: {
        A2ATaskState.WORKING,
        A2ATaskState.CANCELED,
        A2ATaskState.FAILED,
    },
    A2ATaskState.AUTH_REQUIRED: {
        A2ATaskState.WORKING,
        A2ATaskState.CANCELED,
        A2ATaskState.FAILED,
    },
    A2ATaskState.COMPLETED: set(),
    A2ATaskState.FAILED: set(),
    A2ATaskState.CANCELED: set(),
    A2ATaskState.REJECTED: set(),
    A2ATaskState.UNSPECIFIED: set(),
}


@dataclass
class A2ATask:
    task_id: str
    context_id: str
    state: A2ATaskState = A2ATaskState.SUBMITTED
    artifacts: list[dict[str, Any]] = field(default_factory=list)

    def transition(self, next_state: A2ATaskState) -> None:
        if next_state not in ALLOWED_TRANSITIONS[self.state]:
            raise ValueError(f"Illegal A2A transition: {self.state} -> {next_state}")
        self.state = next_state


def format_ag_ui_sse(event_type: str, payload: dict[str, Any]) -> str:
    """将 AG-UI 强类型事件编码为标准 SSE data 帧。"""
    frame = {"type": event_type, **payload}
    return f"data: {json.dumps(frame, ensure_ascii=False)}\n\n"


def emit_rebooking_approval_events(
    run_id: str,
    tool_call_id: str,
    fare_delta_usd: int,
    new_flight: str,
) -> list[str]:
    """当远端 A2A 任务进入 INPUT_REQUIRED 时，向前端发射 AG-UI 状态增量与审批卡片。"""
    return [
        format_ag_ui_sse(
            "STATE_DELTA",
            {
                "runId": run_id,
                "delta": [
                    {"op": "replace", "path": "/booking/status", "value": "awaiting_user_approval"},
                    {"op": "add", "path": "/booking/proposedFlight", "value": new_flight},
                    {"op": "add", "path": "/booking/fareDeltaUsd", "value": fare_delta_usd},
                ],
            },
        ),
        format_ag_ui_sse(
            "TOOL_CALL_START",
            {"toolCallId": tool_call_id, "toolCallName": "approve_fare_delta"},
        ),
        format_ag_ui_sse(
            "TOOL_CALL_ARGS",
            {
                "toolCallId": tool_call_id,
                "delta": json.dumps(
                    {"flight": new_flight, "fareDeltaUsd": fare_delta_usd},
                    ensure_ascii=False,
                ),
            },
        ),
        format_ag_ui_sse("TOOL_CALL_END", {"toolCallId": tool_call_id}),
    ]
```

调试联调远端 A2A Agent Card 发现端点时，可以用极简命令行先验证名片可达性与字段格式：

```bash
# macOS / Linux (Bash)
curl -fsSL https://partner-agent.example.com/.well-known/agent-card.json | python3 -m json.tool
```

```powershell
# Windows (PowerShell)
Invoke-RestMethod -Uri "https://partner-agent.example.com/.well-known/agent-card.json" | ConvertTo-Json -Depth 6
```

## 规范证据与成熟度应该怎样看

与学术论文不同，协议规范没有“实验表格”，工程师审视开放协议应重点看三个维度：**治理中立性、数据模型严谨度与真实互操作生态**。

- **A2A v1.0**：由 Google 启动并捐赠至 Linux 基金会，2026 年 3 月定稿 v1.0、2026 年 8 月与 MCP 共同进入 **Agentic AI Foundation（AAIF）** 托管，提供权威 `a2a.proto` 规范、JWS 签名名片与官方多语言 SDK（Python、Go、Java、JavaScript、.NET、Rust），已跨过早期草案剧烈破坏性变更阶段。
- **AG-UI**：由 CopilotKit 发起并以开放协议方式演进，已被主流多框架生态（LangGraph、CrewAI、Google ADK、Microsoft Agent Framework 等）接入为前端通信适配层，其“事件流 + RFC 6902 JSON Patch 状态同步”直接复用了成熟 Web 工程标准，而非重复造轮子。

> [!warning] 证据边界
> - **协议统一 ≠ 业务语义自动对齐**：即使两个 Agent 都完美实现了 A2A v1.0，如果它们对“可退差价”“企业税号”或错误码语义理解不一致，跨组织任务照样会失败——协议只标准化信封与状态机，不代替领域 Schema 契约测试。
> - **协议存在网络与运维税**：不是所有多 Agent 分工都需要走 A2A 网络 RPC！同一进程、同一仓库内的主 Agent 与子 Agent，用轻量 SDK 函数调用或上下文隔离（见 [[18-Claude-Code与现代Coding-Agent架构演进|Claude Code]]）往往延迟更低、排障更直观、成本更小。
> - **开放生成式 UI 伴随 XSS 与权限边界风险**：Controlled UI 非常安全，但若采用 Open / MCP Apps 加载第三方 UI 代码，必须落实严格沙箱隔离、CSP 白名单与最小权限 postMessage 桥接。

## 工程权衡与常见失败模式

| 决策点 / 失败模式 | 表面现象 | 根因 | 正确工程边界 |
| --- | --- | --- | --- |
| **把进程内子 Agent 全拆成 A2A 微服务** | 简单查询延迟翻 5 倍、分布式链路追踪复杂如蜘蛛网 | 把“跨组织/跨异构运行时互操作协议”滥用在了单团队内部模块拆分上 | **单团队单进程优先用轻量 Subagent 调用**；仅当存在组织边界、异构语言/框架、独立发布周期或安全隔离需求时再引入 A2A |
| **拿 MCP 硬撑长程多轮委派，或拿 A2A 包装简单 CRUD 工具** | 工具超时频发，或者给查天气接口套了一整套 9 态状态机 | 混淆了“无状态/短程资源与工具（MCP）”和“有状态/可暂停自治任务（A2A）” | 无状态 API、数据库查询、文档读取走 **MCP**；需多步自主规划、可中途 `INPUT_REQUIRED` / 耗时数分钟的委派走 **A2A** |
| **盲信远端 Agent Card 而不验签、不限权** | 供应链投毒或提示词注入通过远端名片/返回 Artifact 渗透内部系统 | 把未经 JWS 验签的第三方名片描述和外部 Artifact 当成高信任指令直接塞进主上下文 | 强制校验 JWS 签名与允许名单；将远端 Artifact 严格标记为**不可信外部数据**，按最小权限发放跨组织 OAuth 令牌 |
| **AG-UI 断线重连后前端状态错乱** | 用户切换手机网络后，审批卡片卡死或重复提交两次 | 只依赖增量 `STATE_DELTA` 而未处理断线后的 `STATE_SNAPSHOT` 重同步与工具幂等键 | 每次 SSE 重连必须重新拉取完整 `STATE_SNAPSHOT` 对齐版本号，且前端审批回传工具强制携带幂等 `toolCallId` |

## 历史贡献、现代工程映射与相邻原典

**A2A v1.0 与 AG-UI 的历史贡献**在于让 AI Agent 架构真正走向“分层解耦的互联网协议栈”——就像 Web 工程当年有了 HTTP、REST/gRPC、WebSocket/SSE 后不再把数据库、后端服务和前端页面焊死在同一个单体框架里一样，**MCP（工具层）+ A2A（协同层）+ AG-UI（人机交互层）** 让团队能够自由替换底层框架、接入外部生态伙伴、并把前端交互体验从简陋聊天框升级到丰富的协作工作台。

在现代课程体系中，本篇直接映射到：
- [[多Agent协作与互操作协议/00-目录|多 Agent 协作、A2A 与 AG-UI]]：完整掌握多 Agent 拓扑模式、A2A v1.0 契约验证、AG-UI 双向状态同步与生成式 UI 工程实践。
- [[MCP/00-目录|MCP 模型上下文协议（2026）]]：深入理解南北向工具与上下文协议、OAuth 鉴权与流式传输规范。
- [[AI安全/00-目录|Agent 安全、红队与纵深防御]]：落实跨组织零信任鉴权、Agent Card 验真、防间接提示词注入与沙箱 UI 安全边界。

**与相邻原典的关系**：[[06-AutoGen-多Agent对话编排|AutoGen]] 开启了进程内多角色对话编排的先河；[[07-MCP-连接模型与外部系统的开放协议|MCP]] 确立了 Agent 连接工具与数据的开放标准；本篇的 A2A v1.0 与 AG-UI 则分别把开放标准延伸到了“跨组织多 Agent 任务委派”与“面向人类用户的实时协作界面”，完成整个 Agent 互操作协议拼图。

## 自测：确认你真的掌握了机制

### 1. 面对三个具体需求：（a）查询公司内部 PostgreSQL 订单表；（b）调用外部物流合作伙伴的自主理赔 Agent 处理一笔需多次补充材料且耗时 2 天的理赔单；（c）在浏览器实时渲染理赔进度条并弹出签署确认卡片。它们分别应使用 MCP、A2A v1.0 还是 AG-UI？为什么？

<details>
<summary>查看参考答案与解析</summary>

- **(a) 查询内部 PostgreSQL 订单表 → MCP**：这是典型的 Agent 访问底层确定性数据源/工具的南北向场景，操作短程、语义清晰，由 MCP Tools / Resources 统一封装最简洁高效。
- **(b) 外部物流伙伴的自主理赔 Agent → A2A v1.0**：跨越了组织信任边界（伙伴不会暴露内部数据库和 Prompt），任务长达 2 天且中途需要多次暂停补材料，正好契合 A2A 的签名 Agent Card、不透明执行、`TASK_STATE_INPUT_REQUIRED` 恢复机制与异步 Push 通知。
- **(c) 浏览器进度条与签署确认卡片 → AG-UI**：属于 Agent 后端到用户前端的实时人机协同，使用 AG-UI 的 `STEP_*`、`STATE_DELTA`（RFC 6902 JSON Patch）以及前端受控审批工具调用，能与底层任何 Agent 框架解耦。

</details>

### 2. 为什么 A2A v1.0 要同时保留 `TASK_STATE_INPUT_REQUIRED` 和 `TASK_STATE_AUTH_REQUIRED` 两个独立的可恢复暂停态，而不是把它们合并成一个泛化的 `PAUSED` 状态？

<details>
<summary>查看参考答案与解析</summary>

因为调用方客户端对这两种暂停的**处理链路和安全边界完全不同**：
- **`TASK_STATE_INPUT_REQUIRED`** 需要的是**业务语义澄清或人类决策**（例如“差价超标，是否同意改签？”），通常由编排 Agent 查本地上下文回答，或通过 AG-UI 渲染业务审批界面请用户确认。
- **`TASK_STATE_AUTH_REQUIRED`** 涉及**凭据与授权流**（例如需要触发 OAuth 2.0 授权弹窗、获取新的作用域 Token 或 mTLS 身份证明），凭据**绝不能作为普通聊天文本经过 LLM 上下文流转**，必须由安全运行时或认证中间件在带外（Out-of-band）安全通道完成鉴权后再恢复任务。拆成两个状态让客户端能在协议层精确路由，守住安全底线。

</details>

### 3. AG-UI 为什么采用 `STATE_SNAPSHOT` + RFC 6902 JSON Patch `STATE_DELTA` 的组合，而不是每次状态变化都发全量 JSON，或者只发 Delta 不发 Snapshot？

<details>
<summary>查看参考答案与解析</summary>

- **为什么不能每次发全量 JSON**：复杂协作工作台（文档草稿、多维表格、任务树）的状态对象可能高达几十 KB 甚至上百 KB；Agent 推理过程中高频微调单个字段时，反复发全量 JSON 会造成严重的网络带宽浪费、前端整树重渲染抖动，且难以区分本次究竟改了哪一个局部字段。
- **为什么不能只发 Delta 不发 Snapshot**：RFC 6902 补丁是强依赖基准状态的相对操作；一旦首次连接建立、页面刷新或移动网络 SSE 断线重连丢掉中间任意一帧 Delta，后续所有补丁都会应用失败或把 UI 状态改坏。因此必须用 `STATE_SNAPSHOT` 提供权威基准与重连恢复锚点，用 `STATE_DELTA` 承担高频低开销增量同步。

</details>

### 4. 一家初创公司把单仓库里的“搜索子 Agent、写代码子 Agent、单测审阅子 Agent”全部拆成了走 HTTP/JSON-RPC 的独立 A2A v1.0 微服务，结果开发调试变慢、延迟上升。请指出架构误区，并说明什么时候才真正应该上 A2A。

<details>
<summary>查看参考答案与解析</summary>

**架构误区**：把面向**跨信任边界、跨框架、独立部署服务**的外部互操作协议，过度设计成了同一代码库内的进程间通信手段，白白引入了网络序列化、服务发现、分布式超时重试和鉴权复杂度，却没换来任何实际的解耦收益。

**真正适合引入 A2A v1.0 的触发条件**：
1. **跨组织 / 跨供应商协作**：必须调用外部黑盒 Agent，双方不共享代码、Prompt 与内部数据；
2. **跨异构技术栈的企业中台**：公司内不同部门分别使用不同语言/框架（如 Python/LangGraph 团队与 Java/Go 团队）且各自独立发版运维；
3. **长程异步自治任务**：需要持久化 `taskId` 状态机、跨数小时暂停恢复（`INPUT_REQUIRED`/`AUTH_REQUIRED`）和 Webhook 异步回调。
在此之前，同团队内部子 Agent 直接用进程内轻量上下文隔离调用（Subagent Invocation）通常更简单、更快、更好测。

</details>

## 核验来源与延伸阅读

1. Linux Foundation / Agentic AI Foundation (AAIF). *Agent2Agent (A2A) Protocol Specification v1.0*. https://a2a-protocol.org/
2. AG-UI Protocol Contributors / CopilotKit. *AG-UI (Agent-User Interaction) Protocol Documentation & Specification*. https://docs.ag-ui.com/ & https://github.com/ag-ui-protocol/ag-ui
3. IETF RFC 6902. *JavaScript Object Notation (JSON) Patch*. https://datatracker.ietf.org/doc/html/rfc6902

上一篇：[[16-TAU-bench-真实工具策略与Pass^k可靠性评测|τ-bench]] · 下一篇：[[18-Claude-Code与现代Coding-Agent架构演进|Claude Code 与现代 Coding Agent 架构演进]] · 返回 [[index|里程碑原典目录]]
