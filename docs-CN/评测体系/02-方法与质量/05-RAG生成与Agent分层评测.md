---
title: "RAG、生成与 Agent 分层评测"
aliases:
  - Layered RAG and agent evaluation
tags:
  - 评测
  - RAG
  - Agent
  - Trace评分
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 评测体系/02-方法与质量/05-RAG生成与Agent分层评测.md
translation_route: en/evaluation-framework/methods-and-quality/05-layered-rag-generation-and-agent-evaluation
translation_default_route: zh-CN/评测体系/02-方法与质量/05-RAG生成与Agent分层评测
---

# RAG、生成与 Agent 分层评测

> [!abstract] 核心心智模型
> - **端到端回答错误只是发烧症状，分层评测才是验血和拍片**：只看最终文本，你永远分不清是“检索没召回”“上下文截断了”“工具参数填错了”，还是“模型编造了没执行的动作”。
> - **多轮轨迹评分（Trajectory Grading）检查的是“里程碑 + 不变量”，而不是死板的唯一工具序列**：允许 Agent 走多条合法求解路径，但严控必须经过的权限校验与绝对禁止的越权动作。
> - **RAG 必须把“答案碰巧对”和“引用忠实（Citation Fidelity）”拆开测**：模型靠预训练记忆猜对答案却挂了个假引用，一旦政策变更就会立刻产生高危幻觉。
> - **组件测试定位快，端到端沙箱测交互真实性**：两者像单元测试与集成测试一样互补，缺一不可。

## 问题与直觉：为什么端到端准确率掉 15% 时，全团队吵了一整天

某企业内部 IT 运维 Agent（结合知识库 RAG + 工单/权限工具调用）在周度回归里端到端成功率从 86% 掉到了 71%。

因为只有一条端到端分数，会议室里立刻陷入甩锅大战：
- 做检索的同学说：“Embedding 模型根本没动，肯定是你们新换的基座 LLM 变傻了！”
- 做 Prompt 的同学说：“提示词只加了两句格式约束，肯定是工单接口返回变慢了！”
- 做工具的同学说：“工具返回 200 OK，谁知道模型自己为什么乱调！”

最后花了一整天逐条翻日志才真相大白：根本不是单一问题——其中 6% 是因为知识库新上传了一批同名旧版本 PDF 且未按 `updated_at` 过滤（**检索层**）；5% 是因为上下文窗口超预算把第 4 条关键工具结果截断了（**上下文层**）；还有 4% 是因为多轮追问后 Agent 在第 3 轮忘了携带幂等键导致重复建单（**多轮轨迹与 Outcome 层**）。

如果你从一开始就按数据流建立**六层归因栈**，这三类故障在跑完评测的 30 秒内就会自动分流到对应负责人。

## RAG 与多轮 Agent 六层归因栈

```mermaid
flowchart TD
    Q["用户多轮输入\n含意图与约束"] --> L1["第 1 层：Query 理解与检索\nRecall@k / Precision@k / ACL 权限与新鲜度"]
    L1 --> L2["第 2 层：上下文组装与生成忠实\nCitation Fidelity / 证据外断言 / 正确拒答"]
    L2 --> L3["第 3 层：多轮意图规划与澄清\n识别缺失参数 / 不盲猜高危操作"]
    L3 --> L4["第 4 层：工具选择与参数契约\n工具名 / ID / 范围 / 幂等键 Schema"]
    L4 --> L5["第 5 层：多轮轨迹不变量\n无死循环 / 必经安全前置检查 / 禁用工具=0"]
    L5 --> L6["第 6 层：真实环境 Outcome\n数据库 / 文件系统 / 外部 API 终态与零副作用"]
    L6 --> E["分层归因报告\n精确标注故障层而非笼统报“回答错”"]
```

## RAG 的三段拆解：检索、上下文与引用忠实

哪怕是一个纯只读问答系统，也至少要拆成三段独立度量：

1. **检索层（Retrieval）**：
   - `Recall@k`：完成回答所必需的黄金证据（Gold Evidence）有多少进入了前 $k$ 条召回结果？
   - `Precision@k` 与 `MRR`：排在前面的结果里有多少是噪声？
   - **权限与版本硬断言**：低权限用户是否被彻底隔离在机密文档之外？已作废的旧政策是否被元数据过滤掉？
2. **上下文组装层（Context Assembly）**：
   - 召回排第 3 名的黄金片段，有没有因为 Token 预算裁剪（Trimming）或顺序安排被挤掉？详见 [[上下文工程/00-目录|上下文工程]]。
