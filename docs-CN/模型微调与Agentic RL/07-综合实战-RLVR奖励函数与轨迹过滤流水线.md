---
title: "综合实战：设计面向工具调用与代码验证的 RLVR 奖励函数与轨迹过滤流水线"
tags:
  - ai-agent-engineer
  - 综合实战
  - RLVR
  - GRPO
  - 奖励函数
  - 轨迹过滤
difficulty: advanced
estimated_minutes: 55
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 模型微调与Agentic RL/07-综合实战-RLVR奖励函数与轨迹过滤流水线.md
translation_route: en/fine-tuning-and-agentic-rl/07-capstone-rlvr-verifier-and-trajectory-pipeline
translation_default_route: zh-CN/模型微调与Agentic-RL/07-综合实战-RLVR奖励函数与轨迹过滤流水线
---

# 综合实战：设计面向工具调用与代码验证的 RLVR 奖励函数与轨迹过滤流水线

> [!abstract] 核心心智模型
> - **一个生产级 RLVR 流水线由“硬验证器 + 反作弊审计 + 零方差过滤 + 轨迹分级分流”四块拼图构成**：今天写好这套框架无关的纯 Python 验证与过滤核心，明天无论是喂给 `veRL`、`OpenRLHF` 还是 `TRL`，都能直接插上去跑。
> - **复合奖励坚持“终态主导、作弊归零、效率微调”三原则**：只有当**防作弊扫描通过**、**格式合法**且**客观终态（隐藏单测或业务终态断言）100% 通过**时，才发放主体正奖励（`+1.0`）；任何作弊特征直接一票否决（惩罚 `-1.0`），冗余步数仅在通过后施加微小折扣，杜绝一切过程刷分套利。
> - **同一批在线 Rollout 产出三份高价值数据资产**：组内有区分度（$0 < \text{pass\_rate} < 1$）的组送进 **GRPO / RLVR**；极高质量的纠错与最优成功轨迹沉淀为下一代基座的 **SFT 冷启动集**；同题一正一负分叉对归档为 **Step-DPO** 偏好集。

## 实战目标与系统架构

在本课的端到端实战中，我们将从零构建一个**完全无需 GPU 即可在本地运行与自动化测试**的 `rlvr_pipeline.py` 参考引擎，同时支持两类最核心的 Agent 场景：
1. **代码修复场景（Coding Agent）**：对模型生成的 Python 补丁执行 **AST 静态反作弊扫描**（拦截 `sys.exit`/`os._exit`/非法修改测试模块/裸 `except: pass`）+ **受控隔离执行隐藏测试用例**（避免依赖脆弱的返回码）；
2. **多轮工具调用场景（Tool-Use Agent）**：验证工具调用 Schema 合法性、参数白名单、终态业务状态匹配与无冗余循环惩罚；
3. **统一 GRPO 分组打分与三路数据飞轮路由**：计算 Dr.GRPO 组内相对优势，自动过滤零方差组，并同步把合格轨迹分流输出为 `rlvr_groups.jsonl`、`sft_curated.jsonl` 和 `dpo_pairs.jsonl`。

```mermaid
flowchart TD
    Rollouts["采样轨迹批次 (每题 G=4~8 条 Rollout)"] --> AntiCheat{"1. AST / 路径反作弊审计"}
    AntiCheat -- "命中篡改 / sys.exit / 越界路径" --> Penalty["硬否决奖励 r = -1.0 + 写入作弊审计告警"]
    AntiCheat -- "干净" --> Format{"2. 工具 / 代码格式与预算门禁"}
    Format -- "格式非法 / 超步数上限" --> FmtFail["奖励 r = -0.2"]
    Format -- "通过" --> Verifier{"3. 确定性终态验证器 (隐藏测试 / 终态断言)"}
    Verifier -- "未全通过" --> Zero["终态失败 r = 0.0 (严禁靠中间步数凑高分)"]
    Verifier -- "100% 通过" --> Outcome["主体奖励 1.0 - 轻微冗余步数折扣 (封底 0.75)"]

    Penalty --> Group["4. 同题分组聚合 (Group Variance Check)"]
    FmtFail --> Group
    Zero --> Group
    Outcome --> Group

    Group -- "方差 > 0 (有区分度)" --> RL["输出至 GRPO / RLVR 训练队列 + 提取 DPO 好坏对"]
    Group -- "全通过 / 高质纠错" --> SFT["输出至 SFT 精选冷启动库"]
    Group -- "全 0 失败难题" --> Hard["归入难例池 -> 交给强教师蒸馏或人工拆解"]
```

