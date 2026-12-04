---
title: "06 Pass@k/Pass^k 评测与 OTel GenAI 追踪"
tags:
  - AgentForge
  - Agent评测
  - Pass@k
  - Pass^k
  - OpenTelemetry
  - 可观测性
  - LLMOps
difficulty: advanced
estimated_minutes: 35
lang: zh-CN
translation_key: examples/agentforge/06-Pass-k可靠性评测与OTel-GenAI追踪.md
translation_route: en/examples/agentforge/06-pass-k-evaluation-and-otel-genai-tracing
translation_default_route: zh-CN/examples/agentforge/06-Pass-k可靠性评测与OTel-GenAI追踪
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
---

# 06 Pass@k/Pass^k 评测与 OTel GenAI 追踪

> [!abstract] 核心心智模型
> - **`Pass@k` 衡量能力上限，`Pass^k` 衡量生产可靠性——同一个 Agent 在这两个指标上可以差出半个银河**：面对 5 次尝试成功 4 次（单次成功率 80%）的 Agent，`Pass@3 = 1.000` 看起来像满分，而 `Pass^3 = 0.512` 意味着连续服务 3 次有一半概率翻车。
> - **没有结构化 Trace 的 Agent 就是黑盒**：用 OpenTelemetry GenAI 语义约定（`gen_ai.operation.name = invoke_agent | chat | execute_tool`）把每一次推理、工具调用、检查点暂停与恢复串成父子 Span 树，才能把模糊的“Agent 变慢/变笨”拆解为可量化的延迟、Token 与错误类型。
> - **默认隐私最小化（`capture_content=False`）是可观测性的安全底线**：生产追踪默认只采集拓扑结构、延迟、模型名、Token 账本、工具名与错误类型，不把含 PII 或机密代码的原始提示词全量打进日志平台；内容采集必须显式按需开启并配套脱敏。

## 问题与直觉：为什么“评测集刷到 95%”的 Agent 一上线就被用户差评？

在 Agent 交付的最后一公里，工程团队最常踩两个看似毫不相关、实则同源的坑：

1. **拿探索型指标当上线 SLA**：很多团队沿用代码生成时代的 `Pass@k`（试 $k$ 次只要中 1 次就算过）汇报进展。可真实业务里的客服退款、工单派发或自动发布 Agent 根本不会让客户忍受“点三次重试总有一次成功”——用户期待的是连续多次都稳定可靠。正如 `agentforge_core.py` 演示知识库里的那条发布政策所写：**`Production deploys require Pass^3 >= 0.80`**。
2. **线上出事故时只有一坨非结构化文本日志**：用户反馈“刚刚那次发布审批卡住了，而且耗时 14 秒”，值班工程师翻遍容器日志，只能看到零散的 `print()`，根本查不清那 14 秒是卡在模型 `chat` 推理、工具 `execute_tool` 执行，还是因为第 1 次尝试在 `waiting_approval` 处暂停、恢复后又多跑了一轮。

AgentForge 里程碑 6 用 `compute_pass_metrics` 和 `GenAITracer` 补齐了这最后一块闭环拼图：**既能用正确的统计口径守住发布门禁，又能用行业标准 OTel GenAI Span 透视每一次运行轨迹**。

## 架构与核心机制

### 1. OpenTelemetry GenAI 三层 Span 树（还原 `run_demo` 的真实 7 条 Span）

还记得我们在 [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/index|总览页]] 运行 `python agentforge_core.py --mode mock` 时输出里的 `"spans": 7` 吗？下面这张图精准还原了同一次 `trace_id="demo-trace-001"` 下那 7 条 Span 的父子层级关系：

```mermaid
flowchart TD
    Trace["Trace ID: demo-trace-001 (capture_content=False)"]

    subgraph Run1["阶段一：首次运行至 HITL 暂停"]
        S1["Span #1: invoke_agent (status=OK, final_phase=waiting_approval)"]
        S2["Span #2: chat (step=1, in=120, out=28, finish=stop)"]
        S3["Span #3: execute_tool (gen_ai.tool.name=search_kb, status=OK)"]
        S4["Span #4: chat (step=2, in=210, out=32 -> 触发写审批暂停)"]
        S1 --> S2
        S1 --> S3
        S1 --> S4
    end

    subgraph Run2["阶段二：检查点恢复与审批放行"]
        S5["Span #5: invoke_agent (status=OK, final_phase=completed)"]
        S6["Span #6: execute_tool (gen_ai.tool.name=deploy_release, status=OK)"]
        S7["Span #7: chat (step=3, in=260, out=24, finish=stop)"]
        S5 --> S6
        S5 --> S7
    end

    Trace --> S1
    Trace --> S5
```

