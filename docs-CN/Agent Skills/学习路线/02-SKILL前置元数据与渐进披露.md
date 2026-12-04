---
title: "SKILL.md 前置元数据与渐进式披露"
aliases:
  - SKILL.md frontmatter
  - progressive disclosure
tags:
  - Agent-Skills
  - context-engineering
  - YAML
difficulty: intermediate
estimated_minutes: 40
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: Agent Skills/学习路线/02-SKILL前置元数据与渐进披露.md
translation_route: en/agent-skills/learning-route/02-skill-frontmatter-and-progressive-disclosure
translation_default_route: zh-CN/Agent-Skills/学习路线/02-SKILL前置元数据与渐进披露
---

# SKILL.md 前置元数据与渐进式披露

> [!abstract] 核心心智模型
> - **Frontmatter 是机器可读的发现与兼容契约**：`name` 与 `description` 为必填硬约束，`name` 必须采用小写连字符风格并与父目录名完全一致，确保跨客户端身份唯一、路径稳定。
> - **三层渐进式披露是上下文预算的杠杆**：发现层只花 ~50 Token/项扫 Metadata → 激活层在命中后加载精炼 `SKILL.md` 正文（建议 ≤500 行 / ~5,000 Token）→ 资源层只在条件满足时按需读取 `references/`、`assets/` 或执行 `scripts/`。
> - **安全红线绝不延迟加载**：任何执行前必须知道的禁令（如“绝不打印密钥”“写前必 dry-run”）必须留在第 2 层 `SKILL.md` 正文，不能藏进可能永远不会被读到的第 3 层参考文档。

## 问题与直觉：为什么装了 30 个 Skill 后，Agent 反而变笨了？

假设你的团队沉淀了 30 个高质量工作流，每个工作流平均 2,500 Token。如果客户端启动时把这 30 份完整手册全部塞进系统提示词，还没等用户打出一个字，**75,000 Token 的上下文预算就已经被吃光了**！这不仅让每次对话的首字延迟（TTFT）与 API 成本飙升，还会触发著名的 **Lost-in-the-Middle / Context Rot** 效应——模型在海量无关指令中迷失，连当前用户的简单诉求都开始漏看。

解决这个规模化瓶颈的架构武器，正是 **渐进式披露（Progressive Disclosure）**——结合 [[上下文工程/00-目录|上下文工程]] 的按需装载理念，把“有没有这个技能”、“怎么走主流程”和“罕见细节怎么查”分成三个上下文成本梯度。

## 架构：三层渐进式披露加载时序

```mermaid
sequenceDiagram
    participant U as 用户
    participant C as 支持渐进披露的 Client
    participant FS as 本地 / 仓库 Skill 目录
    participant M as LLM 推理引擎

    Note over C,FS: 阶段 1 · 发现层 (会话启动时)
    C->>FS: 扫描全部 SKILL.md 的 YAML frontmatter
    FS-->>C: 仅返回每个 Skill 的 name + description (~50-100 tokens/项)
    C->>M: 注入轻量级 Skill 目录索引 + 用户任务

    Note over C,M: 阶段 2 · 激活层 (命中相关任务)
    M-->>C: 选择激活 text-statistics Skill
    C->>FS: 读取 text-statistics/SKILL.md 完整正文
    FS-->>C: 返回核心流程、安全边界与资源条件指引 (~1,000-4,000 tokens)
    C->>M: 注入 SKILL.md 正文继续推理

    Note over C,FS: 阶段 3 · 资源层 (按条件触发)
    M-->>C: 请求运行 scripts/text_stats.py 或读取 references/edge-cases.md
    C->>FS: 经 Host 策略校验后执行脚本 / 读取指定单文件
    FS-->>C: 返回结构化 JSON 摘要或精确参考片段
    C->>M: 将精炼结果回灌模型生成最终答复
```

> [!note] 记住客户端实现差异
> 三层渐进式披露是现代 Agent Skills 宿主的典型架构，但某些特定场景（如 Custom Agent 显式预加载某核心 Skill，或用户直接敲 `/skill-name`）可能会跳过发现层直接进入激活层。永远按目标客户端文档做实测，不要把三层模型当作所有宿主无条件的运行时保证。

## `SKILL.md` 解剖与 YAML Frontmatter 硬约束

每个 `SKILL.md` 由顶部的 YAML Frontmatter（包裹在两条 `---` 分隔线之间）和下方的 Markdown 正文组成：

