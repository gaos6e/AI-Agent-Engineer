---
title: "AG-UI 人机协同协议与 Generative UI：双向事件流、状态同步与 MCP + A2A + AG-UI 三协议全景"
tags:
  - ag-ui
  - generative-ui
  - mcp
  - a2a
  - human-in-the-loop
  - protocol-stack
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 多Agent协作与互操作协议/07-AG-UI人机协同协议与三协议全景.md
translation_route: en/multi-agent-and-protocols/07-ag-ui-generative-ui-and-three-protocol-stack
translation_default_route: zh-CN/多Agent协作与互操作协议/07-AG-UI人机协同协议与三协议全景
---

# AG-UI 人机协同协议与 Generative UI：双向事件流、状态同步与 MCP + A2A + AG-UI 三协议全景

> [!abstract] 核心心智模型
> - **现代 Agent 产品早已越过“只吐 Markdown 气泡的聊天框”时代**：当 Agent 在后台调工具、改写共享画布、等用户审批付款并局部刷新表格时，前端与 Agent 运行时之间需要一条标准化的实时事件总线——这正是 **AG-UI（Agent-User Interaction Protocol）** 要填补的空白。
> - **AG-UI 的设计哲学是“事件驱动 + 增量同步（JSON Patch, RFC 6902）”**：通过大约十余种轻量标准事件（生命周期、流式文本、工具调用进度、状态快照/增量补丁、前端工具执行），让同一套 React / Vue / Mobile UI 可以零重写无缝对接任意后端框架（LangGraph、PydanticAI、Mastra、自研 FastAPI）。
> - **MCP + A2A + AG-UI 构成 2026 年清晰的开放 Agent 三协议栈**：MCP 管“Agent ↔ 工具与数据”，A2A 管“Agent ↔ 远程 Agent”，AG-UI 管“Agent ↔ 人类前端界面”——三者正交互补，绝不互相替代。

> [!info] 动态协议基线说明
> 本文基于 AG-UI 开放协议规范（最初由 CopilotKit 社区发起并被多家框架生态采纳，核验日期 `2026-12-04`）编写。前端 SDK 与事件字段细节请以官方仓库与所用框架适配器文档为准。

## 为什么“流式打字机 + 一堆私有 SSE 字段”会把前后端拖入泥潭？

回顾每个做过真实 Agent 应用的团队都经历过的痛苦演进：
- **第 1 周**：后端只通过 SSE 推 `data: {"delta": "你好"}`，前端拼字符串展示，清爽极了。
- **第 4 周**：产品经理说：“用户得看到 Agent 正在查哪张表、现在跑到第几步了，而且当它打算提交报销单时，页面要弹出一个**可编辑表单卡片**让用户改完金额点确认，改完后右侧财务看板要实时更新！”
- **第 8 周**：后端自己发明了 14 种私有 SSE JSON 格式（`type: "thinking_v2"`, `type: "card_patch_final_really"`）；结果一换后端 Agent 框架（或者接入另一个部门的 A2A Agent），前端工程团队不得不把整套状态管理和组件渲染代码全部推倒重写。

问题本质在于：**工具侧已经有了 MCP，Agent 间已经有了 A2A，唯独“Agent 后端 ↔ 人类前端应用”这一段一直缺少开放标准协议**。AG-UI 正是为了把这条“最后一公里”标准化而诞生的。

## MCP + A2A + AG-UI：2026 开放 Agent 三协议全景图

先把三者在系统架构中的精确边界刻在脑海里：

