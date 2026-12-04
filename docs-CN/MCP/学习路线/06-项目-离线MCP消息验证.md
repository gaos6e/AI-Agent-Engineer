---
title: "项目：离线 MCP 消息验证"
aliases:
  - MCP offline validation project
  - MCP 教学协议验证器
tags:
  - MCP
  - project
  - testing
difficulty: intermediate
estimated_minutes: 90
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
execution_verified: 2026-12-04
lang: zh-CN
translation_key: MCP/学习路线/06-项目-离线MCP消息验证.md
translation_route: en/mcp/learning-path/06-project-offline-mcp-message-validation
translation_default_route: zh-CN/MCP/学习路线/06-项目-离线MCP消息验证
---

# 项目：离线 MCP 消息验证

> [!abstract] 核心心智模型
> - **把协议规则变成可执行回归门禁**：不依赖网络、密钥或外部 SDK，仅用 Python 3 标准库即可对 JSON-RPC 信封、握手状态机、双向能力门禁、工具/资源契约与撤销失效执行 54 个正负场景与 108 项确定性回归测试。
> - **明确版本与契约边界**：本项目实现的是 **`2025-11-25` 有状态兼容子集**（`offline-mcp-teaching-profile-v2`），用于夯实协议状态机功底与守护存量兼容；文末清晰给出向 **`2026-07-28` 无状态核心与正式扩展** 演进的验证器改造清单。
> - **Wire 报文与控制面快照严格分离**：测试 Fixture 中的 `transport_context` 与 `authorization_revision` 模拟上游 HTTP/OAuth 验签后的可信身份快照，绝不能复制进真实 MCP JSON-RPC 消息体。

## 问题与直觉：为什么需要一个“零网络”的协议状态机验证器？

很多团队写完 MCP Server 后，测试方式就是打开 IDE 手动点两下“能跑通就行”。这种测试一遇到重构或 SDK 升级就会全面失守：方向反了的反向请求（`client_to_server` 发 `roots/list`）、缺失子能力（未声明 `sampling.tools` 却带工具采样）、重复未结清 Request ID、或者权限撤销后仍继续投递的资源更新通知，全部会被放进生产环境。

本实战项目把最核心的协议不变量抽离成纯确定性的离线状态机与数据驱动 Fixture，让你在 0.2 秒内跑完 54 个典型正负案例（16 个正向通过、38 个负向按预期拒绝）和 108 个单元测试，亲眼看清每一条协议边界是如何“失败关闭（Fail-Closed）”的。

> [!warning] 能力边界与版本声明
> 1. **教学子集，非官方 Conformance Suite**：本验证器（`offline-mcp-teaching-profile-v2`）刻意在重复 Key、未知字段、URI/Base64 校验和 64 KiB 载荷预算上比通用 JSON-RPC 更严格，只覆盖 `2025-11-25` 课程子集。
> 2. **Wire 与控制面隔离**：`transport_context`、`authorization_revision` 和 `control_event` 仅是测试框架的控制面元数据，模拟上游 HTTP 网关完成 JWT 验签后的结果，不是 MCP 报文规范字段。
> 3. **真实 HTTP 边界在下一实战**：本项目不含网络传输、SSE framing 或真实 401/403 响应——这些由 [[MCP/学习路线/08-项目-Loopback-Streamable-HTTP与OAuth资源边界|第 08 课 Loopback Streamable HTTP 项目]] 独立补齐。

## 架构与验证流水线

```mermaid
flowchart LR
    F["mcp-cases.json (54 正负场景)"] --> J["1. 严格 JSON 解码 (<=2MB / 深度<=64 / 拒重复 Key 与 NaN)"]
    J --> E["2. JSON-RPC 信封校验 (方向 + ID 类型/值关联)"]
    E --> SM["3. 2025-11-25 初始化状态机 (new -> init_resp -> initialized -> ready)"]
    SM --> CAP["4. 双向 Capability & Sub-Capability 门禁"]
    CAP --> AUTH["5. Wire 外授权快照 (aud/resource/tenant/scope/revision)"]
    AUTH --> CON["6. Tool/Resource/Root/Sampling/Elicitation/Tasks 契约校验"]
    CON --> OUT["汇总报告: 16 passed + 38 expected_failures = ok"]
```

