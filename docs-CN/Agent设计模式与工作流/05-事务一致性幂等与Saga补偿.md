---
title: "事务一致性、幂等与 Saga 补偿模式"
tags:
  - idempotency
  - saga-pattern
  - transactions
  - crash-recovery
  - reliability
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Agent设计模式与工作流/05-事务一致性幂等与Saga补偿.md
translation_route: en/agentic-patterns-and-workflows/05-transactions-idempotency-and-saga-compensation
translation_default_route: zh-CN/Agent设计模式与工作流/05-事务一致性幂等与Saga补偿
---

# 事务一致性、幂等与 Saga 补偿模式

> [!abstract] 核心心智模型
> - **分布式 Agent 永远无法回避 Commit-before-Checkpoint 崩溃窗口**：外部支付/建单接口已经提交成功，但本地检查点还没来得及落盘就断电了——没有确定性幂等键，任何“自动恢复”都会变成“重复扣款”。
> - **幂等键不是随机 UUID，必须绑定“实例 + 步骤 + 业务意图摘要”**：同一个键如果携带了不同金额或目标参数，服务端必须立刻报冲突（`409 / Conflict`），绝不能静默返回旧回执。
> - **跨越 LLM 与多个外部微服务的长事务无法用数据库两阶段提交（2PC）锁住，必须采用 Saga 逆序补偿**：补偿本身也是会失败的网络操作，因此补偿动作同样必须幂等，并允许进入显式的 `compensation_failed` 待人工对账终态。

## 一次让团队夜半惊醒的“双扣款”事故

某电商自动化履约 Agent 负责处理异常换货订单，流程是：`扣减库存 → 扣差价 → 发通知邮件`。团队自认为已经做了高可用设计：
1. 每执行完一步就更新 PostgreSQL 里的 `workflow_state`。
2. 遇到网络超时自动指数退避重试最多 3 次。

上线后第三天，凌晨 2 点监控报警：一名 VIP 客户被连续扣了两次 \$299 差价。查完日志，原因简单得让人发凉：
- 第 1 次调支付网关时，银行已经完成了扣款，但在返回 HTTP `200 OK` 的途中负载均衡器超时断开了连接——调用方只看到了一个 `ReadTimeout`（典型的 **`UNKNOWN_RESULT` 未知结果**）。
- 更糟的是，开发在重试逻辑里每次都生成了一个新的 `request_id = str(uuid4())`。
- 第 2 次重试发出后，支付网关以为这是一笔全新的订单，干脆利落地扣了第二次款。

这正是分布式系统里最经典的**双重脆弱窗口（Crash / Ambiguity Window）**：
1. **Commit-before-Ack（已提交但确认丢失）**：上游系统已经落账，但响应在网络中丢失。
2. **Commit-before-Checkpoint（已提交但本地状态未落盘）**：你的 Agent 收到了支付回执，但在把 `stage="done"` 写入检查点前 5 毫秒进程 OOM 崩溃了。重启后状态仍停留在 `stage="execute"`，于是再次执行。

## 完整防线：确定性幂等键 + 审批指纹绑定 + Saga 逆序补偿

要同时封死“重复执行”“陈旧审批被重放”与“半途失败留下脏数据”三大漏洞，需要把三套机制严丝合缝地拼在一起：

```mermaid
sequenceDiagram
    participant C as Workflow Coordinator
    participant L as 幂等账本 / 支付服务 (Effect Store)
    participant S as 审批与检查点存储

    C->>L: reserve_inventory(key="wf-7:reserve:v1", intent_hash="h1")
    L-->>C: Commit 成功，但 ACK 在网络中丢失 (UNKNOWN_RESULT)!
    Note over C: 允许对 UNKNOWN_RESULT 重试，但复用完全相同的 key 与 intent_hash
    C->>L: reserve_inventory(key="wf-7:reserve:v1", intent_hash="h1")
    L-->>C: 命中账本且意图匹配 -> 直接返回原回执 (实际提交次数=1)
    C->>S: 落盘检查点 (state_version=4, status=waiting_approval)

    Note over S: 人工审批绑定 payload_fingerprint + state_version + expires_at
    S-->>C: 提交 ApprovalGrant(approve)
    C->>L: charge(key="wf-7:charge:v1", intent_hash="h2")
    L-->>C: 扣款成功 (压入补偿栈: refund)

    C->>L: notify(key="wf-7:notify:v1", intent_hash="h3")
    L-->>C: PERMANENT 永久失败!

    Note over C,L: 启动 Saga 逆序补偿 (LIFO: 先退钱，再释放库存)
    C->>L: refund(key="wf-7:compensate:charge:refund:v1")
    L-->>C: 退款成功
    C->>L: release_inventory(key="wf-7:compensate:reserve:release:v1")
    L-->>C: 库存释放成功
    C->>S: 落盘终态 failed_compensated
```

