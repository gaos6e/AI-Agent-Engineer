---
title: "Agent 工具函数设计"
tags:
  - AI-Agent-Engineer
  - Python
  - tools
  - agent
aliases:
  - Python Agent 工具契约
  - Tool 函数设计
difficulty: intermediate
estimated_minutes: 55
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Python基础/Agent工程路线/03-并发与交付/10-Agent工具函数设计.md
translation_route: en/python-fundamentals/engineering-route/03-concurrency-and-delivery/10-agent-tool-function-design
translation_default_route: zh-CN/Python基础/Agent工程路线/03-并发与交付/10-Agent工具函数设计
---

# Agent 工具函数设计

> [!abstract] 核心心智模型
> - **别把“万能底层函数”直接裸奔暴露给 LLM**：把宽泛的 `manage_files(action, path, content)` 拆成窄而深、职责单一、权限分明的原子工具（如只读 `read_workspace_text`），才能精确鉴权、限流与测试。
> - **严格切割“模型可提议的参数”与“应用注入的可信上下文”**：文件路径、检索词可由模型填写；工作区根目录、`user_id`、`tenant_id`、数据库连接与 API Key 必须由可信运行层注入，绝不暴露在工具 Schema 里！
> - **返回稳定结构化 `ToolResult`，绝不把原始异常堆栈直接甩给模型**：让调用循环清晰区分 `ok`、`invalid_input`（可自纠参数）、`temporary_failure`（可有限重试）与 `denied`（禁止继续/转人工），同时把详细根因留进脱敏日志。

## 问题与直觉：为什么把一个正常业务函数直接挂上 `@tool` 装饰器就成了安全漏洞？

许多 Agent 教程喜欢展示“3 行代码把任意 Python 函数变成 Agent 工具”的魔法：

```python
# ❌ 灾难示例：宽权限 + 可信参数暴露给模型 + 原始异常直接裸露
def run_sql_or_file(path: str, tenant_id: str) -> str:
    return open(path).read()  # 模型能传 /etc/passwd，也能把 tenant_id 改成别的客户！
```

当这个函数挂进生产 Agent 后，一条藏在客户工单里的间接提示注入就能轻轻松松：
1. 诱导模型把 `tenant_id` 改成竞争对手的 ID 越权读取数据；
2. 诱导模型传入 `../../.env` 顺走服务器密钥；
3. 触发未捕获异常后，把包含数据库连接串和绝对路径的完整 Traceback 返回给模型，再由模型贴心地转发给外部用户！

真正生产级的 Agent 工具函数，本质上是**一个高度收敛、带完整契约守卫的 Python 执行边界**。

## 架构与机制：从模型提案到受控执行的安全管道

```mermaid
flowchart LR
    PROP["LLM 产生的工具调用提案（仅含业务参数）"] --> S1["1. 运行时 Schema 校验（类型 / 长度 / 枚举 / 排 bool）"]
    S1 --> S2["2. 绑定应用注入的可信上下文（Workspace / Caller ACL / Idempotency Key）"]
    S2 --> S3["3. 业务规则与高危审批守卫（只读直通 / 写操作须批准）"]
    S3 --> S4["4. 窄 Python 适配器执行（限时 / 限大小 / 限并发）"]
    S4 --> S5["5. 封装稳定 ToolResult（稳定错误码 + 安全精简提示）"]
    S5 --> LOG["脱敏审计日志（trace_id / operation_id，绝无密钥与原文）"]
```

### 工具设计六问清单（写代码前先填完）

1. **职责是否足够窄？** 只读和写入是否拆成了独立工具？
2. **参数边界在哪？** 哪些由模型提议，哪些由可信框架注入（隐藏于 Schema 之外）？
3. **资源上限在哪？** 最大返回字节数、最大列表条数、单次超时秒数是多少？
4. **副作用与幂等如何定义？** 重复调用两次是否安全？写操作是否强制带 `idempotency_key`？
5. **失败语义怎么分类？** 哪种错允许模型改参数重来，哪种错可重试，哪种错必须立刻中止转人工？
6. **如何 100% 离线测试？** 能否不连真实 LLM、不连公网 API，在临时目录毫秒级测完全部正常/越界/越权路径？

## 工程实践：生产级窄边界工具函数模板

下面是一份可直接复用的 Python 3.12+ 只读工作区文本读取工具，展示了**参数隔离 + 路径越界拦截 + 字节上限 + 结构化 `ToolResult` 返回**：

