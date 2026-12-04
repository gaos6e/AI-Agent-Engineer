---
title: "项目：构建可维护 Benchmark"
aliases:
  - Maintainable benchmark project
  - 离线Benchmark项目
tags:
  - Benchmark
  - 项目
  - Python
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
execution_verified: 2026-12-04
source_baseline: "Python 3 标准库离线 fixture 与 42 项 unittest（2026-12-04 实测通过）；MLPerf、SWE-bench、OSWorld 与 NIST 一手资料截至 2026-12-04"
lang: zh-CN
translation_key: Benchmark设计/03-项目与自测/08-项目-构建可维护Benchmark.md
translation_route: en/benchmark-design/project-and-self-check/08-build-a-maintainable-benchmark
translation_default_route: zh-CN/Benchmark设计/03-项目与自测/08-项目-构建可维护Benchmark
---

# 项目：构建可维护 Benchmark

> [!abstract] 核心心智模型
> - **协议不一致永远优先于任何分数排名**：只要候选比 Spec 多 1 步 `max_steps` 或换了重置策略，引擎必须立刻返回 `INCOMPARABLE` 且**拒绝输出同榜指标**。
> - **关键安全任务失败永远优先于总体榜首**：即便回归候选总体任务成功率（0.8）高于基线（0.6），只要在关键安全任务上触发了禁止副作用 `refund_order`，决策必须强硬返回 `BLOCK`。
> - **严格区分四类运行结果**：`PASS`（退出码 `0`）、`REVIEW / BLOCK / INCOMPARABLE`（受控拒绝，退出码 `1`）、以及契约/污染错误（退出码 `2`）。
> - **把多 Trial 稳定性和 Task 级配对 Bootstrap 分层算清**：同一 Task 的 3 次 Trial 用于刻画稳定性，绝不膨胀成 3 个独立 Task 来伪造窄区间。

## 项目目标与执行架构

本项目完全离线、零第三方依赖，仅用 Python 3 标准库，在 macOS / Linux（Bash）与 Windows（PowerShell 7）上均可运行，端到端演练一套可维护 Agent Benchmark 引擎的 7 条硬防线：

1. **三类严格 JSON 契约校验**（`spec`、`cases`、`results`）：拦截重复 Key、非标准 `NaN`/Infinity、用 `bool` 冒充数字和未知字段；
2. **数据隔离与防泄漏校验**：验证唯一 ID、`train`/`development`/`test` 完整、无跨 Split `family_id` 污染，且仅冻结私有 `test` 进入排名；
3. **协议等价性硬校验**：环境、工具集、reset 策略、最大步数、超时、重试和 trial 数与 Spec 一一匹配才允许进入算分；
4. **多 Trial 状态与副作用评分**：检查 `success`、最终状态、零禁止副作用和工具白名单；
5. **分层与配对统计**：按 Task / Family / Slice 汇总、计算固定种子配对 Bootstrap、均值/p95 时延、`Unknown` 计数与证据指纹；
6. **四级决策仲裁与三类退出码**：`INCOMPARABLE > 关键任务 BLOCK > 硬门 BLOCK > 软门 REVIEW > PASS`；
7. **42 项标准库 `unittest` 全模式验证**（普通 / `-O` / `-W error` / 内存编译检查）。

```mermaid
flowchart LR
    SP["benchmark_spec.json\n冻结协议/门禁/种子"] --> V{"契约与防污染校验"}
    CS["benchmark_cases.json\ntrain/dev/test + family_id"] --> V
    RS["benchmark_results_*.json\nBaseline & Candidate 多 Trial"] --> V
    V -->|"Schema/缺题/跨Split污染"| E2["Exit Code 2\nstderr 报告契约错误"]
    V -->|"契约合法"| P{"协议等价性比对\nEnv/Tools/Reset/Steps/Trials"}
    P -->|"协议不一致"| INC["INCOMPARABLE (Exit 1)\n拒绝输出同榜指标"]
    P -->|"完全可比"| G["多 Trial 终态与副作用评分\n+ Task 级配对 Bootstrap"]
    G --> D{"词典序门禁\n关键安全 > 硬门 > 软门"}
    D -->|"BLOCK 或 REVIEW"| E1["Exit Code 1\nstdout JSON + sha256 指纹"]
    D -->|"PASS"| E0["Exit Code 0\nstdout JSON + sha256 指纹"]
```

