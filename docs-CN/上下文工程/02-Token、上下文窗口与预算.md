---
title: "Token、上下文窗口与预算"
tags:
  - context-engineering
  - tokens
  - context-window
  - budgeting
aliases:
  - 上下文预算
difficulty: intermediate
estimated_minutes: 25
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: 上下文工程/02-Token、上下文窗口与预算.md
translation_route: en/context-engineering/02-tokens-context-windows-and-budgets
translation_default_route: zh-CN/上下文工程/02-Token、上下文窗口与预算
---

# Token、上下文窗口与预算

> [!abstract] 核心心智模型
> - **三个绝不能混用的概念**：**Token** 是模型计费与处理的真实计量单位；**宣称窗口（Advertised Window）** 是 API 允许接收的硬上限；**有效上下文与工程预算（Working Budget）** 才是团队为了保住准确率、延迟和成本主动划定的“舒适运行区”。
> - **隐性 Token 税常常比正文还贵**：生产请求中，JSON 工具 Schema、MCP 定义、消息封装开销、多模态图像切片以及**推理模型的隐藏 Thinking Token** 都会消耗窗口或输出额度，只算“检索文档字数”必然在线上爆窗。
> - **估算只做离线预筛，真实核算靠计数接口与 `usage` 闭环**：字符除以 4 在中文、JSON 和代码场景下误差可达 2—3 倍；任何必选安全策略超出预算时必须**失败关闭（Fail-Closed）**，绝不能静默截断。

## 1. 问题与直觉：为什么“明明只传了 40K 字，API 却报超窗或输出截断”？

某团队上线了一个合同审阅 Agent，选用了一款宣称 128K 上下文窗口的推理模型。工程师在代码里写了一句经验估算 `est_tokens = len(prompt_text) // 4`，心想 40,000 个汉字也就 10,000 Token，离 128K 远得很。结果一上线，连续出现三类线上事故：

1. **中文与 JSON 膨胀**：在常见 BPE Tokenizer 下，40,000 个中文字符往往对应 28,000—55,000 Token，而不是 10,000；再加上 35 个带详细字段说明的 MCP 工具 JSON Schema，光输入就吃掉 72,000 Token。
2. **推理 Token（Thinking Tokens）抢占输出预算**：团队设置了 `max_output_tokens = 8192`，却忽略了推理模型会在输出额度内先生成 7,900 个内部思考 Token，留给最终 JSON 报告的只剩 292 个 Token——结果 JSON 在半截被硬切，解析器全线报错。
3. **有效上下文衰减**：即便强行把三份 30K 合同全塞进 128K 窗口里没报 400 错误，合同中间的违约金例外条款召回率从 96% 暴跌到 61%，且首字延迟（TTFT）从 1.4 秒飙升到 14 秒。

这三起事故暴露了同一个根源：**把“字符估算”当成真实 Token，把“API 硬上限”当成工程安全区。**

## 2. 容量物理学：拆解上下文窗口的每一块空间

把一次模型调用的完整窗口画出来，你会发现“真正留给业务证据和历史对话的空间”往往远小于广告页上的大数字：

```mermaid
flowchart LR
    W["模型上下文窗口上限"] --> I["输入侧容量"]
    W --> O["输出侧预留"]
    I --> I1["稳定前缀: System Prompt + 工具/MCP Schema"]
    I --> I2["结构化任务状态与当前输入"]
    I --> I3["动态信息区: RAG 证据 + 历史 + 工具结果"]
    I --> I4["安全余量 Safety Headroom (10%-15%)"]
    O --> O1["推理模型 Thinking / Reasoning 预留"]
    O --> O2["最终可见回答 / 结构化 JSON 输出"]
```

我们可以用一组**不绑定任何特定供应商常数**的通用不等式来约束每一次发包前检查：

$$\text{WindowLimit} \ge T_{\text{prefix}} + T_{\text{state}} + T_{\text{dynamic}} + T_{\text{margin}} + T_{\text{thinking\_reserve}} + T_{\text{visible\_output}}$$

因此，动态上下文包（Context Pack）真正可支配的预算为：

$$B_{\text{pack}} = B_{\text{working}} - T_{\text{prefix}} - T_{\text{state}} - T_{\text{current\_input}} - T_{\text{margin}}$$

这里刻意把 $B_{\text{working}}$（团队设定的工作预算）与 $\text{WindowLimit}$（模型硬上限）分开。具体如何按任务测出模型的**有效上下文拐点**，参见 [[现代LLM与推理模型/02-推理、有效上下文与结构化输出|推理、有效上下文与结构化输出]]。

### 常见内容类型的 Token 换算陷阱

不同模型家族（GPT / Claude / Gemini / DeepSeek / Qwen）的词表大小与分词算法各不相同，下面是**仅用于心智直觉建立、绝不可用于精确计费**的量级对比：

