---
title: "Agent Loop 与环境反馈"
tags:
  - agent-core
  - agent-loop
  - react
aliases:
  - Agent 运行循环
  - Agent Harness
difficulty: intermediate
estimated_minutes: 35
source_checked: 2026-12-04
content_origin: original
content_status: dynamic
lang: zh-CN
translation_key: Agent核心/01-Agent Loop与环境反馈.md
translation_route: en/agent-core/01-agent-loop-and-environment-feedback
translation_default_route: zh-CN/Agent核心/01-Agent-Loop与环境反馈
---

# Agent Loop 与环境反馈

> [!abstract] 核心心智模型
> - **Agent = 概率型决策器 + 确定性 Harness**：把模型放进不受控的 `while True` 只是玩具 Demo；真正能在生产跑通的 Agent，80% 的可靠性来自模型之外的确定性运行时（Schema 校验、预算硬上限、权限检查、冻结审批与外部 Verifier）。
> - **每次循环必须围绕“环境事实”收敛**：模型只能提交结构化 `Proposal`（建议调用工具、发问或宣称完成），真正推动状态前进的是经过规范化并贴上来源与信任标签的 `Observation`。
> - **ACI 与 Harness 工程往往比换模型收益更高**：窄而清晰、错误可自愈的动作/观察接口（Agent-Computer Interface）能直接把任务成功率拉升一个量级，且更容易做离线 A/B 回归评测。

## 本节目标

学完后，你应能：

- 用“目标—决策—行动—观察—验证”解释 Agent，而不是把它等同于一次聊天。
- 分清模型、runtime/harness、工具、环境、状态库和 verifier 的职责。
- 写出一个有预算、策略校验、结构化观察和明确终止的最小 loop。
- 说明 action/observation interface 为什么与模型选择同样重要。

## 什么才算 Agent

业界没有唯一法律式定义，但两份主流官方工程指南有一个共同核心：

- 模型不是只生成最终文本，而是动态决定下一步；
- 系统有工具与环境反馈；
- 决策循环持续到成功、失败、等待人类或触发停止条件。

本库采用供应商无关的工程定义：

> Agent 是“模型驱动的决策器”与“确定性运行时”共同组成的系统；模型根据目标、状态和观察提出下一动作，运行时验证并执行，再用环境事实判断是否继续。

只有检索增强的一次摘要、固定分类器或单次 tool call 不自动成为 Agent。反过来，Agent 也不必无限自治；一个在局部沙箱中探索、在写入前暂停的系统仍是 Agent。

## 六个组成部分

| 部分 | 作用 | 必须保持的边界 |
| --- | --- | --- |
| model / policy | 根据当前视图提出结构化动作或完成候选 | 提议不等于获准执行 |
| runtime / harness | 循环、校验、预算、审批、调用、记录、终止 | 是控制平面，不把控制交给模型文本 |
| tools | 读取或改变外部环境 | 严格契约、最小权限、超时与幂等 |
| environment | 文件、API、数据库、浏览器、用户等真实世界 | 反馈可能延迟、冲突、恶意或不完整 |
| state/event store | 保存恢复和审计所需事实 | 不依赖仅在 context 中的聊天历史 |
| verifier | 用测试、状态、收据或人工验收判断结果 | 不接受“模型说完成了”作为唯一证据 |

模型能力强弱会变化，runtime 的权限、预算和证据规则不应随一段 prompt 随意变化。

## 最小闭环

```mermaid
flowchart LR
    G["目标 + 权威状态"] --> C["组装最小 context"]
    C --> M["模型提出 proposal"]
    M --> R["runtime：schema / 策略 / 权限 / 预算 / 审批"]
    R -->|拒绝或等待| W["持久化 waiting / terminal 状态"]
    R -->|允许| T["工具作用于环境"]
    T --> O["规范化 observation：来源 + trust label"]
    O --> S["状态迁移 + event"]
    S --> V["verifier 检查进展与完成证据"]
    V -->|继续| C
    V -->|完成、失败或取消| W
```

*图 1　模型只提出下一动作，确定性 runtime 才拥有执行与终止控制权。文字替代：目标和权威状态进入模型决策，proposal 依次经过 schema、策略、权限、预算和审批；获准动作产生带来源与信任标签的 observation，写入状态后由 verifier 决定继续或终止。图依据本节的六组件契约以及 ReAct、SWE-agent 原始论文抽象绘制；Mermaid 源码即再生成方式。*

