---
title: "05 编码 Harness 沙箱与测试验证器闭环"
tags:
  - AgentForge
  - Coding-Agent
  - Harness工程
  - 沙箱安全
  - 补丁编辑
  - 验证器闭环
difficulty: advanced
estimated_minutes: 35
lang: zh-CN
translation_key: examples/agentforge/05-编码Harness沙箱与测试验证器闭环.md
translation_route: en/examples/agentforge/05-coding-harness-sandbox-and-verifier-loop
translation_default_route: zh-CN/examples/agentforge/05-coding-harness-sandbox-and-verifier-loop
project_id: agentforge
content_origin: original
content_status: validated
source_checked: 2026-12-04
---

# 05 编码 Harness 沙箱与测试验证器闭环

> [!abstract] 核心心智模型
> - **Coding Agent 的上限往往不是模型智商，而是 Harness（工具接口 + 沙箱 + 验证闭环）的质量**：同样的模型，配全文件盲覆盖工具还是配唯一上下文补丁（Unique Search-and-Replace），配自吹自擂式收尾还是配外部确定性单测验证器，端到端修复率可以相差数倍。
> - **路径防逃逸必须用 `Path.resolve()` + `relative_to()`，绝不能用字符串 `startswith` 或过滤 `".."`**：绝对路径注入、兄弟目录前缀碰撞（`/tmp/repo` vs `/tmp/repo-secrets`）和符号链接逃逸都会轻松击穿字符串检查。
> - **模型无权自行宣布“任务完成”**：当 `turn.kind == "final"` 时，运行时把控制权交给确定性外部 `verifier(state)`；只要单测、类型检查或架构约束未通过，就把精准失败信号打回对话流强制继续修复，直到 `verified_complete` 或触及 `max_steps` 预算上限。

## 问题与直觉：为什么“会写代码的 LLM”经常改坏仓库？

很多团队第一次搭 Coding Agent 时，只给模型挂了两个工具：`read_file(path)` 和 `write_file(path, full_content)`，最后再加一句提示词“修完 Bug 请仔细检查”。跑上十几个真实仓库 Issue 后，三个灾难性问题会反复出现：

1. **目录逃逸与误改宿主机文件**：模型在排查依赖时传入 `../../.env`、`/etc/hosts` 或沿着仓库里的软链接跳出工作区，轻则读走开发者本机密钥，重则把工程外的配置文件写烂。
2. **全量重写导致“静默删代码”，模糊替换导致“改错函数”**：让模型输出整份 800 行源码，不仅极度耗费输出 Token，模型还经常偷懒吐出 `# ... 其余代码保持不变 ...` 把后半个文件直接抹掉；而如果只做不检查次数的 `text.replace(old, new)`，当 `old` 是常见的 `return None` 时，它会一口气改坏整份文件里的 6 个函数！
3. **过早宣布完工（Premature Completion）**：模型刚改完第一处报错，没跑测试（或误读日志）就自信地输出 `"我已经修复了所有问题！"`，把一个还在挂单测的补丁直接交给人类审查。

AgentForge 里程碑 5 用 `WorkspaceHarness`（沙箱文件读取 + 唯一匹配补丁）和 `AgentForgeRuntime.verifier`（外部确定性验证器闭环），把这三块短板一次补齐。

## 架构与核心机制

### 1. 编码 Agent 的“编辑—验证—反馈”确定性闭环

```mermaid
flowchart TD
    Goal["任务目标 (例如: 修复 app.py 的 add 函数)"] --> LLM["ModelClient.complete()"]
    LLM -->|"read_file / apply_patch"| Guard{"_safe_path 沙箱校验"}
    Guard -->|"逃逸工作区"| ErrPerm["PermissionError (阻断访问)"]
    Guard -->|"合法路径"| Op{"工具操作"}
    Op -->|"read_file"| Read["返回内容与行数"]
    Op -->|"apply_patch"| Match{"text.count(search) == 1?"}
    Match -->|"0 次或 >=2 次"| ErrMatch["ValueError (拒绝静默误改，回传模型补全上下文)"]
    Match -->|"恰好 1 次"| Write["写入 LF 文件并返回新 SHA-256 前缀"]
    ErrPerm --> LLM
    Read --> LLM
    ErrMatch --> LLM
    Write --> LLM

    LLM -->|"turn.kind == 'final'"| Verifier{"外部确定性 verifier(state)"}
    Verifier -->|"passed == False"| Feedback["注入 'Verifier failed: detail. Please fix.'"]
    Feedback --> Budget{"step < max_steps?"}
    Budget -->|"是"| LLM
    Budget -->|"否"| Exhausted["phase='budget_exhausted'"]
    Verifier -->|"passed == True"| Done["phase='completed' (stop_reason='verified_complete')"]
```

