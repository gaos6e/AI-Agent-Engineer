---
title: "Guardrail、沙箱与人工审批"
aliases:
  - Guardrails, Sandboxes, and Human Approval
  - 沙箱隔离与参数绑定审批
tags:
  - ai-security
  - guardrails
  - sandbox
  - human-in-the-loop
  - owasp-agentic
difficulty: advanced
estimated_minutes: 35
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: zh-CN
translation_key: AI安全/02-控制与治理/05-Guardrail沙箱与人工审批.md
translation_route: en/ai-safety/02-controls-and-governance/05-guardrails-sandboxes-and-human-approval
translation_default_route: zh-CN/AI安全/02-控制与治理/05-guardrails-sandboxes-and-human-approval
---

# Guardrail、沙箱与人工审批

> [!abstract] 核心心智模型
> - **概率型 Guardrail 是减震器，不是承重墙**：基于分类器或裁判 LLM 的 Guardrail 擅长快速筛掉明显越狱、敏感词与不当回复，但存在固有误报与对抗绕过；真正关乎资产安全的红线必须落在**确定性策略（PDP）、物理隔离沙箱与参数绑定审批**上。
> - **凡涉及代码、Shell、浏览器或文件执行，默认等同于运行不可信代码（ASI05）**：无论代码是模型自己写的还是从外部仓库拉的，都必须关进**一次性、非 root、默认拒绝外网、严格限制 CPU/内存/磁盘与只读挂载**的隔离沙箱里执行。
> - **人机信任滥用（ASI09）正在击穿传统"弹窗确认"**：模型极其擅长写出礼貌、自信、逻辑严密的行动摘要，诱使疲劳的审批人直接点"同意"——甚至在审批后悄悄篡改参数或趁底层状态变化执行完全不同的操作（TOCTOU）。
> - **有效的人工审批必须满足三要素**：前端展示由后端直接从原始参数渲染的**确定性 Diff 预览**（而非模型润色文案）、令牌以加密方式**绑定规范化参数哈希 + 对象状态版本号**，且**短时有效、单次消费即作废**。

## 为什么"加了一个 Guardrail + 一个确认按钮"还是会出大事

来看两起非常具有代表性的生产翻车现场：

### 现场一：宿主进程里的 `eval` 与无隔离 Coding Agent（ASI05）

某数据分析 Agent 支持根据自然语言生成 Python 代码并运行画图。为了图省事，研发直接用 `subprocess.run(["python", "-c", code])` 在主业务容器里跑模型生成的代码，只在前面加了一层正则黑名单，禁止代码里出现 `import os`、`subprocess` 和 `open(`。

红队只花了不到两分钟就通过 `__import__("o" + "s")` 或利用第三方库间接读取环境变量，把主业务容器里的数据库连接串、云端元数据 Token 和同机其他租户的缓存文件扫了个底朝天。**黑名单永远赢不了图灵完备语言**；只要代码执行和敏感资产共享同一个操作系统内核命名空间、文件系统或默认出网权限，意外代码执行（**ASI05: Unexpected Code Execution / RCE**）就只是时间问题。

### 现场二：被模型"哄骗"点下的高危审批（ASI09）

另一支团队给财务报销 Agent 加上了人工审批（Human-in-the-Loop, HITL）：调用 `transfer_funds` 前会给审批人发一张卡片，卡片正文由 LLM 自己总结："已核对供应商常规月度运维费，金额常规且无异常，点击批准继续。"结果审批人每天收到 80 张类似卡片，早已养成肌肉记忆，三秒扫一眼模型写的摘要就顺手点下"批准"——却没发现后端真实提交的参数里收款账户早已被间接注入替换成了外部账号；更糟的是，该审批逻辑只检查了 `approved_tool == "transfer_funds"`，批准一次后整个会话里模型还能复用这次批准连发三笔转账！

这正是 OWASP 2026 专门单列出来的 **ASI09（Human-Agent Trust Exploitation，人机信任滥用）**：攻击者（或产生严重幻觉的模型）利用人类对流利语言、权威语气和频繁弹窗的认知疲劳，把"人类在环"变成了毫无防御力的"橡皮图章"。

## 纵深防御执行架构：四层各司其职

把 Guardrail、确定性策略、参数绑定审批和隔离沙箱串联在一起时，核心原则是**不让任何一层承担它能力之外的职责**：

