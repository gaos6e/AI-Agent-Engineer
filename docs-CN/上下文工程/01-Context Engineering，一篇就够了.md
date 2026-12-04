---
title: "Context Engineering，一篇就够了"
tags:
  - context-engineering
  - ai-agent
  - gssc-pipeline
  - agentic-system
aliases:
  - Context Engineering 一篇就够了
  - 上下文工程全景导读
difficulty: intermediate
estimated_minutes: 35
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 上下文工程/01-Context Engineering，一篇就够了.md
translation_route: en/context-engineering/01-context-engineering-in-one-guide
translation_default_route: zh-CN/上下文工程/01-Context-Engineering，一篇就够了
---

# Context Engineering，一篇就够了

> [!abstract] 核心心智模型
> - **LLM 是 CPU，上下文窗口是有限 RAM，上下文工程是操作系统内存管理器**：模型每一步能做出什么决策，完全取决于你在调用前放进它工作内存里的信号密度，而不是你私下藏在数据库里的全部知识。
> - **单步看 GSSC，多轮看“写选压隔”**：每一次模型调用前，系统应执行 **GSSC 流水线（Gather 采集 → Select 筛选 → Structure 排布 → Compress 压缩）**；跨多轮长程任务，则通过 **Write（写入/卸载）、Select（按需选取）、Compress（压缩/遮蔽）、Isolate（子 Agent 隔离）** 控制上下文熵增。
> - **短了会盲猜，长了会腐烂（Context Rot）**：把上下文塞满并不会让 Agent 更聪明，反而会同时触发污染、干扰、混淆与冲突四种退化，并把 TTFT 延迟与 Token 账单推向不可控区间。

## 1. 为什么“写好一句 Prompt”撑不起生产 Agent？

很多工程师刚从单轮问答转向多步 Agent 开发时，会习惯性地把所有问题都归因于“Prompt 不够好”或者“模型不够强”。但真实线上故障复盘反复揭示一个反直觉的事实：**在基础模型已具备强推理能力的 2026 年，绝大多数生产 Agent 失效都是上下文供给失效，而非模型智商不足。**

把两个极端事故放在一起看，你立刻就能建立直觉：

- **极端 A：上下文饥饿（Context Starvation）**。假设你的邮件助手收到一句“明天方便碰一下吗？”。如果调用模型时只塞进这封邮件正文，哪怕用最顶级的推理模型，它也只能礼貌地反问“您几点方便？”。反过来，如果在调用前动态装配进四样东西——日历空档（明天已排满，周四下午空闲）、联系人档案（核心合作方，高优先级）、历史往来风格（简洁非正式）、工具 Schema（`propose_meeting_slot`）——一个中等尺寸模型就能直接给出专业回复并创建待确认日程。差距不在智力，在**信息供给**。
- **极端 B：上下文肥胖与腐烂（Context Obesity & Rot）**。假设一个 Coding Agent 连续排查一个跨 15 个文件的并发 Bug，系统采用最朴素的 `messages.append()` 策略，把每次 `pytest` 全量 400 行日志、每次 `grep` 返回、三次走弯路的错误假设和废弃补丁原封不动保留在对话里。到了第 18 轮，上下文膨胀到 95K Token：已修复的旧报错持续抢占注意力，模型反复去改一个三轮前就已经撤销的接口；单步调用延迟翻了 5 倍；最后在第 22 轮因为工具输出触发窗口上限直接报错崩溃。

这两种失败共同指向一个工程结论：**上下文不是免费的垃圾桶，而是一种稀缺、易腐烂、带有成本与安全属性的运行时工作内存。** 上下文工程（Context Engineering）就是专门负责调度这份工作内存的系统工程。

## 2. 全景架构：三类上下文、GSSC 流水线与四原语

### 2.1 Context 远不止聊天记录

进入模型的完整 Payload（我们称之为 **Context Pack**）通常由三类异构信息汇聚而成：

| 上下文类别 | 回答的核心问题 | 典型构成 | 变化频率 |
| --- | --- | --- | --- |
| 指导性上下文（Guiding） | 目标是什么、边界在哪里、输出长什么样 | System Prompt、安全红线、输出 JSON Schema、极少量精炼示例 | 极低（应固定在前缀吃 KV-Cache） |
| 信息性上下文（Informational） | 做决策必须依赖哪些事实与当前状态 | 结构化任务状态、RAG 证据片段、外部文件摘要、受控召回的长期记忆 | 中高（随步骤动态变化） |
| 行动性上下文（Actionable） | 手头有哪些工具、刚才执行了什么结果 | Tool / MCP Schema、历史 Tool Calls、工具返回值与执行轨迹 | 高（最容易把窗口撑爆的头号元凶） |

