---
title: "文件、JSON 与输入校验"
tags:
  - AI-Agent-Engineer
  - Python
  - JSON
  - I-O
aliases:
  - Python 文件边界
  - Python JSON 校验
difficulty: beginner
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Python基础/Agent工程路线/01-基础与边界/04-文件JSON与输入校验.md
translation_route: en/python-fundamentals/engineering-route/01-foundations-and-boundaries/04-files-json-and-input-validation
translation_default_route: zh-CN/Python基础/Agent工程路线/01-基础与边界/04-文件JSON与输入校验
---

# 文件、JSON 与输入校验

> [!abstract] 核心心智模型
> - **文件读取和 JSON 解析必须把错误拆成三层**：文件/资源层（路径越界、大小超限、权限/编码）→ JSON 语法层（括号引号非法）→ 业务契约层（根类型、字段白名单、枚举、类型与唯一性）。
> - **永远显式指定 `encoding="utf-8"` 并用 `pathlib.Path` 校验路径边界**：不要依赖操作系统的默认编码，也不要用脆弱的字符串前缀比较防路径穿越（`..` 与符号链接可轻松绕过）。
> - **严格边界优先“显式拒绝”而非“静默猜错”**：导出跨系统 JSON 时显式加 `allow_nan=False`，避免 Python 默许输出非标准 `NaN`/`Infinity` 搞崩下游解析器。

## 问题与直觉：为什么“明明是合法 JSON 文件”却把服务搞崩了？

在 Windows 上开发的脚本，一推到 Linux 容器就炸；或者一个看似合法的 JSON 输入文件，把 Agent 后端搞出三种截然不同的事故：

1. **编码地雷**：写 `open("data.json")` 没写 `encoding="utf-8"`，Windows 本地默认走 GBK/CP1252，读到带中文或 Emoji 的 UTF-8 文件直接 `UnicodeDecodeError`；
2. **路径穿越漏洞**：Agent 工具收到模型传来的相对路径 `../../.env`，代码只做了 `f"{workspace}/{rel_path}"` 字符串拼接，瞬间把宿主机密钥读了出来；
3. **合法但有毒的载荷**：攻击者或失控上游发来一个 200 MB、嵌套 1,000 层的合法 JSON，或者在 `priority` 整数位传了布尔值 `true`——`json.loads()` 统统欣然接受，结果要么把进程内存打爆（OOM），要么把 `True` 当成整数 `1` 写入数据库。

## 架构与机制：三层防御性输入边界

```mermaid
flowchart LR
    PATH["外部路径 / 原始输入"] --> L1["第 1 层：文件与资源边界（路径归属 resolve + 字节大小上限 + 显式 UTF-8）"]
    L1 --> L2["第 2 层：JSON 语法解析（json.loads 捕获行列错误）"]
    L2 --> L3["第 3 层：业务契约白名单（根类型 + 必填/未知字段 + 排除 bool 整数 + 唯一性）"]
    L3 --> OK["已校验不可变内部对象（Task / Config）"]
    L1 -. "文件不存在/越界/超限" .-> E1["稳定错误类：InputFileError"]
    L2 -. "语法破损" .-> E2["稳定错误类：JsonSyntaxError"]
    L3 -. "缺字段/非法值/重复 ID" .-> E3["稳定错误类：ContractValidationError"]
```

### 1. 用 `pathlib.Path` 替代字符串拼接，正确防御路径穿越

```python
from pathlib import Path

def safe_resolve_in_workspace(workspace: Path, relative_path: str) -> Path:
    if not relative_path or Path(relative_path).is_absolute():
        raise ValueError("必须提供非空的相对路径")

    root = workspace.resolve(strict=True)
    target = (root / relative_path).resolve(strict=True)
    try:
        target.relative_to(root)  # 真正按路径组件判断归属，防止 /work2 绕过 /work 字符串前缀
    except ValueError as exc:
        raise ValueError("路径越出允许工作区") from exc
    return target
```

注意为什么不能写 `str(target).startswith(str(root))`：如果允许根目录是 `/srv/work`，恶意路径指向 `/srv/work-secrets/key.txt`，字符串前缀检查竟然会返回 `True`！而 `Path.relative_to(root)` 按目录组件严格校验，同时 `resolve(strict=True)` 会先展开 `..` 与符号链接。