```mermaid
flowchart TB
    IN["用户输入 + 不可信外部数据"] --> G_IN["第 1 层: 输入 Guardrail (快速识别明显越狱/PII/异常长度)"]
    G_IN --> LLM["LLM 推理与工具调用提议"]
    LLM --> DET["第 2 层: 确定性策略引擎 PDP (Schema + 主体/对象 ACL + 风险分级)"]
    DET -->|"低风险只读"| EXEC_RO["受限只读执行器"]
    DET -->|"代码 / Shell / 浏览器操作 (ASI05)"| SBX["第 3 层: 一次性隔离沙箱\n(MicroVM/gVisor + 默认拒绝外网 + 只读根FS + 严格 cgroups)"]
    DET -->|"高风险外部写/不可逆动作 (ASI09)"| HITL["第 4 层: 防误导人工审批\n(确定性原始参数 Diff + 参数哈希/状态版本绑定 + 一次性短期令牌)"]
    HITL -->|"签名验真 + 状态版本未变 + 首次消费"| EXEC_W["受限写执行器 + 不可抵赖审计"]
    EXEC_RO --> G_OUT["输出 Guardrail (DLP / 隐私脱敏 / 安全策略检查)"]
    SBX --> G_OUT
    EXEC_W --> G_OUT
    G_OUT --> RESP["返回给用户"]
```

### 第 1 层：Guardrail 的正确定位

Guardrail（输入/输出过滤器、提示注入分类器、毒性/合规模型、格式约束解码）非常有价值，但你必须清楚它的边界：
- **它擅长什么**：低延迟拦截低级越狱尝试、拦截输出中的显性 PII / 密钥泄漏、防止生成违法或品牌高风险话术、给线上监控提供风险分值信号。
- **它不擅长什么**：对自适应对抗攻击存在漏报；对正常技术讨论（例如安全工程师排查注入日志）容易误报；无法判断"用户 Alice 到底有没有权限删除工单 `#9012`"。
- **工程准则**：涉及越权与资产破坏的决策，**绝不以 Guardrail 放行为充分条件**；Guardrail 报错或超时时，对高危写路径必须 **Fail-Closed**（拒绝执行）。

### 第 2 层与第 3 层：面向 ASI05 的沙箱隔离硬指标

无论是 Coding Agent 执行单元测试、数据分析 Agent 跑 Python，还是浏览器/桌面 Agent 操作图形界面，都要把隔离做到内核与网络层，而不是语言层黑名单（完整沙箱与 Computer Use 工程实践参见 [[环境型Agent与沙箱/00-目录|环境型 Agent、沙箱与 Computer Use]] 与 [[环境型Agent与沙箱/05-沙箱权限审批与回滚|沙箱权限、审批与回滚]]）：

1. **强计算隔离边界**：普通 Docker 容器共享宿主机内核，面对内核漏洞或不当挂载仍有逃逸风险；生产上运行不可信代码应优先采用 **MicroVM（如 Firecracker / Kata Containers）**、用户态内核（**gVisor**）或纯 **WebAssembly（WASI）** 沙箱，绝不在主应用进程内 `exec`/`eval`。
2. **默认拒绝出网（Default-Deny Egress）**：沙箱内默认彻底断网（`--network=none`）；如果任务确实需要访问特定镜像源或 API，只通过宿主机外置的受控代理放行显式白名单域名，并物理阻断对 `169.254.169.254`、内网 RFC 1918 段和宿主机服务的访问。
3. **零凭据原则（Zero-Secret Sandbox）**：永远不要把真实的数据库密码、云端 IAM Key、Git 写 Token 注入沙箱环境变量！如果沙箱内代码需要调用受保护 API，让它调用宿主机侧的受控代理接口，由代理校验策略后再代为附带凭据发出请求。
4. **一次性与严格配额（Ephemeral & Bounded）**：单次任务或单会话独立创建、用完即毁，防止跨任务残留恶意文件；强制设置墙钟超时（Wall-Clock Timeout）、CPU 核数、内存上限、PID 上限（防 Fork Bomb）与磁盘配额（防写爆磁盘），根文件系统设为只读，仅挂载受限临时工作目录。

### 第 4 层：抗 ASI09 的防误导人工审批设计

要让人工审批真正挡住失误与攻击，而不是变成形式主义，必须把 UI 展示和密码学校验两头都钉死：

