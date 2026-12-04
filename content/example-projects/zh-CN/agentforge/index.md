---
title: "AgentForge：端到端双模 AI Agent 渐进式工程项目"
aliases:
  - AgentForge 总览
  - AgentForge Capstone CN
tags:
  - AgentForge
  - Agent工程
  - 综合项目
  - 渐进式实战
difficulty: intermediate
estimated_minutes: 30
lang: zh-CN
translation_key: examples/agentforge/index.md
translation_route: en/examples/agentforge
translation_default_route: zh-CN/examples/agentforge
site_page: example-library
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
---

# AgentForge：从零依赖离线回放到生产级双模 AI Agent

> [!abstract] 核心心智模型
> - **一个确定性控制平面，驱动一个概率性模型客户端**：AgentForge 把状态机、预算、幂等收据、审批门禁与验证器牢牢握在确定性 Python 代码里，让 LLM 只负责在受控边界内做推理与决策。
> - **双模切换（`--mode mock` / `--mode live`）是工程可测性的前提**：离线 CI 使用 `ScriptedMockClient` 零密钥、毫秒级回放完整轨迹；线上通过仅依赖标准库 `urllib.request` 的 `OpenAICompatibleClient` 无缝接入任意 OpenAI 兼容接口（OpenAI、DeepSeek、Ollama、OpenRouter 等）。
> - **六个里程碑逐层叠加，而非六个割裂 Demo**：从 Provider 客户端、受控工具运行时、ACL 混合 RAG 与抗投毒记忆，到无状态 MCP 2026 协议、编码沙箱验证闭环，最后以 `Pass@k / Pass^k` 评测与 OpenTelemetry GenAI 追踪收官，全部运行在同一个可测试代码基线 [agentforge_core.py](examples/agentforge_core.py) 之上。

## 为什么构建 AgentForge？

很多工程师学完 Prompt、RAG、Tool Calling 和 MCP 之后，仍然觉得离“上线一个能扛住真实流量、可回放、可审计的 Agent”隔着一层玻璃。根源通常有两个：

1. **碎片化 Demo 掩盖了系统耦合**：单独写一个 BM25 检索脚本很简单，单独调一次 Function Calling 也很简单；但当它们放进同一个运行时后，问题会立刻集中爆发——检索出来的文档带提示词注入怎么办？写操作刚发出去进程崩溃了、重试会不会重复扣款或重复部署？模型嘴上说“改好了”其实单测还挂着怎么办？
2. **过度绑定真实 API 导致测试沦为玄学**：如果每跑一次回归测试都要花钱调在线模型，CI 既慢又不稳定，团队很快就会放弃自动化测试，退化成“上线前人工聊两句碰运气”。

**AgentForge** 正是为打通这两层隔阂而设计的渐进式旗舰实战项目。与本库另一个侧重“阅读上游开源源码”的项目（nanobot）不同，AgentForge 是一套**面向软件工程师从第一性原理亲手组装的最小生产控制平面**（约 930 行纯 Python 标准库代码，零第三方包依赖，9 项自动化单元与本地回环测试全量通过）。你可以把它当成“Agent 工程解剖台”：每一行代码都能单步调试，每一个设计决策都直接映射到知识库的正式课程。

## 端到端系统架构

下面这张架构图展示了 AgentForge 六个里程碑如何围绕核心控制平面 `AgentForgeRuntime` 协同运转：