```mermaid
flowchart TB
    subgraph L1["交互层: 人类与前端应用"]
        UI["Web / Mobile / IDE 前端 (共享应用状态 + Generative UI 组件库)"]
    end

    subgraph L2["主控层: 应用级 Agent 运行时"]
        HOST["Host Agent (编排 / 记忆 / 鉴权 / 状态机)"]
    end

    subgraph L3["互操作外部生态"]
        MCP_S["MCP Servers (数据库 / Git / Jira / 内部 API / 资源)"]
        A2A_S["A2A Remote Agents (跨部门 / 合作伙伴黑盒专家 Agent)"]
    end

    UI <== "AG-UI 协议 (SSE / WebSocket): 生命周期 + 工具进度 + JSON Patch 状态同步 + 前端动作" ==> HOST
    HOST <== "MCP 2026 (stdio / Streamable HTTP): Tools / Resources / Prompts" ==> MCP_S
    HOST <== "A2A v1.0 (JSONRPC / HTTP+JSON / gRPC): Agent Card / 9态 Task / Artifacts" ==> A2A_S
```

用一张对照表彻底厘清三者定位（再也不会混淆！）：

| 维度 | **MCP（Model Context Protocol）** | **A2A（Agent2Agent v1.0）** | **AG-UI（Agent-User Interaction）** |
| --- | --- | --- | --- |
| **连接双方** | Agent 运行时 ↔ 工具、数据源与提示词 | Agent ↔ 跨组织/跨框架自治远程 Agent | Agent 运行时 ↔ 人类前端应用（Browser / App） |
| **核心抽象** | `Tools`、`Resources`、`Prompts` | `Agent Card`、`Task`（9 态）、`Message`、`Artifact` | 强类型实时事件流（Run/Step、Text、ToolCall、State Delta） |
| **状态同步机制** | 工具调用结果回传 + 资源订阅 | Task 状态快照 + Artifact 流式追加 | **双向共享状态（`STATE_SNAPSHOT` + RFC 6902 `STATE_DELTA`）** |
| **谁发起控制** | Agent 主动调用外部能力 | Client Agent 委派长程目标给 Remote Agent | 人类与 Agent **双向实时协作**（打断、表单审批、共享画布编辑） |

## AG-UI 核心事件模型与 Generative UI 机制

AG-UI 刻意保持极简、传输无关（默认跑在 HTTP `POST` + SSE 流，也可跑 WebSocket 或二进制编码），将所有人机协同交互归为五大类标准事件：

```mermaid
sequenceDiagram
    participant U as 人类前端 (AG-UI Client)
    participant A as 后端 Agent (AG-UI Endpoint)

    U->>A: POST /agent/run (threadId, runId, messages, current_state, frontend_tools)
    A-->>U: RUN_STARTED + STATE_SNAPSHOT (同步初始共享状态)
    A-->>U: STEP_STARTED("analyze_budget")
    A-->>U: TOOL_CALL_START / ARGS / END ("query_erp")
    A-->>U: STATE_DELTA (RFC 6902 JSON Patch 增量更新表格行)
    A-->>U: TOOL_CALL_START ("render_approval_card", 前端工具 / Generative UI!)
    A-->>U: RUN_FINISHED (挂起等待用户点击确认)
    Note over U: 用户在动态卡片上修改金额并点击“批准”
    U->>A: POST /agent/run (携带前端工具回执 + 更新后的 state)
    A-->>U: TEXT_MESSAGE_START / CONTENT / END ("已按批准金额提交") + RUN_FINISHED
```

### 1. 五类核心标准事件