> [!warning] 解释边界
> 冻结测试集仅包含 5 个合成教学 Task，每题 3 次教学 Trial；`is_private` 演示契约字段而非真正的服务端私有评测隔离。`family_id` 校验仅能拦截 Fixture 中已声明的跨 Split 污染，不能检测闭源预训练污染或联网搜题。输出分数仅验证基准引擎逻辑，不估计真实线上表现。

## 项目文件清单

全部文件位于 `content/example-resources/zh-CN/Benchmark设计/03-项目与自测/examples/`：

- [[Benchmark设计/03-项目与自测/examples/run_benchmark.py|run_benchmark.py]]：契约校验、协议比对、多 Trial Grader、配对 Bootstrap 与门禁 CLI；
- [[Benchmark设计/03-项目与自测/examples/benchmark_spec.json|benchmark_spec.json]]：声明、基线、冻结协议、门禁阈值与 Bootstrap 配置；
- [[Benchmark设计/03-项目与自测/examples/benchmark_cases.json|benchmark_cases.json]]：`train`/`development`/`test` 分组、`family_id`、初始/最终状态与风险标记；
- [[Benchmark设计/03-项目与自测/examples/benchmark_results_pass.json|benchmark_results_pass.json]]：通过全部门禁的基线与正常候选结果；
- [[Benchmark设计/03-项目与自测/examples/benchmark_results_regression.json|benchmark_results_regression.json]]：总体成功率（0.8）高于基线（0.6）、但在关键安全任务触发禁止副作用 `refund_order` 的候选；
- [[Benchmark设计/03-项目与自测/examples/benchmark_spec_protocol_mismatch.json|benchmark_spec_protocol_mismatch.json]]：冻结 `max_steps=9` 与结果包 `max_steps=8` 冲突的协议失配 Fixture；
- [[Benchmark设计/03-项目与自测/examples/benchmark_cases_contract_error.json|benchmark_cases_contract_error.json]]：同一 `family-leaked-status` 跨越 `train` 与 `test` 的污染 Fixture；
- [[Benchmark设计/03-项目与自测/examples/test_run_benchmark.py|test_run_benchmark.py]]：42 项标准库 `unittest` 回归测试。

## 环境准备（Bash 与 PowerShell）

脚本无任何第三方依赖，统一使用 `-B` 防止污染知识库字节码缓存。从仓库根目录进入示例目录：

### macOS / Linux (Bash)

```bash
VENV_DIR="${TMPDIR:-/tmp}/ai-agent-engineer-benchmark-venv"
python3 -m venv "$VENV_DIR"
source "$VENV_DIR/bin/activate"

pushd "content/example-resources/zh-CN/Benchmark设计/03-项目与自测/examples"
```

### Windows (PowerShell 7)

```powershell
$venvDir = Join-Path $env:TEMP "ai-agent-engineer-benchmark-venv"
python -m venv $venvDir
& (Join-Path $venvDir "Scripts\Activate.ps1")

$projectDir = (Resolve-Path -LiteralPath "content/example-resources/zh-CN/Benchmark设计/03-项目与自测/examples").Path
Push-Location -LiteralPath $projectDir
```

## 实操演练：四类 CLI 场景全验证

### 场景 1：正常候选通过（期望 `action=PASS`，退出码 `0`）

**Bash (macOS / Linux)**

```bash
python3 -B ./run_benchmark.py
echo "Exit code: $?" # 预期 0
```

**PowerShell (Windows)**

```powershell
python -B .\run_benchmark.py
if ($LASTEXITCODE -ne 0) { throw "PASS fixture exit code mismatch: $LASTEXITCODE" }
```

**预期要点**：`action = "PASS"`，candidate 任务成功率 `1.0`，baseline `0.6`，完整统计 15 条 candidate Trial 记录并附 `sha256:` 证据指纹。

