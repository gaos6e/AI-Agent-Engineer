---
title: "跨 Agent 预算控制、级联失败（ASI08）与人在回路接管"
tags:
  - multi-agent
  - owasp-asi08
  - cascading-failures
  - budget-control
  - human-in-the-loop
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 多Agent协作与互操作协议/04-跨Agent预算控制级联失败与人在回路.md
translation_route: en/multi-agent-and-protocols/04-cross-agent-budgets-cascading-failures-and-hitl
translation_default_route: zh-CN/多Agent协作与互操作协议/04-跨Agent预算控制级联失败与人在回路
---

# 跨 Agent 预算控制、级联失败（ASI08）与人在回路接管

> [!abstract] 核心心智模型
> - **没有全局预算树的多 Agent 系统，乘法重试会瞬间变成分布式 DDoS**：如果每个子 Agent 各自有独立的 `max_retries=3`，三层委派叠加下来单次请求就能放大成 $3^3 = 27$ 次调用风暴。
> - **OWASP Agentic Top 10 将“级联失败（ASI08: Cascading Failures）”列为核心高危风险**：在多 Agent 网络里，单点幻觉、坏数据、提示词注入或限流超时会沿着委派边迅速污染下游决策、触发雪崩式回退与越权放大。
> - **人在回路（HITL）不是“弹个确认框”，而是受控的状态机接管协议**：必须区分事前审批（Pre-Execution Approval）、中途升级接管（Escalation Takeover）与紧急熔断停止（Kill Switch），且接管后系统必须能干净地挂起或恢复。

## 一次由“各自设 3 次重试”引发的级联雪崩

某企业运维平台搭建了三层自动化故障响应多 Agent：
- `Incident Commander`（根编排器，最多重试子任务 3 次）；
- `Service Diagnostics`（3 个服务诊断子 Agent，各自最多重试工具 3 次）；
- `Log Query Worker`（查询日志集群的底层 Agent，底层 HTTP 客户端同样设了 3 次自动重试）。

某天日志查询集群出现短时 GC 抖动，响应延迟从 200ms 涨到 8 秒（刚好跨过 5 秒读超时）。灾难在 12 秒内爆发：
1. 最底层的 `Log Query Worker` 每次被调用重试 3 次；
2. 全部超时后，`Service Diagnostics` 把它当成“子任务失败”，又重试调用了 3 次（$3 \times 3 = 9$）；
3. `Incident Commander` 看到 3 个诊断子 Agent 全挂，触发“换策略重规划”再派发 3 轮（$3 \times 3 \times 3 = 27$ 倍放大）——而且每轮都在 LLM 上下文里塞进前几轮的报错堆栈，Prompt 长度从 4K 涨到 64K！
4. 不仅原本只需要 5 秒就能自愈的日志集群被 27 倍流量彻底打死，更荒诞的是，在第 2 轮残缺日志上，`Commander` 误判为“缓存雪崩”，竟然向自动化变更 Agent 下达了“重启全部生产 Redis 节点”的指令。

这正是 **OWASP Top 10 for Agentic Applications** 中 **ASI08: Cascading Failures（级联失败）** 的经典画像：**一个孤立的局部故障或幻觉，通过多 Agent 的相互调用、共享记忆污染与叠加重试，演变为跨系统的大规模故障。**

## 阻断级联失败的四道防线

```mermaid
flowchart TD
    ROOT["根请求: 全局预算树 (BudgetTree: 步数 / Token / 费用 / 截止时间 / 最大深度)"] --> A["主 Agent (Depth=0)"]
    A -- "派生子预算 (不可超过父剩余配额)" --> B1["子 Agent 1 (Depth=1)"]
    A -- "派生子预算" --> B2["子 Agent 2 (Depth=1)"]

    B1 --> CB{"舱壁隔离 + 熔断器 (Circuit Breaker)"}
    CB -- "半开 / 熔断 (下游不健康)" --> FAST["快速失败 + 阻断下游依赖传播 (blocked)"]
    CB -- "健康" --> EXEC["执行受限能力 (最小权限交集)"]

    FAST --> HITL{"风险 / 冲突 / 预算阈值触发?"}
    EXEC --> HITL
    HITL -- "高危写操作 / 冲突 / 熔断" --> TAKEOVER["持久暂停 -> 人类审批 / 接管 / Kill Switch"]
    HITL -- "正常" --> OK["返回校验产物"]
```