### 1. 错误语义的三分法：绝对不要用 `except Exception: retry()`

在生产级编排器里，**重试决定于错误语义分类，而不是异常字符串**。你必须把所有工具/外部 API 异常归入三类：

| 错误类别 | 典型例子 | 能否自动重试？ | 正确处理动作 |
| --- | --- | --- | --- |
| **`TRANSIENT`（明确未提交的瞬时故障）** | 连接被拒（Connection Refused）、`429 Too Many Requests`、`503 Service Unavailable` | 可以（指数退避 + 抖动） | 在步级与全局预算内重试 |
| **`UNKNOWN_RESULT`（可能已提交但结果未知）** | 写操作发生 `ReadTimeout`、TCP Reset、网关 `504` | **仅当具备确定性幂等键或查账接口时可重试** | **复用原幂等键重试或调用对账查询接口**；绝不换新键重发！ |
| **`PERMANENT`（确定性业务/策略拒绝）** | `400 Bad Request`、`401/403`、余额不足、策略拒绝、Schema 校验失败 | **严禁重试** | 立刻进入失败分支并触发 Saga 补偿 |

### 2. 幂等键 + 业务意图指纹（Idempotency Key + Intent Digest）

很多工程师知道要传 `Idempotency-Key`，却忽略了**意图冲突校验**。假设第一次请求用 `key = "wf-001:charge:v1"` 扣款 100 元，因为 Bug 或并发改写，第二次复用同一个 `key` 却试图扣款 900 元。如果服务端只看 `key` 存在就直接返回上次的“100 元成功回执”，账务瞬间就对不上了。

正确的幂等账本契约必须做到两点：
1. **键由确定性字段派生**：`f"{instance_id}:{step_name}:{intent_version}"`（绝不用 `uuid4()` 或当前时间戳）。
2. **同时比对规范化意图摘要（`canonical_json` + SHA-256）**：键相同且意图哈希完全一致 → 安全重放原回执；键相同但意图哈希不一致 → **立即失败关闭（Fail Closed）报幂等冲突**。

### 3. 审批绑定（Approval Binding）：堵死 TOCTOU 漏洞

在含有人在回路（HITL）的工作流中，有一种隐蔽的高危漏洞叫 **TOCTOU（Time-of-Check to Time-of-Use）**：审批人看到的是“给供应商 A 付款 5,000 元”，审批卡片挂起两小时后，数据被改成了“给供应商 B 付款 50,000 元”，而审批回调只传了一个布尔值 `approved=True`。

防线极其清晰（你会在第 07 课的 `resilient_workflow.py` 与 `workflow_engine.py` 中看到完整代码）：
- 生成审批请求时，把 **`instance_id`、`step`、`payload_fingerprint`（即将执行的副作用意图哈希）、`definition_version`、`state_version` 与 `expires_at`** 打包绑定。
- 收到审批授权（`ApprovalGrant`）时，逐字段全等校验且检查未过期；任何一项对不上（比如状态已推进或金额变化），直接拒绝授权。

### 4. Saga 逆序补偿模式与“不可逆边界”

跨多个外部服务的流程不能加全局数据库锁（2PC 会把外部支付与库存服务拖死）。**Saga 模式**（Garcia-Molina & Salem, 1987）把长事务拆成一系列本地事务 $T_1, T_2, \dots, T_n$，并为每个可逆步骤配对一个语义补偿操作 $C_1, C_2, \dots, C_n$（注意：补偿不是物理删记录，而是业务冲正，例如 `charge` 对应 `refund`，`reserve_inventory` 对应 `release_inventory`）。

设计 Agent Saga 时必须牢记四条铁律：
1. **严格逆序（LIFO）**：只对**已经成功提交**且声明了 `compensate` 的步骤，按成功顺序的反向依次执行补偿。
2. **区分“业务拒绝补偿”与“技术失败补偿”**：审批人点拒绝后释放库存，终态是 `business_rejected_compensated`；下游崩溃后退款释库存，终态是 `failed_compensated`——审计和指标统计不能混为一谈。
3. **补偿本身必须幂等且允许重试**：补偿键设计为 `f"{instance_id}:compensate:{step}:{action}:v1"`。
4. **承认不可逆动作（Pivot Transaction）**：发出去的客户邮件、已通知监管机构的申报无法“撤回”。架构设计时应尽量把**不可逆动作放在 DAG 最末端**（所谓 Pivot 之后只剩只读或可重试的记账步骤）。

