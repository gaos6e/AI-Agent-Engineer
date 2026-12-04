---
title: "JSON 严格解析与 JSON Schema 数据契约"
tags:
  - AI-Agent-Engineer
  - json
  - json-schema
  - data-contracts
  - rfc-8259
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 数据契约与数据结构/01-JSON严格解析与JSON-Schema数据契约.md
translation_route: en/data-contracts-and-structures/01-strict-json-parsing-and-json-schema-contracts
translation_default_route: zh-CN/数据契约与数据结构/01-JSON严格解析与JSON-Schema数据契约
---

# JSON 严格解析与 JSON Schema 数据契约

> [!abstract] 核心心智模型
> - **默认 `json.loads()` 不是安全边界**：Python 标准库出于历史兼容性默认接受 `NaN`/`Infinity`、静默覆盖重复键、且对嵌套深度和字符串体积缺少显式配额；直接把它放在 LLM 或外部输入入口会埋下静默数据损坏与 DoS 风险。
> - **契约必须分成三层验证**：第 1 层是“安全语法与资源限幅（Syntax & Limits）”，第 2 层是“声明式结构校验（JSON Schema Draft 2020-12）”，第 3 层是“跨字段业务不变量（Domain Invariants）”。
> - **报错信息本身也是安全边界**：对外日志与返回给模型的纠错反馈只暴露稳定错误码和 RFC 6901 JSON Pointer（如 `/tools/0/requires_approval`），绝不原样回显可能包含密钥或 PII 的原始载荷。

## 为什么朴素的 `json.loads()` 在 Agent 生产环境频频翻车

假设你在做一个企业工单 Agent。模型输出一段工具调用参数，你写了一行看似标准的代码：

```python
payload = json.loads(model_output)
```

这段代码在本地单元测试里百战百胜，但在真实线上流量里至少有五种隐蔽死法：

1. **重复键走私（Duplicate Key Smuggling）**：模型（或经过提示注入诱导的模型）输出 `{"tool": "read_doc", "requires_approval": true, "requires_approval": false}`。RFC 8259 仅建议键名唯一但未强制拒绝；Go、Java、Python 对重复键的“先胜还是后胜”实现并不一致。如果安全网关按第一个键放行、下游 Python 执行器按最后一个键覆盖，权限校验就被直接绕过。
2. **非标准数字字面量**：Python `json.loads('{"score": NaN}')` 默认成功返回 `float('nan')`。当你把结果重新序列化或传给 PostgreSQL `jsonb`、JavaScript `JSON.parse()` 或 Go `encoding/json` 时，全链路瞬间炸裂——因为 RFC 8259 根本不允许 `NaN`、`Infinity`、`-Infinity`。
3. **资源耗尽型载荷（Parsing DoS）**：外部 Webhook 或长上下文检索吐出一个 50 MB 的单行 JSON，或者嵌套 2,000 层的 `[[[[...]]]]`，或者包含一个 10 万位超长整数（触发 Python 整数转十进制的二次方开销，虽然 Python 3.11+ 有 `int_max_str_digits` 默认 4,300 保护，但仍应在边界提前用显式配额截断）。
4. **“整数”在 JSON Schema 与 Python 间的语义落差**：在 JSON Schema 规范中，`1.0` 在数学上等于整数，因此通过 `"type": "integer"` 校验；但很多配置文件、版本号或 ID 契约要求**词法整数**（`1` 而非 `1.0`），否则下游强类型反序列化（如 Rust `serde` 的 `u32`）会直接报错。
5. **批量 JSONL 里的“一颗老鼠屎”**：评测记录、工具调用日志或微调数据通常用 JSON Lines（`.jsonl`）存储。如果用 `json.loads` 一次性把整个文件读进内存，只要第 842 行被截断，整批任务全军覆没，且很难定位究竟是哪一行出了什么错。

## 三层契约防线架构

把“解析、结构、业务”混写在一堆 `if/else` 里是维护噩梦。生产级数据边界应当严格分层，每一层只回答一个清晰的问题：

