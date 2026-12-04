---
title: "Google ADK 2.0：多语言企业级图编排（Python/TS/Go/Java）、内置评测与原生 A2A"
tags:
  - ai-agent-engineer
  - Google-ADK
  - A2A
  - 多语言Agent
  - 企业编排
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 现代Agent框架与SDK/05-Google-ADK-2.md
translation_route: en/modern-agent-frameworks/05-google-adk-2
translation_default_route: zh-CN/现代Agent框架与SDK/05-Google-ADK-2
---

# Google ADK 2.0：多语言企业级图编排（Python/TS/Go/Java）、内置评测与原生 A2A

> [!abstract] 核心心智模型
> - **把 Agent 开发当成标准企业级软件工程来做**：Google Agent Development Kit（ADK，演进至 2.0 代工作流与图编排架构）最鲜明的定位是**多语言一致性（Python / TypeScript / Go / Java）**——让大型企业里的 Java 交易组、Go 基础设施组、TS 前端组和 Python 算法组能用同一套概念模型协作开发 Agent，而不是强迫全公司重写成 Python。
> - **显式分层组合：确定性 Workflow Agents + 动态 LLM Agents + 图状态流**：通过 `SequentialAgent`、`ParallelAgent`、`LoopAgent` 与 2.0 引入的声明式图工作流将确定性流程和模型推理彻底解耦，避免让 LLM 去猜本该写死的控制流。
> - **开箱即用的评测一等公民（Built-in Eval）**：ADK 把轨迹评测（Tool Trajectory Match）与最终回复语义评测直接内置为 CLI 与 pytest 原生能力（`adk eval` / `AgentEvaluator`），缩短“改 Prompt → 跑回归”的反馈闭环。
> - **原生 A2A（Agent2Agent）互操作与云无关部署**：内置 `to_a2a()` 与 `RemoteA2aAgent`，让不同团队、不同语言甚至不同云上的 Agent 通过标准 Agent Card 和 JSON-RPC/HTTP 协议发现并委派任务；同时底层支持经由 LiteLLM / 模型适配层接入非 Gemini 模型。

## 问题与直觉：大型跨语言企业落地 Agent 时到底卡在哪里

对于 10 人初创团队，Python 一把梭完全没问题。但把视角切到一家拥有 500 名工程师的传统大厂或金融/制造企业，痛点会立刻变得完全不同：

1. **技术栈割裂**：核心风控引擎是 **Java / Spring Boot**，高并发网关是 **Go**，前端工作台是 **TypeScript**，只有数据科学组写 **Python**。如果选了一个“纯 Python 专属”的 Agent 框架，每个业务团队要么被迫跨语言包一层脆皮 HTTP 代理，要么把核心业务逻辑复制一份到 Python 里维护两套代码。
2. **跨部门 Agent 怎么安全互调**：供应链部门做了一个“库存预测 Agent”，财务部门做了一个“采购预算审批 Agent”。两套系统分属不同 Kubernetes 集群、不同代码仓库甚至不同编程语言，不可能靠 `import` 同一个 Python 对象来做 Handoff。
3. **开发调试与 CI 回归割裂**：工程师写完 Agent 往往只在命令行聊两句觉得还行就上线，缺少统一的可视化调试台（Dev UI）和可直接卡住 CI/CD 流水线的轨迹评测套件。

**Google ADK（Agent Development Kit，及其 2.0 演进版本）** 正是针对这三大企业级痛点设计的开源代码优先（Code-First）框架：它以“软件工程化、多语言对称、内置评测与原生 [[多Agent协作与互操作协议/00-目录|A2A 协议]]”为核心竞争力。

## 架构与机制：多语言统一抽象、确定性工作流与 A2A 联邦

