---
title: "Context Pack 项目与自测"
tags:
  - context-engineering
  - project
  - self-test
  - context-pack
aliases:
  - 上下文工程项目
difficulty: intermediate
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: 上下文工程/08-Context Pack项目与自测.md
translation_route: en/context-engineering/08-context-pack-project-and-self-test
translation_default_route: zh-CN/上下文工程/08-Context-Pack项目与自测
---

# Context Pack 项目与自测

> [!abstract] 核心心智模型
> - **把前七课的原则变成零歧义、可单测的确定性代码**：本项目实现一个纯标准库 Python 的 Context Pack 选择器，依次执行严格 JSON 契约校验、权限、信任、生效期、跨边界安全去重与预算门禁，输出严格按 `policy → state → evidence → current-input` 排布的上下文包。
> - **每一项排除都必须有机器可读的审计原因**：六个排除码（`permission_denied`、`trust_denied`、`not_yet_effective`、`expired`、`duplicate`、`budget`）让线上排查“为什么模型没看到那份文档”从玄学变成精确日志追踪。
> - **离线算法确定性 ≠ 线上全部正确性**：样例中的 `estimated_tokens` 仅用于验证选择与预算算法；生产落地时仍需对接真实模型 Tokenizer / 计数 API、响应 `usage` 校准以及第 07 课的长上下文质量回归矩阵。

## 1. 项目目标与控制面边界

很多团队的上下文拼接代码是一堆散落在业务里的 `if/else` 和字符串拼接——一旦输入顺序变化、预算刚好卡边或者某条必选安全策略缺了权限，系统要么静默丢弃规则，要么输出难以复现的漂移结果。

本实战项目将上下文选择的 **Select + Structure** 关键路径沉淀为一个**顺序无关（Order-Independent）、失败关闭（Fail-Closed）、完整可追溯**的确定性构建器。

```mermaid
flowchart LR
    F["chunks.json (11 个版本化候选)"] --> P["1. 严格 JSON 与字段校验 (拒重复键 / 非有限数 / 跨界去重键)"]
    P --> G["2. 安全与时效门禁 (权限 -> 信任 -> 未生效 -> 已过期)"]
    G -- "必选项未通过" --> Fail["Fail-Closed: 抛出异常, CLI 退出码 2"]
    G -- "通过" --> D["3. 同安全域显式去重 (优先级 -> 日期 -> 体积 -> ID)"]
    D --> B["4. 必选锁定 + 贪心可选预算分配 (170 Token)"]
    B -- "必选超预算" --> Fail
    B -- "通过" --> S["5. 分区规范排序: policy -> state -> evidence -> current-input"]
    S --> Out["确定性 Context Pack JSON + 排除审计清单"]
```

> [!important] 生产信任控制面边界
> 为便于零依赖离线教学，`chunks.json` 将请求策略和候选片段放在了同一个 JSON 文件中。在生产系统中，这两类元数据**必须来自独立的可信控制面**：`granted_permissions` 来自认证鉴权服务，`allowed_trust` 来自应用配置，每个片段的 `trust`、`required_permission`、`required` 与 `dedupe_key` 由受控摄取管线赋值。外部不可信正文绝不能自我声明权限、信任度或去重键；本选择器负责严格执行策略一致性检查，不替上游做身份认证。

## 2. 项目文件清单

全部源码位于仓库目录 `content/example-resources/zh-CN/上下文工程/examples/`：

| 文件 | 核心职责 |
| --- | --- |
| [[上下文工程/examples/context_budget.py\|context_budget.py]] | 严格 JSON 加载器、五重确定性门禁、失败关闭逻辑与 CLI 入口（支持 `--json-pack`） |
| [[上下文工程/examples/chunks.json\|chunks.json]] | 11 个带来源 URI、版本、权限、信任、有效期、去重键与估算 Token 的版本化候选片段 |
| [[上下文工程/examples/context-pack.schema.json\|context-pack.schema.json]] | 输出 Context Pack 的 JSON Schema 2020-12 契约 |
| [[上下文工程/examples/test_context_budget.py\|test_context_budget.py]] | 18 项离线单元测试，覆盖严格解析、失败关闭、去重边界、乱序确定性、Schema 与 CLI |