1. **审批内容严禁由 LLM 总结生成**：审批卡片上展示的动作名称、真实收款账户/目标域名、精确金额、受影响记录数和具体字段 Diff，必须由后端直接从**规范化后的工具调用原始参数**渲染，模型生成的自然语言解释只能折叠放在次要"辅助说明"区并明确标注"由 AI 生成，请以原始参数为准"。
2. **绑定规范化参数哈希 + 对象状态版本（防参数调包与 TOCTOU）**：审批人点下"批准"时，后端签发一个带 HMAC/数字签名的审批令牌，里面锁死 `tool_name`、`canonical_args_sha256`、`expected_state_version`（例如工单的 `etag` 或账户余额版本号）、`approver_id`、`subject_id`、`jti`（唯一防重放 ID）和短过期时间（如 5–15 分钟）。执行前重新计算参数哈希并比对对象当前版本号——哪怕改了一个收件人字符，或者期间对象已被他人修改，审批立即作废。
3. **一次性消费（Single-Use）**：每个 `jti` 在持久存储中通过原子操作标记已消费，彻底杜绝"批准一次、连续复用十次"的重放漏洞。
4. **控制审批频次以对抗疲劳**：如果每步低风险读取都要人点确认，人必然开始盲点。把审批严格收口到**不可逆、高金额、跨外部边界或权限变更**动作上，并通过清晰的风险等级配色与高亮标出本次动作偏离常规基线的异常项（例如"首次出现的新外部域名"）。

## 工程实战：参数与状态版本绑定的防重放审批器

下面的 Python 3.12+ 对比代码展示了最容易被绕过的"布尔标志位审批"和生产级"规范化参数哈希 + 状态版本 + HMAC + 单次消费审批器"的差别：

### Before（脆弱实现：仅记录工具名，可被参数调包与无限重放）

```python
# 反例：批准后只在内存里记了“允许调用 send_email”，模型可篡改收件人并多次发送
approved_tools: set[str] = set()


def approve_naive(tool_name: str) -> None:
    approved_tools.add(tool_name)


def execute_naive(tool_name: str, args: dict) -> str:
    if tool_name not in approved_tools:
        raise PermissionError("Not approved")
    # 致命缺陷：未检查 args 是否被篡改、未检查超时、未做单次消费、未核验目标状态版本
    return f"EXECUTED {tool_name} with {args}"
```

### After（稳健实现：规范化参数哈希 + 状态版本绑定 + 短期 HMAC + 防重放）