1. **运行与步骤生命周期（Lifecycle）**：`RUN_STARTED`、`RUN_FINISHED`、`RUN_ERROR`、`STEP_STARTED`、`STEP_FINISHED`。前端据此精准驱动进度条、骨架屏和错误重试按钮，不再靠猜文本关键词。
2. **流式文本消息（Text Messages）**：`TEXT_MESSAGE_START` → 多次 `TEXT_MESSAGE_CONTENT`（带稳定 `messageId`）→ `TEXT_MESSAGE_END`。支持多条消息并发交错流式渲染。
3. **工具调用透明化与前端工具（Tool Calls）**：`TOOL_CALL_START` → `TOOL_CALL_ARGS`（流式 JSON 片段）→ `TOOL_CALL_END` → `TOOL_CALL_RESULT`。最妙之处在于 **Frontend-Defined Tools（前端声明工具）**：前端可以把“弹出审批确认框”“在地图上高亮某区域”“更新筛选器”注册为工具声明传给后端；后端 Agent 调用它时，执行发生在浏览器里并把人类交互结果回传给后端继续推理！
4. **双向状态同步（Shared State: Snapshot + JSON Patch Delta）**：
   - `STATE_SNAPSHOT`：建连或重连时同步完整权威状态快照；
   - `STATE_DELTA`：后续每次局部改动只推送符合 **RFC 6902（JSON Patch）** 的微补丁（如 `{"op": "replace", "path": "/items/2/status", "value": "approved"}`），带宽开销压低 95%，且用户在页面上直接编辑字段也会随下一次请求回传给 Agent。
5. **自定义扩展事件（`RAW` / `CUSTOM`）**：允许业务在不破坏标准主干的前提下透传领域专用遥测或定制信号。

### 2. 三种 Generative UI（生成式界面）的安全分级

“Generative UI”常被误解为“让 LLM 直接吐一段 HTML/JS 用 `eval()` 跑在浏览器里”——**那是 XSS 安全灾难！** 生产级 Generative UI 按自由度与安全性分为三档：

| 分级 | 实现机理 | 安全性与视觉一致性 | 适用场景 |
| --- | --- | --- | --- |
| **Level 1：静态声明式组件映射（推荐默认）** | Agent 调用强类型工具（如 `show_refund_approval_card(order_id, amount)`），前端按组件注册表渲染预先写好、经安全审计的 React/Vue 组件 | **最高**（零 XSS、100% 符合 Design System、完整无障碍支持） | 90% 的企业审批卡、财务表格、SQL 图表、进度卡片 |
| **Level 2：受限声明式 UI 描述（Declarative Schema / A2UI）** | Agent 输出符合白名单组件树 Schema 的 JSON（如 `Card > Metric + BarChart + ActionButton`），前端解释器按白名单渲染 | **高**（仅限安全组件白名单与校验 Props，无任意脚本） | 灵活组合报表看板、动态调查表单、多维度对比卡片 |
| **Level 3：沙箱代码生成（Sandboxed Artifact）** | Agent 生成独立 React/HTML/SVG 代码，运行在**严格隔离域名 + `iframe sandbox`（无同源 Cookie 访问）** 中 | **中**（必须彻底隔离主站鉴权与网络出站） | 数据科学交互可视化、一次性原型工具（如 Artifact 预览） |

## 实战代码：轻量 AG-UI SSE 事件发射器与 RFC 6902 JSON Patch 同步

下面的 Python 3.12+ 服务端片段展示了如何不依赖重型框架，直接输出标准 AG-UI 风格的 SSE 事件流（含生命周期、流式文本与 RFC 6902 状态增量补丁）：