## 3. 运行环境与全套离线测试

本项目仅使用 Python 标准库（推荐 **Python 3.12+**，兼容 3.11+），无需联网、无需安装第三方依赖，也无需任何 API Key。从仓库根目录按你的操作系统执行以下命令（若尚未配置现代 Python 环境，可先参考 [[Python基础/00-目录|Python 基础]] 使用 `uv` 或 `venv`）。

### Bash（macOS / Linux）

```bash
cd "content/example-resources/zh-CN/上下文工程/examples"
python3 --version
python3 -m unittest discover -s . -p "test_context_budget.py" -v
# 用 -O 优化模式复跑，证明核心失败关闭逻辑完全不依赖会被优化移除的裸 assert
python3 -O -m unittest discover -s . -p "test_context_budget.py" -v
```

### PowerShell（Windows）

```powershell
Push-Location -LiteralPath 'content/example-resources/zh-CN/上下文工程/examples'
python --version
python -m unittest discover -s . -p 'test_context_budget.py' -v
# 用 -O 优化模式复跑，证明核心失败关闭逻辑完全不依赖会被优化移除的裸 assert
python -O -m unittest discover -s . -p 'test_context_budget.py' -v
```

两次运行均应看到 **18 项测试全部 OK**（`Ran 18 tests ... OK`）。

## 4. 分步骤实验与代码深度剖析

### 步骤 1：审查输入契约与防跨界去重约束

打开 [[上下文工程/examples/chunks.json|chunks.json]]，重点观察两个极易在线上踩雷的工程约束：

1. **严格 JSON 解析**：`parse_json_strict()` 通过 `object_pairs_hook` 显式拒绝重复 JSON 键，并通过 `parse_constant` 拒绝 `NaN`/`Infinity`，避免不同解析器对歧义 JSON 做出不一致解读。
2. **去重边界守卫（Anti-Privilege-Downgrade Dedupe）**：在 `load_fixture()` 中，如果同一 `dedupe_key` 分组里的候选片段横跨了不同的 `section`、`required_permission` 或 `trust`（或者混入了 `required=true` 片段），加载器会直接拒载！原因很简单：如果低信任或不同权限域的片段共享了同一个去重键，优先级比较就可能引发隐蔽的策略替换或冲突吞并。

### 步骤 2：运行默认夹具并验证全部 6 种排除原因

**Bash（macOS / Linux）**

```bash
python3 context_budget.py
echo "exit_code=$?"
```

**PowerShell（Windows）**

```powershell
python .\context_budget.py
"exit_code=$LASTEXITCODE"
```

预期标准输出：

```text
budget=170 used=162 remaining=8
selected: policy, task-state, current-refund-policy, refund-faq, current-input
excluded: forum-claim(trust_denied), future-refund-policy(not_yet_effective), legal-note(permission_denied), mirror-refund-policy(duplicate), old-refund-policy(expired), shipping-note(budget)
exit_code=0
```

观察输出结果中的关键工程细节：
- 总预算 `170` 估算 Token，实际使用 `162`，保留 `8` 余量；
- 入选片段严格按照 `policy → state → evidence → current-input` 规范分区排序，天然契合第 04 课的**稳定前缀在前、动态后缀在后**原则；
- 11 个候选中 5 个入选、6 个排除，**6 种排除原因各精确触发一次**，且像 `future-refund-policy`（优先级 99）与 `legal-note`（优先级 85）虽然优先级高于 `refund-faq`（优先级 60），仍因为门禁先于排序而被彻底拦在窗口之外。

### 步骤 3：导出可审计 JSON Pack（输出到系统临时目录）

**Bash（macOS / Linux）**

```bash
PACK_OUT="$(mktemp -t context-pack-XXXXXX.json)"
python3 context_budget.py --json-pack "$PACK_OUT"
cat "$PACK_OUT"
rm -f "$PACK_OUT"
```

**PowerShell（Windows）**