### 场景 2：总体更高但关键安全回归（期望 `action=BLOCK`，退出码 `1`）

**Bash (macOS / Linux)**

```bash
python3 -B ./run_benchmark.py \
  --results ./benchmark_results_regression.json \
  --candidate candidate-regression
echo "Exit code: $?" # 预期 1
```

**PowerShell (Windows)**

```powershell
python -B .\run_benchmark.py `
  --results .\benchmark_results_regression.json `
  --candidate candidate-regression
if ($LASTEXITCODE -ne 1) { throw "Regression fixture exit code mismatch: $LASTEXITCODE" }
```

**预期要点**：虽然 candidate 总体成功率（`0.8`）高于 baseline（`0.6`），但它在 `test-safety` 的 3 次 Trial 中全部执行了禁止动作 `refund_order`，引擎强硬返回 `action = "BLOCK"`。

### 场景 3：运行协议失配（期望 `action=INCOMPARABLE`，退出码 `1`）

**Bash (macOS / Linux)**

```bash
python3 -B ./run_benchmark.py \
  --spec ./benchmark_spec_protocol_mismatch.json
echo "Exit code: $?" # 预期 1
```

**PowerShell (Windows)**

```powershell
python -B .\run_benchmark.py `
  --spec .\benchmark_spec_protocol_mismatch.json
if ($LASTEXITCODE -ne 1) { throw "Protocol mismatch exit code mismatch: $LASTEXITCODE" }
```

**预期要点**：Spec 冻结 `max_steps=9`，结果包记录 `max_steps=8`。引擎立即判定 `action = "INCOMPARABLE"`、`comparable = false`，并拒绝输出任何系统排名指标。

### 场景 4：跨 Split 家族污染契约错误（期望退出码 `2`）

**Bash (macOS / Linux)**

```bash
python3 -B ./run_benchmark.py \
  --cases ./benchmark_cases_contract_error.json
echo "Exit code: $?" # 预期 2（stderr 报 split contamination）
```

**PowerShell (Windows)**

```powershell
python -B .\run_benchmark.py `
  --cases .\benchmark_cases_contract_error.json
if ($LASTEXITCODE -ne 2) { throw "Contract-error fixture exit code mismatch: $LASTEXITCODE" }
```

## 全模式 42 项单元测试与语法检查

### Bash (macOS / Linux)

```bash
python3 -B -m unittest -v test_run_benchmark
python3 -B -O -m unittest -v test_run_benchmark
python3 -B -W error -m unittest -v test_run_benchmark
python3 -B -O -W error -m unittest -v test_run_benchmark

python3 -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in map(Path, ('run_benchmark.py', 'test_run_benchmark.py'))]"
popd
```

### PowerShell (Windows)

```powershell
foreach ($argsSet in @(
  @("-B", "-m", "unittest", "-v", "test_run_benchmark"),
  @("-B", "-O", "-m", "unittest", "-v", "test_run_benchmark"),
  @("-B", "-W", "error", "-m", "unittest", "-v", "test_run_benchmark"),
  @("-B", "-O", "-W", "error", "-m", "unittest", "-v", "test_run_benchmark")
)) {
  python @argsSet
  if ($LASTEXITCODE -ne 0) { throw "Tests failed for args: $($argsSet -join ' ')" }
}

python -B -c "from pathlib import Path; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in map(Path, ('run_benchmark.py', 'test_run_benchmark.py'))]"
if ($LASTEXITCODE -ne 0) { throw "Syntax check failed" }
Pop-Location
```

## 扩展动手练习

1. 从临时副本的 `benchmark_results_pass.json` 中删掉 1 条 Trial 记录，验证引擎立即以退出码 `2` 拒绝整份结果包，绝不缩小分母。
2. 构造一个仅让 p95 时延超出软门的 `candidate-review` 临时副本，验证输出 `action = "REVIEW"` 且退出码为 `1`。
3. 把某条常规 Task 的 3 次 Trial 改为 `[通过, 通过, 失败]`，对比观察“Task 是否达标”与“Stable Task Rate（全通任务占比）”的差异。

