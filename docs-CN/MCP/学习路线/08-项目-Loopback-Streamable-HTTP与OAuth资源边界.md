---
title: "项目：Loopback Streamable HTTP 与 OAuth 资源边界"
aliases:
  - MCP Streamable HTTP loopback project
  - MCP HTTP OAuth 资源边界项目
tags:
  - MCP
  - Streamable-HTTP
  - OAuth
  - project
difficulty: advanced
estimated_minutes: 90
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
execution_verified: 2026-12-04
lang: zh-CN
translation_key: MCP/学习路线/08-项目-Loopback-Streamable-HTTP与OAuth资源边界.md
translation_route: en/mcp/learning-path/08-project-loopback-streamable-http-and-oauth-resource-boundaries
translation_default_route: zh-CN/MCP/学习路线/08-项目-Loopback-Streamable-HTTP与OAuth资源边界
---

# 项目：Loopback Streamable HTTP 与 OAuth 资源边界

> [!abstract] 核心心智模型
> - **真实 HTTP 往返补齐协议最后一块拼图**：在 `127.0.0.1` 上启动零依赖 Python HTTP Server/Client，真实验证单端点 POST/GET/DELETE、JSON 与 SSE 双路径、`Origin` 防护、`401`/`403` 挑战分离、RFC 8707 资源绑定与撤销瞬间失效。
> - **清晰划分兼容基线与 2026 演进**：本项目精确验证 **`2025-11-25` 有状态 Streamable HTTP** 的完整传输边界（8 次往返 `PASS`、4 类攻击 `BLOCK`、80 项测试全绿），同时明确哪些安全不变量在 **`2026-07-28` 无状态核心** 中保持不变（OAuth 受众、Origin、401/403、不泄密），哪些已升级（移除 `Mcp-Session-Id`，新增 `Mcp-Method`/`Mcp-Name` 头校验）。
> - **真实 HTTP ≠ 完整生产 OAuth**：本项目使用内存 `OfflineTokenPolicy` 和 `http://127.0.0.1` 模拟控制面，不包含真实授权服务器、PKCE、JWKS 验签或 HTTPS TLS，切勿将其误当作生产中间件直接部署。

## 问题与直觉：为什么仅跑通离线状态机还不够？

在第 06 课中，我们用纯内存状态机验证了 54 个 JSON-RPC 场景。但一旦走上网络，大量安全漏洞根本不在 JSON Body 里，而藏在 **HTTP 边界层**：

- 恶意网页借 DNS Rebinding 伪造 `Origin` 请求你本机的 MCP HTTP 服务；
- 客户端只发了 `Accept: application/json`，遇到服务端返回的 `text/event-stream` 直接卡死；
- 攻击者把 Token 拼在 URL Query 里试图套取代理日志，或者拿自己合法的 Token 去拼别人泄露的 `Mcp-Session-Id`；
- 服务端把“缺少 Scope（403）”和“无效 Token（401）”混为一谈，甚至在报错体里把 Bearer Token 或 Session ID 原样回显了出来！

本项目让你在零外网、零第三方依赖的 `127.0.0.1` 随机端口上，用真实 TCP/HTTP 套接字把这些边界全部压实。

> [!warning] 本项目的三重透明边界
> 1. **版本边界**：本实战实现 `2025-11-25` 有状态初始化模型（`loopback-streamable-http-teaching-profile-v1`）。当你迁移到 `2026-07-28` 无状态模式时，移除 `Mcp-Session-Id` 校验并新增 `Mcp-Method`/`Mcp-Name` 与 Body 的一致性门禁，但 OAuth 资源绑定、Origin 防护与无泄密错误规范**完全延续**。
> 2. **离线策略边界**：HTTP 往返、Header、状态码与 SSE 帧均真实发生，但 Token 校验来自内存 `OfflineTokenPolicy`，未实现真实授权服务器、授权码、PKCE、JWKS 验签或 Introspection。
> 3. **PRM 形状边界**：为保持离线零依赖，资源标识为 `http://127.0.0.1:<port>/mcp`；RFC 9728 要求生产资源使用 `https`，因此本项目只验证 Metadata 路径、字段与 Challenge 联动逻辑，不宣称 RFC 9728 合规。

## 架构与数据流

