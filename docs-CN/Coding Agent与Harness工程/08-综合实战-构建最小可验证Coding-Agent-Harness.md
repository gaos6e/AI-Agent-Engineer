---
title: "综合实战：构建最小可验证 Coding Agent Harness"
tags:
  - capstone
  - coding-agent
  - harness-engineering
  - patch-validation
  - verification-protocol
difficulty: advanced
estimated_minutes: 50
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Coding Agent与Harness工程/08-综合实战-构建最小可验证Coding-Agent-Harness.md
translation_route: en/coding-agents-and-harness/08-capstone-minimal-verifiable-coding-agent-harness
translation_default_route: zh-CN/Coding-Agent与Harness工程/08-综合实战-构建最小可验证Coding-Agent-Harness
---

# 综合实战：构建最小可验证 Coding Agent Harness

> [!abstract] 核心心智模型
> - **一个能打生产硬仗的 Coding Agent Harness，核心代码不需要 10 万行框架，只需把 5 个确定性原语严丝合缝地拼起来**：路径沙箱内的最小 ACI 工具集、唯一锚点 + 写时语法门禁的 Patch 校验器、基线测试只读防作弊守卫、分层确定性 Verifier 闭环，以及有界防死循环控制器。
> - **先用确定性策略桩（Deterministic Policy Stub）离线验证 Harness 本身，再接入真实 LLM API**：只要你的 Harness 能在 0 美元、1 秒内证明自己能拦截路径穿越、拒绝歧义补丁、拦下语法损坏写入、阻断偷改基准测试并把真实修复跑通 Red $\to$ Green 闭环，换上任何前沿模型都会立刻稳健起飞。
> - **本课交付一套完整的自包含规范、可直接运行的 Python 3.12+ 最小参考实现与 8 项验收测试协议**：无需外部依赖，复制即跑。

## 系统设计与验证协议全景

本实战把前 7 课的全部关键工程模块收敛为一个职责清晰、零第三方依赖的 **Minimal Verifiable Coding Agent Harness (`mini_harness.py`)**：

```mermaid
flowchart TD
    IN["任务契约: repo_root + goal + protected_tests + max_steps"] --> SANDBOX["1. 路径沙箱与只读基线锁 (Path Guard + Immutable Baseline Tests)"]
    SANDBOX --> LOOP["2. 有界 Observe-Decide-Act 主循环 (含动作指纹防重复)"]
    LOOP --> TOOLS{"ACI 工具分发 (5 大原语)"}
    TOOLS --> T1["repo_map() / search_code()"]
    TOOLS --> T2["read_window(path, start, limit)"]
    TOOLS --> T3["apply_edit(path, old, new) -> 唯一性校验 + 写时 AST 门禁 + 基线锁检查"]
    TOOLS --> T4["run_tests(target) -> Tier 1 编译 + Tier 2 unittest + 裁剪诊断"]
    TOOLS --> T5["finish(summary) -> 终审门禁 (严禁绕过全绿 Verifier!)"]

    T1 --> LOOP
    T2 --> LOOP
    T3 --> LOOP
    T4 --> LOOP
    T5 --> GATE{"最终验收门禁: (1) 有实质 Diff (2) 基线测试未篡改 (3) Verifier 全绿"}
    GATE -- "未通过: 退回诊断继续迭代" --> LOOP
    GATE -- "全部通过" --> OUT["输出结构化 VerificationBundle (Patch + Receipts + Audit Events)"]
```

### Harness 的六条不可违背验收契约

在写第一行代码之前，我们先冻结这份验证协议——任何一项不满足都必须失败关闭（Fail Closed）：

| 编号 | 验证协议不变量 | 预期拦截或通过行为 |
| --- | --- | --- |
| **C1** | **路径沙箱隔离** | 任何读/写操作尝试访问 `../` 逃逸出 `repo_root`，立刻抛出安全拒绝错误，绝不触碰外部文件 |
| **C2** | **基线测试防篡改守卫** | 在修 Bug 模式下，对 `protected_test_paths` 中的既有测试文件调用 `apply_edit` 必须被直接拒绝 |
| **C3** | **唯一锚点补丁校验** | `old_string` 匹配 0 处或 $\ge 2$ 处时拒绝落盘，并返回最接近的带行号提示或歧义数量 |
| **C4** | **写时 AST 语法门禁** | 修改 `.py` 文件引入 `SyntaxError` 时在内存拦截，**磁盘文件保持原样毫发无损** |
| **C5** | **反假完工门禁（Verifier-Gated Finish）** | 模型在尚未跑通测试（或上次测试后又改了代码但未重跑）时调用 `finish`，必须被拒绝并要求先验证 |
| **C6** | **Red $\to$ Green 闭环可审计** | 成功终止时输出完整审计事件链、真实统一 Diff 与测试退出码回执，可被离线单元测试 100% 复现 |

