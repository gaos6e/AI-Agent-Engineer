---
title: "Pydantic 与运行时边界校验"
tags:
  - AI-Agent-Engineer
  - pydantic
  - data-contracts
  - type-safety
  - python
difficulty: beginner
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 数据契约与数据结构/02-Pydantic与运行时边界校验.md
translation_route: en/data-contracts-and-structures/02-pydantic-and-runtime-boundary-validation
translation_default_route: zh-CN/数据契约与数据结构/02-Pydantic与运行时边界校验
---

# Pydantic 与运行时边界校验

> [!abstract] 核心心智模型
> - **Python 类型注解在运行时默认是“空气”**：`def run(top_k: int)` 不会阻止调用方或 LLM 塞进来一个 `"5"` 或 `None`；真正挡住脏数据的是系统边界处的运行时校验器（Pydantic v2 / Rust `pydantic-core`）。
> - **宽容强转（Lax Mode）是隐蔽 Bug 制造机**：在默认模式下，Pydantic 会把 `"false"` 转成 `False`、把 `1.0` 转成 `1`、甚至把 `"123"` 转成 `123`；对资金、权限和工具参数必须显式开启 `strict=True` 与 `extra="forbid"`。
> - **一份模型同时驱动三件事**：运行时反序列化校验、自动导出 JSON Schema 喂给 LLM Structured Outputs API、以及不可变（`frozen=True`）的内部领域对象——彻底消除“Prompt 里的 Schema 和代码里的字典键漂移”。

## 问题与直觉：为什么静态类型检查挡不住 LLM 漂移

很多从 Java / Go / TypeScript 转来写 Python Agent 的工程师，第一次踩大坑往往是因为误以为 `mypy` 或 `pyright` 已经保护了程序：

```python
from dataclasses import dataclass

@dataclass
class RefundRequest:
    order_id: str
    amount_cents: int
    approved: bool

# 静态检查器完全看不到运行时从 LLM 返回的 JSON 字典
raw_from_llm = {"order_id": "ORD-991", "amount_cents": "5000", "approved": "false"}
req = RefundRequest(**raw_from_llm)
if req.approved:  # 字符串 "false" 在 Python 中布尔值为 True！资金直接退了出去！
    issue_refund(req.order_id, req.amount_cents)
```

上面这个真实事故在生产环境屡见不鲜：非空字符串 `"false"` 在 Python 里永远是 Truthy！`dataclass` 默认只做属性赋值，完全不检查类型。就算你手写了一堆 `isinstance` 校验，很快又会遇到第二个痛点：**你在 Python 里维护一套字典解析逻辑，在 Prompt 或 OpenAI/Anthropic/Gemini 的 `tools` 参数里又手写一份 JSON Schema**。三周后有人改了一个字段名，两份定义立刻漂移。

**Pydantic v2**（底层由 Rust 编写的 `pydantic-core` 驱动）解决的正是“边界解析、运行时强校验、JSON Schema 单一事实来源（Single Source of Truth）”三位一体的问题。

## 架构与机制：边界校验与“严格解析 → 不可变核心”

优秀的 Agent 架构遵循 **Parse, Don't Validate（解析而非零散校验）** 原则：把所有不可信输入挡在最外层边界，一旦通过 Pydantic 边界模型，内部核心代码拿到的就是不可变、类型完备的领域对象，再也不用到处写防御性的 `if data.get("x") is not None:`。

```mermaid
flowchart LR
    Input["不可信输入（LLM 输出 / HTTP Body / 配置文件）"] --> Strict["Layer 1: strict_json / model_validate_json"]
    Strict --> Boundary["Layer 2: Pydantic v2 边界模型（extra='forbid', strict=True, frozen=True）"]
    Boundary -->|"ValidationError（字段路径 + 稳定类型码）"| Repair["脱敏错误摘要 -> 拒绝 / 受控重试"]
    Boundary -->|"不可变领域对象"| Core["内部核心逻辑（无防御性 dict.get 噪音）"]
    Boundary -. "model_json_schema()" .-> LLM["LLM Structured Outputs / Tool Schema"]
```

### 深入理解 Pydantic v2 的三个关键机制

1. **Lax（宽松）vs Strict（严格）模式**：
   - Lax 模式允许 `"42"` → `42`、`"true"` → `True`、`3.0` → `3`。这在解析环境变量或 HTML 表单时很方便，但放在 LLM 工具调用边界极其危险：如果模型把浮点数 `12.0` 或字符串 `"yes"` 填进整数字段，强转掩盖了模型的提示漂移。
   - 生产实践通常是**全局默认严格，或针对高风险字段（ID、金额、布尔权限）使用 `StrictBool`、`StrictInt`、`StrictStr` 或 `ConfigDict(strict=True)`**。
