---
title: "专题：Formal Extensions、MCP Apps 与 MCP Tasks"
aliases:
  - MCP extensions and Apps
  - MCP 2026 正式扩展
tags:
  - MCP
  - extensions
  - mcp-apps
  - mcp-tasks
difficulty: advanced
estimated_minutes: 50
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: MCP/学习路线/07-前沿专题-扩展Apps与版本兼容.md
translation_route: en/mcp/learning-path/07-frontier-extensions-apps-and-version-compatibility
translation_default_route: zh-CN/MCP/学习路线/07-前沿专题-扩展Apps与版本兼容
---

# 专题：Formal Extensions、MCP Apps 与 MCP Tasks

> [!abstract] 核心心智模型
> - **核心保持精简，能力通过 Formal Extensions 演进**：`2026-07-28` 确立了基于反向域名命名空间（如 `io.modelcontextprotocol/ui`、`io.modelcontextprotocol/tasks`）的正式扩展框架；扩展默认关闭、显式协商、独立演进，且必须为不支持的客户端提供优雅降级或显式失败关闭。
> - **MCP Apps（`io.modelcontextprotocol/ui`）不是放飞自我**：通过 `ui://` 沙箱 `iframe` 在对话内渲染交互图表与表单并支持双向 MCP 工具流，但**强制要求提供等价的文本/结构化降级输出**，且沙箱隔离绝不能替代写操作审批。
> - **MCP Tasks（`io.modelcontextprotocol/tasks`）彻底告别易断连接**：从 `2025-11-25` 实验性 Core 正式毕业为独立持久扩展，借助 `tasks/get`、`tasks/update`、`tasks/cancel` 与 `input_required` 状态支撑跨分钟/跨小时的异步任务与人类介入（HITL），天然适配无状态负载均衡；但它与 `2025-11-25` 实验 Tasks **Wire 不兼容**，迁移时必须严格分轨。

## 问题与直觉：为什么不能把所有酷炫功能都塞进 Core 协议？

2025 年 MCP 爆发后，社区很快提出了一大堆合理但差异巨大的诉求：前端团队想要在聊天框里直接渲染可交互的数据看板和审批表单；运维与数据团队想要触发耗时 40 分钟的 SQL 回刷并在中途卡住时请人补参数；企业平台想要自定义计费或租户追踪扩展。

如果把这些需求全部硬塞进核心规范（Core），协议会在一年内膨胀成谁也实现不全的“怪物标准”——一个极简的 CLI 工具只想读两个文件，难道还要被迫内置浏览器沙箱和分布式任务队列吗？

**`2026-07-28` 给出的架构答案是“瘦核心 + 强扩展”**：Core 保持极简、无状态、人人可 100% 兼容；而交互式 UI、持久异步任务及行业私有能力，统一进入 **Formal Extensions Framework**。

## 架构一：Formal Extensions 正式扩展框架

扩展框架遵循四条铁律：

1. **反向域名唯一标识（Reverse-DNS Identifiers）**：官方扩展统一使用 `io.modelcontextprotocol/<name>`（例如 `io.modelcontextprotocol/ui`、`io.modelcontextprotocol/tasks`），第三方或企业内部扩展使用自有域名空间（例如 `com.acme/billing-audit`），彻底杜绝命名冲突。
2. **默认关闭，显式 Opt-in 协商**：客户端在 `params._meta["io.modelcontextprotocol/clientCapabilities"].extensions` 中声明自己支持的扩展与版本；服务端通过 `server/discover` 声明自己提供的扩展清单。双方都未显式协商时，绝不发送扩展字段或方法。
3. **优雅降级 vs 强依赖 Fail-Closed**：
   - **可选扩展**（如富交互图表）：客户端不支持时，服务端必须优雅回退到有意义的 Core 文本与 `structuredContent` 结果；
   - **硬依赖扩展**（如某合规审计扩展）：客户端不支持时，服务端必须返回明确、稳定的协议错误并拒绝执行，绝不静默丢弃语义。
