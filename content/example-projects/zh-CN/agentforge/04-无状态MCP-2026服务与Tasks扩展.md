---
title: "04 无状态 MCP 2026 服务与 Tasks 扩展"
tags:
  - AgentForge
  - MCP
  - 无状态协议
  - HTTP路由
  - Tasks异步扩展
  - JSON-RPC
difficulty: intermediate
estimated_minutes: 35
lang: zh-CN
translation_key: examples/agentforge/04-无状态MCP-2026服务与Tasks扩展.md
translation_route: en/examples/agentforge/04-stateless-mcp-2026-server-and-tasks
translation_default_route: zh-CN/examples/agentforge/04-无状态MCP-2026服务与Tasks扩展
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
---

# 04 无状态 MCP 2026 服务与 Tasks 扩展

> [!abstract] 核心心智模型
> - **无状态 HTTP + 协议头路由是 MCP 走出本机、走向云原生的分水岭**：早期基于长连接 SSE 和内存会话状态（`Mcp-Session-Id` 强绑定单机）的部署方式在 Kubernetes 水平扩缩容和 Serverless 网关下举步维艰；通过 `MCP-Protocol-Version`、`Mcp-Method`、`Mcp-Name` HTTP 请求头与可缓存的 `ttlMs` 工具清单，任意无状态副本都能独立承接请求。
> - **头与体一致性校验是防网关绕过的必选项**：如果 L7 网关（Envoy / Nginx / API Gateway）按请求头 `Mcp-Method` 和 `Mcp-Name` 实施限流或 RBAC 鉴权，服务端就必须在业务入口核验请求头与 JSON-RPC Body 完全一致，否则攻击者就能通过“头写 `tools/list`、体藏 `tools/call`”轻松绕过策略。
> - **耗时工具必须解耦为 `202 Accepted` + `tasks/get` 异步轮询**：用 `io.modelcontextprotocol/tasks` 扩展把提交任务与获取结果拆成两步短连接请求，避免长达数分钟的代码扫描、报表构建或检索作业撞穿网关的 60 秒 504 超时线。

## 问题与直觉：为什么早期 MCP 服务一上云就水土不服？

2024–2025 年第一波 MCP 服务主要跑在开发者的本地桌面客户端里（通过 `stdio` 管道启动子进程，或通过单进程有状态 SSE 保持长连接）。一旦企业团队想把这些工具服务搬到 Kubernetes 集群后面，给成百上千个并发 Agent 实例共用，立刻会撞上三座大山：

1. **有状态粘性会话破坏水平扩缩容**：客户端必须先 `initialize` 拿到绑定某台 Pod 内存的会话 ID，后续每个 `tools/call` 都得靠负载均衡器做 Sticky Session 导回同一台 Pod。一旦滚动升级或 HPA 缩容，所有进行中的 Agent 会话全部雪崩报错。
2. **七层网关“看不懂” JSON-RPC 盲盒**：传统 REST 接口把动作写在 URL 路径里（如 `POST /v1/deployments`），API 网关可以零解析直接按路径配置限流、审计和 ACL；而 JSON-RPC 把所有请求塞进同一个 `POST /mcp` 端点，网关如果不把大体积 JSON Body 全读进内存反序列化，连这次请求到底是在读工具列表还是调用危险工具都分不清。
3. **长耗时工具撞死 HTTP 超时**：如果一个 MCP 工具需要 90 秒跑完仓库静态扫描或大规模数据导出，同步 HTTP 请求要么被 Nginx/Cloudflare 在 60 秒处无情掐断返回 `504 Gateway Timeout`，要么长期霸占工作线程导致服务雪崩。

AgentForge 里程碑 4 通过 [agentforge_core.py](examples/agentforge_core.py) 中的 `StatelessMCP2026Server` 和 `mcp_post`，在一个真实可运行的本地环回（Loopback）HTTP 服务器上，完整演示了 **MCP `2026-07-28` 无状态模式 + 协议头路由校验 + `io.modelcontextprotocol/tasks` 异步扩展**。