```mermaid
flowchart TB
    User["用户目标 / CLI 入口 (--mode mock | live)"] --> Runtime["AgentForgeRuntime (确定性控制平面)"]

    subgraph M1["里程碑 1：双模推理与账本"]
        Protocol["ModelClient 协议接口"]
        Mock["ScriptedMockClient (离线确定性回放)"]
        Live["OpenAICompatibleClient (urllib + 指数退避)"]
        Protocol --- Mock
        Protocol --- Live
    end

    subgraph M2["里程碑 2：受控工具、审批与恢复"]
        Registry["ToolDefinition (ACI Schema + read/write 分级)"]
        HITL["SHA-256 意图摘要 & HITL 暂停/恢复"]
        Idem["Idempotency Receipts (幂等收据表)"]
        State["AgentState Checkpoints (JSON 持久化)"]
    end

    subgraph M3["里程碑 3：知识与记忆层"]
        RAG["HybridRetriever (租户/ACL 预过滤 + BM25 + Dense + RRF)"]
        Mem["TieredMemoryStore (ASI06 防投毒 + 分层压缩)"]
    end

    subgraph M4["里程碑 4：开放协议扩展"]
        MCP["StatelessMCP2026Server (Mcp-Method 路由 + Tasks 202 异步轮询)"]
    end

    subgraph M5["里程碑 5：编码沙箱与验证闭环"]
        Harness["WorkspaceHarness (路径防逃逸 + 唯一替换补丁)"]
        Verifier["外部确定性 Verifier (拦截过早结束)"]
    end

    subgraph M6["里程碑 6：评测与可观测性"]
        Tracer["GenAITracer (OTel gen_ai.* Span 导出)"]
        Eval["compute_pass_metrics (Pass@k vs Pass^k)"]
    end

    Runtime <--> Protocol
    Runtime --> Registry
    Registry --> HITL
    HITL --> Idem
    Runtime <--> State
    Idem --> RAG
    Idem --> Mem
    Idem --> MCP
    Idem --> Harness
    Runtime --> Verifier
    Verifier -- "未通过：打回继续修复" --> Runtime
    Runtime --> Tracer
    Tracer --> Eval
```

请留意图中最关键的一条数据流边界：**模型输出永远不会直接触发外部副作用**。当 `ModelClient.complete()` 返回一个 `tool_call` 时，请求必须依次经过工具白名单校验、必填参数检查、风险分级（`read` vs `write`）、意图摘要比对（写操作暂停并持久化检查点等待人工确认）以及幂等收据去重，才能真正触达业务函数；工具返回结果则统一打上 `trust_label: "untrusted_tool_output"` 信任标签，从机制上阻断间接提示词注入污染控制流或长期记忆。

## 5 分钟快速上手：零密钥离线运行与在线切换

整个项目只需 **Python 3.12+**，无需安装任何第三方库。源码与测试脚本位于当前目录的 `examples/` 子目录下：

- 核心实现：[agentforge_core.py](examples/agentforge_core.py)
- 自动化测试：[test_agentforge.py](examples/test_agentforge.py)

### 1. 运行全部 9 项单元与本地回环测试（零密钥）

该测试套件覆盖了 ACL 租户隔离检索、记忆投毒拦截与压缩、HITL 检查点恢复与幂等性、工作区沙箱与唯一补丁、验证器拦截过早完成、真实本地环回 HTTP 上的 MCP 2026 协议与异步任务、`Pass@k / Pass^k` 指标以及缺失 API Key 时的 Fail-Closed 保护。

**Bash (macOS / Linux)**

```bash
cd content/example-projects/zh-CN/agentforge/examples
python3 -m unittest discover -s . -p "test_*.py" -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/zh-CN/agentforge/examples
python -m unittest discover -s . -p "test_*.py" -v
```

预期会看到 9 项测试在 1 秒内全部 `ok`：

```text
test_hitl_checkpoint_resume_and_idempotency ... ok
test_hybrid_retriever_enforces_acl_and_tenant_isolation ... ok
test_live_client_fails_closed_without_api_key ... ok
test_memory_blocks_poisoning_and_compacts_episodes ... ok
test_mock_demo_completes_cleanly ... ok
test_pass_at_k_and_pass_pow_k_metrics ... ok
test_stateless_mcp_2026_loopback_and_tasks ... ok
test_verifier_loop_rejects_premature_finish ... ok
test_workspace_coding_harness_sandbox_and_unique_patch ... ok
----------------------------------------------------------------------
Ran 9 tests in 0.543s

OK
```

### 2. 运行离线双模 Demo（`--mode mock`）

离线模式使用脚本化回合完整演示“查发布 SLA 政策（只读）→ 申请部署 `v3.0.0`（写操作触发 HITL 暂停）→ 序列化检查点并反序列化恢复 → 核验 SHA-256 摘要后放行执行 → 汇总 OTel Span 与 `Pass@k / Pass^k` 评测样本”：

**Bash (macOS / Linux)**

```bash
python3 agentforge_core.py --mode mock
```

**PowerShell (Windows)**

```powershell
python agentforge_core.py --mode mock
```

典型输出（字段结构与离线实测一致）：

