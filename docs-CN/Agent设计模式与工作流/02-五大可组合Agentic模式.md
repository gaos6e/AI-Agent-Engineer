---
title: "五大可组合 Agentic 模式：Chaining、Routing、Parallelization、Orchestrator-Workers 与 Evaluator-Optimizer"
tags:
  - agentic-patterns
  - workflows
  - orchestration
  - design-patterns
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: Agent设计模式与工作流/02-五大可组合Agentic模式.md
translation_route: en/agentic-patterns-and-workflows/02-five-composable-agentic-patterns
translation_default_route: zh-CN/Agent设计模式与工作流/02-五大可组合Agentic模式
---

# 五大可组合 Agentic 模式：Chaining、Routing、Parallelization、Orchestrator-Workers 与 Evaluator-Optimizer

> [!abstract] 核心心智模型
> - **复杂 Agent 系统不是靠“一个巨无霸 Prompt”撑起来的，而是由 5 种基础控制流原语像乐高一样拼装出来的**。
> - **拆分的唯一理由是降低单步认知负荷、压低端到端延迟或建立显式校验门（Gate）**：如果把一步硬拆成三步却不加校验、也不降延迟，只会白白付三倍输入上下文的钱。
> - **所有模式共享同一条生产铁律**：每个节点之间必须用强类型数据结构传递契约，而不是把整段自然语言聊天记录直接往后倒。

## 为什么“巨型 Prompt”迟早会崩？

当你试着在单个 Prompt 里同时让模型完成“读懂 20 页招标书 → 判断是否合规 → 抽取 15 个技术指标 → 对比我方产品能力 → 生成报价策略 → 检查不能出现竞品敏感词”时，哪怕用最强的推理模型，很快也会发现三种典型退化：

1. **注意力稀释（Lost in the Middle）**：规则超过 30 条之后，模型顾了报价逻辑就会漏掉违禁词约束。
2. **故障定位黑盒**：产出质量变差时，你根本不知道是“抽取错了参数”还是“对比规则理解偏了”，改一句 Prompt 往往按下葫芦浮起瓢。
3. **成本与延迟失配**：简单的规则分类和大段深度写作被迫绑定在同一个昂贵大模型上。

Anthropic 在 *Building Effective Agents* 中将绝大多数高效生产工作流归纳为 **5 种可组合基础模式**。真正熟练的 Agent 工程师不会死背框架 API，而是把这 5 种模式当成系统的基础积木，按需嵌套组合。

## 五大模式的拓扑结构与适用边界

```mermaid
flowchart TD
    subgraph P1["1. Prompt Chaining (链式 + Gate)"]
        C1["步骤 A"] --> G1{"确定性 Gate"}
        G1 -- "通过" --> C2["步骤 B"]
        G1 -- "失败" --> CF["快速失败 / 兜底"]
    end

    subgraph P2["2. Routing (意图路由)"]
        R0["轻量分类器"] --> R1["专用链路 1 (小模型)"]
        R0 --> R2["专用链路 2 (RAG)"]
        R0 --> R3["专用链路 3 (强推理)"]
    end

    subgraph P3["3. Parallelization (扇出/汇聚)"]
        PA["输入"] --> PB1["分片/维度 1"]
        PA --> PB2["分片/维度 2"]
        PA --> PB3["分片/维度 3"]
        PB1 --> PJ["聚合 / 投票"]
        PB2 --> PJ
        PB3 --> PJ
    end
```

```mermaid
flowchart TD
    subgraph P4["4. Orchestrator-Workers (动态拆解)"]
        O["编排器 (分析并生成子任务)"] --> W1["Worker 1"]
        O --> W2["Worker 2"]
        O --> WN["Worker N"]
        W1 --> S["综合器 (Synthesizer)"]
        W2 --> S
        WN --> S
    end

    subgraph P5["5. Evaluator-Optimizer (生成-评审闭环)"]
        GEN["生成器 (产出草稿)"] --> EV{"评审器 (对照 Rubric 打分)"}
        EV -- "通过或达迭代上限" --> OUT["最终输出"]
        EV -- "未通过 + 结构化修订意见" --> GEN
    end
```

### 1. Prompt Chaining（提示词链 + 程序化 Gate）

把一个复杂任务拆成有序的线性步骤，**每一步的输出先过确定性代码校验（Gate），通过才进入下一步**。

- **典型场景**：先从合同提取 JSON 条款 → 代码校验金额与日期格式 → 再基于校验后的条款生成法务风险摘要 → 最后翻译为目标语言。
- **核心价值**：用**可预测的额外延迟**换取**极高的单步准确率**与清晰的中间可观测性。
- **反模式**：没有任何 Gate、也没有模型切换或上下文裁剪的“假链式”（比如把第一步生成的 3000 字废话原封不动喂给第二步）。

