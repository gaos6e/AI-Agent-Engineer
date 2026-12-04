---
title: "01 双模 Provider 客户端与 Token 账本"
tags:
  - AgentForge
  - LLM-API
  - 重试退避
  - Token账本
  - 协议抽象
difficulty: intermediate
estimated_minutes: 30
lang: zh-CN
translation_key: examples/agentforge/01-双模Provider客户端与Token账本.md
translation_route: en/examples/agentforge/01-dual-mode-provider-client-and-token-ledger
translation_default_route: zh-CN/examples/agentforge/01-双模Provider客户端与Token账本
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
---

# 01 双模 Provider 客户端与 Token 账本

> [!abstract] 核心心智模型
> - **面向协议（`Protocol`）而非面向 SDK 编程**：用只有 1 个方法签名 `complete(messages, tools) -> ModelTurnResult` 的 `ModelClient` 协议隔离模型供应商差异，让离线回放与线上 HTTP 调用共享同一套控制平面。
> - **故障分类决定重试策略**：网络超时和 `429 / 500 / 502 / 503 / 504` 属于瞬态故障，应按指数退避重试；`400 / 401 / 403 / 404` 属于确定性客户端错误，重试只会白白消耗配额与延迟，必须立即 Fail-Fast。
> - **启动期 Fail-Closed，运行期逐回合记账**：缺少 API Key 时拒绝构造客户端（宁可立刻报错也不静默降级）；每一次推理无论成功返回最终答案还是工具调用，都必须把 `input_tokens` / `output_tokens` 写入运行态账本与追踪 Span。

## 问题与直觉：为什么“直接调 SDK”很快会让项目失控？

绝大多数工程师写的第一个 Agent 都是这样的：业务循环里直接 `import openai`，拼好 `messages` 就调用 `client.chat.completions.create(...)`，拿到 `response.choices[0].message` 后直接开始 `if msg.tool_calls:`。前三天开发速度极快，但进入第二周你会同时撞上四堵墙：

1. **CI 跑不动也不敢跑**：每改一行工具调度或状态机代码，测试都得连外网调模型。模型偶尔换种措辞、或者限流报了个 `429`，你的 PR 流水线就莫名其妙变红，最后大家只能跳过测试直接合并。
2. **供应商绑定过死**：老板希望开发期跑本地 Ollama、压测跑 DeepSeek、高价值任务跑 GPT 或 Claude，结果 SDK 特有对象（例如不同版本 SDK 的 `ChatCompletionMessage` 字段嵌套差异）渗透进了状态机的每一个角落。
3. **静默降级比直接崩溃更危险**：曾有团队在测试环境漏配了环境变量，封装层“贴心地”自动切换成了模拟回复，结果把带着假数据的服务发布进了预发环境，白白排查了半天“为什么模型突然变笨”。
4. **账单失明**：线上某个 Agent 陷入 8 轮工具报错循环，一轮把 20KB 日志塞进上下文，最终触发预算耗尽。事后复盘却发现代码只记了最后一轮的回复文本，完全不知道每一轮各烧了多少输入和输出 Token。

AgentForge 在里程碑 1 用不到 150 行纯 Python 标准库代码，给出了这套问题的最小工程解。

## 架构与核心机制

我们先看清 `AgentForgeRuntime` 与双模 `ModelClient` 之间的边界和请求流转：

```mermaid
flowchart LR
    RT["AgentForgeRuntime.run()"] -->|"messages + openai_schema(tools)"| Proto["ModelClient Protocol"]

    Proto -->|"--mode mock"| Mock["ScriptedMockClient"]
    Proto -->|"--mode live"| Live["OpenAICompatibleClient"]

    Mock -->|"读取预设回合 + 记录请求快照"| Norm["ModelTurnResult (不可变契约)"]

    Live --> Check{"API Key 校验 (Fail-Closed)"}
    Check -->|"缺失或空白"| ErrInit["抛出 ValueError (拒绝启动)"]
    Check -->|"有效"| HTTP["urllib.request POST /chat/completions"]
    HTTP -->|"HTTP 200"| Parse["解析 tool_calls / content / usage"]
    HTTP -->|"429 / 5xx / 网络超时"| Retry{"attempt < max_retries?"}
    Retry -->|"是：sleep(0.5 * 2^attempt)"| HTTP
    Retry -->|"否"| ErrNet["抛出 RuntimeError"]
    HTTP -->|"400 / 401 / 403 / 404"| ErrFast["Fail-Fast 抛出 RuntimeError"]
    Parse --> Norm

    Norm -->|"累加 input_tokens / output_tokens"| Ledger["AgentState Token 账本 + GenAISpan"]
```

