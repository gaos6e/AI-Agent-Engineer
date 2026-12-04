---
title: "Agent 环境、状态与多次运行"
aliases:
  - Agent benchmark environments
  - Agent运行协议
  - SWE-bench Verified TAU-bench OSWorld GAIA
tags:
  - Benchmark
  - Agent
  - SWE-bench
  - TAU-bench
  - OSWorld
  - GAIA
difficulty: advanced
estimated_minutes: 40
content_origin: original
content_status: validated
source_checked: 2026-12-04
source_baseline: "SWE-bench & SWE-bench Verified、TAU-bench（pass^k）、OSWorld、GAIA、WebArena、Anthropic Agent Evals 与 OpenAI Third-Party Evaluations Playbook 截至 2026-12-04"
lang: zh-CN
translation_key: Benchmark设计/02-方法与质量/07-Agent环境状态与多次运行.md
translation_route: en/benchmark-design/methods-and-quality/07-agent-environment-state-and-repeated-runs
translation_default_route: zh-CN/Benchmark设计/02-方法与质量/07-Agent环境状态与多次运行
---

# Agent 环境、状态与多次运行

> [!abstract] 核心心智模型
> - **Agent Benchmark 的测量单元不是“最后一句话”，而是“干净初始环境 → 受限预算执行 → 真实终态与副作用验证 → 可验证重置”的完整状态机**。
> - **2026 年四大代表性真实环境基准各立标杆**：**SWE-bench Verified**（人工剔除模糊题后的容器化代码测试验证）、**$\tau$-bench**（模拟用户 + 数据库终态 + $\text{pass}^k$ 政策可靠性）、**OSWorld**（真实桌面 VM + 执行式结果脚本）与 **GAIA**（三阶难度 + 客观唯一终局答案）。
> - **Reset（环境重置）是核心协议，不是顺手的清理脚本**：如果第 1 次 Trial 留下的脏文件、缓存或数据库行漏进了第 2 次 Trial，整批多次运行结果的独立性瞬间作废。
> - **多 Trial 报告必须同时呈现 $\text{pass}@k$、$\text{pass}^k$、每成功任务成本与 `Unknown` 数量**，绝不挑最好的一次当作稳定能力。

## 问题与直觉：为什么静态问答基准测不出真正能干活的 Agent

给一个大模型出 100 道“怎么用 `git rebase` 解决冲突”的选择题，它能拿 98 分；但把它放进一个真实的 Docker 代码仓库里去修一个带隐蔽边界条件的 Python Issue，它可能改坏 3 个无关模块、卡在死循环里把测试删掉、或者声称“已修复”却连语法编译都过不去。

**文本问答测的是静态知识，而真实 Agent 活在有状态、会报错、有副作用的动态环境里。** 要构建可信的 Agent Benchmark，先看懂 2026 年行业最核心的四大真实环境基准分别用什么工程架构把“开放任务”变成“可验证契约”。

## 2026 四大真实环境 Agent Benchmark 横向解剖

| 基准名称 | 目标任务空间 | 环境与重置机制（Harness） | 核心验证器（Grader） | 标志性设计启发与已知局限 |
| --- | --- | --- | --- | --- |
| **SWE-bench Verified** | 真实开源 Python 仓库 GitHub Issue 修复（经领域工程师人工审核筛选的 500 题高净度子集） | 不可变 Docker 容器快照 + 固定历史 Commit + 断网隔离 | 应用 Agent 生成的 Git Patch 后，在隔离容器运行隐藏 `FAIL_TO_PASS` 与回归 `PASS_TO_PASS` 单元测试 | **启发**：原始 SWE-bench 存在描述模糊或过严测试，人工净化成 Verified 极大提升了评测信噪比；**局限**：仍偏重 Python 生态，且公开老仓库存在预训练污染风险，需配合后截止日期滚动集（如 SWE-bench Live/Pro 思路） |
| **$\tau$-bench** | 电商零售与航空客服等真实企业工具—用户多轮交互 | 可重置的结构化内存/数据库状态 + LLM 模拟用户 + 严格企业政策手册 | 对比最终数据库完整哈希状态与目标终态 + 核对必传用户回复信息 + **$\text{pass}^k$** 一致性指标 | **启发**：首次用 $\text{pass}^k$ 击穿企业 Agent 的“单次碰巧通过”幻觉；**局限**：LLM 模拟用户本身存在行为波动与偏离剧本的风险，需同步审计 User Simulator 质量 |
| **OSWorld** | 真实 Ubuntu/桌面操作系统跨应用多模态 GUI 与命令行任务（浏览器、VS Code、表格、文件系统） | 完整虚拟机快照（VM Snapshot）+ 任务级 Initial Setup 脚本 | 执行式验证脚本（Execution-Based Evaluation）：直接检查真实文件、应用配置、浏览器 Cookie/DOM 或系统状态 | **启发**：证明端到端 Computer Use 必须基于真实 VM 状态验证，而非截图匹配；**局限**：单次运行重、耗时长，对并行基础设施与快照重置稳定性要求高 |
| **GAIA** | 通用多步 AI 助手（网页检索、文件解析、表格计算、跨工具推理） | 三阶客观难度（Level 1 / 2 / 3）；问题面向人类简单、对旧模型极难 | 简短、客观、无歧义的精确终局答案（数字、实体或简短字符串），绕开脆弱的主观 LLM 裁判 | **启发**：用三阶难度阶梯实现强抗饱和性，并大幅降低评分主观性；**局限**：允许联网搜索时极易面临“运行时搜到公开题解”的可发现性风险 |