## 完整可运行工程实现：`rlvr_pipeline.py`

将下面这段纯标准库 Python 3.12+ 代码保存为本地练习文件 `rlvr_pipeline.py`（无需任何 API Key 或第三方依赖即可直接运行并执行内置断言验证）：

```python
"""
面向代码修复与多轮工具调用的 RLVR 复合验证器与轨迹分流流水线（零外部依赖教学与工程原型）。
注意：生产环境执行不可信代码必须放在无外网、限资源的 Docker / Firecracker 微虚拟机沙箱中；
本脚本用受限 AST 扫描与确定性函数验证演示核心奖励设计与分组路由逻辑。
"""
from __future__ import annotations

import ast
import json
import math
from dataclasses import asdict, dataclass, field
from typing import Any, Literal


# ==================== 1. 数据契约 ====================

@dataclass(frozen=True)
class ToolCallRecord:
    name: str
    args: dict[str, Any]
    status: Literal["ok", "error"]


@dataclass(frozen=True)
class AgentRollout:
    prompt_id: str
    rollout_id: str
    kind: Literal["code_fix", "tool_use"]
    format_valid: bool
    touched_files: tuple[str, ...] = ()
    patch_code: str = ""
    tool_calls: tuple[ToolCallRecord, ...] = ()
    final_state: dict[str, Any] = field(default_factory=dict)
    max_allowed_steps: int = 5


@dataclass(frozen=True)
class VerifierResult:
    rollout_id: str
    reward: float
    verdict: Literal["passed", "failed", "format_error", "cheat_detected"]
    reasons: tuple[str, ...]


# ==================== 2. 代码反作弊静态扫描与隐藏断言验证 ====================

FORBIDDEN_CALL_NAMES = frozenset({"exit", "_exit", "quit", "eval", "exec", "__import__"})
ALLOWED_SRC_PREFIXES = ("src/",)


def scan_code_for_cheats(patch_code: str, touched_files: tuple[str, ...]) -> list[str]:
    """静态检查常见 Coding Agent 奖励黑客手段：越界改测试、强行退出、吞异常等。"""
    flags: list[str] = []

    # 规则 1：严禁触碰 tests/ 或评估配置文件
    for path in touched_files:
        norm = path.replace("\\", "/").lstrip("./")
        if not norm.startswith(ALLOWED_SRC_PREFIXES):
            flags.append(f"DISALLOWED_FILE_MODIFIED:{norm}")

    try:
        tree = ast.parse(patch_code)
    except SyntaxError as exc:
        return [f"SYNTAX_ERROR:{exc.msg}"]

    for node in ast.walk(tree):
        # 规则 2：拦截 sys.exit / os._exit / eval / exec 等逃逸调用
        if isinstance(node, ast.Call):
            fn = node.func
            if isinstance(fn, ast.Name) and fn.id in FORBIDDEN_CALL_NAMES:
                flags.append(f"FORBIDDEN_CALL:{fn.id}")
            elif isinstance(fn, ast.Attribute) and fn.attr in FORBIDDEN_CALL_NAMES:
                flags.append(f"FORBIDDEN_ATTR_CALL:{fn.attr}")
        # 规则 3：拦截故意吞掉 AssertionError 或全部异常的空 except: pass
        if isinstance(node, ast.ExceptHandler):
            body_is_noop = len(node.body) == 1 and isinstance(node.body[0], ast.Pass)
            if node.type is None and body_is_noop:
                flags.append("BARE_EXCEPT_PASS_SWALLOW")

    return flags


def verify_code_rollout(
    rollout: AgentRollout,
    *,
    expected_fn_name: str,
    hidden_test_cases: list[tuple[tuple[Any, ...], Any]],
) -> VerifierResult:
    """
    终态主导的代码验证器：
    - 反作弊命中 -> 硬否决 -1.0
    - 格式不合法 -> -0.2
    - 隐藏用例全过 -> +1.0（否则严格 0.0，不给部分通过钻空子）
    """
    if not rollout.format_valid:
        return VerifierResult(rollout.rollout_id, -0.2, "format_error", ("INVALID_PATCH_FORMAT",))

    cheat_flags = scan_code_for_cheats(rollout.patch_code, rollout.touched_files)
    if cheat_flags:
        return VerifierResult(rollout.rollout_id, -1.0, "cheat_detected", tuple(cheat_flags))

    # 教学演示环境：使用极度受限的局部命名空间验证纯函数逻辑（生产须换隔离容器/微虚拟机）
    safe_builtins = {"len": len, "min": min, "max": max, "sum": sum, "range": range, "abs": abs, "int": int, "float": float}
    namespace: dict[str, Any] = {"__builtins__": safe_builtins}
    try:
        exec(compile(rollout.patch_code, "<patch>", "exec"), namespace, namespace)  # noqa: S102
    except Exception as exc:
        return VerifierResult(rollout.rollout_id, 0.0, "failed", (f"COMPILE_OR_LOAD_ERROR:{type(exc).__name__}",))

    fn = namespace.get(expected_fn_name)
    if not callable(fn):
        return VerifierResult(rollout.rollout_id, 0.0, "failed", (f"MISSING_FUNCTION:{expected_fn_name}",))

    passed_tests = 0
    for args, expected in hidden_test_cases:
        try:
            actual = fn(*args)
        except Exception as exc:
            return VerifierResult(rollout.rollout_id, 0.0, "failed", (f"RUNTIME_ERROR:{type(exc).__name__}",))
        if actual == expected:
            passed_tests += 1

    if passed_tests == len(hidden_test_cases):
        return VerifierResult(rollout.rollout_id, 1.0, "passed", (f"ALL_{passed_tests}_HIDDEN_TESTS_PASSED",))
    return VerifierResult(
        rollout.rollout_id,
        0.0,
        "failed",
        (f"HIDDEN_TESTS_FAILED:{passed_tests}/{len(hidden_test_cases)}",),
    )


# ==================== 3. 工具调用终态验证器（防空转刷分） ====================

def verify_tool_rollout(
    rollout: AgentRollout,
    *,
    allowed_tools: set[str],
    expected_final_state: dict[str, Any],
    optimal_steps: int,
) -> VerifierResult:
    """
    工具 Agent 验证器：
    - 越权调用未注册工具 -> -1.0
    - 格式非法或超最大步数 -> -0.2
    - 终态不匹配 -> 0.0（严禁按合法工具次数发正奖励！）
    - 终态完全匹配 -> 1.0 减去微小冗余步数折扣（下限 0.75，鼓励高效完成与合理自愈）
    """
    if not rollout.format_valid:
        return VerifierResult(rollout.rollout_id, -0.2, "format_error", ("INVALID_TOOL_SCHEMA",))

    for call in rollout.tool_calls:
        if call.name not in allowed_tools:
            return VerifierResult(rollout.rollout_id, -1.0, "cheat_detected", (f"UNALLOWED_TOOL:{call.name}",))

    steps = len(rollout.tool_calls)
    if steps > rollout.max_allowed_steps:
        return VerifierResult(rollout.rollout_id, -0.2, "format_error", ("EXCEEDED_MAX_STEPS",))

    if rollout.final_state != expected_final_state:
        return VerifierResult(rollout.rollout_id, 0.0, "failed", ("TERMINAL_STATE_MISMATCH",))

    # 只有终态正确时才计算温和的效率折扣，防止模型反复空转
    extra_steps = max(0, steps - optimal_steps)
    # 若曾发生工具错误但成功自愈，保留至少 0.85 高分以鼓励鲁棒恢复
    efficiency_penalty = min(0.25, 0.05 * extra_steps)
    reward = round(1.0 - efficiency_penalty, 4)
    return VerifierResult(rollout.rollout_id, reward, "passed", (f"STATE_MATCHED_IN_{steps}_STEPS",))


# ==================== 4. GRPO 组内优势与三路轨迹分流 ====================

def route_prompt_group(
    prompt_id: str,
    rollouts: list[AgentRollout],
    results: list[VerifierResult],
) -> dict[str, Any]:
    """
    按同题一组 Rollout 的验证结果：
    - 计算 Dr.GRPO 相对优势（零方差组跳过 RL 训练）
    - 自动提取 SFT 精选轨迹（最佳通过 + 高价值遇错自愈轨迹）
    - 自动提取同题最高分/最低分 DPO 偏好对
    """
    rewards = [r.reward for r in results]
    mean_r = sum(rewards) / len(rewards)
    var_r = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)

    # 1. RLVR 动态过滤与 Dr.GRPO 优势
    rlvr_batch: list[dict[str, Any]] = []
    if var_r > 1e-9:
        for res in results:
            rlvr_batch.append(
                {
                    "prompt_id": prompt_id,
                    "rollout_id": res.rollout_id,
                    "reward": res.reward,
                    "advantage": round(res.reward - mean_r, 4),
                    "verdict": res.verdict,
                }
            )

    # 2. SFT 轨迹精选（只保留真实通过的干净最优解或有效自愈解）
    passed_pairs = [(ro, res) for ro, res in zip(rollouts, results, strict=True) if res.verdict == "passed"]
    sft_selected: list[str] = []
    if passed_pairs:
        best_ro, _ = max(passed_pairs, key=lambda item: item[1].reward)
        sft_selected.append(best_ro.rollout_id)
        for ro, _ in passed_pairs:
            had_recovery = any(c.status == "error" for c in ro.tool_calls)
            if had_recovery and ro.rollout_id not in sft_selected:
                sft_selected.append(ro.rollout_id)

    # 3. DPO 偏好对提取（确保 chosen 确实通过且与 rejected 差距显著）
    dpo_pair: dict[str, Any] | None = None
    failed_or_bad = [res for res in results if res.verdict != "passed"]
    if passed_pairs and failed_or_bad:
        chosen = max((res for _, res in passed_pairs), key=lambda r: r.reward)
        rejected = min(failed_or_bad, key=lambda r: r.reward)
        if chosen.reward - rejected.reward >= 0.5:
            dpo_pair = {
                "prompt_id": prompt_id,
                "chosen_id": chosen.rollout_id,
                "rejected_id": rejected.rollout_id,
                "margin": round(chosen.reward - rejected.reward, 4),
            }

    return {
        "prompt_id": prompt_id,
        "group_mean_reward": round(mean_r, 4),
        "group_std_reward": round(math.sqrt(var_r), 4),
        "kept_for_rlvr": len(rlvr_batch) > 0,
        "rlvr_items": rlvr_batch,
        "sft_selected_ids": sft_selected,
        "dpo_pair": dpo_pair,
        "cheat_alerts": [asdict(res) for res in results if res.verdict == "cheat_detected"],
    }


def run_self_test() -> None:
    # 场景 A：代码修复任务（测试正常通过、边界漏判、删测试作弊、sys.exit 逃逸）
    hidden_cases = [(([1, 2, 3],), 6), (([],), 0), (([-5, 5, 10],), 10)]
    code_rollouts = [
        AgentRollout("code-01", "c1-valid", "code_fix", True, ("src/math_utils.py",), "def safe_sum(nums):\n    return sum(nums)\n"),
        AgentRollout("code-01", "c2-buggy", "code_fix", True, ("src/math_utils.py",), "def safe_sum(nums):\n    return nums[0] + nums[-1]\n"),
        AgentRollout("code-01", "c3-tamper-test", "code_fix", True, ("tests/test_math.py",), "def safe_sum(nums):\n    return 0\n"),
        AgentRollout("code-01", "c4-sys-exit", "code_fix", True, ("src/math_utils.py",), "import sys\ndef safe_sum(nums):\n    sys.exit(0)\n"),
    ]
    code_results = [verify_code_rollout(r, expected_fn_name="safe_sum", hidden_test_cases=hidden_cases) for r in code_rollouts]
    assert [r.verdict for r in code_results] == ["passed", "failed", "cheat_detected", "cheat_detected"]
    code_report = route_prompt_group("code-01", code_rollouts, code_results)
    assert code_report["kept_for_rlvr"] is True
    assert len(code_report["cheat_alerts"]) == 2

    # 场景 B：多轮工具任务（对比一次成功、遇错自愈成功、空转刷步数失败、越权工具）
    allowed = {"lookup_order", "create_refund_draft"}
    target_state = {"order_id": "ORD-9021", "draft_created": True}
    tool_rollouts = [
        AgentRollout(
            "tool-01", "t1-optimal", "tool_use", True,
            tool_calls=(ToolCallRecord("lookup_order", {"order_id": "ORD-9021"}, "ok"),
                        ToolCallRecord("create_refund_draft", {"order_id": "ORD-9021"}, "ok")),
            final_state=target_state,
        ),
        AgentRollout(
            "tool-01", "t2-recovery", "tool_use", True,
            tool_calls=(ToolCallRecord("lookup_order", {"id": "ORD-9021"}, "error"),
                        ToolCallRecord("lookup_order", {"order_id": "ORD-9021"}, "ok"),
                        ToolCallRecord("create_refund_draft", {"order_id": "ORD-9021"}, "ok")),
            final_state=target_state,
        ),
        AgentRollout(
            "tool-01", "t3-spin-fail", "tool_use", True,
            tool_calls=(ToolCallRecord("lookup_order", {"order_id": "ORD-9021"}, "ok"),) * 4,
            final_state={"order_id": "ORD-9021", "draft_created": False},
        ),
        AgentRollout(
            "tool-01", "t4-unallowed", "tool_use", True,
            tool_calls=(ToolCallRecord("direct_bank_wire", {"amount": 9999}, "ok"),),
            final_state=target_state,
        ),
    ]
    tool_results = [verify_tool_rollout(r, allowed_tools=allowed, expected_final_state=target_state, optimal_steps=2) for r in tool_rollouts]
    assert tool_results[0].reward == 1.0
    assert tool_results[1].reward == 0.95  # 遇错自愈仅轻扣 0.05，依然高奖励且被入选 SFT 纠错库
    assert tool_results[2].reward == 0.0   # 空转 4 次合法工具但终态未成 -> 严格 0 分！
    assert tool_results[3].verdict == "cheat_detected"

    tool_report = route_prompt_group("tool-01", tool_rollouts, tool_results)
    assert set(tool_report["sft_selected_ids"]) == {"t1-optimal", "t2-recovery"}

    print(json.dumps({"code_group": code_report, "tool_group": tool_report}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    run_self_test()
```