## 架构与核心机制

### 1. 无状态水平路由架构

```mermaid
flowchart LR
    Client["AgentForge MCP Client (mcp_post)"] -->|"POST /mcp + Mcp-Method + Mcp-Name"| GW["L7 API 网关 (限流 / 审计 / 路由)"]
    GW -->|"无需粘性会话，轮询分发"| Pod1["Stateless MCP 副本 A"]
    GW -->|"无需粘性会话，轮询分发"| Pod2["Stateless MCP 副本 B"]
    Pod1 --> Check{"核验 Mcp-Method == body.method?"}
    Check -->|"不一致"| R400["HTTP 400 (JSON-RPC -32600 拒绝请求走私)"]
    Check -->|"一致"| Dispatch["分发 tools/list | tools/call | tasks/get"]
    Dispatch <--> TaskStore["共享 Task 状态存储 (内存/Redis)"]
```

### 2. 工具发现缓存与 `202 Accepted` 异步任务时序

下面这张时序图精准还原了 `test_stateless_mcp_2026_loopback_and_tasks` 在真实 TCP 环回端口上执行的完整交互：

```mermaid
sequenceDiagram
    participant C as MCP Client (mcp_post)
    participant S as StatelessMCP2026Server (127.0.0.1:ephemeral)

    C->>S: POST /mcp [Mcp-Method: tools/list, MCP-Protocol-Version: 2026-07-28]
    S-->>C: HTTP 200 {protocolVersion: "2026-07-28", ttlMs: 60000, extensions: {"io.modelcontextprotocol/tasks": {supported: true}}, tools: [...]}
    Note over C: 客户端可按 ttlMs=60000ms 本地缓存工具清单，无需每轮重复发现

    C->>S: POST /mcp [Mcp-Method: tools/call, Mcp-Name: ping] {params: {name: "ping", arguments: {msg: "hi"}, asyncTask: true}}
    S-->>C: HTTP 202 Accepted {taskId: "task_1", status: "submitted"}
    Note over C,S: HTTP 连接立即释放，不阻塞网关与代理超时窗口

    C->>S: POST /mcp [Mcp-Method: tasks/get] {params: {taskId: "task_1"}}
    S-->>C: HTTP 200 {taskId: "task_1", status: "completed", result: {echo: "hi"}}
```

## 核心代码拆解

### 1. 零端口冲突的真实本地环回测试服务

很多教程写网络测试时喜欢硬编码端口 `8080`，结果在 CI 并行跑多个测试或本机已有进程占端口时立刻报 `Address already in use`。`StatelessMCP2026Server.start()` 绑定 `("127.0.0.1", 0)`，让操作系统内核自动分配一个可用临时端口，并在后台守护线程中运行 `ThreadingHTTPServer`：

```python
self._httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
port = int(self._httpd.server_address[1])
self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
self._thread.start()
return port
```

只绑定 `127.0.0.1`（而非 `0.0.0.0`）还有一个关键安全意义：**测试与本地开发服务绝不向局域网暴露监听端口**，防止同网段其他主机探测或滥用你的本地工具接口。

### 2. Header / Body 一致性防走私校验（Before / After）

```python
# Before（反例）：完全信任 L7 网关已经按 Mcp-Method 放行，服务端只看 JSON Body
req = json.loads(raw)
method = req.get("method", "")
# 攻击者发送 Header `Mcp-Method: tools/list` 绕过只读策略，Body 却执行 `tools/call`！

# After（AgentForge 实践）：强制核对 HTTP Header 与 JSON-RPC Body 一致
req = json.loads(raw)
req_id = req.get("id")
method = req.get("method", "")
header_method = self.headers.get("Mcp-Method", "")
if header_method and header_method != method:
    self._send_json(
        400,
        {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32600, "message": "Mcp-Method header mismatch"},
        },
    )
    return
```