留意跨检查点恢复时的分布式追踪语义：两个 `invoke_agent` 根 Span 共享同一个 `trace_id`，既清晰记录了“第一次执行在 `waiting_approval` 挂起”与“审批后恢复执行到 `completed`”两段真实墙钟时间（避免把人类 2 小时审批等待错算进工具延迟），又把完整的端到端因果链缝合在同一条 Trace 里。

### 2. `Pass@k` 与 `Pass^k` 的数学直觉对比

假设我们对同一个任务独立运行 $n$ 次试验，其中成功 $c$ 次，样本单次成功率为 $\hat{p} = c / n$：

1. **无偏 $\text{Pass@}k$（Chen et al., Codex）**：从 $n$ 次结果中不放回抽取 $k$ 次，**至少成功 1 次**的概率：

$$\text{Pass@}k = 1 - \frac{\binom{n - c}{k}}{\binom{n}{k}}$$

当失败总数 $n - c < k$ 时，抽 $k$ 次不可能全失败，因此 $\text{Pass@}k = 1.0$。

2. **$\text{Pass}^k$（Yao et al., $\tau$-bench）**：独立运行 $k$ 次**全部连续成功**的可靠性：

$$\text{Pass}^k = \hat{p}^k = \left(\frac{c}{n}\right)^k$$

把 `test_pass_at_k_and_pass_pow_k_metrics` 中的真实样本 `[True, True, True, False, True]`（$n=5, c=4, k=3$）代进去看看惊人的反差：

- 单次通过率 $\hat{p} = 4 / 5 = 0.8000$
- $\text{Pass@}3 = 1.0000$（因为总失败次数只有 1 次 $< 3$，任取 3 次必有成功！）
- $\text{Pass}^3 = 0.8^3 = 0.5120$（连续跑 3 次全部成功的概率刚过一半！）

反推一下：如果业务 SLA 要求 $\text{Pass}^3 \ge 0.80$，你的 Agent 单次成功率必须达到：

$$p \ge 0.80^{1/3} \approx 0.9283 \text{（92.8\%）}$$

如果要求 $\text{Pass}^5 \ge 0.90$，单次成功率更是必须推到 $0.90^{1/5} \approx 0.9791$（**97.9%**）！这就是为什么生产可靠性工程绝不能只看单次 Demo 演示，而必须把 `Pass^k` 写进 CI 发布门禁。

## 核心代码拆解

### 1. 零依赖 OTel GenAI 语义约定追踪器（`GenAISpan` & `GenAITracer`）

看 [agentforge_core.py](examples/agentforge_core.py) 第 66–132 行：

```python
@dataclass
class GenAISpan:
    trace_id: str
    span_id: str
    parent_span_id: str | None
    name: str
    operation_name: str
    start_ns: int
    end_ns: int = 0
    status: str = "OK"
    attributes: dict[str, Any] = field(default_factory=dict)

    def to_otlp_dict(self) -> dict[str, Any]:
        return {
            "trace_id": self.trace_id,
            "span_id": self.span_id,
            "parent_span_id": self.parent_span_id,
            "name": self.name,
            "start_time_unix_nano": self.start_ns,
            "end_time_unix_nano": self.end_ns,
            "status": self.status,
            "attributes": {
                "gen_ai.operation.name": self.operation_name,
                **self.attributes,
            },
        }
```

