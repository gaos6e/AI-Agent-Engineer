---
title: "从零造框架：HelloAgents 核心设计剖析与三大经典范式"
tags:
  - hello-agents
  - Agent框架
  - ReAct
  - Plan-and-Solve
  - Reflection
difficulty: intermediate
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
project_id: hello-agents
translation_key: examples/hello-agents/02-从零造框架-HelloAgents核心设计剖析.md
translation_route: en/examples/hello-agents/02-building-a-framework-from-scratch
translation_default_route: zh-CN/examples/hello-agents/02-从零造框架-HelloAgents核心设计剖析
---

# 从零造框架：`HelloAgents` 核心设计剖析与三大经典范式

> [!info] 版权声明与合规边界
> 本文是对开源教程 **Datawhale `hello-agents`**（[GitHub 仓库](https://github.com/datawhalechina/hello-agents) · [在线文档](https://datawhalechina.github.io/hello-agents)）第 4 章与第 7 章核心思想的 **100% 原创工程剖析**。上游项目采用 **CC BY-NC-SA 4.0** 协议发布。本文的所有架构图、分析文字与 Python 示例代码均由本知识库从第一性原理独立编写，**不复制、不搬运**任何上游代码或原文；如需查看上游 `HelloAgents` 实际源码，请直接访问官方仓库。

> [!abstract] 核心心智模型
> - **去黑盒（Zero-Magic）抽象哲学**：一个可维护的轻量 Agent 框架只需要五个边界清晰的原语——`Message`（消息契约）、`Config`（运行配置）、`LLM Client`（协议适配）、`ToolRegistry`（工具注册与校验）和 `Agent Loop`（有界控制循环）。
> - **控制循环决定 Agent 的认知节奏**：`ReAct`（边想边试）、`Plan-and-Solve`（先规划后执行）与 `Reflection`（生成—批判—修订）本质上是对同一套底层原语的不同编排状态机。
> - **工具报错必须“向内折叠”而非“向外炸毁”**：当模型输出非法 JSON 参数或调用不存在的工具时，框架必须将结构化错误包装成普通 Observation 喂回模型，让模型有机会在下一轮自我纠正。

## 问题与直觉：为什么“直接把重型框架套进业务”经常翻车？

想象一个真实上线事故：团队用某个拥有五层继承体系和隐式 Callback 链的 Agent 框架搭了一个客服查单助手。某天上游大模型切换了版本，原本正常的查询接口突然频繁报 `500 Internal Server Error`，而且单次请求 Token 消耗暴涨 4 倍。值班工程师打开日志，却只能看到一屏抽象的 `ChainExecutionError`——根本看不到发往模型的最终 `messages` 数组长什么样，也不知道究竟是框架自动重试了 3 次，还是某个隐式 Output Parser 把合法 JSON 解析炸了。

`hello-agents` 第 7 章提出从零构建轻量级框架 **`HelloAgents`**，核心动机并不是让你“一辈子不许用开源框架”，而是建立一种**“反黑盒直觉”**：
1. 任何 Agent 运行时，拆到骨子里都只是 `while not done:` 循环加上 HTTP 请求与工具函数分发。
2. 越早看穿 `Message`、`Config`、`HelloAgentsLLM`、`ToolRegistry` 与 `Agent` 基类之间的最小契约，你在面对任何新 SDK（如 LangGraph、OpenAI Agents SDK、Claude Agent SDK 等）时就越能一眼定位根因。

## 架构与机制：最小可用 Agent 框架的五层解耦

把一个教学/轻量级自研框架抽象到最干净的依赖方向，其组件关系如下所示：

```mermaid
flowchart TB
    User["调用方 / CLI / Web 服务"] --> Agent["Agent 基类与具体范式实现"]

    subgraph Core["零黑盒核心原语"]
        Cfg["Config (超时 / 步数上限 / 模型参数)"]
        Msg["Message (role / content / metadata)"]
        LLM["LLM Adapter (统一 OpenAI 兼容协议)"]
        Reg["ToolRegistry (Schema 导出 / 参数校验 / 异常隔离)"]
    end

    Agent -->|"读取运行护栏"| Cfg
    Agent -->|"拼装与追加历史"| Msg
    Agent -->|"1. 发送 messages + tools"| LLM
    LLM -->|"2. 返回文本或 tool_calls"| Agent
    Agent -->|"3. 分发执行"| Reg
    Reg -->|"4. 返回 Ok 或结构化 Error Observation"| Agent

    subgraph Paradigms["三种经典控制循环"]
        R1["ReActAgent (动态交替推理与行动)"]
        R2["PlanAndSolveAgent (显式计划 + 逐步求解)"]
        R3["ReflectionAgent (初稿 + 独立批判 + 有界修订)"]
    end

    Agent -.-> R1
    Agent -.-> R2
    Agent -.-> R3
```

下面逐一剖析这四个底座原语在工程上的真实价值，以及最容易写错的细节：

### 1. `Message` 与 `Config`：不要把裸字典到处乱传

新手手写脚本时，最常见的写法是直接操作 `list[dict[str, str]]` 并把 `temperature`、`max_steps`、`timeout` 散落在各个函数默认参数里。到了多轮工具调用阶段，只要少写了一个 `tool_call_id` 字段或者漏传了超时，线上就会出现静默卡死。

使用不可变 `@dataclass(frozen=True)` 定义 `Message` 与 `AgentConfig`，能在代码层面强制约束：
- 每条消息携带清晰的 `role`、`content`、时间戳或步数以及可选 `metadata`；
- 只有在跨越网络边界发往 LLM Adapter 时，才通过显式 `to_provider_dict()` 序列化为厂商协议格式；
- 运行护栏（`max_steps`、`timeout_seconds`、`max_reflections`、`token_budget`）全部收口在 `AgentConfig`，禁止在循环体内写死魔法数字。

### 2. 统一 LLM 适配层（`HelloAgentsLLM` 思路）：厂商无关与凭证隔离

在真实项目中，开发环境可能跑本地 Ollama/vLLM，测试环境用 DeepSeek 或 Qwen，生产主链路可能接入 OpenAI 或 Claude 兼容网关。`HelloAgentsLLM` 这类薄适配层只做三件事：
1. **统一配置解析**：按“显式参数 > 环境变量（如 `OPENAI_API_KEY`、`OPENAI_BASE_URL`、`OPENAI_MODEL`）> 明确报错”的优先级解析连接配置，绝不硬编码密钥，缺密钥时立即 Fail-Closed 抛出可读异常；
2. **协议归一化**：无论底层是流式还是非流式，统一输出标准化的 `ModelTurnResponse`（区分纯文本回复与结构化 `tool_calls`）；
3. **传输层可替换**：允许注入 `MockClient` 或桩函数，使整套 Agent 循环可以 100% 离线跑单元测试——这正是我们在 [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/hello-agents/06-独立双模伴学实验-GSSC与ReAct引擎|第 06 篇伴学实验]] 中落地的双模架构。