2. **判别联合类型（Discriminated Union）**：
   - Agent 每一步决策往往是“多选一”的动作：要么调用搜索工具，要么请求人工审批，要么返回最终答案。如果直接写 `SearchAction | ApproveAction | FinalAnswer`，Pydantic 必须逐个试错所有分支，既慢又会吐出令人抓狂的联合错误列表。
   - 加上 `Annotated[SearchAction | ApproveAction | FinalAnswer, Field(discriminator="kind")]`，`pydantic-core` 会先做一次 $O(1)$ 哈希查表直奔对应分支，报错精准指向该分支里出错的具体字段，同时导出的 JSON Schema 也会自动带上清晰的 `discriminator` 或分支约束。
3. **`model_validate_json` 相比 `json.loads` + `model_validate` 的优势**：
   - `model_validate_json(raw_str)` 直接在 Rust 层的 `jiter` 解析器中把 JSON 文本一次性解析为校验后的模型对象，不仅省掉了中间 Python `dict` 的分配开销（吞吐通常快 2–5 倍），而且在严格模式下能准确区分 JSON 字符串 `"123"` 与 JSON 数字 `123`、并严格处理 `date`/`UUID` 等在 JSON 里本就是字符串表示的类型。
   - **安全注意**：`pydantic-core` 底层解析器默认允许重复键覆盖（last-key-wins），且默认未强制开启你自定义的字节上限；因此对高安全边界（例如不受信任外部 Webhook 或对抗性工具参数），先用第 1 课的 `strict_json.loads_strict` 做字节/深度/重复键拦截，再把纯净字典送入 `Model.model_validate(data, strict=True)` 是最稳妥的纵深防御组合！

## 工程实践：Before vs After 代码对比

### Before：脆弱的手工字典校验 + 易漂移 Schema

```python
# Before: 手工判断 + 手写 JSON Schema + 允许未知字段 + bool/int 混淆
def parse_agent_action_naive(raw: dict) -> dict:
    kind = raw.get("kind")
    if kind == "search":
        q = raw.get("query")
        if not q:
            raise ValueError("missing query")
        # 忘记检查 top_k 是否是 bool，也忘记拒绝未知字段
        return {"kind": "search", "query": q, "top_k": raw.get("top_k", 5)}
    raise ValueError(f"unknown action: {raw}")  # 危险：直接把原始载荷打进了异常！
```

### After：Pydantic v2 严格判别联合 + 跨字段不变量 + Schema 导出

```python
from __future__ import annotations

import json
from typing import Annotated, Literal
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    TypeAdapter,
    ValidationError,
    field_validator,
    model_validator,
)


class StrictModel(BaseModel):
    """全项目统一边界基类：禁止未知字段、启用严格类型、产出不可变实例。"""

    model_config = ConfigDict(
        extra="forbid",
        strict=True,
        frozen=True,
        str_strip_whitespace=True,
    )


class SearchToolAction(StrictModel):
    kind: Literal["search_notes"]
    query: str = Field(min_length=1, max_length=200, description="用于检索的关键词或问题")
    top_k: int = Field(default=5, ge=1, le=20, description="返回片段上限")


class SendEmailAction(StrictModel):
    kind: Literal["send_email"]
    recipient: str = Field(pattern=r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$")
    subject: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=4_000)
    requires_approval: bool

    @field_validator("recipient")
    @classmethod
    def restrict_corporate_domain(cls, value: str) -> str:
        # 领域白名单：防止提示注入诱导 Agent 向外部未知邮箱外泄数据
        if not value.lower().endswith("@example.com"):
            raise ValueError("recipient domain is outside allowlist")
        return value.lower()

    @model_validator(mode="after")
    def enforce_write_approval(self) -> SendEmailAction:
        # 跨字段安全不变量：写操作强制要求人工审批
        if not self.requires_approval:
            raise ValueError("send_email must have requires_approval=True")
        return self


class FinalAnswerAction(StrictModel):
    kind: Literal["final_answer"]
    answer: str = Field(min_length=1, max_length=8_000)
    citations: tuple[str, ...] = Field(default=(), max_length=20)


AgentAction = Annotated[
    SearchToolAction | SendEmailAction | FinalAnswerAction,
    Field(discriminator="kind"),
]

ACTION_ADAPTER = TypeAdapter(AgentAction)


def parse_agent_action(raw_payload: dict) -> AgentAction:
    """将已过 Layer 1 严格解析的字典收敛为不可变领域动作对象。"""
    return ACTION_ADAPTER.validate_python(raw_payload)


def format_safe_validation_errors(exc: ValidationError) -> list[dict[str, str]]:
    """脱敏格式化校验错误，只保留路径与错误类型，绝不泄露用户输入值。"""
    safe_errors: list[dict[str, str]] = []
    for err in exc.errors(include_url=False, include_input=False):
        pointer = "/" + "/".join(str(part) for part in err["loc"]) if err["loc"] else ""
        safe_errors.append({
            "pointer": pointer,
            "type": err["type"],
            "msg": err["msg"],
        })
    return safe_errors


if __name__ == "__main__":
    # 1. 导出给 LLM Structured Outputs / Tool Calling 的单一事实 Schema
    schema = ACTION_ADAPTER.json_schema()
    print("Schema title keys:", list(schema.keys()))

    # 2. 合法载荷
    ok = parse_agent_action({"kind": "search_notes", "query": "  RAG rerank  ", "top_k": 8})
    print("Parsed:", ok)

    # 3. 捕获严格模式下的脏数据（bool 伪装 int、未声明字段、跳过审批）
    bad_payload = {
        "kind": "send_email",
        "recipient": "ops@example.com",
        "subject": "Status",
        "body": "Done",
        "requires_approval": False,
    }
    try:
        parse_agent_action(bad_payload)
    except ValidationError as err:
        print("Redacted errors:", json.dumps(format_safe_validation_errors(err), ensure_ascii=False))
```