留意三个贴合 OpenTelemetry GenAI 规范的细节：
- **标准属性命名**：严格采用 `gen_ai.operation.name`（`invoke_agent` / `chat` / `execute_tool`）、`gen_ai.conversation.id`、`gen_ai.response.model`、`gen_ai.usage.input_tokens`、`gen_ai.usage.output_tokens`、`gen_ai.response.finish_reasons`、`gen_ai.tool.name` 以及异常时的 `error.type`。未来接入 Grafana Tempo、Jaeger、Langfuse 或 Arize Phoenix 时，OTel Collector 能零适配直接识别和聚合。
- **单调结束时间保护**：`span.end_ns = max(span.start_ns, time.time_ns())`，避免某些系统时钟同步微调导致负耗时 Span。
- **默认关闭原始文本采集**：`GenAITracer(..., capture_content: bool = False)`，符合 OTel GenAI 安全建议（默认不把 Prompt/Completion 原文写入 Span 属性，降低敏感信息泄漏与存储成本）。

### 2. `compute_pass_metrics` 实现

```python
def compute_pass_metrics(trial_outcomes: list[bool], k: int) -> dict[str, float]:
    """Compute both Pass@k (at least 1 success in k) and Pass^k (all k consecutive succeed)."""
    n = len(trial_outcomes)
    require(n >= k >= 1, f"Need n >= k >= 1, got n={n}, k={k}")
    c = sum(1 for ok in trial_outcomes if ok)
    pass_rate = c / n
    # Unbiased Pass@k estimator (Chen et al., Codex)
    if n - c < k:
        pass_at_k = 1.0
    else:
        pass_at_k = 1.0 - (math.comb(n - c, k) / math.comb(n, k))
    # Pass^k estimator (Yao et al., TAU-bench): reliability across k independent runs
    pass_pow_k = pass_rate ** k
    return {
        "trials": float(n),
        "successes": float(c),
        "pass_rate": round(pass_rate, 4),
        f"pass@{k}": round(pass_at_k, 4),
        f"pass^{k}": round(pass_pow_k, 4),
    }
```

在实现细节上，`math.comb(n - c, k) / math.comb(n, k)` 利用 Python 任意精度整数避免手工阶乘溢出，而 `require(n >= k >= 1, ...)` 防止传入 `k=0` 或试验次数少于 `k` 时产生无意义结果。

## 动手验证：导出完整 OTLP JSON 与对比不同可靠性曲线

### 1. 运行里程碑 6 的两项单测与全量回归套件

**Bash (macOS / Linux)**

```bash
cd content/example-projects/zh-CN/agentforge/examples
python3 -m unittest \
  test_agentforge.AgentForgeTests.test_pass_at_k_and_pass_pow_k_metrics \
  test_agentforge.AgentForgeTests.test_mock_demo_completes_cleanly -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/zh-CN/agentforge/examples
python -m unittest `
  test_agentforge.AgentForgeTests.test_pass_at_k_and_pass_pow_k_metrics `
  test_agentforge.AgentForgeTests.test_mock_demo_completes_cleanly -v
```

### 2. 导出真实 OTLP Span 列表并观察 `Pass@k` vs `Pass^k` 悬崖

**Bash (macOS / Linux)**

```bash
python3 -c '
import json, agentforge_core as af

for label, outcomes in [
    ("60% agent", [True]*6 + [False]*4),
    ("80% agent", [True]*8 + [False]*2),
    ("95% agent", [True]*19 + [False]*1),
]:
    print(label, af.compute_pass_metrics(outcomes, k=3))

tracer = af.GenAITracer(trace_id="inspect-001")
tools = [af.ToolDefinition("ping", "Echo", ("msg",), "read", lambda a: {"echo": a["msg"]})]
client = af.ScriptedMockClient([
    af.ModelTurnResult("tool_call", "calling", "ping", {"msg": "ok"}, "c1", 40, 12),
    af.ModelTurnResult("final", "done", input_tokens=70, output_tokens=9),
])
af.AgentForgeRuntime(client, tools, tracer=tracer).run(af.AgentState(run_id="r-trace", goal="ping"))
print(json.dumps(tracer.export_otlp_json(), indent=2))
'
```

**PowerShell (Windows)**

