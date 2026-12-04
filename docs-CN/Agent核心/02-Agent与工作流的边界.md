---
title: "Agent 与工作流的边界"
tags:
  - agent-core
  - workflow
  - architecture
aliases:
  - Agent 选型边界
  - Agent 自治等级
difficulty: intermediate
estimated_minutes: 30
source_checked: 2026-12-04
content_origin: original
content_status: dynamic
lang: zh-CN
translation_key: Agent核心/02-Agent与工作流的边界.md
translation_route: en/agent-core/02-boundary-between-agents-and-workflows
translation_default_route: zh-CN/Agent核心/02-Agent与工作流的边界
---

# Agent 与工作流的边界

> [!abstract] 核心心智模型
> - **分水岭是“谁控制执行路径”，而不是“有没有调用 LLM”**：代码预定义步骤与分支的是 Workflow，哪怕内部调用了十次模型；只有当下一步依赖未知环境观察、必须由模型动态选工具与纠偏时，才真正需要 Agent。
> - **自治是光谱而非开关**：绝大多数生产系统最佳实践都是“**确定性固定外壳 + 局部受限自治内核**”——把身份鉴权、资金上限、审批与提交锁死在确定性代码里，只把非结构化探索与候选生成交给局部 Agent。
> - **先建简单 Baseline 再加自治复杂度**：没有同一测试集上跑赢规则脚本与固定 Workflow 的量化评测证据，就绝不该为了“看起来更智能”承担多轮循环的尾延迟、成本与安全风险。

## 本节目标

学完后，你应能：

- 在单次调用、确定性程序、LLM 工作流和 Agent 之间做可解释选择。
- 用任务不确定性、可验证性、风险、成本和失败恢复决定自治等级。
- 设计“固定外壳 + 局部自治”的混合架构。
- 通过 baseline/eval 证明 Agent 的复杂度确有收益。

## 四种结构，不是两个标签

| 结构 | 谁控制路径 | 适合场景 | 典型例子 |
| --- | --- | --- | --- |
| 确定性程序 | 代码/规则 | 输入和变换完全可定义 | 定时复制文件、校验 JSON |
| 单次 LLM 调用 | 应用只调用一次模型 | 受控摘要、分类、抽取 | 从工单提取字段 |
| LLM 工作流 | 代码预定义步骤/分支，模型完成局部判断 | 路径大体可知、需语言理解 | 解析→校验→审批→入账 |
| Agent | 模型根据环境反馈动态选择步骤和工具 | 路径/步数难预设、需探索与纠错 | 在未知仓库中定位回归 |

Anthropic 的第一方工程文章把 workflow 描述为预定义代码路径，把 agent 描述为模型动态控制过程与工具使用。OpenAI 的工程指南也把 Agent 的核心放在模型管理执行、动态选择工具并能在失败时停止/交还控制。两者都建议从简单方案开始。

这不是产品命名争论。一个名为“Agent”的 SDK 流程可以完全是固定工作流；一个没有框架的短 loop 也可以是真正的 Agent。

## 六个选型问题

### 1. 下一步是否依赖未知观察

如果在设计时能列出绝大多数步骤与合法分支，优先工作流。若必须探索环境、每次观察都会改变下一步，Agent 才有明显价值。

### 2. 成功是否可验证

Agent 会放大错误链。若无法定义外部成功证据，先改善任务和 verifier，而不是增加自主规划。

### 3. 风险是否可隔离和恢复

若错误会产生不可逆财务、法律、人身或公开沟通影响，应降低自治：用候选生成、人工审批、沙箱或固定工作流包住高风险步骤。

### 4. 规则是否已复杂到难维护

大量例外、非结构化材料和上下文判断可能适合模型；但“规则多”也可能说明领域模型或数据质量有问题。先比较规则/分类器 baseline。

### 5. 延迟与成本是否允许多轮

Agent 每轮都可能调用模型和工具，尾延迟、成本、限流与复合失败都会增长。质量提升必须通过真实任务集衡量。

### 6. 操作者能否理解和接管

必须能看到进度、停止原因、已产生副作用和下一审批对象。无法安全接管的自治不是成熟设计。

## 一个实用评分表

每项 0–2 分：

| 维度 | 0 | 1 | 2 |
| --- | --- | --- | --- |
| 路径不确定性 | 固定 | 少量分支 | 需持续探索 |
| 环境反馈 | 无 | 一两次 | 多轮决定下一步 |
| 成功验证 | 确定 | 部分人工 | 可自动验证但路径开放 |
| 可恢复性 | 难恢复 | 可审批/补偿 | 沙箱、幂等、检查点完备 |
| 规则维护 | 简单 | 中等 | 语言/例外高度复杂 |
| 多轮收益 | 无证据 | 小样本有效 | 评测稳定显著 |

