---
title: "HTTP 语义、状态码与流式传输（SSE 与 WebSocket）"
tags:
  - AI-Agent-Engineer
  - http
  - sse
  - websocket
  - streaming
  - rfc-9110
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: API与系统工程/01-HTTP语义、状态码与流式传输-SSE与WebSocket.md
translation_route: en/api-and-systems-engineering/01-http-semantics-status-codes-and-streaming-sse-websocket
translation_default_route: zh-CN/API与系统工程/01-HTTP语义、状态码与流式传输-SSE与WebSocket
---

# HTTP 语义、状态码与流式传输（SSE 与 WebSocket）

> [!abstract] 核心心智模型
> - **HTTP 方法携带的是可靠性契约，不只是 URL 装饰**：`GET`/`HEAD` 是安全且幂等的，`PUT`/`DELETE` 要求幂等，而 `POST` 默认既不安全也不幂等——这直接决定你的客户端在超时或 `503` 时能否自动重试。
> - **永远先核验状态码与 `Content-Type`，再解析响应体**：上游反向代理出错时经常返回 `200 OK` + HTML 登录页或 `text/plain` 错误串；盲目调 `response.json()` 只会得到毫无意义的解析崩溃。
> - **SSE 统治单向文本/事件流，WebSocket 统治全双工实时语音与双向中断**：LLM 逐 Token 生成和 MCP Streamable HTTP 优先用 SSE（天然穿透代理、兼容 HTTP/2 复用、支持 `Last-Event-ID` 断点续传）；实时语音打断（Barge-in）与低延迟双向音视频帧则必须用 WebSocket（或 WebRTC）。

## 问题与直觉：为什么“会发 `requests.post`”离生产 API 工程差得远

在 Agent 工程中，HTTP 是模型、工具、向量数据库和前端界面之间的神经网络。初学者常踩的四个坑，每一个都在生产环境引发过严重故障：

1. **默认开启 `allow_redirects=True` 导致鉴权头外泄或写操作变 `GET`**：某客户端向受保护 API 发 `POST /jobs` 带 `Authorization: Bearer ...`，上游返回 `302 Found` 跳转到另一个路径；部分 HTTP 客户端会自动把 `POST` 改成 `GET` 跟随跳转，或者在跨域名重定向时把敏感 Header 送给不受信主机。对于 API 客户端，默认应像 [[API与系统工程/examples/reliable_client.py|reliable_client.py]] 一样**禁用隐式自动重定向**（或严格校验同源），显式处理 `3xx`。
2. **把 `4xx` 和 `5xx` 一锅端重试**：看到异常就重试，结果 `400 Bad Request`（Schema 错）或 `401 Unauthorized`（密钥过期）被疯狂重试 5 次，白白放大错误率、迅速触发上游风控封禁。
3. **天真地按 TCP chunk 解析 SSE 流**：以为服务端每发一次 `data: {"delta": "..."}\n\n`，客户端 `iter_content()` 就会恰好收到一整条完整事件！现实中 TCP 是无边界字节流，一条 JSON 事件经常被切成两半到达（甚至把一个 3 字节中文 UTF-8 字符从中间劈开），直接 `chunk.decode("utf-8")` + `json.loads()` 瞬间乱码崩溃。
4. **不设游标死循环与最大页数上限**：拉取知识库增量文档或工具分页结果时，写了一个 `while next_cursor:` 循环。某天上游分页服务出 Bug 反复返回同一个 `next_cursor: "loop"`，Agent 瞬间陷入无限死循环把额度烧光（这正是 [[API与系统工程/examples/mock_api_server.py|mock_api_server.py]] 中 `/looping-items` 与 `/endless-items` 专门演练的故障！）。

## 架构与机制：HTTP 语义矩阵与三大传输模式对比

### 1. HTTP 方法契约（RFC 9110）与状态码决策树

RFC 9110 明确定义了两个核心属性：
- **安全（Safe）**：请求不会改变服务器状态（如 `GET`、`HEAD`、`OPTIONS`）。
- **幂等（Idempotent）**：连续执行 1 次与执行 $N$ 次对服务器最终状态的影响完全相同（如 `GET`、`PUT`、`DELETE`；注意 `POST` 和 `PATCH` 默认**非幂等**，除非服务端显式实现了 `Idempotency-Key` 契约）。

收到响应后的标准处理决策流如下：

