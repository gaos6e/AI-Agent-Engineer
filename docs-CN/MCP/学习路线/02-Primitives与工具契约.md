---
title: "MCP Primitives 与工具契约"
aliases:
  - MCP tools resources prompts
  - MCP roots sampling elicitation
tags:
  - MCP
  - Tool-Calling
  - contracts
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: MCP/学习路线/02-Primitives与工具契约.md
translation_route: en/mcp/learning-path/02-primitives-and-tool-contracts
translation_default_route: zh-CN/MCP/学习路线/02-Primitives与工具契约
---

# MCP Primitives 与工具契约

> [!abstract] 核心心智模型
> - **不要把万物都写成 Tool**：动作与副作用走 `Tool`，可寻址、可缓存的只读上下文走 `Resource`，用户显式触发的标准化流程模板走 `Prompt`，反向依赖宿主的范围/模型/用户输入走 `Roots`/`Sampling`/`Elicitation`。
> - **Schema 是机器契约，Description 是模型路由，两者都不是权限**：`inputSchema` 和 `outputSchema` 保证结构确定性，`description` 帮助模型选对工具，但真正能否执行永远由身份、Scope 与业务 ACL 决定。
> - **2026 契约进化——`ttlMs` 缓存与正式扩展分层**：`2026-07-28` 为列表接口引入可显式缓存的 `ttlMs`，同时把异步长任务（`io.modelcontextprotocol/tasks`）与交互式界面（`io.modelcontextprotocol/ui`）抽离为清晰、可独立演进的正式扩展。

## 问题与直觉：一个把所有东西都做成 Tool 的灾难现场

新手接入 MCP 时，90% 的团队都会走同一条弯路：不管三七二十一，把所有外部能力全注册成 `tools`。读数据库表结构叫 `get_schema` tool，读 500 行日志文件叫 `read_log` tool，获取团队代码审查规范叫 `get_review_checklist` tool，跑一个耗时 12 分钟的大数据聚合任务叫 `run_etl_sync` tool。

上线不到两周，系统就会暴露出四种典型病症：

1. **工具列表膨胀与模型错选**：上下文里塞了 60 个“读取类工具”，模型的工具选择准确率骤降，Token 账单暴涨。
2. **上下文失控与无法缓存**：因为每个请求都伪装成“有潜在副作用的 Tool Call”，Host 不敢缓存结果，也不敢直接交给用户预览或按需折叠。
3. **长任务把 HTTP 连接拖死**：同步 `tools/call` 挂起 12 分钟，被 Nginx/Cloudflare 60 秒网关超时直接掐断，客户端盲目重试导致后台跑了 3 份重复 ETL。
4. **敏感交互硬塞进自由对话**：工具缺少一个生产 API Token，竟然在报错文本里诱导模型问用户“请把你的生产密钥发在聊天框里”，直接把高危凭据写进了模型训练/审计日志。

MCP 把交互原语（Primitives）拆分成清晰的边界，就是为了从源头消灭这些反模式。

## 架构与原语选型决策树

面对一项新需求，先别急着写代码，沿着下面这棵决策树走一遍：