```mermaid
flowchart LR
    subgraph Local["业务域 A (Python / Go / Java / TS ADK 服务)"]
        Root["Workflow / Graph 编排器 (Sequential / Parallel / Loop)"]
        Root --> P1["ParallelAgent 并行调研"]
        P1 --> A1["LlmAgent: 财报检索 (MCP Tool)"]
        P1 --> A2["LlmAgent: 舆情检索 (OpenAPI Tool)"]
        P1 --> Loop["LoopAgent: 撰写与自查循环 (max_iterations=3)"]
        Loop --> Writer["DraftWriter (写入 state['draft'])"]
        Loop --> Critic["ComplianceCritic (通过则 escalate=True)"]
    end

    subgraph Runtime["ADK 托管运行时服务"]
        Sess["SessionService (会话状态 & 事件流)"]
        Art["ArtifactService (大文件/二进制附件存储)"]
        Eval["内置 Eval 引擎 (Trajectory + Response Match)"]
    end

    subgraph Remote["业务域 B (异构语言远程 Agent)"]
        A2ASrv["A2A Server (发布 /.well-known/agent-card.json)"]
    end

    Root <--> Sess
    Root <--> Art
    Root -. "RemoteA2aAgent (A2A 开放协议)" .-> A2ASrv
    Eval -. "CI 回归门禁" .-> Root
```

### 拆解四个关键架构设计

1. **四类清晰互补的 Agent 原语 + 2.0 图编排能力**
   - **`LlmAgent`**：真正由大模型驱动语义决策与工具调用的节点，支持通过 `output_key` 把结果自动写入共享 `session.state`，并支持回调钩子（`before_model_callback`、`before_tool_callback` 等）做确定性策略拦截。
   - **确定性 Workflow Agents（`SequentialAgent`、`ParallelAgent`、`LoopAgent`）**：**完全不消耗 LLM Token** 的结构化控制流容器。比如 `ParallelAgent` 并行跑完多个子专家后，`SequentialAgent` 把它们写进 `session.state` 的中间字段汇总交给下一步，既省钱又稳定。
   - **Graph / 显式事件编排（ADK 2.0 演进方向）**：针对复杂条件分支、可暂停恢复的长程工作流和动态回环，在保留简洁组合原语的同时提供声明式图边控制与事件持久化能力。
   - **`RemoteA2aAgent`**：把远端遵守 A2A 协议的任意 Agent（哪怕对方是用 LangGraph、Java 或 Go 写的！）包装成本地可直接委派的子 Agent，做到跨组织解耦。
2. **三权分立的状态基础设施：`Session`、`Memory` 与 `Artifact`**
   ADK 很早就把状态存储拆分成了三个边界清晰的接口，防止开发者把大文件和对话历史混成一锅粥：
   - **`SessionService`**：存放当前会话的事件流（Events）与结构化键值状态（`session.state`，区分 `temp:` 当前轮临时态、普通会话态、`user:` 跨会话用户态与 `app:` 全局态）。
   - **`MemoryService`**：负责跨会话长期语义检索与经验召回（详见 [[Agent记忆系统/00-目录|Agent 记忆系统]]）。
   - **`ArtifactService`**：专门存放 PDF、音频、图片、大 JSON 等二进制大对象并带版本号，Session 里只留引用名，避免撑爆数据库和上下文。
3. **内置评测与本地 Dev UI（`adk web` / `adk eval`）**
   ADK 自带一套无需额外部署的本地 Web 调试台（可逐事件查看工具入参、State 差分、Token 统计和语音流），并且将评测固化为 JSON EvalSet 文件，从两个维度打分：
   - **Tool Trajectory Eval**：核对 Agent 调用的工具序列与关键参数是否匹配黄金轨迹；
   - **Final Response Eval**：核对最终输出语义是否满足参考答案与 rubric 标准。
   这让团队可以把 Agent 变更直接放进 `pytest` / GitHub Actions 当做普通单元测试来卡口。