```mermaid
flowchart TB
    Resp["收到 HTTP 响应"] --> Code{"状态码分类"}
    Code -->|"200 / 201"| CT["校验 Content-Type 是否为 application/json 或 text/event-stream"]
    CT -->|"匹配"| Parse["严格解析响应体 / 启动流式解码"]
    CT -->|"不匹配（如 HTML 登录页）"| ErrResp["ApiResponseError（绝不盲目 json.loads）"]
    Code -->|"204 No Content"| Empty["合法空响应，不读取 Body"]
    Code -->|"3xx 重定向"| Redir["API 客户端默认显式拒绝或严格验证同源"]
    Code -->|"400 / 401 / 403 / 404 / 422"| FailFast["永久/调用方错误：立刻失败，绝不自动重试"]
    Code -->|"408 / 429 / 500 / 502 / 503 / 504"| CheckIdemp{"请求是否安全或有服务端幂等契约？"}
    CheckIdemp -->|"是"| Retry["遵守 Retry-After + 退避抖动重试（限总截止时间）"]
    CheckIdemp -->|"否（普通 POST）"| NoRetry["禁止盲目重试：上报不确定状态，需查单确认"]
```

特别注意两个常被忽略的状态码：
- **`429 Too Many Requests`**：代表触发限流（RPM / TPM）。服务端通常会附带 `Retry-After`（秒数或 HTTP 日期）及速率配额头。**必须尊重 `Retry-After`**，且若等待时间超过本请求的剩余截止预算（如 `Retry-After: 120` 秒而用户只等 15 秒），应立刻快速失败交由外层队列延期，而不是让同步工作线程傻等 2 分钟！
- **`200 OK` 里藏着“流内错误事件”**：在 LLM SSE 流式接口中，一旦响应头已经发出了 `HTTP/1.1 200 OK` 与 `Content-Type: text/event-stream`，哪怕生成到第 500 个 Token 时后端 GPU 宕机，HTTP 状态码也已经无法再改回 `500`！服务端只能发送一条 `event: error` 数据帧然后关闭连接。因此流式客户端**必须同时检查“连接正常结束标志（如 `finish_reason` / `[DONE]`）”与流内错误帧**，绝不能把提前断流的截断回复当成完整答案入库！

### 2. 请求-响应 vs SSE vs WebSocket 深度对比

```mermaid
sequenceDiagram
    participant C as Agent 客户端
    participant S as LLM / 工具服务端

    Note over C,S: 模式 A：SSE（单向长流，兼容 HTTP/1.1 & HTTP/2）
    C->>S: POST /v1/responses (Accept: text/event-stream)
    S-->>C: HTTP 200 (Content-Type: text/event-stream)
    S-->>C: id: 1 / event: delta / data: {"text":"你"}
    S-->>C: id: 2 / event: delta / data: {"text":"好"}
    S-->>C: event: done / data: {"finish_reason":"stop"}

    Note over C,S: 模式 B：WebSocket（全双工低延迟双向帧）
    C->>S: HTTP 101 Switching Protocols (Upgrade: websocket)
    C->>S: 持续上行音频帧 (PCM/Opus)
    S-->>C: 同步下行语音音频帧 + 工具调用事件
    C->>S: 用户插话打断 (cancel_response)
    S-->>C: 立即清空播报缓冲并切换倾听
```

## 工程实践：写一个经得起断片与中文拆字节考验的 SSE 解析器

先看一段线上极易出错的“玩具 SSE 解析器”（Before）：

```python
# Before: 三个隐藏 Bug——假设每 chunk 是一整条事件、直接 decode 拆裂中文、忽略多行 data:
def parse_sse_naive(byte_chunks):
    for chunk in byte_chunks:
        text = chunk.decode("utf-8")  # 若 UTF-8 多字节字符恰好跨 TCP 包边界，直接 UnicodeDecodeError！
        if text.startswith("data: "):
            yield text[6:].strip()    # 漏掉一个包里含两条事件、或一条事件拆成两个包、或 `event:` 类型！
```

现在看遵循 **WHATWG Server-Sent Events 规范**的生产级增量解析器（After）：使用 `codecs.getincrementaldecoder("utf-8")` 安全跨包拼接多字节 UTF-8，按 `\n` 逐行缓冲，以空行作为事件提交边界，支持 `event:`、`id:`、`data:` 多行拼接与最大事件字节数限幅（防止单条恶意超大事件打爆内存）：