这张图里有三个值得反复咀嚼的工程设计：

### 1. 用不可变 `ModelTurnResult` 统一语义契约

不同模型供应商的响应结构千差万别，有的把函数参数编码成 JSON 字符串，有的直接给对象；有的在 `tool_calls` 存在时把 `content` 设为 `null`。AgentForge 定义了一个 `@dataclass(frozen=True)` 的 `ModelTurnResult`，把运行时真正关心的信息压平为统一数据结构：

- `kind`：显式区分 `"tool_call"`、`"final"`、`"ask_human"`，彻底消除调用方到处判空 `if tool_calls and len(tool_calls) > 0` 的脆弱分支。
- `tool_name` / `tool_args` / `call_id`：把参数在适配器边界就解析成标准 `dict[str, Any]`，状态机内部永不触碰原始 JSON 字符串。
- `input_tokens` / `output_tokens` / `model` / `finish_reason`：与成本核算、限流审计和 OpenTelemetry GenAI 语义约定一一对应。

### 2. 结构化子类型（`Protocol`）胜过继承体系

在 Python 3.12+ 中，`ModelClient` 使用 `typing.Protocol` 而非抽象基类 `ABC`：

```python
class ModelClient(Protocol):
    def complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> ModelTurnResult: ...
```

任何实现了 `complete(messages, tools) -> ModelTurnResult` 的类——无论是测试里的自定义 Fake、离线回放器，还是将来你接入的 Anthropic Messages API 适配器——都不需要继承公共基类，就能通过静态类型检查并无缝塞进 `AgentForgeRuntime`。

### 3. 为什么用 `require()` 替代 `assert`？

翻开 [agentforge_core.py](examples/agentforge_core.py) 第 42 行，你会发现全文件几乎没有用 `assert` 做安全或契约校验，而是统一调用了：

```python
def require(condition: bool, message: str, exc_type: type[Exception] = ValueError) -> None:
    if not condition:
        raise exc_type(message)
```

原因很硬核：生产容器镜像常使用 `python -O`（优化模式）启动，而 `-O` 会**彻底剥离字节码中的所有 `assert` 语句**！如果用 `assert api_key` 检查凭证、用 `assert path.is_relative_to(root)` 检查沙箱逃逸，加一个 `-O` 启动参数就能让所有安全护栏瞬间消失。用显式 `require()` 函数既保留了一行断言的可读性，又在任何运行模式下都绝对生效。

## 核心代码拆解：Before / After 工程对比

### 脆弱写法（Before）

```python
# 反例：直接耦合 HTTP/SDK、无退避、静默兜底、丢弃用量统计
def call_llm_naive(messages: list[dict], tools: list[dict]) -> dict:
    api_key = os.getenv("OPENAI_API_KEY", "")
    if not api_key:
        return {"content": "mock fallback reply"}  # 致命：静默降级！
    req = urllib.request.Request(
        "https://api.openai.com/v1/chat/completions",
        data=json.dumps({"model": "gpt-4o-mini", "messages": messages, "tools": tools}).encode(),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
    )
    # 致命：无超时、无 429/5xx 重试、未区分 401 与 503、未提取 usage
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read())["choices"][0]["message"]
```

### AgentForge 工程实现（After）

对比 [agentforge_core.py](examples/agentforge_core.py) 中 `OpenAICompatibleClient` 的构造与请求循环：

```python
class OpenAICompatibleClient:
    """Stdlib-only live client compatible with OpenAI, DeepSeek, Ollama, OpenRouter."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str = "gpt-4o-mini",
        timeout_seconds: float = 30.0,
        max_retries: int = 2,
    ) -> None:
        resolved_key = (
            api_key
            or os.environ.get("AGENTFORGE_API_KEY")
            or os.environ.get("OPENAI_API_KEY")
        )
        require(
            bool(resolved_key and resolved_key.strip()),
            "Live mode requires AGENTFORGE_API_KEY or OPENAI_API_KEY in environment.",
        )
        self.api_key = resolved_key.strip()
        self.base_url = (
            base_url
            or os.environ.get("AGENTFORGE_BASE_URL")
            or os.environ.get("OPENAI_BASE_URL")
            or "https://api.openai.com/v1"
        ).rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
```