### 2. Routing（路由分发）

先由低成本、低延迟的分类节点（小模型、规则引擎或 Embedding 分类器）识别输入意图，再把请求分流到各自定制的提示词、工具集或模型规格。

- **典型场景**：客服入口区分“查单（直接走 SQL Workflow）”“账单争议（走财务 RAG + 人工升级）”“技术故障（走排查 Agent）”；或按复杂度把简单问答路由到 Flash/Mini 级模型，把架构设计路由到高推理模型。
- **核心价值**：消除“一个提示词同时迎合 10 种需求”的互相干扰，同时将整体 Token 成本压低 50%–80%。
- **必须配置的护栏**：一定要有 **`fallback` / `low_confidence` 分支**。当路由置信度低于阈值时，宁可转交通用安全链路或人工澄清，也不要强行分错队列。

### 3. Parallelization（并行化：Sectioning 与 Voting）

并行化有两种截然不同的工程用法：
- **Sectioning（切片/分维度并行）**：把互不依赖的子任务同时发给多个节点，最后汇聚结果。例如审核一段用户提交内容时，一个节点并行生成业务回复，另一个独立节点并行跑安全合规审查（Guardrail），两者耗时取 `max(t1, t2)` 而非 `t1 + t2`。
- **Voting（多样本投票）**：对同一个高风险判断并发跑 3 次（不同 Prompt 视角或不同模型家族），采用多数表决或一票否决（例如安全漏洞审计中，任一审查员报 Critical 即拦截）。

### 4. Orchestrator-Workers（编排器-执行者）

与 Sectioning 最大的区别在于：**子任务的数量和内容无法事先写死**。中央编排器（Orchestrator）先审视输入，动态生成一份子任务清单；多个无状态 Worker 并行执行各自子任务；最后由综合器（Synthesizer）拼装最终交付物。

- **典型场景**：跨多个微服务仓库做一次 API 迁移改造（编排器先识别本次涉及哪 4 个文件，再派发 4 个 Worker 分别起草修改方案）；深度调研报告（编排器先拆出 5 个独立子问题并发检索）。
- **必须配置的护栏**：限制最大扇出数 `max_workers` 与最大递归深度（默认禁止 Worker 再派生新 Orchestrator，防止指数级爆炸）。

### 5. Evaluator-Optimizer（评审-优化闭环）

一个生成器（Generator）产出初稿，另一个职责分离的评审器（Evaluator）对照明确评分标准（Rubric）或确定性工具给出结构化缺陷列表，生成器只针对缺陷做定点修订，直到达标或触及 `max_iterations`。

- **生效的两个刚性前提**：
  1. **判断比生成容易（Verification < Generation）**：比如文学翻译的风格润色、SQL 查询性能审计、代码风格与单测修复。
  2. **反馈必须具体可操作**：评审器不能只说“写得不够专业”，而必须返回定位字段、违规条款和修订目标。

## 实战代码：用纯 Python `asyncio` 组合多模式文档审核管道

现实系统极少只用单一模式。下面用不到 130 行标准 Python 3.12+ 代码，演示如何把 **Routing + Parallelization（Sectioning）+ Evaluator-Optimizer** 组合成一个可观测、有预算上限、零黑盒框架依赖的异步编排管道：