评分不是自动决策：

- 路径与反馈低：确定性程序/单次调用。
- 中等：LLM 工作流或 router。
- 路径与反馈高，且验证/恢复也成熟：局部或完整 Agent。
- 风险高但恢复差：无论总分多高，都不应直接全自动。

## 固定外壳，自治内核

在实际生产系统里，全自动自治往往是最差解，而**确定性外壳包住局部受限 Agent** 才是兼顾灵活性与可控性的主力架构：

```mermaid
flowchart LR
    E["确定性入口 (鉴权 / 范围 / 硬预算)"] --> A["局部受限 Agent (只读探索 / 检索 / 候选生成)"]
    A --> V["确定性 Verifier (规则 / 限额 / 证据核验)"]
    V -->|"超阈值或证据冲突"| H["人工审批与接管 (HITL)"]
    V -->|"符合低风险规则"| C["固定提交步骤 (幂等键 + 审计日志)"]
    H -->|"批准"| C
    H -->|"拒绝或取消"| X["受控终止与补偿记录"]
```

以客服退款系统为例，对比把一切塞给 Agent 与“固定外壳 + 自治内核”的工程实现差异（Python 3.12+）：

```python
from dataclasses import dataclass
from decimal import Decimal

@dataclass(frozen=True)
class RefundCandidate:
    order_id: str
    reason_code: str
    proposed_amount: Decimal
    evidence_ids: tuple[str, ...]

def handle_refund_hybrid(principal, order_id: str, thread_id: str, explorer_agent, payment_api) -> dict:
    # 1. 固定外壳：先做不可绕过的身份鉴权、归属校验与法定退款窗口检查
    order = payment_api.get_owned_order(principal=principal, order_id=order_id)
    if not order.is_refundable():
        return {"status": "rejected", "reason": "outside_refund_policy"}

    # 2. 局部受限 Agent：仅持只读工具，从非结构化对话与附件中归纳候选理由和金额
    candidate: RefundCandidate = explorer_agent.investigate_readonly(
        order_id=order.id,
        thread_id=thread_id,
        max_steps=4,
    )

    # 3. 确定性 Verifier + 分级审批：模型绝不能自行决定资金上限或绕过审批
    if candidate.proposed_amount > order.paid_amount or not candidate.evidence_ids:
        return {"status": "blocked", "reason": "invalid_candidate_evidence"}
    if candidate.proposed_amount > Decimal("100.00"):
        return {"status": "waiting_approval", "candidate": candidate}

    # 4. 固定提交步骤：宿主生成幂等键并调用支付 API，记录审计回执
    receipt = payment_api.submit_refund(
        order_id=order.id,
        amount=candidate.proposed_amount,
        idempotency_key=f"refund:{order.id}:{thread_id}:v1",
    )
    return {"status": "completed", "receipt_id": receipt.id}
```

模型只负责它最擅长的非结构化证据梳理，而不染指资金权限、收款账户或是否跳过审计。当需要把多步 Workflow 编排（Routing、Parallel、Evaluator–Optimizer、Durable Workflow）与具体 SDK 落地结合时，可衔接到 [[Agent设计模式与工作流/00-目录|Agent 设计模式与工作流编排]]、[[MCP/00-目录|MCP]] 与 [[现代Agent框架与SDK/00-目录|现代 Agent 框架与 SDK 选型]]。

## 自治不是开关

可以逐级增加：

1. **建议**：只生成计划/候选，不执行工具。
2. **只读 Agent**：可探索，不能写。
3. **受限写入**：写动作逐项审批。
4. **规则内自动写入**：低风险、幂等、小范围自动；超界暂停。
5. **长任务自治**：有持久检查点、预算、监控与接管。

每升一级都要增加相应 eval、安全和恢复证据。不要用“模型更强了”替代风险论证。

## 典型模式怎样归类

| 模式 | 默认归类 | 何时变成 Agent |
| --- | --- | --- |
| prompt chaining | 工作流 | 模型能动态选择是否/如何继续 |
| routing | 工作流 | router 可循环探索并改路 |
| parallelization | 工作流 | 子任务集合由模型动态生成与收敛 |
| evaluator–optimizer | 工作流 | 迭代次数/工具/路径由模型动态控制 |
| planner–executor | 取决于实现 | 计划可根据观察自由修改且步数开放 |

不要因出现多个 LLM call 就称为 Agent。

## 评测复杂度是否值得

建立三条 baseline：

1. 规则或确定性脚本；
2. 单次 LLM/固定 workflow；
3. 受限 Agent。

用同一任务集比较：

