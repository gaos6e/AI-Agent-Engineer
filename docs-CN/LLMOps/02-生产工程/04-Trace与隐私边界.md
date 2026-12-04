---
title: "Trace 与隐私边界"
tags:
  - llmops
  - tracing
  - opentelemetry
  - privacy
aliases:
  - LLM Trace
  - LLM 链路追踪
difficulty: advanced
estimated_minutes: 30
content_origin: original
content_status: dynamic
source_checked: 2026-12-04
lang: zh-CN
translation_key: LLMOps/02-生产工程/04-Trace与隐私边界.md
translation_route: en/llmops/production-engineering/04-traces-and-privacy-boundaries
translation_default_route: zh-CN/LLMOps/02-生产工程/04-Trace与隐私边界
---

# Trace 与隐私边界

> [!abstract] 核心心智模型
> - **LLMOps 的 Trace 是“发布谱系”与“运行诊断”的交汇点**：在标准 OTel GenAI Span 树上绑定 `release_id`、`manifest_sha256` 与 `candidate_gate_evidence_sha256`，让任何线上异常都能一键溯源回对应的离线评测门禁。
> - **默认只采结构化元数据，原始 Prompt/输出走严格 Opt-in + 五步隐私决策链**：必要性 → 最小化 → 导出前脱敏 → 环境/租户访问隔离 → 自动到期删除。
> - **完整 64 位摘要与会话 ID 只进受控 Trace/Log，绝不进 Metric Label**：同时牢记外部传入的 `traceparent` 不可信——绝不能允许外部调用方伪造采样标志（`flags=01`）来诱导系统记录敏感原文。
> - **供应商数据保留与零保留（Zero Data Retention）因端点与合同而异**：绝不凭一句营销概括假定所有 API 端点默认零留存。

## 问题与直觉：为什么“为了方便排障打开全量 Prompt 日志”引发了二次合规事故

一个真实的生产翻车：某金融顾问 Agent 上线后出现偶发格式错误，工程师为了快速复现，临时在生产环境开启了全量 Prompt & 工具返回 Trace 采集，而且忘设过期时间，一开就是 45 天。

后来安全审计发现：这 45 天里，不仅客户的财务报表和手机号全部明文躺在了普通研发都能访问的共享追踪平台里，甚至因为某外部恶意请求在 Header 里携带了强制采样标志，连高敏接口的完整上下文也被原样抓取了出来！

在 LLMOps 工程里，**可诊断性**与**隐私最小化**绝不是二选一——做好元数据与内容的解耦开关，就能鱼与熊掌兼得。

## LLMOps 谱系绑定与五步隐私门控流程图

```mermaid
flowchart TD
    REQ["Agent 请求\n带 release_id + manifest_sha256 + gate_sha256"] --> SP["OTel GenAI Span 树\ninvoke_agent -> retrieve -> chat -> execute_tool -> policy"]
    SP --> META["默认采集层：结构化低敏元数据\n耗时 / 状态 / Token / 工具名 / 版本与完整摘要"]
    SP --> G{"内容采集五步门控\n1. 无原文能否诊断? 2. 最小字段?"}
    G -->|"元数据足够 (95%+ 场景)"| DROP["不采集原始 Prompt/输出/工具返回值"]
    G -->|"确需受限调试 (Opt-in)"| RED["3. 应用/Collector 导出前强制 PII 脱敏\n脱敏失败即丢弃并告警 (Fail-Closed)"]
    RED --> ISO["4. 隔离访问域 (按环境/租户 RBAC)\n5. 短周期自动 TTL 销毁与审计"]
    META --> OBS["日常全员排障看板与 Trace 检索"]
    ISO --> SEC["受限安全/分诊取证库"]
```

## 每个 OTel Span 的“必记元数据”与“默认禁记红线”

| Span 层级（OTel GenAI 对齐） | 默认必须记录的安全元数据 | 默认严禁记录的敏感载荷 |
| --- | --- | --- |
| **`invoke_agent`（根 Span）** | `deployment.release_id`、`manifest_sha256`、`candidate_gate_evidence_sha256`、`gen_ai.conversation.id`、受控 `task_type`、终态 `status` | `Authorization` 头、Cookie、原始用户输入原文 |
| **`retrieve_documents` / `rerank`** | `rag.index_snapshot`、过滤策略版本、命中文档数、Top-1 得分、耗时 | 未脱敏的私有知识库正文切片 |
| **`chat`（模型调用）** | `gen_ai.provider.name`、`gen_ai.request.model`、`gen_ai.response.model`、`gen_ai.usage.input_tokens`/`output_tokens`、缓存命中 Token、重试次数 | API Key、默认全量 Prompt 与模型原始回答 |
| **`execute_tool`（本地或 MCP）** | `gen_ai.tool.name`、`gen_ai.tool.call.id`、Schema 摘要、幂等键摘要、耗时、错误码 | 原始查询参数值、密码、返回的客户 PII 记录 |
| **`output_policy`（安全护栏）** | 策略版本、允许/拒绝判定、命中规则代码、`fail-closed` 状态 | 为图省事把被拦下的敏感原文重复抄进日志 |

> [!warning] 提防“恶意采样标志放大攻击”
> W3C `traceparent` 的末字节（如 `-01`）表达上游建议采样。如果网关盲信来自公网用户的 `traceparent`，攻击者就可以故意发送大量带 `-01` 的请求，既能放大你的 Trace 存储账单，又可能在调试开关配置不当时诱发敏感内容落盘！对来自不可信公网边界的请求，入口网关应忽略或重签外来的采样决策，并由服务端自有策略独立控制内容采集。

## 代码实践：Python 3.12+ 脱敏失败即熔断（Fail-Closed）的受控内容采集器