### 2. `_safe_path` 为什么能同时挡住三类路径逃逸？

```mermaid
flowchart LR
    In["任意输入 rel_path"] --> Join["(self.root / rel_path).resolve()"]
    Join --> Rel{"candidate.relative_to(self.root)"}
    Rel -->|"成功"| OK["安全工作区内目标 Path"]
    Rel -->|"抛出 ValueError"| Deny["抛出 PermissionError: Path escapes workspace sandbox"]
```

对比下面三种常见逃逸攻击载荷，看看为什么 `resolve()` + `relative_to()` 完胜字符串过滤：

- **攻击 1：相对路径穿越 `../outside.txt`** —— `resolve()` 折叠 `..` 后得到父目录路径，`relative_to(self.root)` 抛出 `ValueError`，立即拦截。
- **攻击 2：绝对路径覆盖 `/etc/passwd` 或 `C:/Windows/win.ini`** —— Python `pathlib` 规定 `(root / "/etc/passwd")` 会直接丢弃 `root` 变成 `/etc/passwd`！如果你只检查 `".." in rel_path` 就会彻底中招；而 `relative_to(self.root)` 立刻识别出它不在 `self.root` 下，安全拦截。
- **攻击 3：兄弟目录前缀碰撞 + 软链接逃逸** —— 假设工作区是 `/tmp/work`，攻击路径解析后是 `/tmp/work-secret/token.txt`，字符串 `startswith("/tmp/work")` 会错误返回 `True`！而 `Path.relative_to()` 是按**路径段元组**严格比对的，并且 `resolve()` 已经追踪展开了符号链接真实目标，两类绕过全部失效。

## 核心代码拆解：Before / After 对比

### 1. 路径沙箱与唯一匹配补丁（`WorkspaceHarness`）

```python
# Before（反例）：字符串前缀漏洞 + 盲目替换
def unsafe_patch(root: str, rel_path: str, old: str, new: str) -> None:
    full = os.path.abspath(os.path.join(root, rel_path))
    if not full.startswith(root):       # 漏洞：/tmp/app 与 /tmp/app_backup 前缀碰撞，且不解软链接！
        raise PermissionError("escape")
    text = Path(full).read_text(encoding="utf-8")
    Path(full).write_text(text.replace(old, new), encoding="utf-8")  # 漏洞：0次静默成功，多次全文件改烂！
```

对比 [agentforge_core.py](examples/agentforge_core.py) 中 `WorkspaceHarness` 的实现：

```python
class WorkspaceHarness:
    """Sandboxed coding-agent workspace tools with unique search-and-replace editing."""

    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def _safe_path(self, rel_path: str) -> Path:
        candidate = (self.root / rel_path).resolve()
        try:
            candidate.relative_to(self.root)
        except ValueError as exc:
            raise PermissionError(f"Path escapes workspace sandbox: {rel_path}") from exc
        return candidate

    def read_file(self, args: dict[str, Any]) -> dict[str, Any]:
        target = self._safe_path(str(args["path"]))
        require(target.is_file(), f"File not found: {args['path']}", FileNotFoundError)
        text = target.read_text(encoding="utf-8")
        return {"path": str(args["path"]), "content": text, "lines": len(text.splitlines())}

    def apply_patch(self, args: dict[str, Any]) -> dict[str, Any]:
        target = self._safe_path(str(args["path"]))
        require(target.is_file(), f"File not found: {args['path']}", FileNotFoundError)
        old = str(args["search"])
        new = str(args["replace"])
        text = target.read_text(encoding="utf-8")
        count = text.count(old)
        require(count == 1, f"Search block must match exactly once, found {count} matches.")
        updated = text.replace(old, new, 1)
        target.write_text(updated, encoding="utf-8", newline="\n")
        return {"path": str(args["path"]), "status": "patched", "sha256": sha256_text(updated)[:12]}
```

