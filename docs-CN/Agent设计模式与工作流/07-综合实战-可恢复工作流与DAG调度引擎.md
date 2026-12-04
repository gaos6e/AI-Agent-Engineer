---
title: "综合实战：可恢复任务工作流与 DAG 调度引擎"
tags:
  - capstone
  - resilient-workflow
  - dag-engine
  - saga-pattern
  - testing
difficulty: advanced
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Agent设计模式与工作流/07-综合实战-可恢复工作流与DAG调度引擎.md
translation_route: en/agentic-patterns-and-workflows/07-capstone-resilient-workflow-and-dag-engine
translation_default_route: zh-CN/Agent设计模式与工作流/07-综合实战-可恢复工作流与DAG调度引擎
---

# 综合实战：可恢复任务工作流与 DAG 调度引擎

> [!abstract] 核心心智模型
> - **没有可复现故障注入与负向回归测试，一切“高可用工作流”都只是 PPT 架构**：本实战刻意不依赖任何云服务或 LLM API，而是用零第三方依赖的 Python 标准库构造出两个确定性离线引擎，让你在 1 秒内把 131 个正/负向可靠性测试全部跑透。
> - **两个引擎层层递进**：`resilient_workflow` 聚焦**单任务状态机、只读并行扇出、审批指纹绑定与提交后崩溃恢复**；`workflow_engine` 进一步扩展到**声明式 JSON DAG、CloudEvents 入口去重、审批 TTL 过期、`UNKNOWN_RESULT` 幂等重放与逆序 Saga 补偿**。
> - **测试严苛模式（`-B -O -W error`）是生产纪律**：用 `-O` 验证核心安全校验绝不依赖会被优化剥离的 bare `assert`，用 `-W error` 把隐性兼容性警告升级为阻断错误。

## 实战双引擎全景与文件清单

本课配套的离线工程资源全部位于本课程 `examples/` 目录下，你可以点击直接查阅源码并在本地执行：

| 项目 | 文件 | 核心工程职责 | 实测用例数 |
| --- | --- | --- | ---: |
| **引擎 A：可恢复任务工作流** | [resilient_workflow.py](examples/resilient_workflow/resilient_workflow.py) | 路由、双分支只读并行检查、审批指纹绑定、原子检查点信封、提交后崩溃（`--crash-after-commit`）回执恢复 | — |
| **引擎 A 回归测试** | [test_resilient_workflow.py](examples/resilient_workflow/test_resilient_workflow.py) | 覆盖检查点防篡改、重复 JSON 键拒绝、CLI 退出码契约、越权审批拦截与状态机不变量 | 57 |
| **引擎 B：离线 DAG 调度引擎** | [workflow_engine.py](examples/workflow_engine/workflow_engine.py) | CloudEvents 1.0 去重、DFS 环检测、拓扑 Ready Batches、`ApprovalRequest`/`ApprovalGrant` 绑定、`EffectStore` 幂等账本与 LIFO Saga 补偿 | — |
| **引擎 B 工作流定义** | [workflow.json](examples/workflow_engine/workflow.json) | 5 步订单 DAG 契约（`validate -> reserve_inventory / risk_check -> charge -> notify`） | — |
| **引擎 B 回归测试** | [test_workflow_engine.py](examples/workflow_engine/test_workflow_engine.py) | 覆盖定义指纹漂移、全局重试预算、时钟注入审批过期、未知结果重放与部分补偿失败 | 74 |

## 架构拆解：从状态机到 DAG + Saga 的两条演进路径

### 引擎 A：`resilient_workflow.py` 的状态机与崩溃恢复闭环

```mermaid
stateDiagram-v2
    [*] --> start
    start --> checks: "route() 记录分支路由"
    checks --> evaluate: "ThreadPoolExecutor 并行 input & policy 检查"
    evaluate --> failed: "任一检查永久失败或耗尽重试"
    evaluate --> awaiting_approval: "risk == high 且全部检查通过"
    evaluate --> execute: "risk == low 且全部检查通过"
    awaiting_approval --> canceled: "decision == reject (绑定 approval_fingerprint)"
    awaiting_approval --> execute: "decision == approve (校验指纹与 revision)"
    execute --> done: "perform_action() 提交或复用已有回执"
```