```markdown
---
name: text-statistics
description: "Count words, characters, and lines with deterministic JSON output. Use when a user asks for text-size metrics, word counts, or a machine-readable text summary."
license: MIT
compatibility: "Requires Python 3.10+; offline only, no network access."
metadata:
  owner: "platform-docs-team"
  schema-version: "1.0"
---

# Text Statistics

## When to Run the Script
1. Always invoke `scripts/text_stats.py` rather than counting tokens or characters manually.
2. Never echo raw sensitive user text back to logs.

## Conditional References
- Only if you encounter mixed CJK/Unicode normalization discrepancies, read `references/unicode-counting.md`.
```

### 字段规范速查表

| 字段 | 是否必填 | 规范约束与工程建议 |
| --- | --- | --- |
| **`name`** | **必填** | 1–64 字符；跨客户端最安全的可移植字符集为小写 ASCII `[a-z0-9-]`；不能以 `-` 开头或结尾，不能出现连续 `--`，且**必须与父目录名逐字符一致** |
| **`description`** | **必填** | 1–1024 字符；同时写清“能做什么”和“何时触发”，包含真实用户意图词汇，避免过度宽泛 |
| **`license`** | 可选 | 标明许可证标识（如 `MIT`、`Apache-2.0`）或随包 `LICENSE` 文件引用 |
| **`compatibility`** | 可选 | 1–500 字符；仅在存在运行时、操作系统包或离线/联网要求时填写（如 `Requires Python 3.12+ and git`） |
| **`metadata`** | 可选 | 字符串键值对映射（如 `owner`、`version`）；键名保持稳定简洁，避免与宿主保留字段冲突 |
| **`allowed-tools`** | 可选（**实验字段**） | 不同客户端支持度差异很大，绝不可当作跨宿主通用的安全或免审批承诺 |

### YAML 语法踩坑警示

YAML 并不是随手敲的 `key: value` 纯文本！以下三种写法在生产环境中最常让解析器当场崩溃：
1. **值中含有冒号加空格（`: `）却未加双引号**：例如 `description: Format JSON: outputs strict schema` 会被正式 YAML 解析器误判成嵌套映射！解决办法：**始终用引号包裹含冒号或特殊符号的描述文本**，或使用 YAML 折叠块语法（`>` / `|`）。
2. **不小心写出了 YAML 隐式布尔/数字**：例如在 `metadata` 里写 `version: 1.0` 会被解析成浮点数 `1.0` 而非字符串 `"1.0"`（规范要求 `metadata` 为字符串键值对）。
3. **仅用正则或简易脚本校验就发布**：正式发布前应同时跑官方 `skills-ref validate` 与目标客户端实测，避免 YAML 锚点、转义符或嵌套块在不同解析器上行为分叉。

## 实战案例：如何把 700 行臃肿手册拆成三层结构？

假设支付团队原来有一份 700 行的《支付网关排障手册》，准备改造成 `payment-error-triage` Skill。

### Before（全塞进 `SKILL.md`：700 行 / ~9,000 Token）
- 第 1–80 行：排查主流程与脱敏规则；
- 第 81–580 行：全部 140 个银行渠道错误码详解；
- 第 581–650 行：手写 Python 代码教模型怎么校验 Webhook 签名；
- 第 651–700 行：工单升级模板。

每次激活浪费 ~7,500 个无关 Token，而且模型每次还得照着文字自己手抄验签代码，频频写错字节编码。

### After（三层渐进式拆分：`SKILL.md` 缩减至 ~110 行 / ~1,400 Token）

1. **发现层（Frontmatter，~45 Token）**：精准描述“排查支付网关非 2xx 错误、验证 Webhook 签名并生成分级工单”，排除普通账务对账与退款发起。
2. **激活层（`SKILL.md`，~110 行）**：保留排查 4 步主流程、**安全红线（绝不记录卡号、CVV、Webhook Secret 或完整 Header）**、以及清晰的分支加载条件。
3. **资源层（按需触发）**：
   - `scripts/verify_webhook_sig.py`：确定性 HMAC 验签，只输出 `{"valid": true/false, "skew_seconds": ...}`；
   - `references/bank-error-codes.md`：明确指示“**仅当网关返回非 2xx 且错误码以 `BNK_` 开头时**，按需检索对应分段”；
   - `assets/escalation-ticket.md`：仅在确认需要升级给二线支付值班时读取填充。