```python
from __future__ import annotations

import codecs
from collections.abc import Iterable, Iterator
from dataclasses import dataclass


@dataclass(frozen=True)
class SseEvent:
    event: str
    data: str
    event_id: str | None = None


def iter_sse_events(
    byte_chunks: Iterable[bytes],
    *,
    max_event_chars: int = 256_000,
) -> Iterator[SseEvent]:
    """符合 WHATWG SSE 规范的增量解析器：安全处理任意 TCP 分片与多字节 UTF-8 拆分。"""
    decoder = codecs.getincrementaldecoder("utf-8")(errors="strict")
    line_buf = ""
    event_type = "message"
    event_id: str | None = None
    data_lines: list[str] = []
    buffered_chars = 0

    def dispatch() -> SseEvent | None:
        nonlocal event_type, event_id, data_lines, buffered_chars
        if not data_lines:
            event_type = "message"
            return None
        ev = SseEvent(event=event_type, data="\n".join(data_lines), event_id=event_id)
        event_type = "message"
        data_lines = []
        buffered_chars = 0
        return ev

    def process_line(raw_line: str) -> SseEvent | None:
        nonlocal event_type, event_id, buffered_chars
        line = raw_line[:-1] if raw_line.endswith("\r") else raw_line
        if line == "":
            return dispatch()
        if line.startswith(":"):
            return None  # SSE 注释行，常用于保活心跳 `: ping`
        field, sep, value = line.partition(":")
        if sep and value.startswith(" "):
            value = value[1:]  # 规范规定只剥离冒号后的单个前导空格
        if field == "event":
            event_type = value or "message"
        elif field == "data":
            buffered_chars += len(value)
            if buffered_chars > max_event_chars:
                raise ValueError("SSE event exceeds max_event_chars limit")
            data_lines.append(value)
        elif field == "id" and "\x00" not in value:
            event_id = value
        return None

    for chunk in byte_chunks:
        line_buf += decoder.decode(chunk, final=False)
        while "\n" in line_buf:
            line, line_buf = line_buf.split("\n", 1)
            event = process_line(line)
            if event is not None:
                yield event

    line_buf += decoder.decode(b"", final=True)
    if line_buf:
        event = process_line(line_buf)
        if event is not None:
            yield event
    # 按 SSE 规范，未以空行结束的尾部半截事件不应被当成完整事件提交（防止截断污染）


if __name__ == "__main__":
    # 故意把一个 3 字节中文字符“你”拆成两个 TCP chunk，并混合心跳注释与多行 data
    payload = b": keepalive\n\nevent: delta\nid: 42\ndata: \xe4\xbd"
    payload_2 = b"\xa0\xe5\xa5\xbd\ndata: second line\n\n"
    for ev in iter_sse_events([payload, payload_2]):
        print(ev)
```

### 用 `curl` 观察真实的 HTTP 响应头与 SSE 流

**Bash (macOS / Linux):**

```bash
# 查看完整响应状态行与 Header，禁用自动重定向，并设连接与总超时
curl -i --connect-timeout 3 --max-time 15 http://127.0.0.1:8765/items

# 消费 SSE 流时务必加 -N (--no-buffer) 禁用本地缓冲
curl -N -H "Accept: text/event-stream" --max-time 30 http://127.0.0.1:8765/events
```

**PowerShell (Windows):**

```powershell
# PowerShell 中使用 curl.exe（避免别名指向 Invoke-WebRequest）
curl.exe -i --connect-timeout 3 --max-time 15 http://127.0.0.1:8765/items

# 禁用缓冲实时查看 SSE 流
curl.exe -N -H "Accept: text/event-stream" --max-time 30 http://127.0.0.1:8765/events
```

## 工程权衡与常见陷阱

| 传输机制 | 通信方向 | 代理 / 防火墙穿透 | 断线恢复 | 适用 Agent 场景 |
| --- | --- | --- | --- | --- |
| 普通 HTTP JSON（请求-响应） | 同步一问一答 | 极佳 | 按幂等语义重发 | 短耗时工具调用、配置查询、非流式结构化抽取 |
| Server-Sent Events (SSE) | 服务端 → 客户端单向推送 | 极佳（纯 HTTP，复用 HTTP/2 多路复用） | 原生 `id:` + `Last-Event-ID` 续传 | LLM 文本/思考流式输出、MCP Streamable HTTP、进度推送 |
| WebSocket (RFC 6455) | 客户端 ↔ 服务端全双工二进制/文本帧 | 较弱（部分企业代理会切长连接、需心跳 Ping/Pong） | 需应用层自建序列号与重连状态机 | 实时语音打断（Barge-in）、实时视频帧流、低延迟协同终端 |

**两个高频生产陷阱：**

