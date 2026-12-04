---
title: "持久执行（Durable Execution）与 DAG 编排：Temporal、状态机与崩溃恢复"
tags:
  - durable-execution
  - temporal
  - dag
  - state-machine
  - crash-recovery
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Agent设计模式与工作流/04-持久执行与DAG编排.md
translation_route: en/agentic-patterns-and-workflows/04-durable-execution-and-dag-orchestration
translation_default_route: zh-CN/Agent设计模式与工作流/04-持久执行与DAG编排
---

# 持久执行（Durable Execution）与 DAG 编排：Temporal、状态机与崩溃恢复

> [!abstract] 核心心智模型
> - **内存里的 Python 协程是脆弱的**：长程 Agent 动辄运行数分钟乃至等待人类审批数天，期间一次容器滚动发版、节点 OOM 或网络闪断就会让纯内存循环化为乌有。
> - **持久执行（Durable Execution）把“程序执行进度”变成不可变事件日志**：无论是自建显式状态机（State Machine + Checkpoint）还是使用 Temporal / Restate 等持久执行引擎，核心原理都是将副作用隔离在外部活动（Activity）里，通过历史回放（Replay）无缝恢复到崩溃前的精确指令位置。
> - **DAG 编排让依赖与并行显式化**：先做静态环检测（Cycle Detection），再按拓扑就绪批次（Ready Batches）推进，把“能并行、该阻塞、可跳过”从模糊的嵌套 `await` 变成可审计的数据契约。

## 为什么 `async def run_agent()` 扛不住真实的生产部署？

想象一个深度研究 + 审批发布工作流：
1. 第 0 分钟：拉取 5 份外部财报并做并行分析（花了 \$0.80 Token）。
2. 第 2 分钟：生成发布草稿，向合规负责人发送 Slack 审批卡片。
3. 第 4 小时：Kubernetes 执行常规集群升级，原本承载这个协程的 Pod 收到 `SIGTERM` 后退出。
4. 第 5 小时：合规负责人终于点击了“批准”。

如果你的工作流只是一段跑在内存里的 `await wait_for_approval()`，会发生两件灾难：要么审批回调根本找不到挂起的协程、直接 404；要么系统被迫从头重跑一遍，再烧一次 \$0.80，并且把合规负责人刚看过的旧草稿替换成模型重新生成的一份新草稿——**审批与实际执行的内容就此脱节**。

这就是为什么 2026 年严肃的生产 Agent 平台几乎都走向了同一套底层范式：**持久执行（Durable Execution）** 与 **显式 DAG 状态机**。

## 两条持久执行路线：事件溯源重放 vs. 显式检查点状态机

工程实践中实现崩溃可恢复，主要有两种成熟架构：

```mermaid
sequenceDiagram
    participant W as Worker 进程
    participant H as 持久事件历史 (Event History)
    participant A as Activity (LLM / 外部 API)

    Note over W,H: 首次执行 (直到崩溃)
    W->>A: 执行 Activity 1 (调 LLM 生成草稿)
    A-->>W: 返回草稿 D1
    W->>H: 持久化记录 Activity1Completed(D1)
    W->>H: 记录 WaitingForSignal(approval)
    Note over W: Pod 滚动重启 / 进程 OOM 崩溃!

    Note over W,H: 4小时后收到审批信号，新 Worker 接管
    H-->>W: 重放历史事件 (Replay)
    Note over W: 跳过实际调用 A，直接从历史注入 D1!
    H-->>W: 投递 Signal(approved)
    W->>A: 执行 Activity 2 (基于 D1 正式发布)
    A-->>W: 返回发布回执
    W->>H: 持久化记录 WorkflowCompleted
```

### 路线 A：代码即流程的确定性重放（以 Temporal / Restate 为代表）

在 Temporal 这类持久执行引擎中，你可以像写普通同步/异步代码一样写 `workflow`，但系统要求严格划分两层世界：
- **Workflow 代码（确定性编排层）**：**绝对禁止**直接做网络 IO、读取 `datetime.now()`、生成真随机数或调用 LLM！所有非确定性结果必须通过引擎提供的确定性包装函数（如 `workflow.now()`）或 Activity 获取。
- **Activity 代码（副作用执行层）**：真正调用 LLM API、查数据库、发邮件的脏活累活都在这里完成，其输入输出被持久化到事件历史（Event History）里。