```mermaid
flowchart LR
    C["Loopback HTTP Client"] -->|"POST / GET / DELETE + Headers"| H["HTTP 入口层 (Path/Header 预算)"]
    C -->|"Public GET"| M["Loopback PRM 元数据形状"]
    H --> O["Origin 白名单 / Media Type / Size 门禁"]
    O --> P["OfflineTokenPolicy (iss/aud/RFC 8707/scope/revocation)"]
    P -->|"已验证主体快照 (sub, tenant, rev)"| S["Session 归属校验 + MCP 状态机子集"]
    S -->|"application/json (ping)"| C
    S -->|"text/event-stream (resources/list & GET SSE)"| C
    A["生产环境真实 OAuth Server / JWKS"] -. "生产部署时替换内存 Policy" .-> P
```

### 离线项目（第 06 课）与本项目（第 08 课）的分工

| 维度 | [[MCP/学习路线/06-项目-离线MCP消息验证\|第 06 课：离线消息验证]] | 第 08 课：Loopback HTTP 边界（本项目） |
| --- | --- | --- |
| 真实执行层 | 无网络；纯 Python 状态机 | `127.0.0.1` 真实 HTTP/1.1 套接字往返 |
| 核心验证重点 | 54 个多原语场景、双向 Capability、Resources 图、Tasks 子集 | POST/GET/DELETE、JSON/SSE、`Last-Event-ID`、Origin、401/403、PRM 形状、并发与撤销 |
| 明确不覆盖 | HTTP 帧、SSE、状态码、真实 Session Header | 完整 MCP 方法全集、真实外部 OAuth 签发/JWKS、官方 SDK 互操作 |

## 核心项目文件

| 文件 | 作用 |
| --- | --- |
| [[MCP/examples/streamable_http/loopback_mcp_http.py\|loopback_mcp_http.py]] | 纯标准库 HTTP Server/Client、离线 Token Policy、Session/SSE 状态与 `demo`/`attack` CLI |
| [[MCP/examples/streamable_http/test_loopback_mcp_http.py\|test_loopback_mcp_http.py]] | 80 个涵盖严格编解码、策略、HTTP 状态机、32 路并发、Unicode 主体与 CLI 的回归测试 |

## 运行与验收（Bash & PowerShell）

从仓库根目录进入真实示例目录 `content/example-resources/zh-CN/MCP`：

**Bash (macOS / Linux)**

```bash
cd "content/example-resources/zh-CN/MCP"
python3 -B examples/streamable_http/loopback_mcp_http.py demo
python3 -B examples/streamable_http/loopback_mcp_http.py attack
python3 -B examples/streamable_http/test_loopback_mcp_http.py
python3 -B -O examples/streamable_http/test_loopback_mcp_http.py
python3 -B -W error examples/streamable_http/test_loopback_mcp_http.py
python3 -B -O -W error examples/streamable_http/test_loopback_mcp_http.py
```

**PowerShell (Windows)**

```powershell
Push-Location -LiteralPath "content/example-resources/zh-CN/MCP"
python -B .\examples\streamable_http\loopback_mcp_http.py demo
python -B .\examples\streamable_http\loopback_mcp_http.py attack
python -B .\examples\streamable_http\test_loopback_mcp_http.py
python -B -O .\examples\streamable_http\test_loopback_mcp_http.py
python -B -W error .\examples\streamable_http\test_loopback_mcp_http.py
python -B -O -W error .\examples\streamable_http\test_loopback_mcp_http.py
Pop-Location
```

预期输出结果：
- `demo` 经过 8 次真实 Loopback HTTP 往返，输出：
  ```json
  {"http_round_trips": 8, "profile": "loopback-streamable-http-teaching-profile-v1", "protocol_version": "2025-11-25", "verdict": "PASS"}
  ```
- `attack` 依次演练非法 `Origin`、未知 Token、Scope 不足与已撤销 Token 四类攻击，全部被拦截并输出（退出码 `0` 表示防御成功）：
  ```json
  {"blocked_attacks": 4, "profile": "loopback-streamable-http-teaching-profile-v1", "protocol_version": "2025-11-25", "verdict": "BLOCK"}
  ```
- 四种解释器/警告模式组合下，测试套件均输出 `Ran 80 tests ... OK`。