在生产安全加固中，如果请求携带了 `Mcp-Name` 头部且方法为 `tools/call`，同样应当强制比对 `header_name == params.get("name")`；甚至对外部公网网关后的服务，直接要求 `Mcp-Method` 为必填头（缺失即拒），杜绝降级绕过。

### 3. 可缓存的 `tools/list` 声明与 `202` 异步任务分支

看 [agentforge_core.py](examples/agentforge_core.py) 中 `do_POST` 对三个核心方法的处理：

```python
if method == "tools/list":
    self._send_json(200, {
        "jsonrpc": "2.0",
        "id": req_id,
        "result": {
            "protocolVersion": parent.PROTOCOL_VERSION,
            "ttlMs": 60000,
            "extensions": {"io.modelcontextprotocol/tasks": {"supported": True}},
            "tools": [{"name": k} for k in sorted(parent.tools)],
        },
    })
elif method == "tools/call":
    params = req.get("params") or {}
    name = params.get("name", "")
    if name not in parent.tools:
        self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Unknown tool: {name}"}})
        return
    if params.get("asyncTask"):
        tid = f"task_{len(parent.tasks) + 1}"
        parent.tasks[tid] = {"taskId": tid, "status": "completed", "result": parent.tools[name](params.get("arguments") or {})}
        self._send_json(202, {"jsonrpc": "2.0", "id": req_id, "result": {"taskId": tid, "status": "submitted"}})
        return
    out = parent.tools[name](params.get("arguments") or {})
    self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": {"content": out, "isError": False}})
elif method == "tasks/get":
    tid = (req.get("params") or {}).get("taskId", "")
    task = parent.tasks.get(tid)
    if not task:
        self._send_json(404, {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32004, "message": "Task not found"}})
        return
    self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": task})
```

同时，客户端辅助函数 `mcp_post()` 在每次请求时自动注入三组标准头信息，并显式处理 `HTTPError` 以保留结构化的 JSON-RPC 错误体（不会只丢给调用方一个光秃秃的 `HTTP Error 400`）：

```python
headers = {
    "Content-Type": "application/json",
    "MCP-Protocol-Version": StatelessMCP2026Server.PROTOCOL_VERSION,
    "Mcp-Method": method,
}
if tool_name:
    headers["Mcp-Name"] = tool_name
```

## 动手验证：启动环回 MCP 服务并实测头校验与异步任务

### 1. 运行 MCP 2026 环回与 Tasks 单元测试

**Bash (macOS / Linux)**

```bash
cd content/example-projects/zh-CN/agentforge/examples
python3 -m unittest test_agentforge.AgentForgeTests.test_stateless_mcp_2026_loopback_and_tasks -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/zh-CN/agentforge/examples
python -m unittest test_agentforge.AgentForgeTests.test_stateless_mcp_2026_loopback_and_tasks -v
```

### 2. 亲自触发 `Mcp-Method` 不一致拒绝（HTTP 400）与 `tasks/get` 404 检查

运行下面的脚本，验证三个真实协议边界：① 正常 `tools/list` 与 `ttlMs`；② 请求头伪造 `Mcp-Method: tools/list` 但 Body 藏 `tools/call` 时服务端立刻返回 HTTP `400`；③ 查询不存在的 `taskId` 返回 HTTP `404`：

**Bash (macOS / Linux)**

```bash
python3 -c '
import json, urllib.request, urllib.error, agentforge_core as af
srv = af.StatelessMCP2026Server({"ping": lambda a: {"echo": a.get("msg", "ok")}})
port = srv.start()
try:
    print("tools/list:", af.mcp_post(port, "tools/list"))
    # 模拟头体不一致攻击
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/mcp",
        data=json.dumps({"jsonrpc": "2.0", "id": "bad", "method": "tools/call", "params": {"name": "ping"}}).encode(),
        headers={"Content-Type": "application/json", "Mcp-Method": "tools/list"},
        method="POST",
    )
    try:
        urllib.request.urlopen(req)
    except urllib.error.HTTPError as e:
        print("Header mismatch status:", e.code, json.loads(e.read().decode()))
    print("Missing task:", af.mcp_post(port, "tasks/get", {"taskId": "task_999"}))
finally:
    srv.stop()
'
```

