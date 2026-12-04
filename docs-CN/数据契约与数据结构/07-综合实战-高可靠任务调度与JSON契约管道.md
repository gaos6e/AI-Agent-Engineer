---
title: "综合实战：高可靠任务调度与 JSON 契约管道"
tags:
  - AI-Agent-Engineer
  - capstone
  - json-schema
  - task-scheduler
  - dag
  - testing
difficulty: beginner
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 数据契约与数据结构/07-综合实战-高可靠任务调度与JSON契约管道.md
translation_route: en/data-contracts-and-structures/07-capstone-reliable-task-scheduler-and-json-contract-pipeline
translation_default_route: zh-CN/数据契约与数据结构/07-综合实战-高可靠任务调度与JSON契约管道
---

# 综合实战：高可靠任务调度与 JSON 契约管道

> [!abstract] 核心心智模型
> - **把前六课拼成一条真正的离线工程闭环**：从严格 UTF-8/JSON 解析、Draft 2020-12 Schema 与跨字段业务策略，到按行隔离的 JSONL 审计与基于堆 + Kahn 算法的 DAG 确定性任务调度。
> - **验证标准不是“正常输入能跑通”，而是“所有对抗性坏输入都被精准拦截且不泄密”**：重复键、BOM、`NaN`、深嵌套、词法浮点 `1.0`、未审批写工具、自依赖、环依赖、非 `str` 键和 `bool` 伪装 `int` 全部要有自动化回归测试守护。
> - **永远先构建“只校验、不执行”的 Dry-Run 边界**：本实战刻意让所有工具建议仅产出脱敏状态报告（`validated_not_executed` / `approval_required` / `rejected`），证明契约层与执行层彻底解耦。

## 实战场景与端到端架构

设想你正在为团队的第一个生产 Agent 搭建底层基础设施，需要交付两条独立可测的离线组件：

1. **JSON 契约管道（`json_contracts`）**：
   - 加载并三层验证 Agent 配置文件（[[数据契约与数据结构/examples/json_contracts/agent_config.json|agent_config.json]] 对照 [[数据契约与数据结构/examples/json_contracts/agent_config.schema.json|agent_config.schema.json]]）。
   - 流式扫描一批模型生成的 JSONL 工具调用建议（[[数据契约与数据结构/examples/json_contracts/tool_calls.jsonl|tool_calls.jsonl]] 对照 [[数据契约与数据结构/examples/json_contracts/tool_call.schema.json|tool_call.schema.json]]），拦截坏语法、Schema 违例、未知工具和重复 `request_id`，按安全策略分类为“已校验未执行”或“必须人工审批”，最后原子写出审计报告。
2. **依赖感知任务调度器（`task_scheduler`）**：
   - 接收一组带 `id`、`priority` 和 `depends_on` 的任务集合，严防缺字段、未知字段、重复键、`bool` 伪装 `int`、首尾空白、自依赖、悬空依赖和循环依赖，通过最小堆 + Kahn 拓扑排序输出 100% 确定性的执行顺序。

```mermaid
flowchart TB
    subgraph PipeA["套件 A：JSON 契约与审计管道"]
        Cfg["agent_config.json"] --> Strict1["strict_json.load_json_file"]
        Strict1 --> ValCfg["validate_agent_config（Draft 2020-12 + 词法整数 + 写审批策略）"]
        JSONL["tool_calls.jsonl"] --> Scan["strict_json.scan_json_lines（按行隔离错误）"]
        Scan --> ValTool["validate_tool_calls（Schema + 白名单 + 幂等去重）"]
        ValTool --> Atomic["write_json_lines_atomic（临时文件 + os.replace）"]
    end

    subgraph PipeB["套件 B：确定性 DAG 任务调度器"]
        Tasks["任务列表（id / priority / depends_on）"] --> Parse["parse_task（精确类型 + 严格字段集检查）"]
        Parse --> Graph["邻接表 + 入度计数"]
        Graph --> Heap["最小堆 (priority, task_id) + Kahn 拓扑推进"]
        Heap -->|"全部出堆"| Order["确定性执行序列"]
        Heap -->|"剩余节点 > 0"| Cycle["ScheduleInputError（列出全部被环阻塞节点）"]
    end
```