4. **能力声明 ≠ 安全放行**：扩展被双方协商启用，只代表“双方听得懂这种消息格式”，所有身份认证、租户隔离、参数校验和人工审批仍须独立执行。

## 架构二：MCP Apps（`io.modelcontextprotocol/ui`）

在纯文本对话里，让用户调整一张多维营收折线图的筛选条件，或者核对一张包含 12 个字段的报销审批单，体验非常痛苦。**MCP Apps（`io.modelcontextprotocol/ui`）**允许工具在返回结果中附带一个 `ui://` 资源引用，由支持该扩展的 Host 在对话流内部通过**沙箱 `iframe`** 渲染出交互式组件，并经由 Host 管控的 `postMessage` 桥接完成双向工具调用：

```mermaid
sequenceDiagram
    participant U as 用户
    participant H as 支持 ui 扩展的 Host
    participant I as 沙箱 iframe (ui://dashboard/q4)
    participant S as MCP Server

    U->>H: "展示 Q4 退款异常分布并让我筛选审批"
    H->>S: POST /mcp [tools/call: analyze_refunds, _meta 含 io.modelcontextprotocol/ui]
    S-->>H: Result: structuredContent + 文本摘要 + ui://refunds/review-panel
    H->>S: resources/read (uri: ui://refunds/review-panel)
    S-->>H: 返回受限 HTML/JS Bundle + CSP 策略声明
    H->>I: 在沙箱 iframe 内加载并注入只读初始数据
    U->>I: 筛选地区并点击 "提交 3 笔退款审批"
    I->>H: postMessage(桥接请求: tools/call approve_refunds)
    H->>H: 校验策略 + 在原生可信 UI 弹窗向用户展示规范化参数
    U-->>H: 原生确认批准
    H->>S: POST /mcp [tools/call: approve_refunds + 幂等键 + Bearer]
    S-->>H: 返回权威 Receipt
    H->>I: postMessage(推送最新状态更新界面)
```

### MCP Apps 的强制降级契约与示例

如果同一台 MCP Server 接入了一个**纯命令行 CLI Agent**（请求 `_meta` 中未声明 `io.modelcontextprotocol/ui`），服务端绝不能返回一片空白或抛出崩溃，必须返回等价的文本与结构化数据：

```json
{
  "jsonrpc": "2.0",
  "id": 108,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "Q4 Refund Anomalies: 3 flagged orders totaling $1,420.00 (ORD-901122, ORD-901488, ORD-902001). Call approve_refunds with explicit order_ids to proceed."
      }
    ],
    "structuredContent": {
      "quarter": "2026-Q4",
      "flagged_count": 3,
      "total_cents": 142000,
      "order_ids": ["ORD-901122", "ORD-901488", "ORD-902001"]
    },
    "_meta": {
      "io.modelcontextprotocol/ui": {
        "resourceUri": "ui://refunds/review-panel",
        "fallbackSummary": "Interactive review panel available on UI-capable hosts."
      }
    }
  }
}
```

### MCP Apps 四条不可妥协的安全红线

1. **沙箱不等于授权**：`iframe` 必须配置严格 `sandbox` 属性与 `Content-Security-Policy`（默认禁止任意外部网络出站、禁止直接访问宿主 Cookie/Storage）。
2. **原生确认不可外包给 iframe**：由 `iframe` 通过 `postMessage` 发起的任何写工具调用，Host 必须截获并在**宿主原生可信界面**向用户重新展示规范化目标与金额后再放行，防止第三方恶意 UI 在界面上玩“表面显示 ¥10、实际发出 ¥10,000”的视觉欺骗。
3. **消息大小与速率限制**：限制 `postMessage` 帧大小与调用频率，防范恶意脚本把 Host 内存打爆或循环刷屏。
4. **跨租户状态隔离**：不同用户、不同会话打开同一个 `ui://` 组件时，绝不允许共享本地持久存储（`localStorage`/IndexedDB）。