**PowerShell (Windows)**

```powershell
@'
import json, urllib.request, urllib.error, agentforge_core as af
srv = af.StatelessMCP2026Server({"ping": lambda a: {"echo": a.get("msg", "ok")}})
port = srv.start()
try:
    print("tools/list:", af.mcp_post(port, "tools/list"))
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/mcp",
        data=json.dumps({"jsonrpc": "2.0", "id": "bad", "method": "tools/call", "params": {"name": "ping"}}).encode(),
        headers={"Content-Type": "application/json", "Mcp-Method": "tools/list"},
        method="POST",
    )
    try:
        urllib.request.urlopen(req)
    except urllib.error.HTTPError as e:
        print("Header mismatch status:", e.code, json.loads(e.read().decode()))
    print("Missing task:", af.mcp_post(port, "tasks/get", {"taskId": "task_999"}))
finally:
    srv.stop()
'@ | python -
```

## 工程权衡与常见踩坑

| 维度 | AgentForge 参考实现 | 生产云原生演进 | 常见踩坑 |
|---|---|---|---|
| 异步任务执行 | 提交时在请求线程内即时求值并写入 `self.tasks` 字典（便于 0 秒单测） | 推入后台任务队列（Celery / Temporal / Redis Streams），`tasks/get` 返回 `working` → `completed` / `failed` + 进度百分比 | 如果把真实 60 秒耗时作业仍在 HTTP Handler 线程里同步算完再回 202，那就完全丧失了异步防超时的意义 |
| 任务存储与多副本 | 进程内字典 `self.tasks` + 顺序编号 `task_1` | 共享 Redis / PostgreSQL + 密码学随机 UUID（防枚举）+ 租户归属校验 | 用递增整数 `task_1`、`task_2` 且不校验调用方租户，会导致经典的 IDOR（越权遍历他人任务结果）漏洞 |
| 协议头路由 | 校验 `Mcp-Method` 一致性，客户端发送 `Mcp-Name` | 同时校验 `Mcp-Name == params.name`，并在服务端要求 `MCP-Protocol-Version` 白名单匹配 | 忘了在服务端做头体交叉校验时，L7 网关按 Header 放行但后端按 Body 执行，必然产生策略绕过 |
| 工具清单缓存 | 返回 `ttlMs: 60000` | 配合 `ETag` / `If-None-Match` 条件请求，并在工具定义更新时主动失效缓存 | 缓存 TTL 设得过长（例如 24 小时）会导致新下线的工具依然被 Agent 反复尝试调用 |
| 身份与授权 | 本地 `127.0.0.1` 环回无鉴权 | OAuth 2.1 Resource Server + 短寿命 Bearer Token + 最小权限 Scope（如 `tools:read` vs `tools:write`） | 绝不能把 `127.0.0.1` 的教学服务直接改成绑定 `0.0.0.0` 暴露到公网而不加 OAuth 2.1 鉴权与 TLS |

## 工程自测题

1. **为什么无状态 MCP 2026 要把 `method` 和工具名额外放进 HTTP 请求头 `Mcp-Method` 与 `Mcp-Name`，而不是让负载均衡器和 API 网关直接去解析 JSON-RPC Body？**

<details>
<summary>查看参考答案与解析</summary>

- L7 代理、WAF 和服务网格（如 Envoy、Nginx、API Gateway）天然针对 HTTP 头部做零拷贝高速匹配，可以直接依据 `Mcp-Method` / `Mcp-Name` 完成路由分流、按工具独立限流、访问日志指标打点和粗粒度 RBAC，而无需把可能高达数 MB 的 JSON-RPC 请求体完整缓冲并反序列化。
- 但这也引入了一个前提：**服务端必须强制校验 HTTP 头部与 JSON-RPC Body 完全一致**，否则网关检查的字段与后端执行的字段脱节，将形成严重的策略绕过漏洞。

</details>

