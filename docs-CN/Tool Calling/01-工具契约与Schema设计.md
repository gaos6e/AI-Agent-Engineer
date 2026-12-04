---
title: "工具契约、ACI 人因与 Schema 设计"
tags:
  - AI-Agent-Engineer
  - tool-calling
  - aci
  - json-schema
aliases:
  - Function Schema 设计
  - Tool Contract
  - ACI 工具设计
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
source_baseline:
  - Anthropic Building Effective Agents (Agent-Computer Interface / ACI)
  - OpenAI Function Calling & Strict Structured Schemas documentation
  - Anthropic Tool Use & Strict Tool Schema documentation
  - Google Gemini Function Calling documentation
  - JSON Schema 2020-12 Core
lang: zh-CN
translation_key: Tool Calling/01-工具契约与Schema设计.md
translation_route: en/tool-calling/01-tool-contracts-and-schema-design
translation_default_route: zh-CN/Tool-Calling/01-工具契约与Schema设计
---

# 工具契约、ACI 人因与 Schema 设计

> [!abstract] 核心心智模型
> - **把设计工具当作设计给模型用的 UI——即 ACI（Agent-Computer Interface）**：给人类程序员用的 REST 接口追求高度复用与灵活参数，给模型用的 ACI 工具追求**窄粒度、低歧义、防错（Poka-Yoke）与可自我纠正的报错**。在工具接口上投入的工程精力，性价比往往远高于反复打磨 System Prompt。
> - **Tool Definition ≠ Handler**：Schema 与描述只是给模型看的“能力说明书”，真正执行代码的是宿主应用里白名单注册的受信任 Handler；`strict: true` 只约束 JSON 形状，绝不代替权限、所有权或业务正确性校验。
> - **完整的工具合同包含六要素，而不仅仅是名称 + JSON Schema**：名称、语义描述、严格输入 Schema、逐工具输出合同（模型可见投影 vs 审计投影）、执行策略（风险/超时/幂等/审批）与语义版本缺一不可。

## 问题与直觉：为什么“人类好用的 API”到了模型手里频频出错？

设想你把后台现有的一个通用微服务接口直接暴露成 Tool：

```json
{
  "name": "manage_order",
  "description": "Manage customer orders.",
  "parameters": {
    "type": "object",
    "properties": {
      "action": {"type": "string"},
      "user_id": {"type": "string"},
      "order_id": {"type": "string"},
      "relative_path": {"type": "string"},
      "payload_json": {"type": "string"},
      "dry_run": {"type": "boolean"},
      "force": {"type": "boolean"}
    }
  }
}
```

这个对后端工程师来说“很灵活”的接口，对 LLM 来说简直是灾难现场：
1. **高风险与只读混在一起**：模型想查个订单，一个手滑填错 `action` 或 `force: true` 就成了不可逆写操作，而且宿主很难按工具名做清晰的风险分级和审批门禁。
2. **字符串套 JSON（Double-Encoding）**：把 `payload_json` 藏在字符串里让模型手写转义引号，不仅完全绕开了 Provider 的 Strict 受约束解码，还极易出现转义错位。
3. **相对路径与隐式上下文陷阱**：模型在多轮对话中极易忘记“当前工作目录”或“分页偏移”，传相对路径或重复拉回 10 MB 原始 JSON 把上下文瞬间塞爆。
4. **把权限字段交给模型填**：`user_id` 暴露在 Schema 里，等于邀请模型猜别人 ID 或被提示注入越权调用。

Anthropic 在总结 SWE-agent 等生产 Agent 经验时提出了一个影响深远的概念——**ACI（Agent-Computer Interface）**：就像人类需要精心设计的 HCI（人机界面）一样，Agent 需要专门面向模型认知与解码特点设计的工具界面。

## 架构与机制：ACI 五大人因原则与六要素工具合同

```mermaid
flowchart TD
    NEED["业务能力需求"] --> ACI["ACI 工具人因设计"]
    ACI --> P1["1. 窄职责分离 (Read / Draft / Commit 分工具)"]
    ACI --> P2["2. Poka-Yoke 防错 Schema (枚举/强类型/无冲突布尔/绝对路径)"]
    ACI --> P3["3. 上下文隐藏可信字段 (tenant/user/token 宿主注入)"]
    ACI --> P4["4. 宽容且自解释的错误返回 (recovery code + 可执行修正提示)"]
    ACI --> P5["5. 输出有界与分页线索 (截断标记 + next_cursor + 字段白名单)"]
    P1 --> CONTRACT["完整六要素合同 (名称/描述/Strict输入/双投影输出/策略/版本)"]
    P2 --> CONTRACT
    P3 --> CONTRACT
    P4 --> CONTRACT
    P5 --> CONTRACT
```