重点观察 `exc.errors(include_url=False, include_input=False)`！这是 Pydantic v2 的隐藏宝藏参数：默认情况下 `exc.errors()` 会把出错的 `input` 原始值带在字典里，如果这个字段是用户令牌或私密正文，日志里就会直接泄密；传入 `include_input=False` 立刻在框架层切断泄密路径。

### 与 LLM Structured Outputs 的 Schema 兼容陷阱

很多工程师把 `MyModel.model_json_schema()` 直接传给大模型 API 的结构化输出参数（例如 OpenAI `response_format` strict mode），结果立刻收到 HTTP 400。常见原因有三个：

1. **缺少 `additionalProperties: false`**：Pydantic 只有在模型配置 `extra="forbid"` 时才会自动输出 `"additionalProperties": false`。
2. **可选字段带默认值**：部分 provider 的受约束解码器要求所有属性全部出现在 `required` 中，可选字段必须写成 `type: ["string", "null"]` 而不依赖省略键。
3. **复杂正则与递归 `$ref`**：大多数结构化解码引擎只支持有限正则子集，不支持反向引用或前瞻断言（Lookahead），且对深层递归 Schema 有限制。

**验证与本地运行命令：**

**Bash (macOS / Linux):**

```bash
python3 -m venv .venv && source .venv/bin/activate
python3 -m pip install "pydantic>=2.9,<3"
python3 -c "import pydantic; print(pydantic.__version__)"
```

**PowerShell (Windows):**

```powershell
python -m venv .venv; .\.venv\Scripts\Activate.ps1
python -m pip install "pydantic>=2.9,<3"
python -c "import pydantic; print(pydantic.__version__)"
```

> [!info] 动态版本边界
> 本节以 Pydantic v2（`>=2.9`）的 `ConfigDict`、`TypeAdapter` 与 `errors(include_input=False)` 行为为基线（核对日期 2026-12-04）。不同大模型提供商对 Structured Outputs 的 JSON Schema 子集支持仍在快速演进，接入前务必查看对应厂商最新文档并在 [[LLM API集成/00-目录|LLM API 集成]] 中运行契约探测。

## 工程权衡与常见陷阱

| 维度 | `dataclass`（标准库） | `TypedDict` | Pydantic v2 `BaseModel` |
| --- | --- | --- | --- |
| 运行时类型校验 | 无（仅赋值） | 无（纯静态注解） | 完整 Rust 引擎校验 |
| 导出 JSON Schema | 需第三方库 | 需 `TypeAdapter` 包装 | 原生 `.model_json_schema()` |
| 构造性能开销 | 极低 | 零（普通 `dict`） | 低（微秒级），但热循环内每秒百万次构造仍应避开 |
| 适用位置 | 内部已可信模块间传参 | 极轻量的内部字典结构提示 | **所有外部/LLM/配置/RPC 边界** |

**三个高频踩坑点：**

