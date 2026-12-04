---
title: "Harness Engineering 核心实战：用 AGENTS.md、分层文档与架构 Lint 让仓库对 Agent 可读"
tags:
  - harness-engineering
  - agents-md
  - architecture-lint
  - codebase-legibility
  - coding-agent
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Coding Agent与Harness工程/06-Harness-Engineering核心实战.md
translation_route: en/coding-agents-and-harness/06-harness-engineering-in-practice
translation_default_route: zh-CN/Coding-Agent与Harness工程/06-Harness-Engineering核心实战
---

# Harness Engineering 核心实战：用 AGENTS.md、分层文档与架构 Lint 让仓库对 Agent 可读

> [!abstract] 核心心智模型
> - **Harness Engineering 的范式反转**：过去我们不断改 Prompt 去迁就一团乱麻的仓库；2026 年一线工程团队（如 OpenAI Harness Engineering 与 Anthropic 内部工程实践）发现，**把代码仓库改造成“对 Agent 原生可读、可校验、可自愈（Agent-Legible）”的投入回报率，远超无穷无尽地打磨 Prompt**。
> - **`AGENTS.md` 是“导航地图（Map）”，不是“1,000 行员工手册（Encyclopedia）”**：把所有规范一股脑塞进根 `AGENTS.md` 会挤占上下文、彼此冲突且迅速腐烂；真正高效的 `AGENTS.md` 控制在 60–120 行，只写构建/验证命令、不可违背的红线，以及指向分层领域文档的索引指针。
> - **用“自带修复建议的架构 Lint（Remediation-Guided Architectural Linting）”取代口头规范**：凡是靠规则能查出的架构边界（如禁止 UI 层直连 DB、禁止新代码写裸 `print`），都不要只在文档里写“请勿这样做”，而要写进自定义 Linter，并且在报错信息里**直接告诉 Agent 应该怎么改**！

## 为什么同样一个 Agent，在 A 仓库百发百中，在 B 仓库寸步难行？

很多工程 VP 买完顶级 Coding Agent 订阅后困惑地发现：同一个模型在开源标准项目里表现像资深工程师，一放到自家 5 年历史的业务 Monorepo 里，就频频犯低级错误：
- 用 `npm test` 跑了半天报错，其实团队早已迁到 `pnpm --filter @app/billing test:unit`；
- 照着目录里一个 2 年前废弃的 `legacy_v1/auth.py` 抄了老套路，结果 PR 被人类审稿人整篇打回；
- 在 Controller 层直接拼了原生 SQL，违背了团队“只写在口头和 Slack 聊天记录里”的 Clean Architecture 分层约定。

OpenAI 工程团队在 2026 年公开的 *Harness Engineering* 实践中一语道破本质：**“从 Agent 的视角看，任何没有显式沉淀在仓库内、可被机器读取和校验的知识（Slack 讨论、Google Docs、老员工脑子里的默契），等同于根本不存在。”**

当 Agent 写代码卡壳时，平庸的做法是手动替它改完；**Harness Engineer 的做法是问自己：“仓库缺了什么导航、工具或自动化护栏，才让 Agent 走弯路？”——然后把这份护栏永久提交进仓库，让之后每一次人工与 Agent 变更都永久受益！**

## 让仓库对 Agent 可读的四大 Harness 支柱

```mermaid
flowchart TB
    subgraph P1["1. 渐进披露文档层 (Progressive Disclosure)"]
        ROOT["根 AGENTS.md (~80 行地图: 验收集命令 + 模块索引 + 红线)"]
        ROOT --> D1["docs/architecture/layers.md (分层依赖规则)"]
        ROOT --> D2["services/billing/AGENTS.md (局部目录专属约定)"]
        ROOT --> D3["docs/exec-plans/active/ (结构化任务规划与决议)"]
    end

    subgraph P2["2. 机械化架构守卫 (Mechanical Enforcement)"]
        LINT["自定义架构 Lint (AST 导入层级校验 + 规范化报错)"]
        STRUCT["结构化测试 (Schema / OpenAPI / 命名一致性检查)"]
    end

    subgraph P3["3. 自解释错误反馈 (Remediation-Guided Errors)"]
        ERR["报错信息 = 违规位置 + 违背原则 + 确切修复指引"]
    end

    subgraph P4["4. 定期熵减清洁 (Entropy & Doc-Drift GC)"]
        GC["CI 文档新鲜度检查 + 过期代码/僵尸规则清理任务"]
    end

    P1 --> AGENT["Coding Agent 运行时"]
    AGENT --> P2
    P2 --> P3
    P3 -- "一轮自愈修复" --> AGENT
    P4 -. "防止文档与架构腐化" .-> P1
```