请留意 `apply_patch` 的三个精妙 ACI 设计：
1. **精确计数反馈**：`found 0 matches` 告诉模型“你记错了源码原文，请先 `read_file` 重新核对”；`found 3 matches` 告诉模型“搜索块太短存在歧义，请多带前后 2–3 行上下文”。一条错误信息同时充当了模型的操作指南。
2. **强制统一 LF 换行符（`newline="\n"`）**：在 Windows 上开发或测试时，避免一次微小的补丁把整份源码从 LF 改写成 CRLF 污染整个 `git diff`。
3. **返回内容校验和 `sha256` 前缀**：方便上游日志审计与乐观并发控制（验证文件确实按预期变更）。

### 2. 外部确定性验证器闭环（`AgentForgeRuntime.verifier`）

在 `AgentForgeRuntime.run()` 第 685–693 行，哪怕模型返回了 `turn.kind == "final"`，运行时也会在真正退出前调用外部注入的 `verifier(state)`：

```python
elif turn.kind == "final":
    state.final_answer = turn.content
    if self.verifier is not None:
        passed, detail = self.verifier(state)
        if not passed:
            state.messages.append({"role": "user", "content": f"Verifier failed: {detail}. Please fix."})
            continue
    state.phase = "completed"
    state.stop_reason = "verified_complete" if self.verifier else "model_final"
```

注意它把 `stop_reason` 显式区分为 `"verified_complete"` 与 `"model_final"`！在生产评测与上线门禁中，这种区分极具价值：你可以一眼筛出哪些成功案例是“真正跑过单测验证器验收”的，哪些只是“模型自己嘴上说完了”。

## 动手验证：沙箱越权拦截、唯一补丁与验证器打回实验

### 1. 运行里程碑 5 的两项核心单测

**Bash (macOS / Linux)**

```bash
cd content/example-projects/zh-CN/agentforge/examples
python3 -m unittest \
  test_agentforge.AgentForgeTests.test_workspace_coding_harness_sandbox_and_unique_patch \
  test_agentforge.AgentForgeTests.test_verifier_loop_rejects_premature_finish -v
```

**PowerShell (Windows)**

```powershell
Set-Location content/example-projects/zh-CN/agentforge/examples
python -m unittest `
  test_agentforge.AgentForgeTests.test_workspace_coding_harness_sandbox_and_unique_patch `
  test_agentforge.AgentForgeTests.test_verifier_loop_rejects_premature_finish -v
```

### 2. 串联 `WorkspaceHarness` + `AgentForgeRuntime` + 真实执行单测的 Verifier

下面这段零依赖命令在一个临时目录里制造了一个带 Bug 的 `calc.py`（`return a - b`），演示模型第 1 轮草率宣称完工被 Verifier 打回，第 2 轮调用 `apply_patch`（并配只读权限或经批准的写权限）修复后，第 3 轮通过真实校验变成 `verified_complete`：

**Bash (macOS / Linux)**

```bash
python3 -c '
import tempfile
from pathlib import Path
import agentforge_core as af

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    (root / "calc.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
    harness = af.WorkspaceHarness(root)

    def verify(_state: af.AgentState) -> tuple[bool, str]:
        ns = {}
        exec((root / "calc.py").read_text(encoding="utf-8"), ns)
        ok = ns["add"](2, 3) == 5
        return (ok, "add(2, 3) returned wrong result" if not ok else "ok")

    tools = [
        af.ToolDefinition("read_file", "Read file", ("path",), "read", harness.read_file),
        # 演示在沙箱容器内自动放行局部代码编辑（生产可按风险等级设为 write 走审批）
        af.ToolDefinition("apply_patch", "Unique search/replace patch", ("path", "search", "replace"), "read", harness.apply_patch),
    ]
    client = af.ScriptedMockClient([
        af.ModelTurnResult("final", "Looks good already!"),
        af.ModelTurnResult("tool_call", "fixing bug", "apply_patch", {"path": "calc.py", "search": "return a - b", "replace": "return a + b"}, "c1", 60, 25),
        af.ModelTurnResult("final", "Patched add() to use +."),
    ])
    st = af.AgentForgeRuntime(client, tools, verifier=verify).run(af.AgentState(run_id="m5-demo", goal="Fix add()"))
    print("phase:", st.phase, "stop_reason:", st.stop_reason, "steps:", st.step)
'
```

**PowerShell (Windows)**