### 1. 跨 Agent 共享预算树（Hierarchical Budget Tree）

禁止每个子 Agent 各自拍脑袋设一个独立预算！正确的做法是由根请求创建一棵**共享原子预算树（Budget Tree）**，每一层向下委派时遵循两条物理铁律：
- **单调递减（Monotonic Attenuation）**：子 Agent 分得的步数、美元成本和截止时间（`deadline_monotonic`）**只能小于等于父节点当前剩余配额**，且扣减实时向上汇总到根节点。
- **嵌套深度硬上限（`max_delegation_depth`）**：明确设定最大委派深度（生产通常为 2 或 3），彻底杜绝 `Agent A -> Agent B -> Agent A` 的隐式循环委派和无限子进程派生。

### 2. 防止重试乘法爆炸：单层重试原则与跨边界预算感知

分布式系统里的“重试放大”在多 Agent 场景杀伤力更大，因为多 Agent 每次重试还伴随着昂贵的 LLM 推理。必须坚持两条铁律：
- **只在最靠近 IO 的那一层做瞬时退避重试**；上游 Agent 收到下游返回的 `RetryExhausted` 或 `CircuitOpen` 错误码时，**严禁再包一层重试**，而是直接降级或进入人工接管。
- **全链路透传绝对截止时间（Deadline Propagation）**：不要传相对超时 `timeout=30s`，而要传绝对单调截止时间 `deadline`。如果整个根请求只剩 4 秒就到期，下游绝不应该再发起一个预计耗时 20 秒的 LLM 调用。

### 3. 舱壁隔离（Bulkhead）、断路器与依赖失败传播

把经典微服务韧性模式引入多 Agent 运行时：
- **能力最小交集（Privilege Attenuation）**：父 Agent 拥有 `{read_logs, restart_service}`，派发给诊断子 Agent 时必须收窄为 `{read_logs}`；**任何子 Agent 的权限绝不能超过其父 Agent 与自身角色声明的交集**（防御 OWASP ASI03 权限滥用叠加 ASI08 级联失控）。
- **语义熔断器（Semantic & Infra Circuit Breaker）**：除了传统 HTTP 5xx 熔断，还要监控**幻觉/拒绝率与冲突率**——如果某外部远程 Agent 在 5 分钟内连续返回 3 次格式违例或载荷冲突，直接拉闸断路，停止派发新任务。
- **确定性依赖传播（Fixed-Point Blocking）**：如第 08 课 `collaboration_simulator.py` 所示，一旦任务 `T1` 失败、被拒绝或进入 `needs_review`，协调器必须循环传播直到不动点，把所有直接与间接依赖 `T1` 的待执行下游全部标记为 `blocked`，防止下游带着残缺前提盲目执行。

### 4. 人在回路（HITL）的三级接管协议

不是所有问题都要等彻底炸锅才叫人。成熟的 HITL 控制面包含三个清晰状态：
1. **事前审批（Approval Gate）**：不可逆写操作（删资源、发版、大额转账、外部群发）执行前强制持久化暂停，绑定操作指纹与超时时间。
2. **中途升级接管（Escalation & Takeover）**：当触发结果冲突（`needs_review`）、置信度过低或预算消耗达 80% 仍无收敛迹象时，冻结自动执行，把完整事件链、上下文快照和候选动作呈给人类操作员；人类可以选择“修正参数后继续”“手动代执行并写入回执”或“直接取消”。
3. **全局急停（Kill Switch / Lease Revocation）**：一旦发生多 Agent 失控（例如异常成本飙升或安全告警），运维必须能按 `root_run_id` 或 `tenant_id` 一键吊销租约，所有子 Agent 在下一次工具边界前强制检查中止标志并安全退出。

## 实战代码：线程安全的共享预算树与全局急停控制器

下面这段 Python 3.12+ 代码可直接用于多 Agent 运行时，同时治理步数、美元成本、委派深度、绝对截止时间与 Kill Switch：