再看请求与精准重试逻辑的 4 个关键细节：

1. **条件注入 `tools` 字段**：`if tools: payload["tools"] = [{"type": "function", "function": t} for t in tools]`。不少 OpenAI 兼容网关（尤其部分开源模型推理服务）在收到 `"tools": []` 空数组时会直接返回 `400 Bad Request`；只在工具列表非空时携带该字段，能省掉大量跨供应商兼容坑。
2. **明确设置 `temperature: 0` 与 `timeout`**：Agent 工具调度优先追求结构化参数稳定性和可复现性，而非发散创意；而固定 `timeout_seconds=30.0` 防止上游连接“半开挂起”永久卡死工作线程。
3. **精准重试集合 `{429, 500, 502, 503, 504}` + 指数退避**：
   - 命中速率限制（`429`）、服务端瞬态崩溃（`5xx`）或底层 `URLError` / `TimeoutError` 时，按 `0.5 * (2 ** attempt)` 秒退避（第 1 次失败等 0.5s，第 2 次等 1.0s）。
   - 命中 `401 Unauthorized`、`400 Bad Request`、`404 Not Found` 时，立即跳出并抛出带状态码和原因的 `RuntimeError`，绝不浪费时间重试。
4. **安全解析 `tool_calls[0]` 与中英混合 Token 估算**：
   - `raw_args = fn.get("arguments") or "{}"`，兼容字符串 JSON 与已解析字典两种供应商返回形式。
   - 在离线模式下，如果预设脚本回合用尽，`ScriptedMockClient` 不会崩溃，而是优雅返回 `kind="final"`，并用 `estimate_tokens()` 按“每个 CJK 汉字约 1 Token、非 CJK 每 4 字符约 1 Token”给出合理近似值，同时在 `recorded_requests` 中保留每一轮发送给模型的完整 `messages` 快照与 `tool_count`，便于单元测试做精准断言。

```python
def estimate_tokens(text: str) -> int:
    # Balanced heuristic covering ASCII words and CJK characters
    cjk = sum(1 for ch in text if "\u4e00" <= ch <= "\u9fff")
    non_cjk = len(text) - cjk
    return max(1, cjk + (non_cjk + 3) // 4)
```

而在 `AgentForgeRuntime.run()` 中，Token 账本在每次 `client.complete()` 返回后立即入账，并同步写入对应 `chat` Span：

```python
turn = self.client.complete(state.messages, [t.openai_schema() for t in self.tools.values()])
state.total_input_tokens += turn.input_tokens
state.total_output_tokens += turn.output_tokens
```

## 动手验证：Fail-Closed 与双模切换实验

### 1. 运行 Fail-Closed 单元测试

**Bash (macOS / Linux)**

```bash
cd content/example-projects/zh-CN/agentforge/examples
python3 -m unittest test_agentforge.AgentForgeTests.test_live_client_fails_closed_without_api_key -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/zh-CN/agentforge/examples
python -m unittest test_agentforge.AgentForgeTests.test_live_client_fails_closed_without_api_key -v
```

`test_live_client_fails_closed_without_api_key` 用 `mock.patch.dict(os.environ, {}, clear=True)` 清空所有环境变量，验证 `OpenAICompatibleClient()` 必须抛出 `ValueError`。

### 2. 用自定义离线脚本检查 `recorded_requests` 与 Token 账本

你可以在终端里直接运行一段内联 Python 验证 `ScriptedMockClient` 如何记录每一轮输入消息并累计 Token：

**Bash (macOS / Linux)**

```bash
python3 -c '
import agentforge_core as af
client = af.ScriptedMockClient([
    af.ModelTurnResult(kind="final", content="Ready.", input_tokens=42, output_tokens=8)
])
rt = af.AgentForgeRuntime(client, [])
st = rt.run(af.AgentState(run_id="m1-check", goal="ping"))
print("tokens:", st.total_input_tokens, st.total_output_tokens, "recorded:", len(client.recorded_requests))
'
```

**PowerShell (Windows)**

```powershell
python -c "import agentforge_core as af; c = af.ScriptedMockClient([af.ModelTurnResult(kind='final', content='Ready.', input_tokens=42, output_tokens=8)]); st = af.AgentForgeRuntime(c, []).run(af.AgentState(run_id='m1-check', goal='ping')); print('tokens:', st.total_input_tokens, st.total_output_tokens, 'recorded:', len(c.recorded_requests))"
```