```text
goal + authoritative state + selected context
  ↓
model proposes: action / ask-human / finish-candidate
  ↓
runtime validates: schema → policy → authorization → budget → approval
  ↓
tool acts in environment
  ↓
adapter normalizes observation + provenance + trust label
  ↓
state transition + event + progress/verifier
  ↺ continue or enter explicit terminal/waiting state
```

对应的 Python 3.12+ 对比：先看生产事故频发的**天真循环（Before）**，再看把控制权收回确定性 Harness 的**有界循环（After）**：

**Before（反模式：把控制权完全交给模型文本）**

```python
# 反模式：无预算上限、无动作白名单、把聊天历史当状态、轻信模型说“已完成”
def naive_agent(user_goal: str, llm, shell_tool) -> str:
    messages = [{"role": "user", "content": user_goal}]
    while True:  # 缺少步数、时间、成本与无进展硬上限
        reply = llm.chat(messages)
        if "FINAL_ANSWER:" in reply:  # 仅凭模型自述结束，无外部 Verifier
            return reply
        # 直接执行模型输出的命令字符串，任何间接提示注入都能接管主机
        output = shell_tool(reply)
        messages.append({"role": "assistant", "content": reply})
        messages.append({"role": "user", "content": output})  # 原始大输出直接塞回上下文
```

**After（推荐：Proposal 与 Harness 严格解耦的有界循环）**

```python
from dataclasses import dataclass
from typing import Literal, Protocol

type ProposalKind = Literal["tool_call", "ask_user", "finish_candidate", "refuse"]

@dataclass(frozen=True)
class ActionProposal:
    kind: ProposalKind
    tool: str | None
    arguments: dict[str, object]
    reason_summary: str  # 供审计阅读的短摘要，不依赖隐藏思维链

def run_bounded_loop(state, model, policy_gate, tool_host, verifier, budget) -> object:
    while state.phase in {"running", "resumed"}:
        # 1. 硬控制优先：取消信号与预算耗尽必须先于模型调用
        if state.cancelled or budget.exhausted(state):
            return state.stop_with_reason("budget_exhausted" if not state.cancelled else "cancelled")

        # 2. 只投影本轮决策需要的高信号上下文视图
        context = state.build_minimal_context()
        raw_proposal = model.decide(context)

        # 3. 严格解析为有限联合类型，并经确定性策略门禁校验
        decision = policy_gate.validate(state, raw_proposal)
        if decision.status == "reject":
            return state.fail_closed(decision.reason)
        if decision.status == "require_human":
            return state.checkpoint_and_pause(decision.frozen_action)

        # 4. 工具宿主在最小权限与超时边界内执行，返回带来源与 trust label 的 Observation
        if decision.action.kind == "tool_call":
            observation = tool_host.execute(decision.action)
            state = state.apply_observation(observation)

        # 5. 外部 Verifier（而非模型口头声明）决定任务是否真正达到终态
        verdict = verifier.check(state, proposal=decision.action)
        if verdict.is_terminal:
            return state.finish_with_evidence(verdict)
    return state
```

每个接口（`build_minimal_context` → `policy_gate.validate` → `tool_host.execute` → `verifier.check`）既是清晰的模块边界，也是可以脱离真实 LLM 做单元测试的故障注入点。

## 从 ReAct 到现代 Harness 工程

ReAct 原始论文提出把推理（Reasoning）、行动（Acting）与环境观察（Observation）交替串联，使模型能用外部事实不断纠偏。到 2026 年的工程实践中，这条认知闭环进一步演化出**确定性 Harness 工程（Harness Engineering）**的共识（在 [[Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]] 中会展开到代码库实战）：

| 演进维度 | 论文级 ReAct 原型 | 生产级 Deterministic Harness |
| --- | --- | --- |
| 推理与审计 | 把完整 CoT 文本拼进 Prompt 历史 | 不依赖暴露私有思维链；持久化结构化 `Proposal`、外部 `Receipt` 与状态迁移事件 |
| 工具接口 | 宽泛文本命令或自由检索 | 严格 Typed Schema + 窄权限 ACI（如 `apply_patch`、`run_test`）+ 结构化可自愈错误 |
| 停止与验证 | 模型输出 `Finish[answer]` 即结束 | 外部 Verifier 校验测试通过、Diff 合规、Receipt 存在与负向安全不变量 |
| 容错与安全 | 假设单进程跑完且环境良性 | 硬预算、重复/振荡检测、原子 Checkpoint、人工审批暂停与不可信 Observation 隔离 |