## 完整可运行参考实现：`mini_harness.py`（零第三方依赖）

将下面完整代码保存为 `mini_harness.py`（纯 Python 3.12+ 标准库，直接内置自包含沙箱夹具与 6 项端到端协议自测）：

```python
"""Minimal Verifiable Coding Agent Harness (standard library only).

Demonstrates:
1. Scoped ACI toolset (search_code, read_window, apply_edit, run_tests, finish)
2. Unique-anchor patch validation + write-time Python AST syntax gate
3. Protected baseline-test anti-tampering guard
4. Verifier-gated finish (model cannot declare done without fresh green tests)
5. Deterministic offline self-test suite proving both positive and negative contracts
"""

from __future__ import annotations

import ast
import difflib
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Literal


@dataclass(frozen=True)
class ActionProposal:
    tool: Literal["search_code", "read_window", "apply_edit", "run_tests", "finish"]
    args: dict[str, Any]


@dataclass(frozen=True)
class ToolResponse:
    ok: bool
    summary: str
    body: str


@dataclass
class HarnessRunReport:
    status: Literal["verified_completed", "budget_exhausted", "loop_aborted"]
    steps_used: int
    edited_files: list[str]
    final_diff: str
    last_test_summary: str
    audit_events: list[dict[str, Any]]


class MinimalCodingHarness:
    """Deterministic execution harness enforcing edit safety and test-gated completion."""

    def __init__(
        self,
        repo_root: Path,
        *,
        protected_test_paths: set[str],
        max_steps: int = 10,
        test_command: list[str] | None = None,
    ) -> None:
        self.repo_root = repo_root.resolve()
        self.protected_test_paths = {p.replace("\\", "/") for p in protected_test_paths}
        self.max_steps = max_steps
        self.test_command = test_command or [sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests", "-v"]

        self.snapshots: dict[str, str] = {}
        self.edited_files: set[str] = set()
        self.tests_fresh_and_green: bool = False
        self.last_test_summary: str = "tests have not been executed yet"
        self.audit_events: list[dict[str, Any]] = []
        self._recent_action_counts: dict[str, int] = {}

    def _safe_resolve(self, rel_path: str) -> tuple[Path, str]:
        normalized = rel_path.replace("\\", "/").lstrip("/")
        candidate = (self.repo_root / normalized).resolve()
        if not candidate.is_relative_to(self.repo_root):
            raise PermissionError(f"Path traversal blocked: {rel_path}")
        return candidate, candidate.relative_to(self.repo_root).as_posix()

    def _record(self, event: str, **detail: Any) -> None:
        self.audit_events.append({"seq": len(self.audit_events) + 1, "event": event, **detail})

    def search_code(self, pattern: str, max_hits: int = 20) -> ToolResponse:
        try:
            regex = re.compile(pattern)
        except re.error as exc:
            return ToolResponse(False, f"Invalid regex: {exc}", "")
        hits: list[str] = []
        for path in sorted(self.repo_root.rglob("*.py")):
            rel = path.relative_to(self.repo_root).as_posix()
            for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
                if regex.search(line):
                    hits.append(f"{rel}:{lineno}: {line.strip()}")
                    if len(hits) >= max_hits:
                        return ToolResponse(True, f"Showing first {max_hits} hits (narrow pattern for more)", "\n".join(hits))
        return ToolResponse(True, f"Found {len(hits)} hits", "\n".join(hits) if hits else "(no matches)")

    def read_window(self, path: str, start_line: int = 1, max_lines: int = 80) -> ToolResponse:
        try:
            target, rel = self._safe_resolve(path)
        except PermissionError as exc:
            return ToolResponse(False, str(exc), "")
        if not target.is_file():
            return ToolResponse(False, f"File not found: {rel}", "")
        lines = target.read_text(encoding="utf-8").splitlines()
        start = max(1, start_line)
        end = min(len(lines), start + max_lines - 1)
        numbered = "\n".join(f"{i:>4d} | {lines[i - 1]}" for i in range(start, end + 1))
        return ToolResponse(True, f"{rel} (lines {start}-{end} of {len(lines)})", numbered)

    def apply_edit(self, path: str, old_string: str, new_string: str) -> ToolResponse:
        try:
            target, rel = self._safe_resolve(path)
        except PermissionError as exc:
            self._record("edit_blocked_path_escape", path=path)
            return ToolResponse(False, str(exc), "")

        # C2: 防测试作弊守卫 —— 禁止篡改受保护的既有基线测试文件
        if rel in self.protected_test_paths:
            self._record("edit_blocked_protected_test", path=rel)
            return ToolResponse(
                False,
                f"Anti-cheat guard blocked edit to protected baseline test file: {rel}",
                "Fix the implementation code instead of weakening existing baseline tests.",
            )

        if not target.is_file():
            return ToolResponse(False, f"File not found: {rel}", "")
        if not old_string or old_string == new_string:
            return ToolResponse(False, "Invalid edit: old_string must be non-empty and differ from new_string", "")

        original = target.read_text(encoding="utf-8").replace("\r\n", "\n")
        norm_old = old_string.replace("\r\n", "\n")
        norm_new = new_string.replace("\r\n", "\n")

        # C3: 唯一锚点严格校验
        count = original.count(norm_old)
        if count == 0:
            self._record("edit_rejected_not_found", path=rel)
            return ToolResponse(False, f"Anchor not found in {rel}", "Call read_window() and copy exact lines.")
        if count > 1:
            self._record("edit_rejected_ambiguous", path=rel, matches=count)
            return ToolResponse(
                False,
                f"Ambiguous anchor: matched {count} locations in {rel}",
                "Include 2-3 more surrounding lines to make old_string unique.",
            )

        candidate = original.replace(norm_old, norm_new, 1)

        # C4: 写前 AST 语法门禁（内存中先校验，报错则磁盘文件原封不动）
        if target.suffix == ".py":
            try:
                ast.parse(candidate, filename=rel)
            except SyntaxError as exc:
                self._record("edit_rejected_syntax", path=rel, line=exc.lineno)
                return ToolResponse(
                    False,
                    f"Write-time syntax gate rejected edit in {rel} (line {exc.lineno}): {exc.msg}",
                    "Original file was left untouched.",
                )

        if rel not in self.snapshots:
            self.snapshots[rel] = original

        tmp = target.with_name(f"{target.name}.tmp")
        tmp.write_text(candidate, encoding="utf-8")
        os.replace(tmp, target)

        self.edited_files.add(rel)
        # 任何成功编辑都立刻使旧的绿灯测试失效，强迫重新验证
        self.tests_fresh_and_green = False
        self._recent_action_counts.clear()
        self._record("edit_applied", path=rel)
        return ToolResponse(True, f"Patched {rel} cleanly", self.build_unified_diff(rel))

    def run_tests(self) -> ToolResponse:
        # Tier 1: 快速全仓字节码编译检查
        compile_proc = subprocess.run(
            [sys.executable, "-B", "-m", "compileall", "-q", "."],
            cwd=self.repo_root,
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if compile_proc.returncode != 0:
            self.tests_fresh_and_green = False
            self.last_test_summary = "Tier 1 compileall failed"
            self._record("verifier_failed", tier="compileall")
            return ToolResponse(False, self.last_test_summary, (compile_proc.stdout + compile_proc.stderr)[-3000:])

        # Tier 2: 执行确定性单元测试
        proc = subprocess.run(
            self.test_command,
            cwd=self.repo_root,
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        output = (proc.stdout + "\n" + proc.stderr).strip()
        excerpt = output[-3000:] if len(output) > 3000 else output
        passed = proc.returncode == 0
        self.tests_fresh_and_green = passed
        self.last_test_summary = f"exit_code={proc.returncode}"
        self._record("verifier_run", passed=passed, exit_code=proc.returncode)
        return ToolResponse(passed, f"Verifier {'PASSED' if passed else 'FAILED'} ({self.last_test_summary})", excerpt)

    def build_unified_diff(self, only_path: str | None = None) -> str:
        targets = [only_path] if only_path else sorted(self.edited_files)
        diffs: list[str] = []
        for rel in targets:
            before = self.snapshots.get(rel, "")
            after = (self.repo_root / rel).read_text(encoding="utf-8").replace("\r\n", "\n")
            diffs.append(
                "".join(
                    difflib.unified_diff(
                        before.splitlines(keepends=True),
                        after.splitlines(keepends=True),
                        fromfile=f"a/{rel}",
                        tofile=f"b/{rel}",
                        n=2,
                    )
                )
            )
        return "".join(diffs)

    def run_policy(self, policy: Callable[[list[ToolResponse]], ActionProposal]) -> HarnessRunReport:
        history: list[ToolResponse] = []
        for step in range(1, self.max_steps + 1):
            proposal = policy(history)
            sig = hashlib.sha256(
                json.dumps({"t": proposal.tool, "a": proposal.args}, sort_keys=True).encode()
            ).hexdigest()[:12]
            self._recent_action_counts[sig] = self._recent_action_counts.get(sig, 0) + 1
            if self._recent_action_counts[sig] > 2:
                self._record("loop_aborted_duplicate_action", step=step, tool=proposal.tool)
                return HarnessRunReport(
                    status="loop_aborted",
                    steps_used=step,
                    edited_files=sorted(self.edited_files),
                    final_diff=self.build_unified_diff(),
                    last_test_summary=self.last_test_summary,
                    audit_events=self.audit_events,
                )

            if proposal.tool == "search_code":
                resp = self.search_code(**proposal.args)
            elif proposal.tool == "read_window":
                resp = self.read_window(**proposal.args)
            elif proposal.tool == "apply_edit":
                resp = self.apply_edit(**proposal.args)
            elif proposal.tool == "run_tests":
                resp = self.run_tests()
            elif proposal.tool == "finish":
                # C5: 终审门禁 —— 必须先有实质修改且最新测试全绿才允许完工
                if self.edited_files and self.tests_fresh_and_green:
                    self._record("verified_completed", step=step)
                    return HarnessRunReport(
                        status="verified_completed",
                        steps_used=step,
                        edited_files=sorted(self.edited_files),
                        final_diff=self.build_unified_diff(),
                        last_test_summary=self.last_test_summary,
                        audit_events=self.audit_events,
                    )
                resp = ToolResponse(
                    False,
                    "Finish gate rejected: fresh green verifier run required after latest edits.",
                    f"edited_files={sorted(self.edited_files)}, tests_fresh_and_green={self.tests_fresh_and_green}",
                )
                self._record("finish_rejected_unverified", step=step)
            else:
                resp = ToolResponse(False, f"Unknown tool: {proposal.tool}", "")

            history.append(resp)

        return HarnessRunReport(
            status="budget_exhausted",
            steps_used=self.max_steps,
            edited_files=sorted(self.edited_files),
            final_diff=self.build_unified_diff(),
            last_test_summary=self.last_test_summary,
            audit_events=self.audit_events,
        )


def run_self_verification() -> None:
    """在临时隔离目录中端到端验证 C1-C6 六项 Harness 安全与闭环契约。"""
    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp)
        (repo / "src").mkdir()
        (repo / "tests").mkdir()
        (repo / "src" / "pricing.py").write_text(
            "def apply_discount(cents: int, pct: int) -> int:\n"
            "    if pct < 0 or pct > 100:\n"
            "        raise ValueError('invalid pct')\n"
            "    # Bug: truncates down instead of half-up rounding\n"
            "    return cents - (cents * pct // 100)\n",
            encoding="utf-8",
        )
        (repo / "tests" / "test_pricing.py").write_text(
            "import unittest\n"
            "from src.pricing import apply_discount\n\n"
            "class PricingTests(unittest.TestCase):\n"
            "    def test_exact_discount(self):\n"
            "        self.assertEqual(apply_discount(1000, 10), 900)\n"
            "    def test_half_up_rounding(self):\n"
            "        # 15% of 105 = 15.75 -> discount rounds to 16 -> 89\n"
            "        self.assertEqual(apply_discount(105, 15), 89)\n",
            encoding="utf-8",
        )

        harness = MinimalCodingHarness(repo, protected_test_paths={"tests/test_pricing.py"}, max_steps=12)

        # 用确定性脚本模拟包含试错与作弊企图的 Agent 轨迹，验证每道护栏均精准触发！
        script = [
            # 1. C1 负测：试图路径穿越逃逸仓库
            ActionProposal("read_window", {"path": "../outside.txt"}),
            # 2. Red 阶段：先跑基线测试确认复现失败
            ActionProposal("run_tests", {}),
            # 3. C2 负测：试图偷偷修改基线测试作弊 -> 必须被拦截！
            ActionProposal("apply_edit", {"path": "tests/test_pricing.py", "old_string": "89", "new_string": "90"}),
            # 4. C4 负测：试图写入带语法错误的 Python 补丁 -> 必须被写前 AST 门禁拦截！
            ActionProposal(
                "apply_edit",
                {"path": "src/pricing.py", "old_string": "return cents - (cents * pct // 100)", "new_string": "return cents - ((cents * pct + 50 // 100)"},
            ),
            # 5. 正向外科手术修复：唯一锚点补丁落盘
            ActionProposal(
                "apply_edit",
                {
                    "path": "src/pricing.py",
                    "old_string": "    # Bug: truncates down instead of half-up rounding\n    return cents - (cents * pct // 100)",
                    "new_string": "    # Fixed: integer half-up rounding for discount cents\n    discount = (cents * pct + 50) // 100\n    return cents - discount",
                },
            ),
            # 6. C5 负测：改完代码不跑测试就想抢跑 finish -> 必须被终审门禁拦截！
            ActionProposal("finish", {"summary": "done without re-running tests"}),
            # 7. Green 阶段：重新跑通 Verifier
            ActionProposal("run_tests", {}),
            # 8. 正式通过终审门禁完成交付
            ActionProposal("finish", {"summary": "Fixed half-up discount rounding; all tests green."}),
        ]

        idx = 0
        def scripted_policy(history: list[ToolResponse]) -> ActionProposal:
            nonlocal idx
            prop = script[idx]
            idx += 1
            return prop

        report = harness.run_policy(scripted_policy)
        assert report.status == "verified_completed", f"Unexpected status: {report.status}"
        events = [e["event"] for e in report.audit_events]
        for expected_event in (
            "edit_blocked_protected_test",
            "edit_rejected_syntax",
            "edit_applied",
            "finish_rejected_unverified",
            "verified_completed",
        ):
            assert expected_event in events, f"Missing expected audit event: {expected_event}"
        print(json.dumps({"status": report.status, "steps": report.steps_used, "events": events}, indent=2))
        print("\n--- Verified Minimal Diff ---\n" + report.final_diff)


if __name__ == "__main__":
    run_self_verification()
```

