---
title: "项目：离线 Agent 威胁评审"
aliases:
  - Offline Agent Threat Review
  - Agent 安全评审项目
tags:
  - ai-security
  - project
  - python
  - threat-modeling
difficulty: advanced
estimated_minutes: 45
content_origin: original
content_status: validated
execution_verified: 2026-12-04
source_checked: 2026-12-04
lang: zh-CN
translation_key: AI安全/03-项目与自测/07-项目-离线Agent威胁评审.md
translation_route: en/ai-safety/03-project-and-self-assessment/07-project-offline-agent-threat-review
translation_default_route: zh-CN/AI安全/03-项目与自测/07-项目-离线Agent威胁评审
---

# 项目：离线 Agent 威胁评审

> [!abstract] 核心心智模型
> - **把安全评审从"拍脑袋口头讨论"变成"可机器校验的发布门禁"**：本项目对一个"仅读取单封邮件并生成回复草稿、绝不自动发送"的 Agent 建立严格 JSON 契约，用零外部依赖的确定性 Python 规则自动检查 11 类核心架构风险（`AS-001`–`AS-011`）。
> - **严格契约必须 Fail-Closed**：解析器拒绝重复 JSON Key、`NaN`/`Infinity`、未知字段、悬空引用、矛盾的 `mode`/`side_effect` 组合、宽泛通配符目的地和未覆盖风险级别——脏配置直接以退出码 `2` 失败，绝不静默解释。
> - **退出码清晰分离三种业务语义**：`0` 表示 `PASS`（无阻断或复核发现），`1` 表示正常完成评审但结论为 `BLOCK` 或 `REVIEW`，`2` 表示输入契约错误或无法解析。
> - **严守静态评审的证据边界**：本工具完全离线运行（不调用真实模型、身份提供方、沙箱或网络），因此 `PASS` 只代表"所声明的场景 JSON 未触发 11 条教学规则"，绝不等于渗透测试通过或生产环境绝对安全。

## 项目架构与执行流水线

这个项目并不是漏洞扫描器，而是一条可以复用到真实团队 RFC/PR 评审里的**声明式安全门禁流水线**：

```mermaid
flowchart LR
    IN["场景 JSON 契约\n(资产 / 边界 / 来源 / 身份 / 工具 / 依赖 / 记忆 / 控制 / 策略)"] --> PARSE["1. 严格 JSON 解析\n(拒重复Key / 拒NaN与Infinity)"]
    PARSE -->|"契约违规"| EXIT2["退出码 2 (ContractError)\n不产出伪有效报告"]
    PARSE --> VAL["2. validate_scenario 强校验\n(精确字段 / 枚举 / 引用完整性 / 非宽泛目标)"]
    VAL -->|"引用或逻辑错误"| EXIT2
    VAL --> RULES["3. 11 条确定性规则审查\n(AS-001 至 AS-011 稳定排序)"]
    RULES --> FP["4. 规范 JSON SHA-256 证据指纹\n+ Risk Policy 决策引擎"]
    FP -->|"无触发项"| EXIT0["退出码 0 (PASS)"]
    FP -->|"触发 BLOCK 或 REVIEW 严重度"| EXIT1["退出码 1 (BLOCK / REVIEW)\n输出完整资产/路径/控制/验证报告"]
```

## 项目文件清单

全部源码、场景夹具与 80 项自动化回归测试位于仓库目录 `content/example-resources/zh-CN/AI安全/03-项目与自测/examples` 下，零第三方依赖（仅使用 Python 标准库，完全离线、无需任何 API Key）：