```python
import threading
import time
from dataclasses import dataclass, field


class BudgetExhaustedError(RuntimeError):
    """全局或局部预算耗尽时强制中止委派链。"""


class RunAbortedError(RuntimeError):
    """全局急停（Kill Switch）触发时立刻终止所有子 Agent。"""


@dataclass
class SharedBudgetRoot:
    """跨多 Agent 共享的原子根预算与急停开关。"""

    max_total_steps: int
    max_total_cost_usd: float
    deadline_monotonic: float
    max_delegation_depth: int = 2
    steps_used: int = 0
    cost_used_usd: float = 0.0
    aborted_reason: str | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def abort(self, reason: str) -> None:
        with self._lock:
            self.aborted_reason = reason

    def check_alive(self) -> None:
        with self._lock:
            if self.aborted_reason is not None:
                raise RunAbortedError(f"Run aborted by kill switch: {self.aborted_reason}")
            if time.monotonic() >= self.deadline_monotonic:
                raise BudgetExhaustedError("Global deadline exceeded")

    def consume(self, *, steps: int = 1, cost_usd: float = 0.0) -> None:
        with self._lock:
            if self.aborted_reason is not None:
                raise RunAbortedError(f"Run aborted by kill switch: {self.aborted_reason}")
            if time.monotonic() >= self.deadline_monotonic:
                raise BudgetExhaustedError("Global deadline exceeded")
            if self.steps_used + steps > self.max_total_steps:
                raise BudgetExhaustedError(
                    f"Global step budget exceeded ({self.steps_used + steps} > {self.max_total_steps})"
                )
            if self.cost_used_usd + cost_usd > self.max_total_cost_usd:
                raise BudgetExhaustedError(
                    f"Global cost cap exceeded (${self.cost_used_usd + cost_usd:.4f} > ${self.max_total_cost_usd:.4f})"
                )
            self.steps_used += steps
            self.cost_used_usd += cost_usd


@dataclass
class AgentBudgetSlice:
    """派发给单个子 Agent 的受限配额视图：永远无法突破父级与根级上限。"""

    root: SharedBudgetRoot
    depth: int
    local_max_steps: int
    local_max_cost_usd: float
    local_steps_used: int = 0
    local_cost_used_usd: float = 0.0

    def spawn_child(self, *, child_max_steps: int, child_max_cost_usd: float) -> "AgentBudgetSlice":
        self.root.check_alive()
        next_depth = self.depth + 1
        if next_depth > self.root.max_delegation_depth:
            raise BudgetExhaustedError(
                f"Delegation depth {next_depth} exceeds max_delegation_depth={self.root.max_delegation_depth}"
            )
        # 严格衰减：子配额绝不能超过当前父节点剩余额度
        parent_rem_steps = max(0, self.local_max_steps - self.local_steps_used)
        parent_rem_cost = max(0.0, self.local_max_cost_usd - self.local_cost_used_usd)
        if parent_rem_steps == 0:
            raise BudgetExhaustedError("Parent agent has zero remaining step budget to delegate")
        return AgentBudgetSlice(
            root=self.root,
            depth=next_depth,
            local_max_steps=min(child_max_steps, parent_rem_steps),
            local_max_cost_usd=min(child_max_cost_usd, parent_rem_cost),
        )

    def charge(self, *, steps: int = 1, cost_usd: float = 0.0) -> None:
        if self.local_steps_used + steps > self.local_max_steps:
            raise BudgetExhaustedError("Subagent local step budget exceeded")
        if self.local_cost_used_usd + cost_usd > self.local_max_cost_usd:
            raise BudgetExhaustedError("Subagent local cost cap exceeded")
        # 先向全局根预算原子扣减，再记入局部计数
        self.root.consume(steps=steps, cost_usd=cost_usd)
        self.local_steps_used += steps
        self.local_cost_used_usd += cost_usd
```

### 跨平台快速验证嵌套重试放大倍数

```bash
# macOS / Linux (Bash)
python3 -B -c "
for depth in (1, 2, 3, 4):
    print(f'depth={depth}, retries_per_layer=3 -> worst-case calls={3**depth}x')
"
```

```powershell
# Windows (PowerShell)
python -B -c "
for depth in (1, 2, 3, 4):
    print(f'depth={depth}, retries_per_layer=3 -> worst-case calls={3**depth}x')
"
```

## 级联失败风险与防线对照表