值得精读的 4 处源码级工程细节：
1. **重复 JSON 键防御（`_reject_duplicate_json_keys`）**：Python 默认 `json.loads` 在遇到 `{"risk": "high", "risk": "low"}` 时会静默取后者，极易引发解析器差异漏洞；引擎通过 `object_pairs_hook` 直接失败关闭。
2. **审批指纹绑定（`approval_fingerprint_for`）**：审批不是孤立的布尔值，而是对 `action`、`checks`、`policy_revision` 和 `risk` 四元组求 SHA-256，只要检查点被修改，恢复时立刻报错拦截。
3. **CLI 退出码显式契约**：`0`=`done`、`1`=`failed`、`2`=`WorkflowError`（输入或篡改错误）、`3`=`awaiting_approval`（暂停待审批）、`4`=`canceled`、`5`=`SimulatedCrash`（教学崩溃开关）。
4. **提交后崩溃的真实演练**：`perform_action(..., crash_after_commit=True)` 刻意在写完 `receipt.json` 后、更新 `checkpoint.json` 前抛出 `SimulatedCrash`。当你重新执行同一命令恢复时，引擎先检查 `receipt.json` 是否与当前 `action_id` 和 `action_fingerprint` 精确匹配——匹配则记录 `action:recovered_existing_receipt` 并推进至 `done`，绝不重复提交副作用！

### 引擎 B：`workflow_engine.py` 的 5 步订单 DAG 与 Saga 补偿流

`workflow.json` 定义了一个经典的多阶段订单履约 DAG：

```mermaid
flowchart LR
    V["1. validate (纯计算, max_attempts=1)"] --> R["2a. reserve_inventory (可补偿: release_inventory)"]
    V --> K["2b. risk_check (纯计算, 与 2a 构成并行 Ready Batch)"]
    R --> C["3. charge (approval=true, 可补偿: refund)"]
    K --> C
    C --> N["4. notify (仅重试 TRANSIENT, 不可逆末端)"]
```

在 `run_demo(definition)` 中，引擎一口气跑完两条极具代表性的故障演练轨迹：
- **成功恢复轨迹**：`EffectStore(unknown_once={"reserve_inventory"})` 模拟库存预留已提交但网络回执丢失（`UnknownResultError`）→ 引擎复用 `f"{instance_id}:reserve_inventory:v1"` 幂等键重试并命中账本（实际提交次数 `reserve_commits == 1`）→ 在 `charge` 前暂停并序列化检查点信封（含 `definition_fingerprint` + `sha256`）→ 跨目录反序列化恢复 → 校验 `ApprovalGrant` 与可控注入时钟 `now` → 完成扣款与通知。
- **失败补偿轨迹**：`EffectStore(permanent_failures={"notify"})` 模拟末端通知永久失败 → 引擎按 LIFO 逆序依次执行 `refund` 和 `release_inventory`（均带确定性补偿幂等键）→ 终态落盘为 `failed_compensated`，且断言 `refund_commits == 1`、`release_commits == 1`。

## 动手实战：一步步跑通演练与 131 项严格回归测试

以下命令均从**仓库根目录**直接运行，无需安装任何第三方包。

### 步骤 1：运行全部 131 个单元测试（含 `-O` 与 `-W error` 严格模式）

```bash
# macOS / Linux (Bash)
python3 -B -O -W error -m unittest discover -s "content/example-resources/zh-CN/Agent设计模式与工作流/examples/resilient_workflow" -v
python3 -B -O -W error -m unittest discover -s "content/example-resources/zh-CN/Agent设计模式与工作流/examples/workflow_engine" -v
```

```powershell
# Windows (PowerShell)
python -B -O -W error -m unittest discover -s "content\example-resources\zh-CN\Agent设计模式与工作流\examples\resilient_workflow" -v
python -B -O -W error -m unittest discover -s "content\example-resources\zh-CN\Agent设计模式与工作流\examples\workflow_engine" -v
```

预期结果：第一组 `Ran 57 tests ... OK`，第二组 `Ran 74 tests ... OK`，全部 0 警告、0 失败。

### 步骤 2：亲手复现“高风险审批暂停 → 提交后崩溃 → 幂等回执恢复”全链路

下面用临时目录跑一遍 `resilient_workflow.py` 的完整三阶段命令行演示（注意观察每次的退出码与 `events` 列表）：