### 1. ACI（Agent-Computer Interface）五大实战原则

| ACI 原则 | 给人写的传统 API（反例） | 给模型写的 ACI 工具（正例） | 为什么能立竿见影降错 |
| --- | --- | --- | --- |
| **读 / 草稿 / 提交物理拆分** | `manage_order(action="refund", dry_run=false)` | 拆成 `get_order`、`create_refund_draft`、`submit_refund` | 权限、审批与幂等可直接按工具名静态绑定，模型无法误触写操作 |
| **防错（Poka-Yoke）参数设计** | `set_light(on: bool, off: bool)`、相对路径 `../a.py`、`amount: "10美元"` | `state: Literal["on", "off"]`、强制要求绝对路径 `abs_path`、`amount_minor: int` + `currency: Literal["USD", "CNY"]` | 在语法层面令非法状态根本无法表达 |
| **消除隐式状态与冗余传参** | 让模型每轮手动传 `tenant_id`、`user_id`、`page_token_secret` | 宿主从可信会话自动注入身份与环境上下文 | 既省 Token 又从根源消灭模型瞎猜或越权填 ID |
| **高信息密度、可恢复的错误** | `Error 400: Bad Request` | `{"code": "INVALID_DATE_RANGE", "safe_message": "end_date 必须晚于 start_date (YYYY-MM-DD)", "recovery": "fix_arguments"}` | 模型看到清晰修正提示后，下一轮自我纠正成功率从 ~30% 跃升至 90%+ |
| **有界输出与防爆窗口** | `list_logs()` 直接倾倒 50,000 行原始日志 | 默认返回摘要 + `limit<=20` + `truncated: true` + `next_cursor`，另配精确检索工具 | 防止单次工具返回冲垮上下文窗口和 Prompt Cache |

> [!tip] 用“实习生测试（Intern Test）”验收你的工具描述
> 把工具的 `name`、`description` 和 `parameters` 单独发给一位刚入职、没看过后端源码的同事：不查任何外部文档，他能否立刻准确说出**何时该调、何时绝对不该调、每个字段的格式/单位/来源是什么**？只要他还需要反问一句，就说明工具合同还不够自解释。

### 2. 工具的四大分类与执行位置

| 工具类别 | 输入形态 | 谁实际执行 | 典型用途 |
| --- | --- | --- | --- |
| **Function Tool** | JSON Schema 结构化对象 | 你的受信任应用（客户端/服务端宿主） | 业务数据库、订单/工单 API、内部受控写动作 |
| **Custom / Free-Form Tool** | 自由文本或 CFG 语法受限文本 | 应用沙箱或托管运行时 | SQL、代码 Patch（Unified Diff）等用 JSON 转义极其别扭的输入 |
| **Built-in / Server Tool** | Provider 原生定义 | 供应商基础设施 | 托管 Web Search、File Search、托管代码解释器 |
| **MCP Tool** | MCP Server 动态声明 Schema | 本地进程或远程 MCP Server | 跨客户端标准化复用工具目录（见 [[MCP/00-目录\|MCP 2026]]） |

设计业务架构时先问三个问题：**代码在哪里跑？谁持有真实凭据？谁拥有授权最终决定权？**

### 3. 三家 API 的 Strict Tool Schema 边界（2026 年 12 月基线）

JSON Schema 2020-12 词汇非常庞大，但各大模型供应商的受约束解码器（Constrained Decoding）只支持其中的**确定子集**：

- **OpenAI Responses**：函数工具省略 `strict` 时服务端会先尝试规范化为 strict，不兼容则静默回退 non-strict 并返回 `strict: false`（与旧版 Chat Completions 默认 non-strict 不同）。生产上必须**显式声明 `strict: true`**，且每个对象都设 `additionalProperties: false`、将 `properties` 中全部字段写入 `required`（可选字段改用联合类型 `["string", "null"]`）。
- **Anthropic Messages**：使用 `input_schema`，按最新文档显式启用 `strict: true` 约束工具参数结构；注意 SDK 便利层可能改写原始 Schema，审计需同时记录业务原始 Schema 与实际下发 Schema。
- **Google Gemini Interactions v1**：使用 `{"type": "function", "name": ..., "parameters": ...}`，不支持 OpenAI 风格的顶层 `strict` 布尔键，且对嵌套递归与部分正则关键字存在子集限制。