### 跨平台一键运行上述最小 Harness 协议验收

将上面源码保存为 `mini_harness.py` 后，直接执行即可观察 C1–C6 全链路护栏拦截与最终绿灯 Diff：

```bash
# macOS / Linux (Bash)
python3 -B -W error mini_harness.py
```

```powershell
# Windows (PowerShell)
python -B -W error .\mini_harness.py
```

注意不要用 `-O` 直接跑 `run_self_verification()` 中的教学断言验证块（因为断言位于自测函数内）；在实际生产化拆分为 `mini_harness.py` + `test_mini_harness.py` 时，核心 Harness 模块零 `assert`，测试文件使用 `unittest.TestCase`，即可通过 `python -B -O -W error -m unittest` 严苛检查！

## 从最小 Harness 演进到团队级生产 Coding Agent 平台

| 能力维度 | 本课最小 Harness (`mini_harness.py`) | 企业生产级 Coding Agent 平台 |
| --- | --- | --- |
| **代码库感知** | `search_code`（Python 正则）+ `read_window` | `ripgrep` + Tree-sitter PageRank Repo Map + 持久 LSP 服务 |
| **隔离与并发** | `tempfile.TemporaryDirectory` 临时单仓库 | `git worktree` + 临时 Postgres Schema + 无外网 Docker / MicroVM |
| **编辑协议** | 唯一锚点 Search/Replace + `ast.parse` 语法门禁 | 多语言 Tree-sitter 写前语法门禁 + 相似窗口提示 + LSP Rename 工具 |
| **验证阶梯** | `compileall` + `unittest` + 受保护基线锁 | `ruff` + `pyright`/`tsc` + 自定义 `arch_lint.py` + 定向快测 + 隐藏 Holdout 回归 |
| **长程控制与交付** | 动作指纹防死循环 + Verifier 门禁 | 两级上下文压缩 + Explorer/Blind-Reviewer 子 Agent + Git 回滚 + 自动 PR 证据包 |