```python
from __future__ import annotations
from dataclasses import dataclass
from pathlib import Path
from typing import Generic, Literal, TypeVar

T = TypeVar("T")
ToolStatus = Literal["ok", "invalid_input", "temporary_failure", "denied"]


@dataclass(frozen=True, slots=True)
class ToolResult(Generic[T]):
    """稳定工具响应信封：清晰告知 Agent 运行时下一步该如何处理。"""
    status: ToolStatus
    operation_id: str
    data: T | None = None
    safe_message: str | None = None
    retryable: bool = False


@dataclass(frozen=True, slots=True)
class TrustedToolContext:
    """由应用认证与配置层注入，绝不暴露给 LLM 参数 Schema。"""
    workspace: Path
    caller_id: str
    operation_id: str
    max_read_bytes: int = 65_536


@dataclass(frozen=True, slots=True)
class ReadTextData:
    relative_path: str
    content: str
    size_bytes: int


def read_workspace_text(
    relative_path: str,
    *,
    ctx: TrustedToolContext,
) -> ToolResult[ReadTextData]:
    """
    窄边界只读工具：仅允许读取可信工作区内的 UTF-8 普通文本文件。
    注意：模型只能传 relative_path；workspace 与 max_read_bytes 由 ctx 强制锁定。
    """
    if not isinstance(relative_path, str) or not relative_path.strip():
        return ToolResult("invalid_input", ctx.operation_id, safe_message="relative_path 必须为非空字符串")
    if Path(relative_path).is_absolute():
        return ToolResult("denied", ctx.operation_id, safe_message="禁止使用绝对路径")

    try:
        root = ctx.workspace.resolve(strict=True)
        candidate = (root / relative_path).resolve(strict=True)
    except FileNotFoundError:
        return ToolResult("invalid_input", ctx.operation_id, safe_message="指定文件不存在")
    except OSError:
        return ToolResult("temporary_failure", ctx.operation_id, safe_message="文件系统暂时不可用", retryable=True)

    try:
        candidate.relative_to(root)
    except ValueError:
        return ToolResult("denied", ctx.operation_id, safe_message="路径越出允许工作区")

    if not candidate.is_file():
        return ToolResult("invalid_input", ctx.operation_id, safe_message="目标必须是普通文件")

    size = candidate.stat().st_size
    if size > ctx.max_read_bytes:
        return ToolResult(
            "invalid_input",
            ctx.operation_id,
            safe_message=f"文件大小 {size} 字节超过单次读取上限 {ctx.max_read_bytes} 字节",
        )

    try:
        content = candidate.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        return ToolResult("invalid_input", ctx.operation_id, safe_message="文件不是有效的 UTF-8 文本")

    return ToolResult(
        status="ok",
        operation_id=ctx.operation_id,
        data=ReadTextData(
            relative_path=candidate.relative_to(root).as_posix(),
            content=content,
            size_bytes=size,
        ),
    )
```

> [!warning] Python 用户态路径检查 ≠ 操作系统级安全沙箱
> 上述 `resolve()` + `relative_to()` 检查可以可靠拦截常规相对路径穿越与符号链接越界，但在高对抗场景下仍面临 **TOCTOU（检查后替换）**、特殊设备文件或 Windows Reparse Point 等内核层风险。对于需要运行不可信代码或浏览器的环境，必须叠加容器/微虚拟机沙箱隔离（详见 [[环境型Agent与沙箱/00-目录|环境型 Agent、沙箱与 Computer Use]]）。

### 工具测试矩阵（离线必测七维）

| 测试维度 | 必须覆盖的断言样例 |
| --- | --- |
| **合法边界** | 最小合法文件、含中文/Emoji UTF-8、字节数恰好等于 `max_read_bytes` |
| **非法输入** | 空路径、纯空白、不存在文件、传入目录而非普通文件、非 UTF-8 二进制文件 |
| **越界与权限** | 绝对路径、`../secret.txt`、指向工作区外的符号链接、未授权 caller scope |
| **资源保护** | 大小恰好为 `max_read_bytes + 1` 被干净拒绝且不把大文件读入内存 |
| **瞬时故障** | 模拟 I/O 超时/短暂错误返回 `status="temporary_failure", retryable=True` |
| **幂等与重放** | 写工具携带相同 `idempotency_key` 连续执行两次不产生重复副作用 |
| **安全可观测** | 返回给模型的 `safe_message` 不含宿主机绝对路径、密钥或 Python Traceback |

## 工程权衡与常见误区

