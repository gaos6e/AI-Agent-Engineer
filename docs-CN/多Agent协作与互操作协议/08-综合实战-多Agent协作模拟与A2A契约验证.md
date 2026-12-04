---
title: "综合实战：离线多 Agent 协作模拟与 A2A 契约验证"
tags:
  - capstone
  - multi-agent
  - a2a
  - simulation
  - contract-testing
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 多Agent协作与互操作协议/08-综合实战-多Agent协作模拟与A2A契约验证.md
translation_route: en/multi-agent-and-protocols/08-capstone-multi-agent-simulation-and-a2a-validation
translation_default_route: zh-CN/多Agent协作与互操作协议/08-综合实战-多Agent协作模拟与A2A契约验证
---

# 综合实战：离线多 Agent 协作模拟与 A2A 契约验证

> [!abstract] 核心心智模型
> - **先把协调语义和协议契约在离线确定性环境里测穿，再接真 LLM 与公网传输**：用 JSON Fixture 替代随机模型回复，能让你在 0.05 秒内把权限拦截、全局步数预算、结果冲突冻结（`needs_review`）、依赖级联阻断与 A2A v1.0 终态不变量全部跑透。
> - **本实战包含两套互补验证器（共 76 个严格单元测试）**：`multi_agent` 验证**组织内多角色协作状态机与幂等冲突升级**；`a2a` 验证**跨组织 A2A v1.0 Agent Card、成员区分 Part 与 9 态 Task 序列契约**。
> - **反例测试（Negative Fixtures）是契约验证的灵魂**：真正防止线上事故的，不是“正常样例能跑通”，而是把 v0.3 遗留 `kind` 字段、重复 JSON 键、非标准 `NaN`、从 `COMPLETED` 倒退回 `WORKING` 以及同键不同载荷冲突全部写进自动化测试并验证它们按预期失败关闭。

## 实战双项目文件清单

两套离线参考实现均使用纯 Python 标准库编写，零外部依赖，完整文件位于本课程 `examples/` 目录：

| 模块 | 文件 | 核心职责 | 实测用例数 |
| --- | --- | --- | ---: |
| **项目 A：多 Agent 协作模拟器** | [collaboration_simulator.py](examples/multi_agent/collaboration_simulator.py) | 角色能力最小权限校验、全局 `step_budget`、显式 `_ALLOWED_TASK_TRANSITIONS`、固定顺序确定性调度、固定点失败传播（`_block_failed_dependents`）与冲突冻结（`accept_result`） | — |
| **项目 A 默认场景** | [scenario.json](examples/multi_agent/scenario.json) | 3 角色（`researcher` → `writer` → `reviewer`）串联依赖，包含第 1 步 `transient_error` 重试恢复 | — |
| **项目 A 回归测试** | [test_collaboration_simulator.py](examples/multi_agent/test_collaboration_simulator.py) 与 [test_contract_and_cli.py](examples/multi_agent/test_contract_and_cli.py) | 覆盖状态机合法转移、反序依赖传播、冲突撤回公开答案、无 bare `assert` 与 CLI 退出码（`0`/`1`/`2`） | 66 |
| **项目 B：A2A v1.0 契约验证器** | [a2a_contract_validator.py](examples/a2a/a2a_contract_validator.py) | 严格校验 `supportedInterfaces`（HTTPS + 核心 Binding + `1.0`）、互斥成员 Part（`text`/`raw`/`url`/`data`）、Base64 校验、`TASK_STATE_*` 与终态不可逆不变量 | — |
| **项目 B 夹具与单测** | [a2a_cases.json](examples/a2a/a2a_cases.json) 与 [test_a2a_contract_validator.py](examples/a2a/test_a2a_contract_validator.py) | 4 组内置正/负向协议夹具与 10 个边界单元测试（含重复键与非标准 JSON 数值拒绝） | 10 |

## 架构拆解：两套验证器到底守住了哪些工程不变量？

### 项目 A：`CollaborationSimulator` 的协调循环与状态流转

```mermaid
flowchart TD
    LOAD["严格 JSON 解析 (拒绝重复键与 NaN/Infinity)"] --> INIT["初始化 roles 能力表 + 全局 step_budget + pending 任务图"]
    INIT --> LOOP["每轮调度主循环"]
    LOOP --> PROP["1. 不动点失败传播 (_block_failed_dependents): 上游失败/冲突 -> 下游全部 blocked"]
    PROP --> CHK{"终态检查"}
    CHK -- "任一任务 needs_review" --> R_REV["返回 status=needs_review"]
    CHK -- "全部任务 succeeded" --> R_OK["返回 status=succeeded"]
    CHK -- "steps_used >= step_budget" --> R_BUD["返回 status=budget_exhausted"]
    CHK -- "仍有可执行任务" --> READY{"查找依赖全成功的 ready 任务"}
    READY -- "无 ready 但有 pending" --> R_DEAD["返回 status=deadlock (循环依赖)"]
    READY -- "选字典序首任务执行" --> EXEC["2. 校验 owner 角色能力 -> 按 outcome_plan 推进并记录 seq/state_version"]
    EXEC --> LOOP
```