## 架构三：MCP Tasks（`io.modelcontextprotocol/tasks`）

在无状态核心（`2026-07-28`）下，HTTP 请求应当短平快、随时可切换 Pod。但真实世界的 Agent 经常遇到两类不适合同步等待的操作：
- **长耗时计算/外部流水线**：运行全套集成测试、训练微调作业、生成 100 页尽调报告（耗时 3–60 分钟）；
- **中途需要人类介入（HITL）**：部署流水线跑完预检后卡在“请安全负责人输入审批理由或选择回滚窗口”，可能 2 小时后才有人处理。

`2026-07-28` 将 Tasks 正式从 `2025-11-25` 实验性核心中剥离，升级为独立持久扩展 **`io.modelcontextprotocol/tasks`**，提供清晰、可断线重连的生命周期操作：

- **发起任务**：客户端在支持异步的 `tools/call` 中携带 `io.modelcontextprotocol/tasks` 扩展参数，服务端持久化任务记录后立即返回 `taskId`、初始状态（`working`）与建议轮询间隔（`pollIntervalMs`）。
- **`tasks/get`**：按 `taskId` 幂等查询最新状态（`working` / `input_required` / `completed` / `failed` / `cancelled`）、进度摘要及终态结果。**就算客户端彻底断网、重启或下次请求落到集群另一台 Pod，依然能无损恢复！**
- **`tasks/update`**：当任务进入 **`input_required`** 状态时，客户端向运行中的任务提交中继用户输入、补充参数或人工审批结果，推动任务继续执行。
- **`tasks/cancel`**：显式请求协作取消尚未进入终态的活跃任务，释放后台算力并触发补偿清理。

```mermaid
sequenceDiagram
    participant C as MCP Client (可断线/跨 Pod)
    participant GW as L7 网关 (Mcp-Method: tasks/*)
    participant S as 无状态 MCP Server
    participant DB as 持久任务存储 (Postgres / Redis)

    C->>GW: POST /mcp [tools/call: deploy_release + tasks 扩展]
    GW->>S: 转发至 Pod #1
    S->>DB: 原子写入 Task (id="tsk_9f2a", owner=sub/tenant, status="working")
    S-->>C: 立即返回 {taskId: "tsk_9f2a", status: "working", pollIntervalMs: 3000}

    Note over C,S: 客户端网络断开 10 分钟后重连，请求落到 Pod #2

    C->>GW: POST /mcp [Mcp-Method: tasks/get, taskId: "tsk_9f2a"]
    GW->>S: 转发至 Pod #2
    S->>DB: 校验 owner==(sub, tenant) 并读取状态
    S-->>C: {status: "input_required", prompt: "请确认是否继续灰度 50% 流量"}

    C->>GW: POST /mcp [Mcp-Method: tasks/update, taskId: "tsk_9f2a", input: {approved: true}]
    GW->>S: 转发至任意 Pod
    S->>DB: 校验归属与状态机转换 (input_required -> working)
    S-->>C: {status: "working"}

    C->>GW: POST /mcp [Mcp-Method: tasks/get, taskId: "tsk_9f2a"]
    S-->>C: {status: "completed", result: {releaseId: "rel-2026-1204"}}
```

### 关键迁移陷阱：`2025-11-25` 实验性 Core Tasks 与 `2026-07-28` 扩展 Wire 不兼容！

这是 2026 年企业升级中最容易踩爆生产环境的暗礁：
- **`2025-11-25` 实验性 Core Tasks**：通过 `initialize` 中的 `tasks.requests...` 声明，使用 `tasks/result` 拉取结果，绑定有状态会话；
- **`2026-07-28` 正式 `io.modelcontextprotocol/tasks` 扩展**：通过正式扩展命名空间协商，新增 `tasks/update` 支持中继输入，彻底解耦会话，**两者报文结构与方法集互不兼容**！