### 支柱 1：`AGENTS.md`（与 `CLAUDE.md`）的黄金写作规范

2025–2026 年，由 Linux Foundation / Agentic AI Foundation 推动的 **`AGENTS.md`** 已成为跨工具（Codex、Claude Code、Cursor、Copilot、Amp 等）通用的仓库级 Agent 入口约定。写好它牢记 **“三写三不写”**：

**必须写（精炼到 80–120 行以内）**：
1. **单行可复制的确定性验证命令**：精准列出 Lint、TypeCheck、定向单测和全量测试命令（带正确包管理器与过滤参数）。
2. **目录地图与渐进索引指针**：3–8 行说明核心目录职责，并指向 `docs/architecture.md` 或各子服务下的局部 `AGENTS.md`（按需加载，不污染每轮基础上下文）。
3. **非显而易见的硬红线（Footguns）**：例如“严禁编辑 `gen/` 下自动生成文件”“所有金额必须用整数分 `amount_cents`，禁止 `float`”“本地测试绝不连外部真实支付环境”。

**绝对不要写**：
1. **不要把完整代码风格手册（如 4 空格缩进、双引号）写进 `AGENTS.md`**——那是 `ruff format` / `prettier` 确定性格式化器的活，别浪费 LLM 注意力去记标点！
2. **不要把整套微服务 API 百科全书贴进根文件**——超过 500 行后指令遵循率断崖式下跌，还会把所有子任务拖入高 Token 税。
3. **不要只写“尽量保持优雅/遵循最佳实践”的空话**——每一行都必须可验证、可操作。

#### 一份高质量的 `AGENTS.md` 模板示例

```markdown
# Repository Map for Coding Agents

## Quick Verification Commands (Run Before Finishing)
- Lint & format: `ruff check .`
- Type check: `pyright src tests`
- Fast targeted tests: `pytest --lf -x --tb=short -q`
- Architectural boundary gate: `python tools/arch_lint.py`

## Repository Layout & Deep Docs (Read Only When Relevant)
- `src/domain/`: Pure business rules & immutable entities (ZERO external I/O imports).
- `src/adapters/`: Database, HTTP, and LLM provider adapters.
- `src/api/`: HTTP routes & Pydantic request/response schemas.
- Deep guides:
  - Architecture & layer dependency rules: `docs/architecture.md`
  - Billing domain invariants & Saga rules: `src/billing/AGENTS.md`

## Hard Invariants (Never Violate)
1. Never use floating-point (`float`) for currency; always use integer `amount_cents`.
2. Never edit files under `src/generated/`; update `specs/openapi.yaml` and run `make codegen`.
3. Never delete or weaken existing assertions in `tests/` to make a bug fix pass.
```

### 支柱 2：把“口头架构规范”编译成带修复建议的自定义 Linter

人类团队常在文档里写“领域层 `domain/` 不允许直接导入数据库驱动或 `api/` 层”，结果不管是新人还是 Coding Agent，隔两周照样不小心违规。

Harness Engineering 的杀手锏是：**用 60 行 Python AST 写出仓库专属的 `arch_lint.py`，挂进 CI 和 Agent 的 Verifier 阶梯，并且在每条报错里直接写清“修复处方（Remediation Instruction）”！**

对比两条报错信息对 Coding Agent 的威力差距：
- **普通报错（差）**：`ARCH001: Forbidden import in src/domain/refund.py:4`
- **面向 Agent 的自解释报错（神级）**：
  ```text
  [ARCH001] Layer boundary violation in src/domain/refund.py:4
    Found: `from src.adapters.postgres import db_session`
    Rule: `src/domain/` must stay pure and cannot import from `src/adapters/` or `src/api/`.
    How to fix: Define a typing.Protocol port in `src/domain/ports.py`, inject it into the
    domain function, and implement the adapter inside `src/adapters/`.
    See: docs/architecture.md#dependency-inversion
  ```
Agent 看到后半段 `How to fix`，无需任何人工提示，**下一轮就能 100% 按照团队标准依赖倒置模式自动重构并通过门禁！**

### 支柱 3：把“防腐烂与文档漂移检测”放进 CI（对抗 Entropy）

