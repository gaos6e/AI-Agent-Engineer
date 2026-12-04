---
title: "LangGraph 与 LangChain 1.x：类型化状态图、持久 Checkpointer、Time-Travel 与人工中断审批"
tags:
  - ai-agent-engineer
  - LangGraph
  - LangChain
  - 状态图
  - Checkpointer
  - HITL
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 现代Agent框架与SDK/02-LangGraph与LangChain-1x.md
translation_route: en/modern-agent-frameworks/02-langgraph-and-langchain-1x
translation_default_route: zh-CN/现代Agent框架与SDK/02-LangGraph与LangChain-1x
---

# LangGraph 与 LangChain 1.x：类型化状态图、持久 Checkpointer、Time-Travel 与人工中断审批

> [!abstract] 核心心智模型
> - **2026 年的清晰分层**：旧版 `AgentExecutor` 与冗长链式抽象已被彻底退场。LangChain 1.x 收敛为高层快速入口（如 `create_agent` 与统一模型/工具接口），而底层运行时全部收敛到 **LangGraph** 的显式有状态图引擎（灵感来自 Pregel 超级步模型）。
> - **状态（State）才是第一公民，节点只是纯状态变换器**：每个节点接收当前 `TypedDict` / Pydantic 状态快照，只返回需要更新的增量字段，由 Reducer 函数确定性地合并回全局状态。
> - **`Checkpointer` 解决的是“运行时状态持久化”，不是“外部副作用精确一次”**：每个超级步（Super-step）完成后自动把状态序列化落盘，从而解锁崩溃续跑、跨天人工审批与 Time-Travel 分叉回放。
> - **`interrupt()` 恢复时会从头重放当前节点**：这是生产环境里最隐蔽的踩坑点——任何非幂等写操作（扣款、发邮件、写工单）绝不能放在 `interrupt()` 之前，必须隔离在审批通过后的独立节点里，或配外部幂等键。

## 问题与直觉：为什么简单的 `while` 循环扛不住长程审批流

第 01 课的 80 行纯 Python 循环在“单次同步问答”里无可挑剔，但一旦进入真实的后台企业流程，立刻会撞上三堵硬墙：

1. **进程重启即失忆**：一个合同审查 Agent 刚调完 OCR、查完法务条款库，停下来等法务总监在审批台点确认。两小时后 Kubernetes 滚动发布重启了 Pod，内存里的 `messages` 列表烟消云散。
2. **线上 Bug 无法复现与局部重跑**：流程一共跑了 9 步，前 6 步调了昂贵的检索与推理模型一切正常，第 7 步的 Prompt 有个边界缺陷导致输出乱码。如果从头重跑，不仅浪费钱，还可能因为外部数据源变化复现不了现场。
3. **复杂分支与回退**：审查不通过时不是简单报错退出，而是要带着审阅意见回退到“重写节点”，同时把重试计数加一；超过 2 次仍不通过则路由到人工接管节点。

这正是 **LangGraph** 在 2026 年依然稳居有状态编排生态核心的原因：它不再试图用“魔法提示词”替你做智能决策，而是把 Agent 执行建模为一个**带持久化快照的确定性有限状态机（State Graph）**。

## 架构与机制：Super-Step、Reducer、Checkpointer 与 `interrupt()`

在 LangGraph 中，图执行按“超级步（Super-step）”推进：每完成一个节点（或一组并行分支节点），图引擎就把最新状态快照写入 `Checkpointer`（如开发期的 `SqliteSaver`、生产期的 `PostgresSaver`），并用 `(thread_id, checkpoint_id)` 唯一索引。

