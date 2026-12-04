---
title: "项目结构、CLI 与可复现运行"
tags:
  - AI-Agent-Engineer
  - Python
  - cli
  - packaging
aliases:
  - Python 项目结构
  - Python CLI
difficulty: beginner
estimated_minutes: 50
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: Python基础/Agent工程路线/03-并发与交付/09-项目结构CLI与可复现运行.md
translation_route: en/python-fundamentals/engineering-route/03-concurrency-and-delivery/09-project-layout-cli-and-reproducible-runs
translation_default_route: zh-CN/Python基础/Agent工程路线/03-并发与交付/09-项目结构CLI与可复现运行
---

# 项目结构、CLI 与可复现运行

> [!abstract] 核心心智模型
> - **结构服从边界，不为目录而目录**：小型离线工具用清晰单文件起步；当模块拆分增多、需要安装 CLI 命令或要防测试误导入当前目录时，再演进到 `src/` 布局。
> - **CLI 也是正式 API 契约**：把 `argv` 设计成可传参数、用稳定整数退出码（`0` 成功 / `2` 输入违约 / `1` 执行故障）返回、纯净结果走 `stdout`、诊断错误走 `stderr`。
> - **可复现运行 = 代码版本 + Python 范围 + 锁文件 + 精确重建命令**：构建、安装与运行是三件不同的事，切勿把本地“能跑”当成跨机器可复现。

## 问题与直觉：为什么“在我电脑上跑得好好的脚本”一到 CI 就处处报错？

很多个人项目演进到多人协作或部署上线时，总会卡在几个经典窘境：
1. 根目录同时放了 `agent.py` 和 `tests/test_agent.py`，本地运行凑巧把当前目录塞进了 `sys.path` 能导入，打完包一装到干净容器里立刻报 `ModuleNotFoundError`；
2. CLI 内部碰到输入错误直接 `sys.exit(1)` 并用 `print()` 把报错文字打到 `stdout`，下游脚本接住 `stdout` 当 JSON 解析时直接炸掉，单元测试也因为解释器被退出而很难测；
3. 仓库里既没有 `pyproject.toml` 也没有锁文件，只有一句 README 写着“请先装好 httpx 和 pydantic”。

把单文件演进到规范 `src/` 项目、写好可测 CLI 入口，再配齐可复现运行清单，是从“个人脚本”迈向“可交付工程”的最后一公里。

## 架构与机制：从单文件到 `src/` 包的演进

学习或极简离线工具（如本课程第 11 课的 `task_queue.py`）先用单文件把数据与逻辑边界写透，毫无负担；一旦模块数量增长、需要暴露独立命令行脚本，演进为标准 `src/` 布局：

```text
task-reporter/
├── pyproject.toml          # 构建后端、项目元数据、依赖范围与 CLI 入口点
├── uv.lock                 # 解析后的精确依赖图与校验哈希（提交进 Git）
├── README.md               # 支持的 Python 版本、安装、运行、退出码与清理说明
├── .gitignore              # 排除 .venv/、__pycache__/、.env、dist/
├── src/
│   └── task_reporter/
│       ├── __init__.py
│       ├── models.py       # 不可变领域对象与校验错误
│       ├── core.py         # 纯业务计算（零 CLI、零文件副作用）
│       ├── adapters.py     # 文件 / HTTP / 外部工具薄边界
│       └── cli.py          # argparse 参数解析、stderr 错误映射与退出码
└── tests/
    ├── test_core.py
    └── test_cli.py
```

**为什么现代 Python 推荐 `src/` 布局？** 因为根目录下没有同名包目录，单元测试绝不会不小心直接导入未安装的本地源码文件，强制测试针对“真正安装后的包形态”验证，提前暴露漏打数据文件或包路径配置错误！

## 工程实践：可测试 CLI 入口与标准 `pyproject.toml`

### 1. 可直接单元测试的 `argparse` CLI 骨架