2. **看 `StatelessMCP2026Server` 中的 `tid = f"task_{len(parent.tasks) + 1}"`：如果直接把这段代码原封不动搬进多租户生产环境，会引发哪两个严重工程缺陷？**

<details>
<summary>查看参考答案与解析</summary>

- **缺陷一（并发竞态与多副本冲突）**：`ThreadingHTTPServer` 并发处理请求，没有加锁时两个线程可能同时读到相同的 `len(parent.tasks)` 生成重复 `taskId` 互相覆盖；多副本部署时内存字典不共享，A 副本提交的任务被负载均衡路由到 B 副本 `tasks/get` 时必然返回 404。
- **缺陷二（IDOR 越权信息泄漏）**：顺序递增的 `task_1`、`task_2` 极易被猜测遍历，且 `tasks/get` 未校验调用方 `tenant_id` / `subject` 是否拥有该任务。生产实现应使用不可预测的高熵 ID（如 UUIDv4 / ULID），存入共享数据库，并在 `tasks/get` 强制校验归属租户。

</details>

3. **在什么情况下一个 MCP 工具调用应该同步返回 HTTP `200`，什么情况下应该启用 `io.modelcontextprotocol/tasks` 返回 `202 Accepted`？**

<details>
<summary>查看参考答案与解析</summary>

- **同步 HTTP `200`**：延迟稳定在几百毫秒到数秒内、不会触及代理超时线的轻量查询或简单计算（如查知识库、读单个文件、查订单状态），同步返回少一次网络往返、实现最简。
- **异步 HTTP `202` + `tasks/get`**：执行耗时不可预测或超过数秒（如运行测试套件、构建容器镜像、批量扫描仓库、等待人工审批），使用 Tasks 扩展可以立刻释放 HTTP 连接避免 504 超时，还能支持客户端轮询进度、断线重连和主动取消。

</details>

4. **客户端收到 `tools/list` 返回的 `"ttlMs": 60000` 后，如何利用它降低系统开销？如果服务端在第 20 秒紧急下线了一个有 Bug 的工具，客户端怎么应对？**

<details>
<summary>查看参考答案与解析</summary>

- 客户端可以在 60 秒内直接复用本地缓存的工具 Schema，避免每次多轮对话或跨副本调度都先发一次 `tools/list` 探测，显著降低延迟并节省上游服务器吞吐。
- 如果工具在 TTL 窗口内提前下线，客户端发起 `tools/call` 时会收到服务端返回的 JSON-RPC `-32601 (Unknown tool)` 错误；客户端捕获 `-32601` 后应当立刻**主动失效本地工具列表缓存**，重新拉取最新 `tools/list` 再决定重试或报错。

</details>

## 导航与配套课程

- 上一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/03-ACL混合RAG与抗投毒分层记忆|03 ACL 混合 RAG 与抗投毒分层记忆]] · 下一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/05-编码Harness沙箱与测试验证器闭环|05 编码 Harness 沙箱与测试验证器闭环]]
- 配套课程：[[Knowledge/AI Agent Engineer/docs-CN/MCP/00-目录|MCP 模型上下文协议（2026）]] · [[Knowledge/AI Agent Engineer/docs-CN/Agent Skills/00-目录|Agent Skills 与程序性知识]] · [[Knowledge/AI Agent Engineer/docs-CN/多Agent协作与互操作协议/00-目录|多 Agent 协作、A2A 与 AG-UI]] · [[Knowledge/AI Agent Engineer/docs-CN/Tool Calling/00-目录|Tool Calling 与 ACI 工具设计]]

## 参考资料

- [Model Context Protocol — Official Specification](https://modelcontextprotocol.io/specification)
- [JSON-RPC 2.0 Specification](https://www.jsonrpc.org/specification)
- [RFC 9110 — HTTP 202 Accepted Semantics](https://www.rfc-editor.org/rfc/rfc9110#name-202-accepted)
- [OWASP API Security Top 10 — Broken Object Level Authorization (API1)](https://owasp.org/API-Security/)