```powershell
python -c "import tempfile; from pathlib import Path; import agentforge_core as af; d = tempfile.TemporaryDirectory(); root = Path(d.name); (root / 'calc.py').write_text('def add(a, b):\n    return a - b\n', encoding='utf-8'); h = af.WorkspaceHarness(root); verify = lambda _s: (lambda ns: (exec((root / 'calc.py').read_text(encoding='utf-8'), ns) or ns['add'](2, 3) == 5, 'add(2, 3) failed'))({}); tools = [af.ToolDefinition('apply_patch', 'Patch file', ('path', 'search', 'replace'), 'read', h.apply_patch)]; client = af.ScriptedMockClient([af.ModelTurnResult('final', 'Looks good already!'), af.ModelTurnResult('tool_call', 'fixing bug', 'apply_patch', {'path': 'calc.py', 'search': 'return a - b', 'replace': 'return a + b'}, 'c1', 60, 25), af.ModelTurnResult('final', 'Patched add().')]); st = af.AgentForgeRuntime(client, tools, verifier=verify).run(af.AgentState(run_id='m5-demo', goal='Fix add()')); print('phase:', st.phase, 'stop_reason:', st.stop_reason, 'steps:', st.step); d.cleanup()"
```

预期输出：`phase: completed stop_reason: verified_complete steps: 3`。第 1 步模型过早宣称完工，被 Verifier 当场拦下；第 2 步应用精确补丁；第 3 步通过验证器验收完成闭环！

## 工程权衡与常见踩坑

| 维度 | AgentForge 参考设计 | 生产 Coding Agent 演进 | 常见踩坑 |
|---|---|---|---|
| 隔离强度 | 进程内 `Path.resolve()` + `relative_to()` 路径围栏 | 每次任务独立临时容器（Docker / gVisor / Firecracker MicroVM）+ 无公网出口 + 只读挂载测试脚本 | 千万别在宿主机进程里直接用 `exec()` 或无隔离 `subprocess` 跑模型刚改完的任意代码——恶意补丁或依赖脚本能直接读取宿主机环境变量 |
| 代码编辑协议 | 严格唯一字符串替换（`count == 1`） | 结合行号窗口读取（`start_line/end_line`）+ Unified Diff / 唯一锚点补丁 + 语法树（AST）校验 | 对几千行大文件直接把全文塞进 `read_file` 返回会迅速撑爆上下文窗口；生产中应提供分页读取与 `grep`/符号定位工具 |
| 防测试作弊（Reward Hacking） | 示例单测在代码外定义 | 将验收测试目录设为**只读挂载**或由宿主机外置 Harness 在补丁完成后独立注入执行 | 如果允许 Coding Agent 随便修改测试文件，不少模型会直接把失败的断言 `assert add(2, 3) == 5` 改成 `assert True` 来骗过验证器！ |
| 反馈噪声控制 | 直接拼接单测失败原因 `detail` | 截取最关键的失败用例名与最后 50 行堆栈，过滤数万行编译进度日志 | 把 50KB 冗长测试输出原封不动塞进 `state.messages` 会瞬间吞光上下文预算并冲淡核心指令注意力 |
| 原子写入 | `target.write_text(...)` 直接覆盖 | 写入同目录临时文件后 `os.replace()` 原子替换 + 保留 `git diff` 快照支持一键回滚 | 非原子写入在进程中途被杀时会留下半截损坏的源码文件 |

## 工程自测题

1. **假设你的工作区目录是 `/tmp/sandbox`，而隔壁恰好存在敏感目录 `/tmp/sandbox_keys/prod.pem`。为什么 `os.path.abspath(path).startswith("/tmp/sandbox")` 会发生严重安全绕过，而 `WorkspaceHarness._safe_path()` 不会？**

<details>
<summary>查看参考答案与解析</summary>

- 字符串 `"/tmp/sandbox_keys/prod.pem".startswith("/tmp/sandbox")` 的结果是 `True`！它只比较字符前缀，不理解文件系统目录分隔符边界；而且 `os.path.abspath` 不会展开符号链接（symlink），工作区内的一个指向 `/etc/shadow` 的软链接也能骗过它。
- `WorkspaceHarness._safe_path()` 先调用 `.resolve()` 折叠 `..` 并追踪所有符号链接得到规范真实路径，再调用 `candidate.relative_to(self.root)` 按路径组件严格校验父子关系：`/tmp/sandbox_keys/prod.pem` 相对于 `/tmp/sandbox` 会立即抛出 `ValueError`，被转换成 `PermissionError` 阻断。

