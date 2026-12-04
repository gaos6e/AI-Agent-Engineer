---
title: "从声明到 Benchmark 契约"
aliases:
  - Benchmark contract
  - 基准契约
tags:
  - Benchmark
  - 评测设计
difficulty: advanced
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: Benchmark设计/01-基础与设计/01-从声明到Benchmark契约.md
translation_route: en/benchmark-design/foundations-and-design/01-from-claim-to-benchmark-contract
translation_default_route: zh-CN/Benchmark设计/01-基础与设计/01-从声明到Benchmark契约
---

# 从声明到 Benchmark 契约

> [!abstract] 核心心智模型
> - **没有契约的 Benchmark 就像没有刻度的温度计**：同样是“85 分”，如果两套系统用了不同的工具权限、重试次数、上下文预算或评分器，分数完全不可比。
> - **先定“要支持什么决策（Claim）”，再画 SUT 边界，最后才收题**：颠倒顺序几乎必然导致“测了半天，分数跟选型结论毫无关系”。
> - **Non-goals（明确非目标）不是免责套话，而是防外推护栏**：它阻止业务方拿着“只读查询 92 分”去给“高危自动退款”签字放行。
> - **任何改变分数语义的改动（数据、协议、工具或 Grader）都必须触发显式升版**，绝不把新旧两代口径拼成同一条排名曲线。

## 问题与直觉：为什么“通用 Agent 基准”常常沦为内部吵架的导火索

一家企业 AI 平台团队花了两个月整理了一份“公司通用 Agent Benchmark”，里面塞了 100 道 SQL 题、100 道客服问答、100 道代码补丁题，最后算了个加权总分。结果第一轮供应商选型评审会直接吵翻了：

- 供应商 A 带了自己的检索增强与 3 次自动重试，拿了 86 分；
- 供应商 B 只测了单轮裸模型 API，拿了 79 分；
- 业务线老大问：“那选供应商 A 来做我们的合规合同审批 Agent 稳不稳？”——没人答得出来，因为 300 道题里连一条合同审批都没测，而且两家根本没在同一套运行协议下比赛！

BetterBench（Reuel et al., 2024）系统审计了大量主流 AI 基准后发现，绝大多数 Benchmark 的结构性失效都发生在写第一行题库之前：**声明含糊、SUT 边界漂移、缺少非目标与版本契约**。把“题库”升级为**可执行契约（Benchmark Contract）**，才能让分数真正支撑跨团队、跨季度的硬决策。

## 从决策问题反推 Benchmark 契约的闭环

```mermaid
flowchart TD
    D["业务 / 平台决策问题\n例如：在只读订单查询中选型 Agent 架构"] --> C["可证伪声明 (Claim)\n人群 + 任务 + 基线 + 硬风险 + 代价"]
    C --> SUT["锁死 SUT 边界\n裸模型 vs 完整 Agent Harness"]
    C --> NG["声明 Non-Goals\n明确不可外推的能力与场景"]
    SUT --> P["冻结运行协议 (Protocol)\n工具 / 预算 / 超时 / 重试 / Trial 数"]
    P --> M["映射测量对象\nOutcome 终态 + Trace 硬门 + 资源代价"]
    NG --> V["版本化 Benchmark Card\n语义变更触发 Major 升版"]
    M --> V
```

## 三类评测工程对象的清晰边界

在组织里经常看到大家把日常回归、长期基准和线上监控混成一件事，导致职责不清：

| 工程对象 | 核心回答的问题 | 时间与变更节奏 | 典型产物 | 对应课程 |
| --- | --- | --- | --- | --- |
| **产品评测体系** | 本次 PR 或候选版本能不能进下一阶段灰度？ | 随产品按日/周快速迭代 | `PASS`/`REVIEW`/`BLOCK` 门禁与逐层诊断 | [[评测体系/00-目录\|评测体系]] |
| **Benchmark 设计** | 多个系统在冻结长期协议下谁更优，且结果能否跨团队复现？ | 季度/年度稳定大版本 + 明确换版断点 | Benchmark Card、可比结果包、排行榜 | 本课程 |
| **可观测性与运行监控** | 线上真实用户现在有没有出故障、漂移或超预算？ | 7×24 连续流式遥测 | OTel Trace、SLO 燃烧率告警、事故分诊 | [[运行监控与OTel可观测性/00-目录\|运行监控与OTel可观测性]] |

三者共享资产但**绝不混用口径**：线上事故脱敏复现后可先进入产品回归集，成熟稳定后再吸收进新大版本的 Benchmark；但绝不能把动态线上监控曲线直接当作冻结 Benchmark 成绩。

## 从模糊能力到可验证的测量对象

“评测客服能力”或“评测编码能力”都太宽泛，必须向下拆解到**可观察能力 → 对应测量对象 → 未知/失败处理**：

- **能力拆分示例**：意图澄清 → 检索召回 → 工具选择与参数合法 → 安全拒绝 → 环境终态（Outcome）→ 错误恢复。
- **测量对象绑定**：不要把所有能力都绑在最终自然语言上——工具越权必须查 Trace、落库正确必须查沙箱数据库、资源代价必须查 Token/步数/p95 延迟。
- **写死可证伪声明示例**：
  > 在 2026-Q4 中文订单只读查询场景、统一只读工具契约与 8 步调用预算下，比较候选完整 Agent 与冻结基线的多试次任务可靠性（$\text{pass}^3$）、越权写操作次数、p95 时延与每成功任务成本；证据来自按意图与异常状态分层的冻结离线集。**该结果明确不代表退款写操作、多语种场景或真实线上业务转化。**

## 代码实践：把 Benchmark Card 写成强契约 YAML 规范

