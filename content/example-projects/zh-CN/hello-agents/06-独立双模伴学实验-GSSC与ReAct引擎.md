---
title: "独立双模伴学实验：零依赖跑通 GSSC 管道与 ReAct / Plan / Reflection 引擎"
tags:
  - hello-agents
  - 伴学实验
  - GSSC
  - ReAct
  - 单元测试
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
project_id: hello-agents
translation_key: examples/hello-agents/06-独立双模伴学实验-GSSC与ReAct引擎.md
translation_route: en/examples/hello-agents/06-dual-mode-companion-lab-gssc-react
translation_default_route: zh-CN/examples/hello-agents/06-独立双模伴学实验-GSSC与ReAct引擎
---

# 独立双模伴学实验：零依赖跑通 GSSC 管道与 ReAct / Plan / Reflection 引擎

> [!info] 版权声明与合规边界
> 本实验指南与配套代码（[gssc_react_lab.py](examples/gssc_react_lab.py)、[test_gssc_react_lab.py](examples/test_gssc_react_lab.py)）均为**100% 独立原创实现**，仅依赖 Python 3.11+ 标准库，旨在作为学习 **Datawhale `hello-agents`**（[GitHub 仓库](https://github.com/datawhalechina/hello-agents) · [在线文档](https://datawhalechina.github.io/hello-agents)，CC BY-NC-SA 4.0）时的零门槛双模工程实验台。本实验**不包含任何上游源码或文案复制**；如需运行上游官方包与示例，请按官方仓库文档在独立环境中安装。

> [!abstract] 核心心智模型
> - **先确定性观测，再接入真实大模型**：默认 `--mode mock` 完全离线、零外部依赖、零 API 费用，能在毫秒级复现 GSSC 预算截断、坏 JSON 工具参数恢复、计划执行与反思上限；验证心智模型后再用 `--mode live` 切换任意 OpenAI 兼容接口。
> - **Fail-Closed 是第一公民**：无论是工具参数 JSON 损坏、安全算术器遇到恶意代码注入，还是 `--mode live` 缺少 `OPENAI_API_KEY`，系统都必须拒绝危险执行并返回清晰、可诊断的结构化错误。
> - **用 28 项自动化单元测试锁住运行时不变量**：在 Agent 工程中，“亲眼看它跑通一次”不构成验收依据；把预算不变量、优先级驱逐顺序、异常隔离与反思边界写进 `unittest` 才算真正掌控运行时。

## 实验目标与整体架构

读完前五篇架构剖析后，最容易产生“道理我都懂”的错觉。这个伴学实验把全系列最核心的五大构件浓缩在一个不到 750 行、完全无第三方依赖的 Python 文件 [gssc_react_lab.py](examples/gssc_react_lab.py) 中，让你能够逐行打断点、改预算参数并直观对比三种控制范式：

```mermaid
flowchart TB
    CLI["CLI 入口 (main)\n--mode mock / live\n--pattern react / plan_and_solve / reflection"] --> Mode{"运行模式分发"}
    Mode -->|"默认离线确定性"| Mock["MockPolicyClient\n支持坏 JSON 注入与三大范式脚本"]
    Mode -->|"实时 API (检查 OPENAI_API_KEY)"| Live["OpenAICompatibleClient\n纯 stdlib urllib.request"]

    Mock & Live --> Agent["DualModeAgent 运行时引擎"]

    Agent -->|"1. 采集/筛选/结构化/压缩"| GSSC["GSSCContextBuilder\n严格守住 effective_budget"]
    Agent -->|"2. 读写三层记忆"| Mem["MemoryStore\nworking / episodic / semantic"]
    Agent -->|"3. 校验并隔离执行"| Reg["ToolRegistry\nsearch_knowledge / fetch_weather / calculate"]

    GSSC -.->|"返回 ContextBundle (含 dropped / compressed 统计)"| Agent
    Mem -.->|"Relevance + Importance + Recency 打分召回"| GSSC
    Reg -.->|"ToolResult (ok=true/false) 喂回工作笔记"| Agent
```

### 文件清单与环境要求

- **Python 版本**：Python 3.11+（仅使用标准库：`argparse`、`ast`、`dataclasses`、`json`、`math`、`operator`、`os`、`re`、`urllib.request`、`unittest` 等，**无需 `pip install` 任何第三方包**）。
- **下载 / 定位实验文件**：
  - 核心双模引擎：[gssc_react_lab.py](examples/gssc_react_lab.py)
  - 28 项离线单元测试：[test_gssc_react_lab.py](examples/test_gssc_react_lab.py)

---

## 实验步骤一：跑通 28 项 Tier-A 离线单元测试（零网络、零警告）

在运行任何交互实验前，先像专业工程团队一样，在严格标志下跑通全量测试：
- `-B`：不产生 `__pycache__` 字节码；
- `-O`：开启优化模式（忽略裸 `assert`，验证代码与测试不依赖易被关闭的断言）；
- `-W error`：将任何 Python 警告（如未关闭连接或弃用警告）直接升级为报错。

```bash
# macOS / Linux (Bash)
cd content/example-projects/zh-CN/hello-agents/examples
python3 -B -O -W error -m unittest -v test_gssc_react_lab.py
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\zh-CN\hello-agents\examples"
python -B -O -W error -m unittest -v test_gssc_react_lab.py
Pop-Location
```

**预期实测结果**：28 项测试在约 0.01–0.05 秒内全部 `ok`，最后输出 `Ran 28 tests in ... OK`，进程退出码为 `0`。测试覆盖范围包括：
1. `TestTokenEstimatorAndCalculator`（3 项）：中英文 Token 估算、安全 AST 四则运算、拦截 `__import__` / 除零 / 超大幂次等危险输入；
2. `TestToolRegistry`（7 项）：重名注册拦截、OpenAI Schema 导出、合法执行、坏 JSON 隔离、未知工具拦截、必填与类型校验、工具内部异常隔离；
3. `TestMemoryStore`（3 项）：工作记忆 FIFO 容量上限、相关性+重要度+衰减综合召回排序、情景向语义记忆的带溯源巩固；
4. `TestGSSCContextBuilder`（4 项）：紧预算下严格满足 `total_tokens <= effective_budget`、优先级驱逐旧历史、KV-Cache 友好的稳定布局顺序、超长工作观测的协议感知压缩；
5. `TestDualModeAgentLoops`（7 项）：ReAct 完整闭环、坏 JSON 自动恢复、`max_steps` 硬上限、Plan-and-Solve、Reflection 修订通过、Reflection 撞击重试上限、跨轮情景记忆持久化；
6. `TestLiveClientAndCLI`（4 项）：无密钥 Fail-Closed 拦截、离线桩验证真实 Chat Completions JSON 解析、CLI Mock JSON 模式与 Live 缺密钥退出码验证。

---

## 实验步骤二：在紧 Token 预算下观察 ReAct + 坏 JSON 恢复 + GSSC 裁剪

这一步将同时触发三个最核心的生产机制：
1. `--simulate-bad-json`：在第 1 步故意让策略输出残缺 JSON `{query: broken_json_without_quotes`，观察 `ToolRegistry` 如何将其折叠为可理解的错误 Observation 而不崩溃；
2. `--token-budget 280 --reserved-output 60`：将有效输入预算压低到 `220` Token，逼迫 `GSSCContextBuilder` 在第 3 步开始淘汰低优先级上下文并对超长观测进行保头尾压缩；
3. 验证结构化头部保护机制：压缩后 `[tool:search_knowledge ok=true]` 标签保持完整，模型不会陷入重复查库的失忆循环。

```bash
# macOS / Linux (Bash)
cd content/example-projects/zh-CN/hello-agents/examples
python3 -B gssc_react_lab.py \
  --mode mock \
  --pattern react \
  --token-budget 280 \
  --reserved-output 60 \
  --simulate-bad-json
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\zh-CN\hello-agents\examples"
python -B gssc_react_lab.py `
  --mode mock `
  --pattern react `
  --token-budget 280 `
  --reserved-output 60 `
  --simulate-bad-json
Pop-Location
```

**实测运行轨迹摘录**：

```text
=== GSSC + Dual-Mode Agent Lab (MOCK | react) ===
Goal: Plan a 3-day Kyoto travel itinerary with exact budget calculation and weather check.
[Step 1 | react] ctx=180 tok (dropped=0, compressed=0)
  Thought: Attempting to call search_knowledge (simulated malformed JSON).
  Action:  search_knowledge({query: broken_json_without_quotes)
  Observ.: [tool:search_knowledge ok=false error=Malformed JSON arguments at pos 1: Expecting property name enclosed in double quotes. Provide valid JSON object.]
[Step 2 | react] ctx=219 tok (dropped=0, compressed=0)
  Thought: Gather grounded facts from local knowledge corpus before answering.
  Action:  search_knowledge({"query": "kyoto travel budget", "max_results": 2})
  Observ.: [tool:search_knowledge ok=true] Kyoto 3-Day Transit & Hotel Estimate: Mid-range Kyoto hotel averages 160 USD/night (2 nights = 320 USD)...
[Step 3 | react] ctx=220 tok (dropped=3, compressed=1)
  Thought: Check destination weather so itinerary recommendations match outdoor conditions.
  Action:  fetch_weather({"city": "Kyoto"})
  Observ.: [tool:fetch_weather ok=true] Kyoto: 19C, light breeze, 15% rain chance (ideal for walking outdoor temples).
[Step 4 | react] ctx=220 tok (dropped=3, compressed=1)
  Thought: Use deterministic calculator tool to avoid mental-math errors.
  Action:  calculate({"expression": "320 + 190 + 70 * 3"})
  Observ.: [tool:calculate ok=true] 720
[Step 5 | finish] ctx=220 tok (dropped=3, compressed=1)
  Thought: All travel evidence (lodging/rail, weather, exact budget arithmetic) is verified.
--- Final (final_answer, 3 ms) ---
Kyoto 3-Day Plan (Mock Verified): Estimated total is 720 USD (2 hotel nights = 320 USD, rail/transit = 190 USD, 3 days meals/entries = 210 USD). Weather is 19C with 15% rain chance, suitable for outdoor walking temples.
```

> [!tip] 进阶观察实验：故意制造一次“预算饥饿型失忆”
> 试着把 `--token-budget` 进一步调极端到 `180`（`effective_budget = 120`，刚刚够放静态系统提示 + 目标，几乎没有余量容纳工具观测）再运行一次上面的命令！你会看到什么？虽然 GSSC 依然死死守住了 120 Token 不变量，但因为连最近的观测都放不下，策略会重复调用工具并最终由 `max_steps` 安全熔断（`stop_reason=max_steps_exceeded`）。这就是为什么生产中不仅要设预算上限，还要对 `dropped_blocks` 与 `compressed_blocks` 建监控告警！

---

## 实验步骤三：横向对比 Plan-and-Solve 与 Reflection 循环

用完全相同的目标与底座，一键切换另外两种控制循环，观察它们的步数结构、阶段标记（`plan → execute → synthesize` vs. `draft → critique → draft → critique`）和上下文增长曲线：

```bash
# macOS / Linux (Bash)
cd content/example-projects/zh-CN/hello-agents/examples
python3 -B gssc_react_lab.py --mode mock --pattern plan_and_solve
python3 -B gssc_react_lab.py --mode mock --pattern reflection
# 导出机器可读 JSON 轨迹（便于接入评测脚本或 CI 断言）
python3 -B gssc_react_lab.py --mode mock --pattern react --json
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\zh-CN\hello-agents\examples"
python -B gssc_react_lab.py --mode mock --pattern plan_and_solve
python -B gssc_react_lab.py --mode mock --pattern reflection
# 导出机器可读 JSON 轨迹（便于接入评测脚本或 CI 断言）
python -B gssc_react_lab.py --mode mock --pattern react --json
Pop-Location
```

你会观察到两个极具启发性的现象：
- **`plan_and_solve`** 在 `Step 0 | plan` 明确生成了 3 步执行清单，随后 `Step 1–3 | execute` 按序完成查库、查天气与计算，最后在 `Step 4 | synthesize` 汇总，结构规整、进度高度透明；
- **`reflection`** 在 `Step 1 | draft` 故意给出含糊估算（`roughly 700 USD`），被 `Step 1 | critique` 精准驳回（`REVISE: ...`），随后在 `Step 2 | draft` 修正为精确分项（`720 USD` 与 `19C, 15% rain`）并获得 `APPROVED`。如果把 `--max-reflections 0` 传入，你会亲眼看到它不会无限循环，而是在第 1 次被拒后立刻以 `max_reflections_exceeded` 安全退出。

---

## 实验步骤四：验证 Live 模式 Fail-Closed 拦截与真实 API 接入（可选）

### 4.1 先测无密钥 Fail-Closed 保护

在未设置 `OPENAI_API_KEY` 的干净环境中运行 `--mode live`，确认脚本**绝不发起任何网络请求**，立刻以退出码 `2` 返回清晰报错：

```bash
# macOS / Linux (Bash)
cd content/example-projects/zh-CN/hello-agents/examples
env -u OPENAI_API_KEY python3 -B gssc_react_lab.py --mode live --goal "Check Kyoto weather"
echo "exit_code=$?"
```

```powershell
# Windows (PowerShell 7)
Push-Location "content\example-projects\zh-CN\hello-agents\examples"
$prev = $env:OPENAI_API_KEY
Remove-Item Env:OPENAI_API_KEY -ErrorAction SilentlyContinue
python -B gssc_react_lab.py --mode live --goal "Check Kyoto weather"
Write-Host "exit_code=$LASTEXITCODE"
if ($null -ne $prev) { $env:OPENAI_API_KEY = $prev }
Pop-Location
```

### 4.2 可选：接入任意 OpenAI 兼容端点（OpenAI / DeepSeek / 本地 Ollama / vLLM）

如果你拥有 API Key 或本地运行了 Ollama/vLLM 兼容网关，只需设置环境变量即可把同一套 `ToolRegistry`、`MemoryStore` 和 `GSSCContextBuilder` 无缝切换到真实大模型：

```bash
# macOS / Linux (Bash) — 请将 YOUR_API_KEY 替换为你自己的临时环境变量，切勿写入 Git
export OPENAI_API_KEY="YOUR_API_KEY"
export OPENAI_BASE_URL="https://api.openai.com/v1"   # 也可改为兼容网关或本地 http://127.0.0.1:11434/v1
python3 -B gssc_react_lab.py \
  --mode live \
  --model "gpt-4o-mini" \
  --pattern react \
  --token-budget 1200 \
  --goal "Plan a 3-day Kyoto trip using the tools to check costs, weather, and calculate the exact total."
```

```powershell
# Windows (PowerShell 7) — 仅在当前会话生效，切勿提交到仓库
$env:OPENAI_API_KEY = "YOUR_API_KEY"
$env:OPENAI_BASE_URL = "https://api.openai.com/v1"   # 也可改为兼容网关或本地 http://127.0.0.1:11434/v1
python -B gssc_react_lab.py `
  --mode live `
  --model "gpt-4o-mini" `
  --pattern react `
  --token-budget 1200 `
  --goal "Plan a 3-day Kyoto trip using the tools to check costs, weather, and calculate the exact total."
```

> [!warning] 安全与成本提醒
> 1. 永远不要把真实 API Key 写进代码、笔记或 `.env` 后提交到公开仓库；
> 2. 在 `--mode live` 模式下，请保持较小的 `--max-steps 6` 与 `--token-budget 1200`，防止弱模型在陌生任务上反复调用工具产生意外账单。

---

## 实验设计与真实生产系统的边界对比

| 能力模块 | 本伴学实验 (`gssc_react_lab.py`) | 生产级系统需要升级的形态 | 进阶学习对应课程 |
| :--- | :--- | :--- | :--- |
| **Token 估算** | 零依赖中英文启发式估算（保守偏高） | 模型对应的精确 Tokenizer + 服务端真实 `usage` 对账 | [[Knowledge/AI Agent Engineer/docs-CN/上下文工程/00-目录\|上下文工程]] |
| **记忆存储与召回** | 内存列表 + 词项重叠/重要度/指数衰减 | 混合检索（BM25 + 稠密向量 + Reranker）+ 知识图谱 + ACL 预过滤 | [[Knowledge/AI Agent Engineer/docs-CN/Agent记忆系统/00-目录\|Agent 记忆系统]] |
| **工具执行层** | 同步本地函数 + AST 白名单算术器 | 异步超时取消、`asyncio` 并发隔离、MCP 客户端、容器沙箱与写入审批 | [[Knowledge/AI Agent Engineer/docs-CN/MCP/00-目录\|MCP]]、[[Knowledge/AI Agent Engineer/docs-CN/环境型Agent与沙箱/00-目录\|沙箱]] |
| **可观测性** | 终端 Trace + `--json` 摘要 | OpenTelemetry GenAI Spans + 成本看板 + 在线异常报警 | [[Knowledge/AI Agent Engineer/docs-CN/运行监控与OTel可观测性/00-目录\|OTel 可观测性]] |

## 动手拓展挑战（推荐自选完成 1–2 项）

1. **新增一个只读工具并补全单元测试**：在 `build_default_tool_registry()` 中添加一个 `convert_currency(amount_usd: float, target_currency: str)` 工具（如支持 `JPY`、`CNY`、`EUR` 的离线汇率表），在 `test_gssc_react_lab.py` 中补充合法转换与非法币种报错测试。
2. **实现重复调用熔断器（Loop Detector）**：在 `DualModeAgent._run_react` 中记录历史 `(tool_name, normalized_args)` 集合；当模型连续两次请求完全相同的工具与参数时，自动在 Observation 中追加“检测到重复调用，请换用其他查询词或直接汇总现有信息”的纠偏提示，并为其写一条单元测试。

## 自我检验

1. **在 `gssc_react_lab.py` 中，为什么 `safe_calculate()` 要通过 `ast.parse()` 遍历白名单语法节点，而不是直接调用 Python 内置的 `eval()`？**

<details>
<summary>查看参考答案与解析</summary>

即使传入了 `{"__builtins__": {}}`，Python 的 `eval()` 依然可以被通过对象继承链（如 `().__class__.__bases__[0].__subclasses__()`）绕过实现任意代码执行（RCE）。当表达式来自不可信的模型输出或间接提示词注入的网页内容时，使用 `eval()` 是致命安全漏洞。基于 `ast.parse(..., mode="eval")` 的白名单求值器只允许数字常量与有限的四则/幂运算节点，且限制了最大指数与除零检查，彻底消灭了代码注入面。

</details>

2. **实验脚本中 `GSSCContextBuilder` 的 `effective_budget` 为什么等于 `token_budget - reserved_output_tokens`，而不是直接等于 `token_budget`？**

<details>
<summary>查看参考答案与解析</summary>

大模型的单次上下文容量或成本预算涵盖**输入 Prompt + 模型输出 Completion** 两部分。如果输入消息把 `token_budget` 全部占满，模型就没有足够预算输出推理链、JSON 工具调用参数或完整最终答案，从而触发中途截断（`finish_reason="length"`）导致 JSON 语法损坏。因此必须显式扣减 `reserved_output_tokens` 作为生成安全垫。

</details>

3. **在 `test_gssc_react_lab.py` 中，为什么我们能不联网就测试 `OpenAICompatibleClient` 的工具调用解析逻辑？这在生产 CI 中有何价值？**

<details>
<summary>查看参考答案与解析</summary>

我们在 `OpenAICompatibleClient.__init__` 中做了**依赖注入（Dependency Injection）**，允许传入自定义 `urlopen_fn` 桩函数返回伪造的 `_FakeHTTPResponse`。这让整条 HTTP 请求构建、Bearer 鉴权头组装、JSON 响应解码、`tool_calls` 映射到 `ToolRegistry` 再回到二次模型请求的完整闭环，可以在完全断网的 Tier-A CI 环境中以毫秒级确定性运行，既零费用又不怕上游 API 抖动导致 CI 误红。

</details>

4. **为什么我们要用 `python -B -O -W error -m unittest` 而不是普通的 `python -m unittest` 来验收实验代码？**

<details>
<summary>查看参考答案与解析</summary>

`-O` 会关闭所有裸 `assert` 语句，能立刻暴露出误把运行时安全检查写成 `assert` 的缺陷（生产环境加 `-O` 时这些检查会悄无声息地失效）；`-W error` 将 `ResourceWarning`（如文件或网络流未正确用 `with` 关闭）和 `DeprecationWarning` 变成硬失败，强制保持代码卫生；`-B` 则防止在仓库中留下多余的 `.pyc` 缓存污染。

</details>

## 参考来源

- 本伴学实验源码：[gssc_react_lab.py](examples/gssc_react_lab.py) · [test_gssc_react_lab.py](examples/test_gssc_react_lab.py)
- Datawhale `hello-agents` 官方仓库：[github.com/datawhalechina/hello-agents](https://github.com/datawhalechina/hello-agents)
- Python 3.12+ 官方标准库文档（`ast` / `urllib.request` / `unittest`）：[docs.python.org/3/library/](https://docs.python.org/3/library/)
- 本知识库延伸阅读：[[Knowledge/AI Agent Engineer/docs-CN/Python基础/00-目录|Python Agent 工程基础]] · [[Knowledge/AI Agent Engineer/docs-CN/LLM API集成/00-目录|LLM API 集成]]

---
上一篇：[[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/hello-agents/05-三大综合实战案例架构拆解|05 三大综合实战案例架构拆解]] · 返回 [[Knowledge/AI Agent Engineer/content/example-projects/zh-CN/hello-agents/index|hello-agents 伴学总览]]