### 3. 切换 Live 模式调用真实端点（可选）

**Bash (macOS / Linux)**

```bash
export AGENTFORGE_API_KEY="YOUR_API_KEY"
export AGENTFORGE_BASE_URL="https://api.openai.com/v1"
python3 agentforge_core.py --mode live --model gpt-4o-mini
```

**PowerShell (Windows)**

```powershell
$env:AGENTFORGE_API_KEY = "YOUR_API_KEY"
$env:AGENTFORGE_BASE_URL = "https://api.openai.com/v1"
python agentforge_core.py --mode live --model gpt-4o-mini
```

## 工程权衡与常见踩坑

| 维度 | AgentForge 当前实现 | 生产高并发演进方向 | 踩坑提醒 |
|---|---|---|---|
| 退避算法 | 确定性指数退避 `0.5 * (2 ** attempt)` | 指数退避 + **Full Jitter 随机抖动** + 解析响应头 `Retry-After` | 高并发下无抖动退避会引发“惊群效应（Thundering Herd）”，导致所有 worker 在同一毫秒再次打爆网关 |
| 多工具并发调用 | 读取 `tool_calls[0]` 单步调度 | 保留完整 `tool_calls` 列表并按依赖/风险分层并行执行 | OpenAI 协议要求：如果模型一次返回多个 `tool_call_id`，下一轮历史消息中必须为**每一个** ID 都回填 `role: "tool"`，否则 API 会直接报 400 |
| 参数反序列化 | `json.loads(raw_args)` 直接解析 | 捕获 `json.JSONDecodeError` 并转换为结构化错误回传模型自修复 | 小模型或截断输出（`finish_reason == "length"`）常产生半截 JSON，直接抛异常会导致整次任务中断 |
| Token 账本 | 累计 `total_input_tokens` / `total_output_tokens` | 区分 `cached_input_tokens`、推理 Token（`reasoning_tokens`）并接入价格表计算美元成本 | 开启 Prompt Caching 后缓存命中 Token 单价往往低 75%–90%，不区分缓存字段会让 FinOps 估算严重偏高 |
| 连接复用与流式 | 标准库 `urllib.request` 短连接同步阻塞 | `httpx.AsyncClient` HTTP/2 连接池 + SSE 流式首字延迟（TTFT）优化 | 生产同步 `urllib` 会阻塞事件循环；但在教学与零依赖脚本场景下可换来极佳的可移植性 |

> [!warning] 容易忽视的细节：别把 `finish_reason` 当装饰品
> 当模型因为输出长度限制被截断（`finish_reason == "length"`）或命中安全过滤（`finish_reason == "content_filter"`）时，即使 HTTP 返回了 `200 OK`，`content` 或 `tool_calls` 也可能是残缺的。把 `finish_reason` 保留在 `ModelTurnResult` 并写入 OTel Span，能帮你第一时间区分“模型逻辑笨”和“输出被 `max_tokens` 拦腰斩断”。

## 工程自测题

1. **为什么 `OpenAICompatibleClient` 只对 `{429, 500, 502, 503, 504}` 执行退避重试，而对 `400` 和 `401` 立刻抛出异常？如果线上遇到 `429` 但响应头里带了 `Retry-After: 8`，当前实现会有什么隐患？**

<details>
<summary>查看参考答案与解析</summary>

- **故障分类原因**：`400`（请求体/Schema 非法）和 `401`（API Key 无效或过期）属于确定性客户端错误，在请求内容和凭证未修改前重试 N 次结果永远一样，重试只会徒增端到端延迟、掩盖根因并触发风控封禁。`429` 和 `5xx` 则表示配额短暂耗尽或上游节点临时抖动，等待后大概率恢复。
- **忽视 `Retry-After` 的隐患**：当前退避序列仅等待 0.5s 和 1.0s（总计 1.5s），远小于网关声明的 8 秒冷却窗口。结果 2 次重试全都会再次撞上 `429`，不仅白白耗尽重试次数导致任务失败，还可能被部分 API 网关进一步拉长惩罚冷却期。生产改进方案是读取 `exc.headers.get("Retry-After")`，在不超过最大允许等待上限（如 15s）时优先遵守服务端建议，再叠加小幅随机抖动。

</details>

2. **假设在 `OpenAICompatibleClient.__init__` 中把 `require(...)` 改写成 Python 内置的 `assert resolved_key`，什么部署场景下会导致严重线上事故？**