### 核心项目文件

| 文件 | 作用 |
| --- | --- |
| [[MCP/examples/validate_mcp_messages.py\|validate_mcp_messages.py]] | 严格 JSON 解码器、初始化状态机、双向 Capability 门禁、资源/工具契约与 CLI 入口 |
| [[MCP/examples/mcp-cases.json\|mcp-cases.json]] | 54 个覆盖正负边界的数据驱动场景（无网络地址与真实密钥） |
| [[MCP/examples/test_validate_mcp_messages.py\|test_validate_mcp_messages.py]] | 108 个单元测试与数据驱动回归用例 |

## 运行与验收（Bash & PowerShell）

以下命令均从仓库根目录出发，指向真实示例目录 `content/example-resources/zh-CN/MCP`：

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/zh-CN/MCP"
python3 -B examples/validate_mcp_messages.py
python3 -B examples/test_validate_mcp_messages.py
python3 -B -O examples/test_validate_mcp_messages.py
python3 -B -W error examples/test_validate_mcp_messages.py
python3 -B -O -W error examples/test_validate_mcp_messages.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/zh-CN/MCP"
python -B .\examples\validate_mcp_messages.py
python -B .\examples\test_validate_mcp_messages.py
python -B -O .\examples\test_validate_mcp_messages.py
python -B -W error .\examples\test_validate_mcp_messages.py
python -B -O -W error .\examples\test_validate_mcp_messages.py
Pop-Location
```

> [!tip] 为什么要分别用 `-B`、`-O`、`-W error` 运行？
> - `-B`：禁止写入 `__pycache__`，保持工作区洁净；
> - `-O`：启用优化模式剥离所有裸 `assert`——如果测试在 `-O` 下失败，说明代码错误地用 `assert` 承担了生产安全门禁（生产校验必须抛显式异常！）；
> - `-W error`：把任何 Python 警告提升为硬失败，提前暴露废弃 API 或资源泄漏。

预期 CLI 摘要核心字段如下（`expected_failures: 38` 表示 38 个负向攻击/违规场景均按预期被拒绝）：

```json
{
  "status": "ok",
  "profile": "offline-mcp-teaching-profile-v2",
  "protocol_version": "2025-11-25",
  "case_count": 54,
  "passed": 16,
  "expected_failures": 38
}
```

且 `test_validate_mcp_messages.py` 在四种解释器模式下均输出 `Ran 108 tests ... OK`。

## 实现走读：八条关键协议门禁

### 1. 严格 JSON 解析防解析歧义

Python 标准库默认 `json.loads()` 会静默覆盖重复 Key（如 `{"role":"user","role":"admin"}`）并接受非标准 `NaN`/`Infinity`。验证器在解码前即按“上限 + 1 字节”限制文件大小为 2 MiB、限制嵌套深度为 64 层，并拒绝重复键与非有限浮点，防止不同解析器对同一条报文读出截然不同的安全含义。

### 2. 双向 Request ID 与原子状态消费

每个测试步骤都明确标注了方向（`client_to_server` 或 `server_to_client`）：

```json
{
  "direction": "server_to_client",
  "message": {
    "jsonrpc": "2.0",
    "id": 10,
    "method": "roots/list"
  }
}
```

验证器按 `(direction, type(id), id)` 追踪未结清请求：整数 `5` 与字符串 `"5"` 互不等价，布尔值 `true` 被显式拒绝，两端可各自并发使用 `id: 5`，同一发送方不得复用仍在途的 ID。更关键的是：**成功 Response 必须先通过对应方法的 Schema 校验，再原子弹出 Pending Request**，防止一条畸形响应把待匹配队列破坏掉。

### 3. `2025-11-25` 握手状态机与双向 Capability 门禁

状态机严格按 `new → waiting_for_initialize_response → waiting_for_initialized_notification → ready` 推进。进入 `ready` 后，验证器逐项拦截越权或越界请求：
- Server 未声明 `tools`，Client 仍调用 `tools/list`；
- Client 未声明 `sampling.tools` 子能力，Server 发送带工具的采样请求；
- Client 未声明 `elicitation.url`，Server 发送 URL Elicitation；
- Server 未声明 `tasks.requests.tools.call`，Client 发起任务化工具调用。

### 4. Resources 订阅状态机与显式资源图

验证器完整覆盖 5 个稳定 Resources 方法（`resources/list`、`resources/templates/list`、`resources/read`、`resources/subscribe`、`resources/unsubscribe`），并坚持三条工程原则：
- **订阅生效看成功 Response，不看 Request 发出**：`subscribe` 失败不建立订阅，`unsubscribe` 失败不提前删除旧订阅；
- **显式父子资源图**：`notifications/resources/updated` 只能命中已订阅 URI 或策略图明确定义的 Child URI，绝不把前缀相似的 `handbookish` 误判为 `handbook` 的子资源；
- **64 KiB 共享内容预算与最多 64 个 Content Items**：防止攻击者把大载荷拆成数百个小分片绕过单块上限。

### 5. Wire 外授权修订切换与瞬间清空订阅

每个资源步骤都会核验 `transport_context`：Token 必须 Active、Audience 与 RFC 8707 `resource` 必须精确匹配当前 Server、主体与租户绑定一致、Scope 满足当前方法、且 `authorization_revision` 等于最新修订号。一旦发生修订切换（例如权限撤销切至 `authz-v2`），验证器**立即清空全部活跃订阅**，所有旧修订的在途请求和通知全部 Fail-Closed。

### 6. Tool 契约、Elicitation 秘密过滤与实验性 Tasks

- **Tool**：校验必填、类型、枚举、`minLength` 与禁止未知字段；声明 `outputSchema` 时强制校验 `structuredContent`；`isError: true` 允许返回可操作错误文本而不破坏连接。
- **Elicitation**：Form 模式主动拒绝 `api_key`、`password`、`token` 等常见秘密字段；URL 模式在本教学 Profile 中要求绝对 `https://` URL。
- **Tasks（`2025-11-25` 实验子集）**：同时校验会话 Capability 与工具级 `execution.taskSupport`（`forbidden`/`optional`/`required`），区分 `CreateTaskResult` 与普通同步结果。