```mermaid
sequenceDiagram
    participant App as "业务网关 / API"
    participant Graph as "LangGraph 运行时"
    participant DB as "Checkpointer (SQLite / Postgres)"
    participant Human as "审批人 / 外部回调"

    App->>Graph: invoke(input, thread_id="req-42")
    Graph->>Graph: 执行节点 prepare (校验输入并生成动作指纹)
    Graph->>DB: 写入 Checkpoint #1 (status="awaiting_approval")
    Graph->>Graph: 进入节点 review，触发 interrupt(payload)
    Graph->>DB: 写入 Checkpoint #2 (next=["review"], pending_interrupts=[...])
    Graph-->>App: 返回中断快照 (进程可安全释放或重启)

    Note over App,Human: 数小时后，审批人提交决定 (approve + fingerprint)

    App->>Graph: invoke(Command(resume=decision), thread_id="req-42")
    Graph->>DB: 加载 Checkpoint #2
    Graph->>Graph: 从头重放 review 节点! interrupt() 直接返回 decision
    Graph->>DB: 写入 Checkpoint #3 (status="approved")
    Graph->>Graph: 条件边路由至 execute 节点执行外部动作
    Graph->>DB: 写入 Checkpoint #4 (status="completed")
    Graph-->>App: 返回最终状态
```

### 深入理解四个核心机制

1. **LangChain 1.x 与 LangGraph 的分工边界**
   - 当你只需要一个标准的 ReAct 工具循环（模型 → ToolNode → 模型），直接用 LangChain 1.x 的 `create_agent(model=..., tools=..., system_prompt=..., middleware=...)` 即可，它底层本身就编译成一个 LangGraph 图，支持相同的 `Checkpointer` 和流式事件。
   - 当你需要自定义审批节点、强制风控规则边、并行扇出（`Send` API）或显式状态字段路由时，直接使用底层的 `StateGraph`。
2. **Typed State 与 Reducer**
   普通字段采用覆盖更新（Last-Write-Wins），而消息列表或审计日志通常通过 `Annotated[list[AnyMessage], add_messages]` 或 `operator.add` 声明追加语义。**工程铁律**：状态里务必放显式的 `schema_version`、`graph_version` 与业务键（如 `action_fingerprint`），绝不要把数据库连接、文件句柄或不可序列化的运行时对象塞进 State！
3. **`interrupt()` 的重放（Replay）语义**
   图在 `review` 节点内调用 `interrupt(payload)` 时，本质上抛出一个受控中断信号并暂停。当外部通过 `Command(resume=decision)` 恢复时，LangGraph 会**从 `review` 节点的第一行重新执行**，只是这一次执行到 `interrupt()` 时不再暂停，而是直接把 `decision` 作为返回值继续往下走。因此：
   - **绝对禁止**在同一个节点里把 `send_email()` 或 `charge_card()` 写在 `interrupt()` 之前；否则恢复时会触发第二次真实扣款或重复发信！
   - 必须把“审批等待”和“实际执行副作用”拆成两个节点（`review` → `execute`），并在 `execute` 内部校验指纹与幂等键。
4. **Time-Travel（时间旅行）与状态分叉**
   因为每个超级步都留下不可变的 `checkpoint_id`，你可以用 `graph.get_state_history(config)` 列出历史全部快照，然后：
   - 指定历史某个 `checkpoint_id` 从该步**重放**（不重新跑前面昂贵的步骤）；
   - 或调用 `graph.update_state(config_at_step_3, {"draft": "人工修正后的草稿"})` 创建一个**分叉分支（Fork）**继续往下执行。这在排查线上 10 步长链路的偶发幻觉时堪称神器。

## 工程实战代码：可恢复审批图 + 严格指纹校验 + Time-Travel

下面这段精简但完整展示生产要点的 Python 3.12+ 代码，直接对应本仓库可零密钥运行的参考实现 [[现代Agent框架与SDK/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py|langgraph_approval_flow.py]] 的核心设计：