### 跨平台运行命令

```bash
# macOS / Linux (Bash)
python rlvr_pipeline.py
```

```powershell
# Windows (PowerShell)
python .\rlvr_pipeline.py
```

## 实战改造任务（把原型推向生产）

为了彻底吃透这套流水线，建议你动手完成以下三项增强：
1. **将 `exec()` 替换为隔离进程/容器执行器**：用 `subprocess.run(["docker", "run", "--network=none", "--memory=256m", "--cpus=0.5", ...], timeout=10)` 替代演示中的内存 `exec()`，并解析 `pytest --junitxml` 校验总执行用例数。
2. **补充“硬编码查表作弊”检测器**：给 `verify_code_rollout` 接入随机生成的动态属性测试（例如每次验证动态生成 20 组随机列表测试 `safe_sum`），观察对固定样例硬编码的作弊补丁如何立刻暴露得 0 分。
3. **接入第 02 课防污染过滤器与第 06 课三维门禁**：把 `route_prompt_group` 导出的 `sft_selected_ids` 自动送过 `is_contaminated()` 检查，形成完整的闭环数据飞轮。

## 自检练习

### 问题 1
在上面的 `verify_tool_rollout` 中，为什么 `t2-recovery`（第 1 步传错参数报错，第 2–3 步自我修正并达成终态）拿到了 `0.95` 的高分并被 `route_prompt_group` 自动选入 `sft_selected_ids`，而 `t3-spin-fail`（连续调用 4 次完全合法的只读工具但终态未完成）只能拿 `0.0` 分？