## 工程权衡与常见误区

| 权衡点 | 过度集中（全写进 `SKILL.md`） | 过度碎片化（拆成 20 个零散微文件） | 黄金平衡点 |
| --- | --- | --- | --- |
| 上下文成本 | 极高，激活即爆窗 | 看似极低，实则增加多轮文件读 Tool Call 延迟 | 主 `SKILL.md` 控制在 100–400 行（≤500 行上限），高频流程内联 |
| 安全指令可靠性 | 容易被淹没在长文里 | 藏在子文件里容易被漏读 | **全部安全红线与硬前置放进 `SKILL.md` 顶部显著位置** |
| 可维护性 | 改一条错误码就动主文件 | 文件过多难以追踪引用 | 按“高内聚子主题”拆分，严格保持一层引用深度 |

## 自测题

1. 以下四个 Skill `name` 中哪几个不合法？为什么？① `PDF-Tools` ② `-pdf-tools` ③ `pdf--tools` ④ `pdf-tools`（放在 `pdf-utils/` 目录下）

<details>
<summary>查看参考答案与解析</summary>

**全部四个都不合法！**
- ① `PDF-Tools`：包含大写字母，违反小写字符集要求；
- ② `-pdf-tools`：不能以连字符开头（或结尾）；
- ③ `pdf--tools`：不能包含连续双连字符 `--`；
- ④ `pdf-tools` 放在 `pdf-utils/` 下：格式本身合法，但违反了 **`name` 必须与父目录名精确一致** 的硬约束，必须重命名父目录为 `pdf-tools/`。

</details>

2. 为什么安全红线（如“严禁把用户 API Token 写入日志或临时文件”）不能为了追求 `SKILL.md` 极简而被拆进 `references/security-policy.md`？

<details>
<summary>查看参考答案与解析</summary>

在三层渐进式披露模型下，`references/` 下的文件属于**条件性按需读取**的第 3 层资源，模型完全可能在未读取该参考文件的情况下就先调用了写日志或终端命令工具。凡是在任何分支执行前都必须无条件遵守的安全约束，都必须直接留在第 2 层 `SKILL.md` 主正文中。

</details>

3. 下面这段 Frontmatter 在严格 YAML 解析器中为什么容易报错或产生错误类型？应该如何修正？
```yaml
---
name: api-audit
description: Audit REST APIs: checks status codes and headers.
metadata:
  version: 2.0
---
```

<details>
<summary>查看参考答案与解析</summary>

存在两处 YAML 陷阱：① `description` 的未加引号值中出现了 `: `（冒号+空格），YAML 解析器会将其视为非法嵌套映射而报语法错误；② `metadata.version` 写了未加引号的 `2.0`，会被解析为浮点数而非字符串（规范要求 `metadata` 值为字符串）。
修正方式：两者均使用双引号包裹：
```yaml
---
name: api-audit
description: "Audit REST APIs: checks status codes and headers."
metadata:
  version: "2.0"
---
```

</details>

4. 官方建议主 `SKILL.md` 保持在 500 行 / ~5,000 Token 以内，如果一个复杂 Skill 的 `SKILL.md` 写到了 540 行，它是不是就“违反规范、无法被客户端加载”了？

<details>
<summary>查看参考答案与解析</summary>

**不是规范硬性报错条件，而是上下文经济与注意力质量建议**。大多数客户端依然能解析 540 行的 `SKILL.md`，但超过这个体积通常意味着正文里混入了长参考表、大段示例代码或过多的分支细节，会显著增加 Token 消耗并稀释关键指令权重——应优先把条件性细节下沉到 `references/`，把机械逻辑下沉到 `scripts/`。

</details>

## 下一步

进入 [[Agent Skills/学习路线/03-触发描述与范围边界|触发描述与范围边界]]，学习如何像做分类器评测一样，用正例、近似负例和独立验证集精准打磨 `description`。

## 参考资料

以下均为第一方规范与客户端实现指南，核验日期：`2026-12-04`。

- [Agent Skills Specification](https://agentskills.io/specification)
- [Adding Skills Support: Progressive Disclosure](https://agentskills.io/client-implementation/adding-skills-support)
- [Best Practices for Skill Creators](https://agentskills.io/skill-creation/best-practices)
- [GitHub Copilot SDK: Custom Skills](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/skills)