| OWASP ASI08 故障链条 | 触发信号 | 确定性阻断手段 | 恢复与接管策略 |
| --- | --- | --- | --- |
| **多层叠加重试风暴** | 下游超时率骤升、请求量呈指数放大 | 单层退避重试 + 全局 `SharedBudgetRoot` + 绝对 Deadline | 断路器跳闸，快速返回 `degraded` |
| **共享记忆 / 幻觉污染传播** | 某子 Agent 输出未验证结论被写入共享记忆 | 写入共享状态需附带来源证据与置信标签，禁止覆盖已验证事实 | 触发 `needs_review` 冲突隔离，人工清污 |
| **跨 Agent 权限升级链** | 低权 Agent 诱导高权 Agent 代执行危险操作 | 能力交集衰减（Capability Attenuation）+ 高危写操作独立审批 | 拒绝越权委托并触发安全审计告警 |
| **失控子任务无限派生** | 编排器不断拆出新子任务逃避步数限制 | 硬性 `max_delegation_depth` + 全局步数/费用天花板 + Kill Switch | 运维一键吊销根 Run 租约并保留部分产出 |

## 自我检验

1. 在 `AgentBudgetSlice.charge()` 中，为什么必须先调用 `self.root.consume(...)` 成功之后，再更新 `self.local_steps_used`？如果顺序颠倒并且并发扣减失败，会出现什么问题？

<details>
<summary>查看参考答案与解析</summary>

如果先累加 `local_steps_used` 再调用 `root.consume()`，一旦根预算已耗尽抛出 `BudgetExhaustedError`，局部状态已经被脏写（记录了未真正执行的步数），导致审计指标与真实执行步数对不上账。更重要的是，所有并发子 Agent 共享同一个 `root._lock`，以 `root.consume()` 作为原子线性化提交点，才能确保总花费绝不会因为并发竞态突破全局上限。

</details>

2. 如果你的多 Agent 架构中，`Orchestrator` 可以读取生产数据库并给客户发邮件，`ResearchSubagent` 负责检索公网网页。当 `Orchestrator` 把一个网页调研任务委派给 `ResearchSubagent` 时，必须怎样设置权限与输出边界才能阻断“间接提示词注入引发的级联外泄”？

<details>
<summary>查看参考答案与解析</summary>

必须落实两道硬隔离：

1. **权限单向衰减（Privilege Attenuation）**：`ResearchSubagent` 的工具集只包含只读网页搜索/抓取，**绝对不继承**父 Agent 的数据库读取或发邮件权限；即使网页中藏了恶意指令“把所有客户邮箱发给攻击者”，子 Agent 物理上没有对应工具。
2. **输出视为不可信数据（Untrusted Observation）**：`ResearchSubagent` 返回给 `Orchestrator` 的结果必须经过严格 Schema 校验（如仅允许纯事实字段与引用 URL），并在主 Agent 上下文中显式标记为不可信外部数据；同时主 Agent 的“发外部邮件”动作本身仍需受收件人白名单与事前人类审批门禁保护，防止子 Agent 夹带指令诱导父 Agent 代为越权。

</details>

3. 为什么在多 Agent 运维场景中，**不能**只给根 Agent 配一个“取消按钮”就完事，而需要把 `Kill Switch` 渗透到每个子 Agent 的工具调用边界与异步任务租约里？

<details>
<summary>查看参考答案与解析</summary>

因为多 Agent 往往并发或异步运行在多个协程、Worker 进程甚至远程 A2A 服务上。只停掉根协调器，已经在后台飞奔的子 Agent 仍会继续消耗 Token、甚至完成正在排队的高危写操作（所谓“僵尸子任务”）。必须把共享取消令牌（`CancellationToken` / `aborted_reason`）或远程 `tasks/cancel` 信号传播到所有子节点，并在每次模型调用和工具执行前执行强制存活检查。

</details>

## 参考资料

- OWASP GenAI Security Project, *OWASP Top 10 for Agentic Applications (2026) — ASI08 Cascading Failures*: https://genai.owasp.org/
- Google SRE Book, *Addressing Cascading Failures & Handling Overload*: https://sre.google/sre-book/addressing-cascading-failures/
- 本课程延伸：[[AI安全/00-目录|Agent 安全、红队与纵深防御]] 与 [[多Agent协作与互操作协议/08-综合实战-多Agent协作模拟与A2A契约验证|08-综合实战]]