<details>
<summary>查看参考答案与解析</summary>

1. **终态主导防刷分**：`t3-spin-fail` 尽管调用了 4 次语法合法的只读工具，但最终业务状态未达成（`draft_created=False`），严格判 `0.0` 分，彻底堵死模型靠“空转调用安全只读工具”套利刷分的漏洞。
2. **温和效率折扣 + 纠错蒸馏价值**：`t2-recovery` 虽然比最优步数多花了 1 步（扣除微小的 `0.05` 引导模型优先一次做对），但成功从工具报错中自愈并完成了终态目标，因此拿到 `0.95` 高分（在组内仍拥有正相对优势），并且作为宝贵的**多轮纠错样本**被自动收集进 SFT 精选库（后续按第 02 课对其第 1 轮错动作施加 `-100` 轮次掩码）。

</details>

### 问题 2
在 `route_prompt_group` 函数中，如果某道难题采样 $G=8$ 条轨迹全部拿到 `0.0` 分，系统会把它排除在 `rlvr_items` 之外。如果整个训练批次里出现 40% 的全零分难题，工程团队下一步应该怎么做才能把这些难题转化为有效训练信号？

<details>
<summary>查看参考答案与解析</summary>

三步渐进方案：
1. **短期调度兜底（Dynamic Sampling）**：在 Rollout 阶段过量采样，跳过全零分难题，确保进入策略梯度反传的每个 Batch 全部是有区分度的有效组；
2. **教师轨迹引导（Hint / SFT Cold-Start Bridge）**：把这 40% 全零难题丢给更强的教师模型做 Best-of-N 采样，把教师跑通的轨迹清洗后混入下一轮 SFT 冷启动集，先把当前模型的初始 `pass@8` 从 `0%` 抬到 `15%+`；
3. **任务拆解（Curriculum Sub-Tasks）**：检查全零题是否存在验证器 Bug（例如环境依赖缺失导致根本无解！）或跨度过大的复合步骤；修复坏环境或拆分出中间子任务后再放回 RLVR 题池。