在生产代码中，如果 PII 脱敏器本身抛异常，绝对不能 `except Exception: return raw_text`（那会直接把原文漏出去！），而必须采用 **Fail-Closed**：脱敏失败直接丢弃原文并发出观测告警。

```python
from __future__ import annotations

import re
from dataclasses import dataclass

PII_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("EMAIL", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("PHONE", re.compile(r"\b(?:\+?\d{1,3}[- ]?)?\d{3}[- ]?\d{4}[- ]?\d{4}\b")),
    ("BEARER", re.compile(r"(?i)bearer\s+[A-Za-z0-9._\-]+")),
)


@dataclass(frozen=True)
class SafeContentCapture:
    captured: bool
    redacted_preview: str | None
    redaction_counts: dict[str, int]
    drop_reason: str | None = None


def capture_optional_preview(
    raw_text: str,
    opt_in_enabled: bool,
    max_chars: int = 300,
) -> SafeContentCapture:
    """Fail-Closed 受控内容采集：默认关闭；开启时强制脱敏截断，异常则丢弃原文。"""
    if not opt_in_enabled:
        return SafeContentCapture(
            captured=False,
            redacted_preview=None,
            redaction_counts={},
            drop_reason="opt_in_disabled",
        )
    try:
        cleaned = raw_text
        counts: dict[str, int] = {}
        for label, pattern in PII_PATTERNS:
            cleaned, n = pattern.subn(f"[REDACTED_{label}]", cleaned)
            if n > 0:
                counts[label] = n
        preview = cleaned[:max_chars] + ("..." if len(cleaned) > max_chars else "")
        return SafeContentCapture(captured=True, redacted_preview=preview, redaction_counts=counts)
    except Exception:
        # Fail-Closed：脱敏故障时宁可丢弃内容，绝不泄露原始文本
        return SafeContentCapture(
            captured=False,
            redacted_preview=None,
            redaction_counts={},
            drop_reason="redaction_error_fail_closed",
        )
```

## 供应商数据控制面与采样偏差意识

1. **核验端点级数据保留条款**：云端大模型供应商的“零数据保留（ZDR）”和“不用于训练”政策往往随具体 API 端点（例如有状态 Assistants/Threads vs 无状态 Completions/Responses）、特定功能（Prompt 缓存、文件上传）以及企业合同等级而异。每次上新端点或开启新功能，都必须向安全/合规团队重新核验当期条款。
2. **绝不拿错误偏置采样估计全体分布**：如果你用 Tail Sampling 只保留了 100% 错误 Trace 和 1% 正常 Trace，直接对 Trace 库求“平均延迟”会被慢错请求严重拉偏——全局分布必须看全量无偏 Metrics，Trace 用于个案因果解剖。

## 自测题

1. **既然每条日志里都已经打了同一个 `request_id`，为什么还需要带父子层级关系的 OTel Trace？**
   <details>
   <summary>查看参考答案与解析</summary>

   单一 `request_id` 只能把 20 条扁平日志捞出来按时间戳排序，在**并行工具调用、多轮反思循环、异步子 Agent 或跨 MCP 重试**的场景下，扁平日志完全丢失了精确的因果调用树、并行重叠区间和关键路径（Critical Path）耗时占比。带 `parent_span_id` 与起止纳秒时间戳的 Trace 能直接渲染火焰图/瀑布图，一眼锁定真正的瓶颈 Span。
   </details>

2. **假设你配置了 OTel Tail Sampling，只保存 100% 报错请求和 0% 成功请求的 Trace。能拿这个 Trace 库统计线上全量请求的平均耗时或 p95 耗时吗？为什么？**
   <details>
   <summary>查看参考答案与解析</summary>

   **绝对不能**。这是一种极端的采样选择偏差：报错请求往往包含大量超时（如卡满 30 秒才报错）或异常快速失败（如 5ms 鉴权拒签），完全不代表 99% 正常成功用户的延迟分布。全局分位数和均值必须由**不经过 Trace 采样的全量 Metric Histogram** 计算。
   </details>

3. **在生产排障急需查看少量 Prompt 原文时，如何设计一个既能救火又不会酿成隐私泄露事故的内容采集开关？**
   <details>
   <summary>查看参考答案与解析</summary>

   遵循五步控制：① **元数据与内容双开关分离**，内容采集默认关闭；② 开启时必须限定**范围（特定租户/沙箱或极小采样率）**、**自动到期时间（如 24 小时后自动关闭）**与审批记录；③ 在数据离开应用或 Collector 边界前执行 **Fail-Closed PII 脱敏**；④ 落盘至**独立 RBAC 隔离域**而非全员可见的通用看板，并设置极短 TTL 自动销毁。
   </details>

## 小结与下一步

做好了 Trace 谱系与隐私隔离后，我们回到发版前最硬的门槛：**如何把端到端离线评测门、回归集防污染和统计不确定性编织成可复现的 CI/CD 发布门禁？** 进入 [[LLMOps/01-基础与生命周期/05-离线评测门与回归集|离线评测门与回归集]]。

## 参考资料

- [OpenTelemetry GenAI Semantic Conventions (`open-telemetry/semantic-conventions-genai`)](https://github.com/open-telemetry/semantic-conventions-genai)（复核于 2026-12-04）
- [OpenTelemetry Handling Sensitive Data](https://opentelemetry.io/docs/security/handling-sensitive-data/)（复核于 2026-12-04）
- [W3C Trace Context Recommendation](https://www.w3.org/TR/trace-context/)（复核于 2026-12-04）
- [OpenAI Data Controls](https://developers.openai.com/api/docs/guides/your-data)（复核于 2026-12-04）