精读 [collaboration_simulator.py](examples/multi_agent/collaboration_simulator.py) 时，请重点关注以下 4 处高质量工程设计：
1. **反序任务定义也不漏阻断（Fixed-Point Propagation）**：Fixture 里的任务不必按拓扑顺序排列，`_block_failed_dependents` 用 `while True` 反复传播直到不动点，彻底杜绝把“上游失败引起的连环阻塞”误报成“循环依赖死锁”。
2. **显式允许的状态迁移表（`_ALLOWED_TASK_TRANSITIONS`）**：除了从 `running` 迁移到各类状态外，**唯一允许离开 `succeeded` 终态的边就是 `succeeded -> needs_review`**，专门用于同幂等键收到冲突载荷时的安全冻结。
3. **防御性深拷贝与数据信任分离**：`accept_result` 在接受与返回载荷时全程 `deepcopy`，并且在检测到冲突时立刻置 `task["result"] = None`、`task["result_trust"] = "conflicted"`，同时在 `result_conflicts` 中保留双方原文与摘要。
4. **CLI 退出码三元契约**：`0` 表示全部成功（`succeeded`），`1` 表示业务/协作级非成功终态（如 `failed` / `budget_exhausted` / `needs_review` / `deadlock`），`2` 表示输入契约错误（`ScenarioError`）。

### 项目 B：`a2a_contract_validator.py` 的四大离线验证场景

`a2a_cases.json` 中的 4 个内置场景精准映射了第 05–06 课讲过的全部协议升级与防回归红线：

```mermaid
flowchart LR
    CASES["a2a_cases.json (4 个契约夹具)"] --> C1["1. valid-v1-contract (正向基线: HTTP+JSON, v1.0, tenant, data Part)"]
    CASES --> C2["2. reject-v03-shape (拒绝旧版顶层 url + 小写 completed + kind 字段)"]
    CASES --> C3["3. reject-terminal-regression (拒绝 COMPLETED -> WORKING 终态倒退)"]
    CASES --> C4["4. reject-ambiguous-part (拒绝同一 Part 同时携带 text 和 data)"]
```

## 动手实战：一步步运行两套验证器与 76 项严格测试

以下命令均在**仓库根目录**执行，零第三方依赖。

### 步骤 1：以严格模式（`-B -O -W error`）运行全部 76 个回归测试

```bash
# macOS / Linux (Bash)
python3 -B -O -W error -m unittest discover -s "content/example-resources/zh-CN/多Agent协作与互操作协议/examples/multi_agent" -v
python3 -B -O -W error -m unittest discover -s "content/example-resources/zh-CN/多Agent协作与互操作协议/examples/a2a" -v
```

```powershell
# Windows (PowerShell)
python -B -O -W error -m unittest discover -s "content\example-resources\zh-CN\多Agent协作与互操作协议\examples\multi_agent" -v
python -B -O -W error -m unittest discover -s "content\example-resources\zh-CN\多Agent协作与互操作协议\examples\a2a" -v
```

预期结果：第一组 `Ran 66 tests ... OK`（其中 `test_49_production_code_has_no_assert_statement` 还会静态检查生产代码不含 bare `assert`！），第二组 `Ran 10 tests ... OK`。

### 步骤 2：直接运行多 Agent 协作模拟器并检查完整事件轨迹

```bash
# macOS / Linux (Bash)
python3 -B "content/example-resources/zh-CN/多Agent协作与互操作协议/examples/multi_agent/collaboration_simulator.py" \
  "content/example-resources/zh-CN/多Agent协作与互操作协议/examples/multi_agent/scenario.json"
```

```powershell
# Windows (PowerShell)
python -B "content\example-resources\zh-CN\多Agent协作与互操作协议\examples\multi_agent\collaboration_simulator.py" `
  "content\example-resources\zh-CN\多Agent协作与互操作协议\examples\multi_agent\scenario.json"
```

观察输出的 JSON 报告：
- `"status": "succeeded"`；
- `"steps_used": 4`（共 3 个任务，因为 `collect` 的 `outcome_plan` 是 `["transient_error", "success"]`，第 1 次瞬时失败重试 1 次后成功，共消耗 4 步，未超过 `step_budget: 8`）；
- `events` 数组中每条事件都带有单调递增的 `seq` 与该任务当前的 `state_version`。

### 步骤 3：直接运行 A2A v1.0 契约验证器 CLI

```bash
# macOS / Linux (Bash)
python3 -B "content/example-resources/zh-CN/多Agent协作与互操作协议/examples/a2a/a2a_contract_validator.py" \
  --cases "content/example-resources/zh-CN/多Agent协作与互操作协议/examples/a2a/a2a_cases.json"
```

```powershell
# Windows (PowerShell)
python -B "content\example-resources\zh-CN\多Agent协作与互操作协议\examples\a2a\a2a_contract_validator.py" `
  --cases "content\example-resources\zh-CN\多Agent协作与互操作协议\examples\a2a\a2a_cases.json"
```