| 内容形态 | 粗略 Token 密度特征 | 为什么容易误判？ |
| --- | --- | --- |
| 英文散文 | 约 0.25–0.30 Token / 字符 | 工程师最容易把英文经验套用到全部语料上 |
| 中文文本 | 常见 0.6–1.5 Token / 汉字 | 词表对中文覆盖率差异极大，老词表甚至把生僻字拆成多个 UTF-8 字节 Token |
| 紧凑 JSON / 日志 | 往往高于散文（标点、引号、UUID、缩进密集） | UUID、Base64、十六进制哈希几乎无法合并，极度消耗 Token |
| 源代码 | 取决于缩进空白与标识符命名风格 | 深度嵌套空格、超长堆栈路径会迅速吞噬预算 |
| 图片 / PDF 页面 | 按供应商分辨率瓦片（Tile）或固定页开销计费 | 一张高清截图动辄消耗 800–2,000+ Token，极易被“纯文本计数器”漏算 |
| 工具定义与封装 | JSON Schema 字段名 + 描述 + 角色标记帧 | 30 个工具轻松吃掉 4,000–12,000 Token，且每轮都在输入里计费 |

## 3. 代码实战：从“裸字符截断”到“分片预算分配器 + `usage` 漂移校准”

### Before：脆弱的经验估算与危险的静默截断

```python
# 反例：字符除以 4 + 从头部/尾部硬切字符串，可能切掉安全策略或半个 JSON
def naive_trim_prompt(system_prompt: str, evidence: str, max_tokens: int) -> str:
    full = f"{system_prompt}\n\n{evidence}"
    max_chars = max_tokens * 4  # 中文与 JSON 下误差可达 2-3 倍
    if len(full) > max_chars:
        # 灾难：一旦 system_prompt 在尾部或规则被腰斩，安全边界瞬间消失
        return full[:max_chars]
    return full
```

### After：带安全余量、失败关闭保护与 `usage` 漂移监测的预算分配器

```python
from __future__ import annotations

from dataclasses import dataclass, field


class BudgetOverflowError(ValueError):
    """当必选上下文（如安全策略、核心状态）超出可用预算时失败关闭。"""


@dataclass(frozen=True)
class ContextSlice:
    name: str
    tokens: int
    required: bool


@dataclass(frozen=True)
class BudgetPlan:
    working_input_limit: int
    reserved_output_tokens: int
    reserved_thinking_tokens: int
    safety_margin_ratio: float = 0.12
    calibration_factor: float = 1.0  # 根据线上真实 usage 动态校准的倍率

    def effective_input_budget(self) -> int:
        margin = int(self.working_input_limit * self.safety_margin_ratio)
        return max(0, self.working_input_limit - margin)


@dataclass
class AllocationReport:
    included: list[str] = field(default_factory=list)
    dropped_optional: list[str] = field(default_factory=list)
    estimated_used: int = 0
    budget_cap: int = 0


def allocate_slices(
    plan: BudgetPlan,
    slices: list[ContextSlice],
) -> AllocationReport:
    cap = plan.effective_input_budget()
    report = AllocationReport(budget_cap=cap)

    # 第一步：先锁定所有必选切片；放不下必须显式报错，绝不静默删策略
    for s in slices:
        if s.required:
            adjusted = int(s.tokens * plan.calibration_factor)
            if report.estimated_used + adjusted > cap:
                raise BudgetOverflowError(
                    f"Required slice '{s.name}' ({adjusted} est tokens) "
                    f"exceeds remaining budget ({cap - report.estimated_used})."
                )
            report.included.append(s.name)
            report.estimated_used += adjusted

    # 第二步：按既定顺序放入可选切片，超限则显式记录丢弃原因
    for s in slices:
        if not s.required:
            adjusted = int(s.tokens * plan.calibration_factor)
            if report.estimated_used + adjusted <= cap:
                report.included.append(s.name)
                report.estimated_used += adjusted
            else:
                report.dropped_optional.append(s.name)
    return report


def check_usage_drift(
    estimated_input_tokens: int,
    actual_prompt_tokens: int,
    warn_threshold: float = 0.15,
) -> tuple[float, bool]:
    """用模型响应中的真实 usage 反向校验本地估算器，防止误差静默积累。"""
    if actual_prompt_tokens <= 0:
        return 0.0, False
    drift = abs(actual_prompt_tokens - estimated_input_tokens) / actual_prompt_tokens
    return drift, drift > warn_threshold
```

这段设计把三条生产原则写进了代码：

1. **分清必选与可选**：安全规则、当前任务状态和用户本轮问题标记为 `required=True`，超限时立刻抛 `BudgetOverflowError`，交给上层决定“拆分任务、触发 Compaction 还是向用户明示范围过大”。
2. **强制保留安全余量（Safety Margin）**：在发送前主动留出 10%—15% 缓冲，吸收消息包装帧与分词器差异。
3. **事后用真实 `usage` 闭环校准**：每次 API 返回后拿 `actual_prompt_tokens` 对比本地预估，一旦偏差连续超过 15% 就触发告警并检查是否漏算了新增的工具 Schema、图片或换了模型词表。

## 4. 工程权衡与常见踩坑