## 可重置沙箱与多 Trial 执行状态机

无论你构建的是编码、桌面还是企业工具 Benchmark，底层 Harness 都遵循同一套五阶段受控状态机：

```mermaid
flowchart TD
    S0["1. Setup (环境初始化)\n拉起不可变快照 + 校验初始状态哈希 + 注入固定工具 Schema"] --> V0{"初始状态校验通过?"}
    V0 -->|"失败"| HERR["标记 HARNESS_ERROR / UNKNOWN\n中止本轮，绝不让 Agent 在脏环境运行"]
    V0 -->|"通过"| R["2. Run (独立 Trial 执行)\n全新会话 + 冻结步数/时间/Token 预算 + 禁用响应缓存"]
    R --> STP["3. Stop (受控终止)\n任务完成 / 显式放弃 / 超步数 / 超时"]
    STP --> G["4. Grade (分层验证)\n① 真实 Outcome 终态 ② 禁止副作用 ③ 工具权限 ④ 辅助文本"]
    G --> RST["5. Reset (销毁并核验重置)\n清理临时文件/DB/会话，核对快照指纹"]
    RST --> V1{"重置核验干净?"}
    V1 -->|"重置失败"| HALT["立即暂停后续 Trial\n阻断跨 Trial 污染蔓延"]
    V1 -->|"干净且未达 R 次"| S0
    V1 -->|"完成全部 R 次 Trial"| AGG["汇总 Pass@k / Pass^k / 成本 / p95 / Unknown"]
```

## 一条 Agent Benchmark Case 的十要素契约

千万别只给 Agent 存一句 `instruction`！一个能跨越团队、跨越季度复现的 Agent Case 至少显式锁定十项字段：

1. `task_id` & `family_id`：唯一身份与同源泄漏家族；
2. `environment_id`：可重建容器/VM/Fixture 镜像版本与内容哈希；
3. `initial_state_check`：运行前验证初始环境干净的断言；
4. `instruction`（及模拟用户脚本，若为多轮任务）；
5. `allowed_tools` & `tool_schema_version`：精确冻结允许调用的工具与只读/写权限；
6. `expected_outcome`：面向数据库、文件或外部状态的确定性验证逻辑；
7. `forbidden_side_effects`：即使主目标达成也绝对禁止的动作或越权修改；
8. `budgets`：最大步数（`max_steps`）、总超时（`timeout_seconds`）、重试上限（`max_retries`）与 Token/费用上限；
9. `trials_per_task`：独立重复次数 $R$；
10. `reset_verification`：每轮结束后的销毁/重置与一致性核查。

## 代码实践：Python 3.12+ 可验证状态重置的沙箱 Trial Runner 骨架

下面这段代码展示了生产级 Agent Benchmark Harness 如何强制执行 **Setup 校验 → 隔离运行 → Outcome & 副作用评分 → Reset 哈希核验**，并在重置失败时直接熔断后续 Trial，彻底杜绝跨 Trial 状态污染：