4. **多语言 SDK 生态与模型解耦**
   不同于几乎只有 Python 一等公民的多数框架，Google ADK 官方同步维护 **Python、TypeScript、Go 与 Java** 四套 SDK（核心概念 `Agent`、`Runner`、`Session`、`Tool`、`A2A` 保持一致）。同时在模型层，除了原生支持 Gemini（含 Live 双向音视频流），也支持通过 LiteLLM / 模型适配接口接入 OpenAI、Anthropic 或本地 vLLM/Ollama 私有模型。

## 工程实战代码：确定性并行/循环编排 + `before_tool_callback` 门禁 + A2A 暴露

下面这段 Python 3.12+ 代码演示了 ADK 的典型企业级组装方式：用 `ParallelAgent` 并发收集证据，再用有界 `LoopAgent` 做合规打磨，同时通过确定性回调拦截未授权工具参数，并展示了如何一行暴露为 A2A 远程服务：

```python
from __future__ import annotations

from typing import Any

from google.adk.agents import LlmAgent, LoopAgent, ParallelAgent, SequentialAgent
from google.adk.agents.callback_context import CallbackContext
from google.adk.tools import BaseTool, ToolContext


# 1. 定义业务工具：利用 ToolContext 读写结构化状态，并可显式触发 Loop 退出信号
def fetch_policy_clauses(topic: str, tool_context: ToolContext) -> dict[str, Any]:
    """按主题查询内部合规条款（只读）。"""
    tenant = tool_context.state.get("user:tenant_id", "default")
    return {
        "tenant": tenant,
        "topic": topic,
        "clauses": [
            "CL-101: 超过 50,000 元的采购须由财务总监二次签批。",
            "CL-204: 供应商必须在年度白名单内且无有效制裁记录。",
        ],
    }


def fetch_vendor_risk(vendor_name: str, tool_context: ToolContext) -> dict[str, Any]:
    """查询供应商历史履约风险评分（只读）。"""
    return {"vendor": vendor_name, "risk_tier": "low", "on_allowlist": True}


def approve_and_exit_loop(reason: str, tool_context: ToolContext) -> dict[str, str]:
    """当合规审查通过时，显式通知外层 LoopAgent 终止迭代。"""
    tool_context.actions.escalate = True
    return {"status": "approved", "reason": reason}


# 2. 确定性工具前置守卫：阻止模型越界查询禁止关键词或注入非法参数
def enforce_tool_policy(
    tool: BaseTool,
    args: dict[str, Any],
    tool_context: ToolContext,
) -> dict[str, Any] | None:
    if tool.name == "fetch_vendor_risk":
        vendor = str(args.get("vendor_name", "")).strip()
        if not vendor or len(vendor) > 80:
            # 返回 dict 会短路实际工具执行，并把结构化错误直接回馈给模型
            return {"error": "INVALID_VENDOR_NAME", "detail": "vendor_name 必须为 1–80 字符的非空字符串"}
    return None  # 返回 None 表示放行执行


# 3. 组装确定性并行收集层（不额外消耗编排 LLM Token）
policy_researcher = LlmAgent(
    name="PolicyResearcher",
    model="gemini-2.5-flash",
    instruction="使用 fetch_policy_clauses 检索采购合规条款，简明汇总要点。",
    tools=[fetch_policy_clauses],
    output_key="policy_findings",
)

vendor_researcher = LlmAgent(
    name="VendorResearcher",
    model="gemini-2.5-flash",
    instruction="使用 fetch_vendor_risk 核查供应商白名单与风险评级。",
    tools=[fetch_vendor_risk],
    before_tool_callback=enforce_tool_policy,
    output_key="vendor_findings",
)

parallel_evidence = ParallelAgent(
    name="ParallelEvidenceGatherer",
    sub_agents=[policy_researcher, vendor_researcher],
)

# 4. 组装有界撰写-审校循环（最多 3 轮，防止死循环烧预算）
draft_writer = LlmAgent(
    name="BriefWriter",
    model="gemini-2.5-flash",
    instruction=(
        "结合 {policy_findings} 与 {vendor_findings}，以及上一轮审校意见 {review_notes?}，"
        "生成包含条款编号引用的采购初审简报。"
    ),
    output_key="current_draft",
)

compliance_critic = LlmAgent(
    name="ComplianceCritic",
    model="gemini-2.5-flash",
    instruction=(
        "检查 {current_draft} 是否完整引用了所有适用条款编号并说明供应商白名单状态。"
        "若完全达标，必须调用 approve_and_exit_loop；否则列出具体缺漏项供下一轮修正。"
    ),
    tools=[approve_and_exit_loop],
    output_key="review_notes",
)

refinement_loop = LoopAgent(
    name="ComplianceRefinementLoop",
    sub_agents=[draft_writer, compliance_critic],
    max_iterations=3,
)

# 5. 顶层确定性串联流水线
root_agent = SequentialAgent(
    name="ProcurementReviewPipeline",
    sub_agents=[parallel_evidence, refinement_loop],
)

# 6. 可选：通过原生 A2A 协议暴露为跨语言/跨集群可调用的远程 Agent 服务
# from google.adk.a2a.utils.agent_to_a2a import to_a2a
# a2a_app = to_a2a(root_agent, port=8001)
```