```python
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from typing import Annotated, Literal, TypedDict
import operator

# 安全加固：强制 msgpack 严格白名单反序列化，禁用 pickle 回退
os.environ["LANGGRAPH_STRICT_MSGPACK"] = "true"

from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt


class RefundState(TypedDict, total=False):
    schema_version: int
    order_id: str
    amount_cents: int
    action_fingerprint: str
    status: Literal["new", "awaiting_approval", "approved", "rejected", "executed"]
    reviewer: str
    audit_log: Annotated[list[str], operator.add]


def compute_fingerprint(order_id: str, amount_cents: int) -> str:
    payload = json.dumps(
        {"action": "refund", "order_id": order_id, "amount_cents": amount_cents},
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]


def prepare_node(state: RefundState) -> dict:
    if state.get("amount_cents", 0) <= 0:
        raise ValueError("amount_cents 必须为正整数")
    fp = compute_fingerprint(state["order_id"], state["amount_cents"])
    return {
        "schema_version": 1,
        "action_fingerprint": fp,
        "status": "awaiting_approval",
        "audit_log": [f"prepared:{fp}"],
    }


def review_node(state: RefundState) -> dict:
    # 警告：resume 时此节点会从头重放！此处严禁放置任何非幂等外部写入
    decision = interrupt(
        {
            "kind": "refund_approval",
            "order_id": state["order_id"],
            "amount_cents": state["amount_cents"],
            "action_fingerprint": state["action_fingerprint"],
        }
    )
    # 防御性校验：确认审批人签批的指纹与当前待执行动作完全一致，防止竞态篡改
    if decision.get("action_fingerprint") != state["action_fingerprint"]:
        raise ValueError("审批指纹与挂起状态不匹配，拒绝恢复")

    approved = bool(decision["approved"])
    reviewer = str(decision["reviewer"]).strip()
    return {
        "reviewer": reviewer,
        "status": "approved" if approved else "rejected",
        "audit_log": [f"reviewed:{reviewer}:{'ok' if approved else 'deny'}"],
    }


def route_after_review(state: RefundState) -> Literal["execute", "__end__"]:
    return "execute" if state.get("status") == "approved" else END


def execute_node(state: RefundState) -> dict:
    # 生产中此处须携带 idempotency_key=state["action_fingerprint"] 调用支付网关
    return {
        "status": "executed",
        "audit_log": [f"executed:idempotency={state['action_fingerprint']}"],
    }


def build_refund_graph(conn: sqlite3.Connection):
    builder = StateGraph(RefundState)
    builder.add_node("prepare", prepare_node)
    builder.add_node("review", review_node)
    builder.add_node("execute", execute_node)
    builder.add_edge(START, "prepare")
    builder.add_edge("prepare", "review")
    builder.add_conditional_edges("review", route_after_review, {"execute": "execute", END: END})
    builder.add_edge("execute", END)
    return builder.compile(checkpointer=SqliteSaver(conn))
```

### Time-Travel 调试片段

当某个线程已经运行结束，想检查历史每一步的状态，或者回到 `prepare` 之后修改状态分叉重跑：

```python
config = {"configurable": {"thread_id": "refund-ord-9021"}}

# 1. 查看完整快照历史（按时间倒序）
history = list(graph.get_state_history(config))
for snap in history:
    print(snap.config["configurable"]["checkpoint_id"], snap.next, snap.values.get("status"))

# 2. 找到进入 review 前的快照并分叉重放（例如用于离线复现问题）
pre_review_snap = next(s for s in history if s.next == ("review",))
fork_config = graph.update_state(
    pre_review_snap.config,
    {"audit_log": ["time_travel_fork:recheck"]},
)
# 从分叉点继续恢复审批
resumed = graph.invoke(
    Command(resume={
        "approved": True,
        "reviewer": "auditor-alice",
        "action_fingerprint": pre_review_snap.values["action_fingerprint"],
    }),
    fork_config,
)
```

### 本地验证仓库中已锁版的 LangGraph / LangChain 1.x 示例

仓库中的 `langgraph_contracts` 目录提供了独立的锁版依赖清单与完整测试套件（包含 `SqliteSaver` 跨连接重启恢复测试与节点重放计数器测试）：

```bash
# macOS / Linux (Bash)
python -m venv .venv-lg && source .venv-lg/bin/activate
pip install -r "content/example-resources/zh-CN/现代Agent框架与SDK/examples/langgraph_contracts/langgraph_layer_b/requirements.txt"
python -m unittest discover -s "content/example-resources/zh-CN/现代Agent框架与SDK/examples/langgraph_contracts/langgraph_layer_b" -p "test_langgraph_approval_flow.py" -v
```