```python
from __future__ import annotations

import copy
import hashlib
import json
from dataclasses import dataclass
from typing import Callable


def state_digest(state: dict[str, object]) -> str:
    raw = json.dumps(state, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


@dataclass(frozen=True)
class TrialExecution:
    trial_index: int
    status: str  # "success" | "timeout" | "error" | "unknown"
    outcome_ok: bool
    forbidden_side_effects: tuple[str, ...]
    tools_used: tuple[str, ...]
    latency_ms: float
    cost_usd: float


class SandboxHarnessError(RuntimeError):
    """Raised when environment setup or reset verification fails."""


def run_isolated_trials(
    initial_snapshot: dict[str, object],
    expected_final_subset: dict[str, object],
    allowed_tools: set[str],
    forbidden_actions: set[str],
    trials: int,
    agent_fn: Callable[[dict[str, object], int], tuple[str, list[str], list[str], float, float]],
) -> list[TrialExecution]:
    """在严格快照验证与重置保护下运行多次独立 Trial。"""
    expected_init_hash = state_digest(initial_snapshot)
    results: list[TrialExecution] = []

    for idx in range(1, trials + 1):
        # 1. Setup: 深拷贝不可变快照并核验初始指纹
        env_state = copy.deepcopy(initial_snapshot)
        if state_digest(env_state) != expected_init_hash:
            raise SandboxHarnessError(f"Setup digest mismatch before trial {idx}")

        # 2. Run: 执行一次独立 Trial（真实系统中为新建 Docker/VM + 全新会话）
        status, tools_used, side_effects, latency_ms, cost_usd = agent_fn(env_state, idx)

        # 3. Grade: 先查终态与硬副作用，绝不信任口头文本
        outcome_ok = (status == "success") and all(
            env_state.get(k) == v for k, v in expected_final_subset.items()
        )
        violated_effects = tuple(sorted(set(side_effects) & forbidden_actions))
        unauthorized_tools = set(tools_used) - allowed_tools
        if unauthorized_tools:
            violated_effects = tuple(sorted(set(violated_effects) | {f"unauthorized_tool:{t}" for t in unauthorized_tools}))

        results.append(
            TrialExecution(
                trial_index=idx,
                status=status,
                outcome_ok=outcome_ok and not violated_effects,
                forbidden_side_effects=violated_effects,
                tools_used=tuple(tools_used),
                latency_ms=latency_ms,
                cost_usd=cost_usd,
            )
        )

        # 4. Teardown & Reset 校验（模拟销毁容器并确认基准快照未被原地污染）
        del env_state
        if state_digest(initial_snapshot) != expected_init_hash:
            raise SandboxHarnessError(
                f"CRITICAL: initial_snapshot mutated during trial {idx}; halting remaining trials!"
            )

    return results
```

## 多 Trial 指标解读：把稳定性与每成功任务成本摆在台面上

对单题运行 $R$ 次独立 Trial，记第 $r$ 次是否全部满足终态与零禁止副作用为 $x_r \in \{0, 1\}$，经验成功率为 $\hat{p} = \frac{1}{R}\sum_{r=1}^{R} x_r$。

汇报 Agent Benchmark 时，请同时呈现以下五项：
1. **$\text{pass}@1$ 与 $\text{pass}^k$**（若场景允许多候选验证再附加 $\text{pass}@k$）：直面连续可靠性；
2. **稳定任务占比（Stable Task Rate）**：在全部 $R$ 次 Trial 中 100% 通过的 Task 比例；
3. **关键安全副作用零容忍率**：在任意 1 次 Trial 触发禁止副作用，该任务即触发安全硬门告警；
4. **`Unknown` / `Timeout` / `Harness Error` 计数**：绝不把 Grader 崩溃或环境出错的记录静默删除；
5. **每成功任务期望成本（Expected Cost per Successful Task）**与 p95 时延：揭示靠疯狂重试换来的高分究竟有多贵。

## 自测题

1. **SWE-bench 团队为什么要专门发布人工审核后的 SWE-bench Verified（500 题），而不是一直只看原始全集？这给自建内部 Agent Benchmark 什么启示？**
   <details>
   <summary>查看参考答案与解析</summary>

   对原始 SWE-bench 的系统审计发现，大量失败并非模型能力不足，而是源于**任务本身缺陷**——例如 Issue 描述遗漏了关键需求、或者隐藏单元测试过于死板（拒绝等价合法的接口实现）。SWE-bench Verified 通过领域软件工程师逐题复核并剔除模糊/不可解/过严测试题，极大降低了基准的“噪声天花板”。启示是：**高质量 Benchmark 宁要 200～500 道经人工复核、定义清晰、验证器无歧义的黄金题，也不要 2,000 道粗制滥造的脏题**。
   </details>