```mermaid
flowchart TD
    Q0["新能力需求进入设计"] --> Q1{"能力由谁提供?"}
    Q1 -- "Server 提供给 Host" --> S1{"是否产生计算/动作/外部副作用?"}
    Q1 -- "Server 反向请求 Host/用户" --> C1{"需要宿主提供什么?"}

    S1 -- "否: 只读、可寻址、可复用上下文" --> RES["Resource (URI + MIME + 可缓存/订阅)"]
    S1 -- "否: 供用户选择的固定提示模板" --> PRM["Prompt (参数化模板)"]
    S1 -- "是: 动作/查询/写入" --> S2{"执行时长或交互形态?"}

    S2 -- "短平快、可单次返回" --> TOOL["Tool (inputSchema + outputSchema)"]
    S2 -- "需长时异步或中途 HITL 补参" --> TASK["Tool + MCP Tasks 扩展 (io.modelcontextprotocol/tasks)"]
    S2 -- "需在对话中渲染表单/图表交互" --> APP["Tool + MCP Apps 扩展 (ui:// + 文本降级)"]

    C1 -- "工作区建议范围 (非沙箱)" --> ROOT["Roots (file:// URI)"]
    C1 -- "借用 Host 模型推理" --> SAMP["Sampling (Host 掌控模型与预算)"]
    C1 -- "向用户补充输入或外部授权" --> ELIC{"是否涉及密码/密钥/OAuth?"}
    ELIC -- "否: 普通选项/参数" --> EFORM["Form Elicitation (受限扁平 Schema)"]
    ELIC -- "是: 凭据或第三方授权" --> EURL["URL Elicitation (外部 HTTPS 页面)"]
```

### Server Features（Client → Server）

| 原语 | 适用场景 | 典型案例 | 控制主体与关键契约 |
| --- | --- | --- | --- |
| **Tools** | 一次带参数的计算、检索或外部写动作 | 查订单、创建 Issue、执行受控 SQL | 模型提议，Host 审批策略，Server 校验 `inputSchema` 并执行 |
| **Resources** | 可寻址（URI）、可分页、可缓存的上下文数据 | 文件内容、数据库 Schema、近期告警日志 | 应用/用户决定何时读取并注入多少到 Context；内容永远视为**不可信数据** |
| **Prompts** | 团队沉淀的可复用交互工作流模板 | 周报模板、故障复盘模板、安全审查清单 | 通常由用户显式触发（如 `/` 命令），不可越权覆盖 Host 系统安全指令 |

### Client Features（Server → Client）

| 原语 | 适用场景 | 典型案例 | 安全红线 |
| --- | --- | --- | --- |
| **Roots** | Host 告知 Server 当前工作区关注的目录范围 | `file:///workspace/payments` | **仅是协作范围提示，绝不是 OS 沙箱或 ACL**；Server 仍须规范化路径并防符号链接逃逸 |
| **Sampling** | Server 请 Host 用其模型完成局部推理 | Server 读完 10 个文件后请求 Host 摘要 | Host 保留模型选型、Token 配额与人工审查；携带工具必须显式声明 `sampling.tools` |
| **Elicitation** | Server 经 Host 向用户索要缺失参数或外部操作 | 询问导出格式（Form）或跳转第三方授权页（URL） | **Form 模式严禁索要密码、API Key 或支付凭据**；敏感输入必须走 URL 模式绕开模型与 Client 日志 |

## 写出生产级 Tool 契约

在 MCP 中，一个合格的工具定义不是随手写两行注释，而是面向机器与模型的双重契约：

- **`name`**：稳定唯一标识，建议 1–128 位 ASCII 字母、数字、`_`、`-`、`.`；在 `2026-07-28` 中，它还会直接出现在 HTTP Header `Mcp-Name` 中供网关路由与审计。
- **`description`**：写清“做什么、何时用、关键副作用与前置边界”。不要写成“万能数据库工具”，而要写成“按订单 ID 查询只读订单状态；不返回支付卡号，也不执行退款”。
- **`inputSchema`**：严格 JSON Schema 对象，显式列出 `required`、枚举值、长度/数值上下界以及 `"additionalProperties": false`（防止模型幻觉出未定义字段悄悄扩大能力面）。
- **`outputSchema` + `structuredContent`**：如果你希望下游代码可靠消费工具结果，不要让模型去正则抠自然语言文本！声明 `outputSchema` 后，Server 返回的 `structuredContent` 必须通过严格 Schema 校验，同时在 `content` 文本块中保留可读摘要以兼容旧客户端。

### 生产级 Tool 定义与 `ttlMs` 缓存响应示例