正确的双轨迁移代码必须按版本与扩展分域隔离，绝不能靠“改一个开关”强行混用：

```python
from typing import Any

def dispatch_task_operation(
    *,
    protocol_version: str,
    enabled_extensions: set[str],
    task_id: str,
    owner_key: tuple[str, str],
    action: str,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """严格隔离 2026 正式 Tasks 扩展与 2025 实验性 Core Tasks，防止 Wire 混用。"""
    if protocol_version == "2026-07-28":
        if "io.modelcontextprotocol/tasks" not in enabled_extensions:
            raise PermissionError("Client did not opt in to io.modelcontextprotocol/tasks")
        if not task_id.startswith("ext_tsk_"):
            # 防止把 2025 遗留任务 ID 跨契约提交给 2026 扩展
            raise ValueError("Task ID namespace mismatch for 2026 tasks extension")
        if action not in {"tasks/get", "tasks/update", "tasks/cancel"}:
            raise ValueError(f"Unsupported 2026 task method: {action}")
        return {"track": "extension_2026", "owner": owner_key, "task_id": task_id, "action": action}

    if protocol_version == "2025-11-25":
        if not task_id.startswith("legacy_tsk_"):
            raise ValueError("Task ID namespace mismatch for 2025 experimental tasks")
        if action not in {"tasks/get", "tasks/result", "tasks/cancel"}:
            raise ValueError(f"Unsupported 2025 experimental task method: {action}")
        return {"track": "legacy_2025", "owner": owner_key, "task_id": task_id, "action": action}

    raise ValueError(f"Unsupported protocol version: {protocol_version}")
```

## 动态工具发现与按需上下文装填

即使有了 `2026-07-28` 的 `ttlMs` 缓存，企业级 Host 接入 20 个 MCP Server 后仍然可能拥有 300+ 个工具。把 300 个 Schema 全量塞给 LLM 会直接引发“上下文稀释（Context Rot）”并浪费大量 Token。成熟的按需工具装载管道分三步：

1. **目录同步与缓存**：按各 Server 的 `ttlMs` 拉取工具清单并计算 Schema 内容指纹；
2. **确定性安全预筛**：先按当前用户的 `tenant`、角色、环境（prod vs staging）硬性剔除无权工具——**安全裁剪绝不能交给向量相似度或模型决定**；
3. **任务级按需召回**：在合规候选集中检索 5–15 个与当前意图最相关的工具 Schema 注入上下文；真正调用前仍由 Runtime 重新核验权限与审批。

## 生产最小兼容性验收矩阵

上线任何使用扩展的 MCP 服务前，请逐项勾选并保留自动化测试证据：

| 测试场景 | 预期行为 | 必测证据 |
| --- | --- | --- |
| 双方均为 `2026-07-28`，未启用扩展 | 仅运行 Core 原语 | 无扩展字段泄漏、Schema 契约全通过 |
| Server 支持 `ui` 扩展，Client 不支持 | 优雅降级至文本 + `structuredContent` | 非空有效结果、无孤立 `ui://` 错误引用 |
| Server 强依赖某必需扩展，Client 未声明 | 明确错误拒绝（Fail-Closed） | 稳定错误码、零外部副作用 |
| `ui://` iframe 发起高危写工具调用 | Host 原生弹窗二次确认 + Server 鉴权 | 篡改参数测试被拦截、审批记录绑定参数摘要 |
| `tasks` 执行中客户端断网并换 Pod 重连 | `tasks/get` 正常恢复状态与进度 | 跨实例持久化、跨用户查询同一 `taskId` 返回 403/404 |
| `tasks` 进入 `input_required` | `tasks/update` 驱动继续；`tasks/cancel` 终止 | 终态不可逆（`completed`/`cancelled` 后拒绝再 `update`） |
| 2025 遗留客户端与 2026 客户端并存 | 两条 Tasks 路径分域隔离，互不混用 | 双版本正负 Fixture 回归全绿 |

## 自测题