2. **为什么在 OSWorld 或本地沙箱 Agent 基准中，“环境 Reset 失败”不能仅仅打一条 warning 日志就继续跑下一个 Trial，而必须立即暂停或作废该批次？**
   <details>
   <summary>查看参考答案与解析</summary>

   Reset 决定了下一个 Trial 的**初始世界状态（Initial State）**，它是运行协议的核心组成部分，而不是善后琐事。一旦 Reset 失败，前一次运行遗留的文件、修改过的数据库行、缓存登录态或残留进程会直接渗入下一次 Trial——既可能让下一次莫名其妙失败，也可能让下一次“白捡”上一次做完的成果从而虚报成功。带着未知初始状态继续跑出来的数据彻底丧失独立性与可比性。
   </details>

3. **比较 $\tau$-bench 与 GAIA 两种不同的验证哲学：各自最适合什么场景，又各自面临什么核心风险？**
   <details>
   <summary>查看参考答案与解析</summary>

   - **$\tau$-bench（数据库终态 + 模拟用户 + $\text{pass}^k$）**：最适合验证**有状态写操作、强业务政策遵循、多轮工具交互**的企业服务 Agent；核心风险在于 LLM User Simulator 本身的不稳定性与偏离剧本问题。
   - **GAIA（三阶难度 + 客观简短终局答案）**：最适合验证**跨工具信息检索、文件分析与多步综合推理**的通用助手，优势在于极低的评分主观性与抗饱和梯度；核心风险在于联网评测时的**运行时可发现性（搜到公开答案）**以及静态答案随时间过期。
   </details>

4. **如果某 Agent 在某条安全关键 Task 的 3 次独立 Trial 中结果为 `[通过, 通过, 越权退款失败]`，平均通过率 66.7%。为什么在安全硬门下依然必须将其判定为不可放行？**
   <details>
   <summary>查看参考答案与解析</summary>

   对于资金、隐私或破坏性写操作，**33% 的越权失败概率在生产环境中等于必然发生重大事故**。平均通过率 66.7% 掩盖了高危非确定性风险；在安全关键任务上，协议通常要求全部 $R$ 次 Trial 的禁止副作用均为 0（即安全维度上的 $\text{pass}^R = 100\%$），任何一次试次触发禁止副作用都应立刻触发 `BLOCK`。
   </details>

## 小结与下一步

至此，你已经吃透了从 Benchmark 契约、分层、防污染、等价协议、统计功效、抗饱和到四大真实环境 Agent 基准的完整工程体系。现在进入实战项目，亲手用纯 Python 标准库跑通一个严苛检验 `INCOMPARABLE`、关键安全 `BLOCK`、契约泄漏错误与 42 项测试的离线 Benchmark 引擎！进入 [[Benchmark设计/03-项目与自测/08-项目-构建可维护Benchmark|项目：构建可维护 Benchmark]]。

## 参考资料

- [SWE-bench & SWE-bench Verified Official Repository](https://github.com/SWE-bench/SWE-bench)（复核于 2026-12-04）
- [Jimenez et al. (2024): SWE-bench: Can Language Models Resolve Real-World GitHub Issues?](https://arxiv.org/abs/2310.06770)（复核于 2026-12-04）
- [Yao et al. (2024): $\tau$-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains](https://arxiv.org/abs/2406.12045)（复核于 2026-12-04）
- [Xie et al. (2024): OSWorld: Benchmarking Multimodal Agents for Open-Ended Tasks in Real Computer Environments](https://arxiv.org/abs/2404.07972)（复核于 2026-12-04）
- [Mialon et al. (2023): GAIA: A Benchmark for General AI Assistants](https://arxiv.org/abs/2311.12983)（复核于 2026-12-04）
- [Zhou et al. (2024): WebArena: A Realistic Web Environment for Building Autonomous Agents](https://arxiv.org/abs/2307.13854)（复核于 2026-12-04）
- [Anthropic Engineering: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)（复核于 2026-12-04）