预期输出：
```text
PASS valid-v1-contract
PASS reject-v03-shape
PASS reject-terminal-regression
PASS reject-ambiguous-part
SUMMARY passed=4 failed=0
```

## 教学模拟器与真实生产系统的能力边界对照

| 离线验证器范围 | 真实生产部署必备补齐项 | 为什么不能混为一谈 |
| --- | --- | --- |
| 单进程字典顺序执行 `ready[0]` | 异步并发 Worker 池 + 分布式租约（Lease） | 单步确定性适合教学复现轨迹，真实高吞吐系统需要安全并发与防脑裂锁 |
| 静态 JSON `outcome_plan` 驱动 | 真实 LLM 网关、MCP 工具宿主与 A2A HTTP/gRPC 客户端 | 模拟器验证的是**协调控制面不变量**，不替代在线评测模型的推理质量 |
| 离线 `a2a_contract_validator.py` 子集 | 官方 A2A SDK + JWS 验签 + OAuth 2.0 + TCK 互操作套件 | 本脚本聚焦核心数据契约基线，不包含网络传输、密钥轮换与流式重连 |

## 延伸改造思考与自我检验

1. 在 `collaboration_simulator.py` 中，如果把 `scenario.json` 的 `step_budget` 从 `8` 改成 `3`（保持 `collect` 的 `outcome_plan: ["transient_error", "success"]` 不变），运行后的 `status`、`collect`/`draft`/`review` 各自的状态以及 CLI 退出码分别是什么？

<details>
<summary>查看参考答案与解析</summary>

- 第 1 步：`collect` 第 1 次尝试遭遇 `transient_error`，退回 `pending`（`steps_used = 1`）。
- 第 2 步：`collect` 第 2 次尝试成功（`steps_used = 2`）。
- 第 3 步：`draft` 满足依赖开始执行并成功（`steps_used = 3`）。
- 第 4 轮循环开始时，`self.steps_used >= self.step_budget`（`3 >= 3`）命中全局预算闸门，循环立即终止，**`review` 保持 `pending` 未执行**。
- 最终报告 `"status": "budget_exhausted"`，CLI 退出码为 **`1`**（因为 `report["status"] != "succeeded"`）。

</details>

2. 如果你在 `a2a_cases.json` 中新增一条反例：在 `taskSnapshots[0]` 写入 `"id": "task-1", "contextId": "ctx-A"`，在 `taskSnapshots[1]` 写入 `"id": "task-1", "contextId": "ctx-B"`（同一个 Task ID 但 Context ID 漂移了），`validate_task_snapshots` 会放过还是拦截？为什么必须校验 `contextId` 不可变？

<details>
<summary>查看参考答案与解析</summary>

`validate_task_snapshots` 会**严格拦截**并报告 `taskSnapshots[1].contextId changed within one task snapshot sequence`。

- 在 A2A 协议中，`contextId` 标识任务归属的会话/上下文边界。如果允许同一 `taskId` 的后续快照漂移到另一个 `contextId`，跨会话重放攻击或流式多路复用错乱就会把 A 用户的任务更新注入到 B 用户的会话上下文里，造成严重的上下文串扰与信息越权泄露。

</details>

3. 动手设计思考：如果想把 `a2a_contract_validator.py` 扩展到验证 A2A v1.0 的 **Signed Agent Card** 与 **多租户策略**，你至少应该增加哪 3 条确定性校验规则？

<details>
<summary>查看参考答案与解析</summary>

1. **`signatures` 结构与加密校验**：检查 `card["signatures"]` 非空数组、每条签名包含 `protected`（Base64URL 解码后校验 `alg` 在非对称白名单如 `ES256`/`RS256` 中，严禁 `"alg": "none"`）与 `signature`，并基于 JCS 规范化载荷对照钉扎公钥（JWKS）验签。
2. **`tenant` 租户字段格式与白名单校验**：若开启多租户模式，要求 `supportedInterfaces[].tenant` 必须是非空合规标识符，且与调用方授权上下文中的目标租户严格一致。
3. **`raw` 载荷大小上限**：在 `validate_part` 对 `raw` Base64 解码前先检查编码长度上限（如不超过 1MB），防止超大恶意 Base64 载荷耗尽验证器内存。

</details>

## 参考资料

- 本课离线实战代码：
  - [collaboration_simulator.py](examples/multi_agent/collaboration_simulator.py)、[scenario.json](examples/multi_agent/scenario.json)、[test_collaboration_simulator.py](examples/multi_agent/test_collaboration_simulator.py)、[test_contract_and_cli.py](examples/multi_agent/test_contract_and_cli.py)
  - [a2a_contract_validator.py](examples/a2a/a2a_contract_validator.py)、[a2a_cases.json](examples/a2a/a2a_cases.json)、[test_a2a_contract_validator.py](examples/a2a/test_a2a_contract_validator.py)
- 推荐衔接课程：[[Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]]、[[评测体系/00-目录|Agent 评测体系与回归闭环]]