## 面向 `2026-07-28` 的验证器升级蓝图

如果你要把这套离线验证思路应用到新建的 `2026-07-28` 无状态 MCP 服务，只需做五项清晰演进：

| 维度 | 本项目 (`2025-11-25` 兼容基线) | 升级至 `2026-07-28` 验证器的改造点 |
| --- | --- | --- |
| 生命周期 | 强校验 3 步 `initialize` 状态机 | 改为无状态单请求校验：核验 `params._meta["io.modelcontextprotocol/protocolVersion"] == "2026-07-28"` 与可选 `server/discover` |
| 网关头校验 | 无独立方法/名称头 | 在控制面增加 HTTP Header `Mcp-Method`/`Mcp-Name`，并新增负向用例拦截 **Header/Body Desync** |
| 目录缓存 | 仅校验分页 `nextCursor` | 增加 `ttlMs` 合法范围校验（非负整数）及缓存过期后的 Schema 指纹重验 |
| Tasks 契约 | 验证 `2025-11-25` 实验性 Core Tasks 形状 | 切换为正式扩展 `io.modelcontextprotocol/tasks`，覆盖 `tasks/get`、`tasks/update`、`tasks/cancel` 与 `input_required` 状态机 |
| MCP Apps | 未包含 | 增加 `io.modelcontextprotocol/ui` 协商、合法 `ui://` 资源引用及非 UI 客户端的强制文本/结构化降级测试 |

## 动手实验：用突变测试验证门禁真的在工作

切记在临时副本上修改 `mcp-cases.json`（不要破坏原件），每次只改一处、先写下预测结果再运行验证器：