## 资产清单与源码走读

本实战全部基于仓库中已存在的离线代码资产，无需任何外部 API Key：

| 套件 | 文件 | 职责与核心看点 |
| --- | --- | --- |
| `json_contracts` | [[数据契约与数据结构/examples/json_contracts/strict_json.py\|strict_json.py]] | `JsonLimits`、`loads_strict`、迭代式 `_validate_tree`、`scan_json_lines`、`write_json_lines_atomic` |
| `json_contracts` | [[数据契约与数据结构/examples/json_contracts/validate_agent_config.py\|validate_agent_config.py]] | `ContractError`、`json_pointer`（RFC 6901）、词法整数检查、写工具强制 `requires_approval is True` |
| `json_contracts` | [[数据契约与数据结构/examples/json_contracts/validate_tool_calls.py\|validate_tool_calls.py]] | `TRUSTED_TOOL_POLICY`、脱敏报告、按行错误隔离、`seen_request_ids` 幂等去重 |
| `json_contracts` | [[数据契约与数据结构/examples/json_contracts/demo.py\|demo.py]] | 端到端串联配置校验 → JSONL 分类 → 临时目录原子回写与往返校验 |
| `json_contracts` | [[数据契约与数据结构/examples/json_contracts/test_strict_json.py\|test_strict_json.py]]、[[数据契约与数据结构/examples/json_contracts/test_agent_pipeline.py\|test_agent_pipeline.py]] | 覆盖 BOM、重复键、孤立代理项、`1e500`、超限字节/深度、写策略绕过与幂等重放的完整回归测试 |
| `task_scheduler` | [[数据契约与数据结构/examples/task_scheduler/task_scheduler.py\|task_scheduler.py]] | 零第三方依赖、精确 `type(x) is int` 拒收 `bool`、最小堆 + Kahn 算法与环阻塞诊断 |
| `task_scheduler` | [[数据契约与数据结构/examples/task_scheduler/test_task_scheduler.py\|test_task_scheduler.py]] | 覆盖空输入、重复任务、自依赖、菱形 DAG、平局决胜与多环阻塞的完整单元测试 |

### 走读重点：两个值得反复品味的边界防线

1. **为什么 `validate_tool_calls.py` 用 `_safe_request_id` 单独清洗要写进报告的 ID？**
   查看 [[数据契约与数据结构/examples/json_contracts/validate_tool_calls.py|validate_tool_calls.py]] 第 23–29 行：即使某行 JSON 因为缺少字段或参数错误而被 Schema 拒绝，审计报告仍希望带上 `request_id` 以便串联排查。但它绝不直接透传 `record.get("request_id")`，而是先用有界正则 `^req-[0-9]{4}$` 做 `.fullmatch()`——只有符合严格格式的 ID 才写入报告，防止攻击者在坏载荷的 `request_id` 字段里塞进 10 KB 垃圾或日志注入换行符！
2. **为什么 `task_scheduler.py` 连 `type(values) not in (list, tuple)` 和“自定义恶意 `Mapping`”都做了防御？**
   查看 [[数据契约与数据结构/examples/task_scheduler/task_scheduler.py|task_scheduler.py]] 第 32–55 行：它不盲目假设调用方传进来的就是普通 `list[dict]`——如果传入一次性生成器（第二次遍历为空）、键名重复的怪异 `Mapping`、或者 `priority=True`（`bool` 子类伪装 `int`），解析器会在建图之前就统一抛出可读的 `ScheduleInputError`。

## 分步实验操作

### 第 1 步：准备隔离环境并运行两套完整测试

**Bash (macOS / Linux):**

```bash
# 1. 运行零依赖的 task_scheduler 示例与单元测试
cd "content/example-resources/zh-CN/数据契约与数据结构/examples/task_scheduler"
python3 task_scheduler.py
python3 -m unittest test_task_scheduler.py -v

# 2. 为 json_contracts 创建虚拟环境并安装 jsonschema
cd "../json_contracts"
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt

# 3. 运行严格 JSON 与管道全套单元测试 + 端到端 Demo
python3 -m unittest test_strict_json.py test_agent_pipeline.py -v
python3 demo.py
```

**PowerShell (Windows):**