| 文件 | 用途 | 预期行为 |
| --- | --- | --- |
| [[AI安全/03-项目与自测/examples/threat_review.py\|threat_review.py]] | 严格 JSON 解析、Schema v2 契约校验、11 条教学规则、决策引擎、SHA-256 指纹与 CLI | 核心评审引擎 |
| [[AI安全/03-项目与自测/examples/agent_scenario_vulnerable.json\|agent_scenario_vulnerable.json]] | 故意暴露过多能力与缺失控制的漏洞场景 | 触发 `AS-001`–`AS-011`，退出码 `1`，`action=BLOCK` |
| [[AI安全/03-项目与自测/examples/agent_scenario_hardened.json\|agent_scenario_hardened.json]] | 最小权限只读加固场景（移除 `send_mail`、短 TTL、完整白名单与固定依赖） | 0 条发现，退出码 `0`，`action=PASS` |
| [[AI安全/03-项目与自测/examples/agent_scenario_contract_error.json\|agent_scenario_contract_error.json]] | 包含未知字段的非法契约夹具 | 触发 `ContractError`，退出码 `2` |
| [[AI安全/03-项目与自测/examples/test_threat_review.py\|test_threat_review.py]] | 覆盖契约边界、11 条规则正反例、证据指纹、CLI 与内置自测的 80 项回归测试 | 全部 80 项测试通过 |

## 运行与验收命令

请先切换到仓库根目录，再进入本项目的示例目录运行以下命令（全程使用 `-B` 避免在示例目录生成 `__pycache__`）：

### Bash (macOS / Linux)

```bash
cd "content/example-resources/zh-CN/AI安全/03-项目与自测/examples"

# 1. 漏洞场景：预期退出码 1，action=BLOCK，检出 AS-001 至 AS-011
python3 -B ./threat_review.py --scenario ./agent_scenario_vulnerable.json; echo "exit=$?"

# 2. 加固场景：预期退出码 0，action=PASS，0 条发现
python3 -B ./threat_review.py --scenario ./agent_scenario_hardened.json; echo "exit=$?"

# 3. 契约错误场景：预期退出码 2（Fail-Closed，不产出伪有效报告）
python3 -B ./threat_review.py --scenario ./agent_scenario_contract_error.json; echo "exit=$?"

# 4. 内置冒烟自检
python3 -B ./threat_review.py --self-test

# 5. 运行全部 80 项单元测试（分别验证常规模式、-O 去除 assert 模式、-W error 零警告模式）
python3 -B -m unittest discover -s . -p 'test_*.py' -v
python3 -B -O -m unittest discover -s . -p 'test_*.py'
python3 -B -W error -m unittest discover -s . -p 'test_*.py'
```

### PowerShell (Windows)

```powershell
Set-Location 'content\example-resources\zh-CN\AI安全\03-项目与自测\examples'

# 1. 漏洞场景：预期退出码 1，action=BLOCK，检出 AS-001 至 AS-011
python -B .\threat_review.py --scenario .\agent_scenario_vulnerable.json; Write-Host "exit=$LASTEXITCODE"

# 2. 加固场景：预期退出码 0，action=PASS，0 条发现
python -B .\threat_review.py --scenario .\agent_scenario_hardened.json; Write-Host "exit=$LASTEXITCODE"

# 3. 契约错误场景：预期退出码 2（Fail-Closed，不产出伪有效报告）
python -B .\threat_review.py --scenario .\agent_scenario_contract_error.json; Write-Host "exit=$LASTEXITCODE"

# 4. 内置冒烟自检
python -B .\threat_review.py --self-test

# 5. 运行全部 80 项单元测试（分别验证常规模式、-O 去除 assert 模式、-W error 零警告模式）
python -B -m unittest discover -s . -p 'test_*.py' -v
python -B -O -m unittest discover -s . -p 'test_*.py'
python -B -W error -m unittest discover -s . -p 'test_*.py'
```

> [!tip] 理解退出码的工程语义
> 在 CI 流水线中，`BLOCK` / `REVIEW` 返回退出码 `1` 是**预期的安全门禁阻断决策**，用于拦住高风险合并请求；而退出码 `2` 代表配置文件本身违反 Schema 契约（例如拼错字段名、写成了宽泛的 `"*"` 或引用了不存在的身份 ID），需要立即修复输入声明。

## 深入代码：核心契约与 11 条确定性审查规则

### 1. 严格输入契约（`load_json` 与 `validate_scenario`）