```python
import json
import time
from typing import Any, Iterator


def format_ag_ui_sse(event: dict[str, Any]) -> str:
    """将标准 AG-UI 事件封装为 SSE data 帧（UTF-8，末尾双换行）。"""
    payload = {"timestamp": int(time.time() * 1000), **event}
    return f"data: {json.dumps(payload, ensure_ascii=False, separators=(',', ':'))}\n\n"


def stream_expense_review_run(
    *,
    thread_id: str,
    run_id: str,
    expense_id: str,
    amount_usd: float,
) -> Iterator[str]:
    """演示一段完整的 AG-UI 后端流：快照 -> 工具进度 -> 状态增量 -> 前端审批卡。"""
    yield format_ag_ui_sse({"type": "RUN_STARTED", "threadId": thread_id, "runId": run_id})

    # 1. 推送初始共享状态快照
    yield format_ag_ui_sse(
        {
            "type": "STATE_SNAPSHOT",
            "snapshot": {
                "expenseId": expense_id,
                "amountUsd": amount_usd,
                "policyStatus": "checking",
                "requiresHumanApproval": False,
            },
        }
    )

    # 2. 透明化后端工具调用进度
    yield format_ag_ui_sse({"type": "STEP_STARTED", "stepName": "policy_verification"})
    yield format_ag_ui_sse(
        {
            "type": "TOOL_CALL_START",
            "toolCallId": "tc-policy-1",
            "toolCallName": "verify_expense_policy",
        }
    )
    yield format_ag_ui_sse(
        {
            "type": "TOOL_CALL_ARGS",
            "toolCallId": "tc-policy-1",
            "delta": json.dumps({"expenseId": expense_id, "amountUsd": amount_usd}),
        }
    )
    yield format_ag_ui_sse({"type": "TOOL_CALL_END", "toolCallId": "tc-policy-1"})

    # 3. 通过 RFC 6902 JSON Patch 精准局部更新前端 UI 状态
    needs_approval = amount_usd >= 500.0
    yield format_ag_ui_sse(
        {
            "type": "STATE_DELTA",
            "delta": [
                {"op": "replace", "path": "/policyStatus", "value": "passed_with_gate" if needs_approval else "auto_ok"},
                {"op": "replace", "path": "/requiresHumanApproval", "value": needs_approval},
            ],
        }
    )
    yield format_ag_ui_sse({"type": "STEP_FINISHED", "stepName": "policy_verification"})

    # 4. 如需人工审批，调用 Level-1 前端声明式组件工具（Generative UI 审批卡片）
    if needs_approval:
        yield format_ag_ui_sse(
            {
                "type": "TOOL_CALL_START",
                "toolCallId": "tc-ui-approve-1",
                "toolCallName": "render_approval_card",
            }
        )
        yield format_ag_ui_sse(
            {
                "type": "TOOL_CALL_ARGS",
                "toolCallId": "tc-ui-approve-1",
                "delta": json.dumps(
                    {
                        "expenseId": expense_id,
                        "amountUsd": amount_usd,
                        "allowedActions": ["approve", "reject"],
                    }
                ),
            }
        )
        yield format_ag_ui_sse({"type": "TOOL_CALL_END", "toolCallId": "tc-ui-approve-1"})

    yield format_ag_ui_sse({"type": "RUN_FINISHED", "threadId": thread_id, "runId": run_id})
```

### 跨平台快速预览上述 AG-UI SSE 事件流输出

```bash
# macOS / Linux (Bash)
python3 -B -c "
import json
patch = [{'op': 'replace', 'path': '/policyStatus', 'value': 'passed_with_gate'}]
print('data: ' + json.dumps({'type': 'STATE_DELTA', 'delta': patch}, separators=(',', ':')))
"
```

```powershell
# Windows (PowerShell)
python -B -c "
import json
patch = [{'op': 'replace', 'path': '/policyStatus', 'value': 'passed_with_gate'}]
print('data: ' + json.dumps({'type': 'STATE_DELTA', 'delta': patch}, separators=(',', ':')))
"
```

## 三协议协同实战中的常见陷阱

| 陷阱 | 表现与危害 | 正确架构做法 |
| --- | --- | --- |
| **把前端状态当权威审批事实** | 客户端通过 AG-UI 传回 `{"approved": true, "amount": 10}`，后端直接信以为真去打款 | **前端永远是不可信边界！** 后端必须校验当前登录会话权限、审批指纹与数据库权威金额 |
| **把 A2A 直接暴露给浏览器** | 让前端直接拿密钥去调远程 B2B A2A 端点，泄露租户凭证并绕过审计 | 浏览器只通过 AG-UI 连自己的 BFF / Host Agent，由后端统一代理调用 MCP 与 A2A |
| **只推 `STATE_DELTA` 忘记断线重连快照** | 移动端弱网断连丢了 2 条 JSON Patch，前端状态从此永久错位 | 每次断线重连或版本不连续时，由服务端重新下发一次完整 `STATE_SNAPSHOT` 对齐 |
| **Level 3 沙箱直接渲染在主域名** | LLM 生成的 HTML/JS 读取 `localStorage` 里的登录 Token 发起 CSRF/外泄 | 任何动态代码预览必须在独立无 Cookie 域名的 `iframe sandbox` 中运行，默认优选 Level 1 强类型组件 |