在 `2026-07-28` 中，`tools/list`、`resources/list` 和 `prompts/list` 支持返回 `ttlMs` 字段，告知客户端与网关这份目录快照可以安全缓存多久。在无状态架构下，这能避免每一轮对话都对后端集群发起一次发现风暴：

```json
{
  "jsonrpc": "2.0",
  "id": 42,
  "result": {
    "ttlMs": 300000,
    "tools": [
      {
        "name": "refund_order_preview",
        "description": "Compute a read-only refund quote for an order without charging or mutating state. Use before requesting human approval for refund_order_execute.",
        "inputSchema": {
          "type": "object",
          "properties": {
            "order_id": {
              "type": "string",
              "pattern": "^ORD-[0-9]{6,12}$"
            },
            "reason_code": {
              "type": "string",
              "enum": ["damaged", "duplicate_charge", "customer_cancelled"]
            }
          },
          "required": ["order_id", "reason_code"],
          "additionalProperties": false
        },
        "outputSchema": {
          "type": "object",
          "properties": {
            "order_id": { "type": "string" },
            "refundable_cents": { "type": "integer", "minimum": 0 },
            "currency": { "type": "string", "enum": ["USD", "CNY", "EUR"] },
            "requires_manager_approval": { "type": "boolean" }
          },
          "required": ["order_id", "refundable_cents", "currency", "requires_manager_approval"],
          "additionalProperties": false
        }
      }
    ]
  }
}
```

> [!tip] `ttlMs` 与审批指纹的配合
> 缓存列表能省下 90% 的发现往返，但千万别忘了：**缓存过期或工具列表变更时，必须按工具的 Schema 指纹而非仅凭工具名重做安全校验**。如果某次发布悄悄给同名工具加了一个高危参数，而 Host 仍沿用旧缓存直接放行，就会产生严重的契约漂移。

### 两层错误语义：别让业务失败把连接打断

MCP 将工具相关失败严格分成两层，客户端对它们的处理截然不同：

| 错误层次 | 触发场景 | 报文形态 | 正确处理策略 |
| --- | --- | --- | --- |
| **JSON-RPC 协议错误** | 未知方法（`-32601`）、消息信封损坏（`-32600`）、Schema 级非法参数（`-32602`）、Server 内部未捕获异常（`-32603`） | 顶层 `response.error` | 属于契约或系统缺陷：记录告警、中断当前步或降级，**不要指望模型反复瞎猜重试** |
| **Tool 执行错误** | 业务规则拒绝（如“订单已超过 30 天退款窗口”）、下游 API 临时超时、资源不存在 | `response.result` 内 `isError: true`，附带可操作说明的 `content` | 属于正常业务反馈：交给模型阅读后修正参数、换路径或向用户解释，**不要断开或重建 MCP 连接** |

下面用 Python 3.12+ 展示如何在 Server 端清晰分离这两类错误并强制校验输出契约：

```python
from dataclasses import dataclass
from typing import Any

@dataclass(frozen=True)
class ToolResponse:
    content: list[dict[str, Any]]
    structured_content: dict[str, Any] | None = None
    is_error: bool = False

class ProtocolParamError(ValueError):
    """映射为 JSON-RPC -32602 Invalid params。"""

def handle_refund_preview(arguments: dict[str, Any], order_repo: Any) -> ToolResponse:
    # 1. 严格契约边界检查：拒绝未知字段与非法类型 -> 协议错误
    allowed = {"order_id", "reason_code"}
    unknown = set(arguments.keys()) - allowed
    if unknown or not isinstance(arguments.get("order_id"), str):
        raise ProtocolParamError(f"Invalid parameters; unexpected keys: {sorted(unknown)}")

    reason = arguments.get("reason_code")
    if reason not in {"damaged", "duplicate_charge", "customer_cancelled"}:
        raise ProtocolParamError(f"Unsupported reason_code: {reason!r}")

    # 2. 业务执行检查：订单找不到或已过期 -> 工具执行错误 (isError: true)
    order = order_repo.find_by_id(arguments["order_id"])
    if order is None:
        return ToolResponse(
            is_error=True,
            content=[{
                "type": "text",
                "text": (
                    f"Order {arguments['order_id']} was not found. "
                    "Verify the ORD-prefixed ID with the user before retrying."
                ),
            }],
        )

    # 3. 构造同时满足 outputSchema 与人类可读摘要的响应
    quote = {
        "order_id": order.id,
        "refundable_cents": order.refundable_cents,
        "currency": order.currency,
        "requires_manager_approval": order.refundable_cents > 50_000,
    }
    return ToolResponse(
        content=[{
            "type": "text",
            "text": f"Refund preview for {order.id}: {order.refundable_cents / 100:.2f} {order.currency}.",
        }],
        structured_content=quote,
        is_error=False,
    )
```