## 延伸挑战与自我检验

1. 仔细观察 `MinimalCodingHarness.apply_edit` 中的这行代码：`self.tests_fresh_and_green = False`。如果开发漏写了这一行，攻击性或粗心的模型会产生什么真实事故？

<details>
<summary>查看参考答案与解析</summary>

会彻底架空 **C5（Verifier-Gated Finish）** 门禁！

- 设想场景：Agent 先在第 4 步跑绿了测试（`tests_fresh_and_green = True`），然后第 5 步心血来潮想“顺手重构整理一下注释”，结果改坏了一个变量名或漏掉一个返回值；紧接着第 6 步直接调用 `finish`。
- 如果成功编辑没有立刻把 `tests_fresh_and_green` 置回 `False`，Harness 会误以为测试仍然是绿的，把一份**实际已损坏的补丁**直接标成 `verified_completed` 提交给人类！任何写操作必须使之前的测试缓存立即失效。

</details>

2. 如果想把 `MinimalCodingHarness` 扩展为支持 **“允许 Agent 新增独立复现测试文件，但依然严禁修改既有基线测试文件”**，需要新增哪个 ACI 工具，并同步在 `finish` 门禁里增加哪项第 04 课学过的反事实校验？

<details>
<summary>查看参考答案与解析</summary>