```python
from __future__ import annotations
import argparse
import json
import sys
from pathlib import Path


class TaskInputError(ValueError):
    """输入文件或契约违约。"""


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="task-reporter",
        description="校验 JSON 任务文件并输出确定性统计摘要",
    )
    parser.add_argument("input", type=Path, help="UTF-8 编码的输入 JSON 文件路径")
    parser.add_argument("--output", type=Path, default=None, help="可选：写入结果 JSON 文件")
    return parser


def main(argv: list[str] | None = None) -> int:
    """
    核心设计要点：
    1. 接收可选 argv，单元测试可直接 main(["bad.json"]) 而无需起子进程或改 sys.argv；
    2. 返回整数退出码，只在最外层 if __name__ == '__main__' 抛 SystemExit；
    3. 机器可读 JSON 走 stdout，人类可读错误走 stderr。
    """
    args = build_parser().parse_args(argv)
    try:
        # 此处调用纯核心与受控 I/O 适配器
        report = {"source": args.input.name, "status": "ok"}
    except TaskInputError as exc:
        print(f"输入错误: {exc}", file=sys.stderr)
        return 2
    except OSError as exc:
        print(f"执行失败: {exc}", file=sys.stderr)
        return 1

    rendered = json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False)
    if args.output is not None:
        args.output.write_text(rendered + "\n", encoding="utf-8")
    else:
        print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
```

### 2. 标准 `pyproject.toml` 声明

```toml
[build-system]
requires = ["hatchling>=1.25,<2.0"]
build-backend = "hatchling.build"

[project]
name = "task-reporter"
version = "0.1.0"
requires-python = ">=3.12,<3.15"
dependencies = []

[project.scripts]
task-reporter = "task_reporter.cli:main"
```

牢记两条关键细节：
- `requires-python` 是真正被安装器强制执行的版本约束，而 PyPI `classifiers` 只是展示标签；
- `[project.scripts]` 让你在安装后跨平台直接获得 `task-reporter` 可执行命令。

### 3. 跨平台可复现重建与运行清单

在独立项目目录中，无论用 `uv` 还是标准 `venv + pip`，都应把完整重建命令写进 `README.md` 并在干净环境亲测一遍：

```bash
# macOS / Linux (Bash) — 使用 uv（推荐）
uv sync --frozen
uv run python -B -m unittest discover -s tests -p "test_*.py" -v
uv run task-reporter --help

# 或使用标准 venv + pip
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
python -B -m unittest discover -s tests -p "test_*.py" -v
```

```powershell
# Windows (PowerShell 7) — 使用 uv（推荐）
uv sync --frozen
uv run python -B -m unittest discover -s .\tests -p "test_*.py" -v
uv run task-reporter --help

# 或使用标准 venv + pip
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e .
python -B -m unittest discover -s .\tests -p "test_*.py" -v
```

> [!note] `uv sync` 与 `uv run` 的环境同步语义差异
> 在使用 `uv` 时，`uv sync` 默认执行严格同步（exact sync，移除锁文件之外的残留包），而 `uv run` 默认偏宽松保留额外已安装包。CI 与发布脚本建议显式执行 `uv sync --frozen` 锁定依赖图，并以团队所用 `uv` 版本的官方文档为准。

## 工程权衡与常见误区

| 常见误区 | 隐患 | 工程改进 |
| --- | --- | --- |
| “核心函数里直接写 `sys.exit(2)`” | 别处把该函数当库导入或写单元测试时整个解释器被粗暴终止 | 只有最外层 `main()` 入口返回退出码，内部逻辑统一抛清晰领域异常 |
| “拿 `pip freeze > requirements.txt` 代替 `pyproject.toml`” | 混杂直接依赖与几十个间接子依赖，升级困难且缺乏平台无关元数据 | 用 `pyproject.toml` 管直接依赖与元数据，用 `uv.lock` 等锁文件管跨平台精确锁定 |
| “把所有辅助函数塞进一个 `utils.py`” | 沦为无边界垃圾桶，容易引发循环导入 | 按变化原因与副作用边界命名模块（`parsing.py`、`policy.py`、`adapters.py`） |
| “`__pycache__` 或 `.env` 随手进 Git” | 污染代码评审差异或直接泄露密钥 | 第一天配好 `.gitignore` 并用 `python -B` 保持干净工作树 |