1. **在 `model_validator` 里做网络 I/O 或数据库查询**：校验器应该是**纯函数、确定性、无副作用**的。把查库或调用外部鉴权 API 塞进 Pydantic 验证器会让反序列化出现不可预测的超时，并彻底毁掉单元测试隔离性。外部策略检查应留在验证通过后的服务层。
2. **混用 `strict=True` 与 `str_strip_whitespace=True` 的顺序认知偏差**：在 Pydantic v2 中，对 `str` 字段的 `str_strip_whitespace` 依然会在严格字符串检查通过后生效，但如果你把 `int` 传成 `" 42 "`，严格模式会直接拒绝，不会先去空格再转整数——这正是安全边界想要的行为。
3. **把 Pydantic `ValidationError` 原文整段塞回给 LLM**：完整 `str(exc)` 含有大量 Pydantic 文档链接和内部类名噪音，既浪费 Token 又可能把原始敏感值回灌上下文。始终通过 `format_safe_validation_errors` 提炼成精简 JSON（路径 + 原因），最多允许 1–2 次有界修复重试。

## 自测题

1. **为什么说 `ConfigDict(extra="forbid", strict=True, frozen=True)` 是 Agent 边界模型的“黄金三件套”？缺了其中任何一项会带来什么具体风险？**

<details>
<summary>查看参考答案与解析</summary>

- 缺了 `extra="forbid"`：模型拼错可选参数（如 `max_result` 而非 `max_results`）或夹带未声明字段会被静默丢弃，导致行为静默漂移；同时导出的 JSON Schema 缺少 `additionalProperties: false`，可能无法通过部分厂商的严格结构化输出校验。
- 缺了 `strict=True`：Pydantic 默认宽松强转会把 `"false"` 转为 `False`、`1.0` 转为 `1`、甚至把 `True` 转为 `1`，掩盖模型输出格式漂移并在数值/布尔边界制造隐蔽 Bug。
- 缺了 `frozen=True`：校验通过后的对象在下游流水线仍可能被某段代码顺手修改（例如把 `requires_approval` 改写为 `False`），打破“通过校验即满足所有不变量”的保证。

</details>

2. **什么时候应该把 `Annotated[A | B | C, Field(discriminator="kind")]` 放在边界，而不是普通联合类型 `A | B | C`？**

<details>
<summary>查看参考答案与解析</summary>

当一个字段代表互斥的多态动作、工具调用或事件类型（例如 Agent 下一步动作、MCP 消息帧、工作流节点结果）时，永远优先使用带判别字面量字段的 Discriminated Union。普通联合类型会按顺序尝试所有分支，不仅性能随分支数线性下降，更糟糕的是校验失败时会把所有分支的错误全部吐出来，让排障和模型纠错无所适从；而 Discriminated Union 先通过 `kind` 做 $O(1)$ 定位，只产出目标分支的精准字段级错误。

</details>

3. **既然 `Model.model_validate_json()` 已经能直接解析 JSON 字符串，为什么高安全场景下我们依然建议先经过第 1 课的 `strict_json.loads_strict()`？**

<details>
<summary>查看参考答案与解析</summary>

Pydantic v2 的默认 JSON 解析器聚焦于高性能与常规兼容性：它默认按“后键覆盖前键”接受重复键、默认未提供可细粒度配置的嵌套深度/总节点数/最大字节数配额，也未强制拒绝 UTF-8 BOM。对于不受信任的外部输入或存在提示注入风险的 Agent 工具调用参数，先由 `strict_json.loads_strict` 在 Layer 1 拦截 BOM、重复键、`NaN`/超大数和资源炸弹，再交给 Pydantic `model_validate(data, strict=True)` 做强类型与领域不变量收敛，才能实现无死角的纵深防御。

</details>

## 参考资料

- [Pydantic v2 Official Documentation — Strict Mode](https://docs.pydantic.dev/latest/concepts/strict_mode/) — 严格模式在 Python 对象与 JSON 输入下的精确转换规则。
- [Pydantic v2 Official Documentation — Unions & Discriminators](https://docs.pydantic.dev/latest/concepts/unions/) — 判别联合类型的实现原理与 Schema 生成。
- [Pydantic v2 Official Documentation — JSON Schema](https://docs.pydantic.dev/latest/concepts/json_schema/) — `model_json_schema()` 与 `TypeAdapter.json_schema()` 定制指南。
- [Parse, don't validate (Alexis King, 2019)](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/) — “在边界一次性解析为强类型不变量”的经典工程思想。