```bash
# macOS / Linux (Bash)
WF="content/example-resources/zh-CN/Agent设计模式与工作流/examples/resilient_workflow/resilient_workflow.py"
TMPDIR_DEMO="$(mktemp -d)"

# 第 1 次运行：高风险路径在只读检查后暂停，退出码应为 3 (awaiting_approval)
python3 -B "$WF" --checkpoint "$TMPDIR_DEMO/cp.json" --receipt "$TMPDIR_DEMO/rcpt.json" --task-id "order-42" --risk high --simulate-transient-once
echo "Exit code 1 (expect 3): $?"

# 第 2 次运行：批准执行，但注入提交后崩溃！退出码应为 5 (simulated_crash)
python3 -B "$WF" --checkpoint "$TMPDIR_DEMO/cp.json" --receipt "$TMPDIR_DEMO/rcpt.json" --task-id "order-42" --risk high --decision approve --crash-after-commit
echo "Exit code 2 (expect 5): $?"

# 第 3 次运行：重启恢复（不再传 decision，因为审批已持久化），识别已有回执并完成，退出码应为 0
python3 -B "$WF" --checkpoint "$TMPDIR_DEMO/cp.json" --receipt "$TMPDIR_DEMO/rcpt.json" --task-id "order-42" --risk high
echo "Exit code 3 (expect 0): $?"

rm -rf "$TMPDIR_DEMO"
```

```powershell
# Windows (PowerShell)
$WF = "content\example-resources\zh-CN\Agent设计模式与工作流\examples\resilient_workflow\resilient_workflow.py"
$DemoDir = Join-Path ([System.IO.Path]::GetTempPath()) ("wf-demo-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $DemoDir | Out-Null

# 第 1 次运行：高风险路径在只读检查后暂停，退出码应为 3 (awaiting_approval)
python -B $WF --checkpoint "$DemoDir\cp.json" --receipt "$DemoDir\rcpt.json" --task-id "order-42" --risk high --simulate-transient-once
Write-Host "Exit code 1 (expect 3): $LASTEXITCODE"

# 第 2 次运行：批准执行，但注入提交后崩溃！退出码应为 5 (simulated_crash)
python -B $WF --checkpoint "$DemoDir\cp.json" --receipt "$DemoDir\rcpt.json" --task-id "order-42" --risk high --decision approve --crash-after-commit
Write-Host "Exit code 2 (expect 5): $LASTEXITCODE"

# 第 3 次运行：重启恢复，识别已有回执并完成，退出码应为 0
python -B $WF --checkpoint "$DemoDir\cp.json" --receipt "$DemoDir\rcpt.json" --task-id "order-42" --risk high
Write-Host "Exit code 3 (expect 0): $LASTEXITCODE"

Remove-Item -Recurse -Force $DemoDir
```

仔细核对第 3 次输出的 `events` 列表，你应该能清晰看到第 2 次崩溃前已经落盘 `approval:approved`，而第 3 次恢复没有重复执行副作用，而是记录了 `action:recovered_existing_receipt`！

### 步骤 3：校验 `workflow.json` 并运行 DAG + Saga 引擎演示

```bash
# macOS / Linux (Bash)
DAG="content/example-resources/zh-CN/Agent设计模式与工作流/examples/workflow_engine/workflow_engine.py"
python3 -B "$DAG" --validate
python3 -B "$DAG"
```

```powershell
# Windows (PowerShell)
$DAG = "content\example-resources\zh-CN\Agent设计模式与工作流\examples\workflow_engine\workflow_engine.py"
python -B $DAG --validate
python -B $DAG
```

预期输出的 JSON 报告中会明确给出：
- `"success": {"charge_commits": 1, "final_status": "completed", "ready_parallel_batch": true, "reserve_commits": 1}`
- `"failure": {"final_status": "failed_compensated", "refund_commits": 1, "release_commits": 1}`

## 从教学引擎走向真实生产：还需要补齐哪 5 块拼图？