## 实战代码：带意图指纹校验与逆序 Saga 的轻量级事务执行器

下面用一段紧凑、可直接单测的 Python 3.12+ 代码展示幂等账本与 LIFO Saga 补偿器的核心实现：

```python
import hashlib
import json
from dataclasses import dataclass, field
from typing import Any, Callable


def canonical_digest(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class IdempotencyConflictError(RuntimeError):
    """同一幂等键被用于不同业务意图时立刻失败关闭。"""


@dataclass(frozen=True)
class LedgerEntry:
    key: str
    action: str
    intent_digest: str
    receipt: dict[str, Any]


@dataclass
class IdempotentLedger:
    entries: dict[str, LedgerEntry] = field(default_factory=dict)

    def execute_once(
        self,
        *,
        key: str,
        action: str,
        intent: dict[str, Any],
        executor: Callable[[dict[str, Any]], dict[str, Any]],
    ) -> tuple[dict[str, Any], bool]:
        digest = canonical_digest(intent)
        existing = self.entries.get(key)
        if existing is not None:
            if existing.action != action or existing.intent_digest != digest:
                raise IdempotencyConflictError(
                    f"Key {key!r} already committed for a different action or intent"
                )
            # 安全重放：返回历史回执副本，绝不重复触发真实副作用
            return dict(existing.receipt), True

        receipt = executor(intent)
        self.entries[key] = LedgerEntry(key, action, digest, dict(receipt))
        return dict(receipt), False


@dataclass(frozen=True)
class SagaStep:
    name: str
    forward_action: str
    compensate_action: str | None


def run_saga(
    instance_id: str,
    steps: list[SagaStep],
    intent_builder: Callable[[str], dict[str, Any]],
    handlers: dict[str, Callable[[dict[str, Any]], dict[str, Any]]],
    ledger: IdempotentLedger,
) -> dict[str, Any]:
    committed_stack: list[tuple[SagaStep, dict[str, Any]]] = []

    for step in steps:
        intent = intent_builder(step.name)
        fwd_key = f"{instance_id}:{step.name}:v1"
        try:
            ledger.execute_once(
                key=fwd_key,
                action=step.forward_action,
                intent=intent,
                executor=handlers[step.forward_action],
            )
            if step.compensate_action is not None:
                committed_stack.append((step, intent))
        except Exception as exc:
            # 任一步骤不可恢复失败 -> 严格按 LIFO 逆序执行幂等补偿
            compensation_log: list[dict[str, str]] = []
            for prev_step, prev_intent in reversed(committed_stack):
                comp_action = prev_step.compensate_action
                assert comp_action is not None
                comp_key = f"{instance_id}:compensate:{prev_step.name}:{comp_action}:v1"
                try:
                    ledger.execute_once(
                        key=comp_key,
                        action=comp_action,
                        intent=prev_intent,
                        executor=handlers[comp_action],
                    )
                    compensation_log.append({"step": prev_step.name, "status": "compensated"})
                except Exception as comp_exc:
                    compensation_log.append(
                        {"step": prev_step.name, "status": f"compensation_failed:{comp_exc}"}
                    )
                    return {
                        "status": "compensation_failed",
                        "failed_step": step.name,
                        "error": str(exc),
                        "compensations": compensation_log,
                    }
            return {
                "status": "failed_compensated",
                "failed_step": step.name,
                "error": str(exc),
                "compensations": compensation_log,
            }

    return {"status": "completed", "compensations": []}
```

### 跨平台离线运行单元测试验证 Saga 逆序补偿

本课程自带的 `workflow_engine.py` 已经完整实现了上述 `UNKNOWN_RESULT` 重放与逆序 Saga 补偿逻辑，可以直接运行验证：

```bash
# macOS / Linux (Bash)
python3 -B content/example-resources/zh-CN/Agent设计模式与工作流/examples/workflow_engine/workflow_engine.py
```

```powershell
# Windows (PowerShell)
python -B .\content\example-resources\zh-CN\Agent设计模式与工作流\examples\workflow_engine\workflow_engine.py
```

## 事务一致性策略权衡表

