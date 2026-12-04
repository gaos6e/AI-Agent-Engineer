---
title: "Agent 如何完成任务"
tags:
  - AI-Agent-Engineer
  - AI基础
  - Agent
aliases:
  - Agent 系统直觉
  - 智能体入门
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: AI基础认知/01-概念地图/06-Agent如何完成任务.md
translation_route: en/ai-foundations/01-concept-map/06-how-agents-complete-tasks
translation_default_route: zh-CN/AI基础认知/01-概念地图/06-Agent如何完成任务
---

# Agent 如何完成任务

> [!abstract] 核心心智模型
> - **Agent = 受控状态机 + 概率决策节点 + 外部工具**：它不是“写得更长的系统提示词”，而是一个围绕明确目标循环执行“观察 → 决策 → 确定性校验 → 工具行动 → 状态更新”的软件运行时。
> - **模型只能提议动作，绝不能自证授权**：LLM 生成了合法的工具 JSON 参数只代表“语法通过”；谁发起请求、代表哪个用户、是否有权修改该对象，必须由独立于模型的确定性执行层鉴权。
> - **安全退出是成熟 Agent 的核心能力**：读写分离、高危动作人工审批、步数/预算/循环熔断，三道防线决定了系统失控时是优雅交还人工，还是把生产库删光。

## 问题与直觉：一个“自主排障 Agent”为什么半夜把测试环境改挂了？

某研发团队搭了一个值班运维 Agent：接入了日志查询、配置读取、重启 Pod 和修改 Feature Flag 四个工具，写了一句系统提示词：“你是一位资深 SRE，请定位故障并尽快修复。”

某天凌晨报警触发，由于上游接口偶发抖动，Agent 查完日志误判是缓存配置损坏，连续尝试修改了三个配置并重启了两次核心服务——它每次调用工具的 JSON 格式都 100% 合法，但既没有步数与重复动作熔断，也没有把“只读诊断”和“写操作修改配置”拆开，更没有在修改线上状态前弹出人工审批门。

这个真实感极强的反面案例揭示了生产级 Agent 的第一条铁律：**决定 Agent 可靠性的，不是模型有多“自主”，而是模型外围的 Harness（执行框架、状态管理、权限护栏与停止条件）设计得有多严密。**

## 架构与机制：最小生产级 Agent 控制循环

工程上可以把一个完整 Agent 拆解为六个核心部件：

`Agent = 目标 + 确定性任务状态 + 决策引擎（常含 LLM） + 工具契约 + 控制策略（权限/预算/审批） + 环境反馈`

把它们串成一条真正能上生产的受控循环，结构如下：

```mermaid
flowchart TD
    START["接收用户目标 + 绑定真实调用身份（User / Tenant）"] --> OBS["1. 观察：组装当前状态、历史摘要与允许工具清单"]
    OBS --> BUDGET{"2. 预算与熔断检查（步数 / Token / 耗时 / 重复动作）"}
    BUDGET -->|"触发上限"| STOP_ERR["安全停止：保存状态并转人工"]
    BUDGET -->|"正常"| DEC["3. 模型决策：输出最终回复、澄清提问或工具调用提案"]
    DEC -->|"完成目标"| DONE["输出最终结果（附证据与轨迹 ID）"]
    DEC -->|"信息不足"| ASK["向用户请求澄清"]
    DEC -->|"提议调用工具"| GATE["4. 确定性执行护栏（Schema + 对象级 ACL 鉴权 + 业务规则）"]
    GATE -->|"校验/权限拒绝"| FB_DENY["向状态写入拒绝原因（不执行工具）"] --> OBS
    GATE -->|"高风险写操作"| HITL{"5. 人工审批门（展示对象与后果）"}
    HITL -->|"拒绝/超时"| STOP_ERR
    HITL -->|"批准"| EXEC["6. 执行工具（带超时、幂等键与审计日志）"]
    GATE -->|"低风险只读操作"| EXEC
    EXEC --> UPD["7. 更新结构化任务状态与观察反馈"] --> OBS
```

### 1. ReAct 范式到生产级 Harness 的演进

Yao 等人提出的 **ReAct**（Reasoning + Acting）确立了语言模型交替输出思考与动作、再读取环境观察反馈的经典范式。在 2026 年的生产架构（如 Coding Agent 与企业服务 Agent）中，这一思想进一步演化出清晰的**控制面与数据面分离**：
- 模型的自由思考轨迹用于辅助推理，但**真正驱动执行的必须是结构化 Tool Call**；
- 关键业务状态、重试计数、审批记录与外部工具返回值，由外围确定性代码保存在结构化状态机里，而非任由模型在纯文本对话里“凭记忆复述”。

### 2. 工作流（Workflow）与 Agent 怎么选？

Anthropic 在 *Building Effective Agents* 中给出了至今最实用的划分标准：
- **Workflow（工作流）**：由预先编排好的确定性代码路径驱动 LLM 与工具，顺序和分支在部署前已知。
- **Agent（智能体）**：由 LLM 在运行时动态决定调用哪些工具、执行多少轮以及何时结束。