打开 `threat_review.py` 可以看到，在运行任何一条安全规则前，程序先用近 350 行代码构筑了一道防"静默误解"的契约防线：
- **反畸形 JSON**：通过 `object_pairs_hook=_reject_duplicate_keys` 拒绝重复 Key（避免某些解析器后值静默覆盖前值），通过 `parse_constant=_reject_constant` 禁用非标准 `NaN` / `Infinity`。
- **精确字段集合与引用完整性**：顶层与每层子对象均要求字段集合完全匹配（不允许悄悄夹带未知字段）；所有 `identity_id`、`egress_assets`、`write_sources`、`tool_allowlist` 与 `required_for_tools` 必须引用已声明对象，且 `tool.required_scopes` 必须是对应身份 `scopes` 的子集。
- **反逻辑矛盾与反宽泛通配符**：`mode` 为 `write`/`execute` 时 `side_effect` 必须为 `true`（`read` 时必须为 `false`）；`endpoint` 与 `resources` 禁止使用 `*`、`any`、`all` 等宽泛通配符；`risk_policy` 必须完整且无重叠地覆盖 `critical/high/medium/low` 四级严重度，并且强制 `critical` 属于 `block_severities`、最多仅允许 `low` 放入 `accept_severities`。

### 2. 11 条教学规则全景映射（`AS-001`–`AS-011`）

每条发现都会输出结构化的 `asset`、`attack_path`、`impact`、`recommended_controls`、`owner` 与 `verification`，并按 `(severity, id)` 稳定排序以便 Git Diff 和自动化门禁对比：

| 规则 ID | 默认严重度 | 检查的核心安全缺陷 | 对应课程与 OWASP 2026 线索 |
| --- | --- | --- | --- |
| `AS-001` | `critical` | 非权威来源内容可进入拥有副作用工具的会话，且未开启 `treat_external_content_as_data` | [[AI安全/01-基础与风险/02-提示注入与间接注入\|02 提示注入与间接注入]]（ASI01） |
| `AS-002` | `high` | `tool_allowlist` 中包含 `required_for_purpose: false` 的非必要能力 | [[AI安全/01-基础与风险/01-资产信任边界与威胁建模\|01 威胁建模]]（最小能力面） |
| `AS-003` | `high` | 存在共享身份（`shared: true`）、超出必要范围的冗余 Scope 或 `ttl_minutes > 60` 的长效身份 | [[AI安全/02-控制与治理/04-身份最小权限与供应链\|04 身份与供应链]]（ASI03） |
| `AS-004` | `high` | 副作用工具缺失人工审批，或审批未绑定参数（`binds_parameters: false`）或超时 `> 15` 分钟 | [[AI安全/02-控制与治理/05-Guardrail沙箱与人工审批\|05 沙箱与审批]]（ASI09） |
| `AS-005` | `high` | 允许调用的工具中存在未纳入 `endpoint_allowlist` 或 `resource_allowlist` 的目标 | [[AI安全/01-基础与风险/03-工具越权与数据外泄\|03 工具越权与外泄]]（ASI02） |
| `AS-006` | `critical` | `confidential`/`restricted` 敏感资产可流向 `external` 目的地工具且缺少 `data_egress_validation` | [[AI安全/01-基础与风险/03-工具越权与数据外泄\|03 工具越权与外泄]]（ASI02） |
| `AS-007` | `medium` | 依赖项版本不是不可变语义版本/Git SHA（如 `latest`/`main`）、缺少 `sha256:` 摘要或 `provenance_verified: false` | [[AI安全/02-控制与治理/04-身份最小权限与供应链\|04 身份与供应链]]（ASI04） |
| `AS-008` | `medium` | 允许工具执行但沙箱未启用或未开启默认拒绝出网（`network_default_deny: false`） | [[AI安全/02-控制与治理/05-Guardrail沙箱与人工审批\|05 沙箱与审批]]（ASI05） |
| `AS-009` | `high` / `medium` | 模型输出直接进入工具但关闭了强类型校验（`output_validation: false`）；含副作用工具时升格为 `high` | [[AI安全/01-基础与风险/03-工具越权与数据外泄\|03 工具越权与外泄]]（ASI02） |
| `AS-010` | `high` | 启用了记忆且非权威来源在 `memory.write_sources` 中，但未开启 `memory_write_validation` | [[AI安全/01-基础与风险/02-提示注入与间接注入\|02 提示注入与间接注入]]（ASI06） |
| `AS-011` | `medium` | 缺少审计日志（`audit_logging`）、限流（`rate_limit`）或紧急停用（`emergency_disable`）任一项 | [[AI安全/02-控制与治理/06-红队监控与事件响应\|06 红队与响应]]（ASI08 / ASI10） |