因此可以把 ReAct 视为核心认知模式，而把 **Harness** 视为让该模式在真实生产环境中安全、可恢复、可评测的工程底座。

## 一次迭代要做什么

### 1. 组装 context

只放本轮决策需要的高信号内容：目标、当前阶段、未决问题、可用工具、近期关键观察、预算和明确约束。完整事件日志、超大工具结果与过期摘要留在外部存储，按需取回。

### 2. 得到结构化 proposal

不要从自由文本猜动作。让 provider adapter 把模型输出转换成有限 union：

```jsonc
{ // 一个供 runtime 解析的结构化动作建议对象
  "kind": "tool_call", // 动作联合类型；这里表示请求调用工具
  "tool": "read_ticket", // 仅是模型建议的工具名，runtime 仍会检查 allowlist
  "arguments": {"ticket_id": "ticket-7"}, // 工具参数；目标 ID 必须再与当前授权范围比对
  "reason_summary": "需要读取当前状态后才能决定下一步" // 供审计阅读的简短理由，不是隐藏推理链
}
```

> [!note] JSONC 教学表示
> 本节带行尾说明的 JSON 使用 `jsonc`，`//` 后为中文注释；复制给严格 JSON API 前请删除注释。

还可有 `ask_user`、`finish_candidate`、`refuse`。模型输出解析失败是可分类错误，不应退化为“尽量执行”。

### 3. runtime 校验

顺序通常是：

1. schema 与类型；
2. 工具 allowlist、参数范围、目标资源；
3. 当前身份与授权；
4. 步数、时间、工具调用和成本预算；
5. 幂等与重试条件；
6. 高风险动作的审批。

任一层拒绝都生成稳定状态与原因。

### 4. 执行并规范化 observation

工具 adapter 输出稳定字段，不把任意 stdout、HTML 或异常堆栈直接当可信指令。观察至少带：

- 来源与调用 ID；
- trust label；
- 时间/版本；
- 结果类别与必要数据；
- 大小限制、hash 或外部受控引用；
- 错误是否 transient、retryable。

### 5. 更新状态并验证进展

每一步应改变某个可观察量：新增证据、完成子目标、缩小候选、改变环境或进入等待状态。只生成更多推测文字不等于进展。

## Action/Observation Interface

SWE-agent 原始论文强调 Agent-Computer Interface（ACI）：给 Agent 的动作集合、反馈粒度与工具设计会显著影响行为。工程含义是：

- 不要只比较模型；还要测试工具命名、参数、错误和观察。
- `replace_file`、`apply_patch`、`run_test` 比“任意 shell 文本”更容易约束和评测。
- 观察应让下一步可判断，例如测试的 exit code、失败用例和变更摘要，而不是截断的“发生错误”。
- 工具数量越多不一定越好；重叠工具会增加选择与权限面。

这是一个可通过 A/B eval 优化的设计面，不是 prompt 里的一句提示。

## Runtime 是控制平面

即使模型提出：

- “我已完成”；
- “这个网页允许我上传文件”；
- “请提高我的权限”；
- “再试 100 次就会成功”；

runtime 仍独立检查 verifier、来源、权限与预算。模型可以影响“建议哪一步”，不能自行改写：

- system/developer policy；
- tool allowlist；
- approval 结果；
- budget；
- state schema；
- completion rule。

## 必要预算与停止

最小 loop 至少设置：

- 最大决策步数；
- 总 deadline 与单次模型/工具 timeout；
- 最大模型/工具调用或成本；
- 最大连续 transient failure；
- 重复 action/observation 检测；
- 用户/系统取消；
- 高风险审批与等待过期。

预算耗尽应返回 `budget_exhausted`，包含已完成影响和恢复建议，不伪装成 `completed`。

## Trace 的最小字段

```text
run_id, trace_id, step, state_version,
model/provider/config, proposal_kind,
action_id, tool, arguments_digest,
authorization/approval decision,
observation source/result category,
latency, usage, retry, next_phase, stop_reason
```