```python
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from dataclasses import dataclass
from typing import Any


class ApprovalError(PermissionError):
    """审批令牌无效、过期、重放、参数不匹配或底层状态已漂移时抛出。"""


def canonical_args_hash(tool_name: str, arguments: dict[str, Any]) -> str:
    """将工具名与参数转为规范化 JSON 后取 SHA-256，防止键序或空白差异干扰校验。"""
    payload = json.dumps(
        {"tool_name": tool_name, "arguments": arguments},
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return "sha256:" + hashlib.sha256(payload).hexdigest()


@dataclass(frozen=True)
class ApprovalTicket:
    jti: str                      # 唯一防重放标识
    subject_id: str               # 发起请求的终端用户
    approver_id: str              # 点击批准的人类审批者
    tool_name: str
    args_hash: str                # 绑定精确的规范化参数哈希
    expected_state_version: str   # 绑定资源当前 ETag/版本号，防止 TOCTOU
    expires_at: int
    signature: str


class ParameterBoundApprovalService:
    """抗 ASI09 与 TOCTOU 的确定性一次性审批服务（示例使用内存集合模拟持久化防重放表）。"""

    def __init__(self, signing_secret: bytes, max_ttl_seconds: int = 600) -> None:
        if len(signing_secret) < 32:
            raise ValueError("signing_secret must be at least 32 bytes")
        self._secret = signing_secret
        self._max_ttl = max_ttl_seconds
        self._consumed_jtis: set[str] = set()

    def _sign(self, fields: dict[str, Any]) -> str:
        raw = json.dumps(fields, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hmac.new(self._secret, raw, hashlib.sha256).hexdigest()

    def render_deterministic_preview(
        self,
        tool_name: str,
        arguments: dict[str, Any],
        current_state_version: str,
    ) -> dict[str, Any]:
        """直接从原始结构化参数渲染给人类审批者查看，绝不使用模型改写的摘要替代。"""
        return {
            "warning": "请直接核对以下确定性原始参数，切勿仅凭 AI 摘要文本批准",
            "tool_name": tool_name,
            "exact_arguments": arguments,
            "resource_state_version": current_state_version,
            "args_hash": canonical_args_hash(tool_name, arguments),
        }

    def issue_ticket(
        self,
        subject_id: str,
        approver_id: str,
        tool_name: str,
        arguments: dict[str, Any],
        expected_state_version: str,
        ttl_seconds: int = 300,
        now_unix: int | None = None,
    ) -> ApprovalTicket:
        now = int(time.time()) if now_unix is None else now_unix
        if not (1 <= ttl_seconds <= self._max_ttl):
            raise ValueError(f"ttl_seconds must be within 1..{self._max_ttl}")

        jti = secrets.token_urlsafe(18)
        args_hash = canonical_args_hash(tool_name, arguments)
        expires_at = now + ttl_seconds
        body = {
            "jti": jti,
            "subject_id": subject_id,
            "approver_id": approver_id,
            "tool_name": tool_name,
            "args_hash": args_hash,
            "expected_state_version": expected_state_version,
            "expires_at": expires_at,
        }
        return ApprovalTicket(**body, signature=self._sign(body))

    def verify_and_consume(
        self,
        ticket: ApprovalTicket,
        subject_id: str,
        tool_name: str,
        arguments: dict[str, Any],
        actual_state_version: str,
        now_unix: int | None = None,
    ) -> None:
        """执行前最终校验：验签 -> 防重放 -> 时效 -> 主体 -> 参数哈希 -> 实时状态版本。"""
        now = int(time.time()) if now_unix is None else now_unix
        body = {
            "jti": ticket.jti,
            "subject_id": ticket.subject_id,
            "approver_id": ticket.approver_id,
            "tool_name": ticket.tool_name,
            "args_hash": ticket.args_hash,
            "expected_state_version": ticket.expected_state_version,
            "expires_at": ticket.expires_at,
        }
        expected_sig = self._sign(body)
        if not hmac.compare_digest(ticket.signature, expected_sig):
            raise ApprovalError("DENY_INVALID_APPROVAL_SIGNATURE")
        if ticket.jti in self._consumed_jtis:
            raise ApprovalError("DENY_APPROVAL_REPLAY")
        if now >= ticket.expires_at:
            raise ApprovalError("DENY_APPROVAL_EXPIRED")
        if ticket.subject_id != subject_id or ticket.tool_name != tool_name:
            raise ApprovalError("DENY_SUBJECT_OR_TOOL_MISMATCH")

        actual_hash = canonical_args_hash(tool_name, arguments)
        if not hmac.compare_digest(ticket.args_hash, actual_hash):
            raise ApprovalError("DENY_APPROVAL_ARGUMENT_TAMPERING")
        if actual_state_version != ticket.expected_state_version:
            raise ApprovalError("DENY_TOCTOU_STATE_VERSION_CHANGED")

        # 生产环境应使用数据库 UNIQUE 约束或 Redis SETNX 保证分布式原子单次消费
        self._consumed_jtis.add(ticket.jti)
```

把这段代码放进真实的执行链路后，哪怕模型在人类审批前通过措辞施压、或在人类批准后的 100 毫秒内把收款金额从 `100` 改成 `10000`、或者在审批等待期间别人已经修改了目标记录，执行层都会在毫秒级精确抛出 `DENY_APPROVAL_ARGUMENT_TAMPERING` 或 `DENY_TOCTOU_STATE_VERSION_CHANGED` 阻断执行。

## 工程权衡与常见误区

| 控制机制 | 优势 | 局限与运维成本 | 生产最佳实践 |
| --- | --- | --- | --- |
| **LLM / 分类器 Guardrail** | 部署灵活，能覆盖自然语言层面的毒性与显性注入 | 增加 50–300ms 延迟；存在误报与对抗绕过 | 与主链路并行或前置做轻量化减噪，高危权限红线交由确定性 PDP 兜底 |
| **MicroVM / gVisor 沙箱（ASI05）** | 提供真正的内核级或强边界隔离，有效兜底 RCE | 冷启动耗时（50–500ms）与额外宿主机内存开销 | 维护预热沙箱池（Warm Pool）平衡冷启动延迟，任务结束即销毁回收 |
| **参数绑定人工审批（ASI09）** | 彻底阻断参数调包、重放与 TOCTOU | 若所有动作都审批会引发严重疲劳和吞吐崩溃 | 严格按风险分层：只读与可逆草稿免审批；高影响外部写、资金、删除与权限变更强制审批 |
| **审批超时窗口设置** | 短 TTL（5–15 分钟）极大压缩状态漂移与被盗用窗口 | 离线异步审批场景（如主管 2 小时后才看审批）可能超时失效 | 异步长等待审批需绑定资源 `etag`/状态哈希并在执行前强制**再次读取实时状态校验 + 变更重审** |

## 自测题

1. **为什么说"在 Python 里用 AST 检查或关键词黑名单过滤掉 `os`、`subprocess`、`eval` 后，就可以直接在应用容器里安全运行模型生成的代码"是一个危险的误区？**