```mermaid
flowchart LR
    Raw["不可信字节流 / LLM 输出"] --> L1["第 1 层：严格解析与资源限幅"]
    L1 -->|"BOM / 重复键 / NaN / 超限"| E1["JsonDataError（脱敏错误码 + 行列号）"]
    L1 -->|"纯净 Python 值"| L2["第 2 层：JSON Schema Draft 2020-12"]
    L2 -->|"缺字段 / 类型错 / 未知字段"| E2["ContractError（schema_validation + JSON Pointer）"]
    L2 -->|"结构合规对象"| L3["第 3 层：领域不变量与策略检查"]
    L3 -->|"词法非整数 / 写工具未审批 / 重复 ID"| E3["ContractError（业务错误码 + JSON Pointer）"]
    L3 -->|"可信契约数据"| Exec["执行层 / 审批队列 / 持久化"]
```

这三层各司其职：

| 层级 | 负责拦截什么 | 不适合做什么 | 典型工具 |
| --- | --- | --- | --- |
| 第 1 层：严格解析层 | UTF-8 合法性、禁用 BOM、总字节数、嵌套深度、重复键、`NaN`/`Infinity`、孤立代理项（Unpaired Surrogates） | 业务字段语义、跨字段关系 | 自定义包装的 `json.loads`（如本课 [[数据契约与数据结构/examples/json_contracts/strict_json.py\|strict_json.py]]） |
| 第 2 层：JSON Schema 层 | 字段必填、类型、枚举、数值范围、正则模式、禁用未知字段（`additionalProperties: false`）、条件分支（`if/then`） | 查数据库唯一性、验证外部权限表、词法整数 `1` vs `1.0` | `jsonschema` (`Draft202012Validator`) |
| 第 3 层：领域不变量层 | 跨数组元素唯一性（如工具名不重复）、安全策略耦合（如 `mode == "write"` 必须 `requires_approval is True`）、幂等键去重 | 重复手写基础类型与字段存在性检查 | 领域校验函数 / 策略引擎 |

## 动手实践：Before vs After 严格解析与三层校验

先看一段线上常见的“裸奔”代码（Before）：

```python
import json

# Before: 任何不可信输出都能轻松击穿这段边界
def parse_tool_payload_naive(raw_text: str) -> dict:
    data = json.loads(raw_text)  # 允许 NaN、静默覆盖重复键、无大小与深度限制
    if data.get("tool") == "send_email":
        # 如果模型把 requires_approval 传成字符串 "false" 或多塞了未声明字段，完全没察觉
        return data
    return data
```

现在来看遵循三层防线的生产写法（After）。以下逻辑与本课配套的 [[数据契约与数据结构/examples/json_contracts/strict_json.py|strict_json.py]] 和 [[数据契约与数据结构/examples/json_contracts/validate_agent_config.py|validate_agent_config.py]] 完全一致：