多 Agent 高速写代码有一个被低估的副作用：**代码产出速度暴涨 5 倍后，如果缺乏自动清洁机制，过期模式和文档漂移也会以 5 倍速度堆积**。应对策略是把以下三项做成自动门禁：
1. **文档链接与命令鲜活检查**：CI 校验 `AGENTS.md` 中引用的所有文件路径和 `Makefile` 命令真实存在，防止 Agent 踩进过期指针。
2. **禁止新代码复制废弃模式**：对准备淘汰的旧模块（如 `legacy_v1/`），在 `arch_lint.py` 里拉黑新文件导入它（允许旧文件豁免白名单，严禁新增引用）。
3. **定期自动化“熵减清道夫（Garbage Collection Agent）”**：每周用后台低优先级 Agent 扫描重复工具函数、未覆盖的边界、过时注释并提小型整理 PR，防止技术债滚雪球。

## 实战代码：自带修复指引的 Python AST 架构边界 Linter (`arch_lint.py`)

```python
import ast
import sys
from dataclasses import dataclass
from pathlib import Path

# 声明严格的单向分层依赖规则：左侧目录禁止导入右侧任意前缀模块
FORBIDDEN_LAYER_IMPORTS: dict[str, tuple[str, ...]] = {
    "src/domain": ("src.adapters", "src.api", "httpx", "requests", "sqlalchemy", "psycopg"),
    "src/adapters": ("src.api",),
}

REMEDIATION_HINTS: dict[str, str] = {
    "src/domain": (
        "Define a narrow typing.Protocol interface in `src/domain/ports.py`, accept it via "
        "dependency injection, and place concrete DB/HTTP implementations under `src/adapters/`."
    ),
    "src/adapters": (
        "Move shared request/domain types into `src/domain/models.py` instead of importing from `src/api/`."
    ),
}


@dataclass(frozen=True)
class ArchViolation:
    file_path: str
    line: int
    imported_module: str
    layer: str
    remediation: str


def check_file_layer_boundaries(repo_root: Path, py_file: Path) -> list[ArchViolation]:
    rel = py_file.relative_to(repo_root).as_posix()
    matched_layer = next((layer for layer in FORBIDDEN_LAYER_IMPORTS if rel.startswith(f"{layer}/")), None)
    if matched_layer is None:
        return []

    forbidden = FORBIDDEN_LAYER_IMPORTS[matched_layer]
    tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=rel)
    violations: list[ArchViolation] = []

    for node in ast.walk(tree):
        modules: list[str] = []
        if isinstance(node, ast.Import):
            modules = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom) and node.module:
            modules = [node.module]

        for mod in modules:
            if any(mod == bad or mod.startswith(f"{bad}.") for bad in forbidden):
                violations.append(
                    ArchViolation(
                        file_path=rel,
                        line=node.lineno,
                        imported_module=mod,
                        layer=matched_layer,
                        remediation=REMEDIATION_HINTS[matched_layer],
                    )
                )
    return violations


def format_agent_friendly_report(violations: list[ArchViolation]) -> str:
    if not violations:
        return "ARCH_LINT OK: zero layer boundary violations."
    blocks = []
    for v in violations:
        blocks.append(
            f"[ARCH001] {v.file_path}:{v.line} — Forbidden import `{v.imported_module}` inside `{v.layer}/`.\n"
            f"  How to fix: {v.remediation}"
        )
    return "\n\n".join(blocks)
```

### 跨平台快速验证 `AGENTS.md` 引用的本地路径是否存在（防文档漂移）

```bash
# macOS / Linux (Bash)
python3 -B -c "
import re
from pathlib import Path
text = 'See docs/architecture.md and src/domain/ports.py'
refs = re.findall(r'\b(?:docs|src|tools)/[A-Za-z0-9_./-]+\.[a-z]+\b', text)
print('Referenced paths to verify in CI:', refs)
"
```

```powershell
# Windows (PowerShell)
python -B -c "
import re
text = 'See docs/architecture.md and src/domain/ports.py'
refs = re.findall(r'\b(?:docs|src|tools)/[A-Za-z0-9_./-]+\.[a-z]+\b', text)
print('Referenced paths to verify in CI:', refs)
"
```

## 工程权衡：文档引导 vs. 机械化 Linter 护栏