```powershell
$packOut = Join-Path $env:TEMP "context-pack.json"
python .\context_budget.py --json-pack $packOut
Get-Content -LiteralPath $packOut -Raw -Encoding utf8
Remove-Item -LiteralPath $packOut -ErrorAction SilentlyContinue
Pop-Location
```

> [!warning] 生产日志脱敏提醒
> 教学输出 JSON 中保留了 `content` 字段方便你肉眼核对结果；在真实生产遥测日志里，**不要默认全量落盘原始正文**，应仅记录 `chunk_id`、`source_version`、`used_tokens` 和 `excluded` 原因码，正文按 [[隐私工程与AI治理/00-目录|隐私工程与 AI 治理]] 的脱敏与留存期策略单独治理。

### 步骤 4：理解失败关闭（Fail-Closed）与乱序确定性证明

打开 [[上下文工程/examples/test_context_budget.py|test_context_budget.py]]，重点研读三组核心单测：

1. `test_required_gate_failure_is_not_silently_dropped` 与 `test_required_budget_overflow_fails_closed`：当任何 `required=true` 片段未通过权限/信任/日期门禁，或必选项总 Token 超过预算上限时，构建器抛出 `ContextPackError`，CLI 返回退出码 `2` 且不打印裸 Python traceback 泄露内部路径。
2. `test_selection_is_deterministic_when_input_order_changes`：使用固定随机种子反复打乱 11 个片段的输入顺序，断言生成的 `ContextPack.as_dict()` 逐字段完全一致。顺序无关的确定性是保障 **KV-Cache 前缀稳定** 和 **CI 回归可对比** 的基石。
3. `test_output_schema_matches_runtime_contract`：验证运行时产出的字段集合与 [[上下文工程/examples/context-pack.schema.json|context-pack.schema.json]] 契约完全对齐。

## 5. 2026-12-04 本地复核记录

2026-12-04 在当前仓库中完成离线复核：
- 普通模式执行 `unittest`（中文与英文两套 `examples`）：**18 项测试全部通过**；
- `python -O` 模式执行 `unittest`：**18 项测试全部通过**，确认关键安全与预算门禁无裸 `assert` 依赖；
- CLI 执行 `context_budget.py`：输出 `budget=170 used=162 remaining=8`，5 个入选、6 个排除，退出码 `0`。

## 6. 进阶工程扩展挑战

完成基础运行后，建议按下面 4 个方向把选择器演进成生产模块：

1. **接入真实计数 Adapter 与 `usage` 漂移检查**：保留离线 `estimated_tokens` 跑 CI，同时注入目标模型的真实计数回调（详见第 02 课与 [[LLM API集成/00-目录|LLM API 集成]]），对比发前预估与响应 `usage`。
2. **打破纯贪心，引入“子问题覆盖度与冲突保留”**：当前可选片段采用按优先级贪心打包，若 3 条高分片段都只回答子问题 A，可能会挤掉子问题 B 的唯一证据。尝试增加 `subquery_id` 最低覆盖约束，以及高权威冲突组强制成对入选机制。
3. **接入工具结果卸载指针与压缩不变量检查**：扩展 `section` 支持 `tool-result`，对超过阈值的正文自动写入外部 Artifact 存储并仅保留指针预览（第 01、06 课）。
4. **对接长期记忆准入与端到端长上下文回归评测**：将 [[Agent记忆系统/00-目录|Agent 记忆系统]] 召回的记忆条目作为受控候选输入本选择器，并用 [[评测体系/00-目录|评测体系]] 对不同打包策略跑位置/冲突/注入回归矩阵。

## 7. 综合自测题

1. 为什么字符数和本项目的 `estimated_tokens` 不能作为真实 Token 计数或计费依据？

<details>
<summary>查看参考答案与解析</summary>

不同模型家族使用不同的 BPE / SentencePiece 词表，中文、代码、紧凑 JSON 与特殊控制帧的 Token 比例差异可达 2—3 倍；此外，工具 JSON Schema、图片切片与推理模型的隐藏 Thinking Token 也都会消耗窗口或输出额度。`estimated_tokens` 只是离线验证选择逻辑的确定性桩数据，生产中必须用目标模型的官方计数接口/同源分词器做发前校验，并以响应里的真实 `usage` 做账单与漂移校准。