### Resources、Pagination 与隐蔽的授权边界

设计 `Resources` 时，有四个在生产环境中反复踩坑的工程铁律：

1. **URI 是唯一身份，不是显示名称**：不要靠 `name: "Q3 Report"` 做去重或缓存，必须使用规范化 URI（例如 `kb://tenant-a/docs/q3-report.md`）。
2. **永远假设存在分页**：`resources/list`、`resources/templates/list` 和 `tools/list` 都可能返回不透明的 `nextCursor`；客户端不能假设单次拉全，更不能自行解析或拼接 `cursor` 内部字符串。
3. **字符串前缀不等于父子授权关系**：在 `2025-11-25` 的订阅场景里，收到 `notifications/resources/updated` 时，绝不能用 `uri.startswith(parent_uri)` 判定归属（比如 `file:///app/handbookish` 并不是 `file:///app/handbook` 的子资源），必须基于显式资源图或服务端对象模型判定。
4. **Resource 内容永远是不可信输入**：读回来的 Markdown、日志、工单正文可能夹带间接提示注入，Host 必须保留来源标签、做长度/MIME 预算控制，且不能让读取结果自动提升工具权限。

### 长任务与交互 UI 的 2026 分界线

- **不要把 10 分钟的任务伪装成同步 Tool**：如果操作需要长时间异步执行或中途等待人类输入，请采用正式扩展 **`io.modelcontextprotocol/tasks`**（详见 [[MCP/学习路线/07-前沿专题-扩展Apps与版本兼容|第 07 课]]），通过持久 Task ID 与 `tasks/get`、`tasks/update`、`tasks/cancel` 管理生命周期；同时注意它与 `2025-11-25` 实验性 Core Tasks 的 **wire 契约不兼容**，不能混用。
- **不要把复杂表格和表单硬塞进纯文本 Markdown**：当用户需要在对话内直接筛选图表或提交多字段表单时，采用 **`io.modelcontextprotocol/ui`（MCP Apps）** 返回 `ui://` 沙箱资源，并强制附带等价的文本/结构化降级输出。

## 工程权衡与常见误区

| 反模式 | 真实后果 | 正确做法 |
| --- | --- | --- |
| “瑞士军刀”超级 Tool（一个工具同时查数据、改库、发邮件） | 无法区分读/写权限，重试一次就多发一封邮件 | 按副作用拆分：`preview`（只读）与 `execute`（带幂等键和审批）分离 |
| `inputSchema` 只写 `{"type": "object"}` | 模型乱填字段名，调用端陷入无限报错循环 | 显式声明 `properties`、`required`、`enum` 与 `additionalProperties: false` |
| 用 Form Elicitation 问用户要 API Key | 凭据明文经过 Client 日志、内存甚至模型上下文 | 密钥、密码与第三方 OAuth 一律走 **URL Elicitation**（外部 HTTPS 页面） |
| 把 `roots` 当文件系统沙箱 | 路径里的 `../` 或符号链接轻松逃逸到 `/etc` 或 `.ssh` | `roots` 只是关注范围提示；Server 必须 `realpath` 规范化并配合 OS/容器隔离 |

## 自测题