```python
import asyncio
from dataclasses import dataclass
from typing import Literal, Protocol

from pydantic import BaseModel, Field


class RouteDecision(BaseModel):
    category: Literal["faq", "legal_review", "engineering_rfc"]
    confidence: float = Field(ge=0.0, le=1.0)


class ReviewFeedback(BaseModel):
    passed: bool
    issues: list[str] = Field(default_factory=list)
    score: int = Field(ge=1, le=5)


@dataclass(frozen=True)
class PipelineResult:
    route: str
    draft: str
    checks: dict[str, str]
    iterations: int
    status: Literal["approved", "needs_human_review", "fast_path"]


class ModelGateway(Protocol):
    async def route(self, text: str) -> RouteDecision: ...
    async def run_check(self, aspect: str, text: str) -> str: ...
    async def generate_draft(self, text: str, checks: dict[str, str], feedback: list[str]) -> str: ...
    async def evaluate_draft(self, text: str, draft: str) -> ReviewFeedback: ...


async def run_composed_review_pipeline(
    document: str,
    gateway: ModelGateway,
    *,
    max_revisions: int = 3,
    concurrency_limit: int = 4,
) -> PipelineResult:
    # 模式 1：Routing — 轻量分类，低置信度强制降级到人工复核路径
    decision = await gateway.route(document)
    if decision.confidence < 0.75:
        return PipelineResult(
            route="uncertain",
            draft="",
            checks={"router": f"low confidence ({decision.confidence:.2f})"},
            iterations=0,
            status="needs_human_review",
        )

    if decision.category == "faq":
        # 简单 FAQ 走单步快路径，避免过度编排浪费延迟和费用
        fast_answer = await gateway.generate_draft(document, {}, [])
        return PipelineResult("faq", fast_answer, {}, 1, "fast_path")

    # 模式 2：Parallelization (Sectioning) — 带信号量限流的并行多维度检查
    semaphore = asyncio.Semaphore(concurrency_limit)
    aspects = (
        ("compliance", "pii_scan", "terminology")
        if decision.category == "legal_review"
        else ("architecture", "security", "cost_impact")
    )

    async def bounded_check(aspect: str) -> tuple[str, str]:
        async with semaphore:
            # 对单次并行子任务设置超时，防止长尾节点拖垮整批汇聚
            result = await asyncio.wait_for(gateway.run_check(aspect, document), timeout=15.0)
            return aspect, result

    check_pairs = await asyncio.gather(*(bounded_check(a) for a in aspects))
    checks = dict(check_pairs)

    # 模式 3：Evaluator-Optimizer — 有界迭代，并追踪最佳草稿防止“越改越差”
    feedback_issues: list[str] = []
    best_draft = ""
    best_score = 0

    for iteration in range(1, max_revisions + 1):
        draft = await gateway.generate_draft(document, checks, feedback_issues)
        review = await gateway.evaluate_draft(document, draft)

        if review.score >= best_score:
            best_score = review.score
            best_draft = draft

        if review.passed:
            return PipelineResult(decision.category, draft, checks, iteration, "approved")

        # 若评审未给出具体问题，继续盲改没有意义，直接升级人工
        if not review.issues:
            break
        feedback_issues = review.issues

    return PipelineResult(
        route=decision.category,
        draft=best_draft,
        checks=checks,
        iterations=max_revisions,
        status="needs_human_review",
    )
```

注意这段代码里藏着 4 个很容易被教程忽略的生产级细节：
1. **并发闸门（`asyncio.Semaphore`）**：并行扇出时绝不无限制 `gather`，否则 20 个并发 Worker 瞬间触发 API `429 Too Many Requests`。
2. **保留历史最高分草稿（Best-of-N Tracking）**：Evaluator-Optimizer 经常出现“第 2 轮修好了 A 缺陷，却把原本完美的 B 段落改坏”的退化，记录 `best_draft` 避免返回更差的最后一轮结果。
3. **空反馈早停**：当 Evaluator 判失败却给不出具体 `issues` 时，继续循环只会白烧钱，必须立刻跳出。
4. **结构化输入契约**：并行检查的结果以 `dict[str, str]` 精确传给生成器，而不是拼接混乱的聊天历史。

### 本地运行模式延迟与成本估算

你可以用简单的命令行基准测试来对比串行 Chaining 与并行 Sectioning 的端到端延迟收益：

```bash
# macOS / Linux (Bash)
python3 -B -c "import asyncio, time; async def work(): await asyncio.sleep(0.2);
async def main():
    t0 = time.perf_counter(); [await work() for _ in range(4)]; print(f'sequential: {time.perf_counter()-t0:.2f}s')
    t0 = time.perf_counter(); await asyncio.gather(*(work() for _ in range(4))); print(f'parallel:   {time.perf_counter()-t0:.2f}s')
asyncio.run(main())"
```

```powershell
# Windows (PowerShell)
python -B -c "import asyncio, time
async def work(): await asyncio.sleep(0.2)
async def main():
    t0 = time.perf_counter()
    for _ in range(4): await work()
    print(f'sequential: {time.perf_counter()-t0:.2f}s')
    t0 = time.perf_counter()
    await asyncio.gather(*(work() for _ in range(4)))
    print(f'parallel:   {time.perf_counter()-t0:.2f}s')
asyncio.run(main())"
```

## 五大模式横向权衡表

| 模式 | 端到端延迟特征 | Token 成本倍率 | 确定性程度 | 最容易踩的工程坑 |
| --- | --- | --- | --- | --- |
| **Chaining** | 各步之和 $\sum t_i$ | $1.5\times \text{–} 3\times$ | 高 | 缺少中间 Gate 导致误差向后滚雪球；或把无关长历史全部传给下游 |
| **Routing** | 路由开销 + 单分支延迟 | 显著降低（$0.3\times \text{–} 0.7\times$） | 高 | 缺少低置信度兜底分支；路由误判后下游没有纠偏出口 |
| **Parallelization** | 最慢分支 $\max(t_i)$ | $k\times$（并发数） | 高 | 忽略限流引发 `429` 风暴；未处理单个分支失败导致的 `gather` 全盘崩溃 |
| **Orchestrator-Workers** | 编排 + $\max(t_{\text{worker}})$ + 综合 | $3\times \text{–} 10\times$ | 中 | 编排器拆出粒度极碎的 20 个子任务；Worker 间产出风格和术语冲突 |
| **Evaluator-Optimizer** | 单轮延迟 $\times$ 迭代轮数 | $2\times \text{–} 6\times$ | 中高 | **同模偏见（Self-Preference）**：同一个弱模型既当选手又当裁判，互相夸奖通过 |