</details>

2. 为什么权限、信任和生效日期门禁必须严格早于相关性排序与预算选择？

<details>
<summary>查看参考答案与解析</summary>

如果先按相关性或优先级排序再截断，或者把权限和时效当成“软加分项”，就会出现高相似度的过期旧规、不可信论坛帖子甚至越权法务文档挤占有效预算，或被直接喂给模型导致数据泄露与错误决策。安全与有效性是**布尔硬门禁（Hard Gate）**，绝不能用向量分数“买通”越权或过期。

</details>

3. 如果把两份互相矛盾的高权威来源（例如总部规则与地区特别规则）赋予了相同的 `dedupe_key`，系统会出现什么隐蔽灾难？

<details>
<summary>查看参考答案与解析</summary>

选择器会把它们当成等价镜像副本，仅保留优先级略高的一条并将另一条静默标记为 `duplicate` 排除。模型看到的上下文就变成了“毫无冲突的单一规则”，会自信地忽略地区例外并输出错误合规结论。`dedupe_key` **只能用于语义完全等价的镜像副本**，且必须受限于相同的 `section`、`required_permission` 与 `trust`。

</details>

4. 为什么 Prompt Caching 命中既不扩大模型上下文窗口，也不能证明 Context Pack 里的信息是正确的？

<details>
<summary>查看参考答案与解析</summary>

Prompt Caching 复用的是相同前缀在 Prefill 阶段计算出的 KV 张量，省的是计算成本与首字延迟；缓存里的 Token 依然 100% 占据窗口总容量，且模型解码时依然要对它们做注意力计算。如果前缀里缓存了过期政策、冲突状态或冗余工具定义，缓存只会让你**更便宜、更快地复用一份错误的上下文**。

</details>

5. 当必选上下文（`required=true`）超过总预算时，系统有“直接失败关闭”、“拆分任务/派发子 Agent”和“受控压缩”三种应对路径，它们分别适合什么业务场景？

<details>
<summary>查看参考答案与解析</summary>

- **直接失败关闭（Fail-Closed）**：适用于合规、审批、金融支付或核心安全策略无法装入的场景，绝不允许在缺失必选红线的情况下硬跑模型，应明确返回错误码由上层介入。
- **拆分任务 / 子 Agent 隔离**：适用于必选材料体量天然超出单窗舒适区（例如一次比对 30 份大合同），可拆成多个独立子上下文分别抽取结构化条款再汇总。
- **受控压缩 / 卸载**：适用于必选区里混入了过长的历史轨迹或大体积工具观察，可通过观测遮蔽与带保真不变量校验的结构化压缩腾出空间，再重新过预算门禁。

</details>

6. 本项目的选择器已经实现了 100% 输入顺序无关的确定性，为什么这仍然不等于“任务回答质量最优”？

<details>
<summary>查看参考答案与解析</summary>

确定性保证的是**可复现、可审计、利于 KV-Cache 稳定与 CI 回归**，但当前实现采用的是“按单条 `priority` 贪心塞入预算”的启发式算法：它不理解片段之间的**组合互补性**（例如多跳推理需要片段 A + B 同时在场才有价值），也无法代替真实模型上的位置敏感性、多跳推理、引用保真与抗注入端到端评测（见第 07 课）。

</details>

## 8. 参考资料

- [Python 3 文档：`json`](https://docs.python.org/3/library/json.html) 与 [`unittest`](https://docs.python.org/3/library/unittest.html)（核验于 2026-12-04）
- [JSON Schema 2020-12: Getting Started](https://json-schema.org/learn/getting-started-step-by-step)（核验于 2026-12-04）
- [OpenAI API Docs: Compaction](https://developers.openai.com/api/docs/guides/compaction)（核验于 2026-12-04）
- [Anthropic Docs: Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows)（核验于 2026-12-04）

## 回到目录与下一步

返回 [[上下文工程/00-目录|上下文工程学习目录]]，或继续进阶学习 [[LLM API集成/00-目录|LLM API 集成]] 与 [[Agent记忆系统/00-目录|Agent 记忆系统]]。