## 关键实现走读

### 1. 离线资源策略判定顺序

每次 HTTP 请求进入核心逻辑前，都必须完整穿透以下判定链，且内存索引只保存 Token 的 SHA-256 摘要键（绝不在错误体或日志中回显明文令牌）：

```mermaid
flowchart TD
    B["提取 Authorization Bearer"] --> L["SHA-256 索引查找"]
    L --> V{"Active + 未过期 + 未撤销?"}
    V -- "否" --> U["401 invalid_token + resource_metadata"]
    V -- "是" --> R{"Issuer + Audience + RFC 8707 双重 resource 绑定?"}
    R -- "否" --> U
    R -- "是" --> T{"主体存在 + 最新 authz_revision?"}
    T -- "否" --> U
    T -- "是" --> S{"满足方法所需 Scope + Tenant ACL?"}
    S -- "否" --> F["403 insufficient_scope 或 forbidden"]
    S -- "是" --> P["签发可信 Principal 快照进入业务层"]
```

### 2. HTTP 状态码与 Challenge 精确对照

| 条件 | HTTP 状态码 | 响应策略与防泄露设计 |
| --- | --- | --- |
| 缺少 Bearer Token | `401` | 返回 `resource_metadata` 与最小 `scope`，不伪造 `invalid_token` |
| 令牌未知、过期、已撤销、受众/修订不匹配 | `401` | 统一返回 `invalid_token` + `resource_metadata`，不泄露具体失败 Claim（防探测 Oracle） |
| 令牌有效但方法 Scope 不足 | `403` | 返回 `insufficient_scope` + 所需 `scope` + `resource_metadata` 引导最小权限升级 |
| 令牌有效但无权访问目标 Tenant | `403` | 通用 `forbidden`，绝不误导 Client 做无意义的 Scope Step-Up，也不暴露其他租户存在 |
| `Origin` 不在 Allowlist | `403` | 明确拒绝，**绝不附带 OAuth Challenge** |
| Session 缺失或格式非法（`2025-11-25`） | `400` | 无 OAuth Challenge；若 POST 请求未带 `Content-Type: application/json`，本教学 Profile 也以 `415` 严格拒绝 |
| Session 不存在、过期、已 `DELETE` 或 Owner 不匹配 | `404` | 统一返回 `404`，避免暴露该 Session ID 是否属于另一名用户 |

### 3. 资源预算与双路径响应（JSON / SSE）

- **资源上限**：请求体上限 16 KiB（JSON 深度上限 64 层）、单 Header 上限 2 KiB、总 Header 32 项 / 12 KiB、禁止 URI Query String（防 Token 泄露）、最大并发 64 路（满载快速 503）、Session 默认上限 8 且 60 秒 TTL。
- **双路径验证**：`ping` 强制走 `application/json`，`resources/list` 强制走 `text/event-stream`（POST SSE），迫使客户端代码必须同时健壮处理两种响应形态；`GET` SSE 仅推送服务端通知，并支持同流 `Last-Event-ID` 受限恢复（拒绝跨 Session 或 POST SSE 的游标串用）。

### 4. 从本实验走向 `2026-07-28` 生产部署的演进路线

不要直接把教学服务器推上生产。请按以下顺序逐层替换为生产组件，同时**保留同一套黑盒契约测试思想**：

1. **协议升级**：新建远程服务采用官方 SDK 的 `2026-07-28` 无状态核心——移除 `Mcp-Session-Id` 绑定，在入口中间件增加 `Mcp-Method` / `Mcp-Name` 与 JSON-RPC Body 一致性校验，并支持 `ttlMs` 列表缓存。
2. **TLS 与边缘网关**：公网全链路 HTTPS；在 Envoy/Nginx 中关闭针对 `/mcp` 的 SSE 响应缓冲，配置可信代理头与 `Origin` 防护。
3. **真实 OAuth 2.0 基础设施**：落地 HTTPS RFC 9728 PRM、授权码 + PKCE、RFC 8707 双阶段 `resource`、JWKS 签名轮换或 Introspection，彻底杜绝 Token Passthrough。
4. **持久异步任务**：长耗时与人工审批动作切换至 `io.modelcontextprotocol/tasks` 外部持久存储，配合业务幂等键处理网络超时后的重复投递。