```powershell
python -c "import json, agentforge_core as af; [print(lbl, af.compute_pass_metrics(out, k=3)) for lbl, out in [('60% agent', [True]*6+[False]*4), ('80% agent', [True]*8+[False]*2), ('95% agent', [True]*19+[False]*1)]]; tracer = af.GenAITracer(trace_id='inspect-001'); tools = [af.ToolDefinition('ping', 'Echo', ('msg',), 'read', lambda a: {'echo': a['msg']})]; client = af.ScriptedMockClient([af.ModelTurnResult('tool_call', 'calling', 'ping', {'msg': 'ok'}, 'c1', 40, 12), af.ModelTurnResult('final', 'done', input_tokens=70, output_tokens=9)]); af.AgentForgeRuntime(client, tools, tracer=tracer).run(af.AgentState(run_id='r-trace', goal='ping')); print(json.dumps(tracer.export_otlp_json(), indent=2))"
```

观察输出结果：
- `60% agent`：`pass@3 = 0.9667`，而 `pass^3 = 0.216`；
- `80% agent`：`pass@3 = 1.0`，而 `pass^3 = 0.512`；
- `95% agent`：`pass@3 = 1.0`，而 `pass^3 = 0.8574` —— 只有把单次成功率推到 95% 级别，`Pass^3` 才稳稳越过 0.80 的生产发布红线！

## 工程权衡与生产加固路线图

完成全部 6 个里程碑后，你已经手握一套完整的双模 Agent 控制平面。若要把 AgentForge 真正推向企业生产流量，请按这张对照表逐项完成工业级加固：

| 里程碑 | AgentForge 教学基线 | 生产加固必做清单 |
|---|---|---|
| **M1 Provider** | 同步 `urllib.request` + 固定指数退避 | 异步连接池 + Full Jitter + 遵守 `Retry-After` + 多模型网关回退 + Prompt Cache 账本 |
| **M2 Runtime** | 内存 `AgentState` + 规范 JSON 检查点 | 持久化状态库（PostgreSQL / Temporal）+ 单次有效审批 Nonce + 端到端透传 `Idempotency-Key` |
| **M3 RAG & Memory** | 内存 Pre-Filter + `hash_embed` + 正则防投毒 | 分租户物理索引 + 神经 Embedding + Cross-Encoder Rerank + 事实冲突 Upsert + 内容隔离模板 |
| **M4 MCP 2026** | 环回 `ThreadingHTTPServer` + 内存 `tasks` 字典 | 共享 Redis 任务队列 + UUID 任务号与租户鉴权 + OAuth 2.1 + 同步校验 `Mcp-Method` 与 `Mcp-Name` |
| **M5 Coding Harness** | 进程内 `Path.resolve()` 沙箱 + 本地验证回调 | 临时容器 / Firecracker MicroVM + 只读挂载验收测试（防 Reward Hacking）+ 原子文件替换 |
| **M6 Eval & OTel** | 内存 `GenAITracer` + `Pass@k / Pass^k` 计算 | OTLP/gRPC Collector + 尾部采样（全量保留错误与慢 Trace）+ PII 自动脱敏 + CI 回归门禁（`Pass^3 >= 0.80` + 红队用例 0 绕过） |

## 工程自测题

1. **产品经理看到评测报告里 `Pass@3 = 0.99` 非常高兴，准备明天全量上线自动财务报销 Agent。作为负责系统的工程师，你应该用什么数据和逻辑劝住这次发布？**

<details>
<summary>查看参考答案与解析</summary>

- `Pass@3` 衡量的是“给 3 次机会至少成功 1 次”，适合人类从多份候选代码里挑一份的辅助场景，但财务报销是面向真实资金流的高可靠性任务，必须看 **`Pass^k`**（连续 $k$ 次无失误）。
- 举反例算账：哪怕单次成功率只有 78%，在 10 次试验中 `Pass@3` 依然高达 `0.99+`，但它的 `Pass^3` 只有 $0.78^3 \approx 0.475$ —— 每连续处理 3 笔报销就有超过一半概率出错。上线前必须将门禁切换为 `Pass^k`（外加红队越权测试通过率 100% 与写操作 HITL 审批）。

</details>

2. **在 `GenAITracer` 中，为什么 `capture_content` 的默认值是 `False`，而不是为了排查方便默认设为 `True`？如果线上确实需要定位某类棘手的提示词 Bug，应该怎样安全地开启内容采集？**

<details>
<summary>查看参考答案与解析</summary>