```python
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class JsonLimits:
    max_document_bytes: int = 65_536
    max_depth: int = 24
    max_container_items: int = 1_000
    max_total_values: int = 10_000
    max_string_chars: int = 16_384
    max_number_chars: int = 100


class JsonDataError(ValueError):
    """脱敏解析错误：只暴露错误码与位置，绝不嵌入原始载荷。"""

    def __init__(self, code: str, message: str, *, line: int | None = None, column: int | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.line = line
        self.column = column


def _reject_constant(_: str) -> None:
    raise JsonDataError("non_finite_number", "forbidden non-standard numeric literal")


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in obj:
            raise JsonDataError("duplicate_key", "object contains duplicate member name")
        obj[key] = value
    return obj


def _parse_int(token: str, max_chars: int) -> int:
    digits = token[1:] if token.startswith("-") else token
    if len(digits) > max_chars:
        raise JsonDataError("number_too_long", "integer token exceeds limit")
    return int(token)


def _parse_float(token: str, max_chars: int) -> float:
    if len(token) > max_chars:
        raise JsonDataError("number_too_long", "float token exceeds limit")
    val = float(token)
    if not math.isfinite(val):
        raise JsonDataError("non_finite_number", "float overflows to infinity")
    return val


def _validate_tree(value: Any, limits: JsonLimits) -> None:
    """用显式栈做迭代遍历，彻底避免 Python 递归栈溢出。"""
    stack: list[tuple[Any, int]] = [(value, 1)]
    total = 0
    while stack:
        current, depth = stack.pop()
        total += 1
        if total > limits.max_total_values:
            raise JsonDataError("resource_limit", "too many JSON values")
        if depth > limits.max_depth:
            raise JsonDataError("resource_limit", "nesting depth exceeds limit")

        if isinstance(current, str):
            if len(current) > limits.max_string_chars:
                raise JsonDataError("resource_limit", "string length exceeds limit")
            if any(0xD800 <= ord(ch) <= 0xDFFF for ch in current):
                raise JsonDataError("invalid_unicode", "unpaired UTF-16 surrogate")
        elif isinstance(current, list):
            if len(current) > limits.max_container_items:
                raise JsonDataError("resource_limit", "array exceeds item limit")
            stack.extend((item, depth + 1) for item in current)
        elif isinstance(current, dict):
            if len(current) > limits.max_container_items:
                raise JsonDataError("resource_limit", "object exceeds member limit")
            for k, v in current.items():
                if len(k) > limits.max_string_chars:
                    raise JsonDataError("resource_limit", "object key exceeds length limit")
                stack.append((v, depth + 1))


def loads_strict(text: str, *, limits: JsonLimits = JsonLimits()) -> Any:
    encoded = text.encode("utf-8", errors="strict")
    if len(encoded) > limits.max_document_bytes:
        raise JsonDataError("resource_limit", "document exceeds byte limit")
    if encoded.startswith(b"\xef\xbb\xbf"):
        raise JsonDataError("bom_forbidden", "UTF-8 BOM is forbidden")

    try:
        parsed = json.loads(
            text,
            object_pairs_hook=_unique_object,
            parse_constant=_reject_constant,
            parse_int=lambda tok: _parse_int(tok, limits.max_number_chars),
            parse_float=lambda tok: _parse_float(tok, limits.max_number_chars),
        )
    except json.JSONDecodeError as err:
        raise JsonDataError("invalid_json", "invalid JSON syntax", line=err.lineno, column=err.colno) from err
    except RecursionError as err:
        raise JsonDataError("resource_limit", "nesting exceeds parser limit") from err

    _validate_tree(parsed, limits)
    return parsed
```

注意这里面三个极其老道的工程细节：

1. **为什么用显式 `stack` 而不是递归校验深度？** 攻击者只需构造 1,500 层嵌套数组就能打爆默认递归深度；先用 `except RecursionError` 接住底层解码器，再在校验树时用迭代栈检查 `limits.max_depth`，保证无论输入多深都只会返回统一的 `JsonDataError("resource_limit")`。
2. **为什么连 `float("1e500")` 也要检查 `math.isfinite`？** 即使拒绝了 `Infinity` 字面量，标准 JSON 里合法的数字 `1e500` 在 IEEE 754 双精度浮点下依然会静默溢出成 `inf`！在 `_parse_float` 中显式校验 `math.isfinite(val)` 才能堵住这个漏洞。
3. **为什么检查 `0xD800 <= ord(ch) <= 0xDFFF`？** JSON 字符串允许通过 `\uD800` 写出孤立的 UTF-16 代理码位（Unpaired Surrogate），Python 字符串内部能存下它，但后续一旦写文件、发 HTTP 或落库 UTF-8 就会直接崩溃。

### 设计严谨的 JSON Schema Draft 2020-12