```mermaid
flowchart LR
    G["指导性上下文: 策略 / Schema / 示例"] --> P1["Gather 采集多源候选"]
    I["信息性上下文: 状态 / RAG / 记忆"] --> P1
    A["行动性上下文: 工具定义 / 调用轨迹"] --> P1
    P1 --> P2["Select 权限与时效门禁筛选"]
    P2 --> P3["Structure 稳定前缀 + 信任分区"]
    P3 --> P4["Compress 卸载 / 遮蔽 / 摘要"]
    P4 --> M["LLM 下一步推理"]
    M --> O["回答 / 结构化决策 / 工具调用"]
```

### 2.2 统一两种主流框架：GSSC 流水线 × 写选压隔

2025—2026 年的社区与工业界形成了两套高频出现的上下文工程方法论，很多同学容易把它们当成互相替代的概念，其实它们正好描述了**时间轴上的两个正交切面**：

1. **单步装配切面 —— GSSC 流水线**（见开源项目 [`hello-agents`](https://github.com/datawhalechina/hello-agents)）：站在“即将发起下一次 LLM 调用”这一瞬间，把上下文构造拆成四个确定性阶段：
   - **Gather（采集）**：从规则配置、任务状态、混合检索、工具观察与记忆层收集候选素材（或仅收集轻量句柄指针）。
   - **Select（筛选）**：先过安全门禁（权限 ACL、信任等级、生效日期），再做去重、相关性重排与 Token 预算截断。
   - **Structure（组织）**：按“稳定前缀在前、动态后缀在后”的原则分区排布，最大化 KV-Cache 命中率并用清晰边界隔离不可信数据。
   - **Compress（压缩）**：对仍然超预算或信噪比偏低的片段执行工具结果卸载、观测遮蔽、结构化抽取或供应商 Compaction。
2. **多轮生命周期切面 —— Write / Select / Compress / Isolate**（Anthropic & LangChain 总结）：站在“持续几十步甚至数小时的长程 Agent”维度，描述信息如何跨越窗口生命周期流动：
   - **Write（写入与卸载）**：把阶段性计划、结构化状态、大体积工具输出（如 10MB 日志或完整 SQL 结果集）写到窗口外的 Scratchpad、文件系统或长期记忆库，窗口里只留摘要与引用指针。
   - **Select（按需选取）**：支持两类模式——确定性/检索式预加载（RAG），以及现代 Coding Agent 偏爱的 **JIT（Just-in-Time）按需读取**（只给文件路径和索引，模型需要哪段再用工具读哪段）。
   - **Compress（压缩）**：对单条轨迹去重、遮蔽陈旧工具输出或触发有保真约束的阶段总结。
   - **Isolate（隔离）**：当子任务需要大量试错探索（如翻查 30 个源码文件或检索 20 篇网页）时，派发一个**全新干净窗口的子 Agent** 去吸收全部探索噪音，只把浓缩后的“结论 + 证据 ID + 遗留风险”交回给主控 Agent。

### 2.3 四种上下文退化病理（Context Pathologies）

如果放任上下文无限累加，系统几乎必然滑向 Drew Breunig 总结的四种耦合退化：

```mermaid
flowchart TB
    W["未治理的长程上下文"] --> P["上下文污染 Poisoning: 幻觉或注入进入历史"]
    W --> D["上下文干扰 Distraction: 陈旧轨迹遮蔽当前目标"]
    W --> F["上下文混淆 Confusion: 冗余工具与无关文档诱发误选"]
    W --> X["上下文冲突 Clash: 新旧版本或早晚结论自相矛盾"]
    P -. "错误结论被后续反复引用" .-> X
    D -. "信噪比持续跌落" .-> F
```

- **污染（Poisoning）**：第 3 轮模型产生的一个轻微幻觉（例如把 API 字段名记错）或外部网页夹带的提示注入被写进对话历史或长期记忆，后续 20 轮模型会把它当成“已确认事实”不断放大。
- **干扰（Distraction）**：历史中塞满已解决的旧报错、长段闲聊和无关代码，模型注意力被稀释，开始机械复读历史模式而不是遵守 System Prompt 里的约束。
- **混淆（Confusion）**：一次性往窗口里挂载 80 个高度相似的 MCP 工具或 30 段近重复文档，模型在语义相近的选项之间频繁挑错工具或遗漏关键例外条款。
- **冲突（Clash）**：2025 年旧版退款政策与 2026 年新版政策同时存在，或者用户在第 2 轮说“预算 3000”、第 9 轮改成“预算 5000”，未加版本治理的上下文会让模型在冲突信号间随机摇摆。

### 2.4 子 Agent 隔离与外部卸载架构

应对上述退化，2026 年最经得起生产检验的组合拳是 **External Offloading（外部卸载）+ Subagent Isolation（子 Agent 隔离）**：

```mermaid
flowchart TB
    L["主控 Agent: 持有全局目标 / 状态机 / 稳定策略"]
    FS["外部工作区: Scratchpad / Artifact Store / 长期记忆"]
    subgraph Sub1["隔离上下文 A: 代码探索子 Agent"]
        A1["读取 20 个源文件与 grep 日志"] --> A2["返回 300 Token 定位结论 + 文件行号"]
    end
    subgraph Sub2["隔离上下文 B: 资料核查子 Agent"]
        B1["抓取网页并交叉比对版本"] --> B2["返回结构化摘要 + 来源 URI + 冲突标注"]
    end
    L -- "下发精简任务契约" --> A1
    L -- "下发精简任务契约" --> B1
    A2 -- "仅交付高密度证据包" --> L
    B2 -- "仅交付高密度证据包" --> L
    L <--> FS
```

## 3. 代码实战：从“朴素全量拼接”到“GSSC + 工具结果卸载”

下面的 Python 3.12+ 对比展示了两种截然不同的上下文装配方式。左边（Before）是大量原型代码在线上翻车的写法；右边（After）引入了最核心的 **GSSC 装配 + 大体积工具输出卸载（Offloading）** 机制：超过阈值的工具输出不再直接塞进 Prompt，而是写入外部存储并替换为“可追溯句柄 + 首尾预览”。

### Before：朴素追加，窗口迟早被工具日志撑爆

```python
# 反例：把所有工具输出和检索片段无差别追加进消息列表
def naive_append_step(
    messages: list[dict[str, str]],
    tool_output: str,
    retrieved_docs: list[str],
) -> list[dict[str, str]]:
    # 隐患 1：没有权限/时效/预算检查，retrieved_docs 越多越容易触发 Context Rot
    # 隐患 2：若 tool_output 是一段 40KB 的构建日志，直接吃掉上万 Token 并污染后续轮次
    combined = "\n\n".join(retrieved_docs) + "\n\nTool output:\n" + tool_output
    messages.append({"role": "user", "content": combined})
    return messages
```

### After：GSSC 确定性装配器 + 大工具输出外部卸载

```python
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
import hashlib
import json


@dataclass(frozen=True)
class CandidateChunk:
    chunk_id: str
    section: str  # "policy" | "state" | "evidence" | "tool_result"
    content: str
    estimated_tokens: int
    priority: int
    required_permission: str
    effective_from: date
    expires_on: date | None = None


class ArtifactStore:
    """将巨型工具输出卸载到窗口外，只向模型暴露紧凑指针与摘要预览。"""

    def __init__(self, max_inline_chars: int = 800) -> None:
        self._max_inline_chars = max_inline_chars
        self._objects: dict[str, str] = {}

    def offload_if_large(self, tool_name: str, raw_output: str) -> str:
        if len(raw_output) <= self._max_inline_chars:
            return raw_output
        digest = hashlib.sha256(raw_output.encode("utf-8")).hexdigest()[:12]
        uri = f"artifact://{tool_name}/{digest}"
        self._objects[uri] = raw_output
        lines = raw_output.splitlines()
        head = "\n".join(lines[:5])
        tail = "\n".join(lines[-5:]) if len(lines) > 5 else ""
        return (
            f"[OFFLOADED uri={uri} chars={len(raw_output)} lines={len(lines)}]\n"
            f"Head preview:\n{head}\n...\nTail preview:\n{tail}\n"
            f"Hint: call read_artifact(uri='{uri}', start_line=..., end_line=...) if needed."
        )

    def read_slice(self, uri: str, start_line: int, end_line: int) -> str:
        text = self._objects[uri]
        lines = text.splitlines()
        return "\n".join(lines[max(0, start_line - 1) : end_line])


def assemble_gssc_context(
    *,
    system_policy: str,
    task_state: dict[str, object],
    candidates: list[CandidateChunk],
    granted_permissions: set[str],
    as_of: date,
    evidence_token_budget: int,
) -> dict[str, object]:
    """执行精简版 GSSC：Gather(入参) -> Select -> Structure -> Compress。"""
    # 1. Select：安全与时效门禁优先于相关性优先级
    eligible = [
        c
        for c in candidates
        if c.required_permission in granted_permissions
        and c.effective_from <= as_of
        and (c.expires_on is None or as_of < c.expires_on)
    ]
    eligible.sort(key=lambda c: (-c.priority, c.chunk_id))

    selected: list[CandidateChunk] = []
    excluded_ids: list[str] = []
    used = 0
    for chunk in eligible:
        if used + chunk.estimated_tokens <= evidence_token_budget:
            selected.append(chunk)
            used += chunk.estimated_tokens
        else:
            excluded_ids.append(chunk.chunk_id)

    # 2. Structure：稳定策略放前缀，动态状态与带 ID 证据放后缀（保护 KV-Cache）
    return {
        "cacheable_prefix": system_policy,
        "dynamic_suffix": {
            "task_state": json.dumps(task_state, ensure_ascii=False, sort_keys=True),
            "evidence": [
                {"id": c.chunk_id, "section": c.section, "content": c.content}
                for c in selected
            ],
            "budget_used_est": used,
            "budget_excluded": excluded_ids,
        },
    }
```

> [!tip] 为什么 Offloading 往往优于直接用 LLM 做摘要？
> 用小模型摘要一段 600 行堆栈日志不仅增加额外延迟和成本，还经常把最关键的一行根因报错“概括没了”。先把原文无损写到 `ArtifactStore`、把 10 行首尾预览和 `uri` 放进窗口，既立刻省下 90% Token，又保留了模型按行号 **JIT 回查原文** 的零失真逃生通道。

## 4. 概念辨析与工程权衡：Prompt、RAG、Context 与 Memory

工程团队最容易踩的坑之一，就是把四个相邻层级混为一谈，导致架构职责错位：

| 工程层级 | 核心职责 | 典型失效信号 | 在本知识库中的深入课程 |
| --- | --- | --- | --- |
| Prompt Engineering | 定义任务目标、约束红线、输出 Schema 与评分口径 | 目标含糊、输出格式漂移、推理模型被僵硬 CoT 束缚 | [[提示词工程/00-目录\|提示词工程]] |
| RAG（检索增强生成） | 离线文档切分、混合检索与相关性重排 | 召回漏掉关键段落、表格结构断裂、多跳查不全 | [[知识库与向量检索/00-目录\|知识库与向量检索]]、[[RAG/00-目录\|RAG]] |
| Context Engineering | 单步 GSSC 装配、KV-Cache 前缀稳态、预算分配、卸载与子 Agent 隔离 | 窗口溢出、缓存命中率骤降、工具日志挤占证据、新旧冲突 | 本课程（第 02–08 课） |
| Agent Memory Systems | 跨会话的情景/语义/程序性记忆抽取、冲突合并、衰减与遗忘 | 一次偶发闲聊污染永久画像、过期记忆误导新会话 | [[Agent记忆系统/00-目录\|Agent 记忆系统]] |

**常见误区速览**：

1. **“窗口都 1M / 2M 了，还需要上下文工程吗？”** 需要，而且更需要。长窗口解决的是“能不能装下”，解决不了“TTFT 延迟翻倍、每轮按总输入重复计费、以及信息淹没导致的有效召回下降”。
2. **“MCP 协议是不是会自动帮我管好上下文？”** 不会。[[MCP/00-目录|MCP]] 解决的是工具与数据源的标准化接入（让 Gather 更方便），但如果把 100 个 MCP 工具的完整 JSON Schema 全量塞进系统前缀，反而会立刻诱发上下文混淆和巨额固定 Token 税。
3. **“多拆子 Agent 就一定比单 Agent 好？”** 并非如此。Cognition 在《Don't Build Multi-Agents》中尖锐指出：如果子任务之间强耦合、需要共享隐式上下文，盲目拆成多个彼此看不见全局的并行子 Agent，反而会产生自相矛盾的决策。**隔离适合“重读取、低耦合、可验证交付”的探索任务**，而不适合把强一致写入硬拆成信息孤岛。

## 5. 自测题

1. 你的客服 Agent 在接入 60 个新工具后，原本 94% 的准确率跌到 78%，日志显示模型频繁调用参数相似但语义错误的工具，而且单次请求输入增加了 18,000 Token。这属于四种上下文退化中的哪一种？从 GSSC 的哪个环节入手修复最有效？

<details>
<summary>查看参考答案与解析</summary>

这主要是**上下文混淆（Context Confusion）**叠加高固定 Token 税：60 个语义接近的工具 Schema 常驻行动性上下文，分散了模型对真正相关工具的注意力。

最有效的修复在 **Gather / Select 阶段引入按需工具发现（Tool Search / 分层路由）**，只向当前步骤暴露核心元工具与与当前意图相关的少量工具子集，同时注意**不要在单次会话中频繁改写已缓存的工具前缀**（参见第 04 课关于 KV-Cache 前缀稳定性与工具遮蔽的权衡）。

</details>

2. 对比“把 500 行测试失败日志交给小模型总结成 100 字”与“将原文写入 ArtifactStore 并仅向主窗口返回指针 + 首尾关键片段”，二者在信息保真度、延迟和可恢复性上各有什么优劣？

<details>
<summary>查看参考答案与解析</summary>

- **LLM 摘要**：优点是可读性好、无需额外工具轮次；缺点是有额外模型调用延迟和费用，且属于**有损压缩**，一旦摘要器漏掉具体报错行号或堆栈变量，后续步骤无法凭空恢复。
- **外部卸载（Offloading）**：优点是零额外 LLM 调用、无损留存原文、天然可追溯；缺点是若首尾预览不足以定位根因，模型需要多发起一次 `read_artifact` 工具调用。

生产最佳实践通常是**先卸载留指针 + 规则抽取关键错误行**，让模型仅在必要时按行号 JIT 回读，把有损 LLM 摘要留作长程阶段收束的最后手段。

</details>

3. 同样是解决“主 Agent 窗口太长”的问题，**压缩（Compress）** 与 **隔离（Isolate）** 的本质区别是什么？什么时候优先用隔离，什么时候不该用隔离？

<details>
<summary>查看参考答案与解析</summary>

- **压缩**作用于**单条信息流内部**，通过裁剪、遮蔽或摘要提高单位 Token 的信息密度。
- **隔离**作用于**多条信息流之间**，通过给子任务分配独立上下文窗口，让探索期的海量中间轨迹留在子窗口里“就地消化”，只把结构化结论和证据 ID 传回主窗口。

**优先用隔离**：调研多个文档源、大仓库代码检索、独立代码审查等“高读取噪音、交付物边界清晰、结果可独立验证”的子任务。**避免盲目隔离**：多个子步骤需要共享细粒度实时状态或协同修改同一组强耦合文件时，过度隔离会导致子 Agent 做出互相冲突的局部决策。

</details>

4. 为什么说 GSSC 流水线（Gather → Select → Structure → Compress）和 Anthropic 提出的 Write / Select / Compress / Isolate 并不冲突？请说明它们在一次 20 轮 Coding Agent 任务中如何协同工作。

<details>
<summary>查看参考答案与解析</summary>

两者分别对应**微观单步**与**宏观多轮**两个维度：

- 在宏观 20 轮生命周期中，Agent 不断把阶段计划与大日志 **Write** 到外部状态/文件，必要时派生子 Agent **Isolate** 探索分支，跨越阈值时对历史执行 **Compress**。
- 而在 20 轮里的**每一次 LLM 调用前**，运行时都要执行一遍 **GSSC**：从状态、文件、工具结果和记忆里 **Gather** 候选，按权限/时效/预算 **Select**，按稳定前缀与信任边界 **Structure**，并在送入模型前对超长片段 **Compress**。

</details>

## 6. 参考资料

- [Anthropic Engineering: Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)（核验于 2026-12-04）
- [Datawhale `hello-agents`: Context Engineering 与 GSSC 流水线](https://github.com/datawhalechina/hello-agents)（核验于 2026-12-04）
- [Drew Breunig: How Contexts Fail and How to Fix Them](https://www.dbreunig.com/2025/06/22/how-contexts-fail-and-how-to-fix-them.html)（核验于 2026-12-04）
- [Cognition: Don't Build Multi-Agents](https://cognition.ai/blog/dont-build-multi-agents#principles-of-context-engineering)（核验于 2026-12-04）
- [Lance Martin: Context Engineering for Agents](https://rlancemartin.github.io/2025/06/23/context_engineering/)（核验于 2026-12-04）
- [12-Factor Agents: Factor 3 — Own Your Context Window](https://github.com/humanlayer/12-factor-agents/blob/main/content/factor-03-own-your-context-window.md)（核验于 2026-12-04）
- [Duo Huang: Context Engineering，一篇就够了](https://huangduo.me/2025/08/15/context-engineering/)（背景参考，核验于 2026-12-04）

## 下一步

进入 [[上下文工程/02-Token、上下文窗口与预算|Token、上下文窗口与预算]]，把宏观架构落到精确的容量规划、隐性 Token 税核算与失败关闭预算机制上。