> [!warning] 警惕 Evaluator-Optimizer 的“自己夸自己”陷阱
> 在没有外部确定性工具（如编译器、SQL EXPLAIN、正则校验）辅助时，让同一个模型在同一个上下文里审查自己的输出，往往容易陷入自我合理化。实战中应尽量做到：**优先用代码做硬验证**；若必须用 LLM 做评审，请使用独立上下文、显式负向清单（Checklist），甚至采用不同模型家族交叉评审。

## 自我检验

1. 你的代码审查机器人需要同时检查一个 PR 的“安全漏洞”“SQL 性能退化”“是否违背团队命名规范”和“文档同步更新”。应该用 Prompt Chaining 还是 Parallelization（Sectioning）？在错误处理上需要注意什么？

<details>
<summary>查看参考答案与解析</summary>

应该优先使用 **Parallelization（Sectioning）**。

- **为什么**：这 4 个审查维度彼此独立、互不依赖前序结果，并行执行可以把端到端延迟从 4 步之和压到最慢单一维度的耗时；同时每个审查节点只聚焦一份短小精准的 Checklist，准确率明显高于把 4 套规则塞进一个 Prompt。
- **错误处理要点**：使用 `asyncio.gather(..., return_exceptions=True)` 或 `asyncio.TaskGroup` 配合单分支超时隔离。如果“文档同步检查”因偶发网络故障超时，应将该维度标记为 `check_incomplete` 并单独告警，而不是把已经完成的“安全漏洞”和“SQL 性能”审查结果全部丢弃。

</details>

2. 什么时候应该从 Parallelization（Sectioning）升级为 Orchestrator-Workers？请举一个清晰的分界点。

<details>
<summary>查看参考答案与解析</summary>

分界点在于**子任务的集合能否在写代码时静态枚举**。

- 如果每个输入都需要跑固定维度（如上题的 4 项 PR 检查，或固定按“安全 / 法务 / 财务”三路审核合同），那就是 **Sectioning**——子任务清单写死在代码里，零编排开销且完全可预测。
- 如果面对的是“把整个仓库里所有使用旧鉴权中间件的接口迁移到 OAuth 2.0”，事先根本不知道涉及哪几个文件、各自有哪些接口依赖，必须先由一个编排节点扫描仓库、动态生成子任务清单，再派发 Worker 并发改造，这时才需要升级到 **Orchestrator-Workers**。

</details>

3. 在 Evaluator-Optimizer 闭环中，如果发现评审器在第 1 轮指出 3 个问题，生成器改完后第 2 轮评审器又吹毛求疵地挑出 3 个全新风格问题，导致总是跑满 `max_revisions` 却依然不通过，该如何治理？

<details>
<summary>查看参考答案与解析</summary>

这是典型的**无锚定评审漂移（Unbounded Critique Drift）**，可以通过四项手段治理：

1. **把 Rubric 拆分为“阻断项（Must-Fix）”与“建议项（Nice-to-Have）”**：只有阻断项失败才触发返工，风格偏好不允许阻断通过。
2. **锁定评审范围**：从第 2 轮开始，评审器主要核验“上一轮指出的问题是否已修复，以及是否引入新回归”，禁止每轮重新发明新标准。
3. **追踪单调改进（Monotonic Progress Check）**：如果连续两轮阻断项数量没有减少，或者综合分下降，立即停止循环并回退到 `best_draft`。
4. **尽量把客观规则下沉为确定性代码检查**：字数、JSON 格式、禁用词、引用 ID 合法性全部由代码断言，只把无法代码化的语义维度留给 LLM 评审器。

</details>

## 参考资料

- Anthropic Engineering, *Building Effective Agents* (2024): https://www.anthropic.com/engineering/building-effective-agents
- Python Official Docs, *asyncio — Asynchronous I/O & Task Synchronization*: https://docs.python.org/3/library/asyncio-sync.html
- 相关前置与进阶：[[Agent设计模式与工作流/01-Workflow与Agent的决策框架|01-Workflow 与 Agent 的决策框架]]、[[Agent设计模式与工作流/03-规划反思与停止条件|03-规划、反思与停止条件]]