- **默认关闭的原因**：用户输入、RAG 检索片段和工具返回值里频繁夹杂客户身份证号、手机号、合同条款、源码甚至意外泄露的凭证。如果追踪系统默认全量上报原文，遥测平台（通常对整个研发与运维团队开放）会立刻变成一个不受管控的 PII 与机密数据大仓库，同时还带来 10 倍以上的存储和网络开销。
- **安全开启方式**：仅在预发/红队环境开启，或在线上采用**白名单调试会话 + 采集前 PII/Secret 自动脱敏管道 + 独立加密短周期存储（如 7 天自动 TTL 销毁）**，与常规指标和结构化 Span 严格隔离。

</details>

3. **对比 `compute_pass_metrics` 中的 `pass_pow_k = pass_rate ** k` 与精确无放回估计 $\binom{c}{k}/\binom{n}{k}$：当样本量很小（例如 $n=5, c=4, k=3$）时两者有什么差异？生产离线 Eval 通常应该把每个任务的重复试验次数 $n$ 设为多少？**

<details>
<summary>查看参考答案与解析</summary>

- 当 $n=5, c=4, k=3$ 时：
  - 有放回 / i.i.d. 估计 $\hat{p}^3 = 0.8^3 = 0.512$；
  - 精确无放回估计 $\binom{4}{3}/\binom{5}{3} = 4/10 = 0.400$。
  - 当 $n$ 较小且接近 $k$ 时，无放回估计更保守，而 $\hat{p}^k$ 对应假设真实单次成功率为 $p$ 的独立同分布伯努利试验。
- **生产建议**：每个高风险关键任务至少运行 $n \ge 5\text{–}10$ 次独立采样（在非零温度或真实动态工具环境下），同时配合整个评测集上的汇总均值与 95% 置信区间（Bootstrap CI），避免单次偶发抖动导致错误放行或误拦截发布。

</details>

4. **在 `AgentForgeRuntime.run()` 里，如果一个工具执行抛出异常，为什么我们要同时把 `execute_tool` Span 标为 `status="ERROR"` 并记录 `error.type`，而不是等整个 `invoke_agent` 失败时再记录错误？**

<details>
<summary>查看参考答案与解析</summary>

- 因为正如里程碑 2 所示，工具异常会被转成结构化观察值回传模型，模型很可能在下一轮修复参数并最终让整个 `invoke_agent` 以 `status="OK"` 收尾！
- 如果不单独在子 Span 上标 `status="ERROR"` 与 `error.type`，你从顶层成功率指标上看一切风平浪静，却完全察觉不到某个下游工具已经出现 35% 的 `TimeoutError` 或 `ValueError`——这种“被模型自愈掩盖的隐性工具退化”会默默让 Token 账单和端到端延迟翻倍。

</details>

## 导航与配套课程

- 上一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/05-编码Harness沙箱与测试验证器闭环|05 编码 Harness 沙箱与测试验证器闭环]] · 返回：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/index|AgentForge 总览]]
- 配套课程：[[Knowledge/AI Agent Engineer/docs-CN/评测体系/00-目录|Agent 评测体系与回归闭环]] · [[Knowledge/AI Agent Engineer/docs-CN/Benchmark设计/00-目录|Benchmark 设计与防污染评测]] · [[Knowledge/AI Agent Engineer/docs-CN/运行监控与OTel可观测性/00-目录|可观测性、OTel 追踪与运行监控]] · [[Knowledge/AI Agent Engineer/docs-CN/LLMOps/00-目录|LLMOps、发布治理与成本工程]] · [[Knowledge/AI Agent Engineer/docs-CN/隐私工程与AI治理/00-目录|隐私工程、合规与 AI 治理]]

## 参考资料

- [Chen et al. (2021) — Evaluating Large Language Models Trained on Code (Codex / Unbiased Pass@k, arXiv:2107.03374)](https://arxiv.org/abs/2107.03374)
- [Yao et al. (2024) — τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains (Pass^k, arXiv:2406.12045)](https://arxiv.org/abs/2406.12045)
- [OpenTelemetry — Semantic Conventions for Generative AI Systems (`gen_ai.*`)](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
- [OpenTelemetry — GenAI Agent Spans (`invoke_agent`, `chat`, `execute_tool`)](https://opentelemetry.io/docs/specs/semconv/gen-ai/gen-ai-agent-spans/)