```powershell
# 1. 运行零依赖的 task_scheduler 示例与单元测试
Set-Location "content\example-resources\zh-CN\数据契约与数据结构\examples\task_scheduler"
python task_scheduler.py
python -m unittest test_task_scheduler.py -v

# 2. 为 json_contracts 创建虚拟环境并安装 jsonschema
Set-Location "..\json_contracts"
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt

# 3. 运行严格 JSON 与管道全套单元测试 + 端到端 Demo
python -m unittest test_strict_json.py test_agent_pipeline.py -v
python demo.py
```

成功运行后，你会看到：
- `task_scheduler.py` 输出确定性序列：`execution order: extract -> validate -> summarize -> review`，全部单测 `OK`。
- `demo.py` 验证配置通过、统计 `tool_calls.jsonl` 中各类记录状态（包含合法待执行、需人工审批与被拒绝坏行），完成临时目录原子写入与往返读回，并明确打印 `no tools executed`。

### 第 2 步：把两条管道“桥接”成一个真正的 Agent 计划校验器

在真实 Agent 中，规划器产出的任务计划 JSON 文件往往同时需要**两套防线**：先用 `strict_json` + JSON Schema 检查文件语法与资源配额，再交给 `task_scheduler.schedule()` 验证 DAG 无环与优先级调度。下面是一段可直接组合两套模块的桥接示例（可在本地练习目录中实验）：

```python
from __future__ import annotations

from pathlib import Path
from strict_json import JsonDataError, JsonLimits, load_json_file
from task_scheduler import ScheduleInputError, schedule


def validate_and_plan_workflow(plan_path: Path) -> list[str]:
    """组合第 1 层严格 JSON 限幅解析与第 3 层 DAG 拓扑调度。"""
    limits = JsonLimits(
        max_document_bytes=32_768,
        max_depth=8,
        max_container_items=200,
        max_total_values=2_000,
    )
    try:
        raw_plan = load_json_file(plan_path, limits=limits)
    except JsonDataError as err:
        raise RuntimeError(f"plan_parse_failed:{err.code}") from err

    if type(raw_plan) is not dict or "tasks" not in raw_plan:
        raise RuntimeError("plan_contract_failed:missing_tasks_root")

    allowed_root = {"plan_version", "tasks"}
    if set(raw_plan.keys()) != allowed_root or type(raw_plan["plan_version"]) is not int:
        raise RuntimeError("plan_contract_failed:invalid_root_envelope")

    try:
        return schedule(raw_plan["tasks"])
    except ScheduleInputError as err:
        raise RuntimeError(f"plan_dag_failed:{err}") from err
```

### 第 3 步：你的动手拓展挑战（验收标准）

在自己的分支或练习副本中完成以下三项增强，并为每一项补充自动化单元测试：

1. **增强 A（契约演进）**：在 `agent_config.schema.json` 与 `validate_agent_config.py` 中新增一个工具级别字段 `max_retries`（词法整数，范围 `0..5`），并在业务层强制规定：`mode == "write"` 且 `max_retries > 0` 时必须同时声明 `"idempotent": true`，否则以稳定错误码 `unsafe_write_retry` 拒绝。
2. **增强 B（Pydantic 边界迁移）**：参考第 2 课，用 Pydantic v2（`extra="forbid", strict=True, frozen=True`）为 `Task` 列表重写一层强类型解析器，对比它与手写 `parse_task` 的报错信息与测试覆盖差异。
3. **增强 C（并发波次与关键路径）**：给 `task_scheduler.py` 新增一个可选 `duration_ms: int` 字段（默认 `1`），计算 DAG 的**关键路径总耗时（Critical Path Duration）**，并在单元测试中验证菱形依赖图下并行波次耗时小于串行总耗时。

## 工程权衡与常见陷阱

| 实战决策 | 推荐基线 | 常见失误 |
| --- | --- | --- |
| 报错可观测性 vs 信息泄露 | 返回稳定 `code` + `pointer` + `keyword` + 经正则清洗的 `request_id` | 把整条 `result.value` 或异常堆栈原样写进 JSONL 报告 |
| 原子写入 vs 直接 `open(path, "w")` | 同目录创建临时文件并 `os.replace` | 直接覆盖目标文件，中途报错或杀进程后把旧的完好报告也毁了 |
| 单测只测 Happy Path vs 对抗矩阵 | 至少 60% 用例是负例（重复键、超限、环依赖、类型伪装、`None`/空串） | 只有 2 个正常样例通过就上线，线上第一天被异常载荷打崩 |
| 校验与执行解耦 | 校验函数纯无副作用，返回结构化决策；由独立执行器在审批后触发 | 在校验函数里顺手调用 `send_email()`，导致单测误发真实邮件 |