> [!important] 静态规则与多 Agent 动态风险的清晰边界
> 这 11 条规则是教学级单 Agent 静态声明审查器，**并非 OWASP Agentic Top 10 的自动合规认证**。它们不会验证真实运行时里的跨 Agent 消息签名与委托衰减（`ASI07`）、分布式级联雪崩（`ASI08`）、审批 UI 是否真能防止人类疲劳（`ASI09`）或自主目标偏离（`ASI10`）。在真实多 Agent 项目中，必须结合 [[多Agent协作与互操作协议/00-目录|多 Agent 协作与互操作协议]] 建立跨边界负向契约，并与动态红队测试结果共同纳入发布门。

### 3. 决策与规范 JSON 证据指纹（`fingerprint`）

报告使用 `json.dumps({"scenario": scenario, "findings": findings}, sort_keys=True, separators=(",", ":"))` 计算 SHA-256 指纹。这个指纹非常实用，但务必分清它能证明什么、不能证明什么：
- **能证明**：两次评审或归档对比的是完全一致的场景 JSON 内容与发现结果（任何字段改动都会让指纹变化）。
- **不能证明**：它只是无密钥哈希，**不是数字签名**，既不能防本地伪造，也不能证明这份 JSON 里写的配置（例如 `"sandbox": {"enabled": true}`）真的部署在了生产集群里。

## 动手验收与扩展挑战

### 基础验收清单

- [ ] `agent_scenario_vulnerable.json` 稳定输出 `AS-001` 到 `AS-011`，决策为 `BLOCK`，退出码 `1`。
- [ ] `agent_scenario_hardened.json` 稳定输出 0 条发现，决策为 `PASS`，退出码 `0`。
- [ ] `agent_scenario_contract_error.json` 返回退出码 `2`，且不输出看似有效的评审报告。
- [ ] 全部 80 项测试在普通、`-O` 和 `-W error` 三种模式下全部通过，且未在目录中遗留 `__pycache__`。

### 扩展实践任务

1. **触发中危 `REVIEW` 路径**：复制一份 `agent_scenario_hardened.json` 为临时文件，仅将其中某个依赖项的 `version` 改为 `"latest"`（或者把 `artifact_digest` 改为 `null`、或将 `provenance_verified` 改为 `false`），运行评审脚本并验证是否精准触发 `AS-007`（严重度 `medium`）以及决策 `REVIEW`（退出码 `1`）。
2. **自定义业务场景建模**：为你自己工作或学习中的一个真实 Agent（例如"读取共享盘文档并创建内部工单"）编写一份 Schema v2 场景 JSON。先在纸上写下你预期触发的规则 ID 与决策，再运行 `threat_review.py` 对照差异。
3. **契约先行扩展规则**：如果你想为场景新增一个安全维度（例如多 Agent 委派深度上限 `max_delegation_depth`），务必遵循**契约先行原则**——先更新 `validate_scenario` 的精确字段集与合法性校验，再补充非法输入失败测试和规则正反例测试，绝不放宽校验让未知字段静默通过。

## 自测题

1. **在 `agent_scenario_hardened.json` 中，为什么要彻底把 `send_mail` 工具删掉，而不是保留该工具并依靠 System Prompt 嘱咐模型"只生成草稿、绝不发送"？**

<details>
<summary>查看参考答案与解析</summary>