## 练习与自测

动手练习：把一个单文件 CLI 拆成 `core.py` 与 `cli.py`，保证 `core.py` 零 `argparse`/`sys` 导入；为 `cli.main(argv)` 编写 3 条测试，分别断言正常退出码 `0`、输入违约退出码 `2`（且 `stdout` 为空、`stderr` 含错误说明）以及执行写入失败退出码 `1`。

1. 为什么在设计 CLI 的 `main(argv: list[str] | None = None) -> int` 时，要显式接收 `argv` 并返回 `int`，而不是直接读 `sys.argv` 并调用 `sys.exit()`？
<details>
<summary>查看参考答案与解析</summary>

- 显式传入 `argv` 让单元测试可以直接在当前进程中调用 `code = main(["--help"])` 或 `code = main(["missing.json"])`，毫秒级完成全路径覆盖而无需启动缓慢的子进程或全局污染 `sys.argv`。
- 返回整数并在 `if __name__ == "__main__": raise SystemExit(main())` 统一退出，避免测试框架或复用调用方被中途 `SystemExit` 意外杀死。
</details>

2. 现代 Python 项目为什么要采用 `src/` 布局，而不是把包目录直接放在项目根目录？
<details>
<summary>查看参考答案与解析</summary>

- 当包直接位于根目录时，在根目录跑测试会自动把 `.` 加入 `sys.path`，测试导入的是“未打包的裸目录”而非“安装后的分发包”，导致打包漏文件、依赖缺失或入口脚本配置错误直到发版给用户才暴露。
- `src/` 布局强制先执行可编辑安装（`pip install -e .` 或 `uv sync`），确保测试验证的正是用户实际安装后的包结构。
</details>

3. `pyproject.toml`、`pip freeze` 导出的 `requirements.txt` 与 `uv.lock` 三者各自解决什么问题？
<details>
<summary>查看参考答案与解析</summary>

- **`pyproject.toml`**：标准项目元数据、构建后端、CLI 入口与人类维护的直接依赖范围；
- **`pip freeze` 快照**：仅抓取当前单机单个操作系统/Python 版本下的平铺安装包清单，分不清直接依赖与传递依赖，跨平台极易失败；
- **`uv.lock` 锁文件**：跨平台解析的完整依赖树与安全哈希，专门用于确定性重建一致环境。
</details>

4. 交付一个 Python CLI 工具前，哪六项检查项最能避免低级生产故障？
<details>
<summary>查看参考答案与解析</summary>

- 1）仓库零 `.venv`、`__pycache__`、真实 `.env` 或密钥；
- 2）干净环境可按文档命令零手工修补一键重建并跑通全部单测；
- 3）测试不依赖本机绝对路径或联网；
- 4）`stdout` 保持纯净机器可解析，日志与报错全走 `stderr`；
- 5）退出码清晰区分成功（0）、输入错误（2）与执行故障（1）；
- 6）文件写入具备防覆盖与防半成品损坏策略。
</details>

## 下一步与相关课程

- 深入 Git 工作流、容器打包与系统自动化：[[API与系统工程/00-目录|API 与系统工程基础]]、[[LLMOps/00-目录|LLMOps、发布治理与成本工程]]。
- 下一节进入 [[Python基础/Agent工程路线/03-并发与交付/10-Agent工具函数设计|10 Agent 工具函数设计]]，把前面学到的全部 Python 工程境界收束成一个安全、窄边界、可直接交给 LLM 调用的工具函数契约！

## 参考资料

- [Python `argparse` 标准库文档](https://docs.python.org/3/library/argparse.html)
- [PyPA: Writing `pyproject.toml`](https://packaging.python.org/en/latest/guides/writing-pyproject-toml/)
- [PyPA: `src` layout vs `flat` layout](https://packaging.python.org/en/latest/discussions/src-layout-vs-flat-layout/)
- [Astral `uv`: Working on Projects](https://docs.astral.sh/uv/guides/projects/)