1. 把合法 `roots/list` 场景的 `direction` 改成 `client_to_server`；
2. 删去 Client 能力里的 `sampling.tools`，保留带工具的采样请求；
3. 给一条 `notifications/tools/list_changed` 强行加上 `"id": 99`；
4. 把工具返回的 `structuredContent` 删掉，只留纯文本 `content`；
5. 在 Form Elicitation 的 Schema 里塞入一个 `api_key` 字段；
6. 在 `subscribe` 成功后将控制面切换为 `authz-v2`，观察旧修订通知如何被直接阻断。

## 自测题

1. 为什么 CLI 汇总 JSON 中的 `"expected_failures": 38` 代表测试**通过**，而不是有 38 个 Bug？

<details>
<summary>查看参考答案与解析</summary>

安全与协议契约测试必须包含大量**负向测试用例**（例如越权、方向错误、缺失子能力、重复 ID、过期授权修订、非法字段）。只有当验证器准确拒绝这 38 个违规输入并给出预期错误原因时，才证明安全门禁真正生效；如果其中任何一个被错误放行，验证器反而会报错失败。

</details>

2. 为什么不能用一个全局的 `pending_ids = set()` 来追踪整个 MCP 连接上所有未结清的 Request ID？

<details>
<summary>查看参考答案与解析</summary>

原因有二：① MCP 是双向协议，Client 和 Server 各自维护独立的请求 ID 空间，Client 发出的 `id: 5` 与 Server 同时发出的 `id: 5` 并不冲突，必须加上方向维度；② JSON 中整数 `5` 和字符串 `"5"` 是不同类型，且 Python 中 `True == 1`、`hash(True) == hash(1)`，如果直接放进普通 `set()` 会把布尔值和整数混为一谈。因此必须按 `(direction, type(id), id)` 严格区分。

</details>

3. 为什么验证器拒绝了 Form Elicitation 中名为 `api_key` 的字段，却依然不能声称“已经彻底保证了 Elicitation 安全”？

<details>
<summary>查看参考答案与解析</summary>

基于字段名的关键字黑名单很容易被绕过（例如恶意 Server 把字段命名为 `access_code` 或 `secret_note`，并在描述里诱导用户粘贴密码）。真正的安全需要多层配合：规范层面的秘密边界禁令、客户端 UI 明确标注请求来源与风险提醒、URL Mode 的域名展示与防钓鱼校验、以及对第三方 Server 的来源审计。

</details>

4. 为什么在 `subscribe` 请求发出去之后，不能立刻在本地把该 URI 标记为“已订阅”并接受后续的 `notifications/resources/updated`？

<details>
<summary>查看参考答案与解析</summary>

`resources/subscribe` 是一个需要服务端鉴权和资源检查的 Request，服务端完全可能因为权限不足、URI 不存在或配额已满返回错误。只有在收到服务端对应的**成功 Response** 之后，订阅关系才正式建立；同理，收到失败的 `unsubscribe` 响应时也不能提前清除本地记录，必须等待确定结果。

</details>

## 下一步

继续完成 [[MCP/学习路线/07-前沿专题-扩展Apps与版本兼容|第 07 课：Formal Extensions、MCP Apps 与 MCP Tasks]]，深入掌握 `2026-07-28` 正式扩展体系；随后通过 [[MCP/学习路线/08-项目-Loopback-Streamable-HTTP与OAuth资源边界|第 08 课 Loopback HTTP 项目]] 补齐真实 HTTP/SSE 与 OAuth 资源边界实战证据。完成本课程后，推荐衔接 [[Agent核心/00-目录|Agent 核心运行时]]。

## 参考资料

以下均为第一方规范与底层标准，核验日期：`2026-12-04`。

- [MCP 2025-11-25 Lifecycle & Schema Reference](https://modelcontextprotocol.io/specification/2025-11-25/schema)
- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [Server Tools & Resources](https://modelcontextprotocol.io/specification/2025-11-25/server/resources)
- [Client Roots, Sampling & Elicitation](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation)
- [JSON-RPC 2.0 Specification](https://www.jsonrpc.org/specification)