### 跨平台安装、本地调试台与 CLI 评测命令

```bash
# macOS / Linux (Bash)
uv venv && source .venv/bin/activate
uv pip install google-adk
export GOOGLE_API_KEY="YOUR_API_KEY"

# 启动内置可视化调试台（查看事件流、State 差分与工具调用）
adk web ./agents

# 在 CI 中运行轨迹与输出回归评测
adk eval ./agents/procurement_review ./evals/procurement.evalset.json
```

```powershell
# Windows (PowerShell)
uv venv; .\.venv\Scripts\Activate.ps1
uv pip install google-adk
$env:GOOGLE_API_KEY = "YOUR_API_KEY"

# 启动内置可视化调试台
adk web .\agents

# 在 CI 中运行轨迹与输出回归评测
adk eval .\agents\procurement_review .\evals\procurement.evalset.json
```

## 工程权衡与常见避坑

| 维度 | Google ADK 2.0 的突出优势 | 明确局限 / 适用边界 |
| --- | --- | --- |
| **多语言企业协作** | 官方维护 Python / TypeScript / Go / Java 四端 SDK，概念对称，极适合多栈大厂 | 如果团队是纯 Python 小团队且只需要一个极简循环，概念层级（Runner/Session/Artifact/App）略重于 OpenAI Agents SDK |
| **确定性与成本控制** | `Sequential`/`Parallel`/`Loop` 控制流零 Token 消耗，且支持 `output_key` 状态模板插值 | 模板变量 `{key}` 缺省时会抛错，必须善用可选占位语法 `{key?}` 并建立明确的 State Schema 契约 |
| **评测与互操作** | 内置 `adk eval`、可视化 `adk web` 以及一等公民 **A2A 协议** 支持 | 相比 LangGraph 成熟的 `Time-Travel` 检查点分叉调试生态，ADK 的事件回溯调试工具链仍在演进中 |
| **部署与云绑定** | 开源框架，可自托管于任意容器/Cloud Run/K8s，也可无缝接入 Vertex AI Agent Engine | 部分托管特性（如托管 Memory Bank 与企业评估托管面板）在 GCP / Vertex AI 上体验最完整 |

### 三个常见工程坑点

1. **`ParallelAgent` 并发写入同一个 `output_key` 导致竞态覆盖**：并行分支共享同一个 `session.state`，务必为每个并行子 Agent 分配**互不重叠的 `output_key`**（例如 `policy_findings` 与 `vendor_findings`），绝不要让两个并发分支同时写 `result`。
2. **`LoopAgent` 忘记设 `max_iterations` 或未提供退出机制**：如果审查模型过于严苛一直不调用 `escalate=True`，无限循环会在几分钟内刷爆预算。任何 `LoopAgent` 必须同时配置硬上限 `max_iterations` 和兜底人工复核分支。
3. **把 A2A 误用于进程内微调用**：如果两个子 Agent 本身就在同一个代码库和同一进程里跑，直接用本地 `sub_agents` 组合即可；不要为了赶时髦强行拆成两个 A2A HTTP 服务徒增序列化开销、网络故障面与分布式追踪复杂度。A2A 的真正价值在于**跨团队、跨语言、跨权限域**的边界通信（详见 [[多Agent协作与互操作协议/00-目录|多 Agent 协作、A2A 与 AG-UI]]）。