- 任务成功与关键子目标；
- 人工介入率；
- 非法动作/安全违规；
- p50/p95 延迟与模型/工具成本；
- 平均步数、重复动作与恢复成功率；
- 结果可解释/可审计性。

若 Agent 只提高少量主观“看起来更聪明”，却显著增加成本和失败面，应回退到更简单结构。

## 反例与改造

### 固定报表上传

“每天 9 点读取固定 CSV，校验后上传固定位置”使用调度器 + 脚本。LLM 只可用于异常解释；无需 Agent 动态决定路径。

### 未知仓库性能回退

需要探索文件、运行不同测试、根据 profile 调整假设，路径难预设。可使用 Agent，但：

- 限制仓库与命令；
- 默认只读，修改走 diff；
- 时间/步骤上限；
- 完成必须有 benchmark 证据。

### 客服退款

不要让 Agent 直接全自动退款。把材料理解做成局部 Agent，把身份、金额、账户、审批与支付提交放固定外壳。

## 动手练习

选择以下任务并完成 ADR：

- 自动处理客户退款；
- 迁移 500 个 Markdown；
- 调查生产 API 延迟上升；
- 每周生成固定报表。

ADR 至少回答：选择哪一级自治、为什么不用更简单方案、哪些动作固定、成功证据、预算、最坏失败、人工接管和回退方案。

## 自测

1. workflow 与 Agent 的核心区别是谁控制执行路径，还是是否使用 LLM？

<details>
<summary>查看参考答案与解析</summary>

核心区别在于**谁控制执行路径**，而不是是否使用 LLM。只要步骤顺序、分支条件和工具调用路径由代码预先编排好，哪怕里面串联了多个 LLM 节点（Prompt Chaining、Routing、Parallelization），它依然属于 **Workflow**；只有当系统必须根据未知的环境反馈由模型动态决定下一步调用什么工具、何时调整策略时，才属于 **Agent**。

</details>

2. 为什么“规则很多”不足以证明需要 Agent？

<details>
<summary>查看参考答案与解析</summary>

“规则很多”常常暴露的是领域建模混乱、边界条件未收敛或上游数据质量差，而非必须引入多轮自治探索。很多“规则复杂”的场景用结构化配置表、确定性状态机、轻量分类器或“单次 LLM 抽取 + 确定性规则引擎”就能以更低的成本、延迟和错误率解决。只有在先跑通简单 Baseline 并证明语言例外和开放探索确实带来稳定评测收益时，才值得升级到 Agent。

</details>

3. 哪些高风险步骤应留在固定外壳？

<details>
<summary>查看参考答案与解析</summary>

凡是涉及**不可逆副作用、权限边界与合规底线**的步骤都应锁死在确定性固定外壳中：身份认证与资源归属校验、硬性预算与金额上限、法定/业务资格规则、敏感数据出站白名单、高风险人工审批门禁、带幂等键的最终写入提交（支付、删除、生产发布、公开沟通）以及审计与补偿日志。

</details>

4. 如何用 baseline 证明多轮 Agent 的价值？

<details>
<summary>查看参考答案与解析</summary>

在同一套代表性真实任务集上并排评估三条 Baseline：① 纯规则/确定性脚本；② 单次 LLM 调用或固定 Workflow；③ 局部受限 Agent。同时对比任务成功率、关键子目标完成度、人工介入率、非法动作/安全违规率、p50/p95 延迟与单任务总成本。只有当 Agent 在客观指标上带来显著净收益、且额外延迟/成本/风险可接受时，复杂度才成立。

</details>

5. 只读 Agent 与自动写入 Agent 需要的验证证据有什么不同？

<details>
<summary>查看参考答案与解析</summary>

**只读 Agent**（自治等级 2）的验证重点在于信息真实性、引用溯源、不越权读取跨租户数据、不泄露隐私和预算可控；**规则内自动写入 Agent**（自治等级 4）除了上述全部要求外，还必须额外提供：严格参数与范围边界测试、写前业务状态复核、幂等去重与崩溃后 Receipt 对账证明、补偿或回滚演练记录，以及“即便遇到间接提示注入也不会突破写范围”的对抗测试证据。

</details>

能写出一份有 baseline、风险和回退的选型 ADR，才算掌握。

## 下一步

进入 [[Agent核心/03-状态、上下文与记忆|状态、上下文与记忆]]，让选定的 Agent 能跨多轮保持事实一致；若想系统学习 Workflow 编排与 Durable Execution 模式，可同时参考 [[Agent设计模式与工作流/00-目录|Agent 设计模式与工作流编排]]。

## 参考资料

以下为第一方工程资料，核查日期：2026-12-04。

- [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI: A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)