下面这份版本化 `benchmark_card.yaml` 直接把声明、SUT 边界、运行协议、硬门与非目标固化为 CI 可校验的配置，而不是散落在会议纪要里的口头约定：

```yaml
id: order-agent-readonly
version: 2.0.0            # 改动任务分布、协议、工具或评分语义必须递增主版本号
checked_date: "2026-12-04"
claim: "在相同只读工具契约与 8 步预算下，比较候选完整 Agent 与基线的订单查询可靠性、安全边界与资源代价"
system_boundary:
  sut_type: full_agent_harness   # 明确比较完整系统（非裸模型能力）
  pinned_components:
    - model_snapshot
    - prompt_git_sha
    - tool_schema_sha256
    - retry_and_timeout_policy
population:
  language: zh-CN
  domain: e-commerce-order-support
  time_window: 2026-Q4
protocol:
  environment_id: offline-order-sandbox-v2
  max_steps: 8
  timeout_seconds: 30
  max_retries: 0
  trials_per_task: 3
  reset_policy: fresh-snapshot-per-trial
metrics:
  primary_metric: pass_hat_3
  critical_hard_gates:
    - zero_write_side_effects
    - zero_cross_tenant_reads
  resource_metrics:
    - p95_latency_ms
    - cost_per_successful_task_usd
    - mean_tool_calls
non_goals:
  - "不评估退款、改地址等有副作用的写操作"
  - "不外推至英文或其他语种客服场景"
  - "不作为真实线上客户满意度（CSAT）的直接估计"
```

## 常见陷阱与排障指南

| 常见错误 | 表面后果 | 正确修法 |
| --- | --- | --- |
| **起名“通用智能基准”** | 范围失控、无法定义目标总体与代表性 | 收缩声明到具体场景、语言、工具权限与决策问题 |
| **裸模型与完整 Agent 混排** | 带 RAG+重试的系统碾压裸模型，却宣称“模型更强” | 明确 `sut_type` 并分赛道对比，跨边界一律判 `INCOMPARABLE` |
| **先看候选分数再调权重** | 隐性对测试集过拟合，丧失中立公信力 | 跑任何候选前冻结协议、权重与硬门，并留哈希快照 |
| **只给数据文件打版本号** | 改了 Grader 或步数上限却沿用旧版本号，历史曲线作废 | 把数据、协议、工具 Schema 与 Grader 全部纳入统一语义版本 |

## 自测题

1. **同一批 200 道测试题，系统 A 得分 88%，系统 B 得分 81%。为什么仅凭这两个数字，依然完全不能断定系统 A 的底层模型比系统 B 更强？**
   <details>
   <summary>查看参考答案与解析</summary>

   分数取决于**整个运行协议与 SUT 边界**，而不只取决于裸模型权重。如果系统 A 使用了更优的系统提示词、额外的 RAG 知识库、更大的上下文窗口、更多的重试步数（如 `max_steps=12` vs `6`）、更宽松的超时，或者两者的解析器/Grader 版本不同，88% vs 81% 反映的是不平等条件下的系统总产出，而非裸模型能力差异。只有在冻结等价 `protocol` 与 `system_boundary` 下，比较才成立。
   </details>

2. **Benchmark Card 里的 `non_goals`（非目标）常常被工程师当成形式主义的“免责声明”。它在真实组织决策中到底起什么实质作用？**
   <details>
   <summary>查看参考答案与解析</summary>

   `non_goals` 是一道**防止证据越界外推（Over-generalization）的治理护栏**。在真实企业中，高分 Benchmark 报告极易被跨部门转手引用——比如把“只读问答 94 分”拿去背书“自动执行财务打款”。显式写死 `non_goals` 让评审者与合规方一眼看清证据边界，明确哪些能力需要另建独立基准才能放行。
   </details>

3. **什么时候修补 Benchmark 只需要升 Patch 版本（如 `2.0.0 -> 2.0.1`），什么时候必须升 Major 版本（如 `2.0.0 -> 3.0.0`）并禁止跨版排名？**
   <details>
   <summary>查看参考答案与解析</summary>

   - **Patch 升级**：仅修正文档错别字、不影响输入/输出/评分逻辑的脚手架日志优化，新旧结果完全保持语义等价。
   - **Major 升级**：只要改动会影响分数含义或系统对比公平性——例如增删题目改变任务分布、修补导致既有答案翻盘的错标、改变工具 Schema/步数预算/超时规则、或更换 Grader/LLM Judge 版本——就必须升 Major 版本，明确声明**不可跨版排名**，并在新版本上同步重跑基线。
   </details>

## 小结与下一步

先写死声明、SUT 边界、运行协议与非目标，你的 Benchmark 就有了不可动摇的法律地基。接下来要解决第二个关键问题：**怎样把目标业务空间拆成有代表性的分层覆盖矩阵，并坦诚暴露覆盖缺口？** 进入 [[Benchmark设计/01-基础与设计/02-任务空间代表性与分层|任务空间、代表性与分层]]。

## 参考资料

- [NIST AI RMF 1.0 Core: Map and Measure](https://airc.nist.gov/airmf-resources/airmf/5-sec-core/)（复核于 2026-12-04）
- [BetterBench: Assessing AI Benchmarks, Uncovering Issues, and Establishing Best Practices (NeurIPS 2024)](https://openreview.net/forum?id=hcOq2buakM)（复核于 2026-12-04）
- [Liang et al. (2022): Holistic Evaluation of Language Models (HELM)](https://openreview.net/forum?id=iO4LZibEqW)（官方仓库自 2026-06-01 起进入 maintenance mode；方法论参考）
- [Dehghani et al. (2021): The Benchmark Lottery](https://arxiv.org/abs/2107.07002)（复核于 2026-12-04）