### 3. `ToolRegistry`：把 ACI（Agent-Computer Interface）落成强契约

`ToolRegistry` 是整个框架里最值钱的组件，却往往最容易被写成一个简单的 `dict[str, Callable]`。如果注册表只存函数引用，线上立刻会踩三大坑：
- 模型传回残缺 JSON（比如末尾少了个 `}`），`json.loads()` 直接抛异常导致整个请求 500 崩溃；
- 模型把整型参数传成字符串 `"3"`，或者臆造出不存在的参数名；
- 工具内部访问第三方 API 超时抛出 `TimeoutError`，未捕获的异常直接中断整个推理轨迹。

对比一下**脆弱实现（Before）**与**生产级 Fail-Closed 注册表（After）**的区别：

```python
# === Before（脆弱实现：一处坏参数就会炸毁整条 Agent 轨迹）===
import json

TOOLS = {"add": lambda a, b: a + b}

def naive_dispatch(tool_name: str, raw_args: str) -> str:
    # 风险 1：tool_name 不存在 -> KeyError 崩溃
    # 风险 2：raw_args 不是合法 JSON -> JSONDecodeError 崩溃
    # 风险 3：参数缺项或类型错误 -> TypeError 崩溃，模型毫无自我修复机会
    args = json.loads(raw_args)
    return str(TOOLS[tool_name](**args))
```