## 自我检验

1. 在同一个企业级差旅预订应用里，用户打开网页规划行程；主 Agent 一边查企业差旅政策数据库（MCP），一边委托航空公司外部订票 Agent 锁舱（A2A），同时在网页右侧实时刷新行程单表格并弹出付款确认按钮（AG-UI）。请指出如果把其中一个协议换成另外两个会产生什么不适？

<details>
<summary>查看参考答案与解析</summary>

三个协议各自针对完全不同的信任边界与交互模式：

- 如果用 **AG-UI** 替代 **MCP** 去连数据库：AG-UI 面向前端展示与人机交互事件，缺乏工具发现、资源 URI 模板与服务端能力协商语义；
- 如果用 **MCP** 替代 **A2A** 去委托外部航司黑盒 Agent：航司不会暴露内部锁舱子工具，且需要多小时异步挂起、反问护照号（`INPUT_REQUIRED`）和正式电子客票 `Artifact`；
- 如果用 **A2A** 替代 **AG-UI** 直接驱动浏览器 UI：A2A 面向服务间黑盒任务，没有细粒度流式文本 token、前端工具回调与 RFC 6902 双向画布状态微补丁语义。三者正交组合才最自然。

</details>

2. 为什么在 AG-UI 的双向状态同步中，前端用户通过页面按钮点击了“批准付款”后，后端仍然必须执行我们在第 05 课讲过的“审批指纹（`payload_fingerprint`）与后端身份校验”？

<details>
<summary>查看参考答案与解析</summary>

因为 AG-UI 跑在用户可控的浏览器/客户端边界上——任何拥有浏览器 DevTools 的人都可以伪造或篡改发回后端的 `state` 或 `tool_result` JSON。AG-UI 负责**流畅、标准地呈现交互与回传用户意图**，但**身份认证（Authentication）、权限校验（RBAC）、金额与审批指纹一致性验证（Authorization & Integrity）**必须 100% 在可信后端完成。

</details>

3. 相比直接让 LLM 生成原始 HTML/CSS 渲染卡片，为什么生产团队通常首选 **Level 1 静态声明式组件映射（Tool-to-Component Registry）** 实现 Generative UI？

<details>
<summary>查看参考答案与解析</summary>

Level 1 在四个核心生产指标上全面胜出：

1. **零 XSS 注入风险**：LLM 只产出受 Pydantic / JSON Schema 约束的纯数据参数（如金额、日期、选项枚举），绝不生成可执行脚本或未转义 DOM。
2. **极低输出延迟与 Token 成本**：输出 60 Token JSON 参数比生成 1,200 Token React/Tailwind 代码快 10–20 倍。
3. **100% 视觉与无障碍一致性**：复用公司现有的 Design System 组件，支持键盘导航、暗黑模式与移动端响应式布局。
4. **可确定性测试**：每个 UI 卡片都可以用传统前端单测和 Storybook 覆盖全部边界状态。

</details>

## 参考资料

- AG-UI Protocol Official Documentation (Agent-User Interaction Protocol): https://docs.ag-ui.com/
- RFC 6902, *JavaScript Object Notation (JSON) Patch*: https://datatracker.ietf.org/doc/html/rfc6902
- Model Context Protocol (MCP) Official Docs: https://modelcontextprotocol.io/
- A2A Protocol Specification v1.0: https://a2a-protocol.org/latest/specification/
- 本知识库延伸：[[MCP/00-目录|MCP 模型上下文协议（2026）]] 与 [[多Agent协作与互操作协议/08-综合实战-多Agent协作模拟与A2A契约验证|08-综合实战]]