| 预算策略 | 优点 | 代价与风险 | 适用场景 |
| --- | --- | --- | --- |
| 供应商官方计数 API（如 `count_tokens`） | 精准覆盖工具定义与多模态，误差近乎为零 | 多一次网络 RTT 往返与限流消耗 | 高价值长文档、计费敏感或贴近窗口上限的调用 |
| 本地同源 Tokenizer（如 `tiktoken` 等） | 亚毫秒级零网络开销，支持离线单测 | 与闭源模型最新词表或消息帧格式可能存在 5%—15% 偏差 | 常规检索重排、离线预筛（需配 10%+ 余量与 `usage` 告警） |
| 硬截断（Truncation） | 实现最简单，永不报超窗 400 | 极易腰斩例外条款、JSON 闭合括号或指令约束 | 仅限对极长不可信原始日志做“首尾保留 + 卸载指针” |
| 必选失败关闭（Fail-Closed） | 绝不破坏安全边界与状态完整性 | 需要调用方设计降级路径（拆任务/压缩/提示用户） | 生产级金融、合规、审批、Coding Agent 必选项 |

**高频踩坑清单**：

- **把缓存命中当成“免费扩大窗口”**：Prompt Caching 降低的是重复前缀的费用和首字预填充（Prefill）延迟，**缓存里的 Token 依然 100% 占用模型的上下文窗口，也同样参与注意力竞争**。
- **忽略推理模型的 Thinking 额度**：开启 Extended Thinking / Reasoning Effort 后，必须在预算表中给推理过程单独预留空间；否则模型把 `max_tokens` 全花在“内心独白”上，最终输出反而被截断。
- **把教学样例的 `estimated_tokens` 直接拿去做财务对账**：财务结算与配额限流只能以供应商响应里的真实 `usage`（含输入、缓存读取/写入、推理、输出分项）为唯一事实源，详见 [[LLM API集成/00-目录|LLM API 集成]]。

## 5. 自测题

1. 假设你要构建一个“对比三份供应商合规政策并输出 JSON 差异报告”的 Agent，请设计一张预算分配表；当第三份政策放不下时，直接硬截断、触发检索切片、先做受控摘要、还是报错并要求拆分，哪几种方式能让调用方明确知道“证据完整性状态”？

<details>
<summary>查看参考答案与解析</summary>

预算分配应至少包含六块：稳定策略与工具 Schema（必选）、输出 JSON Schema 与示例（必选）、结构化任务状态与当前问题（必选）、三份政策证据区（动态分配）、安全余量（10%—15%），以及独立的推理与可见输出预留。

当第三份政策放不下时：
- **静默硬截断**是最差方案，模型会基于残缺条款自信地给出“无差异”的错误结论，用户完全不知情。
- **失败关闭并拆分为两步对比（或子 Agent 独立抽取每份政策条款再合并）**、或**返回显式 `coverage_warning` 指出仅覆盖前两份**、以及**基于子问题精准检索相关条款并附带 `omitted_sections` 清单**，都能让系统和用户清楚证据是否完整。

</details>

2. 你的服务上周升级了模型快照并新接入了 12 个 MCP 工具，结果线上监控发现 `check_usage_drift` 报警：实际 `prompt_tokens` 比本地估算高出 38%。排查时最先应该核对哪三项？

<details>
<summary>查看参考答案与解析</summary>

按概率从高到低依次排查：
1. **工具定义（MCP Tool Schemas）是否被漏算**：很多团队的本地估算器只统计 `messages`，忘了序列化 `tools` 参数里的 12 个 JSON Schema 与冗长描述。
2. **模型升级导致的 Tokenizer 词表或消息封装格式变更**：新模型快照可能换了分词器或改变了系统/工具调用的特殊控制符开销。
3. **非文本模态或隐藏输入**：检查是否混入了图片/PDF 页面，或在服务端会话链（如 `previous_response_id`）里隐式叠加了历史输入 Token。

</details>

3. 一位同事提议：“既然我们开启了 Prompt Caching，前缀 50K Token 命中率 95%，那这部分就不用算进有效上下文衰减预算里了吧？”这种说法哪里错了？

<details>
<summary>查看参考答案与解析</summary>

混淆了**计算复用（KV-Cache）**与**注意力容量（Context Attention）**。Prompt Caching 缓存的是前缀计算好的 Key/Value 张量，省掉了重复前向预填充的计算费用和时间；但在解码生成新 Token 时，模型依然要对这 50K 缓存前缀做注意力计算。如果前缀里充满噪音、过时规则或冲突信息，**命中缓存照样触发 Context Rot 和错误回答**，而且这 50K 依然计入窗口硬上限。

</details>

## 6. 参考资料

- [OpenAI API Docs: Managing context for text generation](https://developers.openai.com/api/docs/guides/conversation-state#managing-context-for-text-generation)（核验于 2026-12-04）
- [Anthropic Docs: Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows)（核验于 2026-12-04）
- [Google Gemini API Docs: Long context](https://ai.google.dev/gemini-api/docs/long-context)（核验于 2026-12-04）
- [Anthropic Docs: Token counting](https://platform.claude.com/docs/en/build-with-claude/token-counting)（核验于 2026-12-04）

## 下一步

进入 [[上下文工程/03-选择、相关性与来源|选择、相关性与来源]]，在确定预算边界之后，解决“有限预算到底该给谁、怎么防越权和防过时”的问题。