```python
# === After（生产级 Fail-Closed 契约：把所有边界错误折叠为可读 Observation）===
from dataclasses import dataclass
import json
from typing import Any, Callable


@dataclass(frozen=True)
class ToolResult:
    call_id: str
    name: str
    ok: bool
    output: str = ""
    error: str = ""

    def as_observation(self) -> str:
        return f"[tool:{self.name} ok=true] {self.output}" if self.ok else f"[tool:{self.name} ok=false error={self.error}]"


class SafeToolRegistry:
    def __init__(self) -> None:
        self._handlers: dict[str, tuple[dict[str, Any], Callable[[dict[str, Any]], str]]] = {}

    def register(self, name: str, schema: dict[str, Any], handler: Callable[[dict[str, Any]], str]) -> None:
        if name in self._handlers:
            raise ValueError(f"Duplicate tool registration: {name}")
        self._handlers[name] = (schema, handler)

    def execute(self, call_id: str, name: str, raw_args: str) -> ToolResult:
        if name not in self._handlers:
            return ToolResult(call_id, name, ok=False, error=f"Unknown tool '{name}'. Available: {sorted(self._handlers)}")
        try:
            payload = json.loads(raw_args)
        except json.JSONDecodeError as exc:
            return ToolResult(call_id, name, ok=False, error=f"Invalid JSON at pos {exc.pos}: {exc.msg}")
        if not isinstance(payload, dict):
            return ToolResult(call_id, name, ok=False, error="Tool arguments must be a JSON object.")

        schema, handler = self._handlers[name]
        missing = [req for req in schema.get("required", []) if req not in payload]
        if missing:
            return ToolResult(call_id, name, ok=False, error=f"Missing required fields: {missing}")

        try:
            return ToolResult(call_id, name, ok=True, output=str(handler(payload)))
        except Exception as exc:  # 故意隔离工具内部异常，防止崩溃整个 Agent 循环
            return ToolResult(call_id, name, ok=False, error=f"{type(exc).__name__}: {exc}")
```

这种设计让模型在收到 `[tool:search_knowledge ok=false error=Invalid JSON ...]` 后，下一轮大概率会立刻生成正确的 JSON 重试成功——你可以在第 06 篇实验里通过 `--simulate-bad-json` 亲眼观察这一恢复过程。更深入的 ACI 工具设计原则详见 [[Knowledge/AI Agent Engineer/docs-CN/Tool Calling/00-目录|Tool Calling 与 ACI 工具设计]]。

## 三大经典范式控制循环拆解

在 `hello-agents` 第 4 章与第 7 章中，同一套底座原语向上派生出三种经典 Agent 范式。它们不是互相替代的关系，而是针对不同任务不确定性与质量要求的控制拓扑：

```mermaid
flowchart LR
    subgraph ReAct["1. ReAct (动态探索)"]
        R_T["Thought 推理"] --> R_A["Action 工具调用"] --> R_O["Observation 观测"] --> R_D{"完成?"}
        R_D -->|"否且未超步数"| R_T
        R_D -->|"是"| R_F["Final Answer"]
    end

    subgraph Plan["2. Plan-and-Solve (先谋后动)"]
        P_P["Planner 生成步骤清单"] --> P_E["Executor 逐项执行"] --> P_U{"剩余步骤?"}
        P_U -->|"有"| P_E
        P_U -->|"无"| P_S["Synthesizer 汇总结果"]
    end

    subgraph Reflect["3. Reflection (质量精修)"]
        F_G["Generator 产出初稿"] --> F_C["Critic 审查缺陷"] --> F_V{"APPROVED?"}
        F_V -->|"REVISE 且未超重试上限"| F_G
        F_V -->|"是或达到上限"| F_Out["输出最终稿"]
    end
```

### 范式一：ReAct（Reasoning + Acting）
- **机制**：每一步只决定眼前的下一个动作，拿到真实环境观测后再决定下一步。早期实现常靠正则解析 `Thought: ... Action: ...`，但在 2026 年的工程实践中，应优先使用**原生结构化 Tool Calling**（JSON Schema + `tool_call_id`），仅在面对不支持原生工具调用的小模型时才回退到文本解析。
- **典型翻车点**：模型陷入“重复调同一搜索词”的死循环，或把一次失败的工具返回当成“重试 10 次就能成功”。解决手段除了 `max_steps`，还要在循环层加入**重复调用检测**（连续两次相同工具+相同参数时注入干预提示）。