| 治理手段 | 适合承载哪类规则 | 失效率与维护成本 | 最佳组合方式 |
| --- | --- | --- | --- |
| **根 `AGENTS.md`（Map）** | 入口验证命令、目录结构、顶级领域红线与深层文档指针 | >150 行后失效率上升；需 CI 检查路径鲜活 | 始终保持精简，作为全局只读索引 |
| **子目录分层 `AGENTS.md`** | 特定微服务/模块的专有不变式（如支付幂等键规则） | 仅在进入该目录时按需加载，上下文零浪费 | 领域边界清晰的中大型 Monorepo 标配 |
| **格式化器与标准 Linter（`ruff`/`prettier`）** | 缩进、导入排序、语法风格、基础安全扫描 | 接近 0% 失效率，极低维护成本 | 交给确定性 CLI + pre-commit，绝不写进 Prompt |
| **自定义架构 Lint（带修复处方）** | 分层依赖禁止、废弃模块封禁、禁止 `float` 存金额、禁止改基线测试 | 0% 静默违规，Agent 见错即自愈 | **Harness Engineering 性价比最高的投资** |

## 自我检验

1. 某团队把公司 18 页的后端编码规范（含命名细节、注释模板、日志 JSON 字段、Git Commit 风格、所有微服务端口表）全部复制粘贴进根目录的 `AGENTS.md`（共 1,400 行），结果发现 Coding Agent 不仅每次启动多花 \$0.05 输入费，而且反而更频繁地遗漏关键业务红线。为什么？该怎么重构？

<details>
<summary>查看参考答案与解析</summary>

他们把 **`AGENTS.md` 写成了“大百科全书”而非“渐进披露地图”**：

- 1,400 行长文档严重稀释了模型注意力（关键红线淹没在命名和格式细节里），且其中大量内容（如其他 12 个微服务的端口表）与当前修复任务毫无关系。
- **重构方案**：
  1. 把格式与命名检查全部移交给 `ruff` / `eslint` / `commitlint` 等确定性工具；
  2. 把根目录 `AGENTS.md` 精简到 80–100 行，只保留通用验证命令、最高优先级红线和目录索引；
  3. 把各服务专属规范拆进 `services/<name>/AGENTS.md` 或 `docs/architecture/<topic>.md`，让 Agent 仅在触及对应目录时按需读取。

</details>

2. 为什么自定义架构 Linter 的报错信息里加上一句 `How to fix: ...` 对人类和 Coding Agent 都极具威力？

<details>
<summary>查看参考答案与解析</summary>

普通 Linter 报错只告诉你“错了”（`ARCH001 violation`），Agent 面对模糊报错往往会盲目猜 3 种错误修法（比如加 `# noqa` 绕过，或者把文件胡乱挪目录）。把**符合仓库架构惯例的具体修复指令**直接写进 Linter 诊断文本中，相当于在 Agent 最需要上下文的那一毫秒执行了精准的 **Just-in-Time Context Injection（按需即时知识注入）**，把多轮猜测压成 1 轮准确自愈，同时也成了新人入职最好的活教材。

</details>

3. 如果你的团队准备清理一个历史遗留模块 `src/legacy_auth/`，希望“现有老代码先不动，但严禁任何人或 Coding Agent 在新代码里再模仿或导入它”，最优雅的 Harness 工程做法是什么？

<details>
<summary>查看参考答案与解析</summary>

采用 **“基线豁免白名单（Ratchet / Baseline Allowlist）+ 架构 Lint 阻断 + 文档标注”** 三件套：

1. 在 `arch_lint.py` 中禁止所有文件导入 `src.legacy_auth`，但维护一份只减不增的 `LEGACY_ALLOWLIST`（仅包含当前已有的老调用者）；
2. 任何新建或修改的不在白名单里的文件一旦导入 `src.legacy_auth`，Lint 立刻报错并提示 `How to fix: Use src.auth_v2.verify_token instead (see docs/auth-v2.md)`；
3. 在 `src/legacy_auth/AGENTS.md` 顶部写明“已冻结废弃，勿作参考样例”，从源头切断 Agent 的错误模仿。

</details>

## 参考资料

- OpenAI Engineering, *Harness Engineering: Leveraging Codex in an Agent-First World* (2026): https://openai.com/index/harness-engineering/
- `AGENTS.md` Open Standard Specification: https://agents.md/
- Anthropic Engineering, *Claude Code Best Practices (`CLAUDE.md` & Verification)*: https://www.anthropic.com/engineering/claude-code-best-practices
- Martin Fowler / Birgitta Böckeler, *Harness Engineering & Architectural Fitness Functions*: https://martinfowler.com/