当 Worker 崩溃并由另一台机器接管时，引擎会从头重新执行 Workflow 函数，但每遇到已经完成的 Activity，**不再真的调用外部 API**，而是直接把事件历史里缓存的结果原样返回，瞬间“快进”到崩溃前的那一行代码。

> [!warning] 重放引擎的头号杀手：非确定性破坏（Non-Determinism Error）
> 如果你在 Workflow 还在等审批期间上线了新版代码，把 `activity_a` 和 `activity_b` 的调用顺序互换了，或者在 Workflow 里写了 `if random.random() > 0.5:`，重放时新代码发起的命令序列与历史日志对不上号，就会直接抛出 `NonDeterminismError` 卡死实例。因此必须做好 **Workflow Versioning（版本打标 / Patching）** 或把流程定义指纹绑定到检查点上！

### 路线 B：声明式 DAG + 显式检查点状态机（零外部集群依赖）

如果你不想为了几条工作流专门运维一套 Temporal 集群，可以用**显式状态机 + 数据库原子检查点**实现同等清晰的可恢复语义（本课程第 07 课的 [workflow_engine.py](examples/workflow_engine/workflow_engine.py) 正是这一路线的精简典范）。

```mermaid
flowchart TD
    DEF["声明式 DAG 定义 (workflow.json)"] --> VALID["启动前校验: 字段白名单 + DFS 环检测 + 定义指纹"]
    VALID --> BATCH["计算 Ready Batch (所有 needs 均 succeeded 的 pending 步骤)"]
    BATCH --> GATE{"当前步骤需要审批?"}
    GATE -- "是且未批准" --> PAUSE["写入 waiting_approval 检查点信封 (含 sha256 + definition_fingerprint)"]
    GATE -- "否或已批准" --> EXEC["执行步骤 (受单步与全局重试预算约束)"]
    EXEC --> SAVE["单调递增 state_version + 原子落盘检查点"]
    SAVE --> DONE{"全部步骤 succeeded?"}
    DONE -- "否" --> BATCH
    DONE -- "是" --> END["终态 completed"]
```

这种路线天然带有一个巨大工程优势：**检查点信封绑定 `definition_fingerprint`（工作流定义哈希）**。一旦线上更新了 `workflow.json`，老实例恢复时会立刻发现指纹不匹配并拒绝“盲目猜测迁移”，强制由旧版本 Worker 排空（Drain）老实例或走显式版本迁移器。

## 实战代码对比：Temporal 确定性 Workflow vs. 显式 DAG 拓扑调度

### 示例 1：Temporal Python SDK 风格的确定性 Workflow（Before / After）

先看容易触发重放事故的 **Before** 写法与合规的 **After** 写法对比：

```python
# Before（反例）：在 Workflow 编排函数内混入非确定性操作，崩溃重放必然炸裂
import datetime
import httpx

async def broken_workflow(order_id: str) -> str:
    # 隐患 1：直接调用真实时钟，每次重放结果都不同
    ts = datetime.datetime.now().isoformat()
    # 隐患 2：直接发起网络/LLM 请求，崩溃重放时会重复调 LLM 且破坏历史对齐
    async with httpx.AsyncClient() as client:
        resp = await client.post("https://api.example.com/summarize", json={"id": order_id, "ts": ts})
    return resp.text
```

```python
# After（正例）：严格分离确定性 Workflow 与有超时/重试策略的 Activity
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

# 以下示意 Temporal Python SDK 编程模型（核心思想同样适用于 Restate / DBOS）
@dataclass(frozen=True)
class RetryPolicySpec:
    initial_interval: timedelta = timedelta(seconds=2)
    backoff_coefficient: float = 2.0
    maximum_attempts: int = 3
    non_retryable_error_types: tuple[str, ...] = ("PolicyDeniedError", "SchemaValidationError")


class DurableApprovalWorkflow:
    """确定性编排层：所有 IO、LLM 与时钟均委托给引擎托管原语。"""

    def __init__(self) -> None:
        self._decision: str | None = None

    def signal_approval(self, decision: str) -> None:
        # 外部 Signal 写入事件历史，即使 Pod 重启也能可靠唤醒
        self._decision = decision

    async def run(self, ctx: Any, order_id: str) -> dict[str, Any]:
        # 1. 并行扇出只读检查 Activity（结果自动持久化到事件历史）
        risk_fut = ctx.execute_activity(
            "run_risk_check",
            order_id,
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicySpec(),
        )
        draft_fut = ctx.execute_activity(
            "generate_llm_brief",
            order_id,
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=RetryPolicySpec(),
        )
        risk, draft = await ctx.gather(risk_fut, draft_fut)

        if not risk["passed"]:
            return {"status": "rejected_auto", "reason": risk["reason"]}

        # 2. 持久休眠等待人类审批，最多等 24 小时（期间零内存/CPU 占用）
        approved_in_time = await ctx.wait_condition(
            lambda: self._decision is not None,
            timeout=timedelta(hours=24),
        )
        if not approved_in_time or self._decision != "approve":
            return {"status": "canceled_or_expired"}

        # 3. 执行带幂等键的最终副作用 Activity
        receipt = await ctx.execute_activity(
            "publish_approved_brief",
            {"order_id": order_id, "draft": draft, "idempotency_key": f"pub:{order_id}:v1"},
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicySpec(),
        )
        return {"status": "completed", "receipt": receipt}
```