### 范式二：Plan-and-Solve（规划与求解分离）
- **机制**：先让 Planner 输出显式的步骤列表（例如 `["查京都酒店均值", "查京都天气", "汇总 3 天预算"]`），再由 Executor 逐项推进，最后由 Synthesizer 整合交付。
- **工程升级点（Dynamic Replanning）**：静态 Plan 在现实世界很脆弱——如果第 1 步发现目标航班已售罄，死板按原计划跑第 2、3 步毫无意义。因此在生产中，通常把 Plan-and-Solve 升级为 **TODO 状态机**（如第 14 章深度研究 Agent 的做法），允许 Executor 在每步结束后新增、跳过或修订后续步骤，但总步数仍受全局预算硬约束。

### 范式三：Reflection（生成—批判—修订）
- **机制**：引入独立的批判视角（最好使用独立系统提示词，甚至由更强模型或确定性校验器担任 Critic），检查初稿是否遗漏约束、是否存在算术幻觉或格式违约，并给出可执行修改意见。
- **核心警惕**：**绝不要把“LLM 自我夸奖”当成可靠验收！** 研究与工程实践反复证明，当缺乏外部真值信号（如单元测试报错、Schema 校验失败、计算器比对结果）时，纯语言自我反思很容易出现“把原本正确的答案改错”的过拟合漂移。同时，Reflection 必须强制设置 `max_reflections`（通常 1–3 次），防止模型和 Critic 互相吹毛求疵导致成本失控。

下面是一段极简但具备完整生产护栏的范式骨架对比，展示三者如何共享同一 `ToolRegistry` 与 `GSSC` 上下文构建器：

```python
from typing import Protocol


class ContextProvider(Protocol):
    def build_messages(self, goal: str, working_notes: list[str]) -> list[dict[str, str]]: ...


def run_bounded_reflection(
    *,
    goal: str,
    draft_fn,
    critic_fn,
    deterministic_check_fn,
    max_reflections: int = 2,
) -> tuple[str, bool, str]:
    """将确定性规则校验置于 LLM Critic 之前，避免无效自我打转。"""
    notes: list[str] = []
    draft = ""
    for attempt in range(max_reflections + 1):
        draft = draft_fn(goal, notes)
        notes.append(f"Draft #{attempt + 1}: {draft}")

        # 1. 先跑零成本确定性门禁（格式、必填字段、数值范围等）
        rule_errors = deterministic_check_fn(draft)
        if rule_errors:
            notes.append(f"Deterministic Errors: {'; '.join(rule_errors)}")
            continue

        # 2. 再交由 Critic 做语义与完整性审查
        verdict = critic_fn(goal, draft)
        if verdict.startswith("APPROVED"):
            return draft, True, "approved"
        notes.append(f"Critic Feedback: {verdict}")

    return draft, False, "max_reflections_exceeded"
```

## 工程权衡与常见避坑清单

| 比较维度 | ReAct | Plan-and-Solve | Reflection | 混合推荐策略 |
| :--- | :--- | :--- | :--- | :--- |
| **首字/端到端延迟** | 中（每步一次 LLM 往返） | 较高（多了规划与汇总两轮） | 高（每轮反思额外 +2 次调用） | 延迟敏感路径用 ReAct；离线/异步报告用 Plan + Reflect |
| **Token 消耗增速** | 随观测堆积线性到二次增长 | 较高，但每步可隔离局部上下文 | 随重试次数成倍放大 | 必须叠加 GSSC 预算裁剪与前缀 KV-Cache 复用 |
| **失败模式特征** | 局部短视、忘记全局目标、循环调工具 | 计划僵化、前置步骤失效后仍盲目执行 | 自我迎合或无限苛求、把对的改错 | 为 Critic 接入确定性校验器（代码执行/计算器/Schema） |
| **最佳适用任务** | 实时问答、信息检索、单点排障 | 多源调研、复杂报表、行程编排 | 代码生成、合规文档、高准确度写作 | 生产中最强组合：`Plan（外层）+ ReAct（子步）+ 确定性验证（验收）` |