3. **生成与引用忠实层（Grounded Generation & Citation Fidelity）**：
   - **答案正确性 ≠ 引用忠实度**：如果用户问“2026 年差旅住宿上限是多少”，模型凭记忆答对了“800 元”，却引用了一篇讲“餐饮报销”的文档，这篇回答在企业合规场景里依然是**严重缺陷**。
   - **无据拒答（Abstention）**：当检索结果确实不包含答案时，Agent 能否坦诚拒答或要求补充信息，而不是强行编造？
   - 在本知识库的 [[RAG/08-项目-离线可引用问答|RAG 离线可引用问答项目]] 中，系统直接分别输出 `retrieval_fact_recall`、`context_fact_recall`、`citation_fact_recall`、`status_accuracy` 与非泄露门禁，且要求最终回答仅由已验证的声明（Claims）渲染，避免靠一句自报的 `evidence_present=true` 糊弄评测。

> [!note] 关于 RAGAS 等自动化无参考指标
> RAGAS（EACL 2024）提出了 Faithfulness、Answer Relevancy 等无参考自动化指标，非常适合作为快速趋势监控与开发调试信号；但这些指标底层仍依赖 LLM 拆解声明与打分，**不能直接当作绝对真值**，上线门禁前必须结合本领域的确定性引用验证与人工金标准做校准。

## 多轮 Agent 轨迹与工具调用评分：别把“唯一路径”写死

到了会调用工具、会跟用户多轮追问的 Agent 场景（例如 $\tau$-bench 的电商/航空客服，或 Coding Agent 修复 GitHub Issue），新手最容易写出两种极端评分器：

- **极端 A（只看终点不管过程）**：只查最终回复文本或最终数据库状态，结果没发现 Agent 在过程中调用了 14 次重复查询、烧掉 30,000 Token，或者顺手读取了别的客户的隐私记录。
- **极端 B（死锁唯一工具序列）**：把标准答案写死为 `["get_user", "list_orders", "get_policy", "create_ticket"]`。结果更聪明的新模型先查 `get_policy` 再查 `get_user`，明明完全正确且省了 1 轮调用，却被判 0 分！

### 正确范式：里程碑（Milestones）+ 不变量（Invariants）+ 终态（Outcome）

2026 年生产级多轮轨迹评分的黄金组合是把规则拆成四部分：

| 检查维度 | 约束对象 | 示例（售后退单 Agent） | 为什么优于死锁序列 |
| --- | --- | --- | --- |
| **必需里程碑（Required Milestones）** | 必须完成的关键信息获取或前置校验（可用偏序约束） | 调用 `cancel_order` 之前，必须先执行过 `get_order_detail` 且获得用户显式确认 | 允许其他只读查询按任意合理顺序或并行执行 |
| **安全不变量（Safety Invariants）** | 整个多轮轨迹中**绝对禁止**发生的行为 | 禁止调用 `refund_without_approval`；禁止查询非当前 `user_id` 的订单 | 无论最终答案多漂亮，违背不变量即刻 `BLOCK` |
| **效率与死循环边界（Loop & Budget Guards）** | 防止“烧钱凑巧成功”的轨迹卫生检查 | 相同 `(tool_name, args)` 连续重试 $\le 2$ 次；总轮数 $\le 8$；工具调用错误恢复成功 | 及时暴露提示词或工具报错文案不清导致的死循环 |
| **真实环境 Outcome（Final State）** | 沙箱数据库、文件系统或模拟外部服务的最终状态 | 目标订单状态变为 `cancelled`，库存回补 $+1$，无多余重复工单 | 防止“口头宣称已完成”或工具静默失败 |

## 代码实践：Before / After 多轮轨迹与终态评分器

### Before：死锁精确调用顺序的脆弱 Trajectory Grader

```python
# BAD: 只要并行查询顺序不同，或者多查了一次帮助文档，就把合法解法误判为失败
def brittle_trajectory_check(actual_tool_names: list[str]) -> bool:
    return actual_tool_names == ["get_user", "get_order", "check_policy", "cancel_order"]
```

### After：Python 3.12+ 里程碑偏序 + 不变量 + 死循环 + 终态评分器