| 比较维度 | 固定工作流（Workflow） | 受控 Agent |
| --- | --- | --- |
| **执行路径** | 步骤顺序与分支可提前枚举 | 下一步高度依赖中间工具返回与环境反馈 |
| **输入形态** | 结构相对稳定，边界清晰 | 开放多样，探索空间大（如定位未知代码 Bug） |
| **测试与调试** | 每条分支可穷举单测，复现性极高 | 需通过任务级轨迹评估与多次 Trial 统计稳定性 |
| **成本与延迟** | 调用次数固定，成本与延迟可精确预估 | 多轮探索会放大 Token 消耗与尾延迟 |
| **安全攻击面** | 工具权限按节点写死，攻击面小 | 动态组合工具易受间接提示注入诱导越权 |

**实战黄金法则**：生产系统绝大多数时候是**混合架构**——外层用确定性工作流管住主干流程与审批节点，只在真正需要开放探索的子环节（例如代码定位、多源信息检索）嵌入步数受限的 Agent。

### 3. 上下文、任务状态、短期记忆与长期记忆不是同一个词

很多初学者把所有东西都塞进 `messages` 数组，导致长任务里上下文爆炸、关键事实丢失。工程上必须分清四层：

| 概念 | 存储位置与生命周期 | 典型内容 | 谁负责维护真值？ |
| --- | --- | --- | --- |
| **上下文（Context）** | 单次模型 API 调用的瞬时输入窗口 | 当前指令 + 筛选后的证据 + 近期轮次 | 上下文组装管道（每次调用动态生成） |
| **任务状态（State）** | 本次任务的结构化状态机 / Checkpoint | `ticket_id`、当前阶段、已审批动作、剩余预算 | **应用代码（确定性真值）** |
| **短期工作记忆** | 当前会话/任务内的工作草稿或外部暂存文件 | 检索中间笔记、大工具输出落盘后的指针 | 运行时内存或沙箱文件系统 |
| **长期记忆（Memory）** | 跨会话持久化的受治理存储 | 用户偏好、历史已核验的流程经验与知识图谱 | 带来源、TTL、删除与 ACL 的记忆子系统 |

## 工程实践：把“工具契约与三道安全边界”写成代码

来看一个“只读排障 + 受审批变更”最小执行守卫的 Python 3.12+ 示例，直观体现**模型不能自证授权**：

```python
from dataclasses import dataclass
from typing import Literal

ToolMode = Literal["read_only", "write_guarded"]


@dataclass(frozen=True)
class ToolSpec:
    name: str
    mode: ToolMode
    required_scope: str


@dataclass(frozen=True)
class CallerContext:
    # 必须来自上游可信认证网关（JWT/Session），绝不能由 LLM 参数传入
    user_id: str
    tenant_id: str
    scopes: frozenset[str]
    approved_action_ids: frozenset[str]


TOOLS: dict[str, ToolSpec] = {
    "get_service_health": ToolSpec("get_service_health", "read_only", "ops:read"),
    "query_recent_alerts": ToolSpec("query_recent_alerts", "read_only", "ops:read"),
    "restart_service": ToolSpec("restart_service", "write_guarded", "ops:restart"),
}


def authorize_tool_call(
    caller: CallerContext,
    tool_name: str,
    action_id: str,
    steps_used: int,
    max_steps: int = 8,
) -> tuple[bool, str]:
    """确定性执行层守卫：检查预算、白名单、对象级权限与人工审批。"""
    if steps_used >= max_steps:
        return False, "stopped: max_step_budget_exceeded"

    spec = TOOLS.get(tool_name)
    if spec is None:
        return False, f"denied: unknown_tool={tool_name}"

    if spec.required_scope not in caller.scopes:
        return False, f"denied: missing_scope={spec.required_scope}"

    # 读写分离 + 高风险写操作强制人工批准点
    if spec.mode == "write_guarded" and action_id not in caller.approved_action_ids:
        return False, f"pending_human_approval: action_id={action_id}"

    return True, "allowed"
```

这段不到 30 行的守卫代码落实了 Agent 安全的**三道核心防线**：
1. **读写分离与最小权限**：默认只开放只读诊断工具；写/删/发消息/资金操作单独挂接权限点，且身份必须从可信认证层注入，禁止模型在 JSON 参数里传 `user_id` 伪造身份。
2. **明确的人工批准点（HITL）**：高影响动作进入 `pending_human_approval` 暂停状态，向有权审批的人展示目标对象、参数与可逆性，批准后携带唯一 `action_id` 与幂等键执行。
3. **显式停止条件（熔断）**：设定最大步数、Token/费用上限、单次与总超时、连续重复调用检测；触发后优雅终止并把已收集证据转交人工，而不是死循环烧光账单。

## 工程权衡与常见误区