```json
{
  "mode": "mock",
  "final_phase": "completed",
  "stop_reason": "model_final",
  "final_answer": "Release v3.0.0 deployed after policy check and HITL approval.",
  "spans": 7,
  "eval_sample": {
    "trials": 5.0,
    "successes": 4.0,
    "pass_rate": 0.8,
    "pass@3": 1.0,
    "pass^3": 0.512
  }
}
```

### 3. 切换至真实 OpenAI 兼容 API（`--mode live`）

准备好任意兼容 `/chat/completions` 的服务凭证后，只需通过环境变量注入密钥与端点，无需修改一行业务代码。如果未设置 `AGENTFORGE_API_KEY` 或 `OPENAI_API_KEY`，客户端会在构造阶段立即 Fail-Closed 抛出 `ValueError`，绝不悄无声息地退化为假数据。

**Bash (macOS / Linux)**

```bash
export OPENAI_API_KEY="YOUR_API_KEY"
# 可选：切换至 DeepSeek、OpenRouter 或本地 Ollama 兼容端点
export OPENAI_BASE_URL="https://api.openai.com/v1"
python3 agentforge_core.py --mode live --model gpt-4o-mini
```

**PowerShell (Windows)**

```powershell
$env:OPENAI_API_KEY = "YOUR_API_KEY"
# 可选：切换至 DeepSeek、OpenRouter 或本地 Ollama 兼容端点
$env:OPENAI_BASE_URL = "https://api.openai.com/v1"
python agentforge_core.py --mode live --model gpt-4o-mini
```

> [!tip] 为什么同时支持 `AGENTFORGE_API_KEY` 和 `OPENAI_API_KEY`？
> 在工程实践里，本地终端经常全局配置了 `OPENAI_API_KEY`。允许项目专属变量 `AGENTFORGE_API_KEY` 与 `AGENTFORGE_BASE_URL` 优先覆盖通用变量，可以避免实验切换模型网关时误影响其他终端工具。

## 六阶段渐进式学习路线图

建议按顺序逐篇精读并动手改动代码，每完成一个里程碑，都对照 `test_agentforge.py` 中对应的断言验证你的理解。

| 里程碑 | 导学章节 | 核心源码符号（`agentforge_core.py`） | 对应测试（`test_agentforge.py`） | 配套正式课程 |
|---|---|---|---|---|
| **M1** | [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/01-双模Provider客户端与Token账本\|01 双模 Provider 客户端与 Token 账本]] | `ModelClient`, `ModelTurnResult`, `ScriptedMockClient`, `OpenAICompatibleClient`, `estimate_tokens` | `test_live_client_fails_closed_without_api_key` | [[Knowledge/AI Agent Engineer/docs-CN/LLM API集成/00-目录\|LLM API 集成]]、[[Knowledge/AI Agent Engineer/docs-CN/现代LLM与推理模型/00-目录\|现代 LLM 与推理模型]] |
| **M2** | [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/02-受控工具运行时、审批与检查点恢复\|02 受控工具运行时、审批与检查点恢复]] | `ToolDefinition`, `AgentState`, `AgentForgeRuntime`, `_execute_tool_with_idempotency` | `test_hitl_checkpoint_resume_and_idempotency` | [[Knowledge/AI Agent Engineer/docs-CN/Tool Calling/00-目录\|Tool Calling]]、[[Knowledge/AI Agent Engineer/docs-CN/Agent核心/00-目录\|Agent 核心]] |
| **M3** | [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/03-ACL混合RAG与抗投毒分层记忆\|03 ACL 混合 RAG 与抗投毒分层记忆]] | `KnowledgeDoc`, `HybridRetriever`, `hash_embed`, `TieredMemoryStore`, `INJECTION_PATTERNS` | `test_hybrid_retriever_enforces_acl_and_tenant_isolation`, `test_memory_blocks_poisoning_and_compacts_episodes` | [[Knowledge/AI Agent Engineer/docs-CN/知识库与向量检索/00-目录\|知识库与向量检索]]、[[Knowledge/AI Agent Engineer/docs-CN/RAG/00-目录\|RAG]]、[[Knowledge/AI Agent Engineer/docs-CN/Agent记忆系统/00-目录\|Agent 记忆系统]] |
| **M4** | [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/04-无状态MCP-2026服务与Tasks扩展\|04 无状态 MCP 2026 服务与 Tasks 扩展]] | `StatelessMCP2026Server`, `mcp_post` | `test_stateless_mcp_2026_loopback_and_tasks` | [[Knowledge/AI Agent Engineer/docs-CN/MCP/00-目录\|MCP]]、[[Knowledge/AI Agent Engineer/docs-CN/多Agent协作与互操作协议/00-目录\|多 Agent 协作与互操作协议]] |
| **M5** | [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/05-编码Harness沙箱与测试验证器闭环\|05 编码 Harness 沙箱与测试验证器闭环]] | `WorkspaceHarness`, `AgentForgeRuntime.verifier` | `test_workspace_coding_harness_sandbox_and_unique_patch`, `test_verifier_loop_rejects_premature_finish` | [[Knowledge/AI Agent Engineer/docs-CN/Coding Agent与Harness工程/00-目录\|Coding Agent 与 Harness 工程]]、[[Knowledge/AI Agent Engineer/docs-CN/环境型Agent与沙箱/00-目录\|环境型 Agent 与沙箱]] |
| **M6** | [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/06-Pass-k可靠性评测与OTel-GenAI追踪\|06 Pass@k/Pass^k 评测与 OTel GenAI 追踪]] | `GenAISpan`, `GenAITracer`, `compute_pass_metrics` | `test_pass_at_k_and_pass_pow_k_metrics`, `test_mock_demo_completes_cleanly` | [[Knowledge/AI Agent Engineer/docs-CN/评测体系/00-目录\|评测体系]]、[[Knowledge/AI Agent Engineer/docs-CN/运行监控与OTel可观测性/00-目录\|运行监控与 OTel 可观测性]]、[[Knowledge/AI Agent Engineer/docs-CN/LLMOps/00-目录\|LLMOps]] |