**铁律**：无论 Provider 是否开启了 `strict: true`，**服务端宿主仍必须独立做严格 JSON 解析 + Schema 复验 + 领域语义与授权检查**。

## 具体工程实践：Before/After 严格工具合同与双投影输出

下面的 Python 3.12+ 示例展示如何用 Pydantic 定义符合 ACI 原则的严格工具输入合同，并自动生成满足 OpenAI / Anthropic Strict 子集的 JSON Schema，同时给出本课程的 **Tool Result v2 双投影输出合同**：

```python
from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class CreateRefundDraftInput(BaseModel):
    """为当前已授权订单创建退款草稿；只生成草稿，不会触发真实打款。

    何时使用：用户明确申请退款且已完成订单归属核对后。
    何时不用：查询订单状态请用 get_order；直接提交扣款/退款请走带审批的 submit_refund。
    注意：tenant_id 与 user_id 由宿主可信会话自动注入，禁止作为本工具参数。
    """

    model_config = ConfigDict(extra="forbid")  # 编译为 additionalProperties: false

    order_ref: str = Field(
        min_length=1,
        max_length=64,
        description="向当前用户展示的业务订单引用编号（例如 ORD-2026-0042），必须来自前置查询或可信界面状态。",
    )
    reason: Literal["duplicate", "damaged", "other"] = Field(
        description="受限退款原因枚举，禁止填写自由长文本。",
    )
    note: str | None = Field(
        default=None,
        max_length=200,
        description="可选简短补充说明（最多 200 字）；若无补充请显式传 null。",
    )


def export_strict_tool_definition(model_cls: type[BaseModel], *, name: str) -> dict[str, object]:
    """将 Pydantic 模型导出为显式 strict=True 的工具声明，并在发布前校验子集约束。"""
    schema = model_cls.model_json_schema()
    schema["additionalProperties"] = False
    # OpenAI strict 要求所有 properties 均列入 required（可空字段通过 null 联合类型表达）
    schema["required"] = list(schema.get("properties", {}).keys())
    return {
        "type": "function",
        "name": name,
        "description": (model_cls.__doc__ or "").strip(),
        "parameters": schema,
        "strict": True,
    }
```

### 输出合同同样需要逐工具强约束（模型可见投影 vs. 受保护审计）

工具返回不能只是一句含糊的自然语言。本课程采用 **双投影（Dual Projection）** 设计——送回模型的 `model_result` 仅携带最小数据与固定机器恢复码，而主体、调用 ID、工具合同版本、下游收据与完整 SHA-256 绑定全部隔离在 `protected_audit` 中（详见 [[Tool Calling/05-结果、错误与不可信数据|结果、错误与不可信数据]]）：

```json
{
  "schema_version": "tool-model-result-v2",
  "status": "failed",
  "data": null,
  "error": {
    "code": "APPROVAL_REQUIRED",
    "category": "approval",
    "safe_message": "此操作需要绑定当前参数的审批。",
    "recovery": "request_approval",
    "retry_after_ms": null
  },
  "execution": {
    "outcome": "not_started",
    "delivery": "fresh",
    "complete": true,
    "truncated": false
  },
  "provenance": {
    "source_label": "offline-dispatcher",
    "producer_revision": "offline-dispatcher-v2",
    "resource_revision": null,
    "observed_at": "2026-12-04T00:00:00Z",
    "trust": "trusted_control"
  }
}
```

## 工程权衡与常见陷阱

| 设计权衡 | 粗粒度万能工具（少工具、多参数） | 窄粒度 ACI 工具（按意图拆分） | 动态 Tool Search / 按域路由 |
| --- | --- | --- | --- |
| **Token 占用** | 看似工具少，但描述与复杂参数树依然庞大 | 5–15 个精选工具时极度清晰高效 | 适合能力库超过 30–50 个工具的平台场景 |
| **选错率与权限隔离** | 读写混杂，权限与审批极难静默分层 | 读/草稿/提交清晰分离，极易设白名单与审计 | 需注意 Tool Search 只是**发现优化**，绝不是授权边界 |
| **版本演进成本** | 牵一发而动全身，极易引发旧 Prompt 回归 | 单工具独立升版（Major 变更改语义/单位） | 需把工具目录版本号写入评测与 Trace |