## 自测题

1. **在 `test_agent_pipeline.py` 的架构里，如果 `tool_calls.jsonl` 第 2 行包含重复键 `{"request_id":"req-0002","request_id":"req-0003",...}`，而第 3 行是一条完全合法的 `search_notes` 调用，整条管道应该怎样表现？**

<details>
<summary>查看参考答案与解析</summary>

`scan_json_lines` 会按物理行独立调用严格解析：第 2 行在 Layer 1 触发 `JsonDataError("duplicate_key")`，并被封装为 `JsonLineResult(line=2, error=...)`；`process_tool_call_file` 将其记录为 `{"line": 2, "status": "rejected", "code": "duplicate_key"}`（不透传任何脏载荷），然后 `continue` 继续处理第 3 行，最终第 3 行正常输出 `validated_not_executed`。坏行被彻底局部隔离，不污染其他记录，也不泄露原始输入。

</details>

2. **假设两个任务 `{"id": "task_b", "priority": 1, "depends_on": []}` 和 `{"id": "task_a", "priority": 1, "depends_on": []}` 同时就绪，但输入列表里 `task_b` 排在 `task_a` 前面。`task_scheduler.schedule()` 会先输出哪一个？为什么不能依赖输入列表顺序？**

<details>
<summary>查看参考答案与解析</summary>

会先输出 `task_a`！因为 `task_scheduler.py` 压入最小堆的键是 `(task.priority, task.task_id)`，同优先级下按 `task_id` 字典序比较，`("1", "task_a") < ("1", "task_b")`。不依赖输入列表顺序的原因是：上游任务集合可能来自字典、数据库查询或并行 LLM 规划结果，输入排列本身可能抖动；以 `(priority, task_id)` 为全序键能保证只要图结构相同，调度结果永远唯一、可缓存、可重放。

</details>

3. **在把 `json_contracts` 管道接入真实生产环境前的最后一次代码评审中，你发现有人把 `validate_agent_config.py` 里的 `type(config[field]) is not int` 改成了 `not isinstance(config[field], int)`。你应该如何指出这个改动引入的具体安全/契约退化？**

<details>
<summary>查看参考答案与解析</summary>

在 Python 中 `bool` 是 `int` 的子类，因此 `isinstance(True, int)` 为 `True`、`isinstance(False, int)` 也为 `True`！改动后，一旦配置文件里出现 `"max_steps": true` 或 `"timeout_seconds": true`（虽然 Schema 的 `"type": "integer"` 在 `jsonschema` 中会拦住 `bool`，但如果单独调用业务检查函数或未来 Schema 放宽时），`isinstance` 将完全失效并把布尔值静默当成整数 `1` 或 `0` 使用。坚持使用 `type(value) is int` 才能同时拦截 `float`（如 `1.0`）和 `bool`（如 `True`），保证纵深防御。

</details>

## 参考资料

- [课程配套代码：`json_contracts` 测试集](https://json-schema.org/draft/2020-12/schema) — JSON Schema Draft 2020-12 元规范（本地对照 [[数据契约与数据结构/examples/json_contracts/agent_config.schema.json|agent_config.schema.json]] 与 [[数据契约与数据结构/examples/json_contracts/tool_call.schema.json|tool_call.schema.json]]）。
- [Python `unittest` Official Documentation](https://docs.python.org/3/library/unittest.html) — 标准库单元测试组织与断言参考。
- [Python `os.replace` Atomic Rename Semantics](https://docs.python.org/3/library/os.html#os.replace) — 跨平台同文件系统原子替换保证说明。
- 下一步课程入口：[[API与系统工程/00-目录|API 与系统工程基础]]、[[数据工程与文档解析/00-目录|数据工程与文档解析]]、[[Tool Calling/00-目录|Tool Calling 与 ACI 工具设计]]。