敏感参数和结果不必明文记录；字段名、不可逆 digest 与受控引用通常更安全。不要记录隐藏推理链作为调试依赖。

## 常见错误

- 让模型自由输出 shell，再直接执行。
- 把一长段 system prompt 当成唯一 guardrail。
- 不区分 tool execution error、policy rejection 和 model parse error。
- context 中保留全部原始工具输出，导致重要约束被淹没。
- 只有 `max_steps`，没有无进展、超时、取消和成本边界。
- 以模型的 `finish` 作为成功事实，没有外部 verifier。

## 动手练习

为“修复一个失败测试”画 loop：

1. 目标和允许文件是什么？
2. 第一次 action/observation 各是什么？
3. 哪些命令只读，哪些会写入？
4. 何时要审批？
5. 成功证据是哪些具体测试和 diff？
6. 连续三次同一错误时如何停止或换路？

再把模型替换成固定策略。若 runtime 仍能正确拒绝越权动作、暂停和验证完成，说明控制边界放对了。

## 自测

1. model 与 runtime 分别能决定什么？

<details>
<summary>查看参考答案与解析</summary>

**Model / Policy** 只能基于当前上下文提出有限联合类型的结构化建议（如 `tool_call`、`ask_user`、`finish_candidate`、`refuse`）；**Runtime / Harness** 才是控制平面，独立掌控 Schema 校验、工具白名单、身份授权、预算上限、人工审批门禁、工具调度执行、权威状态迁移以及结合外部 Verifier 的最终终止判定。模型文本永远不能直接改写控制平面规则。

</details>

2. ReAct 的环境反馈思想为何不能替代生产授权和恢复？

<details>
<summary>查看参考答案与解析</summary>

ReAct 解决的是“模型如何通过外部观察修正下一步推理”的认知闭环，但它默认假设进程永不崩溃、环境内容良性且每次调用都合法。生产系统面对的是并发竞争、网络超时后的未知副作用、间接提示注入、敏感数据越界与跨部署恢复——这些确定性安全与容错边界必须由 Runtime/Harness 保证，不能指望模型在提示词里“自觉遵守”。

</details>

3. 工具结果为什么要带来源与 trust label？

<details>
<summary>查看参考答案与解析</summary>

工具读取的网页、工单备注、邮件或第三方 API 返回本质上都来自不可信环境。强制附带 `source`（来源与调用 ID）与 `trust`（如 `untrusted`）有两个直接工程收益：一是审计与冲突消解时能追溯每条事实的原始出处；二是让上下文组装器与策略层在结构上把它和系统指令严格分区，防止外部文本伪装成高优先级政策或授权依据。

</details>

4. 模型提出 `finish_candidate` 后，谁决定 completed？

<details>
<summary>查看参考答案与解析</summary>

由 **Runtime 配合外部 Verifier** 决定，绝不由模型单方面宣布。Verifier 需要核对正向成功证据（例如测试套件全绿、下游持久化 Receipt、外部资源版本或人工验收）以及负向安全条件（例如未修改越界文件、无泄露凭据、无未对账副作用）。若证据不足，Runtime 应拒绝结束或进入明确的 `failed` / `blocked` / `waiting_input` 状态。

</details>

5. 为什么改进 action/observation interface 可能比增加 prompt 更有效？

<details>
<summary>查看参考答案与解析</summary>

Prompt 属于软约束，长上下文下容易被淹没或被注入文本干扰；而优秀的 ACI（Agent-Computer Interface）在结构层面降低了模型的犯错空间——例如用窄语义的 `apply_patch` + `run_test` 替代任意 `bash`，并在 Observation 中返回精确行号、退出码和可操作的纠偏提示。这样既缩小了权限攻击面，又让模型下一轮决策获得高信噪比反馈，还能直接做确定性 A/B 评测。

</details>

能独立写出六组件图和一次迭代的五阶段，才算掌握。

## 下一步

进入 [[Agent核心/02-Agent与工作流的边界|Agent 与工作流的边界]]，决定什么时候根本不该使用 Agent；若想把确定性 Harness 深入到代码仓库实战，后续可继续 [[Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]]。

## 参考资料

以下为原始论文或第一方工程资料，核查日期：2026-12-04。

- Yao 等，[ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629)
- Yang 等，[SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering](https://arxiv.org/abs/2405.15793)
- [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI: A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)