## 自测题

1. 在本项目中，为什么把另一个合法用户的 `Authorization: Bearer` 拼上当前活跃的 `Mcp-Session-Id`，服务端要返回 `404` 而不是 `403 Forbidden`？

<details>
<summary>查看参考答案与解析</summary>

为了防止 **Session 存在性探测（Oracle 泄露）**。如果返回 `403`（“Session 存在但你不属于它”），攻击者就能通过穷举或试探确认某个 `Mcp-Session-Id` 当前确实活跃；统一返回与“Session 不存在/已过期”相同的 `404`，既彻底阻止跨主体劫持，又不暴露其他用户的会话信息。

</details>

2. 为什么即使本项目的 `GET` SSE 支持 `Last-Event-ID` 断点恢复，也不能宣称“写工具调用已经实现了生产级幂等”？

<details>
<summary>查看参考答案与解析</summary>

`Last-Event-ID` 解决的是**传输层通知/事件流的重新投递（Redelivery）**，而且内存队列在进程重启或写套接字瞬间断网时仍可能丢消息。它无法回答“客户端发出的那次写请求到底在后端数据库提交了没有”。真正的写操作安全必须在业务层引入显式幂等键、状态查询与 Receipt 对账（参见 [[环境型Agent与沙箱/06-长任务检查点与幂等恢复|长任务检查点与幂等恢复]]）。

</details>

3. 为什么本教学项目的 `POST` 要求 `Content-Type: application/json` 被特别注明为“教学 Profile 的本地加固（Hardening）”，而不是原封不动声称为规范 MUST？

<details>
<summary>查看参考答案与解析</summary>

忠实区分“协议规范原文要求”与“工程实践主动加严策略”是协议工程师的基本素养。`2025-11-25` 规范明确约束了响应的 `application/json` / `text/event-stream` 类型及请求体为 JSON-RPC 对象，而本教学项目额外把请求头的 `Content-Type` 设为硬门禁以防御类型混淆；明确标出这一差异，可以避免你在对接第三方合规客户端时误把自家加固规则当成对方的协议 Bug。

</details>

4. 如果把这个 Loopback 项目升级为 `2026-07-28` 无状态服务，80 项测试中的哪一类测试会被移除/重构，哪几类安全测试必须 100% 保留？

<details>
<summary>查看参考答案与解析</summary>

- **被移除/重构**：与强制 `initialize` 握手、`Mcp-Session-Id` 生命周期、`HTTP DELETE` 销毁会话相关的测试会被重构为 `2026-07-28` 的自描述 `_meta` 校验、可选 `server/discover`、`Mcp-Method`/`Mcp-Name` 与 Body 一致性防 Desync 测试以及 `ttlMs` 缓存测试。
- **必须 100% 保留**：严格 JSON（防重复 Key/深度炸弹）、`Origin` 防 DNS Rebinding、禁止 URI Query 传令牌、RFC 8707 双重 `resource` 与 Audience 绑定、401/403 精准分离、租户 ACL、Token 撤销瞬间失效、以及报错不回显任何凭据。

</details>

## 下一步

至此你已完成 MCP 2026 完整课程！返回 [[MCP/00-目录|MCP 课程目录]] 复盘掌握清单，或继续学习：
- [[Agent Skills/00-目录|Agent Skills 与程序性知识]]：将团队 SOP、触发描述与脚本和 MCP 能力有机组合；
- [[多Agent协作与互操作协议/00-目录|多 Agent 协作、A2A 与 AG-UI]]：打通 Agent 间协作协议与前端流式交互协议。

## 参考资料

以下均为第一方规范与 IETF 标准，核验日期：`2026-12-04`。

- [MCP 2025-11-25 Transports & Authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [MCP 2026-07-28 Specification](https://modelcontextprotocol.io/specification/2026-07-28)
- [RFC 8707: Resource Indicators for OAuth 2.0](https://www.rfc-editor.org/rfc/rfc8707.html)
- [RFC 9728: OAuth 2.0 Protected Resource Metadata](https://www.rfc-editor.org/rfc/rfc9728.html)
- [RFC 6750: OAuth 2.0 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html)
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html)