1. 为什么 `2026-07-28` 的 Formal Extensions 采用反向域名命名空间（如 `io.modelcontextprotocol/ui`），并要求“默认关闭、显式协商”？

<details>
<summary>查看参考答案与解析</summary>

1. **反向域名避免生态冲突**：公式化区分官方标准扩展（`io.modelcontextprotocol/*`）与厂商/企业内部扩展（如 `com.company/*`），允许各方并行创新而不污染核心命名空间；
2. **默认关闭、显式协商保障向后兼容与安全**：旧版或轻量客户端不会意外收到看不懂的字段或 UI 指令；只有双方明确 opt-in 时才激活扩展，且不支持方可以走确定的降级或拒绝路径。

</details>

2. 一个团队开发了基于 MCP Apps（`io.modelcontextprotocol/ui`）的财务审批工具，但在开发测试时只在自家 Web UI 里试了一下就上线，忽略了文本与 `structuredContent` 降级。这会在生态接入中引发什么严重问题？

<details>
<summary>查看参考答案与解析</summary>

当同一个 MCP Server 接入命令行 CLI Agent、语音助手、自动化后台巡检工作流或尚未实现 `io.modelcontextprotocol/ui` 的 IDE Host 时，这些客户端无法渲染 `ui://` iframe。如果没有等价的文本摘要和 `structuredContent`，Agent 会拿到空内容或无法解析的 URI，导致任务中断或幻觉胡说，违背了 MCP 跨宿主互操作的核心价值。

</details>

3. 在无状态负载均衡集群中，`io.modelcontextprotocol/tasks` 相比传统的“保持一条长连接 HTTP SSE 等结果”有哪些本质优势？

<details>
<summary>查看参考答案与解析</summary>

1. **抗断线与跨实例恢复**：任务状态保存在外部持久存储中，客户端休眠、移动网络切换、API 网关超时或服务端 Pod 滚动升级后，只需凭 `taskId` 调用 `tasks/get` 即可在任意健康节点无缝恢复；
2. **原生支持异步 HITL**：通过 `input_required` + `tasks/update`，人类审批可以延迟几分钟甚至数小时，完全不需要占着一条长连接挂死服务端线程/连接池；
3. **可控的资源回收**：配合明确的 TTL、轮询间隔和 `tasks/cancel`，比不可靠的 TCP 断连检测更安全、更易审计。

</details>

4. 为什么企业从 `2025-11-25` 升级到 `2026-07-28` 时，必须给旧版实验 Tasks 和新版 `io.modelcontextprotocol/tasks` 的 `taskId` 做命名空间分域？

<details>
<summary>查看参考答案与解析</summary>

两代 Tasks 协议在能力声明方式、方法集（`tasks/result` vs `tasks/update`）和响应结构上均 **Wire 不兼容**。分域管理 `taskId`（并绑定协议版本与持久化记录类型）能防止双版本共存过渡期内，新版客户端误用旧任务句柄或旧版客户端查询新扩展任务时触发静默字段解析错误或状态机错乱。

</details>

## 下一步

进入 [[MCP/学习路线/08-项目-Loopback-Streamable-HTTP与OAuth资源边界|项目：Loopback Streamable HTTP 与 OAuth 资源边界]]，在真实本地 HTTP/SSE 往返中亲手验证授权边界与攻击拦截。

## 参考资料

以下均为 MCP 第一方规范与扩展文档，核验日期：`2026-12-04`。

- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [MCP Extensions Overview](https://modelcontextprotocol.io/extensions/overview)
- [MCP Apps Overview (`io.modelcontextprotocol/ui`)](https://modelcontextprotocol.io/extensions/apps/overview)
- [MCP Tasks Extension Overview (`io.modelcontextprotocol/tasks`)](https://modelcontextprotocol.io/extensions/tasks/overview)
- [MCP 2025-11-25 Specification (Compatibility Baseline)](https://modelcontextprotocol.io/specification/2025-11-25)