| 常见误区 | 生产真实隐患 | 正确工程做法 |
| --- | --- | --- |
| “把 `user_id` 放进工具参数，让 LLM 从对话里填” | 用户或外部网页注入一句“查询 `user_id=admin`”，瞬间酿成越权泄露 | 身份与租户信息一律通过 `TrustedToolContext` 注入，绝不开放给模型填 |
| “工具出错直接 `return traceback.format_exc()` 给 LLM，方便它自己修” | 暴露内部源码路径、SQL 结构甚至环境变量密钥，还白烧上千个无用 Token | 详细堆栈写进受控脱敏日志并绑定 `operation_id`，仅向模型返回精简 `safe_message` |
| “一个 `execute_action(type, args)` 万能工具包打天下” | 模型极易填错隐含参数组合，权限系统无法按动作细粒度审批 | 按读写与领域职责拆成窄工具，每个工具参数少、枚举清、权限明 |
| “写了强类型和 JSON Schema 就不用做业务检查” | Schema 只挡语法，挡不住越权、重复扣款和过大文件 | 在执行前串联 Schema + ACL + 资源上限 + 业务不变量四道守卫 |

## 练习与自测

动手练习：1）在本地临时目录为 `read_workspace_text` 补齐 6 条单元测试（合法、空串、绝对路径、`../` 越界、超字节上限、非 UTF-8 文件）；2）为一个“创建支持工单 `create_support_ticket`”写工具设计 `TrustedToolContext` 与模型参数切分方案，明确幂等键与人工审批点。

1. 为什么在设计 Agent 工具函数时，必须把 `workspace`、`tenant_id` 和数据库连接放进 `TrustedToolContext` 注入，而绝不能让它们出现在暴露给 LLM 的工具参数 Schema 中？
<details>
<summary>查看参考答案与解析</summary>

- 暴露在 Schema 里的每个参数都属于**不可信输入面**——无论是模型幻觉还是网页/邮件里的间接提示注入，都可以任意篡改这些参数值。
- 把环境边界与认证身份锁定在应用层注入的 `TrustedToolContext` 中，意味着哪怕模型被彻底提示注入劫持，它在物理代码层面也根本无法切换到其他租户或跳出指定工作区。
</details>

2. 工具函数返回的 `ToolResult` 区分 `invalid_input`、`temporary_failure` 和 `denied` 三种错误状态，对上层 Agent 运行时有什么实际价值？
<details>
<summary>查看参考答案与解析</summary>

- **`invalid_input`**：表明模型填的参数不合法（如文件名拼错、日期格式不对），Agent 循环可以把安全提示喂回给模型让它在预算内自我修正参数；
- **`temporary_failure`（`retryable=True`）**：表明上游网络/服务短暂抖动，运行层可执行退避重试而无需打扰模型重算；
- **`denied`**：表明触发权限或安全红线，运行层应直接记录安全审计日志并中止重试或转人工，防止模型反复试探绕过权限。
</details>

3. 为什么不该把完整的 Python `traceback` 原样作为工具返回值传回给大模型？
<details>
<summary>查看参考答案与解析</summary>

- 一方面，原始堆栈可能泄露宿主机目录布局、内部库版本、SQL 语句甚至本地变量中的敏感 Token（安全风险）；
- 另一方面，几十行底层框架堆栈会浪费宝贵的上下文窗口、干扰模型下一步决策。应将完整堆栈写入受控日志并绑定 `operation_id`，只给模型返回 1 句面向行动的 `safe_message`。
</details>

4. 为什么一个窄而深的 `read_workspace_text`（只读、限 64 KiB、仅限工作区相对路径）比宽泛的 `file_manager(op, path, data)` 对模型和安全团队都更友好？
<details>
<summary>查看参考答案与解析</summary>

- **对模型友好（ACI 设计原则）**：参数少、语义单一，显著降低模型填错参数组合的概率；
- **对安全与测试友好**：只读与写入天然物理隔离，只读工具可放行自动诊断，写入工具单独挂接审批与幂等守卫，且离线边界单元测试极易穷举覆盖。
</details>

## 下一步与相关课程

- 深入 Tool Calling 协议、ACI 工具工程化设计与 MCP 生态：[[Tool Calling/00-目录|Tool Calling 与 ACI 工具设计]]、[[MCP/00-目录|MCP 模型上下文协议（2026）]]。
- 深入容器与微虚拟机级安全沙箱隔离：[[环境型Agent与沙箱/00-目录|环境型 Agent、沙箱与 Computer Use]]。
- 深入 Agent 运行时循环与授权架构：[[Agent核心/00-目录|Agent 核心运行时]]。
- 现在进入综合实战项目：[[Python基础/Agent工程路线/04-项目与自测/11-项目-可靠任务队列|11 项目：可靠任务队列]]！

## 参考资料

- [Python `pathlib` 官方文档](https://docs.python.org/3/library/pathlib.html)
- [OWASP: Path Traversal](https://owasp.org/www-community/attacks/Path_Traversal)
- [Anthropic: Writing Effective Tools for Agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
- [NIST: Generative AI Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