| 教学引擎边界 | 真实生产替代方案 | 为什么不能直接把单进程教学代码搬上线 |
| --- | --- | --- |
| 本地临时 JSON 文件检查点 | PostgreSQL 行级乐观锁（`WHERE state_version = ?`）或 Temporal | 多 Worker 并发恢复同一实例时，文件系统 `os.replace` 无法防并发写覆盖 |
| 内存 `EffectStore` 账本 | 外部支付/库存服务端幂等键 + 持久化对账表 | 进程重启后内存账本清空；真跨服务一致性依赖被调用方持久化去重 |
| SHA-256 完整性摘要 | KMS/HSM 签名（HMAC/JWS）+ 细粒度 RBAC 权限控制 | SHA-256 仅防意外损坏与简单篡改，无法防持有写权限者的恶意伪造 |
| 顺序遍历 `ready` 批次 | 异步并发池（`asyncio.Semaphore`）或分布式任务队列 | 真实 IO 密集型步骤需要真正并发执行以压缩端到端延迟 |
| 同步控制台打印 JSON | OpenTelemetry Trace/Span + 结构化指标告警（DLQ / 补偿失败） | 生产排障需要跨服务 `trace_id` 串联与自动 PagerDuty 告警 |

## 延伸改造挑战与自我检验

1. 在 `resilient_workflow.py` 中，如果有人在第 1 次运行（高风险任务首次启动）时直接传入 `--decision approve`，试图一步跳过暂停直接执行副作用，引擎会怎么处理？为什么必须这样设计？

<details>
<summary>查看参考答案与解析</summary>

引擎会直接拒绝并抛出 `WorkflowError("审批决定只能提交给已持久化的 awaiting_approval 检查点")`（退出码 `2`）。

- **工程原因**：如果允许首次启动就自带 `approve`，调用方就绕过了“先完成所有只读检查（`input` 与 `policy`）、生成基于真实证据的 `approval_fingerprint`、再由人类在审阅完检查证据后签发授权”的因果顺序。这相当于还没做风控体检就提前签字放行，彻底架空了人在回路（HITL）审批门禁。

</details>

2. 在 `workflow_engine.py` 中，如果你把 `workflow.json` 里 `notify` 节点的 `compensate` 保持为 `null`，但把 `charge` 节点的 `compensate` 设为 `"refund"`；当 `notify` 永久失败、开始补偿 `charge` 时，假设 `refund` 也发生了永久失败，系统最终会进入什么状态？下一步应该谁来接管？

<details>
<summary>查看参考答案与解析</summary>

系统会立刻停止继续补偿更早的 `reserve_inventory`，记录 `charge` 的补偿状态为 `"failed"`，并将整个工作流实例的终态置为 **`compensation_failed`**（同时写入审计事件 `compensation_failed`）。

- **为什么不能强行跳过失败的退款继续释放库存**：如果退款没成功就把库存释放卖给别人，会出现“收了客户钱却没货发”的双重资损。进入显式 `compensation_failed` 后，应通过告警通知财务/运维值班台，基于保存好的 `CompensationRecord` 和幂等键做人工或脚本重试对账。

</details>

3. 动手改造思考：如果想在 `workflow_engine.py` 里新增一个步骤 `audit_log`，要求它依赖 `charge` 和 `notify`，且不需要补偿，你需要改动 `workflow_engine.py` 与 `workflow.json` 里的哪些白名单和断言？

<details>
<summary>查看参考答案与解析</summary>

需要同步更新三处明确契约，体现“显式白名单、失败关闭”的设计风格：

1. 在 `workflow_engine.py` 的 `HANDLERS` 集合中添加 `"audit_log"`（否则 `load_definition` 会因为未知 handler 直接报错）。
2. 在 `_execute_step` 中决定 `audit_log` 是纯计算还是有外部副作用（若写入外部审计库，需像 `notify` 一样走 `self.effects.perform` 幂等键）。
3. 在 `workflow.json` 的 `steps` 列表中追加 `audit_log` 节点（`needs: ["charge", "notify"]`, `compensate: null`），并检查 `max_total_attempts` 是否仍大于等于步骤总数，以及补充对应的单元测试。

</details>

## 参考资料

- 本课离线实战源码：
  - [resilient_workflow.py](examples/resilient_workflow/resilient_workflow.py) 与 [test_resilient_workflow.py](examples/resilient_workflow/test_resilient_workflow.py)
  - [workflow_engine.py](examples/workflow_engine/workflow_engine.py)、[workflow.json](examples/workflow_engine/workflow.json) 与 [test_workflow_engine.py](examples/workflow_engine/test_workflow_engine.py)
- 下一步推荐课程：[[多Agent协作与互操作协议/00-目录|多 Agent 协作、A2A 与 AG-UI]]、[[Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]]