## 工程边界与诚实取舍

AgentForge 是为了教学与架构原型验证而刻意保持**零第三方依赖**的参考实现。阅读本系列时，你需要清楚哪些机制已经是生产级骨架，哪些部件在上线前必须替换为工业基础设施：

| 子系统 | AgentForge 参考实现 | 生产环境升级路径 |
|---|---|---|
| HTTP 传输层 | 标准库 `urllib.request` 同步请求 | `httpx.AsyncClient` 连接池、流式 SSE、断路器与多供应商故障转移 |
| 状态检查点 | 内存 `AgentState` 序列化为规范 JSON | PostgreSQL / Redis / Temporal 持久化事件日志与分布式租约锁 |
| 稠密向量检索 | 32 维确定性 SHA-256 哈希投影（零依赖离线可测） | 神经 Embedding 模型 + 混合索引向量数据库 + 交叉编码器 Reranker |
| 沙箱隔离 | 进程内 `Path.resolve()` 路径防逃逸边界 | 容器（Docker/gVisor）或微虚拟机（Firecracker）+ 只读挂载 + 网络出口白名单 |
| OTel 追踪导出 | 内存 `GenAITracer` 导出标准 OTLP JSON | OpenTelemetry SDK + OTLP/gRPC Collector + 采样策略与 PII 脱敏管道 |

这种“**先用零依赖代码把协议契约与不变量跑通，再把底层存储和计算引擎替换成生产组件**”的方法，本身就是构建高可靠 Agent 系统的最佳工程习惯——因为绝大多数生产故障（如权限绕过、重复写副作用、状态机死循环、指标口径误判）出在控制平面语义，而非底层数据库选型。

## 下一步行动

准备好后，直接进入第一站：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/01-双模Provider客户端与Token账本|01 双模 Provider 客户端与 Token 账本]]，看看我们如何用不到 150 行标准库代码封装出既能离线确定性回放、又能在生产环境优雅扛住 429 限流与 5xx 抖动的模型调用层。

## 参考资料

- [Anthropic Engineering — Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI API Reference — Chat Completions](https://platform.openai.com/docs/api-reference/chat)
- [Model Context Protocol Specification](https://modelcontextprotocol.io/specification)
- [OpenTelemetry Semantic Conventions for GenAI](https://opentelemetry.io/docs/specs/semconv/gen-ai/)
- [OWASP GenAI Security Project — Agentic AI Threats & Mitigations](https://genai.owasp.org/)