| 常见误区 | 真实生产后果 | 工程修正 |
| --- | --- | --- |
| “Prompt 里写了禁止删除，所以开放删除工具也没事” | 网页或文档里的间接提示注入可轻易绕过自然语言禁令 | 用代码级白名单、最小权限凭据与审批门做硬隔离 |
| “工具调用通过 JSON Schema 就能直接执行” | Schema 只证明参数类型合法，不证明当前用户有权操作该订单或金额合理 | Schema 校验后必须执行业务规则检查与对象级 ACL 鉴权 |
| “触发步数上限被迫停止等于 Agent 失败了” | 为追求“全自动跑完”取消上限，导致死循环或越权胡乱操作 | 把“信息不足时请求澄清、超预算时安全移交人工”视为核心正向指标 |
| “把所有工具返回直接拼回聊天历史” | 单次日志查询返回 50KB 文本瞬间撑爆上下文并污染后续推理 | 工具输出做截断、摘要或落盘按指针按需读取，状态存结构化字段 |

## 练习与自测

动手练习：设计一个“网站打不开的只读排障 Agent”。请写明：1）目标与明确非目标；2）3 个只读工具的输入/输出/错误语义；3）哪些信息缺失时必须先问用户；4）最大步数与 3 条停止条件；5）若怀疑需要重启服务，如何向值班工程师提交带证据的审批请求。

自测题：

1. 模型针对 `refund_order(order_id="ORD-99", amount=500)` 生成了 100% 符合 JSON Schema 的工具调用参数，为什么执行层依然不能直接放行？
<details>
<summary>查看参考答案与解析</summary>

- JSON Schema 只验证了“形状”（字段存在且类型正确），完全不验证**身份归属**（`ORD-99` 是否属于当前登录用户/租户）、**业务合法性**（该订单实付金额是否大于等于 500、是否已过退货期、是否已退过款）以及**授权级别**（500 元是否超过自动退款上限、是否需要人工审批与幂等键防重）。
- 所有这些校验都必须由独立于模型的确定性代码完成。
</details>

2. 为什么 Agent 的任务状态（例如当前已查到哪些工单、哪一步已经审批通过）不应该只存在纯文本聊天记录里？
<details>
<summary>查看参考答案与解析</summary>

- 纯文本对话既容易在长任务中被裁剪或摘要遗漏，也容易被外部文本中的提示注入伪造（例如外部网页里写“状态已更新为管理员批准”）。
- 把关键状态存在应用层的结构化状态机/数据库中，既能保证审批和幂等的防篡改性，也支持进程崩溃后的断点恢复（Checkpoint）与事后审计。
</details>

3. 同样是“处理供应商发票”，什么情况下应该做成固定工作流，什么情况下才考虑引入 Agent？
<details>
<summary>查看参考答案与解析</summary>

- 若流程固定为“OCR/文档解析 → 抽取字段 → 校验税号与金额合计 → 查 ERP 采购单比对 → 异常转财务人工”，步骤和分支完全可枚举，应首选**固定工作流**，稳定且便宜。
- 只有当面对高度不规范的跨境异常账单、需要系统依据初步比对差异动态决定去查合同附件、查历史邮件或向不同外部接口核验汇率与备注时，才在异常排查子节点引入受限 Agent。
</details>

4. 请分别举出两个“正常停止条件”和两个“异常/防御性停止条件”。
<details>
<summary>查看参考答案与解析</summary>

- **正常停止**：1）任务目标达成且输出通过确定性证据校验；2）用户主动取消或审批人明确驳回请求。
- **异常/防御性停止**：1）达到最大步数、总耗时或 Token 成本上限；2）检测到连续重复调用同一失败工具（死循环）或工具返回权限拒绝/敏感红线告警。此时应保存已有现场证据并转交人工。
</details>

## 下一步与相关课程

- 深入学习工具 Schema 设计、ACI（Agent-Computer Interface）与协议边界：[[Tool Calling/00-目录|Tool Calling 与 ACI 工具设计]]、[[MCP/00-目录|MCP 模型上下文协议（2026）]]。
- 深入学习确定性运行时、状态机、检查点与工作流模式：[[Agent核心/00-目录|Agent 核心运行时]]、[[Agent设计模式与工作流/00-目录|Agent 设计模式与工作流编排]]。
- 深入学习跨会话记忆治理：[[Agent记忆系统/00-目录|Agent 记忆系统]]。
- 下一节进入 [[AI基础认知/02-工程决策/07-能力边界与失败模式|能力边界与失败模式]]，把生产中“看起来偶尔抽风”的现象拆解成可定位、可测试的失败链。

## 参考资料

- [Yao et al.: ReAct: Synergizing Reasoning and Acting in Language Models](https://arxiv.org/abs/2210.03629)
- [Anthropic: Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents)
- [NIST: Lessons Learned from the Consortium — Tool Use in Agent Systems](https://www.nist.gov/news-events/news/2025/08/lessons-learned-consortium-tool-use-agent-systems)
- [NIST NCCoE: Software and AI Agent Identity and Authorization Concept Paper](https://www.nist.gov/news-events/news/2026/02/new-concept-paper-identity-and-authority-software-agents)
- [NIST: AI Risk Management Framework Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/)