### 示例 2：零依赖 DAG 环检测与原子检查点保存（Python 3.12+）

如果你在构建轻量级自研状态机引擎，**启动前 DFS 三色环检测**与**原子文件/行级检查点替换**是最关键的两个底层原语：

```python
import hashlib
import json
import os
from pathlib import Path
from typing import Any


def assert_dag_acyclic(dependencies: dict[str, tuple[str, ...]]) -> None:
    """三色 DFS 检测依赖环：防止调度器运行到一半才死锁。"""
    visiting: set[str] = set()  # 灰色：当前递归栈
    visited: set[str] = set()   # 黑色：已确认无环

    def dfs(node: str) -> None:
        if node in visiting:
            raise ValueError(f"DAG contains a dependency cycle involving '{node}'")
        if node in visited:
            return
        visiting.add(node)
        for dep in dependencies[node]:
            if dep not in dependencies:
                raise ValueError(f"Step '{node}' depends on unknown step '{dep}'")
            dfs(dep)
        visiting.remove(node)
        visited.add(node)

    for step in dependencies:
        dfs(step)


def save_atomic_checkpoint(path: Path, state: dict[str, Any], def_fingerprint: str) -> None:
    """写临时文件 + fsync + 原子替换，避免进程在写盘中途崩溃留下半截 JSON。"""
    canonical = json.dumps(state, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    envelope = {
        "schema_version": 1,
        "definition_fingerprint": def_fingerprint,
        "payload": state,
        "sha256": hashlib.sha256(canonical.encode("utf-8")).hexdigest(),
    }
    tmp = path.with_name(f"{path.name}.tmp")
    path.parent.mkdir(parents=True, exist_ok=True)
    with tmp.open("w", encoding="utf-8") as fh:
        fh.write(json.dumps(envelope, ensure_ascii=False, indent=2) + "\n")
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)
```

> [!note] 为什么一定要 `tmp + fsync + os.replace`？
> 直接 `path.write_text(...)` 在写到第 50% 字节时如果宿主机断电或进程被 `SIGKILL`，磁盘上会留下一份截断损坏的 JSON，导致恢复直接报错。写入同目录临时文件、刷盘后通过 `os.replace` 做 POSIX/NTFS 原子重命名，能保证检查点要么是完整的旧版本，要么是完整的新版本。

### 跨平台快速测试环检测与拓扑就绪批次

```bash
# macOS / Linux (Bash)
python3 -B -c "
deps = {'validate': (), 'inventory': ('validate',), 'risk': ('validate',), 'charge': ('inventory', 'risk')}
done = {'validate'}
ready = [k for k, v in deps.items() if k not in done and all(d in done for d in v)]
print('Ready parallel batch after validate:', ready)
"
```

```powershell
# Windows (PowerShell)
python -B -c "
deps = {'validate': (), 'inventory': ('validate',), 'risk': ('validate',), 'charge': ('inventory', 'risk')}
done = {'validate'}
ready = [k for k, v in deps.items() if k not in done and all(d in done for d in v)]
print('Ready parallel batch after validate:', ready)
"
```

## 持久执行方案选型权衡