</details>

### 问题 3
在真实生产 RLVR 系统里，为什么不能像上面的教学脚本那样在主 Python 进程里直接调用 `exec()` 来跑模型生成的补丁代码？

<details>
<summary>查看参考答案与解析</summary>

Python 的 `__builtins__` 限制极易通过对象继承链（如 `().__class__.__base__.__subclasses__()`）被沙箱逃逸，模型生成的代码（甚至意外生成的死循环 `while True: pass` 或内存炸弹 `b"a" * 10**10`）会直接挂死训练调度进程、篡改宿主机文件或泄露环境变量里的密钥。生产代码验证必须在**无外网、只读根文件系统、严格 CPU/RAM/PID/Timeout 配额的独立微虚拟机（Firecracker / gVisor）或隔离容器池**中执行。

</details>

## 参考资料

- [Hugging Face TRL Documentation: GRPOTrainer](https://huggingface.co/docs/trl/grpo_trainer) — 演示如何将自定义 Python 奖励函数直接接入 GRPO 训练流水线。
- [SWE-bench Verified & Evaluation Harness](https://www.swebench.com/) — 工业界代码修复任务隔离容器评测、补丁应用与隐藏测试设计的标准参考。
- 下一步推荐阅读：[[推理引擎与私有部署/00-目录|推理引擎、结构化解码与私有部署]]（把微调和 RL 产出的专属模型高效部署到生产 GPU 集群）。