1. 下面四个需求应该分别映射到哪类 MCP 原语或扩展：① 查询数据库只读表结构文档；② 删除一条生产消息队列订阅；③ 让用户选择“周报/故障复盘”写作框架；④ 向用户收集第三方 GitHub OAuth 授权？

<details>
<summary>查看参考答案与解析</summary>

1. **数据库只读表结构文档** → **Resource**（可按 URI 寻址、可配合 `ttlMs` 缓存、由 Host 按需注入上下文）；
2. **删除生产消息队列订阅** → **Tool**（带严格 `inputSchema`、幂等键与 Host 侧人工审批的高危写动作）；
3. **周报/故障复盘写作框架** → **Prompt**（团队沉淀的参数化交互模板，供用户显式选用）；
4. **第三方 GitHub OAuth 授权** → **URL Elicitation**（涉及敏感凭据与外部授权，严禁使用 Form Elicitation，必须通过外部 HTTPS 页面绕开 Client 与模型上下文）。

</details>

2. 为什么定义了 `outputSchema` 后，规范要求同时提供 `structuredContent` 和文本 `content`？

<details>
<summary>查看参考答案与解析</summary>

- `structuredContent` 面向确定性程序与支持结构化校验的新版 Client，保证字段类型、单位和枚举可被机器直接验证，无需脆弱的正则提取；
- 文本 `content` 面向尚不支持 `outputSchema` 的旧版 Client 或直接展示给模型/用户的降级路径。两者配合既保证了向前兼容，又守住了契约严谨性。

</details>

3. 下游工单系统返回“工单 #8821 已被同事锁定，无法修改”，MCP Server 应该返回 JSON-RPC `error (-32603)` 还是工具结果的 `isError: true`？为什么？

<details>
<summary>查看参考答案与解析</summary>

应该返回工具结果中的 **`isError: true`**，并在 `content` 中给出清晰、可操作的提示（如“工单 #8821 当前被锁定，请稍后再试或告知用户”）。
因为协议格式、方法名、参数 Schema 与 Server 运行本身完全合法，失败属于**业务领域事实**。返回 `isError: true` 能让模型理解原因并向用户合理汇报，而不会误导 Client 以为 MCP 连接或协议坏掉了而盲目断连重连。

</details>

4. `2026-07-28` 在 `tools/list` 中引入 `ttlMs` 后，客户端缓存工具列表带来哪些潜在风险？如何防范？

<details>
<summary>查看参考答案与解析</summary>

主要风险是**缓存窗口内的契约漂移或权限过期**：服务端可能已下线某工具、收紧了枚举参数，或管理员撤销了当前用户对某工具的访问权，但客户端仍在 TTL 内向模型展示旧 Schema。
防范手段包括：① 对工具审批绑定 **Schema 指纹**而非仅绑定工具名；② 收到服务端权限拒绝或 `-32602` 参数错误时主动失效本地列表缓存并重拉；③ `ttlMs` 仅缓存“目录元数据”，绝不缓存用户授权结论，每次调用仍由网关与 Server 实时鉴权。

</details>

## 下一步

进入 [[MCP/学习路线/03-生命周期能力协商与传输|生命周期、能力协商与传输]]，拆解 `2026-07-28` 无状态自描述请求、Header 路由与 `2025-11-25` 有状态 Streamable HTTP 的完整报文与传输细节。

## 参考资料

以下均为 MCP 第一方规范与协议原始资料，核验日期：`2026-12-04`。

- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [Server Tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- [Server Resources](https://modelcontextprotocol.io/specification/2025-11-25/server/resources)
- [Server Prompts](https://modelcontextprotocol.io/specification/2025-11-25/server/prompts)
- [Client Roots / Sampling / Elicitation](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation)
- [MCP Tasks Extension](https://modelcontextprotocol.io/extensions/tasks/overview)
- [MCP Apps Overview](https://modelcontextprotocol.io/extensions/apps/overview)