```powershell
# Windows (PowerShell)
python -m venv .venv-lg; .\.venv-lg\Scripts\Activate.ps1
pip install -r "content/example-resources/zh-CN/现代Agent框架与SDK/examples/langgraph_contracts/langgraph_layer_b/requirements.txt"
python -m unittest discover -s "content/example-resources/zh-CN/现代Agent框架与SDK/examples/langgraph_contracts/langgraph_layer_b" -p "test_langgraph_approval_flow.py" -v
```

## 工程权衡与常见避坑

| 维度 | LangChain 1.x `create_agent` | LangGraph `StateGraph` | 何时都不该选它们 |
| --- | --- | --- | --- |
| **抽象层级** | 高层标准 ReAct 循环 + Middleware 钩子 | 底层显式状态机、节点、条件边与并行 `Send` | 只需单次结构化抽取，或不到 60 行的无状态工具循环 |
| **控制粒度** | 适合快速验证“模型 + 工具 + 基础中间件” | 可精确控制每个分支、审批闸口、状态裁切和回退 | 需要极低内存开销的边缘脚本或非 Python/JS 主栈 |
| **持久化与恢复** | 复用底层 LangGraph Checkpointer | 原生支持 SQLite / Postgres / Redis Checkpointer 与 Time-Travel | 已有 Temporal / Restate 等企业级 Durable Workflow 底座，无需叠床架屋 |
| **主要坑点** | `ToolNode` 默认校验异常策略须显式配置（见 `scripted_create_agent.py`） | `interrupt()` 重放副作用；Schema 升级导致旧 Checkpoint 反序列化失败 | 盲目使用未锁版本的 `langchain-community` 第三方杂乱集成 |

### 四个必须提前堵死的生产漏洞

1. **Checkpointer Schema 演化爆炸**：你今天上线了 `v1` 图，数据库里躺着 2,000 个挂起等待审批的线程；明天你重命名了 `State` 里的一个字段并删掉了一个节点名，老线程恢复时瞬间崩溃。**解法**：在 State 中显式保存 `schema_version` 与 `graph_version`，对旧版本要么做蓝绿排空（Drain），要么在入口处做显式迁移校验（Fail-Closed）。
2. **`MemorySaver` 误上生产**：`InMemorySaver` 只用于单元测试；线上多副本 Pod 下用内存保存检查点，负载均衡把下一次 `resume` 请求打到另一个 Pod 就会直接报“线程不存在”。生产必须使用 `PostgresSaver`（搭配连接池）或托管持久化存储。
3. **跨租户 `thread_id` 越权（IDOR）**：如果直接拿自增数字或前端传来的 `thread_id` 去查 `graph.get_state()`，攻击者猜中别人的 `thread_id` 就能读取或批准别人的审批流。**解法**：在应用边界强制把 `owner_id` / `tenant_id` 绑定进 State 并做服务端归属校验（可参考 `langgraph_approval_flow.py` 中的 `_validate_checkpoint_contract`）。
4. **把 `audit_log` 无限追加撑爆 Checkpointer**：使用 `operator.add` 累加消息或大段网页正文时，每个 Checkpoint 都会完整保存状态快照，几轮长工具输出后单行记录就能膨胀到数十 MB。**解法**：大体积工具产物（如 PDF 原文、截图、长 JSON）只把对象存储 URI 和摘要写进 State，原文落 S3/OSS。

## 自检练习

### 问题 1
下面这段 LangGraph 审批节点存在一个严重生产隐患。请指出它在什么场景下会出事故，并给出重构方案：
```python
def approve_and_send(state: TicketState) -> dict:
    notify_slack(f"请审批工单 {state['ticket_id']}")
    decision = interrupt({"ticket_id": state["ticket_id"]})
    if decision["approved"]:
        charge_customer(state["order_id"], state["amount"])
    return {"status": "done"}
```

<details>
<summary>查看参考答案与解析</summary>