1. **反向代理悄悄把你的 SSE 给“攒成了一整包”**：本地直连流式输出丝般顺滑，一上 Nginx 生产环境，用户苦等 18 秒后突然一次性弹出整篇文章！元凶几乎总是 Nginx 默认的 `proxy_buffering on`。服务端发送 SSE 响应时务必显式带上 `Cache-Control: no-cache` 与 `X-Accel-Buffering: no`，并在网关层为流式路由调大读取空闲超时，同时每隔 15–30 秒发一条 `: keepalive\n\n` 注释心跳防止 NAT/LB 静默回收空闲连接。
2. **只凭 HTTP 状态码 200 就判定流式生成成功**：必须核对流内最终结束事件（例如 `finish_reason == "stop"` 或显式完成帧）。如果服务端在输出一半时异常断连（EOF 无结束事件），客户端应将其标记为 `incomplete_stream` 而不是把半句话写入记忆库或评估数据集。

## 自测题

1. **为什么 API 客户端通常应该像 `reliable_client.py` 那样关闭自动重定向（`allow_redirects=False`），或者在允许重定向时做严格限制？**

<details>
<summary>查看参考答案与解析</summary>

隐式自动重定向在 API 客户端中存在三大风险：(1) **语义变形**：不少客户端遇到 `301`/`302` 时会把 `POST` 自动降级为 `GET` 并丢弃请求体；(2) **凭据外泄**：若服务端将请求重定向到外部域名（或遭 SSRF/配置失误），客户端可能把 `Authorization` 或 Cookie 泄漏给不受信第三方；(3) **SSRF 绕过**：先校验了初始 URL 不是内网地址，结果对方返回 `302 Location: http://169.254.169.254/...`，自动跟随重定向就会击穿内网元数据服务！显式拒绝或逐跳校验目标主机与协议，才是安全 API 客户端的标准做法。

</details>

2. **在流式调用 LLM 时，客户端已经收到了 `HTTP/1.1 200 OK` 和前 120 个 Token，此时远程推理节点 OOM 崩溃导致连接被直接重置（EOF）。为什么我们的 `iter_sse_events` 在流结束时故意不提交“未以空行结尾的半截事件”？上层业务逻辑还应补做哪一步检查？**

<details>
<summary>查看参考答案与解析</summary>

按 WHATWG SSE 规范，只有遇到空行（`\n\n`）才标志着一条事件完整到达；如果 TCP 在半条 `data: {"delta": "hel` 处断开，强行提交只会把残缺 JSON 送给下游引发未知解析异常或污染内容。上层业务逻辑还必须显式追踪**流结束标志**（如是否收到了 `finish_reason` / 终止事件帧）：只要连接在收到终止事件前断开，即使 HTTP 状态码是 `200`，也必须把本次响应判为失败/不完整流，绝不把截断文本当作最终答案缓存或提交。

</details>

3. **同样是“实时交互”，为什么给文字聊天 Agent 做 Token 流式展示优先选 SSE，而给可随时插话打断的实时语音 Agent 必须选 WebSocket（或 WebRTC）？**

<details>
<summary>查看参考答案与解析</summary>

文字聊天在一次生成期间是典型的“客户端发一次请求 → 服务端持续推送 Token”单向流，SSE 基于标准 HTTP，无需协议升级、天然享受 HTTP/2 多路复用、穿透企业防火墙能力极强且支持 `Last-Event-ID` 断线续传；即便用户点击“停止生成”，只需关闭当前 HTTP 流或发一条轻量取消请求即可。而实时语音 Agent 需要客户端以每 20 ms 一帧的频率持续上行二进制音频流，同时服务端毫秒级下行语音帧，并在检测到用户插话（VAD Barge-in）瞬间双向打断与清空播放缓冲——这必须依赖 WebSocket 或 WebRTC 的低延迟全双工二进制通道。

</details>

## 参考资料

- [RFC 9110: HTTP Semantics](https://datatracker.ietf.org/doc/html/rfc9110) — HTTP 方法安全性、幂等性、状态码与重定向语义的权威现行标准。
- [WHATWG HTML Living Standard — Server-Sent Events](https://html.spec.whatwg.org/multipage/server-sent-events.html) — SSE 事件帧格式、冒号空格规则、注释心跳与 `Last-Event-ID` 规范。
- [RFC 6455: The WebSocket Protocol](https://datatracker.ietf.org/doc/html/rfc6455) — 全双工 WebSocket 握手、帧结构与 Ping/Pong 心跳机制。
- [RFC 9457: Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457) — 现代 HTTP API 标准化错误响应体（`application/problem+json`）规范。