第 2 层使用声明式 JSON Schema。对比一个“玩具 Schema”与“生产 Schema”，差别集中在四个关键词：`$schema`、`additionalProperties: false`、显式 `required` 与明确的有界约束（`minLength`/`maxLength`/`minimum`/`maximum`/`pattern`）。看一个 Agent 工具调用契约示例（对应 [[数据契约与数据结构/examples/json_contracts/tool_call.schema.json|tool_call.schema.json]] 的设计理念）：

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "ToolCallSuggestion",
  "type": "object",
  "additionalProperties": false,
  "required": ["request_id", "tool", "arguments"],
  "properties": {
    "request_id": {
      "type": "string",
      "pattern": "^req-[0-9]{4}$"
    },
    "tool": {
      "type": "string",
      "enum": ["search_notes", "send_email"]
    },
    "arguments": {
      "type": "object"
    }
  },
  "allOf": [
    {
      "if": {
        "properties": { "tool": { "const": "search_notes" } }
      },
      "then": {
        "properties": {
          "arguments": {
            "type": "object",
            "additionalProperties": false,
            "required": ["query"],
            "properties": {
              "query": { "type": "string", "minLength": 1, "maxLength": 200 },
              "top_k": { "type": "integer", "minimum": 1, "maximum": 20 }
            }
          }
        }
      }
    }
  ]
}
```

> [!tip] 为什么要对校验错误排序并转成 RFC 6901 JSON Pointer？
> `Draft202012Validator.iter_errors(instance)` 返回多个错误时，顺序可能随字典或关键字遍历而变化。像 [[数据契约与数据结构/examples/json_contracts/validate_agent_config.py|validate_agent_config.py]] 中那样按 `(absolute_path, validator)` 确定性排序，再把路径编码成 `/tools/0/requires_approval`（注意 `~` 转义为 `~0`，`/` 转义为 `~1`），就能让自动化测试、告警聚合和给模型的自我修复提示都保持 100% 确定性。

### 立刻跑通本课离线示例

进入课程配套示例目录，体验严格 JSON 解析与配置/工具契约验证：

**Bash (macOS / Linux):**

```bash
cd "content/example-resources/zh-CN/数据契约与数据结构/examples/json_contracts"
python3 -m unittest test_strict_json.py -v
python3 demo.py
```

**PowerShell (Windows):**

```powershell
Set-Location "content\example-resources\zh-CN\数据契约与数据结构\examples\json_contracts"
python -m unittest test_strict_json.py -v
python demo.py
```

（若 `demo.py` 提示缺少 `jsonschema`，在隔离虚拟环境中执行 `python -m pip install -r requirements.txt` 后再运行。）

## 工程权衡与常见陷阱

| 设计选项 | 适用场景 | 潜在代价与陷阱 |
| --- | --- | --- |
| `additionalProperties: false`（默认拒绝未知字段） | Agent 工具调用参数、安全策略配置、写操作指令 | 上游 API 新增可选字段时会立刻报错；需配合显式 `schema_version` 演进 |
| 允许未知字段（前向兼容） | 只读遥测日志、第三方 Webhook 事件归档 | 模型拼错可选参数名（如把 `max_tokens` 写成 `max_token`）会被静默忽略，酿成难以察觉的逻辑漂移 |
| JSON Schema 校验 vs 手写 `if` 校验 | 跨语言契约（Python/TS/Go 共享）、直接交给 LLM Structured Outputs API | JSON Schema 表达复杂跨字段不变量（如“数组中 `name` 唯一”）较为笨拙，应交给第 3 层代码 |
| JSONL 逐行扫描 + 原子写入（写临时文件再 `os.replace`） | 评测日志、批量工具调用审计、离线数据流 | 必须限制单行字节数、总行数与总字节数，并保证每行独立捕获错误而不中断后续有效行 |

**真实排障教训：别把 `bool` 当 `int`！**
在 Python 里 `isinstance(True, int)` 返回 `True`！如果你在业务层手写校验 `isinstance(config["max_steps"], int)`，攻击者或抽风的模型传入 `{"max_steps": true}` 会被默默当成 `1` 放行。这就是为什么 [[数据契约与数据结构/examples/json_contracts/validate_agent_config.py|validate_agent_config.py]] 与 [[数据契约与数据结构/examples/task_scheduler/task_scheduler.py|task_scheduler.py]] 全部坚持使用精确类型判断 `type(value) is int`，而不是宽泛的 `isinstance(value, int)`。

## 自测题

1. **为什么 RFC 8259 兼容的网关收到 `{"role": "user", "role": "admin"}` 时必须直接拒绝，而不是依赖“最后一个键覆盖”？**

<details>
<summary>查看参考答案与解析</summary>

RFC 8259 第 4 节指出对象成员名“应该（SHOULD）”唯一，但未强制规定重复键的解析行为。结果不同语言和库实现完全分叉：Python `json.loads` 与 JS `JSON.parse` 默认后值覆盖前值，部分流式解析器或安全 WAF 规则只检查首次出现的键，甚至某些库会保留列表。只要请求链路中存在两种不同的 JSON 解析器（例如 API 网关用 Go/Nginx/Rust，Agent 执行层用 Python），重复键就会引发经典解析差异漏洞（Parser Differential）。通过 `object_pairs_hook` 在第 1 层直接以 `duplicate_key` 拒收，是唯一跨语言一致的安全做法。

</details>

2. **假设 JSON Schema 中声明 `"max_steps": {"type": "integer", "minimum": 1}`，为什么模型输出 `{"max_steps": 5.0}` 依然能通过 `Draft202012Validator`？如果你必须拒绝 `5.0`，应该在哪一层拦截？**

<details>
<summary>查看参考答案与解析</summary>

JSON Schema 规范定义的数据模型是数学意义上的数字而非词法表示：任何小数部分为零的数（如 `5.0`、`1e2`）在 JSON Schema 中都属于 `integer` 类型，因此 `Draft202012Validator` 判定它合法。如果你的文件格式或下游强类型服务（如 Rust/Go/Java 的整型反序列化器）严格要求词法整数，就必须在第 3 层领域校验中检查 Python 解码后的精确类型 `type(config["max_steps"]) is int`——因为 Python `json.loads` 会把 `5` 解码为 `int`，把 `5.0` 解码为 `float`。

</details>

3. **为什么 `JsonDataError` 和 `ContractError` 禁止把触发失败的原始 JSON 字符串拼进异常消息？如果排障时需要定位问题，该记录什么？**

<details>
<summary>查看参考答案与解析</summary>

不可信输入或工具参数中经常携带 API Key、OAuth Token、用户手机号或医疗/财务隐私字段。一旦原始载荷被拼入异常字符串，它就会顺着 traceback 流入集中式日志平台、监控告警、甚至被原样塞回 LLM 上下文造成二次泄露或提示注入放大。正确的做法是只输出脱敏后的结构化诊断信息：**稳定错误码**（如 `schema_validation`、`duplicate_key`）、**位置信息**（行列号或 RFC 6901 JSON Pointer 如 `/tools/1/name`）、**触发的 Schema 关键字**（如 `additionalProperties`）以及脱敏且经格式校验的 `request_id`。

</details>

4. **在处理包含 500 条工具调用建议的 JSONL 文件时，为什么推荐“先按行隔离报错，再通过原子替换写报告”，而不是发现第 3 行语法错误就直接抛异常退出？**

<details>
<summary>查看参考答案与解析</summary>

在批量评测、离线重放和异步审计管道中，单条损坏记录不应阻断其余 499 条合法记录的分类与统计；按行隔离可以产出完整的状态汇总（如 `validated_not_executed`、`approval_required`、`rejected`）并精确指向坏行号。而在写回结果文件时，采用“同目录创建临时文件 → 完整写入并 `flush/fsync` → `os.replace` 原子覆盖目标路径”可以确保进程中途崩溃或断电时，磁盘上不会留下半截损坏的 JSONL 文件。

</details>

## 参考资料

- [RFC 8259: The JavaScript Object Notation (JSON) Data Interchange Format](https://datatracker.ietf.org/doc/html/rfc8259) — JSON 语法规范、互操作性限制与重复键警告。
- [RFC 6901: JavaScript Object Notation (JSON) Pointer](https://datatracker.ietf.org/doc/html/rfc6901) — 精确定位 JSON 文档节点的标准路径格式。
- [JSON Schema 2020-12 Core & Validation Specification](https://json-schema.org/draft/2020-12/json-schema-validation) — 现代 JSON Schema 校验关键字与类型语义。
- [Python `json` Standard Library Documentation](https://docs.python.org/3/library/json.html) — `object_pairs_hook`、`parse_constant` 与标准库扩展行为说明。
- [JSON Lines Format Specification](https://jsonlines.org/) — 流式每行一条 JSON 记录的约定。