### 2. JSON 与 Python 类型映射中的三个隐蔽陷阱

| JSON 类型 | Python `json.loads` 结果 | 生产高频坑点 |
| --- | --- | --- |
| `object` | `dict` | 根元素可能是 `dict` 也可能是 `list`，必须先 `isinstance(root, list)` 检查 |
| `array` | `list` | 需限制最大条数与嵌套深度，防止内存耗尽 |
| `string` | `str` | 明确区分 `""`、纯空白 `"   "` 与 `null`，不要静默 `.strip()` 掩盖脏数据 |
| `number` | `int` 或 `float` | Python 中 `bool` 是 `int` 子类（`isinstance(True, int) == True`），校验整数必须排除 `bool`；金额禁止直接用二进制浮点做精确计算 |
| `true` / `false` | `True` / `False` | 绝不能被整数校验逻辑误吞 |
| `null` | `None` | 与“键缺失”语义不同 |

## 工程实践：先限大小、再白名单校验、最后确定性原子写入

看一份完整的“带字节限额 + 三层异常 + 严格白名单 + 确定性输出”的 Python 3.12+ 边界模板：

```python
from __future__ import annotations
import json
import os
import tempfile
from pathlib import Path

MAX_FILE_BYTES = 1_000_000  # 1 MB 上限：在读取全文进内存前先挡住超大文件
REQUIRED_KEYS = frozenset({"id", "title", "status"})
ALLOWED_STATUSES = frozenset({"pending", "running", "done", "failed"})


class InputContractError(ValueError):
    """输入文件、语法或业务契约不满足要求。"""


def load_json_bounded(path: Path, *, max_bytes: int = MAX_FILE_BYTES) -> object:
    try:
        size = path.stat().st_size
    except FileNotFoundError as exc:
        raise InputContractError(f"输入文件不存在: {path.name}") from exc

    if size > max_bytes:
        raise InputContractError(f"文件过大: {size} bytes 超过上限 {max_bytes}")

    try:
        raw_text = path.read_text(encoding="utf-8")
    except UnicodeDecodeError as exc:
        raise InputContractError("文件不是有效的 UTF-8 文本") from exc

    try:
        return json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise InputContractError(
            f"JSON 语法错误: line={exc.lineno}, column={exc.colno}"
        ) from exc


def write_json_atomic(payload: object, destination: Path) -> None:
    """确定性序列化（禁用非标准 NaN）并通过同目录临时文件原子替换，避免半写入损坏。"""
    rendered = json.dumps(
        payload,
        ensure_ascii=False,
        indent=2,
        sort_keys=True,
        allow_nan=False,
    ) + "\n"

    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w",
        encoding="utf-8",
        dir=destination.parent,
        prefix=".tmp_",
        delete=False,
        newline="\n",
    ) as tmp:
        tmp.write(rendered)
        tmp.flush()
        os.fsync(tmp.fileno())
        tmp_path = Path(tmp.name)

    os.replace(tmp_path, destination)
```

这段代码里藏着四条资深工程师才会留意的细节：
1. **先 `stat().st_size` 再 `read_text()`**：防止恶意或错误的大文件把内存撑爆；
2. **`allow_nan=False`**：标准 JSON 规范（RFC 8259）不允许 `NaN`/`Infinity`，但 Python `json.dumps` 默认竟然放行！关闭它能第一时间拦住脏浮点值污染跨语言 API；
3. **`sort_keys=True` + 固定 `\n` 结尾**：让相同输入在任何平台产出逐字节一致的确定性输出，方便哈希比对与快照回归测试；
4. **同目录临时文件 + `os.replace()`**：即使写入中途进程崩溃断电，目标文件要么保持旧完整态，要么是新完整态，不会留下被截断的半截 JSON！

## 工程权衡与常见误区