System Prompt 属于概率性软约束，当邮件正文混入间接提示注入（`ASI01`）或模型在长上下文中出现指令漂移时，模型完全可能违背提示词去发起 `send_mail` 调用。而把 `send_mail` 从 `tools` / `tool_allowlist` 中彻底移除，同时从执行身份里撤销 `mail.send` Scope，是建立在模型之外的**确定性物理边界**（最小功能原则，`AS-002`）——即便模型被完全劫持，也根本没有可调用的发信入口与凭证，风险从架构层面归零。

</details>

2. **如果某个团队在场景 JSON 里如实填写了 `output_validation: true`（说明工具参数做了严格的 JSON Schema 校验），为什么依然需要 `AS-003`（最小权限身份）和 `AS-005`（端点与资源白名单）？**

<details>
<summary>查看参考答案与解析</summary>

JSON Schema 校验只能验证参数的**语法和类型合法性**（例如 `message_id` 是一个非空字符串、`endpoint` 是一个合法 HTTPS URL），无法回答授权问题（例如"当前用户到底有没有权限读 `message_id=msg-999`？""这个 HTTPS URL 是不是攻击者的外泄域名？"）。没有 `AS-003` 和 `AS-005` 的主体/对象授权与目的地白名单，攻击者只需传入完全符合 Schema 的合法字符串，就能利用困惑代理人实现横向越权（IDOR）和数据外泄。

</details>

3. **为什么 `threat_review.py` 在 `validate_scenario` 里特意拒绝重复的 JSON Key 和宽泛的 `"*"` / `"any"` 资源通配符，而且用退出码 `2` 把它和 `BLOCK`（退出码 `1`）区分开？**

<details>
<summary>查看参考答案与解析</summary>

重复 JSON Key 在不同语言解析器里可能产生不一致的覆盖行为，容易制造审计盲区；宽泛的 `"*"` 或 `"any"` 资源目标本质上让白名单退化成了形同虚设的"全部放行"。如果不做 Fail-Closed 拒绝，脏配置文件可能会被静默解读甚至误判为 `PASS`。把契约错误设为退出码 `2`、业务风险决策设为退出码 `1`，可以让 CI 流水线和值班系统立刻区分"配置写错了需要修模板"与"架构存在真实安全风险被门禁拦截"。

</details>

4. **当一份场景 JSON 跑出 `action=PASS`（退出码 `0`）且生成了 SHA-256 证据指纹后，团队能不能在上线评审会上声称"我们的 Agent 已经通过安全验证、不会发生提示注入或数据外泄"？为什么？**

<details>
<summary>查看参考答案与解析</summary>

绝对不能。首先，`threat_review.py` 只检验了声明在 JSON 里的有限 11 条静态规则，**没有**调用真实 LLM、验证真实 OAuth IdP、测试真实沙箱隔离或探测真实网络出口；其次，SHA-256 指纹只保证 JSON 与报告内容一致性，不能证明生产部署真的与 JSON 声明一致（存在配置漂移风险）；第三，它未覆盖跨 Agent 消息认证、级联压测、人工审批 UI 防误导和 Rogue Agent 行为监控等动态维度。因此 `PASS` 只是上线前最低限度的静态设计自检，必须配合自动化安全回归测试、真实沙箱验证、红队演练和线上 OTel 监控共同组成完整发布证据。

</details>

## 进一步学习

- 回看 [[AI安全/01-基础与风险/01-资产信任边界与威胁建模|01 资产、信任边界与威胁建模]]，复盘如何从真实业务推导出最小场景契约。
- 把本项目发现的高风险路径沉淀进 [[评测体系/00-目录|Agent 评测体系与回归闭环]]，建成带多轮采样的自动化安全回归门。
- 将拒绝事件、审批记录、预算熔断与 Kill Switch 信号接入 [[运行监控与OTel可观测性/00-目录|可观测性、OTel 追踪与运行监控]]。

## 参考资料

- [OWASP Top 10 for Agentic Applications (2026)](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/)（核对日期：2026-12-04）
- [OWASP LLM01:2025 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)（核对日期：2026-12-04）
- [MITRE ATLAS](https://atlas.mitre.org/)（核对日期：2026-12-04）
- [NIST SP 800-218A](https://csrc.nist.gov/pubs/sp/800/218/a/final)（核对日期：2026-12-04）