**存在两大隐患：**
1. **`notify_slack()` 在 `interrupt()` 之前，恢复时必然重复执行**：首次进入节点发一次 Slack 通知并挂起；当审批人通过 `Command(resume=...)` 恢复时，LangGraph 会从 `approve_and_send` 第一行重放，于是**再发一次“请审批工单”的重复通知**。如果换成发短信或扣费，后果更严重。
2. **缺少审批指纹绑定与副作用幂等隔离**：`charge_customer` 直接与审批耦合在同一节点，如果扣款后网络抖动导致 Checkpoint 写入失败并重试，可能发生重复扣款。

**重构方案：**
- 拆为三个节点：`notify_node`（或利用 `action_fingerprint` 做通知去重）→ `review_node`（纯 `interrupt()` 与指纹/身份校验，零副作用）→ `execute_node`（条件边路由，携带确定性 `idempotency_key` 调用支付网关并记录回执）。

</details>

### 问题 2
你的客服 Agent 已经用 `PostgresSaver` 跑在生产环境里。某天一个 8 步流程在第 6 步输出了错误结论，但你改好第 6 步的提示词后，不想重跑前 5 步耗费 2 美元的深度检索工具。你会如何利用 LangGraph 的机制精确验证修复效果？

<details>
<summary>查看参考答案与解析</summary>

**使用 Time-Travel 从第 5 步结束后的 Checkpoint 分叉重放：**
1. 调用 `graph.get_state_history({"configurable": {"thread_id": target_thread}})` 找到 `next == ("step_6_node",)` 对应的历史快照 `snap_5`。
2. 保留该快照完整的状态（包含前 5 步已检索好的证据），直接将带有更新后第 6 步提示词的新图指向 `snap_5.config` 执行 `graph.invoke(None, snap_5.config)`（或先 `update_state` 修正中间变量形成新分叉）。
3. 这样既跳过前 5 步的高成本外部调用，又保证了输入上下文与线上故障现场完全一致，避免外部数据随时间漂移导致无法复现。

</details>

### 问题 3
如果线上使用了 LangGraph 的 `SqliteSaver` 或 `PostgresSaver`，为什么仓库示例 `langgraph_approval_flow.py` 顶部显式设置了 `os.environ["LANGGRAPH_STRICT_MSGPACK"] = "true"`，并且还单独做了 `action_fingerprint` 校验？两者分别防御什么威胁？

<details>
<summary>查看参考答案与解析</summary>

1. **`LANGGRAPH_STRICT_MSGPACK=true` 防御反序列化攻击面**：将检查点反序列化严格限制在安全的内置基础类型白名单内，避免宽泛反序列化（尤其是误开 pickle 回退）在持久化存储被污染时引发任意代码执行（RCE）。
2. **`action_fingerprint` 防御语义错配与审批篡改（TOCTOU）**：确保审批人当时看到的预览内容（`order_id`、规范化文本、策略版本、归属人）与最终恢复执行的待办动作比特级一致，防止旧审批令牌被重放到不同参数或不同工单上。

</details>

## 参考资料

- [LangGraph Documentation: Persistence & Checkpointers](https://langchain-ai.github.io/langgraph/concepts/persistence/) — 超级步、线程、Checkpointer 与快照历史机制。
- [LangGraph Documentation: Human-in-the-Loop & `interrupt()`](https://langchain-ai.github.io/langgraph/concepts/human_in_the_loop/) — 详细说明 `interrupt()` 恢复时的节点重放语义与最佳实践。
- [LangChain 1.x Documentation: `create_agent`](https://docs.langchain.com/oss/python/langchain/agents) — LangChain 1.x 收敛后的标准 Agent 构建与中间件接口。
- 仓库配套源码：[[现代Agent框架与SDK/examples/langgraph_contracts/langgraph_layer_b/langgraph_approval_flow.py|langgraph_approval_flow.py]]、[[现代Agent框架与SDK/examples/langgraph_contracts/langchain_layer_b/scripted_create_agent.py|scripted_create_agent.py]]。