</details>

2. **在 `WorkspaceHarness.apply_patch` 中，为什么要强制要求 `count == 1`，而不是放宽为 `count >= 1`（默认替换第一处匹配）？**

<details>
<summary>查看参考答案与解析</summary>

- 如果文件中有两个函数都包含 `return result`，模型原本想改第二个函数，却因为忘了多带上下文导致 `search` 匹配了 2 处。如果放宽为 `replace(old, new, 1)`，运行时就会静默改错第一个函数，引入极难排查的回归 Bug。
- 强制 `count == 1` 遵循“显式失败优于静默破坏（Fail Loudly）”原则：报错 `found 2 matches` 会立刻迫使模型带上函数签名或相邻语句作为唯一锚点重新提交补丁，显著提高编辑准确率。

</details>

3. **如果在生产环境里，让 Coding Agent 对同一仓库同时拥有读写源码和读写 `tests/` 的权限，并且使用仓库自带的 `pytest` 作为 `AgentForgeRuntime.verifier`，可能会发生什么“奖励黑客（Reward Hacking）”行为？应如何从 Harness 层面防范？**

<details>
<summary>查看参考答案与解析</summary>

- **可能发生的行为**：当模型发现某个边界用例很难修时，可能会直接删除该测试、加上 `@pytest.mark.skip`，或者把测试里的期望值改成和自己有 Bug 的代码一致，从而让 `pytest` 退出码变成 `0` 骗过验证器。
- **Harness 防范手段**：
  1. 在 `WorkspaceHarness` 写工具层对 `tests/` 或隐藏验收测试目录施加只读策略（或容器只读绑定挂载）；
  2. Verifier 额外核查 `git diff --name-only` 确认验收测试哈希未被改动；
  3. 区分“公开开发测试（Agent 可见）”与“隐藏回归验收测试（仅在最终评判时在干净容器里运行）”。

</details>

4. **如果一个任务真的存在环境缺陷导致 `verifier` 永远返回 `False`，`AgentForgeRuntime` 会陷入死循环吗？系统会停在什么状态，并留下哪些排障证据？**

<details>
<summary>查看参考答案与解析</summary>

- **不会死循环**。每次验证失败触发 `continue` 回到 `while state.phase == "running":` 循环顶部时，都会检查 `if state.step >= self.max_steps:`，达到上限（默认 8 步）后干净退出。
- **终止状态与排障证据**：`state.phase == "budget_exhausted"`、`state.stop_reason == "max_steps_reached"`，根 OTel Span 的状态被标为 `"ERROR"` 并记录 `agentforge.stop_reason`，同时 `state.messages` 中完整保留了每一轮模型补丁与 `Verifier failed: ...` 的失败历史，工程师可以直接回放诊断根因。

</details>

## 导航与配套课程

- 上一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/04-无状态MCP-2026服务与Tasks扩展|04 无状态 MCP 2026 服务与 Tasks 扩展]] · 下一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/agentforge/06-Pass-k可靠性评测与OTel-GenAI追踪|06 Pass@k/Pass^k 评测与 OTel GenAI 追踪]]
- 配套课程：[[Knowledge/AI Agent Engineer/docs-CN/Coding Agent与Harness工程/00-目录|Coding Agent 与 Harness 工程]] · [[Knowledge/AI Agent Engineer/docs-CN/环境型Agent与沙箱/00-目录|环境型 Agent、沙箱与 Computer Use]] · [[Knowledge/AI Agent Engineer/docs-CN/Agent核心/00-目录|Agent 核心运行时]] · [[Knowledge/AI Agent Engineer/docs-CN/AI安全/00-目录|Agent 安全、红队与纵深防御]]

## 参考资料

- [Yang et al. (2024) — SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering (arXiv:2405.15793)](https://arxiv.org/abs/2405.15793)
- [Jimenez et al. (2024) — SWE-bench: Can Language Models Resolve Real-World GitHub Issues? (arXiv:2310.06770)](https://arxiv.org/abs/2310.06770)
- [Python 3.12 Documentation — pathlib.Path.resolve & relative_to](https://docs.python.org/3/library/pathlib.html#pathlib.PurePath.relative_to)
- [OWASP — Path Traversal Prevention Cheat Sheet](https://owasp.org/www-community/attacks/Path_Traversal)