**高频踩坑**：
- **用自然语言描述试图修补本可用 `enum` 消灭的错误**：在描述里写十遍“reason 只能填 duplicate、damaged 或 other”，不如在 Schema 里加一行 `Literal["duplicate", "damaged", "other"]`。
- **误以为 `strict: true` 等于业务合法**：`strict` 只保证字段类型和必填键不飘移，完全挡不住编造的 `order_ref`、跨租户越权、重复提交或超额退款。
- **把代码修改工具设计成 JSON 里的多行转义字符串**：在 Coding Agent 场景下，让模型在 JSON 字符串里手动转义双引号和 `\n` 来输出大段代码极易语法崩溃——应考虑针对性编辑原语（如 `search_replace` 或行范围补丁）或 Free-form / Custom Tool 形态。

## 自测题与参考解析

1. **Tool Definition 与 Handler 有何本质区别？为什么模型永远不应该通过动态 `import` 或路径字符串指定 Handler？**
   <details><summary>查看参考答案与解析</summary>
   Tool Definition 是暴露给模型的能力声明（名称、描述、参数 Schema），而 Handler 是宿主进程内真正执行数据库/API/系统操作的可信函数。两者之间必须由**显式静态白名单 Registry** 映射；若允许模型字符串触发动态 `import` / `eval` / 反射调用，一次提示注入即可演变为任意远程代码执行（RCE）。
   </details>

2. **按照 ACI（Agent-Computer Interface）原则，为什么把一个 `manage_order(action, dry_run, user_id, payload_json)` 重构为 `get_order` + `create_refund_draft` + `submit_refund`（并移除 `user_id`）会大幅提升生产可靠性？**
   <details><summary>查看参考答案与解析</summary>
   第一，将只读、无副作用草稿和真实写入物理拆分为不同工具后，宿主可以按工具名直接套用不同权限、幂等与人工审批策略，模型也极少误触发真实副作用；第二，拆掉 `payload_json` 字符串嵌套后，Provider 受约束解码和本地 Pydantic Schema 能直接校验每个字段类型；第三，把 `user_id` 从 Schema 中移除并改为可信会话注入，从设计根源消除了模型猜 ID 或被提示注入跨用户越权的通道。
   </details>

3. **`additionalProperties: false` 能挡住什么攻击或失误？又绝对挡不住什么？**
   <details><summary>查看参考答案与解析</summary>
   它能挡住模型幻觉造出未定义字段，以及提示注入尝试塞入隐藏控制参数（例如 `is_admin: true`、`bypass_approval: true`）。但它**挡不住**合法字段内的业务越界与权限问题：例如一个格式完全合法但属于其他租户的 `order_ref`、已过期/已退过的订单状态、未获批的写操作或超时重试导致的重复执行。
   </details>

4. **为什么说“即使 OpenAI Responses 开启了 `strict: true`，服务端依然必须独立执行 JSON 解析、Schema 校验和业务校验”？**
   <details><summary>查看参考答案与解析</summary>
   首先，Responses 省略 `strict` 或遇到不支持的 Schema 子集时会静默回退到 `strict: false`，且切到其他供应商或本地兼容网关时 `strict` 语义并不等价；其次，网络传输、代理或流式分片仍可能产生重复键、`NaN` 或截断负载；最后，安全纵深防御要求受信任边界（宿主服务端）永不把外部模型输出当成免检输入。
   </details>

## 下一步

进入 [[Tool Calling/02-调用建议、校验与授权|调用建议、校验与授权]]，搭建从模型建议到真实执行之间的完整安全门禁与绑定参数的审批快照。

## 参考资料

- [Anthropic：Building Effective Agents（ACI 工具设计原则）](https://www.anthropic.com/engineering/building-effective-agents)
- [OpenAI API：Function calling — Defining functions](https://developers.openai.com/api/docs/guides/function-calling#defining-functions)
- [Anthropic：Tool use overview & Strict schemas](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works)
- [JSON Schema 2020-12 Core](https://json-schema.org/draft/2020-12/json-schema-core)