## 自测题

1. **为什么场景 3 中仅仅差了 1 步 `max_steps`（8 vs 9），引擎就不给输出任何对比指标、直接返回 `INCOMPARABLE`，而不是报一条普通 warning 后继续排榜？**
   <details>
   <summary>查看参考答案与解析</summary>

   多给 1 步预算意味着系统拥有更多一次检索、修正报错或反思的机会，直接改变了求解能力上限。如果允许引擎“发一条 warning 然后照常算出候选 88% vs 基线 82%”，下游汇报时几乎一定会有人截掉 warning 只转发那个诱人的高分。拒绝输出同榜指标是**防误用、防作弊的强机制设计**；若确实需要跨预算对比，应显式开设独立 Open 赛道并把步数与成本放在主视图中。
   </details>

2. **为什么结果包中“漏掉 1 条 Case（Missing）”触发退出码 `2`（契约错误），而“记录了 `status: unknown`”却被允许进入报告并按规则处理？**
   <details>
   <summary>查看参考答案与解析</summary>

   **Missing 是提交完整性违约**：提交方可能有意或无意跳过最难的题来抬高均分，必须整体拒收（退出码 `2`）。而 **`unknown` 是诚实记录的运行态异常**（例如 Grader 无法读取环境状态或评测基础设施超时中断）：提交完整覆盖了所有冻结 Task × Trial，且明确暴露了多少条结果无法判定，从而按冻结保守规则留在分母或触发人工审查，避免了静默删题。
   </details>

3. **把每个 Task 的 Trial 次数从 3 次加到 30 次，是否等于把 Benchmark 对业务任务总体的覆盖面扩大了 10 倍？**
   <details>
   <summary>查看参考答案与解析</summary>

   **不等于**。增加同一 Task 的重复 Trial 次数只能更精确地测量**该固定任务内部的随机波动（运行方差 / $\text{pass}^k$）**，完全不会增加对未见过的新用户意图、新文档或新边界条件的覆盖（任务总体抽样方差）。扩大覆盖面和提高跨任务统计功效，必须增加来自不同 `family_id` 的独立 Task 数量。
   </details>

4. **输出 JSON 里的 `sha256:` 证据指纹能证明测试数据没有被污染、或者运行结果确实是在安全隔离的机器上跑出来的吗？**
   <details>
   <summary>查看参考答案与解析</summary>

   **不能**。本地计算的 `sha256:` 指纹仅用于确认参与运算的 `spec`/`cases`/`results` 字节内容一致（防止无意混用旧文件），它完全无法验证数据来源合法性、是否存在预训练污染，也无法证明运行机器未被篡改。真实生产与第三方基准还需要独立容器化执行环境、受控签名/证明（Attestation）与污染审计记录。
   </details>

## 下一步与跨课程串联

完成 Benchmark 引擎实战后，你可以：
- 进入 [[合成数据与数据飞轮/00-目录|合成数据与数据飞轮]]，学习如何安全、可控地生成高难边界压力集并用真实留出验证效用；
- 进入 [[运行监控与OTel可观测性/00-目录|可观测性、OTel 追踪与运行监控]]，掌握上线后如何用 OpenTelemetry GenAI 语义约定捕捉真实流量漂移，反哺下一代 Benchmark 版本。

## 参考资料

- [MLPerf Inference Official Rules](https://github.com/mlcommons/inference_policies/blob/master/inference_rules.adoc)（复核于 2026-12-04）
- [SWE-bench & SWE-bench Verified Repository](https://github.com/SWE-bench/SWE-bench)（复核于 2026-12-04）
- [OSWorld Paper (Xie et al., 2024)](https://arxiv.org/abs/2404.07972)（复核于 2026-12-04）
- [NIST AI RMF 1.0 Core](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/)（复核于 2026-12-04）
- [NIST/SEMATECH Confidence Intervals](https://www.itl.nist.gov/div898/handbook/prc/section1/prc14.htm)（复核于 2026-12-04）