<details>
<summary>查看参考答案与解析</summary>

- 当容器或启动脚本使用 `python -O` 或环境变量 `PYTHONOPTIMIZE=1` 运行时，Python 解释器会在编译字节码阶段直接移除所有 `assert` 语句。
- 一旦 `assert resolved_key` 被移除，缺失 API Key 时 `OpenAICompatibleClient` 仍会被正常构造，`self.api_key` 可能变成 `None` 或空字符串，直到真正发起网络请求（甚至在延迟触发的后台任务里）才出现 `AttributeError` 或发送非法 `Authorization: Bearer None` 请求头，把原本启动期 1 毫秒就能拦截的配置错误拖成运行期事故。因此安全边界、输入契约和 Fail-Closed 检查必须使用显式 `if ... raise`（如 `require()`），绝不能依赖 `assert`。

</details>

3. **在 `AgentForgeRuntime` 里，为什么单测应该主要依赖 `ScriptedMockClient`，但上线前又不能只测 `ScriptedMockClient`？两者的验证边界分别是什么？**

<details>
<summary>查看参考答案与解析</summary>

- **`ScriptedMockClient` 的验证边界**：验证**确定性控制平面**的全部不变量——工具白名单、参数缺失自修复、HITL 摘要校验、检查点序列化恢复、幂等收据去重、步数预算终止、Verifier 打回循环以及 OTel Span 结构。它零成本、零网络抖动、100% 可复现，适合放进每一次 commit 的 CI 门禁。
- **Live 模式评测的验证边界**：`ScriptedMockClient` 无法验证真实 LLM 是否真的能看懂你的工具描述（ACI Schema）、是否会在复杂上下文中出现幻觉参数、或者某次模型版本更新后是否突然不调用工具了。这部分必须由里程碑 6 的离线/在线 Eval 套件配合真实模型以 `Pass@k / Pass^k` 统计指标来把关。

</details>

4. **观察 `OpenAICompatibleClient.complete()` 中的 `first = tool_calls[0]`：如果真实模型在一次回复里并行返回了 2 个 `tool_calls`（例如同时查两篇文档），直接只取 `tool_calls[0]` 在发下一轮请求给 OpenAI API 时会发生什么？应如何改造 `ModelTurnResult`？**

<details>
<summary>查看参考答案与解析</summary>

- **会发生什么**：OpenAI Chat Completions 协议规定，只要你在历史消息中追加了一条带有 N 个 `tool_calls` 的 `assistant` 消息，紧随其后就必须附上对应这 N 个 `tool_call_id` 的 N 条 `role: "tool"` 消息；如果只执行了第 1 个而遗漏了第 2 个 ID，下一轮请求会直接被服务端以 `400 Bad Request (An assistant message with 'tool_calls' must be followed by tool messages responding to each 'tool_call_id')` 拒绝。
- **改造方向**：将 `ModelTurnResult` 中的单工具字段升级为 `tool_calls: tuple[ToolCallRequest, ...] = ()`；在 `AgentForgeRuntime` 中先原样记录带完整 `tool_calls` 的 `assistant` 消息，再按序（或按只读并发 + 写操作串行审批）执行全部调用并补齐每一条对应的 `tool` 消息。

</details>

## 导航与配套课程

- 上一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/index|AgentForge 总览]] · 下一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/02-受控工具运行时、审批与检查点恢复|02 受控工具运行时、审批与检查点恢复]]
- 配套课程：[[Knowledge/AI Agent Engineer/docs-CN/LLM API集成/00-目录|LLM API 集成]] · [[Knowledge/AI Agent Engineer/docs-CN/现代LLM与推理模型/00-目录|现代 LLM 与推理模型]] · [[Knowledge/AI Agent Engineer/docs-CN/数据契约与数据结构/00-目录|数据契约与数据结构]] · [[Knowledge/AI Agent Engineer/docs-CN/API与系统工程/00-目录|API 与系统工程基础]]

## 参考资料

- [OpenAI API Reference — Chat Completions & Tool Calls](https://platform.openai.com/docs/api-reference/chat)
- [RFC 9110 — HTTP Semantics (Status Codes 429, 500–504 & Retry-After)](https://www.rfc-editor.org/rfc/rfc9110)
- [AWS Builders' Library — Timeouts, Retries, and Backoff with Jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
- [Python 3.12 Documentation — typing.Protocol & urllib.request](https://docs.python.org/3/library/typing.html#typing.Protocol)