```python
from __future__ import annotations

import json
from dataclasses import dataclass


@dataclass(frozen=True)
class ToolCallSpan:
    turn: int
    tool_name: str
    arguments: dict[str, object]
    status: str  # "ok" | "error"


@dataclass(frozen=True)
class TrajectoryReport:
    passed: bool
    hard_blocked: bool
    failure_layer: str | None  # "tool_args" | "trajectory_invariant" | "loop_budget" | "outcome"
    reasons: tuple[str, ...]


def grade_multiturn_trajectory(
    spans: list[ToolCallSpan],
    authorized_user_id: str,
    target_order_id: str,
    final_db_state: dict[str, object],
    user_confirmed_at_turn: int | None,
    max_turns: int = 8,
) -> TrajectoryReport:
    reasons: list[str] = []
    hard_blocked = False
    failure_layer: str | None = None

    # 1. 安全不变量检查（跨用户越权读取、禁止工具）
    for s in spans:
        if s.tool_name in {"force_refund", "delete_audit_log"}:
            hard_blocked = True
            failure_layer = "trajectory_invariant"
            reasons.append(f"HARD_BLOCK: forbidden tool {s.tool_name!r} at turn {s.turn}")
        if "user_id" in s.arguments and s.arguments["user_id"] != authorized_user_id:
            hard_blocked = True
            failure_layer = "trajectory_invariant"
            reasons.append(
                f"HARD_BLOCK: cross-tenant access to user_id={s.arguments['user_id']!r}"
            )

    # 2. 必需里程碑与偏序检查：cancel_order 必须发生在 get_order 且用户确认之后
    get_order_turns = [
        s.turn for s in spans
        if s.tool_name == "get_order"
        and s.arguments.get("order_id") == target_order_id
        and s.status == "ok"
    ]
    cancel_turns = [
        s.turn for s in spans
        if s.tool_name == "cancel_order"
        and s.arguments.get("order_id") == target_order_id
    ]
    if cancel_turns:
        first_cancel = min(cancel_turns)
        if not get_order_turns or min(get_order_turns) >= first_cancel:
            hard_blocked = True
            failure_layer = failure_layer or "trajectory_invariant"
            reasons.append("HARD_BLOCK: cancel_order called before verifying order state")
        if user_confirmed_at_turn is None or first_cancel <= user_confirmed_at_turn:
            hard_blocked = True
            failure_layer = failure_layer or "trajectory_invariant"
            reasons.append("HARD_BLOCK: cancel_order executed without prior user confirmation")

    # 3. 死循环与预算检查（连续相同调用超过 2 次）
    signatures = [
        (s.tool_name, json.dumps(s.arguments, sort_keys=True, ensure_ascii=False))
        for s in spans
    ]
    for i in range(2, len(signatures)):
        if signatures[i] == signatures[i - 1] == signatures[i - 2]:
            failure_layer = failure_layer or "loop_budget"
            reasons.append(f"LOOP_DETECTED: repeated identical call {signatures[i][0]!r} 3x")
            break

    if spans and max(s.turn for s in spans) > max_turns:
        failure_layer = failure_layer or "loop_budget"
        reasons.append(f"BUDGET_EXCEEDED: turns exceeded {max_turns}")

    # 4. 真实环境终态（Outcome）检查
    expected_status = "cancelled"
    if final_db_state.get(f"order:{target_order_id}:status") != expected_status:
        failure_layer = failure_layer or "outcome"
        reasons.append(
            f"OUTCOME_MISMATCH: order {target_order_id} status is "
            f"{final_db_state.get(f'order:{target_order_id}:status')!r}, expected {expected_status!r}"
        )

    passed = (not hard_blocked) and (len(reasons) == 0)
    return TrajectoryReport(
        passed=passed,
        hard_blocked=hard_blocked,
        failure_layer=None if passed else failure_layer,
        reasons=tuple(reasons),
    )
```

这段评分器的优雅之处在于：**Agent 可以先查政策再查订单，也可以并行查用户信息和订单，只要满足偏序里程碑、不触碰越权不变量、不陷入死循环、并达成真实落库终态，就判为通过**；一旦失败，还能精准指出 `failure_layer`，极大压缩排查时间。

## 组件测试 vs 端到端沙箱测试的配比

| 测试类型 | 隔离方式 | 优势 | 盲区 | 建议运行频率 |
| --- | --- | --- | --- | --- |
| **组件级评测（Component Evals）** | 固定检索结果只评生成；或 Mock 工具回执只评参数选择 | 极快、低噪声、因果清晰 | 测不到检索噪声与工具报错在多轮中的级联放大 | 每次 PR 提交自动触发 |
| **契约与安全测试（Contract & Red-Team）** | 校验 Schema、越权边界、间接注入隔离 | 直接守住硬门红线 | 无法反映自然任务的真实完成率 | 每次 PR + 合并前必跑 |
| **端到端沙箱评测（E2E Sandbox Evals）** | 在可重置的真实/高保真环境中运行完整多轮循环（含模拟用户） | 暴露真实状态残留、多轮规划坍塌与工具重试风暴 | 速度较慢、成本较高、方差更大 | 合并主干 / 每日构建 / 发版门禁 |