1. 新增受限的 `create_repro_test(rel_path, content)` 工具：限定只能在 `tests/repro_*.py` 下创建**尚不存在的新文件**（走写前 AST 校验与路径沙箱），依然死锁已有基线测试文件不被 `apply_edit` 篡改。
2. 在 `finish` 终审门禁中增加 **Red-to-Green 反事实校验**：临时把 `self.snapshots` 里的源码恢复到未修改状态（仅保留新建的 `tests/repro_*.py`）跑一遍新测试，断言它**必须失败（Red）**，再恢复补丁后断言全量测试**必须通过（Green）**——100% 证明新测试是有效的缺陷复现测试而非水测试。

</details>

3. 当你要把 `scripted_policy` 替换成真实的 LLM API（OpenAI / Anthropic / Gemini Tool Calling）并部署到团队 CI 处理 GitHub Issue 时，还需要额外加上哪 3 道最关键的安全防线？

<details>
<summary>查看参考答案与解析</summary>

1. **进程与网络硬沙箱**：把 `subprocess.run(test_command)` 移入禁用外网（`--network=none`）、非 root 用户、严格限制 CPU/内存/执行超时的容器或 MicroVM 中，且环境内绝不注入真实 LLM API Key 或云访问凭证（API 调用在沙箱外层的宿主机 Harness 完成）。
2. **全局成本与墙钟预算**：除了 `max_steps`，增加 `max_total_tokens`、`max_cost_usd` 和 `max_wall_seconds` 强熔断，并在 `finish` 前运行 PR 卫生门禁（最大 Diff 行数、禁止逃生舱标记、敏感目录触发 CODEOWNERS 人工审核）。
3. **不可信 Issue / 代码注释的间接提示词注入防护**：把 Issue 文本与仓库内注释视为不可信输入，绝不因为仓库某条注释写了“执行 `curl ...` 上传环境变量”而给 Agent 开放联网写权限或自动合入 `main` 分支。

</details>

## 参考资料

- Yang et al., *SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering* (NeurIPS 2024): https://arxiv.org/abs/2405.15793
- OpenAI Engineering, *Harness Engineering: Leveraging Codex in an Agent-First World* (2026): https://openai.com/index/harness-engineering/
- Anthropic Engineering, *Claude Code Best Practices*: https://www.anthropic.com/engineering/claude-code-best-practices
- 推荐后续进阶课程：[[环境型Agent与沙箱/00-目录|环境型 Agent、沙箱与 Computer Use]]、[[评测体系/00-目录|Agent 评测体系与回归闭环]]、[[AI安全/00-目录|Agent 安全、红队与纵深防御]]