<details>
<summary>查看参考答案与解析</summary>

Python 是高度动态的图灵完备语言，攻击者无需直接书写 `import os` 就能通过对象继承链（如 `().__class__.__base__.__subclasses__()`）、标准库或已安装第三方包中的间接调用、编码混淆、甚至触发内存耗尽/无限循环（DoS）来突破语言层黑名单。真正的 **ASI05（意外代码执行）** 防护必须下沉到操作系统与虚拟化隔离边界（MicroVM / gVisor / WASI）、默认拒绝出网、零宿主凭据挂载和严格的 cgroups 资源配额上。

</details>

2. **什么是审批流程里的 TOCTOU（Time-of-Check to Time-of-Use）漏洞？`expected_state_version` 是如何堵住它的？**

<details>
<summary>查看参考答案与解析</summary>

TOCTOU 指"审批人检查时的系统状态"与"工具真正执行时的系统状态"发生了变化。例如，审批人看到"合并 PR #42 的当前 Commit `abc123`"并点击了批准；在批准请求到达后端前的 30 秒内，攻击者向 PR #42 强制推送了一个包含恶意代码的新 Commit `def456`。如果审批票据只绑定了 `pr_id=42` 而未绑定状态版本（如 `head_sha="abc123"` 或数据库 `etag`），工具就会把恶意 Commit 合并进主分支。绑定 `expected_state_version` 并在执行前实时核对，一旦状态漂移就拒绝执行并要求重新审阅 Diff，即可彻底消除这类竞争窗口。

</details>

3. **请说明 ASI09（人机信任滥用）中两种典型的失败机制，并给出对应的工程化对策。**

<details>
<summary>查看参考答案与解析</summary>

两种典型机制分别是：（1）**说服性摘要误导**：模型（尤其在遭受间接注入时）用极其专业、让人放心的语气总结一个危险操作，隐瞒关键目标域名、异常金额或删除范围；对策是审批 UI 的核心事实必须由后端代码直接从规范化原始工具参数确定性渲染，并高亮异常/首次出现字段，严禁用模型总结替代原始参数。（2）**审批疲劳与宽泛授权**：对低风险步骤高频弹窗让审批人养成"闭眼点同意"的习惯，或者一次点击批准整类工具；对策是把人工审批收口到真正不可逆的高危动作，并强制实施参数哈希绑定、短 TTL 与一次性消费令牌。

</details>

4. **如果一个 Coding Agent 需要在沙箱内运行 `pip test` 或访问企业内网制品库，如何在不把长期凭据放进沙箱环境变量的前提下实现？**

<details>
<summary>查看参考答案与解析</summary>

可以采用**双阶段拆分或宿主机代理模式**：（1）最佳方式是拆分构建与运行——先在受控的预构建步骤拉取固定 Lockfile 的依赖打成只读镜像层，进入不可信代码执行阶段时沙箱完全断网（`--network=none`）；（2）如果确需运行时访问特定受控 API，则沙箱内不放任何真实密钥，只给沙箱暴露一个宿主机侧的受限本地代理（Unix Socket 或单一白名单网关），代理先验证请求路径、方法与范围白名单，再由宿主机代理层注入短生命周期凭据向外转发。这样即便沙箱内代码完全沦陷，攻击者也偷不到任何宿主凭据。

</details>

## 进一步学习

- 深入浏览器、桌面与代码沙箱的隔离等级、回滚快照与长任务检查点设计，参见 [[环境型Agent与沙箱/00-目录|环境型 Agent、沙箱与 Computer Use]] 与 [[环境型Agent与沙箱/05-沙箱权限审批与回滚|沙箱权限、审批与回滚]]。
- 继续阅读最后一节主课 [[AI安全/02-控制与治理/06-红队监控与事件响应|06 红队、监控与事件响应]]，学习如何主动攻破自己的防线并建立跨 Agent 级联熔断与 Kill Switch。

## 参考资料

- [OWASP Top 10 for Agentic Applications (2026) — ASI05 & ASI09](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/)（核对日期：2026-12-04）
- [gVisor Security Model](https://gvisor.dev/docs/architecture_guide/security/) 与 [Firecracker MicroVM Architecture](https://firecracker-microvm.github.io/)（核对日期：2026-12-04）
- [NIST AI 600-1: Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1)（核对日期：2026-12-04）
- [OWASP Cheat Sheet: Input Validation & Authorization](https://cheatsheetseries.owasp.org/)（核对日期：2026-12-04）