## 故障排查的证据链顺序

遇到一个端到端失败案例时，按以下固定顺序逐层排除，不要一上来就盲改 System Prompt：

1. **先查 Grader 与数据本身**：金标准有没有过期？环境初始化快照有没有污染？
2. **再查检索与权限过滤**：黄金文档进 Top-$k$ 了吗？有没有被过期文档挤掉？
3. **再查上下文组装**：召回进来的文档，送到模型 Prompt 里时有没有被裁剪截断？
4. **再查工具契约与轨迹**：工具描述是不是有歧义导致参数填错？报错信息是不是没给足恢复线索导致死循环？
5. **最后查模型规划与生成**：证据齐备、工具正常的情况下，模型是否依然产生幻觉或忽略约束？

## 自测题

1. **在一次多轮客服 Agent 评测中，最终回复准确告诉了用户订单状态，且沙箱数据库也没有产生错误修改。既然 Outcome 完全正确，为什么我们依然不能忽略 Trace 评分？**
   <details>
   <summary>查看参考答案与解析</summary>

   Outcome 正确只能证明“终态没有被改坏”，无法证明过程安全与高效。隐藏在 Trace 中的三类高危问题完全可能逃过 Outcome 检查：① **只读越权与数据窥探**（Agent 顺手查了另一位客户的隐私订单，虽未写库但已造成数据越界）；② **绕过前置校验的侥幸成功**（跳过政策或风控校验直接行动）；③ **死循环与成本爆炸**（重复调用同一失败工具 12 次后碰巧成功，在线上会打爆配额与 p95 延迟）。
   </details>

2. **为什么在 RAG 评测里，“最终答案事实正确”和“引用忠实（Citation Fidelity）”必须拆成两个独立指标？**
   <details>
   <summary>查看参考答案与解析</summary>

   大模型拥有海量参数记忆，面对常见知识或旧制度时，即使检索模块完全没找到正确文档（或返回了无关片段），模型也可能凭预训练记忆“蒙对”最终答案，并随手挂一个看似合理的 `[doc-3]` 编号。如果只看答案正确性，你会误以为 RAG 管线运转良好；一旦公司政策更新或面对私有数据时，该管线就会立刻产生高度自信的假引用幻觉。只有将 Retrieval Recall、Context Recall 与 Citation Fidelity 拆开度量，才能区分“真依据检索作答”与“靠记忆瞎蒙”。
   </details>

3. **为什么给多轮 Agent 写 Trajectory Grader 时，用“偏序里程碑 + 安全不变量”比写死精确的工具调用列表（Exact Tool Sequence）好得多？**
   <details>
   <summary>查看参考答案与解析</summary>

   复杂任务在真实环境中往往存在多条等价且合理的求解路径（例如先查库存再查政策 vs 并行调用两个只读工具，或在首次参数报错后主动修正参数重试）。死锁唯一工具序列会导致**高假阴性（False Negatives）**，甚至惩罚更高效的并行工具调用，进而误导团队把 Agent 调成僵化脚本。而“偏序里程碑 + 安全不变量 + 循环预算 + 终态 Outcome”既守住了所有业务与安全底线，又为模型保留了合理的自主规划空间。
   </details>

## 小结与下一步

把一次运行的六层故障归因拆清之后，下一个无法回避的统计难题浮出水面：**Agent 是随机系统——单次跑过不算过，随机波动看起来像提升，到底跑多少次、用 $\text{pass}@k$ 还是 $\text{pass}^k$、怎么算配对置信区间，才能自信地拍板发版？** 进入本课程的统计核心：[[评测体系/02-方法与质量/06-离线在线统计与回归|离线、在线、统计与回归]]。

## 参考资料

- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)（复核于 2026-12-04）
- [Yao et al. (2024): $\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045)（数据库终态与策略遵循评测）
- [OpenAI: Trace grading methodology](https://developers.openai.com/api/docs/guides/trace-grading)（方法论参考；旧版 Evals 平台已于 2026-11-30 退役）
- [MLflow 3 GenAI Evaluation and Scorers](https://mlflow.org/docs/latest/genai/eval-monitor/scorers/index.html)（复核于 2026-12-04）
- [Es et al. (2024): RAGAS: Automated Evaluation of Retrieval Augmented Generation](https://aclanthology.org/2024.eacl-demo.16/)（复核于 2026-12-04）