| 维度 | 自建状态机 + PostgreSQL 检查点 | Temporal / Restate 等持久执行引擎 | 轻量云队列 + Cron（SQS / Celery） |
| --- | --- | --- | --- |
| **适用规模** | 3–15 步清晰 DAG、中小团队、需极简基础设施 | 长程多天休眠、高频人类审批、复杂子流程嵌套与大规模并发 | 简单无状态异步任务、短耗时单步触发 |
| **核心优势** | 零额外中间件、状态完全透明、极易配合 SQL 事务做 Outbox | 自动重放、原生 Signal/Timer、可视化事件历史回溯、跨语言 Worker | 生态成熟、吞吐极高、运维门槛低 |
| **主要坑点** | 需自己维护锁、租约（Lease）、超时扫描与状态迁移 | 学习曲线陡峭；需严守确定性重放约束与版本 Patching 纪律 | 跨步状态拼接困难、缺少原生多小时暂停唤醒与统一编排视图 |
| **与 LLM Agent 契合度** | 极佳（特别适合固定 DAG + 局部受控循环） | 极佳（2026 年 OpenAI Agents SDK / PydanticAI 等均提供原生 Temporal 集成） | 仅适合外层触发入口，不适合直接编排多步有状态循环 |

## 自我检验

1. 在 Temporal 持久执行模型中，为什么不允许在 Workflow 函数里直接调用 LLM API 或写 `uuid.uuid4()`，而必须放进 Activity（或使用引擎提供的确定性原语）？

<details>
<summary>查看参考答案与解析</summary>

因为持久执行依赖 **确定性重放（Deterministic Replay）** 来恢复崩溃前的内存状态。

- 如果直接在 Workflow 里调用 LLM，崩溃后新 Worker 从头重放代码时会再次发起真实 LLM 请求——不仅多花钱，而且由于模型采样随机性，第二次生成的文本可能与第一次不同，导致后续分支条件与历史事件日志冲突，触发 `NonDeterminismError`。
- 同理，如果直接调用 `uuid.uuid4()` 生成幂等键，重放时会生成全新的 UUID，彻底摧毁下游接口的幂等去重能力。必须使用引擎提供的确定性 UUID/时钟原语，并把所有 LLM 调用封装成 Activity 让结果记录在 Event History 中。

</details>

2. 为什么像 `workflow_engine.py` 这样的检查点状态机，在恢复检查点时不仅校验 JSON 的 `sha256` 完整性，还要严格校验 `definition_fingerprint`（工作流定义的哈希）？

<details>
<summary>查看参考答案与解析</summary>

`sha256` 只证明“检查点文件本身没有在磁盘或传输中被截断或篡改”，却不能证明“**现在加载的新代码定义与暂停时的旧定义兼容**”。

- 假设订单流程 v1.0 在 `charge` 前暂停等待审批；期间研发发版 v1.1，把 `risk_check` 拆成了 `fraud_check` 和 `kyc_check`。如果不校验 `definition_fingerprint`，引擎盲目把 v1.0 的状态字典塞进 v1.1 的 DAG 里，要么 KeyError 崩溃，要么跳过新增的合规检查造成严重资损。
- 绑定 `definition_fingerprint` 能够实现**快速安全失败（Fail Closed）**：强制老版本 Worker 消费老指纹实例，或显式触发经过测试的迁移脚本。

</details>

3. 一个 DAG 里有步骤 `A -> B` 和 `A -> C`，最后 `D` 同时依赖 `B` 和 `C`。如果 `B` 因为永久错误失败了，而 `C` 仍在排队（`pending`），调度器应该如何处理 `D` 与整个实例状态？

<details>
<summary>查看参考答案与解析</summary>

调度器必须先做**失败依赖传播（Blocked Propagation）**，并明确区分“依赖失败导致的阻断”与“环导致的死锁”：

- `D` 因为上游 `B` 进入终态失败（`failed`），无论 `C` 最终是否成功，`D` 都不可能满足执行条件，因此应直接把 `D` 标记为 `blocked`（记录原因 `dependency_not_successful:B`）。
- 对于还未执行的 `C`，按业务策略决定是取消（Fail-Fast 省成本）还是等其结束以收集完整诊断报告；但绝不能把因为上游失败而没有 Ready 节点的图误报为“依赖死锁（Deadlock）”，并且如果 `A` 曾产生过可逆副作用，在确认无活跃并发分支后应触发 Saga 补偿（下一课详解）。

</details>

## 参考资料

- Temporal Documentation, *Core Application — Workflows & Determinism*: https://docs.temporal.io/workflows
- Temporal Blog, *Durable Execution Meets AI Agents*: https://temporal.io/blog
- 本课程第 07 课离线实现参考：[[Agent设计模式与工作流/07-综合实战-可恢复工作流与DAG调度引擎|07-综合实战：可恢复工作流与 DAG 调度引擎]]