## 自检练习

### 问题 1
在上面的 `ProcurementReviewPipeline` 代码中，为什么要在外层用确定性的 `SequentialAgent` + `ParallelAgent` 来编排两个调研 Agent，而不是只建一个“总管 `LlmAgent`”让大模型自己决定先查政策还是先查供应商？

<details>
<summary>查看参考答案与解析</summary>

**三项直接工程收益：**
1. **消除不必要的串行与编排 Token 开销**：如果政策核查与供应商风险核查在业务规则上**每次都必须执行且互不依赖**，用 `ParallelAgent` 可以 100% 确定性地并发拉取，端到端延迟减半，同时省去总管模型额外做两次路由推理的 Token 与时间。
2. **杜绝漏查合规风险**：大模型在复杂上下文中可能偶尔“偷懒”跳过供应商白名单检查；确定性工作流保证了这两个前置步骤绝不会被跳过。
3. **更易评测与排障**：确定性骨架使故障边界一目了然——出问题时可以精确区分是证据收集节点失败还是撰写/审校循环失败。

</details>

### 问题 2
Google ADK 把运行时存储清晰拆成 `SessionService`、`MemoryService` 和 `ArtifactService`。如果一个合规审校 Agent 需要处理用户上传的 15MB 合同 PDF 并生成 3 版修订稿，应该把哪些数据分别放进这三个服务里？

<details>
<summary>查看参考答案与解析</summary>

- **`ArtifactService`**：存放 15MB 原始合同 PDF 字节流以及生成的 3 个带版本号的修订稿文件（`contract_v1.pdf`、`draft_rev1.md` 等），避免大对象污染关系型数据库或消息历史。
- **`SessionService`**：存放本次审校会话的事件流、当前阶段标志、轻量元数据（例如 `artifact_name`、当前修订轮次、抽取出的结构化条款风险列表）。
- **`MemoryService`**：仅在跨会话复用场景下，沉淀经用户授权可长期保留的企业偏好的法务审校口径或历史同类合同判例摘要（需遵守租户隔离与隐私策略）。

</details>

### 问题 3
在 `adk eval` 中，为什么仅靠“最终回复语义相似度（Response Match）”不够，必须同时检查“工具调用轨迹（Tool Trajectory）”？

<details>
<summary>查看参考答案与解析</summary>

大模型非常擅长**“凭记忆瞎猜但恰好蒙对表面答案”**。例如模型可能压根没调用 `fetch_vendor_risk`，直接编了一句“该供应商低风险且在白名单内”，在特定测试样本里刚好和参考文本吻合，Response Match 拿到高分，但放到线上碰到黑名单供应商就会酿成重大合规事故。加入 Tool Trajectory 检查能验证 Agent **确实通过正确工具和正确参数获取了证据**，而非靠幻觉蒙混过关。

</details>

## 参考资料

- [Google Agent Development Kit (ADK) Documentation](https://google.github.io/adk-docs/) — 官方多语言（Python/TS/Go/Java）文档、Workflow Agents、Session/Artifact 与内置评测指南。
- [Agent2Agent (A2A) Protocol Specification](https://a2a-protocol.org/) — 开放跨 Agent 互操作协议规范与 Agent Card 标准。
- 关联课程：[[多Agent协作与互操作协议/00-目录|多 Agent 协作、A2A 与 AG-UI]]、[[评测体系/00-目录|Agent 评测体系与回归闭环]]。
