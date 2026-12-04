---
title: "GraphRAG：用实体图谱与社区摘要突破全局语义检索瓶颈"
aliases:
  - GraphRAG 论文导读
  - Global Sensemaking RAG 导读
tags:
  - ai-agent
  - landmark-readings
  - rag
  - graphrag
content_origin: original
content_status: validated
source_type: paper
source_title: "From Local to Global: A Graph RAG Approach to Query-Focused Summarization"
source_url: https://arxiv.org/abs/2404.16130
source_version: arXiv v2
source_date: 2024-04-24
source_checked: 2026-12-04
lang: zh-CN
translation_key: landmarks/14-GraphRAG-全局结构化知识图谱检索.md
translation_route: en/landmarks/14-graphrag-global-structured-knowledge-graph-retrieval
translation_default_route: zh-CN/landmarks/14-GraphRAG-全局结构化知识图谱检索
---

# GraphRAG：用实体图谱与社区摘要突破全局语义检索瓶颈

> [!info] 原始来源
> Darren Edge、Ha Trinh、Newman Cheng、Joshua Bradley、Alex Chao、Apurva Mody、Steven Truitt、Jonathan Larson（Microsoft Research），2024-04-24：[From Local to Global: A Graph RAG Approach to Query-Focused Summarization](https://arxiv.org/abs/2404.16130)（配套开源实现：[microsoft/graphrag](https://github.com/microsoft/graphrag)）。
>
> 本页是原创学习导读，不含原文复刻；论文版权与完整内容以原始来源为准。

> [!abstract] 核心心智模型
> - **局部点查（Local Lookup）与全局综合（Global Sensemaking）是两类本质不同的问题**：传统向量 RAG 擅长从百万字语料里捞出包含答案的那 3 个局部切片，但面对“这批文档反复暴露出哪几类系统性主题？”这种跨全语料综合问题（QFS），top-$k$ 相似度检索注定只见树木不见森林。
> - **把无结构文本索引成“层级社区地图”**：GraphRAG 在离线阶段用 LLM 抽取实体、关系与声明构建知识图谱，再用 Leiden 社区发现算法把图谱逐层聚类成从宏观到微观的社区树，并自底向上预先生成每个社区的结构化摘要。
> - **用 Map-Reduce 替代“硬塞进单次上下文”**：回答全局问题时，系统把同层级的社区摘要打散装桶，并行让模型产出带相关性打分（0–100）的局部答案（Map），再过滤无关桶并按得分降序归约成最终全局报告（Reduce）——以可预测的索引与查询成本换取覆盖全语料的综合视野。

## 学完后你应该能做到什么

读完本篇，你应该能够：

1. 准确区分**局部事实检索**与**全局查询导向摘要（Query-Focused Summarization, QFS）**，解释为什么单纯调大向量 RAG 的 `top_k` 或换更好的 Embedding 模型依然解决不了全局综合问题。
2. 完整画出 GraphRAG 从原始文档到最终答案的**离线索引六阶段**与**在线 Map-Reduce 查询阶段**。
3. 说明 **Gleanings（多轮补抽）**、**Leiden 层级社区检测**与**自底向上社区摘要**各自解决什么工程瓶颈。
4. 区分 GraphRAG 的 **Global Search**、**Local Search** 以及后续演进出的 **DRIFT Search** 分别适合哪类业务问题。
5. 用现代 Python 写出一套最小可用的图谱社区摘要 + 并行 Map-Reduce 检索原型。
6. 冷静权衡 GraphRAG 的真实工程账单（离线 Token 爆炸、增量更新重构成本、实体消歧漂移），判断何时该用混合向量 RAG、何时该用 LightRAG / LazyGraphRAG、何时才真正值得上完整 GraphRAG。

## 先把问题说清楚：为什么向量 RAG 一遇到“全局总结题”就原形毕露

假设你是一家基础设施公司的 SRE 负责人，知识库里躺着过去 12 个月的 600 份线上事故复盘文档（Postmortems，总计约 120 万 tokens）。现在你问基于向量 RAG 搭出来的内部助手两个问题：

- **问题 A（局部点查）**：“2026 年 3 月 14 日支付网关超时事故的直接根因和回滚命令是什么？”
  - 向量 RAG 表现极佳：查询语句里的“3 月 14 日”“支付网关超时”直接命中对应复盘文档的 2–3 个 chunk，大模型照着引用就能给出满分答案。
- **问题 B（全局综合 / Sensemaking）**：“回顾全年 600 份复盘，我们各条业务线反复暴露出哪几类系统性架构隐患？它们之间存在什么关联？”
  - 向量 RAG 瞬间哑火！原因不是 Embedding 不够强，而是**数学假设错了**：没有任何单个 600-token 的文本切片里写着“全年系统性隐患总结”。你的问题与所有 600 份文档都只有泛泛的语义距离，top-10 检索最终只会随机抓回 10 份碰巧写了“系统性”“架构隐患”字眼的零碎事故，大模型一本正经地把这 10 份局部个案包装成“全年五大隐患”——漏掉了另外 590 份里占比最高却只写着具体组件名（如 `etcd lease`、`PgBouncer`、`Redis hot key`）的真正高频模式。

把全量 120 万 tokens 直接塞进超长上下文模型行不行？就算窗口装得下，单次推理延迟高达数十秒、每次提问都要烧掉上百万 input tokens，而且长上下文中间区域仍存在严重的注意力稀释。

Microsoft Research 的 GraphRAG 论文提出了一个干净的破局思路：**如果语义结构本来就跨文档存在，那就不要在查询时才临时去海底捞针，而是在索引期先把语料的全局图谱结构与多粒度摘要建好。**

## 一句话抓住它

GraphRAG 用 LLM 将整批文档抽成实体—关系知识图谱，借 Leiden 算法将图谱递归划分为多层级主题社区并预生成社区摘要；面对全局综合问题时，再在目标层级的社区摘要上执行带评分过滤的 Map-Reduce 归约，从而把不可扩展的百万 token 全局总结转化为结构化、可并行、可追溯的图谱检索。

```mermaid
flowchart TD
    subgraph OFFLINE["离线索引阶段（Index Time：重计算、高覆盖）"]
        D["原始文档集合（Source Documents）"] --> C["文本切片（Text Chunks，如 600 tokens）"]
        C -->|"LLM 抽取 + 多轮 Gleanings"| E["实体、关系与声明实例（Element Instances）"]
        E -->|"按节点/边聚合描述"| S["去重后的实体与关系摘要（Element Summaries）"]
        S -->|"Leiden 层级社区检测"| COM["多层社区树（C0 宏观 → C1 → C2 → C3 微观）"]
        COM -->|"自底向上生成报告"| CS["社区摘要集合（Community Summaries）"]
    end

    subgraph ONLINE["在线全局查询阶段（Query Time：Map-Reduce）"]
        Q["全局问题（Global Sensemaking Query）"] --> MAP["Map：打散分桶社区摘要，并行生成中间答案 + 0–100 相关性分"]
        CS --> MAP
        MAP --> FILT["过滤 0 分结果，按得分降序截断装入 Reduce 上下文"]
        FILT --> RED["Reduce：综合高分中间答案生成最终全局回答"]
    end
```

## 深入机制：拆解离线建图与在线 Map-Reduce 的六个关键设计

### 1. 文本切片大小与多轮补抽（Gleanings）的隐蔽权衡

很多工程师以为切片越大越好，但在 GraphRAG 的实体抽取阶段，论文做了一组非常反直觉的对照实验：
- **切片越大（如 2,400 tokens），LLM 漏抽实体越严重**——在单次长文本抽取里，模型习惯只挑最显眼的几个主角，忽略中后段的重要实体与弱关系。
- **使用更小切片（如 600 tokens）+ 1–2 轮 Gleanings（补抽循环）**，实体召回率显著高于大块单次抽取。

所谓 **Gleaning**，就是在第一次抽取结束后，再问模型一句：“上一轮抽取是否遗漏了任何重要实体或关系？（YES/NO）”如果回答 `YES`，就继续让模型补抽尚未列出的元素，直到回答 `NO` 或达到预设补抽轮数上限。这是典型的用少量额外推理换取图谱连通性的工程手法。

### 2. 从元素实例到去重摘要（Element Summaries）

同一个实体（例如 `OrderService` 或 `数据库连接池`）会在几十篇文档里被反复提及，每次提及都伴随一段局部描述。GraphRAG 先把指向同一实体名与同一条 `(source, target)` 边的多次抽取结果聚合起来，再调用 LLM 为每个实体节点和每条关系边压缩出一段统一的**元素摘要**，同时记录节点度（Degree）与关系权重（出现频次）。

> [!note] 为什么还要抽“声明 / 协变量（Covariates / Claims）”？
> 实体和关系描述的是静态拓扑（“服务 A 依赖组件 B”），但大量现实分析需要带时间、状态与因果的事实断言（“2026-Q2 服务 A 因连接池耗尽触发了 4 次 P1 故障”）。GraphRAG 可选抽取这类结构化 Claim 挂在实体上，极大丰富社区摘要的证据密度。

### 3. Leiden 层级社区检测：把平坦的图折叠成主题金字塔

建好知识图谱之后，如果图里有 20,000 个节点和 80,000 条边，依然无法直接喂给 LLM。GraphRAG 使用图论中经典的 **Leiden 算法**（Louvain 算法的改进版，保证划分出的社区内部严格连通、不会出现“断链伪社区”）优化模块度（Modularity），对全图做**递归层级划分**：

- **Level 0（C0，根社区层）**：社区数量最少（例如十几个），覆盖全语料最宏观的几个顶层主题域。
- **Level 1 / Level 2（C1 / C2，中层社区）**：把大社区继续细分成几十到上百个具体子系统或专题簇。
- **Level 3（C3，叶子社区）**：最细粒度的紧密实体团簇，保留最多具体案例与细节。

层级结构带来一个巨大的工程红利：**同一份离线索引，在线时可以按预算和精度需求灵活选择检索层级**。想快速低成本扫一眼宏观趋势，就在 `C0`/`C1` 上做 Map-Reduce；需要挖掘细粒度长尾隐患，就下沉到 `C2`/`C3`。

### 4. 自底向上的社区摘要生成（Bottom-Up Summarization）

怎么给一个包含上千个节点的顶层大社区写摘要，而不撑爆上下文窗口？GraphRAG 采用**自底向上（Bottom-Up）**的归纳策略：

1. **叶子社区**：直接把社区内按节点度 + 边权排序后的核心实体摘要、关系摘要和 Claims 填入上下文（装不下时优先保留高中心性边），生成结构化社区报告（标题、摘要、关键发现列表、影响评分）。
2. **父级社区**：如果它的全部子节点细节超过窗口，就**用其下属子社区的摘要替代原始底层细节**（优先保留高权重子社区）来合成父级报告。

这样，每一层的社区摘要既不丢失关键结构信号，又能严格贴合模型的有效注意力预算。

### 5. 全局查询（Global Search）：带随机打散与评分过滤的 Map-Reduce

当用户提交全局问题 $Q$ 时，GraphRAG 选择指定社区层级（例如 `C1`）的所有社区摘要 $\{S_1, S_2, \dots, S_M\}$：

1. **随机打散并分桶（Shuffle & Chunk）**：先随机打乱摘要顺序再按固定 token 大小打包成批次 $B_1, \dots, B_K$，避免所有相关社区都挤在同一个批次里导致信息被单次输出长度截断。
2. **Map 阶段（并行局部回答 + 相关性评分）**：对每个批次 $B_j$ 并行调用 LLM，要求输出若干条“论点（Points）”，**每条论点必须附带一个 0 到 100 的帮助度评分（Helpfulness Score）**，明确衡量该论点对回答 $Q$ 有多大价值。
3. **过滤与排序**：直接丢弃评分为 `0` 的噪音论点，把剩余全部论点按得分从高到低排序，依次填入 Reduce 阶段的上下文窗口直到触及预算上限。
4. **Reduce 阶段（全局综合）**：单次调用 LLM，将所有高分论点去重、归类、建立因果联系并生成最终带引用来源（社区 ID）的全局报告。

### 6. Global、Local 与 DRIFT：不是所有问题都要跑全图 Map-Reduce

微软团队在开源实现与后续迭代中把 GraphRAG 的查询路由明确分成了三种模式：

| 检索模式 | 核心工作方式 | 擅长的问题类型 | 延迟与成本 |
| --- | --- | --- | --- |
| **Global Search** | 遍历某一层级全部社区摘要执行 Map-Reduce | 全局主题归纳、跨文档趋势分析、系统性风险盘点 | 较高（需并行调用 $K$ 次 Map + 1 次 Reduce） |
| **Local Search** | 先用向量检索命中与问题最相关的入口实体，再沿图谱展开其邻居实体、关系、对应社区摘要与原始 Text Units | 围绕特定实体、服务、人物或子系统的深度多跳问答 | 中低（接近一次增强型单轮生成） |
| **DRIFT Search** | 先用 Global 风格的社区摘要产出初步假设与追问方向，再在多个局部社区内做迭代 Local Search 细化证据 | 既需要全局视角指引、又需要底层具体案例佐证的复杂调查题 | 中等（比纯 Global 精准且往往更省 Token） |

```mermaid
flowchart LR
    U["用户查询 Q"] --> R{"查询路由器（Router）"}
    R -->|"单文档/精确条款/最新日志"| V["混合向量 RAG（BM25 + Dense + Rerank）"]
    R -->|"特定实体多跳关系"| L["GraphRAG Local Search（实体子图 + 原文切片）"]
    R -->|"全语料宏观模式与趋势"| G["GraphRAG Global Search（社区摘要 Map-Reduce）"]
    R -->|"宏观假设 + 微观证据追查"| DR["DRIFT Search（社区引导的局部迭代检索）"]
```

## 走完一次：盘点 600 份线上事故复盘中的系统性隐患

我们回到开头 SRE 负责人的问题：“回顾过去 12 个月的 600 份复盘，系统反复暴露出哪几类架构隐患？”

1. **离线建图阶段**：
   - 切片器把 600 份复盘切分为约 2,200 个 600-token 的 Text Units。
   - LLM + 1 轮 Gleaning 抽出了 4,800 个实体（如 `PgBouncer`、`Checkout-API`、`Redis-Cluster-02`、`重试风暴`、`灰度配置中心`）与 11,500 条关系（例如 `Checkout-API --[无退避重试打爆]--> PgBouncer`）。
   - Leiden 算法在 Level 1 划分出 36 个主题社区，其中社区 `#14` 聚集了跨越 47 份不同服务复盘的“客户端无抖动重试 + 下游连接池耗尽”子图，社区 `#27` 聚集了“配置热更新缺少 Schema 校验导致全量雪崩”子图——注意，这些复盘原文里甚至**从未共同出现过“系统性架构隐患”这几个字**，但因为它们共享 `连接池`、`重试策略`、`配置中心` 等实体桥接节点，Leiden 算法天然把它们聚在了一起！
2. **在线 Map 阶段**：
   - 36 份 Level-1 社区摘要随机打散装成 6 个并发批次（每批约 6,000 tokens），并行发给 LLM。
   - 批次 1 输出两条高分论点：`[score=95]` “跨 6 条业务线的连接池级联耗尽均源于无指数退避重试（见社区 #14）”；`[score=88]` “配置中心缺少前置校验与灰度回滚引发 19 起 P1（见社区 #27）”。
   - 批次 4 里只包含“办公网 VPN 证书过期”“测试环境磁盘满”等低频杂项社区，模型对其打分 `0` 或 `15`。
3. **在线 Reduce 阶段**：
   - 系统过滤掉所有 `0` 分论点，按分数降序把前 18 条高分论点交给 Reduce 模型。
   - 最终生成的报告清晰列出 4 类跨服务系统性隐患、每类关联的社区编号、典型故障链条与共性修复建议，既无“只看 top-10 切片以偏概全”的盲区，也不必每次花钱让模型通读 120 万原始 tokens。

## 最小工程实现：社区摘要 Map-Reduce 全局检索原型

下面用 Python 3.12+ 演示 GraphRAG 的核心**离线社区聚合 + 在线并发 Map-Reduce 评分归约**引擎（聚焦数据契约与控制流，LLM 调用抽象为异步回调以便离线单测）：

```python
from __future__ import annotations

import asyncio
import random
from dataclasses import dataclass
from typing import Awaitable, Callable


@dataclass(frozen=True)
class CommunitySummary:
    community_id: str
    level: int
    title: str
    summary: str
    rank: float  # 社区重要度/影响权重


@dataclass(frozen=True)
class ScoredPoint:
    community_ids: list[str]
    claim: str
    score: int  # 0..100 helpfulness score


def pack_into_batches(
    summaries: list[CommunitySummary],
    max_chars_per_batch: int = 12_000,
    seed: int = 42,
) -> list[list[CommunitySummary]]:
    """随机打散后按字符预算分桶，避免相关社区扎堆导致截断。"""
    shuffled = list(summaries)
    random.Random(seed).shuffle(shuffled)
    batches: list[list[CommunitySummary]] = []
    current: list[CommunitySummary] = []
    current_size = 0

    for item in shuffled:
        item_size = len(item.title) + len(item.summary) + 40
        if current and current_size + item_size > max_chars_per_batch:
            batches.append(current)
            current = []
            current_size = 0
        current.append(item)
        current_size += item_size

    if current:
        batches.append(current)
    return batches


async def global_graphrag_search(
    query: str,
    summaries: list[CommunitySummary],
    map_fn: Callable[[str, list[CommunitySummary]], Awaitable[list[ScoredPoint]]],
    reduce_fn: Callable[[str, list[ScoredPoint]], Awaitable[str]],
    max_reduce_chars: int = 16_000,
) -> str:
    """执行 GraphRAG Global Search：Shuffle -> 并行 Map -> 过滤排序 -> Reduce。"""
    batches = pack_into_batches(summaries)
    # 1. 并行 Map：为每个社区摘要桶产出带 0-100 评分的局部论点
    batch_results = await asyncio.gather(*(map_fn(query, batch) for batch in batches))

    # 2. 过滤 0 分噪音并按相关性降序排列
    all_points = [
        pt for points in batch_results for pt in points if pt.score > 0
    ]
    all_points.sort(key=lambda pt: pt.score, reverse=True)

    # 3. 严格按 Reduce 上下文预算截断高分论点
    selected: list[ScoredPoint] = []
    used_chars = 0
    for pt in all_points:
        cost = len(pt.claim) + 32
        if used_chars + cost > max_reduce_chars:
            break
        selected.append(pt)
        used_chars += cost

    if not selected:
        return "语料中未发现与当前全局问题直接相关的社区证据。"

    # 4. Reduce：综合生成带社区溯源的全局回答
    return await reduce_fn(query, selected)
```

在开源版 Microsoft GraphRAG CLI 中，离线建图与查询的典型命令行调用方式如下：

```bash
# macOS / Linux (Bash)
graphrag init --root ./postmortem_rag
graphrag index --root ./postmortem_rag
graphrag query --root ./postmortem_rag --method global \
  --query "过去一年各服务反复暴露出哪几类系统性架构隐患？"
```

```powershell
# Windows (PowerShell)
graphrag init --root .\postmortem_rag
graphrag index --root .\postmortem_rag
graphrag query --root .\postmortem_rag --method global `
  --query "过去一年各服务反复暴露出哪几类系统性架构隐患？"
```

## 论文证据应该怎样看

论文在两个约 **100 万 token 规模**的真实语料上（Podcast 播客转录集与多领域新闻文章集）构建了面向全局理解的测试问题，将 GraphRAG（覆盖 C0、C1、C2、C3 不同社区层级）与传统向量切片 RAG（SS）以及直接对源文本分桶做 Map-Reduce（TS）对比，使用 LLM 评委做两两胜率评估，考察四个维度：**全面性（Comprehensiveness）**、**多样性（Diversity）**、**启发性（Empowerment）**与**直接性（Directness）**。

核心实证结论非常清晰：
1. **全面性与多样性大幅领先传统向量 RAG**：在两个约 1M token 数据集上，GraphRAG 各层级在全面性与多样性维度对传统向量 RAG 的胜率普遍落在 **72%–83%** 区间。
2. **极高的查询期 Token 性价比**：与把原始文本全量分桶做 Map-Reduce（TS）相比，基于根社区（C0）摘要的 GraphRAG 在取得相当甚至更优综合质量的同时，单次查询消耗的上下文 Token 仅为源文本 Map-Reduce 的 **约 2.3%（降幅超过 97%）**。

> [!warning] 证据边界
> - **LLM-as-a-Judge 评估偏差**：论文主评估采用 GPT-4 作为成对评委衡量全面性与多样性，并未以人工精确核查每一条引用事实的幻觉率为唯一指标；全面性高有时可能伴随更长、更泛的回答偏好，工程验收时必须补充事实忠实度（Faithfulness）与引用核验测试。
> - **测试集偏向宏观 Sensemaking**：实验问题专门针对跨语料主题归纳设计，**绝不代表 GraphRAG 在局部精确问答上全面优于混合向量 RAG**——相反，对精确数字、单条法规或代码行查询，标准 BM25 + 向量 + Rerank 往往更快、更准、成本低两个数量级。
> - **离线建图账单并未摊进查询期指标**：原论文重点展示了查询期 Token 节省，但离线抽取（尤其是启用多轮 Gleanings 时）会产生高昂的 LLM 调用费用。

## 工程权衡与常见失败模式：何时千万别盲目上 GraphRAG

GraphRAG 论文发布后，社区踩过的最大坑就是“把 GraphRAG 当成传统 RAG 的无脑升级版”，结果烧掉数千美元建图费却发现日常问答变慢了、更新文档变噩梦了。

| 方案对比 / 失败模式 | 核心机制 | 最大优势 | 最大代价与适用边界 |
| --- | --- | --- | --- |
| **混合向量 RAG（BM25 + Dense + Rerank）** | 切片 + 词法/向量双路召回 + 交叉编码重排 | 建库极便宜、秒级增量更新、局部精确问答延迟低 | 对跨全库宏观总结与多跳隐式关联束手无策 |
| **标准 Microsoft GraphRAG** | 离线 LLM 全量抽图 + Leiden 社区 + 预生成摘要 + Map-Reduce | 全局 Sensemaking 全面性与多样性极强，查询期可复用社区索引 | 离线建图昂贵（每百万 token 往往需数千万级 LLM token）；文档频繁增删时需局部或全局重算社区与摘要 |
| **LightRAG（2024 后续演进）** | 抽取实体/关系后，构建低层（实体）+ 高层（主题键）双层索引，不做全量社区预摘要 | 建图与增量更新成本大幅低于原版 GraphRAG，适合动态变化语料 | 在超大语料极端宏观总结上，结构化社区聚合度弱于 Leiden 层级报告 |
| **LazyGraphRAG（微软后续演进）** | 离线仅用轻量 NLP 抽名词短语与共现图，把昂贵的 LLM 摘要推迟到查询期按预算执行 | 离线索引成本接近普通向量 RAG，消除未查询区域的算力浪费 | 查询期需按相关性预算动态扩展，对超低延迟交互有挑战 |

**三个最常见的生产失败模式**：
1. **实体消歧失控（Entity Aliasing Explosion）**：`PostgreSQL`、`Postgres`、`PG16`、`订单主库` 被抽成 4 个孤立节点，导致本该连通的社区断成碎片。工程上必须引入领域 Schema 引导 Prompt（Prompt Tuning）与后处理实体归一化/别名合并。
2. **用错业务场景（高频变动知识库）**：如果知识库每小时都有数百条工单/文档写入删除，原版全量 Leiden 重建会让你陷入无尽的离线账单。动态语料应优先采用混合检索 + 增量图谱（如 LightRAG / 局部子图更新）或周期性批处理快照。
3. **只建图不保留原文溯源（Lost Grounding）**：社区摘要经过了两轮甚至三轮压缩，容易抹掉具体数字、异常码和前提条件。生产系统务必把社区报告与底层 `Text Units` 的 ID 绑定，在关键结论旁提供一键下钻原文的能力。

## 历史贡献、现代工程映射与相邻原典

**GraphRAG 的历史贡献**是把“RAG”从单纯的“向量相似度切片捞取”解放出来，明确了**数据拓扑结构本身就是一级检索信号**。它证明了通过离线结构化（图谱 + 层级社区摘要）与在线计算编排（Map-Reduce），我们可以系统性地回答超出任何单次局部召回视野的全局问题；同时也直接催生了 LightRAG、HIPPORAG、LazyGraphRAG 与 Agentic Graph Navigation 这一整条现代结构化检索技术线。

在现代课程体系中，GraphRAG 对应以下核心模块：
- [[RAG/00-目录|重排、Agentic RAG 与 GraphRAG]]：深入对比 Hybrid RAG、Agentic RAG、GraphRAG、LightRAG 与查询路由器的选型矩阵与生产落地。
- [[知识库与向量检索/00-目录|知识库、切分与向量检索]]：掌握文档解析、上下文切分、BM25 与稠密向量混合索引的底层底座。
- [[评测体系/00-目录|Agent 评测体系与回归闭环]]：学习如何同时评估全面性、多样性、忠实度与端到端延迟成本，避免被单一 LLM-as-a-Judge 指标误导。

**与相邻原典的关系**：[[13-MemGPT-操作系统式长上下文与分层记忆|MemGPT]] 解决的是单个 Agent 在时间轴上跨会话的“动态分层记忆”，而 GraphRAG 解决的是在大规模静态或准静态知识语料空间上的“全局结构化理解”；与 [[10-Building-Effective-Agents-从工作流到Agent|Building Effective Agents]] 对照来看，GraphRAG 本身是一个高度确定性的离线建图 + 在线 Map-Reduce **工作流**，但在现代系统里它常常被封装成一个工具，供自主 Agent 通过路由按需调用。

## 自测：确认你真的掌握了机制

### 1. 为什么在 600 份线上事故复盘上问“全年最核心的 4 类系统性隐患是什么”，即使把传统向量 RAG 的 `top_k` 从 5 调到 50、换上最新 Embedding 模型，答案依然容易严重偏颇？

<details>
<summary>查看参考答案与解析</summary>

核心原因在于**问题形态与检索假设不匹配**：
1. 宏观问题“系统性隐患”高度抽象，而单份复盘写的是具体组件与现象（如 `PgBouncer` 连接耗尽、`etcd` 选主抖动），两者之间缺少直接的语义近邻关系；
2. 即使拉回 50 个切片，也只覆盖不到 3% 的语料，且向量检索倾向于召回字面恰好包含“系统性”“隐患”等抽象词的少数文档，完全无法统计全语料跨文档的实体共现与聚类频率。
要回答全语料聚合问题，必须依赖能横跨所有文档的离线聚类/社区结构或全量扫描机制，而不是单点局部相似度。

</details>

### 2. GraphRAG 为什么要做 Leiden 层级社区检测（C0/C1/C2/C3）并自底向上写摘要，而不是直接把所有实体和关系做成扁平图，或者只聚一层社区？

<details>
<summary>查看参考答案与解析</summary>

- **为什么不能直接用扁平图**：百万 token 语料抽出的图谱往往有数万节点与边，放不进上下文窗口，也没法回答跨子图的宏观主题问题。
- **为什么要分层级（C0 到 C3）**：不同问题需要不同粒度的视野，且业务有不同延迟/成本预算。高层社区（如 C0/C1）摘要数量极少，适合低成本快速扫览宏观趋势；底层社区（C2/C3）保留了更细的专题细节，适合深入挖掘长尾模式。
- **为什么要自底向上生成摘要**：顶层大社区包含成百上千个实体，无法把所有底层节点硬塞进一次摘要调用；自底向上让父社区复用子社区摘要，既守住单次调用的注意力预算，又能层层保留高中心性的关键主题。

</details>

### 3. 在 Global Search 的 Map 阶段，为什么要先随机打散（Shuffle）社区摘要再分桶，并且强制每条中间论点输出 0–100 的相关性得分？

<details>
<summary>查看参考答案与解析</summary>

1. **随机打散（Shuffle）**：如果按社区 ID 或图谱拓扑顺序分桶，与问题强相关的社区很可能全部挤在同一个批次里；受限于单次 LLM 输出长度与注意力瓶颈，这些高价值证据会被过度压缩甚至漏掉，而其他批次全在浪费算力处理无关摘要。打散能把相关信号均匀摊到各并发批次，提高整体信息召回率。
2. **强制 0–100 相关性打分**：面对全库社区摘要，大多数社区其实与当前具体问题无关。没有显式评分过滤时，Reduce 阶段会被大量凑字数的弱相关论点淹没甚至撑爆窗口；通过丢弃 `0` 分并按分数降序截断，系统能在固定 Reduce 预算内严格优先保留最具信息量的证据。

</details>

### 4. 你的团队正在维护一个每天新增 5,000 条客服工单、同时需要回答“单笔订单退款条款”与“本月高频投诉主题趋势”的系统。你会直接全量上原版 GraphRAG 吗？请给出更合理的架构方案。

<details>
<summary>查看参考答案与解析</summary>

**不建议直接全量实时跑原版 GraphRAG。** 每天 5,000 条高频新增工单如果每次都触发全量 LLM 抽图与 Leiden 重建，离线 Token 成本和索引延迟会完全失控；而且“单笔订单退款条款”属于典型局部精确查询，用 GraphRAG 既慢又贵。

**更合理的混合路由架构**：
1. **热路径局部问答**：使用**混合向量 RAG（BM25 + Dense + Rerank + 结构化元数据过滤）**毫秒级实时索引新工单与政策文档，承接所有订单/条款类精准查询；
2. **宏观趋势分析**：按日或按周对历史工单快照做离线增量图谱/轻量聚类（例如结合 LightRAG / LazyGraphRAG 或定时批处理生成社区周报），专门承接管理层的“本月高频投诉主题与根因关联”全局分析请求；
3. **前端路由**：用一个轻量分类器或 Agent 工具描述，把局部查询与全局分析分发到对应检索引擎，并确保所有宏观结论均可下钻到原始工单 ID。

</details>

## 核验来源与延伸阅读

1. Darren Edge, Ha Trinh, Newman Cheng, Joshua Bradley, Alex Chao, Apurva Mody, Steven Truitt, Jonathan Larson. *From Local to Global: A Graph RAG Approach to Query-Focused Summarization*. arXiv:2404.16130, 2024-04-24. https://arxiv.org/abs/2404.16130
2. Microsoft Research. *GraphRAG Official Open-Source Repository & Documentation*. https://github.com/microsoft/graphrag
3. Zirui Guo, Lianghao Xia, Yanhua Yu, Tu Ao, Chao Huang. *LightRAG: Simple and Fast Retrieval-Augmented Generation*. arXiv:2410.05779, 2024. https://arxiv.org/abs/2410.05779

上一篇：[[13-MemGPT-操作系统式长上下文与分层记忆|MemGPT]] · 下一篇：[[15-DeepSeek-R1-纯强化学习激励推理与GRPO|DeepSeek-R1]] · 返回 [[index|里程碑原典目录]]