| 策略 | 一致性强度 | 性能与可用性 | 适用场景 | 致命盲区 |
| --- | --- | --- | --- | --- |
| **At-Most-Once（最多一次，不重试）** | 弱（可能丢单） | 最高 | 非关键告警、遥测打点 | 遇到网络抖动直接静默丢弃业务 |
| **At-Least-Once + 幂等账本（推荐基线）** | 有效一次（Effectively-Once） | 高 | 95% 的支付、建单、状态变更工具 | 忘记校验 `intent_digest` 或幂等键保存 TTL 过短 |
| **Transactional Outbox（事务发件箱）** | 强（本地 DB 与事件原子提交） | 高 | 需要保证“改库与发队列严格同步”的服务 | 需要额外 Relay 轮询或 CDC（Debezium）组件 |
| **Saga 编排补偿** | 最终一致性 | 高（无跨服务长锁） | 跨库存、支付、外部 SaaS 的多步 Agent 流程 | 忽略隔离性（读到中间脏态）或把不可逆发邮件放到了第一步 |
| **2PC（分布式两阶段提交）** | 强一致 | 极低（跨网锁阻塞） | 仅限同域支持 XA 的数据库内网 | 完全无法对接第三方 REST/LLM API |

> [!warning] 别把本地幂等账本吹成“全局严格一次（Exactly-Once）”
> 在分布式系统中，如果外部支付服务本身不提供 `Idempotency-Key` 去重或查单 API，单靠你客户端进程里的账本依然堵不住“请求发出瞬间断电”的窗口。真正的端到端安全需要**调用方确定性键 + 被调用方持久化去重账本 + 离线对账任务（Reconciliation）**三方合力。

## 自我检验

1. 当你的 Agent 调用外部发薪或转账 API 遭遇 `ReadTimeout`（响应超时）时，为什么不能直接判定“转账失败”去向用户报错，也不能换一个新的 `request_id` 立刻重试？

<details>
<summary>查看参考答案与解析</summary>

`ReadTimeout` 属于 **`UNKNOWN_RESULT`（状态未知）**——请求很可能已经在银行侧成功扣款，只是响应包丢在网络里了。

- 如果直接判失败，你的系统以为没付钱、实际银行已经扣款，造成账实不符；
- 如果换新 `request_id` 重试，银行会把它当成第二笔转账，造成灾难性的重复付款。
- 正确做法是：**复用完全相同的确定性 `idempotency_key` 重试，或调用该支付网关的 `GET /transfers?idempotency_key=...` 查账接口对账**；如果网关根本不支持幂等键与查账，则必须立刻进入 `needs_reconciliation` 暂停态交由人工或对账任务确认。

</details>

2. 在一个“订机票 → 订酒店 → 给客户发确认短信”的差旅 Agent 流程里，假设“订机票”和“订酒店”可退改，而“发确认短信”不可撤回。为什么必须把“发确认短信”放在最后一步？如果短信网关在最后一步永久报错，应该直接把客户已经订好的机票和酒店退掉吗？

<details>
<summary>查看参考答案与解析</summary>

- **为什么要放最后**：发短信是**不可逆副作用**。如果放在订酒店之前，一旦订酒店失败，用户已经收到“全部预订成功”的误导短信，无法用程序撤回。
- **短信失败是否应该回滚机票酒店**：这是一个极其重要的**业务语义权衡（Pivot Transaction 概念）**！如果把“订机票 + 订酒店完成”定义为 Pivot（核心业务已达成），那么后续的“发通知短信”其实属于可异步重试的附属通知（Retriable Post-Pivot Step），短信网关挂了应该进入异步补发队列或降级发邮件，**而不是为了发不出一条短信就把用户好不容易抢到的低价机票退掉**。Saga 补偿范围必须由业务专家与工程师共同划定 Pivot 边界。

</details>

3. 为什么审批授权（`ApprovalGrant`）不仅要校验 `instance_id` 和 `step`，还要校验 `payload_fingerprint` 与 `state_version`？

<details>
<summary>查看参考答案与解析</summary>

为了防止 **TOCTOU 篡改** 与 **陈旧授权重放**：

- 校验 `payload_fingerprint` 确保“人类在审批界面看到的金额、收款人、目标路径”与“运行时即将真正提交的参数”按字节完全一致；
- 校验 `state_version` 确保审批针对的是当前这一次挂起快照，防止同一个旧审批令牌在流程回退重试或状态推进后被重放二次授权。

</details>

## 参考资料

- Hector Garcia-Molina & Kenneth Salem, *Sagas* (ACM SIGMOD 1987): https://www.cs.cornell.edu/andru/cs711/2002fa/reading/sagas.pdf
- Stripe Engineering, *Designing Robust and Predictable APIs with Idempotency*: https://stripe.com/blog/idempotency
- Chris Richardson, *Microservices Patterns — Saga Pattern & Transactional Outbox*: https://microservices.io/patterns/data/saga.html
- 本课程延伸阅读：[[Agent设计模式与工作流/04-持久执行与DAG编排|04-持久执行与 DAG 编排]] 与 [[Agent设计模式与工作流/07-综合实战-可恢复工作流与DAG调度引擎|07-综合实战：可恢复工作流与 DAG 调度引擎]]