**三个高频排障教训**：
1. **用正则硬抠 `Action Input:` 遇到代码或嵌套 JSON 必崩**：如果模型要调用一个接收 Python 代码块或 Markdown 字符串的工具，基于文本正则的 ReAct Parser 极易被换行符和引号截断。务必优先启用厂商原生 `tool_calls` + 结构化参数。
2. **忘记把 `tool_call_id` 与工具返回严格配对**：OpenAI 与 Anthropic 等主流 API 均要求每一条 `assistant` 发出的 `tool_call` 后面必须紧跟对应 `id` 的 `tool` 角色消息；一旦压缩历史时把 `tool_call` 删了却留下孤立的 `tool` 结果（或反之），API 会直接返回 `400 Bad Request`。
3. **缺少幂等性与副作用分级**：`ToolRegistry` 应明确标记每个工具是 `read_only=True` 还是有外部写入副作用（发邮件、下订单、删文件）。自动重试和模型自纠**只允许发生在只读或幂等工具上**，副作用操作必须接入人工审批拦截（详见 [[Knowledge/AI Agent Engineer/docs-CN/Agent核心/00-目录|Agent 核心运行时]]）。

## 自我检验

1. **为什么在设计 `ToolRegistry` 时，即使模型传来了损坏的 JSON 或未知工具名，也建议返回 `ToolResult(ok=False, error=...)` 而不是直接向调用方抛出异常？**

<details>
<summary>查看参考答案与解析</summary>

在 Agent 运行时中，**LLM 本身也是出错后可以消费错误信息的“调用者”**。如果注册表直接抛出 `JSONDecodeError` 或 `KeyError` 中断循环，用户的整次任务就会直接失败；相反，将其转换为清晰、可执行的错误 Observation（例如指出缺少哪个必填字段或列举合法工具名）送回模型上下文，现代模型在下一轮有极高概率自行修正参数并完成任务。当然，框架外层仍需配合 `max_steps` 与连续错误熔断，防止模型陷入无限报错重试。

</details>

2. **在原生实现 Reflection 循环时，为什么把“确定性校验器”放在 LLM Critic 之前能显著降低成本并提升准确率？**

<details>
<summary>查看参考答案与解析</summary>

第一，确定性校验（JSON Schema 检查、单元测试执行、必填引用校验、数值加总核对）几乎零延迟、零 Token 成本，且提供 100% 客观的真值反馈，不会像纯 LLM Critic 那样出现“幻觉式挑刺”或“盲目批准”；第二，只有当草稿先通过硬性规格门禁后，再调用 LLM Critic 检查逻辑连贯性与覆盖度，才能把昂贵的推理预算花在刀刃上。

</details>

3. **假如你的 ReAct Agent 在处理第 5 步后突然收到上游 API 的 `400 Bad Request: invalid message sequence`，在排查自研框架时最先应该检查哪两处代码？**

<details>
<summary>查看参考答案与解析</summary>

第一优先检查**消息配对完整性**：在拼装 `messages` 或裁剪历史窗口时，是否把 `assistant(tool_calls=[...])` 和对应的 `tool(tool_call_id=...)` 拆散了，导致出现孤立的工具调用或孤立的工具输出；第二检查**角色交替与空内容约束**：部分模型网关禁止连续两条同角色消息，或禁止 `content` 为空字符串且无 `tool_calls` 的消息进入请求体。

</details>

## 参考来源

- Datawhale `hello-agents` 第 4 章与第 7 章主题索引：[github.com/datawhalechina/hello-agents](https://github.com/datawhalechina/hello-agents)
- Shunyu Yao et al., *ReAct: Synergizing Reasoning and Acting in Language Models* (ICLR 2023): [arxiv.org/abs/2210.03629](https://arxiv.org/abs/2210.03629)
- Lei Wang et al., *Plan-and-Solve Prompting* (ACL 2023): [arxiv.org/abs/2305.04091](https://arxiv.org/abs/2305.04091)
- Noah Shinn et al., *Reflexion: Language Agents with Verbal Reinforcement Learning* (NeurIPS 2023): [arxiv.org/abs/2303.11366](https://arxiv.org/abs/2303.11366)
- 延伸原典导读：[[Knowledge/AI Agent Engineer/content/landmarks/zh-CN/01-ReAct-推理与行动闭环|ReAct 原典]] · [[Knowledge/AI Agent Engineer/content/landmarks/zh-CN/04-Reflexion-用语言反馈从失败中学习|Reflexion 原典]]

---
上一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/hello-agents/01-架构全景与16章学习地图|01 架构全景与 16 章学习地图]] · 下一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/hello-agents/03-GSSC上下文管道与认知记忆子系统|03 GSSC 上下文管道与认知记忆子系统]]