| 常见误区 | 隐患 | 工程修正 |
| --- | --- | --- |
| “对未知字段一概悄悄忽略，省得报错” | 上游或模型把 `deadline` 拼错成 `dead_line` 时静默丢失关键数据 | 写操作与工具调用优先采用严格白名单；仅在明确需要向前兼容的读 API 里有记录地允许扩展字段 |
| “连续往同一个文件调用三次 `json.dump()`” | 拼出 `{...}{...}{...}`，根本不是合法 JSON，下次读取直接报错 | 多条记录要么包进一个 JSON 数组，要么采用每行一条的 JSON Lines（`.jsonl`）格式 |
| “把字符串 `"3"` 自动强转成整数 `3`” | 掩盖上游类型污染与模型格式漂移 | 除非契约明确声明允许 coercion 且可追踪，否则入口严格拒绝 |
| “直接把异常里的完整原始文件内容打给用户” | 可能泄露敏感字段或本机绝对路径 | 仅暴露安全错误类别、数组索引与行列号 |

## 练习与自测

动手练习：为你本地的一个任务 JSON 解析器补齐 6 类边界测试——空文件、非法 UTF-8 字节、非法 JSON、根节点是字典而非数组、存在未知字段、超过字节上限，并验证每类错误都返回清晰且不含本机绝对路径的错误信息。

1. 为什么要把“文件读取错误”“JSON 语法错误”和“业务契约错误”拆开处理，而不是统一 `except Exception` 返回空结果？
<details>
<summary>查看参考答案与解析</summary>

- 三层错误对应的排障责任人完全不同：文件错误查路径/权限/磁盘；JSON 语法错误查上游序列化或截断；业务契约错误查字段拼写、模型输出违约或数据校验规则。
- 笼统吞掉异常返回空值会让上游把“系统故障”误认为“今天没有任务”，引发严重静默事故。
</details>

2. 为什么防路径穿越时，用 `str(target).startswith(str(root))` 判断目标文件是否在允许目录内存在严重漏洞？
<details>
<summary>查看参考答案与解析</summary>

- 两个致命缺陷：1）未展开 `..` 与符号链接；2）即使先 `resolve()`，目录名兄弟前缀也能绕过——例如 `root = "/app/data"` 时，`target = "/app/data_private/secret.txt"` 依然满足 `startswith("/app/data")`！
- 必须先 `resolve(strict=True)` 再调用 `target.relative_to(root)` 按路径层级严格校验。
</details>

3. Python `json.dumps()` 默认的 `allow_nan=True` 会引发什么跨系统兼容性事故？
<details>
<summary>查看参考答案与解析</summary>

- 当计算产生 `float("nan")` 或 `float("inf")` 时，Python 默认会写出非标准的 `NaN` / `Infinity` 字面量；JavaScript `JSON.parse()`、Go、Rust 和多数严格 JSON 解析器读到后会直接解析崩溃。跨系统契约务必显式设置 `allow_nan=False`。
</details>

4. 为什么连续两次 `json.dump(obj, fp)` 写进同一个文件是错误的？如果要流式追加一万条事件日志，应选哪种格式？
<details>
<summary>查看参考答案与解析</summary>

- JSON 文档只允许有一个顶层根值，连续写入两个对象会形成 `{...}{...}` 语法错误，标准 `json.load()` 无法读取。
- 流式追加日志或评测记录应采用 **JSON Lines（`.jsonl` / NDJSON）**：每行序列化一个不含内部换行的独立 JSON 对象，既支持逐行追加也支持流式低内存读取。
</details>

## 下一步与相关课程

- 系统深入 JSON Schema 2020-12、Pydantic v2 与大规模数据解析：[[数据契约与数据结构/00-目录|数据契约与数据结构]]、[[数据工程与文档解析/00-目录|数据工程与文档解析]]。
- 下一节进入 [[Python基础/Agent工程路线/02-可靠性与测试/05-异常超时重试与资源管理|05 异常、超时、重试与资源管理]]，学习当外部依赖超时、抖动或报错时，如何用总预算与幂等重试兜住系统可靠性。

## 参考资料

- [Python `pathlib` 官方文档](https://docs.python.org/3/library/pathlib.html)
- [Python `json` 官方文档（含 `allow_nan` 语义）](https://docs.python.org/3/library/json.html)
- [RFC 8259: The JavaScript Object Notation (JSON) Data Interchange Format](https://datatracker.ietf.org/doc/html/rfc8259)
- [OWASP: Path Traversal](https://owasp.org/www-community/attacks/Path_Traversal)
